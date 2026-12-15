// The signed-in person's one account: capabilities, dashboard choice, buyer and seller overviews, recommendations,
// interests and history. Everything is limited to the caller's own records or their own business.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, requireAuth } from '../auth/auth';
import { ah, forbidden, now, parse } from '../lib/core';
import { activityOf, currentControl, describeAccount, preferencesOf } from '../lib/accounts';
import { vendorUserIds } from '../lib/constructionMarket';
import { featureAccess } from '../lib/features';
import { vendorBalance } from '../lib/finance';
import { buyerRecommendations, homeDistrict, recordActivity, sellerRecommendations } from '../lib/recommend';
import { round2 } from '../../../shared/calc';
import { activitySchema, DEMAND_DAYS, effectivePermissions, MIN_DEMAND, preferencesSchema, type DemandStat, type MyAccount, type UserPreferences } from '../../../shared/accounts';
import { offerStatus, OPEN_OFFER, type BulkOffer } from '../../../shared/bulk';
import { ROOT_FEATURE } from '../../../shared/features';
import { vendorPayableEffect, type CustomerInvoice, type Settlement } from '../../../shared/finance';
import type { ConstructionMessage, ConstructionQuote, ConstructionRequirement } from '../../../shared/constructionMarket';
import type { Category, Order, OrderStatus, Product, ProductQuestion, Refund, Review, Ticket, Vendor, VendorDocument } from '../../../shared/types';

const r = Router();
const nowMs = () => now().getTime();
const newest = <T extends { createdAt: string }>(list: T[]) => list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const DONE: OrderStatus[] = ['DELIVERED'];
const ENDED: OrderStatus[] = ['DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED'];
const isPending = (o: Order) => !ENDED.includes(o.status);

/** The caller's business when the seller dashboard is open to them (approved, or suspended and read-only). */
async function sellerOf(req: Request): Promise<Vendor> {
  const a = await describeAccount(req.user!);
  if (!a.vendor || !a.sellerOpen) throw forbidden('The seller dashboard opens once your seller application is approved.');
  return a.vendor;
}

// ── Account and dashboard choice ─────────────────────────
r.get('/me/account', requireAuth, ah(async (req, res) => {
  const a = await describeAccount(req.user!);
  const c = currentControl();
  const prefs = await preferencesOf(req.user!.id);
  const documents = a.vendor && !a.staff ? (await db().list<VendorDocument>('vendorDocuments', { where: [['vendorId', '==', a.vendor.id]] })).length : 0;
  // Construction pages leave the menus while the module is off; past quotations stay readable.
  const building = (await featureAccess(req.user, ROOT_FEATURE)).available;
  const noBuilding = (keys: string[]) => (building ? [] : keys);
  const out: MyAccount = {
    capabilities: a.capabilities,
    application: { status: a.application, ...(a.vendor?.statusReason ? { reason: a.vendor.statusReason } : {}), ...(a.vendor ? { businessName: a.vendor.businessName } : {}), hasDraft: a.vendor?.status === 'DRAFT', documents },
    seller: { open: a.sellerOpen, staff: a.staff },
    // A remembered seller dashboard is ignored once selling is no longer open to the account.
    dashboard: prefs.lastDashboard === 'seller' && !a.sellerOpen ? 'buyer' : prefs.lastDashboard ?? null,
    buyerOff: [...new Set([...c.buyerOff, ...noBuilding(['constructionMarket', 'construction'])])], sellerOff: [...new Set([...c.sellerOff, ...noBuilding(['construction'])])], recommendations: { buyer: c.recommendations.buyer, seller: c.recommendations.seller },
    permissions: [...effectivePermissions(req.user!, c.modules)],
  };
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
}));

/** Remembers the dashboard. The session, identity and cart stay the same; permissions are checked on every request anyway. */
r.put('/me/dashboard', requireAuth, ah(async (req, res) => {
  const { dashboard } = parse(z.object({ dashboard: z.enum(['buyer', 'seller']) }), req.body);
  if (dashboard === 'seller') await sellerOf(req);
  await db().set('userPreferences', { ...(await preferencesOf(req.user!.id)), lastDashboard: dashboard });
  res.json({ dashboard });
}));

