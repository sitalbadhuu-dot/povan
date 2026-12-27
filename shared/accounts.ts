// One account, many capabilities. A person has a single user record; what they can do is worked out from the
// approvals that already exist (vendor verification, construction profile) plus anything an admin has suspended.
// Pure functions and lists only: the API enforces them, the web app uses the same ones to decide what to show.
import { z } from 'zod';
import { ROLE_PERMISSIONS, ROLES, type Permission, type Role } from './roles';
import type { BaseDoc, Product, User, Vendor } from './types';
import type { ServiceGroup } from './constructionMarket';

// ───────────────────────── Who gets in ─────────────────────────
/**
 * FULL: approved by an admin, with or without a verified email.
 * CUSTOMER: verified the email and still waits for approval, so it can buy but not sell or run an organization.
 */
export type Access = 'FULL' | 'CUSTOMER' | 'NONE';
export const accessOf = (u: Pick<User, 'status' | 'emailVerified'> | null | undefined): Access =>
  u?.status === 'ACTIVE' ? 'FULL' : u?.status === 'PENDING' && u.emailVerified ? 'CUSTOMER' : 'NONE';
/** The account as the site treats it now. Roles, a business or an organization given to a waiting account count only after approval. */
export const withAccess = <T extends Pick<User, 'status' | 'emailVerified' | 'roles' | 'vendorId' | 'organizationId'>>(u: T): T =>
  accessOf(u) === 'CUSTOMER' ? { ...u, roles: ['CUSTOMER'], vendorId: undefined, organizationId: undefined } : u;
/** What a customer may do only after approval: becoming something more than a customer. */
const AFTER_APPROVAL: Permission[] = ['vendor:register', 'org:create'];

