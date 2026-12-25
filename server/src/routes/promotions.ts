// Homepage management and sponsored advertisements.
//   Public:  the rendered homepage, live advertisements for a placement, view/click counting.
//   Sellers: their own advertisements only; nothing a seller writes is public until an admin approves it.
//   Admins:  (campaign:manage) banners, homepage sections, every advertisement, placements, settings and analytics.
import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config';
import { db } from '../db';
import { can, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, notFound, now, nowIso, parse, sameData, stamp } from '../lib/core';
import { audit, notify, usersWithRole } from '../lib/services';
import { assertImages, buildHome, card, layout, livePromos, loadMarket, nepalDay, placementConfigs, promoSettings, publicPromo, publicSupplier, recordEvent, sellable, subjectOk, type Market, type PromoStat } from '../lib/promotions';
import {
  bannerSchema, bannerStatus, ctr, daysBetween, DEFAULT_SECTIONS, layoutSchema, PLACEMENT_INFO, PLACEMENTS, placementSchema, promoSchema, promoSettingsSchema, promoStatus, SECTION_INFO, sectionSchema,
  type HeroBanner, type HomeLayout, type HomeSection, type Placement, type PromoCounts, type PromoInput, type Promotion, type PromotionView,
} from '../../../shared/promotions';
import { MAX_SAVED, type Product, type Vendor } from '../../../shared/types';

const r = Router();
const manage = requirePerm('campaign:manage');
const own = requirePerm('promotion:submit_own');
const MAX_PER_SELLER = 50;

// ── Public ──────────────────────────────────────────────
r.get('/home', ah(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await buildHome((await layout('published')).sections));
}));

/** Product cards for the homepage and a visitor's wishlist: the ones asked for, otherwise the three selling best that have a photo. */
r.get('/home/products', ah(async (req, res) => {
  const m = await loadMarket();
  const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').slice(0, MAX_SAVED) : null;
  const list = ids
    ? ids.map((id) => m.products.get(id)).filter((p): p is Product => sellable(m, p))
    : [...m.products.values()].filter((p) => sellable(m, p) && p.stock > 0 && p.images.length > 0).sort((a, b) => b.soldCount - a.soldCount).slice(0, 3);
  res.setHeader('Cache-Control', 'no-store');
  res.json(list.map((p) => card(m, p)));
}));