// ── Interests, history and privacy ───────────────────────
r.get('/me/preferences', requireAuth, ah(async (req, res) => {
  const a = await activityOf(req.user!.id);
  res.json({ ...(await preferencesOf(req.user!.id)), homeDistrict: homeDistrict(req.user!) ?? null, views: a.views.length, searches: a.searches.map((s) => s.q) });
}));
r.put('/me/preferences', requireAuth, ah(async (req, res) => {
  const input = parse(preferencesSchema, req.body);
  const cur = await preferencesOf(req.user!.id);
  const next: UserPreferences = { id: req.user!.id, ...(cur.lastDashboard ? { lastDashboard: cur.lastDashboard } : {}), ...input };
  await db().set('userPreferences', next);
  // Turning personalization off also deletes what was collected for it.
  if (!input.personalization) await db().delete('userActivity', req.user!.id);
  res.json(next);
}));
r.post('/me/activity', requireAuth, ah(async (req, res) => {
  res.json({ recorded: await recordActivity(req.user!, parse(activitySchema, req.body)) });
}));
r.delete('/me/history', requireAuth, ah(async (req, res) => {
  await db().delete('userActivity', req.user!.id);
  res.json({ ok: true });
}));
r.get('/me/history', requireAuth, ah(async (req, res) => {
  const a = await activityOf(req.user!.id);
  const products = await Promise.all(a.views.map((v) => db().get<Product>('products', v.productId)));
  res.json(a.views.flatMap((v, i) => { const p = products[i]; return p && ['ACTIVE', 'OUT_OF_STOCK'].includes(p.status) ? [{ ...p, viewedAt: v.at }] : []; }));
}));

// ── Buyer ────────────────────────────────────────────────
r.get('/me/buyer/overview', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  const [orders, offers, projects] = await Promise.all([
    db().list<Order>('orders', { where: [['userId', '==', u.id]] }), db().list<BulkOffer>('bulkOffers', { where: [['buyerUserId', '==', u.id]] }),
    db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', u.id]] }),
  ]);
  const open = projects.filter((p) => p.status === 'OPEN');
  res.json({
    stats: {
      totalOrders: orders.length, pendingOrders: orders.filter(isPending).length, completedOrders: orders.filter((o) => DONE.includes(o.status)).length,
      activeBids: offers.filter((o) => OPEN_OFFER.includes(offerStatus(o, nowMs()))).length, savedProducts: u.wishlist.length, pendingQuotations: open.reduce((s, p) => s + (p.quoteCount ?? 0), 0),
    },
    recentOrders: newest(orders).slice(0, 5).map((o) => ({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt, total: o.total, status: o.status, paymentStatus: o.paymentStatus, items: o.items.length })),
    toDo: [
      ...offers.filter((o) => offerStatus(o, nowMs()) === 'COUNTERED').map((o) => ({ text: `${o.ref}: the seller made a counter-offer on ${o.productName}`, link: '/account/bulk-bids' })),
      ...offers.filter((o) => offerStatus(o, nowMs()) === 'ACCEPTED').map((o) => ({ text: `${o.ref}: your offer for ${o.productName} was accepted. Order it before ${o.expiresAt.slice(0, 10)}`, link: '/account/bulk-bids' })),
      ...open.filter((p) => p.quoteCount > 0).map((p) => ({ text: `${p.ref}: ${p.quoteCount} quotation(s) to compare for ${p.title}`, link: `/account/construction/${p.id}` })),
    ].slice(0, 6),
  });
}));

/** Quotations received on the caller's own construction requirements. No vendor contact details: those follow the reveal rules. */
r.get('/me/quotations', requireAuth, ah(async (req, res) => {
  if (!(await featureAccess(req.user, ROOT_FEATURE)).available) return res.json([]);
  const reqs = await db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', req.user!.id]] });
  const rows = [];
  for (const x of reqs) {
    for (const q of await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', x.id]] })) {
      if (q.status === 'WITHDRAWN') continue;
      rows.push({ id: q.id, requirementId: x.id, ref: x.ref, title: x.title, vendorName: (await db().get<Vendor>('vendors', q.vendorId))?.businessName ?? 'Vendor', total: q.total, validUntil: q.validUntil, completionTime: q.completionTime, status: q.status, createdAt: q.createdAt });
    }
  }
  res.json(newest(rows));
}));

