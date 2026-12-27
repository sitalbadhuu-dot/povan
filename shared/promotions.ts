// Homepage banners, homepage sections and paid/sponsored advertisements: types, validation and pure rules shared by the
// API and the web app. The API is the authority. URLs and file names say "promotions" because ad blockers hide "ads".
import { z } from 'zod';
import { isSafeCampaignLink, isInternalLink } from './campaigns';
import type { BaseDoc, CardProduct, Category } from './types';

export { isInternalLink };
export const PROMO_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const PROMO_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** An internal path or an https:// address. Never http:, javascript:, data: or //host. */
export const isSafePromoLink = (v: string) => isSafeCampaignLink(v) && (isInternalLink(v) || v.trim().toLowerCase().startsWith('https://'));

// ── Placements ──────────────────────────────────────────
export const PLACEMENTS = ['HOME_HERO', 'HOME_PROMO', 'HOME_COMPANIES', 'HOME_PRODUCTS', 'HOME_SUPPLIERS', 'HOME_SIDEBAR', 'SHOP_BANNER', 'SHOP_CATEGORY', 'LISTING', 'PRODUCT_DETAIL', 'PROCUREMENT', 'FOOTER'] as const;
export type Placement = (typeof PLACEMENTS)[number];
export const PROMO_TYPES = ['BANNER', 'COMPANY', 'SUPPLIER', 'PRODUCT'] as const;
export type PromoType = (typeof PROMO_TYPES)[number];
export const PROMO_TYPE_LABELS: Record<PromoType, string> = { BANNER: 'Image advertisement', COMPANY: 'Sponsored company', SUPPLIER: 'Sponsored supplier (Byapari seller)', PRODUCT: 'Sponsored product' };

export const TEMPLATES = ['HERO_FULL', 'HALF_CARDS', 'THREE_COLUMN', 'SIDEBAR', 'CATEGORY_BANNER'] as const;
export type Template = (typeof TEMPLATES)[number];
export const TEMPLATE_LABELS: Record<Template, string> = { HERO_FULL: 'Full-width hero', HALF_CARDS: 'Half-width promotional cards', THREE_COLUMN: 'Three-column cards', SIDEBAR: 'Sidebar advertisement', CATEGORY_BANNER: 'Category promotional banner' };

/** What each placement accepts and how it starts out. `section` is the homepage section that must be on the page for it to show. */
export const PLACEMENT_INFO: Record<Placement, { label: string; types: PromoType[]; maxAds: number; template: Template; section?: SectionType }> = {
  HOME_HERO: { label: 'Homepage hero banner', types: ['BANNER'], maxAds: 2, template: 'HERO_FULL', section: 'HERO_BANNERS' },
  HOME_PROMO: { label: 'Homepage promotional section', types: ['BANNER'], maxAds: 4, template: 'HALF_CARDS', section: 'AD_BANNERS' },
  HOME_COMPANIES: { label: 'Homepage sponsored companies', types: ['COMPANY', 'SUPPLIER'], maxAds: 12, template: 'THREE_COLUMN', section: 'SPONSORED_COMPANIES' },
  HOME_PRODUCTS: { label: 'Homepage featured products', types: ['PRODUCT'], maxAds: 8, template: 'THREE_COLUMN', section: 'SPONSORED_PRODUCTS' },
  HOME_SUPPLIERS: { label: 'Homepage sponsored suppliers', types: ['SUPPLIER', 'COMPANY'], maxAds: 6, template: 'THREE_COLUMN', section: 'FEATURED_SUPPLIERS' },
  HOME_SIDEBAR: { label: 'Homepage sidebar', types: ['BANNER'], maxAds: 2, template: 'SIDEBAR' },
  SHOP_BANNER: { label: 'Shop page promotional banner', types: ['BANNER'], maxAds: 1, template: 'CATEGORY_BANNER' },
  SHOP_CATEGORY: { label: 'Shop category advertisement', types: ['BANNER'], maxAds: 2, template: 'CATEGORY_BANNER' },
  LISTING: { label: 'Product listing sponsored products', types: ['PRODUCT'], maxAds: 4, template: 'THREE_COLUMN' },
  PRODUCT_DETAIL: { label: 'Product detail page', types: ['BANNER', 'PRODUCT'], maxAds: 4, template: 'CATEGORY_BANNER' },
  PROCUREMENT: { label: 'Procurement page', types: ['BANNER'], maxAds: 1, template: 'CATEGORY_BANNER' },
  FOOTER: { label: 'Footer promotional section', types: ['BANNER', 'COMPANY'], maxAds: 3, template: 'THREE_COLUMN' },
};