/** The best rated verified suppliers, for the slide about buying in bulk. */
r.get('/home/suppliers', ah(async (_req, res) => {
  const m = await loadMarket();
  const best = [...m.vendors.values()].filter((v) => v.status === 'VERIFIED' && v.ratingCount > 0).sort((a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount);
  res.json(best.slice(0, 4).map((v) => publicSupplier(m, v)));
}));

r.get('/promotions/live', ah(async (req, res) => {
  const place = parse(z.enum(PLACEMENTS), req.query.placement);
  const m = await loadMarket();
  const ctx = { category: req.query.category ? String(req.query.category) : undefined, product: req.query.product ? String(req.query.product) : undefined };
  res.setHeader('Cache-Control', 'no-store');
  res.json({ template: m.placements.get(place)!.template, items: livePromos(m, place, ctx).map((p) => publicPromo(m, p)) });
}));

const trackLimiter = rateLimit({ windowMs: 60_000, limit: config.isTest ? 100_000 : 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests.' } });
const trackSchema = z.object({ visitor: z.string().regex(/^[\w-]{8,64}$/), events: z.array(z.object({ id: z.string().max(60), placement: z.enum(PLACEMENTS), kind: z.enum(['IMPRESSION', 'CLICK']) })).min(1).max(30) });
r.post('/promotions/track', trackLimiter, ah(async (req, res) => {
  const { visitor, events } = parse(trackSchema, req.body);
  let counted = 0;
  // Staff checking the site and automated crawlers are not an audience.
  if (!can(req.user, 'campaign:manage') && !/bot|crawl|spider|slurp|headless/i.test(req.get('user-agent') ?? '')) {
    const t = now().getTime();
    const enabled = new Set((await placementConfigs()).filter((p) => p.enabled).map((p) => p.id));
    for (const e of events) {
      const p = await db().get<Promotion>('promotions', e.id);
      if (!p || p.archivedAt || promoStatus(p, t) !== 'ACTIVE' || !p.placements.includes(e.placement) || !enabled.has(e.placement)) continue;
      // Advertisers looking at their own advertisement do not add to its numbers.
      if (req.user?.vendorId && [p.ownerVendorId, p.vendorId].includes(req.user.vendorId)) continue;
      if (await recordEvent(p.id, e.placement, e.kind, req.user?.id ?? visitor)) counted++;
    }
  }
  res.json({ counted });
}));

// ── Shared by sellers and admins ────────────────────────
async function countsByPromo() {
  const out = new Map<string, PromoCounts>();
  for (const s of await db().list<PromoStat>('promoStats')) {
    const c = out.get(s.promoId) ?? { impressions: 0, clicks: 0 };
    out.set(s.promoId, { impressions: c.impressions + s.impressions, clicks: c.clicks + s.clicks });
  }
  return out;
}
function view(p: Promotion, counts: Map<string, PromoCounts>, m?: Market): PromotionView {
  const c = counts.get(p.id) ?? { impressions: 0, clicks: 0 };
  const subject = p.type === 'PRODUCT' ? m?.products.get(p.productId)?.name : p.type === 'SUPPLIER' ? m?.vendors.get(p.vendorId)?.businessName : undefined;
  return { ...p, status: promoStatus(p, now().getTime()), stats: { ...c, ctr: ctr(c) }, ...(subject ? { subject } : {}) };
}
async function find(id: string) {
  const p = await db().get<Promotion>('promotions', id);
  if (!p) throw notFound('Advertisement not found');
  return p;
}
/** Changes state only if the advertisement is still what the caller looked at, so nobody approves a version they have not seen. */
async function change(req: Request, id: string, action: string, fn: (p: Promotion) => Partial<Promotion>, details: Record<string, unknown> = {}) {
  const seen = typeof req.body?.updatedAt === 'string' ? req.body.updatedAt : undefined;
  const next = await db().transaction(async (tx) => {
    const p = await tx.get<Promotion>('promotions', id);
    if (!p || p.archivedAt) throw notFound('Advertisement not found');
    if (seen && seen !== p.updatedAt) throw conflict('This advertisement was changed since you opened it. Refresh and check it again.');
    const doc: Promotion = { ...p, ...fn(p), updatedAt: new Date(Math.max(now().getTime(), Date.parse(p.updatedAt) + 1)).toISOString() };
    tx.set('promotions', doc);
    return doc;
  });
  await audit(req, `promotion.${action}`, 'promotions', id, details);
  return next;
}
/** Advertisements that were ever submitted or approved are archived so their history and numbers stay; untouched drafts are deleted. */
async function remove(req: Request, p: Promotion) {
  const used = p.state !== 'DRAFT' || Boolean(p.submittedAt || p.reviewedAt);
  if (used) await change(req, p.id, 'archive', () => ({ archivedAt: nowIso() }));
  else { await db().delete('promotions', p.id); await audit(req, 'promotion.delete', 'promotions', p.id, { title: p.title }); }
  return { removed: true, archived: used };
}
/** Sponsored sellers and products take their name from the existing record instead of a typed copy. */
async function resolve(input: PromoInput): Promise<PromoInput> {
  const out = { ...input, productId: input.type === 'PRODUCT' ? input.productId : '', vendorId: input.type === 'SUPPLIER' ? input.vendorId : '' };
  if (input.type !== 'PRODUCT' && input.type !== 'SUPPLIER') return out;
  const product = out.productId ? await db().get<Product>('products', out.productId) : null;
  if (input.type === 'PRODUCT' && !product) throw badRequest('That product was not found.');
  const vendor = await db().get<Vendor>('vendors', product?.vendorId ?? out.vendorId);
  if (!vendor) throw badRequest('That supplier was not found.');
  if (vendor.status !== 'VERIFIED') throw badRequest(`${vendor.businessName} is not a verified seller, so it cannot be promoted as one.`);
  return { ...out, advertiserName: vendor.businessName, title: input.title || product?.name || vendor.businessName, logoFileId: input.logoFileId || vendor.logoFileId || '', linkUrl: '' };
}
async function assertCategories(ids: string[]) {
  for (const id of ids) if (!(await db().get('categories', id))) throw badRequest('One of the chosen categories no longer exists.');
}
const imagesOf = (p: PromoInput) => [p.logoFileId, p.imageFileId, p.mobileImageFileId];
const NO_PAYMENT: Promotion['payment'] = { status: 'NOT_REQUIRED', amount: 0, reference: '', recordedBy: '', recordedAt: '' };
const fresh = (input: PromoInput, source: Promotion['source'], ownerVendorId: string, by: string): Promotion => stamp({
  id: newId('ad_'), ...input, source, ownerVendorId, state: 'DRAFT' as const, reviewNote: '', reviewedBy: '', reviewedAt: '', submittedAt: '', pausedBy: '' as const, payment: NO_PAYMENT, archivedAt: '',
}, by);

// ── Sellers ─────────────────────────────────────────────
async function seller(req: Request) {
  const v = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  if (!v) throw forbidden('Register your vendor business first.');
  if (v.status !== 'VERIFIED') throw forbidden('Your vendor account must be verified before you can advertise.');
  return v;
}
async function mine(req: Request, v: Vendor) {
  const p = await db().get<Promotion>('promotions', req.params.id);
  // Someone else's advertisement looks the same as one that does not exist.
  if (!p || p.source !== 'SELLER' || p.ownerVendorId !== v.id || p.archivedAt) throw notFound('Advertisement not found');
  return p;
}
/** Seller rules that depend on admin settings. Checked when saving and again when submitting, because settings can change in between. */
async function assertSellerRules(input: PromoInput, v: Vendor) {
  const s = await promoSettings();
  if (!s.sellerAdsEnabled) throw forbidden('Seller advertising is switched off at the moment.');
  if (input.type === 'COMPANY') throw badRequest('Promote your business as a sponsored supplier instead.');
  if (input.type === 'PRODUCT') {
    const p = await db().get<Product>('products', input.productId);
    if (p?.vendorId !== v.id) throw forbidden('You can only promote your own products.');
    if (!['ACTIVE', 'OUT_OF_STOCK'].includes(p.status)) throw badRequest('Only products that are approved and published can be promoted.');
  }
  const conf = new Map((await placementConfigs()).map((p) => [p.id, p]));
  const closed = input.placements.filter((p) => !conf.get(p)!.sellerAllowed || !conf.get(p)!.enabled);
  if (closed.length) throw badRequest(`Not open to sellers: ${closed.map((p) => PLACEMENT_INFO[p].label).join(', ')}.`);
  if (daysBetween(input.startAt, input.endAt) > s.maxDays) throw badRequest(`Campaigns can run for at most ${s.maxDays} days.`);
  return { settings: s, conf };
}
async function sellerInput(req: Request, v: Vendor) {
  // Identity and ranking are set by the server whatever the browser sends.
  const input = await resolve(parse(promoSchema, { ...req.body, advertiserName: v.businessName, vendorId: req.body?.type === 'SUPPLIER' ? v.id : '', priority: 10 }));
  await assertSellerRules(input, v);
  await assertImages(imagesOf(input), v.id);
  await assertCategories(input.categoryIds);
  return input;
}

r.get('/promotions/mine', own, ah(async (req, res) => {
  const v = await seller(req);
  const [counts, m] = [await countsByPromo(), await loadMarket()];
  const list = await db().list<Promotion>('promotions', { where: [['ownerVendorId', '==', v.id]] });
  res.json({
    items: list.filter((p) => p.source === 'SELLER').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => view(p, counts, m)),
    settings: m.settings, placements: [...m.placements.values()].filter((p) => p.enabled && p.sellerAllowed),
    products: [...m.products.values()].filter((p) => p.vendorId === v.id && sellable(m, p)).map((p) => ({ id: p.id, name: p.name })),
    vendor: { id: v.id, businessName: v.businessName, description: v.description ?? '', logoFileId: v.logoFileId ?? '' },
  });
}));
r.put('/promotions/mine/logo', own, ah(async (req, res) => {
  const v = await seller(req);
  const { fileId } = parse(z.object({ fileId: z.string().max(60) }), req.body);
  await assertImages([fileId], v.id);
  await db().update('vendors', v.id, { logoFileId: fileId, updatedAt: nowIso() });
  await audit(req, 'vendor.logo', 'vendors', v.id, { fileId });
  res.json({ logoFileId: fileId });
}));
r.post('/promotions/mine', own, ah(async (req, res) => {
  const v = await seller(req);
  const input = await sellerInput(req, v);
  const open = (await db().list<Promotion>('promotions', { where: [['ownerVendorId', '==', v.id]] })).filter((p) => !p.archivedAt);
  if (open.length >= MAX_PER_SELLER) throw badRequest(`You already have ${MAX_PER_SELLER} advertisements. Remove old ones first.`);
  const doc = fresh(input, 'SELLER', v.id, req.user!.id);
  await db().set('promotions', doc);
  await audit(req, 'promotion.create', 'promotions', doc.id, { title: doc.title, source: 'SELLER' });
  res.status(201).json(view(doc, new Map()));
}));
r.put('/promotions/mine/:id', own, ah(async (req, res) => {
  const v = await seller(req);
  const cur = await mine(req, v);
  const input = await sellerInput(req, v);
  // Any edit takes the advertisement back to draft, so visitors only ever see what was approved. An admin's ranking is
  // kept, and an admin's pause cannot be shaken off: the note tells the reviewer.
  const next = await change(req, cur.id, 'update', (p) => ({ ...input, priority: p.priority, state: 'DRAFT', pausedBy: '', reviewNote: p.pausedBy === 'ADMIN' ? 'Was paused by an administrator before this edit.' : p.reviewNote }));
  res.json(view(next, await countsByPromo()));
}));
r.post('/promotions/mine/:id/submit', own, ah(async (req, res) => {
  const v = await seller(req);
  const cur = await mine(req, v);
  const { settings, conf } = await assertSellerRules(cur, v);
  if (Date.parse(cur.endAt) <= now().getTime()) throw badRequest('The expiry date has passed. Choose new dates first.');
  const amount = settings.paymentRequired ? daysBetween(cur.startAt, cur.endAt) * cur.placements.reduce((t, p) => t + conf.get(p)!.dailyRate, 0) : 0;
  const next = await change(req, cur.id, 'submit', (p) => {
    if (p.state !== 'DRAFT' && p.state !== 'REJECTED') throw conflict('This advertisement has already been submitted.');
    const paid = p.payment.status === 'PAID';
    const payment: Promotion['payment'] = paid && p.payment.amount >= amount ? p.payment : amount ? { ...p.payment, status: 'UNPAID', amount } : NO_PAYMENT;
    return { state: 'PENDING', submittedAt: nowIso(), payment };
  });
  const admins = [...(await usersWithRole('ADMIN')), ...(await usersWithRole('SUPER_ADMIN'))];
  await notify(admins.map((a) => a.id), { event: 'promotion.submitted', title: 'Advertisement awaiting approval', body: `${v.businessName}: ${next.title}`, link: '/admin/promotions/approvals' });
  res.json(view(next, await countsByPromo()));
}));
r.post('/promotions/mine/:id/pause', own, ah(async (req, res) => {
  const cur = await mine(req, await seller(req));
  res.json(view(await change(req, cur.id, 'pause', (p) => { if (p.state !== 'APPROVED') throw conflict('Only an approved advertisement can be paused.'); return { state: 'PAUSED', pausedBy: 'SELLER' }; }), await countsByPromo()));
}));
r.post('/promotions/mine/:id/resume', own, ah(async (req, res) => {
  const cur = await mine(req, await seller(req));
  res.json(view(await change(req, cur.id, 'resume', (p) => {
    if (p.state !== 'PAUSED') throw conflict('This advertisement is not paused.');
    if (p.pausedBy !== 'SELLER') throw forbidden('An administrator paused this advertisement. Contact support to have it resumed.');
    return { state: 'APPROVED', pausedBy: '' };
  }), await countsByPromo()));
}));
r.delete('/promotions/mine/:id', own, ah(async (req, res) => res.json(await remove(req, await mine(req, await seller(req))))));

// ── Admin: advertisements ───────────────────────────────
/** Why a live advertisement is not on screen: crowded out by the placement limit, or its place on the site is off. */
function hiddenReasons(m: Market, p: Promotion, sections: HomeSection[]) {
  if (promoStatus(p, now().getTime()) !== 'ACTIVE') return [];
  if (!subjectOk(m, p)) return ['The seller or product behind it is not available in the shop'];
  return p.placements.flatMap((place) => {
    const { label, section } = PLACEMENT_INFO[place];
    if (!m.placements.get(place)!.enabled) return [`${label}: placement is switched off`];
    if (section && !sections.some((s) => s.type === section && s.enabled)) return [`${label}: the "${SECTION_INFO[section].label}" section is not on the homepage`];
    const shown = livePromos(m, place, { category: place === 'SHOP_CATEGORY' ? p.categoryIds[0] ?? m.categories[0]?.id : undefined });
    return shown.some((x) => x.id === p.id) ? [] : [`${label}: the limit of ${m.placements.get(place)!.maxAds} is taken by advertisements with a higher priority`];
  });
}
r.get('/admin/promotions', manage, ah(async (_req, res) => {
  const [counts, m, live, all] = [await countsByPromo(), await loadMarket(), await layout('published'), await db().list<Promotion>('promotions')];
  res.json(all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((p) => ({ ...view(p, counts, m), hidden: p.archivedAt ? [] : hiddenReasons(m, p, live.sections) })));
}));
r.get('/admin/promotions/:id', manage, ah(async (req, res) => res.json(view(await find(req.params.id), await countsByPromo(), await loadMarket()))));

async function adminInput(req: Request) {
  const input = await resolve(parse(promoSchema, req.body));
  await assertImages(imagesOf(input));
  await assertCategories(input.categoryIds);
  return input;
}
r.post('/admin/promotions', manage, ah(async (req, res) => {
  const doc = fresh(await adminInput(req), 'ADMIN', '', req.user!.id);
  await db().set('promotions', doc);
  await audit(req, 'promotion.create', 'promotions', doc.id, { title: doc.title, source: 'ADMIN' });
  res.status(201).json(view(doc, new Map()));
}));
r.put('/admin/promotions/:id', manage, ah(async (req, res) => {
  const cur = await find(req.params.id);
  const input = await adminInput(req);
  if (cur.source === 'SELLER') {
    const subject = input.type === 'PRODUCT' ? (await db().get<Product>('products', input.productId))?.vendorId : input.type === 'SUPPLIER' ? input.vendorId : cur.ownerVendorId;
    if (subject !== cur.ownerVendorId) throw badRequest("A seller's advertisement can only promote that seller.");
  }
  res.json(view(await change(req, cur.id, 'update', () => input), await countsByPromo()));
}));
const tell = async (p: Promotion, title: string, body: string) => {
  const v = p.ownerVendorId ? await db().get<Vendor>('vendors', p.ownerVendorId) : null;
  if (v) await notify([v.ownerUserId], { event: 'promotion.reviewed', title, body, link: '/vendor/advertising' });
};
r.post('/admin/promotions/:id/approve', manage, ah(async (req, res) => {
  const m = await loadMarket();
  const next = await change(req, req.params.id, 'approve', (p) => {
    if (p.state === 'APPROVED' || p.state === 'PAUSED') throw conflict('This advertisement is already approved.');
    if (p.source === 'SELLER' && p.state !== 'PENDING') throw conflict('The seller has not submitted this advertisement.');
    if (Date.parse(p.endAt) <= now().getTime()) throw badRequest('The expiry date has passed. Change the dates first.');
    if (m.settings.paymentRequired && p.payment.status === 'UNPAID') throw badRequest('Record the campaign payment before approving.');
    if (!subjectOk(m, p)) throw badRequest('The seller or product behind this advertisement is not available in the shop.');
    return { state: 'APPROVED', reviewNote: '', reviewedBy: req.user!.id, reviewedAt: nowIso(), pausedBy: '' };
  });
  await tell(next, 'Advertisement approved', `"${next.title}" was approved${promoStatus(next, now().getTime()) === 'ACTIVE' ? ' and is now live' : ' and starts on the scheduled date'}.`);
  res.json(view(next, await countsByPromo()));
}));
r.post('/admin/promotions/:id/reject', manage, ah(async (req, res) => {
  const { note } = parse(z.object({ note: z.string().trim().min(5, 'Give a short reason the advertiser can act on').max(500) }), req.body);
  const next = await change(req, req.params.id, 'reject', (p) => {
    if (p.state === 'DRAFT' || p.state === 'REJECTED') throw conflict('Only a submitted or approved advertisement can be rejected.');
    return { state: 'REJECTED', reviewNote: note, reviewedBy: req.user!.id, reviewedAt: nowIso(), pausedBy: '' };
  }, { note });
  await tell(next, 'Advertisement rejected', `"${next.title}": ${note}`);
  res.json(view(next, await countsByPromo()));
}));
r.post('/admin/promotions/:id/pause', manage, ah(async (req, res) => {
  const next = await change(req, req.params.id, 'pause', (p) => { if (p.state !== 'APPROVED') throw conflict('Only an approved advertisement can be paused.'); return { state: 'PAUSED', pausedBy: 'ADMIN' }; });
  await tell(next, 'Advertisement paused', `"${next.title}" was paused by an administrator.`);
  res.json(view(next, await countsByPromo()));
}));
r.post('/admin/promotions/:id/resume', manage, ah(async (req, res) => {
  res.json(view(await change(req, req.params.id, 'resume', (p) => { if (p.state !== 'PAUSED') throw conflict('This advertisement is not paused.'); return { state: 'APPROVED', pausedBy: '' }; }), await countsByPromo()));
}));
/** Records money that already arrived outside the system (bank transfer, cash). Nothing is charged here. */
r.post('/admin/promotions/:id/payment', requirePerm('finance:manage'), ah(async (req, res) => {
  const { reference } = parse(z.object({ reference: z.string().trim().min(3, 'Enter the bank or receipt reference').max(120) }), req.body);
  res.json(view(await change(req, req.params.id, 'payment', (p) => {
    if (p.payment.status !== 'UNPAID') throw conflict('No payment is due for this advertisement.');
    return { payment: { ...p.payment, status: 'PAID', reference, recordedBy: req.user!.id, recordedAt: nowIso() } };
  }, { reference }), await countsByPromo()));
}));
r.delete('/admin/promotions/:id', manage, ah(async (req, res) => {
  const p = await find(req.params.id);
  if (p.archivedAt) throw notFound('Advertisement not found');
  res.json(await remove(req, p));
}));

// ── Admin: analytics ────────────────────────────────────
r.get('/admin/promo-analytics', manage, ah(async (req, res) => {
  const days = parse(z.coerce.number().int().min(1).max(365).default(30), req.query.days);
  const t = now().getTime();
  const first = nepalDay(t - (days - 1) * 86_400_000);
  const promos = await db().list<Promotion>('promotions');
  const stats = (await db().list<PromoStat>('promoStats')).filter((s) => s.day >= first);
  const zero = (): PromoCounts => ({ impressions: 0, clicks: 0 });
  const add = (a: PromoCounts, b: PromoCounts) => ({ impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks });
  const group = (key: (s: PromoStat) => string) => stats.reduce((out, s) => out.set(key(s), add(out.get(key(s)) ?? zero(), s)), new Map<string, PromoCounts>());
  const row = (c = zero()) => ({ ...c, ctr: ctr(c) });
  const ads = group((s) => s.promoId), places = group((s) => s.placement), series = group((s) => s.day);
  const advertisers = new Map<string, PromoCounts & { ads: number }>();
  for (const p of promos) {
    const a = advertisers.get(p.advertiserName) ?? { ads: 0, ...zero() };
    advertisers.set(p.advertiserName, { ads: a.ads + 1, ...add(a, ads.get(p.id) ?? zero()) });
  }
  const current = promos.filter((p) => !p.archivedAt);
  const status = (s: string) => current.filter((p) => promoStatus(p, t) === s).length;
  res.json({
    days,
    totals: { ads: current.length, active: status('ACTIVE'), pending: status('PENDING'), scheduled: status('APPROVED'), ...row(stats.reduce<PromoCounts>(add, zero())) },
    byAd: promos.filter((p) => !p.archivedAt || ads.has(p.id)).map((p) => ({ id: p.id, title: p.title, advertiser: p.advertiserName, type: p.type, status: p.archivedAt ? 'REMOVED' : promoStatus(p, t), startAt: p.startAt, endAt: p.endAt, ...row(ads.get(p.id)) })).sort((a, b) => b.impressions - a.impressions),
    byPlacement: PLACEMENTS.map((id: Placement) => ({ id, label: PLACEMENT_INFO[id].label, live: current.filter((p) => p.placements.includes(id) && promoStatus(p, t) === 'ACTIVE').length, ...row(places.get(id)) })),
    byAdvertiser: [...advertisers].map(([name, c]) => ({ name, ads: c.ads, ...row({ impressions: c.impressions, clicks: c.clicks }) })).sort((a, b) => b.impressions - a.impressions),
    byDay: Array.from({ length: days }, (_, i) => nepalDay(t - (days - 1 - i) * 86_400_000)).map((day) => ({ day, ...row(series.get(day)) })),
  });
}));

// ── Admin: placements and settings ──────────────────────
r.get('/admin/promo-settings', manage, ah(async (_req, res) => res.json({ settings: await promoSettings(), placements: await placementConfigs() })));
r.put('/admin/promo-settings', manage, ah(async (req, res) => {
  const s = parse(promoSettingsSchema, req.body);
  const cur = await db().get<{ id: string }>('settings', 'promotions');
  await db().set('settings', { ...cur, ...s, id: 'promotions' });
  await audit(req, 'promotion.settings', 'settings', 'promotions', s);
  res.json(s);
}));
r.put('/admin/promo-placements/:id', manage, ah(async (req, res) => {
  const id = parse(z.enum(PLACEMENTS), req.params.id);
  const doc = { id, ...parse(placementSchema, req.body) };
  await db().set('promoPlacements', doc);
  await audit(req, 'promotion.placement', 'promoPlacements', id, doc);
  res.json(doc);
}));

// ── Admin: hero banners ─────────────────────────────────
const bannerList = async () => (await db().list<HeroBanner>('homeBanners')).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
const bannerView = (b: HeroBanner) => ({ ...b, status: bannerStatus(b, now().getTime()) });
r.get('/admin/home-banners', manage, ah(async (_req, res) => res.json((await bannerList()).map(bannerView))));
r.post('/admin/home-banners', manage, ah(async (req, res) => {
  const input = parse(bannerSchema, req.body);
  await assertImages([input.desktopImageFileId, input.mobileImageFileId]);
  const all = await bannerList();
  if (all.length >= 30) throw badRequest('There are already 30 banners. Delete old ones first.');
  const doc: HeroBanner = stamp({ id: newId('hb_'), ...input, order: (all[all.length - 1]?.order ?? -1) + 1 }, req.user!.id);
  await db().set('homeBanners', doc);
  await audit(req, 'banner.create', 'homeBanners', doc.id, { title: doc.title });
  res.status(201).json(bannerView(doc));
}));
r.put('/admin/home-banners/order', manage, ah(async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().max(60)).max(30) }), req.body);
  await db().transaction(async (tx) => {
    const all = await tx.list<HeroBanner>('homeBanners');
    if (ids.length !== all.length || new Set(ids).size !== ids.length || all.some((b) => !ids.includes(b.id))) throw conflict('The banner list changed. Refresh and try again.');
    ids.forEach((id, order) => tx.update('homeBanners', id, { order }));
  });
  await audit(req, 'banner.reorder', 'homeBanners', 'all', { ids });
  res.json((await bannerList()).map(bannerView));
}));
r.put('/admin/home-banners/:id', manage, ah(async (req, res) => {
  const cur = await db().get<HeroBanner>('homeBanners', req.params.id);
  if (!cur) throw notFound('Banner not found');
  const input = parse(bannerSchema, req.body);
  await assertImages([input.desktopImageFileId, input.mobileImageFileId]);
  const doc = { ...cur, ...input, updatedAt: nowIso() };
  await db().set('homeBanners', doc);
  await audit(req, 'banner.update', 'homeBanners', doc.id, { title: doc.title, enabled: doc.enabled });
  res.json(bannerView(doc));
}));
r.delete('/admin/home-banners/:id', manage, ah(async (req, res) => {
  const cur = await db().get<HeroBanner>('homeBanners', req.params.id);
  if (!cur) throw notFound('Banner not found');
  await db().delete('homeBanners', cur.id);
  await audit(req, 'banner.delete', 'homeBanners', cur.id, { title: cur.title });
  res.json({ ok: true });
}));