r.get('/me/refunds', requireAuth, ah(async (req, res) => {
  const list = newest(await db().list<Refund>('refunds', { where: [['userId', '==', req.user!.id]] }));
  const orders = await Promise.all(list.map((x) => db().get<Order>('orders', x.orderId)));
  res.json(list.map((x, i) => ({ id: x.id, orderId: x.orderId, orderNumber: orders[i]?.orderNumber, orderStatus: orders[i]?.status, amount: x.amount, reason: x.reason, status: x.status, reference: x.reference, createdAt: x.createdAt })));
}));

r.get('/me/invoices', requireAuth, ah(async (req, res) => {
  const list = newest(await db().list<CustomerInvoice>('customerInvoices', { where: [['userId', '==', req.user!.id]] }));
  res.json(list.map((i) => ({ id: i.id, invoiceNumber: i.invoiceNumber, title: i.title, issuedAt: i.issuedAt, total: i.totals.total, orderId: i.orderIds[0], orders: i.sellers.map((s) => s.orderNumber) })));
}));

r.get('/me/recommendations/buyer', requireAuth, ah(async (req, res) => res.json(await buyerRecommendations(req.user!, Math.min(24, Math.max(1, Number(req.query.limit) || 8))))));

// ── Seller ───────────────────────────────────────────────
r.get('/me/recommendations/seller', requireAuth, ah(async (req, res) => res.json(await sellerRecommendations(req.user!, await sellerOf(req)))));

const salesOf = (o: Order) => o.items.reduce((s, i) => s + i.lineTotal, 0);

r.get('/me/seller/overview', requireAuth, ah(async (req, res) => {
  const v = await sellerOf(req);
  const [orders, products, offers] = await Promise.all([
    db().list<Order>('orders', { where: [['vendorIds', 'array-contains', v.id]] }), db().list<Product>('products', { where: [['vendorId', '==', v.id]] }), db().list<BulkOffer>('bulkOffers', { where: [['vendorId', '==', v.id]] }),
  ]);
  const lowAt = v.lowStockAt ?? 5;
  let money: { availableBalance: number; pendingSettlements: number } | null = null;
  if (can(req.user, 'vendor:finance_own')) {
    const { ready } = await db().transaction((tx) => vendorBalance(tx, v.id));
    const settlements = await db().list<Settlement>('settlements', { where: [['vendorId', '==', v.id]] });
    money = {
      availableBalance: round2(ready.reduce((s, e) => s + vendorPayableEffect(e, v.id), 0)),
      pendingSettlements: round2(settlements.filter((s) => ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'ON_HOLD'].includes(s.status)).reduce((s, x) => s + x.totals.net, 0)),
    };
  }
  const listed = products.filter((p) => p.status === 'ACTIVE' || p.status === 'OUT_OF_STOCK');
  res.json({
    business: { name: v.businessName, status: v.status, reason: v.statusReason, slug: v.slug },
    stats: {
      totalSales: round2(orders.filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + salesOf(o), 0)), pendingOrders: orders.filter(isPending).length, completedOrders: orders.filter((o) => DONE.includes(o.status)).length,
      activeProducts: products.filter((p) => p.status === 'ACTIVE').length, lowStockProducts: listed.filter((p) => p.stock <= lowAt).length,
      pendingBids: offers.filter((o) => offerStatus(o, nowMs()) === 'PENDING').length, acceptedBids: offers.filter((o) => ['ACCEPTED', 'ORDERED'].includes(offerStatus(o, nowMs()))).length,
      ...(money ?? {}),
    },
    recentOrders: newest(orders).slice(0, 5).map((o) => ({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt, total: o.total, status: o.status, items: o.items.length })),
  });
}));