export interface PlacementConfig { id: Placement; enabled: boolean; maxAds: number; template: Template; sellerAllowed: boolean; /** NPR per day; used only when campaign payment is switched on. */ dailyRate: number }
export const placementSchema = z.object({
  enabled: z.boolean(), maxAds: z.number().int('Enter a whole number').min(1, 'At least 1').max(50, 'At most 50'), template: z.enum(TEMPLATES), sellerAllowed: z.boolean(), dailyRate: z.number().min(0).max(10_000_000),
});

export const PROMO_LABELS = ['Sponsored', 'Advertisement', 'Promoted'] as const;
export interface PromoSettings { sellerAdsEnabled: boolean; maxDays: number; label: (typeof PROMO_LABELS)[number]; paymentRequired: boolean; paymentInstructions: string }
export const DEFAULT_PROMO_SETTINGS: PromoSettings = { sellerAdsEnabled: true, maxDays: 90, label: 'Sponsored', paymentRequired: false, paymentInstructions: '' };
export const promoSettingsSchema = z.object({
  sellerAdsEnabled: z.boolean(), maxDays: z.number().int().min(1).max(365), label: z.enum(PROMO_LABELS), paymentRequired: z.boolean(), paymentInstructions: z.string().trim().max(1000),
}).superRefine((s, ctx) => { if (s.paymentRequired && s.paymentInstructions.length < 10) ctx.addIssue({ code: 'custom', path: ['paymentInstructions'], message: 'Tell sellers how to pay (bank account and reference).' }); });

// ── Design ──────────────────────────────────────────────
const hex = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour such as #173B65');
const optHex = z.union([hex, z.literal('')]).default('');
export const ALIGNS = ['LEFT', 'CENTER', 'RIGHT'] as const;
export const IMAGE_POSITIONS = ['BACKGROUND', 'LEFT', 'RIGHT', 'TOP'] as const;
export const FOCALS = ['CENTER', 'TOP', 'BOTTOM', 'LEFT', 'RIGHT'] as const;
export const BUTTON_STYLES = ['RED', 'BLUE', 'LIGHT', 'OUTLINE'] as const;
export interface Design { background: string; textAlign: (typeof ALIGNS)[number]; imagePosition: (typeof IMAGE_POSITIONS)[number]; focal: (typeof FOCALS)[number]; buttonText: string; buttonStyle: (typeof BUTTON_STYLES)[number] }
export const DEFAULT_DESIGN: Design = { background: '#173B65', textAlign: 'LEFT', imagePosition: 'BACKGROUND', focal: 'CENTER', buttonText: 'Learn more', buttonStyle: 'RED' };
const designSchema = z.object({ background: hex, textAlign: z.enum(ALIGNS), imagePosition: z.enum(IMAGE_POSITIONS), focal: z.enum(FOCALS), buttonText: z.string().trim().max(40), buttonStyle: z.enum(BUTTON_STYLES) });