// ───────────────────────── Capabilities ─────────────────────────
export const CAPABILITIES = [
  'BUYER', 'WHOLESALE_BUYER', 'SELLER', 'WHOLESALE_SELLER',
  'CONSTRUCTION_CUSTOMER', 'CONSTRUCTION_VENDOR', 'ENGINEERING_PROFESSIONAL', 'CONTRACTOR',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_INFO: Record<Capability, { label: string; hint: string }> = {
  BUYER: { label: 'Customer / buyer', hint: 'Shop, order and pay' },
  WHOLESALE_BUYER: { label: 'Wholesale buyer', hint: 'Make bulk offers and post purchase requirements' },
  SELLER: { label: 'Product seller', hint: 'List products, take orders and quote' },
  WHOLESALE_SELLER: { label: 'Wholesale seller', hint: 'Publish bulk deals and answer bulk offers' },
  CONSTRUCTION_CUSTOMER: { label: 'Construction customer', hint: 'Post construction requirements' },
  CONSTRUCTION_VENDOR: { label: 'Construction vendor', hint: 'Send construction quotations' },
  ENGINEERING_PROFESSIONAL: { label: 'Engineering professional', hint: 'Quote on engineering and architecture requirements' },
  CONTRACTOR: { label: 'Contractor', hint: 'Quote on building, renovation and labour requirements' },
};

/** What an admin suspension of a capability stops. Records already created stay readable and open orders can be finished. */
export const CAPABILITY_PERMISSIONS: Record<Capability, Permission[]> = {
  BUYER: ['shop:buy'],
  WHOLESALE_BUYER: ['bulk:buy', 'requirement:create', 'requirement:publish'],
  SELLER: ['product:manage_own', 'vendor:bid', 'promotion:submit_own', 'bulk:sell', 'construction:quote'],
  WHOLESALE_SELLER: ['bulk:sell'],
  CONSTRUCTION_CUSTOMER: ['construction:post'],
  CONSTRUCTION_VENDOR: ['construction:quote'],
  // These two are limited by the kind of requirement, not by a permission (see suspendedServiceGroups).
  ENGINEERING_PROFESSIONAL: [],
  CONTRACTOR: [],
};
export const CAPABILITY_GROUPS: Partial<Record<Capability, ServiceGroup[]>> = {
  ENGINEERING_PROFESSIONAL: ['ENGINEERING'],
  CONTRACTOR: ['CONTRACTOR', 'PROJECTS', 'RENOVATION'],
};

export interface Suspension { reason: string; at: string; by: string }
export type SuspendedCapabilities = Partial<Record<Capability, Suspension | null>>;

export const suspendedList = (s: SuspendedCapabilities | undefined) => CAPABILITIES.filter((c) => Boolean(s?.[c]));
export const suspendedServiceGroups = (s: SuspendedCapabilities | undefined) => suspendedList(s).flatMap((c) => CAPABILITY_GROUPS[c] ?? []);

// ───────────────────────── Seller application ─────────────────────────
export const APPLICATION_STATUSES = ['NOT_APPLIED', 'SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_DOCUMENTS_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const APPLICATION_LABELS: Record<ApplicationStatus, string> = {
  NOT_APPLIED: 'Not applied', SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under review', ADDITIONAL_DOCUMENTS_REQUIRED: 'Additional documents required',
  APPROVED: 'Approved', REJECTED: 'Rejected', SUSPENDED: 'Suspended',
};
/** The seller application is the existing vendor record; a draft that was never sent counts as "not applied". */
export function applicationStatus(vendor: Pick<Vendor, 'status'> | null | undefined): ApplicationStatus {
  if (!vendor) return 'NOT_APPLIED';
  return ({ DRAFT: 'NOT_APPLIED', SUBMITTED: 'SUBMITTED', UNDER_REVIEW: 'UNDER_REVIEW', DOCUMENTS_REQUESTED: 'ADDITIONAL_DOCUMENTS_REQUIRED', VERIFIED: 'APPROVED', REJECTED: 'REJECTED', SUSPENDED: 'SUSPENDED' } as const)[vendor.status];
}
/** A suspended seller keeps the dashboard (to finish orders and read records) but cannot start anything new. */
export const sellerDashboardOpen = (s: ApplicationStatus) => s === 'APPROVED' || s === 'SUSPENDED';

// ───────────────────────── Modules: which roles may use what ─────────────────────────
export const MODULES = ['SHOPPING', 'BULK_DEALS', 'PROCUREMENT', 'CONSTRUCTION', 'SELLING', 'ADVERTISING'] as const;
export type ModuleKey = (typeof MODULES)[number];
export const MODULE_INFO: Record<ModuleKey, { label: string; hint: string; permissions: Permission[] }> = {
  SHOPPING: { label: 'Shopping', hint: 'Cart and checkout', permissions: ['shop:buy'] },
  BULK_DEALS: { label: 'Bulk deals and offers', hint: 'Bulk listings and price negotiation', permissions: ['bulk:buy', 'bulk:sell'] },
  PROCUREMENT: { label: 'Procurement and bidding', hint: 'Posting requirements and submitting quotations', permissions: ['requirement:create', 'requirement:publish', 'vendor:bid'] },
  CONSTRUCTION: { label: 'Construction marketplace', hint: 'Posting construction requirements and quoting on them', permissions: ['construction:post', 'construction:quote'] },
  SELLING: { label: 'Selling products', hint: 'Creating and editing listings', permissions: ['product:manage_own'] },
  ADVERTISING: { label: 'Seller advertising', hint: 'Submitting sponsored campaigns', permissions: ['promotion:submit_own'] },
};
const ADMIN_ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN'];
/** Roles an admin can switch per module: those that hold one of its permissions. Admins always keep access. */
export const moduleRoles = (m: ModuleKey): Role[] =>
  ROLES.filter((r) => !ADMIN_ROLES.includes(r) && MODULE_INFO[m].permissions.some((p) => ROLE_PERMISSIONS[r].includes(p)));

export interface ModuleRule { enabled: boolean; blockedRoles: Role[] }
export type ModuleRules = Record<ModuleKey, ModuleRule>;

export const isPlatformAdmin = (roles: readonly Role[]) => roles.some((r) => ADMIN_ROLES.includes(r));

/** Everything the account may do right now: its roles, minus modules switched off for them, minus suspended capabilities. */
export function effectivePermissions(u: { roles: readonly Role[]; status?: User['status']; suspendedCapabilities?: SuspendedCapabilities }, modules?: Partial<ModuleRules> | null): Set<Permission> {
  const out = new Set<Permission>();
  const admin = isPlatformAdmin(u.roles);
  for (const role of u.roles) {
    const off = new Set<Permission>();
    if (!admin) for (const m of MODULES) {
      const rule = modules?.[m];
      if (rule && (!rule.enabled || rule.blockedRoles.includes(role))) for (const p of MODULE_INFO[m].permissions) off.add(p);
    }
    for (const p of ROLE_PERMISSIONS[role] ?? []) if (!off.has(p)) out.add(p);
  }
  if (!admin) for (const c of suspendedList(u.suspendedCapabilities)) for (const p of CAPABILITY_PERMISSIONS[c]) out.delete(p);
  if (u.status === 'PENDING') for (const p of AFTER_APPROVAL) out.delete(p);
  return out;
}

// ───────────────────────── Dashboard features ─────────────────────────
export interface DashboardFeature { key: string; label: string; to: string; group?: string; /** Cannot be switched off. */ locked?: boolean; /** Hidden unless the account has this permission. */ perm?: Permission }

export const BUYER_FEATURES: DashboardFeature[] = [
  { key: 'overview', label: 'Overview', to: '/account', locked: true },
  { key: 'orders', label: 'My Orders', to: '/account/orders', locked: true, group: 'Shopping' },
  { key: 'tracking', label: 'Track Orders', to: '/account/tracking' },
  { key: 'wishlist', label: 'Wishlist', to: '/account/wishlist' },
  { key: 'recent', label: 'Recently Viewed', to: '/account/recent' },
  { key: 'recommendedProducts', label: 'Recommended Products', to: '/account/recommended' },
  { key: 'recommendedVendors', label: 'Recommended Vendors', to: '/account/recommended-vendors' },
  { key: 'reviews', label: 'Reviews & Ratings', to: '/account/reviews' },
  { key: 'bulkDeals', label: 'Bulk Deals', to: '/bulk-deals', group: 'Wholesale' },
  { key: 'bulkBids', label: 'My Bulk Bids', to: '/account/bulk-bids' },
  { key: 'requirements', label: 'My Purchase Requirements', to: '/procurement/requirements' },
  { key: 'constructionMarket', label: 'Construction Marketplace', to: '/construction', group: 'Construction' },
  { key: 'construction', label: 'My Construction Requirements', to: '/account/construction' },
  { key: 'quotations', label: 'My Quotations', to: '/account/quotations' },
  { key: 'messages', label: 'Messages', to: '/account/messages', group: 'Account' },
  { key: 'returns', label: 'Returns & Refunds', to: '/account/returns' },
  { key: 'invoices', label: 'Invoices & Payments', to: '/account/invoices' },
  { key: 'support', label: 'Support & Disputes', to: '/support' },
  { key: 'notifications', label: 'Notifications', to: '/notifications', locked: true },
  { key: 'addresses', label: 'Addresses', to: '/account/addresses', locked: true },
  { key: 'personalization', label: 'Personalization', to: '/account/personalization', locked: true },
  { key: 'profile', label: 'Profile & Settings', to: '/account/profile', locked: true },
];

export const SELLER_FEATURES: DashboardFeature[] = [
  { key: 'overview', label: 'Seller Overview', to: '/vendor', locked: true },
  { key: 'profile', label: 'Store Profile', to: '/vendor/profile', locked: true },
  { key: 'verification', label: 'Business Verification', to: '/vendor/verification', locked: true },
  { key: 'products', label: 'My Products', to: '/vendor/products', locked: true, group: 'Catalog' },
  { key: 'addProduct', label: 'Add Product', to: '/vendor/products/new', perm: 'product:manage_own' },
  { key: 'inventory', label: 'Inventory Management', to: '/vendor/inventory' },
  { key: 'discounts', label: 'Discounts', to: '/vendor/discounts' },
  { key: 'promotions', label: 'Promotions', to: '/vendor/advertising', perm: 'promotion:submit_own' },
  { key: 'orders', label: 'Customer Orders', to: '/vendor/orders', locked: true, group: 'Orders' },
  { key: 'fulfilment', label: 'Order Fulfilment', to: '/vendor/fulfilment', locked: true },
  { key: 'reviews', label: 'Customer Reviews', to: '/vendor/reviews' },
  { key: 'messages', label: 'Messages', to: '/vendor/messages' },
  { key: 'questions', label: 'Product Questions', to: '/vendor/questions' },
  { key: 'bulkListings', label: 'Bulk Listings', to: '/vendor/bulk-listings', group: 'Wholesale' },
  { key: 'bulkBids', label: 'Bulk Bids Received', to: '/vendor/bulk-bids' },
  { key: 'negotiations', label: 'Bid Negotiations', to: '/vendor/bid-negotiations' },
  { key: 'opportunities', label: 'Purchase Requirements', to: '/vendor/opportunities' },
  { key: 'bids', label: 'My Quotations', to: '/vendor/bids' },
  { key: 'purchaseOrders', label: 'Purchase Orders', to: '/vendor/purchase-orders' },
  { key: 'construction', label: 'Construction Requirements', to: '/vendor/construction', group: 'Construction' },
  { key: 'constructionQuotes', label: 'Construction Quotations', to: '/vendor/construction-quotations' },
  { key: 'analytics', label: 'Sales Analytics', to: '/vendor/analytics', group: 'Insights' },
  { key: 'performance', label: 'Product Performance', to: '/vendor/performance' },
  { key: 'recommendations', label: 'Recommendations', to: '/vendor/recommendations' },
  { key: 'commission', label: 'Commission History', to: '/vendor/commission', perm: 'vendor:finance_own', group: 'Money' },
  { key: 'settlements', label: 'Settlements & Payouts', to: '/vendor/finance', perm: 'vendor:finance_own' },
  { key: 'invoices', label: 'Invoices & Payments', to: '/vendor/invoices' },
  { key: 'reports', label: 'Reports', to: '/vendor/reports' },
  { key: 'settings', label: 'Seller Settings', to: '/vendor/settings', locked: true },
];

// ───────────────────────── Recommendations ─────────────────────────
export const BUYER_SECTIONS = {
  recentlyViewed: 'Recently viewed', fromPurchases: 'Related to your purchases', similar: 'Similar products', trending: 'Trending products',
  bulkDeals: 'Bulk deals', offers: 'Special offers', vendors: 'Recommended vendors', nearbyVendors: 'Vendors near you',
  constructionMaterials: 'Construction materials', constructionServices: 'Construction services', categories: 'Categories for you',
} as const;
export type BuyerSection = keyof typeof BUYER_SECTIONS;
export const SELLER_SECTIONS = {
  unansweredBids: 'Unanswered customer bids', lowStock: 'Products running low', highDemand: 'Products in demand', risingCategories: 'Categories receiving searches',
  bulkRequests: 'Bulk purchase requests', constructionProjects: 'Matching construction requirements', lowCompetition: 'Products with low competition',
  priceReview: 'Prices to review', bulkOpportunities: 'Bulk listing opportunities', promotions: 'Promotion ideas', categories: 'Category insights',
} as const;
export type SellerSection = keyof typeof SELLER_SECTIONS;

/** Minimum number of separate shopper-days before a demand figure is shown: keeps it meaningful and nobody identifiable. */
export const MIN_DEMAND = 3;
export const DEMAND_DAYS = 30;
/** Aggregated demand counters are deleted after this many days. */
export const DEMAND_KEEP_DAYS = 90;

// ───────────────────────── Admin control document (settings/accountControl) ─────────────────────────
export interface AccountControl {
  modules: ModuleRules;
  /** Feature keys an admin has switched off. */
  buyerOff: string[];
  sellerOff: string[];
  recommendations: { buyer: boolean; seller: boolean; buyerSectionsOff: string[]; sellerSectionsOff: string[] };
}
export const DEFAULT_ACCOUNT_CONTROL: AccountControl = {
  modules: Object.fromEntries(MODULES.map((m) => [m, { enabled: true, blockedRoles: [] }])) as unknown as ModuleRules,
  buyerOff: [], sellerOff: [],
  recommendations: { buyer: true, seller: true, buyerSectionsOff: [], sellerSectionsOff: [] },
};
const keysOf = (list: DashboardFeature[]) => list.filter((f) => !f.locked).map((f) => f.key) as [string, ...string[]];
export const accountControlSchema = z.object({
  modules: z.object(Object.fromEntries(MODULES.map((m) => [m, z.object({ enabled: z.boolean(), blockedRoles: z.array(z.enum(ROLES)).max(ROLES.length) })])) as Record<ModuleKey, z.ZodObject<{ enabled: z.ZodBoolean; blockedRoles: z.ZodArray<z.ZodEnum<{ [K in Role]: K }>> }>>),
  buyerOff: z.array(z.enum(keysOf(BUYER_FEATURES))),
  sellerOff: z.array(z.enum(keysOf(SELLER_FEATURES))),
  recommendations: z.object({
    buyer: z.boolean(), seller: z.boolean(),
    buyerSectionsOff: z.array(z.enum(Object.keys(BUYER_SECTIONS) as [string, ...string[]])),
    sellerSectionsOff: z.array(z.enum(Object.keys(SELLER_SECTIONS) as [string, ...string[]])),
  }),
});

// ───────────────────────── Preferences and activity ─────────────────────────
export type DashboardId = 'buyer' | 'seller';
/** One per user (same id as the user). */
export interface UserPreferences {
  id: string;
  lastDashboard?: DashboardId;
  /** Off = no browsing or search history is kept and recommendations are not personal. */
  personalization: boolean;
  /** Use the chosen district (or the default address) to suggest nearby vendors. Off until the person turns it on. */
  useLocation: boolean;
  district?: string;
  favouriteCategoryIds: string[];
  hiddenCategoryIds: string[];
  priceMin?: number | null;
  priceMax?: number | null;
}
export const DEFAULT_PREFERENCES: Omit<UserPreferences, 'id'> = { personalization: true, useLocation: false, favouriteCategoryIds: [], hiddenCategoryIds: [] };
const optPrice = z.coerce.number().min(0).max(1e9).nullable().optional();
export const preferencesSchema = z.object({
  personalization: z.boolean(), useLocation: z.boolean(), district: z.string().trim().max(60).optional(),
  favouriteCategoryIds: z.array(z.string().max(60)).max(30), hiddenCategoryIds: z.array(z.string().max(60)).max(100),
  priceMin: optPrice, priceMax: optPrice,
}).refine((p) => p.priceMin == null || p.priceMax == null || p.priceMin <= p.priceMax, { path: ['priceMax'], message: 'Must be at least the minimum price' });

/** One per user (same id as the user): what recommendations may use. The person can clear it at any time. */
export interface UserActivity {
  id: string;
  views: { productId: string; at: string }[];
  searches: { q: string; at: string }[];
}
export const activitySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('VIEW'), productId: z.string().min(1).max(60) }),
  z.object({ type: z.literal('SEARCH'), q: z.string().trim().min(2).max(80) }),
]);

