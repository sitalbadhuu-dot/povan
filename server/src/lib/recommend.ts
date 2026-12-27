// Recommendations for buyers and sellers, worked out from records already on the platform: orders, wishlists, recent
// views and searches, open requirements and stock. No outside service, no invented numbers: every suggestion carries the
// reason it was made, and demand figures appear only when at least MIN_DEMAND separate shopper-days are behind them.
import crypto from 'node:crypto';
import { config } from '../config';
import { db, type Store } from '../db';
import { now, nowIso, stamp } from './core';
import { activityOf, currentControl, preferencesOf } from './accounts';
import { featureAccess } from './features';
import { approvedVendorOf, quoteOf, vendorMaySee } from './constructionMarket';
import { OPEN_STATUSES, timeStatus, vendorEligibility } from '../routes/procurementAccess';
import { sellsIn } from '../../../shared/calc';
import { ROOT_FEATURE } from '../../../shared/features';
import { NEED_GROUPS, type ConstructionRequirement } from '../../../shared/constructionMarket';
import {
  BUYER_SECTIONS, DEMAND_DAYS, DEMAND_KEEP_DAYS, MIN_DEMAND, SELLER_SECTIONS,
  type BuyerRecSection, type BuyerSection, type DemandStat, type SellerCategories, type SellerRecSection, type SellerSection, type SellerTip, type UserActivity,
} from '../../../shared/accounts';
import { dealLive, offerStatus, type BulkOffer } from '../../../shared/bulk';
import type { ConstructionProfile } from '../../../shared/construction';
import type { Bid, Category, Order, Product, Requirement, User, Vendor } from '../../../shared/types';

const DAY = 86_400_000;
const ago = (days: number) => new Date(now().getTime() - days * DAY).toISOString();

// ───────────────────────── Shared market snapshot ─────────────────────────
type Listing = Product & { vendorName?: string };
interface Market {
  /** Approved, in stock, from verified sellers. */
  products: Listing[];
  byId: Map<string, Listing>;
  vendors: Map<string, Vendor>;
  categories: Map<string, Category>;
  /** Units sold per product in the last 30 days (cancelled orders excluded). */
  sold: Map<string, number>;
}
/** Every dashboard needs the same catalogue, so it is read at most once a minute. */
const MARKET_TTL_MS = config.isTest ? 0 : 60_000;
let snapshot: { store: Store; at: number; value: Promise<Market> } | null = null;

export function market(): Promise<Market> {
  const store = db();
  if (snapshot?.store === store && Date.now() - snapshot.at < MARKET_TTL_MS) return snapshot.value;
  const value = loadMarket();
  snapshot = { store, at: Date.now(), value };
  value.catch(() => { snapshot = null; });
  return value;
}
async function loadMarket(): Promise<Market> {
  const [products, vendorList, cats, orders] = await Promise.all([
    db().list<Product>('products', { where: [['status', '==', 'ACTIVE']] }), db().list<Vendor>('vendors'), db().list<Category>('categories'),
    db().list<Order>('orders', { where: [['createdAt', '>=', ago(DEMAND_DAYS)]] }),
  ]);
  const vendors = new Map(vendorList.map((v) => [v.id, v]));
  const live = products.filter((p) => p.stock > 0 && vendors.get(p.vendorId)?.status === 'VERIFIED').map((p) => ({ ...p, vendorName: vendors.get(p.vendorId)!.businessName }));
  const sold = new Map<string, number>();
  for (const o of orders) if (o.status !== 'CANCELLED') for (const i of o.items) sold.set(i.productId, (sold.get(i.productId) ?? 0) + i.quantity);
  return { products: live, byId: new Map(live.map((p) => [p.id, p])), vendors, categories: new Map(cats.map((c) => [c.id, c])), sold };
}