/** True when white text reads better than dark text on this colour. */
export function isDark(color: string) {
  const n = parseInt(color.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.35;
}

const fileId = z.string().trim().max(60).default('');
const link = z.string().trim().max(500).refine((v) => !v || isSafePromoLink(v), 'Use an https:// address or a page path starting with /').default('');
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date').transform((s) => new Date(s).toISOString());
const optDate = z.union([z.literal(''), isoDate]).default('');
const after = (a: string, b: string) => !a || !b || Date.parse(b) > Date.parse(a);

// ── Hero banners ────────────────────────────────────────
export const bannerSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title').max(120), subtitle: z.string().trim().max(240).default(''),
  desktopImageFileId: fileId, mobileImageFileId: fileId, enabled: z.boolean(), startAt: optDate, endAt: optDate, linkUrl: link, design: designSchema,
}).superRefine((b, ctx) => {
  if (!after(b.startAt, b.endAt)) ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'The end must be after the start' });
  if (b.design.buttonText && !b.linkUrl) ctx.addIssue({ code: 'custom', path: ['linkUrl'], message: 'Add a destination for the button, or clear the button text' });
});
export type BannerInput = z.infer<typeof bannerSchema>;
export type HeroBanner = BaseDoc & BannerInput & { order: number };
export type BannerStatus = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'DISABLED';
export function bannerStatus(b: Pick<HeroBanner, 'enabled' | 'startAt' | 'endAt'>, at: number): BannerStatus {
  if (b.endAt && Date.parse(b.endAt) <= at) return 'EXPIRED';
  if (!b.enabled) return 'DISABLED';
  return b.startAt && Date.parse(b.startAt) > at ? 'SCHEDULED' : 'ACTIVE';
}

// ── Advertisements ──────────────────────────────────────
/** Stored state. ACTIVE and EXPIRED are never stored: they follow from the dates, so expiry is automatic. */
export type PromoState = 'DRAFT' | 'PENDING' | 'APPROVED' | 'PAUSED' | 'REJECTED';
export const PROMO_STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'REJECTED'] as const;
export type PromoStatus = (typeof PROMO_STATUSES)[number];

export const promoSchema = z.object({
  type: z.enum(PROMO_TYPES),
  advertiserName: z.string().trim().max(120).default(''),
  title: z.string().trim().max(120).default(''),
  description: z.string().trim().max(300).default(''),
  logoFileId: fileId, imageFileId: fileId, mobileImageFileId: fileId,
  linkUrl: link,
  contactName: z.string().trim().max(80).default(''), contactPhone: z.string().trim().max(40).default(''), contactEmail: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]).default(''),
  companyLocation: z.string().trim().max(80).default(''), companyCategory: z.string().trim().max(80).default(''),
  /** SUPPLIER: the promoted Byapari seller. PRODUCT: the promoted product. These reference existing records. */
  vendorId: z.string().trim().max(60).default(''), productId: z.string().trim().max(60).default(''),
  placements: z.array(z.enum(PLACEMENTS)).min(1, 'Choose at least one placement').max(PLACEMENTS.length).transform((p) => [...new Set(p)]),
  /** Only used by the shop category placement; empty = every category page. */
  categoryIds: z.array(z.string().max(60)).max(20).default([]),
  startAt: isoDate, endAt: isoDate,
  budget: z.number().min(0, 'Cannot be negative').max(1_000_000_000).nullable().default(null),
  priority: z.number().int('Enter a whole number').min(1, '1 to 100').max(100, '1 to 100').default(10),
  design: designSchema,
}).superRefine((a, ctx) => {
  const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (!after(a.startAt, a.endAt)) bad('endAt', 'The expiry must be after the start');
  const wrong = a.placements.filter((p) => !PLACEMENT_INFO[p].types.includes(a.type));
  if (wrong.length) bad('placements', `${PROMO_TYPE_LABELS[a.type]} cannot be shown in: ${wrong.map((p) => PLACEMENT_INFO[p].label).join(', ')}`);
  if (a.type === 'PRODUCT' && !a.productId) bad('productId', 'Choose the product to promote');
  if (a.type === 'SUPPLIER' && !a.vendorId) bad('vendorId', 'Choose the supplier to promote');
  if (a.type === 'BANNER' || a.type === 'COMPANY') {
    if (!a.advertiserName) bad('advertiserName', 'Enter the company name');
    if (a.title.length < 2) bad('title', 'Enter a title');
    if (!a.linkUrl) bad('linkUrl', 'Enter the page or website to open');
  }
});
export type PromoInput = z.infer<typeof promoSchema>;

