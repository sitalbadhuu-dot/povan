// Homepage, banners and sponsored advertisements: everything the routes share. Which advertisement is live is decided
// here from the stored state and the dates, so a campaign starts and expires on time without a background job.
import crypto from 'node:crypto';
import { db } from '../db';
import { badRequest, now, nowIso, stamp } from './core';
import { DEFAULT_SETTINGS, getSettings } from './services';
import { isPublic } from '../routes/catalog';
import {
  bannerStatus, DEFAULT_DESIGN, DEFAULT_PROMO_SETTINGS, DEFAULT_SECTIONS, HERO_PRODUCTS, HERO_VENDORS, PLACEMENT_INFO, PLACEMENTS, PROMO_IMAGE_MAX_BYTES, PROMO_IMAGE_TYPES, promoStatus, SECTION_INFO,
  type HeroBanner, type HomeLayout, type HomeSection, type HomeView, type Placement, type PlacementConfig, type PromoSettings, type Promotion, type PublicBanner, type PublicPromo, type PublicSection, type PublicSupplier,
} from '../../../shared/promotions';
import type { Brand, CardProduct, Category, Product, StoredFile, User, Vendor } from '../../../shared/types';

export const imageUrl = (id?: string) => (id ? `/api/files/${id}` : '');

/** Every picture must be an uploaded PUBLIC image. With `vendorId`, it must also have been uploaded by that seller's own team. */
export async function assertImages(ids: string[], vendorId?: string) {
  for (const id of new Set(ids.filter(Boolean))) {
    const f = await db().get<StoredFile>('files', id);
    if (!f || f.scope.kind !== 'PUBLIC') throw badRequest('An image was not found. Upload it again.');
    if (!PROMO_IMAGE_TYPES.includes(f.mimeType)) throw badRequest('Images must be PNG, JPEG or WEBP.');
    if (f.size > PROMO_IMAGE_MAX_BYTES) throw badRequest(`Images must be ${PROMO_IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller.`);
    if (vendorId && (await db().get<User>('users', f.ownerUserId))?.vendorId !== vendorId) throw badRequest('Use an image uploaded from your own account.');
  }
}

// ── Configuration ───────────────────────────────────────
export async function promoSettings(): Promise<PromoSettings> {
  const s = await db().get<PromoSettings & { id: string }>('promoSettings', 'promotions');
  return { ...DEFAULT_PROMO_SETTINGS, ...Object.fromEntries(Object.keys(DEFAULT_PROMO_SETTINGS).filter((k) => s && k in s).map((k) => [k, s![k as keyof PromoSettings]])) };
}
export async function placementConfigs(): Promise<PlacementConfig[]> {
  const saved = new Map((await db().list<PlacementConfig>('promoPlacements')).map((p) => [p.id, p]));
  return PLACEMENTS.map((id) => ({ id, enabled: true, maxAds: PLACEMENT_INFO[id].maxAds, template: PLACEMENT_INFO[id].template, sellerAllowed: true, dailyRate: 0, ...saved.get(id) }));
}
export async function layout(id: HomeLayout['id']): Promise<HomeLayout> {
  return (await db().get<HomeLayout>('homeLayouts', id)) ?? { id, version: 0, sections: DEFAULT_SECTIONS, updatedAt: '', updatedBy: '' };
}

/** One-time import of the banners that used to live in the platform settings. Nothing is removed from the settings. */
export async function importSettingsBanners() {
  const cur = await db().get<{ id: string; bannersImported?: boolean }>('promoSettings', 'promotions');
  if (cur?.bannersImported) return 0;
  const tones = { navy: '#173B65', blue: '#2878B5', red: '#DC4545' };
  const old = (await getSettings()).banners ?? [];
  for (const [order, b] of old.entries()) {
    const doc: HeroBanner = stamp({
      id: `hb_${b.id}`, title: b.title, subtitle: b.subtitle, desktopImageFileId: '', mobileImageFileId: '', enabled: true, startAt: '', endAt: '', order,
      linkUrl: b.ctaLink, design: { ...DEFAULT_DESIGN, background: tones[b.tone] ?? tones.navy, buttonText: b.ctaLink ? b.ctaLabel : '' },
    });
    await db().set('homeBanners', doc);
  }
  await db().set('promoSettings', { ...DEFAULT_PROMO_SETTINGS, ...cur, id: 'promotions', bannersImported: true });
  return old.length;
}

/**
 * The homepage slideshow now opens with its own Shop and Post a requirement slides, which replace the two starter banners.
 * Runs once and only hides starters nobody has edited; they stay in Banner Management and can be switched on again.
 */