/** Admin switches on the category (and its parent) decide whether it may be recommended to a side of the market. */
function categoryAllowed(m: Market, id: string | undefined, side: 'buyer' | 'seller'): boolean {
  const c = id ? m.categories.get(id) : undefined;
  if (!c || c.active === false || (side === 'buyer' ? c.recommendToBuyers : c.recommendToSellers) === false) return false;
  return !c.parentId || !m.categories.has(c.parentId) || categoryAllowed(m, c.parentId, side);
}
const parentOf = (m: Market, id: string) => m.categories.get(id)?.parentId ?? '';
const within = (m: Market, ids: string[], categoryId: string) => ids.includes(categoryId) || ids.includes(parentOf(m, categoryId));

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
function matchesTerm(m: Market, p: Product, term: string) {
  const hay = `${p.name} ${m.categories.get(p.categoryId)?.name ?? ''}`.toLowerCase();
  return words(term).every((w) => hay.includes(w));
}
/** The category a search most likely meant: a category of that name, else the one most matching products belong to. */
function categoryOfTerm(m: Market, term: string): string | undefined {
  const named = [...m.categories.values()].find((c) => c.active !== false && words(term).every((w) => c.name.toLowerCase().includes(w)));
  if (named) return named.id;
  const n = new Map<string, number>();
  for (const p of m.products) if (matchesTerm(m, p, term)) n.set(p.categoryId, (n.get(p.categoryId) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ───────────────────────── Recording activity ─────────────────────────
const MAX_VIEWS = 60;
const MAX_SEARCHES = 40;
/** Searches that look like contact details or long numbers are not kept. */
const PRIVATE_TERM = /@|\d{6,}/;
const normalise = (q: string) => words(q.replace(/[^\p{L}\p{N}\p{M}\s&+.-]/gu, ' ')).join(' ').slice(0, 60);
const statId = (parts: string[]) => `ds_${crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24)}`;

export const homeDistrict = (u: User) => (u.addresses.find((a) => a.isDefault) ?? u.addresses[0])?.district;

/**
 * Keeps a short personal history and, once per person per day, adds to an anonymous daily counter.
 * The counter holds no user id. Nothing is recorded when the person has turned personalization off.
 */
export async function recordActivity(user: User, input: { type: 'VIEW'; productId: string } | { type: 'SEARCH'; q: string }): Promise<boolean> {
  const prefs = await preferencesOf(user.id);
  if (!prefs.personalization) return false;
  const m = await market();
  const day = nowIso().slice(0, 10);
  let key: string;
  let categoryId: string | undefined;
  if (input.type === 'VIEW') {
    const p = m.byId.get(input.productId) ?? await db().get<Product>('products', input.productId);
    // Sellers looking at their own listing are not demand.
    if (!p || p.vendorId === user.vendorId || !['ACTIVE', 'OUT_OF_STOCK'].includes(p.status)) return false;
    key = p.id; categoryId = p.categoryId;
  } else {
    if (PRIVATE_TERM.test(input.q.replace(/[\s-]/g, ''))) return false;
    key = normalise(input.q);
    if (key.length < 2) return false;
    categoryId = categoryOfTerm(m, key);
  }
  const district = prefs.district || homeDistrict(user) || '';
  await db().transaction(async (tx) => {
    const a = (await tx.get<UserActivity>('userActivity', user.id)) ?? { id: user.id, views: [], searches: [] };
    const id = statId([day, input.type, key, district]);
    const stat = await tx.get<DemandStat>('demandStats', id);
    const seen = input.type === 'VIEW' ? a.views.find((v) => v.productId === key) : a.searches.find((s) => s.q === key);
    if (input.type === 'VIEW') a.views = [{ productId: key, at: nowIso() }, ...a.views.filter((v) => v.productId !== key)].slice(0, MAX_VIEWS);
    else a.searches = [{ q: key, at: nowIso() }, ...a.searches.filter((s) => s.q !== key)].slice(0, MAX_SEARCHES);
    tx.set('userActivity', a);
    if (seen?.at.slice(0, 10) === day) return; // already counted today
    if (stat) tx.update('demandStats', id, { count: stat.count + 1, updatedAt: nowIso() });
    else tx.set('demandStats', stamp({ id, day, kind: input.type, key, count: 1, ...(categoryId ? { categoryId } : {}), ...(district ? { district } : {}) }) as DemandStat);
  });
  return true;
}

export async function purgeDemand() {
  for (const s of await db().list<DemandStat>('demandStats', { where: [['day', '<', ago(DEMAND_KEEP_DAYS).slice(0, 10)]] })) await db().delete('demandStats', s.id);
}

// ───────────────────────── Buyer ─────────────────────────
export async function buyerRecommendations(user: User, limit = 8): Promise<{ enabled: boolean; personal: boolean; sections: BuyerRecSection[] }> {
  const ctl = currentControl().recommendations;
  if (!ctl.buyer) return { enabled: false, personal: false, sections: [] };
  const [m, prefs] = await Promise.all([market(), preferencesOf(user.id)]);
  const personal = prefs.personalization;
  const [activity, orders, requirements] = personal
    ? await Promise.all([activityOf(user.id), db().list<Order>('orders', { where: [['userId', '==', user.id]] }), db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', user.id]] })])
    : [{ id: user.id, views: [], searches: [] } as UserActivity, [] as Order[], [] as ConstructionRequirement[]];

  const nowMs = now().getTime();
  const hidden = new Set(prefs.hiddenCategoryIds);
  const isHidden = (c: string) => hidden.has(c) || hidden.has(parentOf(m, c));
  const allowed = (p: Product) => p.vendorId !== user.vendorId && categoryAllowed(m, p.categoryId, 'buyer') && !isHidden(p.categoryId);
  const priced = (p: Product) => (prefs.priceMin == null || p.price >= prefs.priceMin) && (prefs.priceMax == null || p.price <= prefs.priceMax);
  const pool = m.products.filter((p) => allowed(p) && priced(p));

  const bought = orders.filter((o) => o.status !== 'CANCELLED').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).flatMap((o) => o.items);
  const boughtIds = new Set(bought.map((i) => i.productId));
  const viewed = activity.views.map((v) => m.byId.get(v.productId)).filter((p): p is Listing => Boolean(p));

  // Interest per category: buying counts most, then favourites, wishlist, searches and views.
  const interest = new Map<string, { score: number; why: string }>();
  const add = (id: string | undefined, score: number, why: string) => {
    if (!id || isHidden(id)) return;
    const cur = interest.get(id);
    interest.set(id, { score: (cur?.score ?? 0) + score, why: cur?.why ?? why });
  };
  const purchases = new Map<string, number>();
  for (const id of boughtIds) {
    // A product that is off sale now still says what the person buys.
    const c = (m.byId.get(id) ?? await db().get<Product>('products', id))?.categoryId;
    if (c) purchases.set(c, (purchases.get(c) ?? 0) + bought.filter((i) => i.productId === id).length);
  }
  for (const [c, n] of purchases) add(c, n * 5, n > 1 ? `You bought from this category ${n} times` : 'You bought from this category');
  if (personal) {
    for (const c of prefs.favouriteCategoryIds) add(c, 6, 'You chose this category');
    for (const id of user.wishlist) add(m.byId.get(id)?.categoryId, 3, 'From your wishlist');
    for (const s of activity.searches.slice(0, 10)) add(categoryOfTerm(m, s.q), 2, `You searched for “${s.q}”`);
    for (const p of viewed.slice(0, 20)) add(p.categoryId, 1, 'You viewed products here');
  }
  const score = (p: Product) => Math.max(interest.get(p.categoryId)?.score ?? 0, (interest.get(parentOf(m, p.categoryId))?.score ?? 0) / 2);
  const units = (p: Product) => m.sold.get(p.id) ?? 0;

  const out: BuyerRecSection[] = [];
  const push = (key: BuyerSection, reason: string, items: Omit<BuyerRecSection, 'key' | 'title' | 'reason'>) => {
    if (ctl.buyerSectionsOff.includes(key)) return;
    if ((items.products ?? items.vendors ?? items.categories ?? []).length) out.push({ key, title: BUYER_SECTIONS[key], reason, ...items });
  };

  push('recentlyViewed', 'Products you opened recently', { products: viewed.filter(allowed).slice(0, limit) });

  const last = bought.find((i) => m.byId.has(i.productId)) ?? bought[0];
  if (last) {
    const lastCat = m.byId.get(last.productId)?.categoryId;
    push('fromPurchases', `Because you bought ${last.name}`, {
      products: pool.filter((p) => !boughtIds.has(p.id) && purchases.has(p.categoryId))
        .sort((a, b) => Number(b.categoryId === lastCat) - Number(a.categoryId === lastCat) || units(b) - units(a) || b.rating - a.rating).slice(0, limit),
    });
  }

  const anchor = viewed.find(allowed) ?? (personal ? user.wishlist.map((id) => m.byId.get(id)).find((p) => p && allowed(p)) : undefined);
  if (anchor) {
    const parent = parentOf(m, anchor.categoryId);
    push('similar', `Similar to ${anchor.name}`, {
      products: pool.filter((p) => p.id !== anchor.id && (p.categoryId === anchor.categoryId || (parent && parentOf(m, p.categoryId) === parent)))
        .sort((a, b) => Number(b.categoryId === anchor.categoryId) - Number(a.categoryId === anchor.categoryId) || Math.abs(a.price - anchor.price) - Math.abs(b.price - anchor.price)).slice(0, limit),
    });
  }

  const liked = [...interest].sort((a, b) => b[1].score - a[1].score);
  push('categories', 'Based on what you buy, save, search and view', {
    categories: liked.filter(([id]) => categoryAllowed(m, id, 'buyer')).slice(0, limit).map(([id, v]) => {
      const c = m.categories.get(id)!;
      return { id, name: c.name, imageUrl: c.imageFileId ? `/api/files/${c.imageFileId}` : undefined, why: v.why };
    }),
  });

  push('trending', `Most ordered in the last ${DEMAND_DAYS} days`, { products: pool.filter((p) => units(p) > 0).sort((a, b) => units(b) - units(a)).slice(0, limit) });
  push('bulkDeals', interest.size ? 'Bulk listings, your categories first' : 'Open bulk listings from verified sellers', {
    products: pool.filter((p) => dealLive(p.bulkDeal, nowMs)).sort((a, b) => score(b) - score(a) || b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit),
  });
  push('offers', interest.size ? 'Discounted now, your categories first' : 'Discounted now', {
    products: pool.filter((p) => p.discountPercent > 0).sort((a, b) => score(b) - score(a) || b.discountPercent - a.discountPercent).slice(0, limit),
  });

  // Vendors: sellers you bought from, then sellers active in your categories.
  const card = (v: Vendor, why: string) => ({ id: v.id, name: v.businessName, slug: v.slug, district: v.district, rating: v.rating, ratingCount: v.ratingCount, why });
  const verified = [...m.vendors.values()].filter((v) => v.status === 'VERIFIED' && v.id !== user.vendorId);
  const from = new Set(bought.map((i) => i.vendorId));
  const top = liked.slice(0, 5).map(([id]) => id);
  const sells = (v: Vendor) => top.filter((c) => within(m, v.categories, c));
  push('vendors', 'Verified sellers that match what you buy', {
    vendors: verified.map((v) => ({ v, hits: sells(v) })).filter((x) => from.has(x.v.id) || x.hits.length)
      .sort((a, b) => Number(from.has(b.v.id)) - Number(from.has(a.v.id)) || b.hits.length - a.hits.length || b.v.rating - a.v.rating).slice(0, limit)
      .map((x) => card(x.v, from.has(x.v.id) ? 'You bought from this seller' : `Sells ${x.hits.map((c) => m.categories.get(c)?.name).filter(Boolean).slice(0, 2).join(', ')}`)),
  });
  const district = prefs.useLocation ? prefs.district || homeDistrict(user) : undefined;
  if (district) push('nearbyVendors', `Verified sellers based in ${district}`, {
    vendors: verified.filter((v) => v.district === district).sort((a, b) => b.rating - a.rating).slice(0, limit).map((v) => card(v, `Based in ${district}`)),
  });

  if ((await featureAccess(user, ROOT_FEATURE)).available) {
    const open = requirements.filter((r) => r.status === 'OPEN');
    const material = open.find((r) => r.needType === 'MATERIALS');
    const isMaterial = (p: Product) => within(m, ['c_construction'], p.categoryId) || m.categories.get(p.categoryId)?.vertical === 'CONSTRUCTION';
    const wants = material ? words(`${material.category} ${material.title}`).filter((w) => w.length > 3) : [];
    const hits = (p: Product) => wants.filter((w) => p.name.toLowerCase().includes(w)).length;
    push('constructionMaterials', material ? `For your requirement ${material.ref}` : 'Available from verified sellers', {
      products: pool.filter(isMaterial).sort((a, b) => hits(b) - hits(a) || units(b) - units(a)).slice(0, limit),
    });
    const need = open.find((r) => r.needType !== 'MATERIALS') ?? open[0];
    if (need) {
      const groups = NEED_GROUPS[need.needType];
      const near = (p: ConstructionProfile) => p.serviceDistricts.includes(need.location.district);
      const profiles = (await db().list<ConstructionProfile>('constructionProfiles', { where: [['verification', '==', 'VERIFIED']] })).filter((p) => p.services?.some((g) => groups.includes(g)));
      push('constructionServices', `Approved vendors for your requirement ${need.ref}`, {
        vendors: profiles.flatMap((p) => { const v = m.vendors.get(p.vendorId); return v?.status === 'VERIFIED' && v.id !== user.vendorId ? [{ p, v }] : []; })
          .sort((a, b) => Number(near(b.p)) - Number(near(a.p)) || b.v.rating - a.v.rating).slice(0, limit)
          .map((x) => card(x.v, near(x.p) ? `Works in ${need.location.district}` : x.p.headline)),
      });
    }
  }
  return { enabled: true, personal, sections: out };
}

// ───────────────────────── Seller ─────────────────────────
export async function sellerRecommendations(user: User, vendor: Vendor): Promise<{ enabled: boolean; sections: SellerRecSection[]; categories: SellerCategories | null }> {
  const ctl = currentControl().recommendations;
  if (!ctl.seller) return { enabled: false, sections: [], categories: null };
  const nowMs = now().getTime();
  const [m, mine, stats, offers, orders, requirements, myBids, av] = await Promise.all([
    market(), db().list<Product>('products', { where: [['vendorId', '==', vendor.id]] }),
    db().list<DemandStat>('demandStats', { where: [['day', '>=', ago(DEMAND_DAYS).slice(0, 10)]] }),
    db().list<BulkOffer>('bulkOffers', { where: [['vendorId', '==', vendor.id]] }),
    db().list<Order>('orders', { where: [['vendorIds', 'array-contains', vendor.id]] }),
    db().list<Requirement>('requirements', { where: [['status', 'in', [...OPEN_STATUSES]]] }),
    db().list<Bid>('bids', { where: [['vendorId', '==', vendor.id]] }), approvedVendorOf(user),
  ]);
  const live = mine.filter((p) => p.status === 'ACTIVE' && p.stock > 0);
  const listed = mine.filter((p) => p.status === 'ACTIVE' || p.status === 'OUT_OF_STOCK');
  const ok = (id: string | undefined) => categoryAllowed(m, id, 'seller');
  const name = (id: string) => m.categories.get(id)?.name ?? 'this category';

  // Demand in the area this seller serves. Shoppers without a known district count only for nationwide sellers.
  const areas = vendor.serviceAreas.map((a) => a.trim().toLowerCase()).filter(Boolean);
  const nationwide = areas.some((a) => a === 'nationwide' || a === 'all');
  const serves = (d?: string) => Boolean(d && areas.some((a) => a.includes(d.toLowerCase()) || d.toLowerCase().includes(a)));
  const inArea = stats.filter((s) => nationwide || serves(s.district));
  const where = nationwide ? 'on the marketplace' : 'in your service area';
  const basis = (n: number, what: string) => `${n} ${what} ${where} in the last ${DEMAND_DAYS} days`;
  const half = ago(DEMAND_DAYS / 2).slice(0, 10);
  const tally = (list: DemandStat[], by: (s: DemandStat) => string | undefined) => {
    const t = new Map<string, { n: number; recent: number; categoryId?: string }>();
    for (const s of list) {
      const k = by(s);
      if (!k) continue;
      const c = t.get(k) ?? { n: 0, recent: 0, categoryId: s.categoryId };
      c.n += s.count;
      if (s.day >= half) c.recent += s.count;
      t.set(k, c);
    }
    return [...t].filter(([, v]) => v.n >= MIN_DEMAND).sort((a, b) => b[1].n - a[1].n);
  };
  const searches = inArea.filter((s) => s.kind === 'SEARCH');
  const views = inArea.filter((s) => s.kind === 'VIEW');
  const terms = tally(searches, (s) => s.key);
  const catSearches = tally(searches, (s) => s.categoryId).filter(([c]) => ok(c));
  const catViews = new Map(tally(views, (s) => s.categoryId));
  const productViews = new Map(tally(stats.filter((s) => s.kind === 'VIEW'), (s) => s.key).map(([k, v]) => [k, v.n]));
  const viewsOf = (p: Product) => productViews.get(p.id) ?? 0;
  const soldRecently = new Set(orders.filter((o) => o.status !== 'CANCELLED' && o.createdAt >= ago(DEMAND_DAYS)).flatMap((o) => o.items.map((i) => i.productId)));

  const out: SellerRecSection[] = [];
  const push = (key: SellerSection, tips: SellerTip[]) => { if (tips.length && !ctl.sellerSectionsOff.includes(key)) out.push({ key, title: SELLER_SECTIONS[key], tips: tips.slice(0, 5) }); };
  const tip = (id: string, title: string, detail: string, why: string, link: string, action: string): SellerTip => ({ id, title, detail, basis: why, link, action });

  push('unansweredBids', offers.filter((o) => offerStatus(o, nowMs) === 'PENDING').sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
    .map((o) => tip(o.id, `${o.ref}: ${o.quantity} ${o.unit} of ${o.productName}`, 'A customer is waiting for your answer.', `The offer lapses on ${o.expiresAt.slice(0, 10)}`, '/vendor/bulk-bids', 'Answer')));

  const lowAt = vendor.lowStockAt ?? 5;
  push('lowStock', listed.filter((p) => p.stock <= lowAt).sort((a, b) => a.stock - b.stock || b.soldCount - a.soldCount)
    .map((p) => tip(p.id, p.name, p.stock === 0 ? 'Out of stock: customers cannot order it.' : `Only ${p.stock} ${p.unit} left.`, `Your low-stock level is ${lowAt}`, '/vendor/inventory', 'Update stock')));

  const dealOn = (p: Product) => dealLive(p.bulkDeal, nowMs);
  push('highDemand', terms.flatMap(([term, d]) => {
    const own = live.filter((p) => matchesTerm(m, p, term));
    const label = term.charAt(0).toUpperCase() + term.slice(1);
    const lead = d.recent > d.n - d.recent ? `${label} is receiving increased buyer interest.` : `Buyers are searching for ${term}.`;
    const why = basis(d.n, 'searches');
    if (own.some(dealOn)) return [tip(`t:${term}`, label, `${lead} Your bulk listing covers it: keep enough stock available.`, why, '/vendor/inventory', 'Check stock')];
    if (own.length) return [tip(`t:${term}`, label, `${lead} Consider listing available stock in Bulk Deals.`, why, '/vendor/bulk-listings', 'Create bulk listing')];
    if (d.categoryId && ok(d.categoryId) && within(m, vendor.categories, d.categoryId)) return [tip(`t:${term}`, label, `${lead} You sell in ${name(d.categoryId)} but have no matching product in stock.`, why, '/vendor/products/new', 'Add product')];
    return [];
  }));

  push('risingCategories', catSearches.filter(([c, d]) => within(m, vendor.categories, c) && d.recent > d.n - d.recent)
    .map(([c, d]) => tip(`c:${c}`, name(c), `${d.recent} of ${d.n} searches came in the last ${DEMAND_DAYS / 2} days.`, basis(d.n, 'searches'), '/vendor/products/new', 'Add product')));

  const quoted = new Set(myBids.filter((b) => b.status !== 'DRAFT').map((b) => b.requirementId));
  const openReqs: Requirement[] = [];
  for (const r of requirements) {
    if (quoted.has(r.id) || timeStatus(r, 0) === 'CLOSED' || !ok(r.categoryId) || !(within(m, vendor.categories, r.categoryId) || sellsIn(vendor.categories, r))) continue;
    if ((await vendorEligibility(vendor, r)).ok) openReqs.push(r);
  }
  push('bulkRequests', openReqs.sort((a, b) => a.bidDeadline.localeCompare(b.bidDeadline))
    .map((r) => tip(r.id, r.title, 'New requirement matches your products. Submit a quotation.', `${r.quantity} ${r.unit} · ${name(r.categoryId)} · closes ${r.bidDeadline.slice(0, 10)}`, `/vendor/opportunities/${r.id}`, 'Open requirement')));

  if (av && (await featureAccess(user, 'construction.vendorBidding')).available) {
    const near = (r: ConstructionRequirement) => av.profile.serviceDistricts.includes(r.location.district);
    const projects: ConstructionRequirement[] = [];
    for (const r of await db().list<ConstructionRequirement>('constructionRequirements', { where: [['status', '==', 'OPEN']] })) {
      if (r.customerUserId !== user.id && vendorMaySee(av, r, false) && !(await quoteOf(r.id, vendor.id))) projects.push(r);
    }
    push('constructionProjects', projects.sort((a, b) => Number(near(b)) - Number(near(a)) || b.createdAt.localeCompare(a.createdAt))
      .map((r) => tip(r.id, r.title, 'New requirement matches your services. Submit a quotation.', `${r.category} · ${r.location.district}${near(r) ? ' (your area)' : ''} · ${r.quoteCount} quotation(s) so far`, `/vendor/construction/${r.id}`, 'Open requirement')));
  }

  const rivals = (c: string) => new Set(m.products.filter((p) => p.categoryId === c && p.vendorId !== vendor.id).map((p) => p.vendorId)).size;
  push('lowCompetition', catSearches.filter(([c]) => within(m, vendor.categories, c) && rivals(c) <= 2)
    .map(([c, d]) => tip(`l:${c}`, name(c), rivals(c) === 0 ? 'No other seller has stock in this category.' : `Only ${rivals(c)} other seller(s) have stock in this category.`, basis(d.n, 'searches'), '/vendor/products/new', 'Add product')));

  const viewedNotSold = live.filter((p) => viewsOf(p) >= MIN_DEMAND * 2 && !soldRecently.has(p.id));
  push('priceReview', viewedNotSold.sort((a, b) => viewsOf(b) - viewsOf(a))
    .map((p) => tip(`p:${p.id}`, p.name, 'Shoppers open this product but nobody ordered it. Check that the price is competitive.', `${viewsOf(p)} views and no orders in the last ${DEMAND_DAYS} days`, '/vendor/discounts', 'Review price')));

  push('bulkOpportunities', live.filter((p) => !dealOn(p) && !p.variants.length && p.stock >= 50).sort((a, b) => b.stock - a.stock)
    .map((p) => tip(`b:${p.id}`, p.name, 'You have enough stock to offer this in larger quantities.', `${p.stock} ${p.unit} in stock${p.soldCount ? `, ${p.soldCount} sold so far` : ''}`, '/vendor/bulk-listings', 'Create bulk listing')));

  push('promotions', live.filter((p) => p.discountPercent === 0 && p.stock >= 10 && p.createdAt <= ago(DEMAND_DAYS) && !soldRecently.has(p.id) && !viewedNotSold.includes(p))
    .sort((a, b) => b.stock * b.price - a.stock * a.price)
    .map((p) => tip(`d:${p.id}`, p.name, 'A discount or a sponsored listing could help this product sell.', `${p.stock} ${p.unit} in stock and no orders in the last ${DEMAND_DAYS} days`, '/vendor/discounts', 'Set a discount')));

  // Category insights
  const counts = new Map<string, number>();
  for (const p of listed) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  const reqCounts = new Map<string, number>();
  for (const r of openReqs) reqCounts.set(r.categoryId, (reqCounts.get(r.categoryId) ?? 0) + 1);
  const categories: SellerCategories | null = ctl.sellerSectionsOff.includes('categories') ? null : {
    yours: [...new Set([...vendor.categories, ...counts.keys()])].filter((c) => m.categories.has(c)).map((c) => ({ id: c, name: name(c), products: counts.get(c) ?? 0 })).sort((a, b) => b.products - a.products),
    inDemand: catSearches.slice(0, 8).map(([c, d]) => ({ id: c, name: name(c), searches: d.n, views: catViews.get(c)?.n ?? 0 })),
    withRequirements: [...reqCounts].map(([c, n]) => ({ id: c, name: name(c), open: n })).sort((a, b) => b.open - a.open),
    suggested: catSearches.filter(([c]) => !within(m, vendor.categories, c)).slice(0, 5).map(([c, d]) => ({ id: c, name: name(c), why: basis(d.n, 'searches') })),
  };
  return { enabled: true, sections: out, categories };
}
