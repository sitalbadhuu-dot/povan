// Bulk deals and price negotiation on the shopping side. Nothing here touches reverse bidding: no requirement, no
// sealed bids. An agreed offer becomes a normal cart line at the agreed price and is paid through normal checkout.
import { Router, type Request } from 'express';
import { db } from '../db';
import { can, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, now, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, notify } from '../lib/services';
import { loadControl } from '../lib/accounts';
import { vendorUserIds } from '../lib/constructionMarket';
import { BULK_OFFER_DAYS, bulkDealSchema, bulkOfferSchema, bulkReplySchema, dealLive, offerStatus, OPEN_OFFER, type BulkDeal, type BulkOffer } from '../../../shared/bulk';
import type { Cart, Category, Product, User, Vendor } from '../../../shared/types';

const r = Router();
const MAX_OPEN_OFFERS = 20;
const nowMs = () => now().getTime();
const deadline = () => new Date(nowMs() + BULK_OFFER_DAYS * 86400_000).toISOString();
const npr = (n: number) => `NPR ${n.toLocaleString('en-IN')}`;

/** Sellers that may trade in bulk now: verified business whose wholesale selling is not suspended. */
async function wholesaleSeller(vendorId: string): Promise<Vendor | null> {
  const v = await db().get<Vendor>('vendors', vendorId);
  if (v?.status !== 'VERIFIED') return null;
  const owner = await db().get<User>('users', v.ownerUserId);
  return !owner || owner.status === 'SUSPENDED' || owner.suspendedCapabilities?.WHOLESALE_SELLER || owner.suspendedCapabilities?.SELLER ? null : v;
}
const onSale = (p: Product) => p.status === 'ACTIVE' && p.stock > 0 && !p.variants.length;

// ── Bulk listings ────────────────────────────────────────
r.get('/bulk-deals', ah(async (req, res) => {
  if (!(await loadControl()).modules.BULK_DEALS.enabled) return res.json({ enabled: false, items: [], total: 0, page: 1, pages: 1 });
  const q = req.query as Record<string, string | undefined>;
  const [products, cats] = await Promise.all([db().list<Product>('products', { where: [['status', '==', 'ACTIVE']] }), db().list<Category>('categories')]);
  let items = products.filter((p) => onSale(p) && dealLive(p.bulkDeal, nowMs()) && p.stock >= p.bulkDeal.minQty);
  const sellers = new Map<string, Vendor | null>();
  for (const id of new Set(items.map((p) => p.vendorId))) sellers.set(id, await wholesaleSeller(id));
  items = items.filter((p) => sellers.get(p.vendorId));
  if (q.category) { const ids = new Set([q.category, ...cats.filter((c) => c.parentId === q.category).map((c) => c.id)]); items = items.filter((p) => ids.has(p.categoryId)); }
  if (q.q) { const terms = q.q.toLowerCase().split(/\s+/).filter(Boolean); items = items.filter((p) => terms.every((t) => p.name.toLowerCase().includes(t))); }
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = paginate(items, q);
  res.json({ ...page, enabled: true, items: page.items.map((p) => ({ ...p, vendorName: sellers.get(p.vendorId)!.businessName })) });
}));

r.put('/products/:id/bulk-deal', requirePerm('bulk:sell'), ah(async (req, res) => {
  const p = await db().get<Product>('products', req.params.id);
  if (!p || p.vendorId !== req.user!.vendorId) throw notFound('Product not found');
  if (!(await wholesaleSeller(p.vendorId))) throw forbidden('Your seller account must be approved, with wholesale selling active, to publish bulk listings.');
  const input = parse(bulkDealSchema, req.body);
  if (input.active) {
    if (p.variants.length) throw badRequest('Bulk listings are available for products without options (size, colour…).');
    if (input.unitPrice > p.price) throw badRequest(`The bulk price cannot be higher than the normal price (${npr(p.price)}).`);
    if (input.minQty > p.stock) throw badRequest(`You have ${p.stock} ${p.unit} in stock. Lower the minimum quantity or update your stock.`);
    if (input.endsAt && Date.parse(input.endsAt) <= nowMs()) throw badRequest('Choose an end date in the future.');
  }
  const bulkDeal: BulkDeal = { active: input.active, minQty: input.minQty, unitPrice: input.unitPrice, negotiable: input.negotiable, note: input.note ?? '', endsAt: input.endsAt ?? null };
  const doc = await db().update<Product>('products', p.id, { bulkDeal, updatedAt: nowIso() });
  await audit(req, 'bulk.listing', 'products', p.id, { active: input.active, minQty: input.minQty, unitPrice: input.unitPrice });
  res.json(doc);
}));