export async function hideStarterBanners() {
  const cur = await db().get<{ id: string; startersHidden?: boolean }>('promoSettings', 'promotions');
  if (cur?.startersHidden) return 0;
  let changed = 0;
  for (const b of DEFAULT_SETTINGS.banners) {
    const doc = await db().get<HeroBanner>('homeBanners', `hb_${b.id}`);
    if (!doc?.enabled || doc.updatedAt !== doc.createdAt || doc.title !== b.title) continue;
    await db().update<HeroBanner>('homeBanners', doc.id, { enabled: false, updatedAt: nowIso() });
    changed++;
  }
  await db().set('promoSettings', { ...DEFAULT_PROMO_SETTINGS, ...cur, id: 'promotions', startersHidden: true });
  return changed;
}

// ── What is live ────────────────────────────────────────
export interface Market { products: Map<string, Product>; vendors: Map<string, Vendor>; categories: Category[]; promos: Promotion[]; placements: Map<Placement, PlacementConfig>; settings: PromoSettings }
export async function loadMarket(): Promise<Market> {
  const [products, vendors, categories, promos, placements, settings] = await Promise.all([
    db().list<Product>('products'), db().list<Vendor>('vendors'), db().list<Category>('categories'), db().list<Promotion>('promotions'), placementConfigs(), promoSettings(),
  ]);
  return {
    products: new Map(products.map((p) => [p.id, p])), vendors: new Map(vendors.map((v) => [v.id, v])), categories, settings,
    promos: promos.filter((p) => !p.archivedAt), placements: new Map(placements.map((p) => [p.id, p])),
  };
}

const verified = (m: Market, id: string) => m.vendors.get(id)?.status === 'VERIFIED';
export const sellable = (m: Market, p?: Product): p is Product => Boolean(p && isPublic(p) && verified(m, p.vendorId));

/** A sponsored record is only shown while the seller or product behind it may be shown in the shop at all. */
export function subjectOk(m: Market, p: Promotion) {
  if (p.source === 'SELLER' && !verified(m, p.ownerVendorId)) return false;
  if (p.type === 'SUPPLIER') return verified(m, p.vendorId);
  return p.type !== 'PRODUCT' || sellable(m, m.products.get(p.productId));
}
const categoryFamily = (m: Market, id: string) => new Set([id, ...m.categories.filter((c) => c.parentId === id).map((c) => c.id)]);

export interface PlaceContext { category?: string; product?: string }
export function livePromos(m: Market, place: Placement, ctx: PlaceContext = {}): Promotion[] {
  const conf = m.placements.get(place)!;
  if (!conf.enabled) return [];
  const t = now().getTime();
  const parent = m.categories.find((c) => c.id === ctx.category)?.parentId;
  return m.promos
    .filter((p) => p.placements.includes(place) && promoStatus(p, t) === 'ACTIVE' && subjectOk(m, p))
    .filter((p) => place !== 'SHOP_CATEGORY' || (Boolean(ctx.category) && (!p.categoryIds.length || p.categoryIds.includes(ctx.category!) || p.categoryIds.includes(parent ?? ''))))
    .filter((p) => place !== 'LISTING' || !ctx.category || categoryFamily(m, ctx.category).has(m.products.get(p.productId)!.categoryId))
    .filter((p) => place !== 'PRODUCT_DETAIL' || !p.productId || p.productId !== ctx.product)
    .sort((a, b) => b.priority - a.priority || a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id))
    .slice(0, conf.maxAds);
}

export const card = (m: Market, p: Product): CardProduct => ({
  id: p.id, name: p.name, nameNe: p.nameNe, slug: p.slug, images: p.images, categoryId: p.categoryId, manufacturer: p.manufacturer, price: p.price, discountPercent: p.discountPercent, priceTiers: p.priceTiers,
  minOrderQty: p.minOrderQty, stock: p.stock, rating: p.rating, ratingCount: p.ratingCount, bulkDeal: p.bulkDeal && { active: p.bulkDeal.active }, vendorName: m.vendors.get(p.vendorId)?.businessName,
});
export function publicSupplier(m: Market, v: Vendor): PublicSupplier {
  return {
    id: v.id, name: v.businessName, slug: v.slug, location: [v.district, v.province].filter(Boolean).join(', ') || v.address, category: m.categories.find((c) => v.categories.includes(c.id))?.name ?? '',
    description: v.description ?? '', verified: v.status === 'VERIFIED', rating: v.rating, reviews: v.ratingCount, logoUrl: imageUrl(v.logoFileId),
  };
}
export function publicPromo(m: Market, p: Promotion): PublicPromo {
  const product = p.type === 'PRODUCT' ? m.products.get(p.productId) : undefined;
  const vendor = p.type === 'SUPPLIER' ? m.vendors.get(p.vendorId) : undefined;
  return {
    id: p.id, type: p.type, label: m.settings.label, advertiserName: p.advertiserName, title: p.title, description: p.description, design: p.design,
    logoUrl: imageUrl(p.logoFileId), imageUrl: imageUrl(p.imageFileId), mobileImageUrl: imageUrl(p.mobileImageFileId),
    linkUrl: product ? `/product/${product.slug}` : vendor ? `/store/${vendor.slug}` : p.linkUrl,
    ...(product ? { product: card(m, product) } : {}),
    ...(vendor ? { supplier: publicSupplier(m, vendor) } : p.type === 'COMPANY' ? { supplier: { id: '', name: p.advertiserName, slug: '', location: p.companyLocation, category: p.companyCategory, description: p.description, verified: false, rating: 0, logoUrl: imageUrl(p.logoFileId) } } : {}),
  };
}
export const publicBanner = (b: HeroBanner): PublicBanner => ({ id: b.id, title: b.title, subtitle: b.subtitle, imageUrl: imageUrl(b.desktopImageFileId), mobileImageUrl: imageUrl(b.mobileImageFileId), linkUrl: b.linkUrl, design: b.design });