export interface Promotion extends BaseDoc, PromoInput {
  source: 'ADMIN' | 'SELLER';
  /** The seller that owns a SELLER advertisement. */
  ownerVendorId: string;
  state: PromoState;
  reviewNote: string;
  reviewedBy: string; reviewedAt: string; submittedAt: string;
  pausedBy: '' | 'ADMIN' | 'SELLER';
  /** Campaign payment is recorded by staff after the money arrives; it is never marked paid by a browser. */
  payment: { status: 'NOT_REQUIRED' | 'UNPAID' | 'PAID'; amount: number; reference: string; recordedBy: string; recordedAt: string };
  archivedAt: string;
}
export function promoStatus(p: Pick<Promotion, 'state' | 'startAt' | 'endAt'>, at: number): PromoStatus {
  if (p.state === 'DRAFT' || p.state === 'REJECTED') return p.state;
  if (Date.parse(p.endAt) <= at) return 'EXPIRED';
  if (p.state !== 'APPROVED') return p.state;
  return Date.parse(p.startAt) > at ? 'APPROVED' : 'ACTIVE';
}
export interface PromoCounts { impressions: number; clicks: number }
export const ctr = (c: PromoCounts) => (c.impressions ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0);
export const daysBetween = (a: string, b: string) => Math.max(1, Math.ceil((Date.parse(b) - Date.parse(a)) / 86_400_000));
export type PromotionView = Promotion & { status: PromoStatus; stats: PromoCounts & { ctr: number }; subject?: string };

export interface PublicSupplier { id: string; name: string; slug: string; location: string; category: string; description: string; verified: boolean; rating: number; reviews?: number; logoUrl: string }
/** What visitors receive. Contact details, budget, notes and payment never leave the admin and seller screens. */
export interface PublicPromo {
  id: string; type: PromoType; label: string; advertiserName: string; title: string; description: string;
  logoUrl: string; imageUrl: string; mobileImageUrl: string; linkUrl: string; design: Design;
  product?: CardProduct; supplier?: PublicSupplier;
}