/** Sales per day plus results per product, from the seller's own orders. Views appear only above the privacy minimum. */
r.get('/me/seller/analytics', requireAuth, ah(async (req, res) => {
  const v = await sellerOf(req);
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const since = new Date(nowMs() - (days - 1) * 86400_000).toISOString().slice(0, 10);
  const [orders, products, stats, cats] = await Promise.all([
    db().list<Order>('orders', { where: [['vendorIds', 'array-contains', v.id]] }), db().list<Product>('products', { where: [['vendorId', '==', v.id]] }),
    db().list<DemandStat>('demandStats', { where: [['day', '>=', since]] }), db().list<Category>('categories'),
  ]);
  const live = orders.filter((o) => o.status !== 'CANCELLED' && o.createdAt.slice(0, 10) >= since);
  const byDay = new Map<string, { sales: number; orders: number }>();
  for (let i = 0; i < days; i++) byDay.set(new Date(nowMs() - (days - 1 - i) * 86400_000).toISOString().slice(0, 10), { sales: 0, orders: 0 });
  const perProduct = new Map<string, { units: number; sales: number }>();
  for (const o of live) {
    const d = byDay.get(o.createdAt.slice(0, 10));
    if (d) { d.orders += 1; d.sales = round2(d.sales + salesOf(o)); }
    for (const i of o.items) { const c = perProduct.get(i.productId) ?? { units: 0, sales: 0 }; c.units += i.quantity; c.sales = round2(c.sales + i.lineTotal); perProduct.set(i.productId, c); }
  }
  const views = new Map<string, number>();
  for (const s of stats) if (s.kind === 'VIEW') views.set(s.key, (views.get(s.key) ?? 0) + s.count);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const perCategory = new Map<string, number>();
  const rows = products.map((p) => {
    const r2 = perProduct.get(p.id) ?? { units: 0, sales: 0 };
    if (r2.sales) perCategory.set(p.categoryId, round2((perCategory.get(p.categoryId) ?? 0) + r2.sales));
    const n = views.get(p.id) ?? 0;
    return { id: p.id, name: p.name, sku: p.sku, status: p.status, stock: p.stock, unit: p.unit, units: r2.units, sales: r2.sales, views: n >= MIN_DEMAND ? n : null, rating: p.rating, ratingCount: p.ratingCount };
  }).sort((a, b) => b.sales - a.sales || b.units - a.units || a.name.localeCompare(b.name));
  const sales = round2(live.reduce((s, o) => s + salesOf(o), 0));
  res.json({
    days, sales, orders: live.length, average: live.length ? round2(sales / live.length) : 0, units: live.reduce((s, o) => s + o.items.reduce((x, i) => x + i.quantity, 0), 0),
    cancelled: orders.filter((o) => o.status === 'CANCELLED' && o.createdAt.slice(0, 10) >= since).length,
    series: [...byDay].map(([day, d]) => ({ day, ...d })), categories: [...perCategory].map(([id, total]) => ({ name: catName.get(id) ?? 'Other', total })).sort((a, b) => b.total - a.total),
    products: rows, viewsMinimum: MIN_DEMAND, viewsWindow: Math.min(days, DEMAND_DAYS * 3),
  });
}));

/** Quotations the caller's business sent on construction requirements. */
r.get('/me/seller/construction-quotes', requireAuth, ah(async (req, res) => {
  const v = await sellerOf(req);
  const quotes = newest(await db().list<ConstructionQuote>('constructionQuotes', { where: [['vendorId', '==', v.id]] }));
  const reqs = await Promise.all(quotes.map((q) => db().get<ConstructionRequirement>('constructionRequirements', q.requirementId)));
  res.json(quotes.map((q, i) => ({ id: q.id, requirementId: q.requirementId, ref: reqs[i]?.ref ?? '', title: reqs[i]?.title ?? 'Requirement', district: reqs[i]?.location.district ?? '', total: q.total, validUntil: q.validUntil, status: q.status, createdAt: q.createdAt })));
}));

r.get('/me/seller/reviews', requireAuth, ah(async (req, res) => {
  const v = await sellerOf(req);
  const products = await db().list<Product>('products', { where: [['vendorId', '==', v.id]] });
  const all = (await Promise.all(products.filter((p) => p.ratingCount > 0).map(async (p) =>
    (await db().list<Review>('reviews', { where: [['productId', '==', p.id]] })).map((x) => ({ id: x.id, rating: x.rating, comment: x.comment, userName: x.userName, createdAt: x.createdAt, productName: p.name, productSlug: p.slug }))))).flat();
  const n = all.length;
  res.json({ average: n ? Math.round((all.reduce((s, x) => s + x.rating, 0) / n) * 10) / 10 : 0, count: n, spread: [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: all.filter((x) => x.rating === s).length })), items: newest(all).slice(0, 200) });
}));