// ── The homepage ────────────────────────────────────────
const popularity = (p: Product) => p.soldCount + p.ratingCount * 3;
const THEMED: Partial<Record<HomeSection['type'], { id: string; name: RegExp }>> = { CONSTRUCTION_MATERIALS: { id: 'c_construction', name: /construction/i }, ELECTRONICS: { id: 'c_electronics', name: /electronics/i } };

function sectionProducts(m: Market, s: HomeSection) {
  if (s.productIds.length && SECTION_INFO[s.type].options.includes('products')) return s.productIds.map((id) => m.products.get(id)).filter((p): p is Product => sellable(m, p));
  let list = [...m.products.values()].filter((p) => sellable(m, p));
  const themed = THEMED[s.type];
  const category = s.categoryId || (themed && (m.categories.find((c) => c.id === themed.id) ?? m.categories.find((c) => !c.parentId && themed.name.test(c.name)))?.id);
  if (themed && !category) return [];
  if (category) { const family = categoryFamily(m, category); list = list.filter((p) => family.has(p.categoryId)); }
  if (s.type === 'FEATURED_PRODUCTS') list = list.filter((p) => p.featured);
  if (s.type === 'SPECIAL_OFFERS') list = list.filter((p) => p.discountPercent > 0).sort((a, b) => b.discountPercent - a.discountPercent);
  else if (s.type === 'NEW_ARRIVALS') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else list.sort((a, b) => popularity(b) - popularity(a));
  return list.slice(0, s.limit);
}

/** The admin's choice first, then the automatic ones until every place is taken. A choice that left the shop is skipped. */
const fill = <T extends { id: string }>(ids: string[], usable: T[], places: number) => {
  const chosen = ids.map((id) => usable.find((x) => x.id === id)).filter((x): x is T => Boolean(x));
  return [...new Set([...chosen, ...usable])].slice(0, places);
};
/** The products selling best that have a photo, for the slide about the shop. */
const heroProducts = (m: Market, s: HomeSection) =>
  fill(s.productIds, [...m.products.values()].filter((p) => sellable(m, p) && p.stock > 0 && p.images.length > 0).sort((a, b) => b.soldCount - a.soldCount), HERO_PRODUCTS);