// ── Admin: homepage section builder ─────────────────────
async function assertSections(sections: HomeSection[]) {
  await assertImages(sections.flatMap((s) => [s.imageFileId, ...s.cards.map((c) => c.imageFileId)]));
  const m = await loadMarket();
  for (const s of sections) {
    const name = s.title || SECTION_INFO[s.type].label;
    if (s.productIds.some((id) => !sellable(m, m.products.get(id)))) throw badRequest(`"${name}" contains a product that is not available in the shop. Remove it first.`);
    if (s.vendorIds.some((id) => m.vendors.get(id)?.status !== 'VERIFIED')) throw badRequest(`"${name}" contains a supplier that is not verified. Remove it first.`);
    if (s.categoryId && !m.categories.some((c) => c.id === s.categoryId)) throw badRequest(`The category chosen for "${name}" no longer exists.`);
  }
}
r.get('/admin/home-layout', manage, ah(async (_req, res) => {
  const [draft, published] = [await layout('draft'), await layout('published')];
  res.json({ draft, published, changed: !sameData(draft.sections, published.sections) });
}));
/** The starting layout, loaded into the builder only: nothing changes until it is saved and published. */
r.get('/admin/home-layout/default', manage, (_req, res) => { res.json({ sections: DEFAULT_SECTIONS }); });
r.post('/admin/home-layout/preview', manage, ah(async (req, res) => {
  const { sections } = parse(z.object({ sections: z.array(sectionSchema).max(40) }), req.body);
  res.json(await buildHome(sections));
}));
r.put('/admin/home-layout', manage, ah(async (req, res) => {
  const { version, sections } = parse(layoutSchema, req.body);
  await assertSections(sections);
  const doc = await db().transaction(async (tx) => {
    const cur = await tx.get<HomeLayout>('homeLayouts', 'draft');
    if ((cur?.version ?? 0) !== version) throw conflict('Another administrator changed the homepage draft. Reload to see their changes.');
    const next: HomeLayout = { id: 'draft', version: version + 1, sections, updatedAt: nowIso(), updatedBy: req.user!.id };
    tx.set('homeLayouts', next);
    return next;
  });
  await audit(req, 'homepage.draft', 'homeLayouts', 'draft', { version: doc.version, sections: sections.length });
  res.json(doc);
}));
r.post('/admin/home-layout/publish', manage, ah(async (req, res) => {
  const { version } = parse(z.object({ version: z.number().int().min(1) }), req.body);
  await assertSections((await layout('draft')).sections);
  const doc = await db().transaction(async (tx) => {
    const draft = await tx.get<HomeLayout>('homeLayouts', 'draft');
    if (draft?.version !== version) throw conflict('The draft changed since you opened it. Reload and check it again.');
    const next: HomeLayout = { ...draft, id: 'published', updatedAt: nowIso(), updatedBy: req.user!.id };
    tx.set('homeLayouts', next);
    return next;
  });
  await audit(req, 'homepage.publish', 'homeLayouts', 'published', { version, sections: doc.sections.map((s) => `${s.type}${s.enabled ? '' : ' (off)'}`) });
  res.json(doc);
}));

export default r;