// ── Offers ───────────────────────────────────────────────
r.post('/bulk/offers', requirePerm('bulk:buy'), ah(async (req, res) => {
  const user = req.user!;
  const input = parse(bulkOfferSchema, req.body);
  const p = await db().get<Product>('products', input.productId);
  if (!p || !onSale(p) || !dealLive(p.bulkDeal, nowMs()) || !(await wholesaleSeller(p.vendorId))) throw notFound('This bulk deal is no longer available.');
  if (p.vendorId === user.vendorId) throw badRequest('You cannot make an offer on your own product.');
  const deal = p.bulkDeal;
  if (input.quantity < deal.minQty) throw badRequest(`The minimum quantity for this deal is ${deal.minQty} ${p.unit}.`);
  if (input.quantity > p.stock) throw badRequest(`Only ${p.stock} ${p.unit} are in stock.`);
  const mine = (await db().list<BulkOffer>('bulkOffers', { where: [['buyerUserId', '==', user.id]] })).filter((o) => OPEN_OFFER.includes(offerStatus(o, nowMs())));
  if (mine.some((o) => o.productId === p.id)) throw conflict('You already have an open offer for this product. Continue it under My Bulk Bids.');
  if (mine.length >= MAX_OPEN_OFFERS) throw conflict(`You have ${MAX_OPEN_OFFERS} open offers. Close some before making more.`);
  // The published bulk price is already the seller's offer: meeting it is an agreement.
  const meets = input.unitPrice >= deal.unitPrice;
  if (!meets && !deal.negotiable) throw badRequest(`This price is fixed at ${npr(deal.unitPrice)} per ${p.unit}.`);
  const unitPrice = meets ? deal.unitPrice : input.unitPrice;
  const at = nowIso();
  const doc = await db().transaction(async (tx) => {
    const ref = await nextRef(tx, 'bulkOffer', 'BO');
    const offer: BulkOffer = stamp({
      id: newId('bo_'), ref, productId: p.id, productName: p.name, unit: p.unit, vendorId: p.vendorId, buyerUserId: user.id, buyerName: user.name,
      quantity: input.quantity, unitPrice, status: meets ? 'ACCEPTED' as const : 'PENDING' as const, expiresAt: deadline(),
      history: [
        { by: 'BUYER' as const, action: 'OFFER' as const, unitPrice, quantity: input.quantity, ...(input.note ? { note: input.note } : {}), at },
        ...(meets ? [{ by: 'SELLER' as const, action: 'ACCEPT' as const, unitPrice, quantity: input.quantity, note: 'Published bulk price', at }] : []),
      ],
    }, user.id);
    tx.set('bulkOffers', offer);
    return offer;
  });
  await notify(await vendorUserIds(p.vendorId), { event: 'bulk.offer_new', title: `${doc.ref}: ${doc.quantity} ${doc.unit} of ${doc.productName}`, body: meets ? `A buyer accepted your bulk price of ${npr(unitPrice)}.` : `A buyer offers ${npr(unitPrice)} per ${p.unit}. Accept, reject or counter.`, link: '/vendor/bulk-bids' });
  await audit(req, 'bulk.offer_create', 'bulkOffers', doc.id, { ref: doc.ref, quantity: doc.quantity, unitPrice });
  res.status(201).json(doc);
}));

/** What either side sees. The seller gets the buyer's name only; contact details follow with the order. */
async function view(list: BulkOffer[], side: 'buyer' | 'seller') {
  const products = new Map<string, Product | null>();
  const vendors = new Map<string, Vendor | null>();
  for (const o of list) {
    if (!products.has(o.productId)) products.set(o.productId, await db().get<Product>('products', o.productId));
    if (side === 'buyer' && !vendors.has(o.vendorId)) vendors.set(o.vendorId, await db().get<Vendor>('vendors', o.vendorId));
  }
  return list.map(({ buyerUserId: _b, ...o }) => {
    const p = products.get(o.productId);
    return {
      ...o, status: offerStatus(o as BulkOffer, nowMs()), productSlug: p?.slug, image: p?.images?.[0], stock: p?.stock ?? 0, listPrice: p?.price, dealPrice: p?.bulkDeal?.unitPrice,
      ...(side === 'buyer' ? { vendorName: vendors.get(o.vendorId)?.businessName } : {}),
    };
  });
}