// ── Homepage sections ───────────────────────────────────
export const SECTION_TYPES = ['HERO_BANNERS', 'SPONSORED_COMPANIES', 'FEATURED_SUPPLIERS', 'FEATURED_PRODUCTS', 'SPONSORED_PRODUCTS', 'CATEGORY_GRID', 'PROMO_CARDS', 'AD_BANNERS', 'CONSTRUCTION_MATERIALS', 'ELECTRONICS', 'NEW_ARRIVALS', 'BEST_SELLERS', 'SPECIAL_OFFERS', 'CUSTOM_CONTENT', 'BRANDS', 'TRUST_STRIP', 'PROCUREMENT_CTA', 'RECENTLY_VIEWED'] as const;
export type SectionType = (typeof SECTION_TYPES)[number];
type SectionOption = 'columns' | 'layout' | 'limit' | 'products' | 'vendors' | 'category' | 'cards' | 'image' | 'link' | 'template' | 'single';
/** Which settings a section type uses, so the builder never shows a control that does nothing. */
export const SECTION_INFO: Record<SectionType, { label: string; hint: string; title: string; options: SectionOption[] }> = {
  HERO_BANNERS: { label: 'Hero banners', hint: 'The Shop and Post a requirement slides, then banners from Banner Management and hero advertisements.', title: '', options: ['single', 'products', 'vendors'] },
  SPONSORED_COMPANIES: { label: 'Sponsored companies', hint: 'Logo strip of approved company advertisements.', title: 'Sponsored companies', options: ['single'] },
  FEATURED_SUPPLIERS: { label: 'Featured suppliers', hint: 'Sellers you choose, plus approved sponsored suppliers.', title: 'Featured & Sponsored Suppliers', options: ['single', 'columns', 'limit', 'vendors', 'link'] },
  FEATURED_PRODUCTS: { label: 'Featured products', hint: 'Products you choose, or those marked Featured.', title: 'Featured', options: ['columns', 'layout', 'limit', 'products', 'link'] },
  SPONSORED_PRODUCTS: { label: 'Sponsored products', hint: 'Approved product advertisements.', title: 'Sponsored products', options: ['single', 'columns', 'layout'] },
  CATEGORY_GRID: { label: 'Category grid', hint: 'Top-level shop categories.', title: 'Shop by category', options: ['columns', 'limit', 'link'] },
  PROMO_CARDS: { label: 'Promotional cards', hint: 'Your own cards with image, text and button.', title: 'Promotions', options: ['columns', 'layout', 'cards', 'link'] },
  AD_BANNERS: { label: 'Advertisement banners', hint: 'Approved advertisements for the homepage promotional section.', title: '', options: ['single', 'template'] },
  CONSTRUCTION_MATERIALS: { label: 'Construction materials', hint: 'Products from the Construction Materials category.', title: 'Construction materials', options: ['columns', 'layout', 'limit', 'products', 'category', 'link'] },
  ELECTRONICS: { label: 'Electronics', hint: 'Products from the Electronics category.', title: 'Electronics', options: ['columns', 'layout', 'limit', 'products', 'category', 'link'] },
  NEW_ARRIVALS: { label: 'New arrivals', hint: 'Newest products.', title: 'New arrivals', options: ['columns', 'layout', 'limit', 'category', 'link'] },
  BEST_SELLERS: { label: 'Best sellers', hint: 'Most popular products.', title: 'Best sellers', options: ['columns', 'layout', 'limit', 'category', 'link'] },
  SPECIAL_OFFERS: { label: 'Special offers', hint: 'Products with a discount, biggest first.', title: 'Offers & discounts', options: ['columns', 'layout', 'limit', 'category', 'link'] },
  CUSTOM_CONTENT: { label: 'Custom content', hint: 'Text, image and button in a safe layout. No HTML.', title: 'Custom section', options: ['layout', 'cards', 'image', 'link'] },
  BRANDS: { label: 'Popular brands', hint: 'Links to every brand.', title: 'Popular brands', options: ['limit'] },
  TRUST_STRIP: { label: 'Trust strip', hint: 'Verified sellers, delivery, deadlines and audit notes.', title: '', options: [] },
  PROCUREMENT_CTA: { label: 'Bulk procurement call-out', hint: 'Invites buyers to post a requirement.', title: 'Need 10 laptops, 50 chairs or a full office fit-out?', options: [] },
  RECENTLY_VIEWED: { label: 'Recently viewed', hint: "The visitor's own recently viewed products.", title: 'Recently viewed', options: ['single', 'columns', 'layout', 'limit'] },
};
/** How many the first two hero slides have room for. Places an admin leaves open are filled automatically. */
export const HERO_PRODUCTS = 3;
export const HERO_VENDORS = 4;
export const SECTION_LAYOUTS = ['GRID', 'CAROUSEL', 'IMAGE_LEFT', 'IMAGE_RIGHT', 'TEXT'] as const;
export const PRODUCT_LAYOUTS = ['GRID', 'CAROUSEL'] as const;
export const CONTENT_LAYOUTS = ['TEXT', 'IMAGE_LEFT', 'IMAGE_RIGHT'] as const;

export const sectionSchema = z.object({
  id: z.string().trim().regex(/^[\w-]{1,40}$/), type: z.enum(SECTION_TYPES), enabled: z.boolean(),
  title: z.string().trim().max(120).default(''), subtitle: z.string().trim().max(600).default(''),
  background: optHex, imageFileId: fileId, columns: z.number().int().min(1).max(6).default(4), limit: z.number().int().min(1).max(24).default(4),
  layout: z.enum(SECTION_LAYOUTS).default('GRID'), width: z.enum(['FULL', 'HALF']).default('FULL'), textAlign: z.enum(ALIGNS).default('LEFT'),
  template: z.union([z.enum(TEMPLATES), z.literal('')]).default(''),
  productIds: z.array(z.string().max(60)).max(24).default([]), vendorIds: z.array(z.string().max(60)).max(24).default([]), categoryId: z.string().max(60).default(''),
  /** Hero only: leaves the product or supplier list off its slide. */
  hideProducts: z.boolean().default(false), hideVendors: z.boolean().default(false),
  linkLabel: z.string().trim().max(40).default(''), linkUrl: link,
  cards: z.array(z.object({ id: z.string().regex(/^[\w-]{1,40}$/), title: z.string().trim().min(1, 'Enter a card title').max(80), text: z.string().trim().max(240).default(''), imageFileId: fileId, linkUrl: link, buttonText: z.string().trim().max(40).default(''), background: optHex })).max(12).default([]),
}).superRefine((s, ctx) => { if (s.linkLabel && !s.linkUrl) ctx.addIssue({ code: 'custom', path: ['linkUrl'], message: 'Add a destination for the link, or clear its label' }); });
export type HomeSection = z.infer<typeof sectionSchema>;
export const layoutSchema = z.object({ version: z.number().int().min(0), sections: z.array(sectionSchema).max(40, 'At most 40 sections') }).superRefine((l, ctx) => {
  const ids = new Set<string>(), seen = new Set<SectionType>();
  l.sections.forEach((s, i) => {
    if (ids.has(s.id)) ctx.addIssue({ code: 'custom', path: ['sections', i, 'id'], message: 'Duplicate section' });
    if (seen.has(s.type) && SECTION_INFO[s.type].options.includes('single')) ctx.addIssue({ code: 'custom', path: ['sections', i], message: `Only one "${SECTION_INFO[s.type].label}" section can be used` });
    ids.add(s.id); seen.add(s.type);
  });
});
/** Two records exist, "draft" and "published", so publishing replaces the live homepage in one write. */
export interface HomeLayout { id: 'draft' | 'published'; version: number; sections: HomeSection[]; updatedAt: string; updatedBy: string }