/** The best rated verified suppliers, for the slide about buying in bulk. One without reviews appears only when chosen. */
const heroSuppliers = (m: Market, s: HomeSection) =>
  fill(s.vendorIds, [...m.vendors.values()].filter((v) => v.status === 'VERIFIED' && (v.ratingCount > 0 || s.vendorIds.includes(v.id))).sort((a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount), HERO_VENDORS);

/** Turns a layout into what the homepage renders. The builder's preview uses the same function with unsaved sections. */
export async function buildHome(sections: HomeSection[]): Promise<HomeView> {
  const m = await loadMarket();
  const t = now().getTime();
  const promos = (p: Placement) => livePromos(m, p).map((x) => publicPromo(m, x));
  const banners = (await db().list<HeroBanner>('homeBanners')).filter((b) => bannerStatus(b, t) === 'ACTIVE').sort((a, b) => a.order - b.order).map(publicBanner);
  const brands = sections.some((s) => s.type === 'BRANDS' && s.enabled) ? await db().list<Brand>('brands', { orderBy: ['name', 'asc'] }) : [];
  const out = sections.filter((s) => s.enabled).map((s): PublicSection => {
    const base: PublicSection = { ...s, imageUrl: imageUrl(s.imageFileId), cardImages: Object.fromEntries(s.cards.filter((c) => c.imageFileId).map((c) => [c.id, imageUrl(c.imageFileId)])) };
    switch (s.type) {
      case 'HERO_BANNERS': return { ...base, products: s.hideProducts ? [] : heroProducts(m, s).map((p) => card(m, p)), suppliers: s.hideVendors ? [] : heroSuppliers(m, s).map((v) => publicSupplier(m, v)) };
      case 'SPONSORED_COMPANIES': return { ...base, promos: promos('HOME_COMPANIES') };
      case 'SPONSORED_PRODUCTS': return { ...base, promos: promos('HOME_PRODUCTS') };
      case 'AD_BANNERS': return { ...base, promos: promos('HOME_PROMO'), template: s.template || m.placements.get('HOME_PROMO')!.template };
      case 'FEATURED_SUPPLIERS': {
        const sponsored = promos('HOME_SUPPLIERS');
        const paid = new Set(sponsored.map((p) => p.supplier?.id));
        const all = [...m.vendors.values()].filter((v) => v.status === 'VERIFIED');
        const chosen = s.vendorIds.length ? s.vendorIds.map((id) => all.find((v) => v.id === id)).filter((v): v is Vendor => Boolean(v)) : all.sort((a, b) => b.rating - a.rating || b.completedContracts - a.completedContracts);
        return { ...base, promos: sponsored, suppliers: chosen.filter((v) => !paid.has(v.id)).slice(0, s.vendorIds.length || s.limit).map((v) => publicSupplier(m, v)) };
      }
      case 'CATEGORY_GRID': return { ...base, categories: m.categories.filter((c) => !c.parentId && c.active !== false && c.vertical !== 'CONSTRUCTION').sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name)).slice(0, s.limit).map((c) => ({ id: c.id, name: c.name })) };
      case 'BRANDS': return { ...base, brands: brands.slice(0, s.limit).map((b) => ({ id: b.id, name: b.name })) };
      case 'FEATURED_PRODUCTS': case 'CONSTRUCTION_MATERIALS': case 'ELECTRONICS': case 'NEW_ARRIVALS': case 'BEST_SELLERS': case 'SPECIAL_OFFERS':
        return { ...base, products: sectionProducts(m, s).map((p) => card(m, p)) };
      default: return base;
    }
  });
  return { banners, heroPromos: out.some((s) => s.type === 'HERO_BANNERS') ? promos('HOME_HERO') : [], sidebar: promos('HOME_SIDEBAR'), sections: out };
}

// ── Measuring ───────────────────────────────────────────
export interface PromoStat { id: string; promoId: string; placement: Placement; day: string; impressions: number; clicks: number }
interface Seen { id: string; day: string }
export type TrackKind = 'IMPRESSION' | 'CLICK';
/** The calendar day in Nepal (UTC+5:45). */
export const nepalDay = (t = now().getTime()) => new Date(t + 345 * 60_000).toISOString().slice(0, 10);

/**
 * Counts a view or click once per visitor, advertisement, placement and day. A click also counts the view if it was
 * missed, so clicks can never exceed views. Only a hash of the visitor id is kept, and only for two days.
 */
export async function recordEvent(promoId: string, placement: Placement, kind: TrackKind, visitor: string) {
  const day = nepalDay();
  const who = crypto.createHash('sha256').update(`${day}|${promoId}|${placement}|${visitor}`).digest('hex').slice(0, 32);
  const statId = `${day}_${promoId}_${placement}`;
  return db().transaction(async (tx) => {
    const view = await tx.get<Seen>('promoSeen', `v_${who}`);
    const click = kind === 'CLICK' ? await tx.get<Seen>('promoSeen', `c_${who}`) : null;
    const addView = view ? 0 : 1, addClick = kind === 'CLICK' && !click ? 1 : 0;
    if (!addView && !addClick) return false;
    const stat = (await tx.get<PromoStat>('promoStats', statId)) ?? { id: statId, promoId, placement, day, impressions: 0, clicks: 0 };
    tx.set('promoStats', { ...stat, impressions: stat.impressions + addView, clicks: stat.clicks + addClick });
    if (addView) tx.set<Seen>('promoSeen', { id: `v_${who}`, day });
    if (addClick) tx.set<Seen>('promoSeen', { id: `c_${who}`, day });
    return true;
  });
}
export async function purgeSeen() {
  const cutoff = nepalDay(now().getTime() - 2 * 86_400_000);
  const old = await db().list<Seen>('promoSeen', { where: [['day', '<', cutoff]], limit: 2000 });
  for (const s of old) await db().delete('promoSeen', s.id);
  return old.length;
}