r.get('/bulk/offers', requireAuth, ah(async (req, res) => {
  const side = req.query.side === 'seller' ? 'seller' as const : 'buyer' as const;
  if (side === 'seller' && !req.user!.vendorId) throw forbidden();
  const list = await db().list<BulkOffer>('bulkOffers', { where: [side === 'seller' ? ['vendorId', '==', req.user!.vendorId!] : ['buyerUserId', '==', req.user!.id]] });
  const want = String(req.query.status ?? '');
  const rows = list.filter((o) => {
    const s = offerStatus(o, nowMs());
    return !want || (want === 'OPEN' ? OPEN_OFFER.includes(s) : want === 'NEGOTIATING' ? OPEN_OFFER.includes(s) && o.history.length > 1 : s === want);
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = paginate(rows, req.query);
  res.json({ ...page, items: await view(page.items, side) });
}));

/** The offer and which side of it the caller is on. Outsiders get "not found". */
async function mySide(req: Request): Promise<{ offer: BulkOffer; side: 'BUYER' | 'SELLER' }> {
  const offer = await db().get<BulkOffer>('bulkOffers', req.params.id);
  if (offer?.buyerUserId === req.user!.id) return { offer, side: 'BUYER' };
  if (offer && req.user!.vendorId === offer.vendorId && can(req.user, 'order:fulfil_own')) return { offer, side: 'SELLER' };
  throw notFound('Offer not found');
}

r.post('/bulk/offers/:id/reply', requireAuth, ah(async (req, res) => {
  const { offer, side } = await mySide(req);
  const input = parse(bulkReplySchema, req.body);
  const closing = input.action === 'REJECT' || input.action === 'WITHDRAW';
  // Closing an offer always works; agreeing to new business needs the capability.
  if (!closing) {
    if (!can(req.user, side === 'BUYER' ? 'bulk:buy' : 'bulk:sell')) throw forbidden('Bulk deals are not available for your account.');
    if (!(await wholesaleSeller(offer.vendorId))) throw conflict('This seller is not taking bulk orders right now.');
  }
  const doc = await db().transaction(async (tx) => {
    const cur = (await tx.get<BulkOffer>('bulkOffers', offer.id))!;
    const status = offerStatus(cur, nowMs());
    if (input.action === 'WITHDRAW') {
      if (side !== 'BUYER' || ![...OPEN_OFFER, 'ACCEPTED'].includes(status)) throw conflict('This offer can no longer be withdrawn.');
    } else if (!OPEN_OFFER.includes(status)) throw conflict(status === 'EXPIRED' ? 'This offer has expired.' : 'This offer is already closed.');
    else if ((status === 'PENDING') !== (side === 'SELLER')) throw conflict('Waiting for the other side to answer.');
    let { quantity, unitPrice } = cur;
    if (input.action === 'COUNTER') ({ quantity, unitPrice } = input);
    if (!closing) {
      const p = await tx.get<Product>('products', cur.productId);
      if (!p || !onSale(p)) throw conflict('This product is no longer on sale.');
      if (quantity > p.stock) throw conflict(`Only ${p.stock} ${p.unit} are in stock.`);
      if (p.bulkDeal && quantity < p.bulkDeal.minQty) throw badRequest(`The minimum quantity for this deal is ${p.bulkDeal.minQty} ${p.unit}.`);
      if (unitPrice > p.price) throw badRequest(`The price cannot be higher than the normal price (${npr(p.price)}).`);
    }
    const next = { ACCEPT: 'ACCEPTED', REJECT: 'REJECTED', WITHDRAW: 'WITHDRAWN', COUNTER: side === 'SELLER' ? 'COUNTERED' : 'PENDING' }[input.action] as BulkOffer['status'];
    const patch: Partial<BulkOffer> = {
      status: next, quantity, unitPrice, updatedAt: nowIso(), ...(closing ? {} : { expiresAt: deadline() }),
      history: [...cur.history, { by: side, action: input.action, unitPrice, quantity, ...(input.note ? { note: input.note } : {}), at: nowIso() }],
    };
    tx.update('bulkOffers', cur.id, patch);
    return { ...cur, ...patch } as BulkOffer;
  });
  const said = { ACCEPT: 'accepted', REJECT: 'rejected', WITHDRAW: 'withdrew', COUNTER: 'made a counter-offer on' }[input.action];
  await notify(side === 'BUYER' ? await vendorUserIds(doc.vendorId) : [doc.buyerUserId], {
    event: `bulk.offer_${input.action.toLowerCase()}`, title: `${doc.ref}: the ${side === 'BUYER' ? 'buyer' : 'seller'} ${said} the offer`,
    body: `${doc.quantity} ${doc.unit} of ${doc.productName} at ${npr(doc.unitPrice)}${input.note ? `. ${input.note}` : ''}`, link: side === 'BUYER' ? '/vendor/bulk-bids' : '/account/bulk-bids',
  });
  await audit(req, `bulk.offer_${input.action.toLowerCase()}`, 'bulkOffers', doc.id, { side, quantity: doc.quantity, unitPrice: doc.unitPrice });
  res.json((await view([doc], side === 'BUYER' ? 'buyer' : 'seller'))[0]);
}));

/** Puts an agreed offer in the buyer's cart. Checkout re-checks the offer, the seller and the stock. */
r.post('/bulk/offers/:id/cart', requirePerm('shop:buy'), ah(async (req, res) => {
  const { offer, side } = await mySide(req);
  if (side !== 'BUYER') throw notFound('Offer not found');
  if (offerStatus(offer, nowMs()) !== 'ACCEPTED') throw conflict('Only an accepted offer that has not expired can be ordered.');
  const cart = (await db().get<Cart>('carts', req.user!.id)) ?? stamp({ id: req.user!.id, userId: req.user!.id, items: [] });
  const items = [...cart.items.filter((i) => i.bulkOfferId !== offer.id), { productId: offer.productId, quantity: offer.quantity, bulkOfferId: offer.id }];
  if (items.length > 50) throw badRequest('Your cart is full.');
  await db().set('carts', { ...cart, items, updatedAt: nowIso() });
  res.json({ ok: true, count: items.reduce((s, i) => s + i.quantity, 0) });
}));

export default r;