export const newSection = (type: SectionType, id: string, patch: Partial<HomeSection> = {}): HomeSection => ({
  id, type, enabled: true, title: SECTION_INFO[type].title, subtitle: '', background: '', imageFileId: '', columns: 4, limit: 4, layout: type === 'CUSTOM_CONTENT' ? 'TEXT' : 'GRID', width: 'FULL', textAlign: 'LEFT', template: '',
  productIds: [], vendorIds: [], categoryId: '', hideProducts: false, hideVendors: false, linkLabel: '', linkUrl: '', cards: [], ...patch,
});
/** The homepage as it was before the builder existed, plus the sponsored sections (which stay hidden while they are empty). */
export const DEFAULT_SECTIONS: HomeSection[] = [
  newSection('HERO_BANNERS', 'hero'), newSection('TRUST_STRIP', 'trust'),
  newSection('CATEGORY_GRID', 'categories', { columns: 3, limit: 18, linkLabel: 'All categories', linkUrl: '/categories' }),
  newSection('SPONSORED_PRODUCTS', 'sponsored-products'),
  newSection('BEST_SELLERS', 'best', { limit: 8, linkLabel: 'View all', linkUrl: '/shop?sort=popular' }),
  newSection('AD_BANNERS', 'promo'),
  newSection('PROCUREMENT_CTA', 'procurement', { subtitle: 'Post one requirement. Verified suppliers send sealed quotations. Compare price, warranty and delivery side by side, then award with a purchase order.' }),
  newSection('NEW_ARRIVALS', 'new', { width: 'HALF', linkLabel: 'View all', linkUrl: '/shop?sort=newest' }),
  newSection('SPECIAL_OFFERS', 'offers', { width: 'HALF', linkLabel: 'View all', linkUrl: '/shop?onSale=1&sort=discount' }),
  newSection('FEATURED_PRODUCTS', 'featured', { linkLabel: 'View all', linkUrl: '/shop?featured=1' }),
  newSection('FEATURED_SUPPLIERS', 'suppliers', { columns: 1, linkLabel: 'Find suppliers', linkUrl: '/suppliers' }),
  newSection('SPONSORED_COMPANIES', 'companies'), newSection('BRANDS', 'brands', { limit: 24 }),
  newSection('RECENTLY_VIEWED', 'recent', { limit: 8, linkLabel: 'View all', linkUrl: '/account/recent' }),
];

export interface PublicBanner { id: string; title: string; subtitle: string; imageUrl: string; mobileImageUrl: string; linkUrl: string; design: Design }
export type PublicSection = HomeSection & {
  imageUrl: string; products?: CardProduct[]; suppliers?: PublicSupplier[]; categories?: Pick<Category, 'id' | 'name'>[]; brands?: { id: string; name: string }[]; promos?: PublicPromo[]; cardImages: Record<string, string>;
};
export interface HomeView { banners: PublicBanner[]; heroPromos: PublicPromo[]; sidebar: PublicPromo[]; sections: PublicSection[] }