// ── Messages: one inbox over the conversations that already exist ──
interface Thread { id: string; kind: string; title: string; preview: string; at: string; waiting: boolean; link: string }

r.get('/me/messages', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  const seller = req.query.side === 'seller';
  const vendor = seller ? await sellerOf(req) : null;
  const out: Thread[] = [];

  const questions = await db().list<ProductQuestion>('productQuestions', { where: [vendor ? ['vendorId', '==', vendor.id] : ['userId', '==', u.id]] });
  const names = new Map<string, Product | null>();
  for (const q of questions) if (!names.has(q.productId)) names.set(q.productId, await db().get<Product>('products', q.productId));
  for (const q of questions) out.push({ id: q.id, kind: 'Product question', title: names.get(q.productId)?.name ?? 'Product', preview: q.answer && !seller ? `Answer: ${q.answer}` : q.question, at: q.answeredAt ?? q.createdAt, waiting: seller && !q.answer, link: seller ? '/vendor/questions' : `/product/${names.get(q.productId)?.slug ?? q.productId}` });

  const offers = await db().list<BulkOffer>('bulkOffers', { where: [vendor ? ['vendorId', '==', vendor.id] : ['buyerUserId', '==', u.id]] });
  for (const o of offers) {
    const last = [...o.history].reverse().find((h) => h.note && h.note !== 'Published bulk price');
    const status = offerStatus(o, nowMs());
    if (last) out.push({ id: o.id, kind: 'Bulk bid', title: `${o.ref} · ${o.productName}`, preview: last.note!, at: last.at, waiting: status === (seller ? 'PENDING' : 'COUNTERED'), link: seller ? '/vendor/bulk-bids' : '/account/bulk-bids' });
  }

  if ((await featureAccess(u, ROOT_FEATURE)).available) {
    const where = vendor ? [['vendorId', '==', vendor.id]] as [string, '==', string][] : null;
    const mine = vendor ? [] : await db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', u.id]] });
    const messages = where ? await db().list<ConstructionMessage>('constructionMessages', { where })
      : (await Promise.all(mine.map((x) => db().list<ConstructionMessage>('constructionMessages', { where: [['requirementId', '==', x.id]] })))).flat();
    const latest = new Map<string, ConstructionMessage>();
    for (const m of messages) { const k = `${m.requirementId}:${m.vendorId}`; if (!latest.has(k) || latest.get(k)!.createdAt < m.createdAt) latest.set(k, m); }
    for (const [k, m] of latest) {
      const x = mine.find((y) => y.id === m.requirementId) ?? await db().get<ConstructionRequirement>('constructionRequirements', m.requirementId);
      out.push({ id: k, kind: 'Construction', title: x ? `${x.ref} · ${x.title}` : 'Requirement', preview: m.body, at: m.createdAt, waiting: m.fromRole === (seller ? 'CUSTOMER' : 'VENDOR'), link: `${seller ? '/vendor' : '/account'}/construction/${m.requirementId}` });
    }
  }

  // Support conversations: on the seller side only those raised by someone else (a customer) about this business.
  const team = new Set(vendor ? await vendorUserIds(vendor.id) : [u.id]);
  const tickets = await db().list<Ticket>('tickets', { where: [['partyUserIds', 'array-contains', u.id]] });
  for (const t of tickets) {
    if (seller === (t.raisedBy === u.id)) continue;
    const last = t.messages[t.messages.length - 1];
    out.push({ id: t.id, kind: 'Support', title: `${t.ref} · ${t.subject}`, preview: last?.body ?? '', at: last?.at ?? t.createdAt, waiting: Boolean(last && !team.has(last.by) && !['RESOLVED', 'CLOSED'].includes(t.status)), link: `/support/${t.id}` });
  }
  res.json(out.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.at.localeCompare(a.at)).slice(0, 100).map((t) => ({ ...t, preview: t.preview.slice(0, 160) })));
}));

export default r;