/** Daily counters without any user id: how many signed-in shoppers viewed a product or searched a term. */
export interface DemandStat extends BaseDoc {
  day: string;
  kind: 'VIEW' | 'SEARCH';
  /** Product id, or the normalised search term. */
  key: string;
  categoryId?: string;
  district?: string;
  count: number;
}

/** One suggestion for a seller. `basis` states the platform data behind it. */
export interface SellerTip { id: string; title: string; detail: string; basis: string; link: string; action: string }

// ───────────────────────── API shapes ─────────────────────────
export type CapabilityState = 'ACTIVE' | 'UNAVAILABLE' | Exclude<ApplicationStatus, 'APPROVED'>;
export interface CapabilityView { key: Capability; label: string; hint: string; status: CapabilityState; reason?: string }

export interface BuyerRecSection {
  key: BuyerSection;
  title: string;
  reason: string;
  products?: (Product & { vendorName?: string })[];
  vendors?: { id: string; name: string; slug: string; district?: string; rating: number; ratingCount: number; why: string }[];
  categories?: { id: string; name: string; imageUrl?: string; why: string }[];
}
export interface SellerRecSection { key: SellerSection; title: string; tips: SellerTip[] }
export interface SellerCategories {
  yours: { id: string; name: string; products: number }[];
  inDemand: { id: string; name: string; searches: number; views: number }[];
  withRequirements: { id: string; name: string; open: number }[];
  suggested: { id: string; name: string; why: string }[];
}

/** GET /me/account: everything the dashboards need to draw their menus and the switcher. */
export interface MyAccount {
  capabilities: CapabilityView[];
  application: { status: ApplicationStatus; reason?: string; businessName?: string; hasDraft: boolean; documents: number };
  seller: { open: boolean; staff: boolean };
  dashboard: DashboardId | null;
  buyerOff: string[];
  sellerOff: string[];
  recommendations: { buyer: boolean; seller: boolean };
  /** What the API will allow right now. The web app uses it only to decide what to show. */
  permissions: Permission[];
}
