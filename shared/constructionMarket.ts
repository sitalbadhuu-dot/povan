// Simple construction requirement-and-quotation marketplace: customers describe what they need, approved
// construction vendors send quotations, the customer selects one, the vendor confirms, and only then are
// contact details shared. Types and validation are shared by the API (authoritative) and the web forms.
import { z } from 'zod';
import { isNepalPhone, isValidLocation, PROVINCES } from './nepal';
import { round2 } from './calc';
import type { BaseDoc } from './types';
import type { ConstructionKind } from './features';

const text = (max = 500) => z.string().trim().max(max);
const optText = (max = 500) => text(max).optional().transform((v) => (v ? v : undefined));
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date');
const optMoney = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().min(0, 'Cannot be negative').max(1e11).transform(round2).optional());
const money = z.coerce.number().min(0, 'Cannot be negative').max(1e11).transform(round2);

// ───────────────────────── Service groups and needs ─────────────────────────

/** What a construction vendor offers. Requirements are shown to vendors whose groups match. */
export const SERVICE_GROUPS = ['MATERIALS', 'PROJECTS', 'RENOVATION', 'ENGINEERING', 'CONTRACTOR'] as const;
export type ServiceGroup = (typeof SERVICE_GROUPS)[number];
export const SERVICE_GROUP_LABELS: Record<ServiceGroup, string> = {
  MATERIALS: 'Construction materials',
  PROJECTS: 'Building construction',
  RENOVATION: 'Renovation and repair',
  ENGINEERING: 'Engineering and architecture',
  CONTRACTOR: 'Contractors and labour teams',
};
/** Feature-management audience each group counts as (used by role-based feature switches). */
export const GROUP_KIND: Record<ServiceGroup, ConstructionKind> = {
  MATERIALS: 'MATERIAL_SUPPLIER', PROJECTS: 'GENERAL_CONTRACTOR', RENOVATION: 'SUBCONTRACTOR', ENGINEERING: 'ENGINEERING_PROFESSIONAL', CONTRACTOR: 'LABOUR_TEAM',
};

/** Step 1 of the customer form: plain-language choices. */
export const NEED_TYPES = ['MATERIALS', 'HOUSE_CONSTRUCTION', 'COMMERCIAL_CONSTRUCTION', 'RENOVATION', 'ENGINEERING', 'CONTRACTOR_LABOUR', 'OTHER'] as const;
export type NeedType = (typeof NEED_TYPES)[number];
export const NEED_LABELS: Record<NeedType, { label: string; hint: string }> = {
  MATERIALS: { label: 'Construction materials', hint: 'Cement, sand, bricks, steel, tiles, pipes, paint…' },
  HOUSE_CONSTRUCTION: { label: 'Complete house construction', hint: 'Build a new house from start to finish' },
  COMMERCIAL_CONSTRUCTION: { label: 'Commercial building construction', hint: 'Shops, offices, apartments, warehouses' },
  RENOVATION: { label: 'Renovation', hint: 'Painting, flooring, plumbing, electrical, roofing, repairs' },
  ENGINEERING: { label: 'Engineering or architectural services', hint: 'House design, drawings, structural design, supervision' },
  CONTRACTOR_LABOUR: { label: 'Contractor or labour team', hint: 'Masons, carpenters, labour teams, specialist contractors' },
  OTHER: { label: 'Other construction requirement', hint: 'Anything else related to construction' },
};
/** Which vendor groups may see a requirement of each type. OTHER reaches every approved construction vendor. */
export const NEED_GROUPS: Record<NeedType, ServiceGroup[]> = {
  MATERIALS: ['MATERIALS'],
  HOUSE_CONSTRUCTION: ['PROJECTS', 'CONTRACTOR'],
  COMMERCIAL_CONSTRUCTION: ['PROJECTS', 'CONTRACTOR'],
  RENOVATION: ['RENOVATION', 'CONTRACTOR'],
  ENGINEERING: ['ENGINEERING'],
  CONTRACTOR_LABOUR: ['CONTRACTOR', 'RENOVATION'],
  OTHER: [...SERVICE_GROUPS],
};
/** Category suggestions per need (customers may also type their own). */
export const NEED_CATEGORIES: Record<NeedType, string[]> = {
  MATERIALS: ['Cement', 'Sand', 'Aggregate', 'Bricks', 'Blocks', 'Steel / rebar', 'Tiles', 'Pipes and fittings', 'Electrical materials', 'Paint', 'Wood and doors', 'Other materials'],
  HOUSE_CONSTRUCTION: ['New house', 'Additional floor', 'Boundary wall', 'Foundation work'],
  COMMERCIAL_CONSTRUCTION: ['Shop / shutter', 'Office building', 'Apartment', 'Warehouse', 'Hotel / restaurant'],
  RENOVATION: ['Painting', 'Flooring', 'Plumbing', 'Electrical', 'Roofing', 'Kitchen', 'Bathroom', 'Waterproofing', 'General repair'],
  ENGINEERING: ['House design and drawings', 'Structural design', 'Map approval (naksha pass)', 'Site supervision', 'Interior design', 'Estimate / BOQ preparation'],
  CONTRACTOR_LABOUR: ['Masons', 'Carpenters', 'Labour team', 'Steel fixers', 'Electrician', 'Plumber', 'Specialist subcontractor'],
  OTHER: ['Other'],
};
export const UNITS = ['bags', 'kg', 'tonnes', 'pieces', 'cu. ft', 'cu. m', 'trucks', 'sq. ft', 'sq. m', 'running ft', 'metres', 'litres', 'sets', 'days', 'storeys', 'lump sum'] as const;
export const CONTACT_METHODS = ['PHONE', 'WHATSAPP', 'VIBER', 'EMAIL'] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];
export const CONTACT_METHOD_LABELS: Record<ContactMethod, string> = { PHONE: 'Phone call', WHATSAPP: 'WhatsApp', VIBER: 'Viber', EMAIL: 'Email' };

/** Vendor dashboard filters. */
export const VENDOR_FILTERS = ['ALL', 'MATERIALS', 'PROJECTS', 'RENOVATION', 'ENGINEERING', 'CONTRACTORS', 'NEARBY', 'NEW', 'QUOTED', 'ACCEPTED', 'CLOSED'] as const;
export type VendorFilter = (typeof VENDOR_FILTERS)[number];
export const FILTER_NEEDS: Partial<Record<VendorFilter, NeedType[]>> = {
  MATERIALS: ['MATERIALS'], PROJECTS: ['HOUSE_CONSTRUCTION', 'COMMERCIAL_CONSTRUCTION'], RENOVATION: ['RENOVATION'], ENGINEERING: ['ENGINEERING'], CONTRACTORS: ['CONTRACTOR_LABOUR'],
};

// ───────────────────────── Records ─────────────────────────

export interface ApproxLocation { province: string; district: string; municipality: string; ward?: number }

export type ConstructionRequirementStatus = 'OPEN' | 'VENDOR_CONFIRMING' | 'AWARDED' | 'COMPLETED' | 'CLOSED' | 'CANCELLED' | 'SUSPENDED';
export const OPEN_FOR_QUOTES: ConstructionRequirementStatus[] = ['OPEN'];

/** What vendors may read. Never holds the customer's name, phone, email or exact address. */
export interface ConstructionRequirement extends BaseDoc {
  ref: string;
  customerUserId: string;
  needType: NeedType;
  title: string;
  category: string;
  description: string;
  quantity?: number;
  unit?: string;
  budget?: number;
  requiredDate?: string;
  location: ApproxLocation;
  needsDelivery: boolean;
  attachmentFileIds: string[];
  quoteDeadline?: string;
  status: ConstructionRequirementStatus;
  /** Status before an admin suspended it, restored when the suspension is lifted. */
  statusBeforeSuspension?: ConstructionRequirementStatus;
  quoteCount: number;
  acceptedQuoteId?: string;
  awardedVendorId?: string;
  closedReason?: string;
  reports: { by: string; role: 'CUSTOMER' | 'VENDOR'; reason: string; at: string; resolved?: boolean }[];
}

/** Private details, stored separately and served only to the customer, admins and — after the reveal — the confirmed vendor. */
export interface ConstructionPrivateDetails extends BaseDoc {
  /** Same id as the requirement. */
  requirementId: string;
  customerUserId: string;
  contactName: string;
  phone: string;
  email?: string;
  preferredContact: ContactMethod;
  siteAddress?: string;
  deliveryAddress?: string;
}

export type ConstructionQuoteStatus = 'SUBMITTED' | 'WITHDRAWN' | 'REJECTED' | 'SELECTED' | 'CONFIRMED' | 'DECLINED' | 'NOT_SELECTED';

export interface QuoteFigures {
  offering: string;
  unitPrice: number;
  quantity: number;
  unit: string;
  deliveryCharge: number;
  labourCharge: number;
  additionalCosts: number;
  completionTime: string;
  conditions: string;
  validUntil: string;
  fileId?: string;
}

export interface ConstructionQuote extends BaseDoc, QuoteFigures {
  requirementId: string;
  vendorId: string;
  submittedBy: string;
  total: number;
  status: ConstructionQuoteStatus;
  /** Earlier versions, kept when the vendor edits (never silently overwritten). */
  revisions: (QuoteFigures & { total: number; revisedAt: string })[];
  selectedAt?: string;
  confirmedAt?: string;
  declinedReason?: string;
  rejectedReason?: string;
  withdrawnAt?: string;
}

/** Questions and answers between the customer and one quoting vendor, through the platform. */
export interface ConstructionMessage extends BaseDoc {
  requirementId: string;
  vendorId: string;
  fromUserId: string;
  fromRole: 'CUSTOMER' | 'VENDOR';
  body: string;
}

/** Selection → vendor confirmation → contact reveal, with fingerprints of what each side agreed to. */
export interface ConstructionAward extends BaseDoc {
  requirementId: string;
  quoteId: string;
  vendorId: string;
  customerUserId: string;
  status: 'SELECTED' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';
  /** SHA-256 of the quotation figures and terms the customer selected. */
  termsHash: string;
  customerAcceptedAt: string;
  customerIp?: string;
  vendorConfirmedAt?: string;
  vendorConfirmedBy?: string;
  vendorIp?: string;
  contactRevealedAt?: string;
}

/** The construction side of a vendor: which services it offers and where. Approved by admins. */
export interface ConstructionVendorProfile {
  vendorId: string;
  services: ServiceGroup[];
  serviceDistricts: string[];
  headline: string;
  experienceYears: number;
  verification: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  verificationNote?: string;
}

// ───────────────────────── Site settings (admin-managed) ─────────────────────────

export const CONSTRUCTION_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const CONSTRUCTION_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export const CATEGORY_KEYS = ['MATERIALS', 'SERVICES', 'PROFESSIONALS'] as const;

export interface ConstructionCategoryCard {
  id: string;
  name: string;
  description: string;
  imageFileId?: string;
  /** Need type the card's button pre-selects in the requirement form. */
  needType: NeedType;
  visible: boolean;
  sortOrder: number;
}

export interface ConstructionSiteSettings {
  banner: {
    enabled: boolean;
    heading: string;
    description: string;
    buttonLabel: string;
    buttonLink: string;
    secondaryLabel: string;
    secondaryLink: string;
    desktopImageFileId?: string;
    mobileImageFileId?: string;
  };
  nav: { enabled: boolean; label: string; position: number };
  categories: ConstructionCategoryCard[];
  /** Days vendors have to quote; 0 = no deadline. */
  quoteDays: number;
  featuredVendorIds: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_CONSTRUCTION_SETTINGS: ConstructionSiteSettings = {
  banner: {
    enabled: true,
    heading: 'Build, Renovate or Find Construction Materials — Everything in One Place',
    description: 'Tell us what you need. Get quotations from verified construction suppliers, contractors, engineers and professionals.',
    buttonLabel: 'Post a Requirement',
    buttonLink: '/construction/post',
    secondaryLabel: 'Explore Construction Vendors',
    secondaryLink: '/construction/vendors',
  },
  nav: { enabled: true, label: 'Construction', position: 3 },
  categories: [
    { id: 'materials', name: 'Construction Materials', description: 'Cement, sand, aggregate, bricks, blocks, steel, tiles, pipes, electrical materials, paint and other materials.', needType: 'MATERIALS', visible: true, sortOrder: 1 },
    { id: 'services', name: 'Construction Services', description: 'House construction, commercial buildings, renovation, painting, flooring, plumbing, electrical, roofing and labour services.', needType: 'HOUSE_CONSTRUCTION', visible: true, sortOrder: 2 },
    { id: 'professionals', name: 'Engineering & Professionals', description: 'Civil engineers, structural engineers, architects, designers, engineering companies, contractors and construction teams.', needType: 'ENGINEERING', visible: true, sortOrder: 3 },
  ],
  quoteDays: 14,
  featuredVendorIds: [],
};

/** Internal path (starting with "/") or an https:// address. Blocks javascript: and other schemes. */
const link = text(300).refine((s) => s === '' || /^\/(?!\/)/.test(s) || /^https:\/\/[^\s]+$/i.test(s), 'Use a site path such as /construction/post or an https:// address');
const fileId = z.string().trim().max(60).optional().transform((v) => (v ? v : undefined));

export const constructionSettingsSchema = z.object({
  banner: z.object({
    enabled: z.boolean(),
    heading: text(160).min(3, 'Add a heading'),
    description: text(400),
    buttonLabel: text(40).min(2, 'Add a button label'),
    buttonLink: link.refine((s) => s !== '', 'Add the button destination'),
    secondaryLabel: text(40),
    secondaryLink: link,
    desktopImageFileId: fileId,
    mobileImageFileId: fileId,
  }),
  nav: z.object({ enabled: z.boolean(), label: text(30).min(2, 'Add a tab name'), position: z.coerce.number().int().min(0).max(20) }),
  categories: z.array(z.object({
    id: text(40).min(1).regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes'),
    name: text(60).min(2, 'Add a name'),
    description: text(300),
    imageFileId: fileId,
    needType: z.enum(NEED_TYPES),
    visible: z.boolean(),
    sortOrder: z.coerce.number().int().min(0).max(99),
  })).max(12).refine((c) => new Set(c.map((x) => x.id)).size === c.length, 'Each category needs a different id'),
  quoteDays: z.coerce.number().int().min(0).max(90),
  featuredVendorIds: z.array(z.string().max(60)).max(24),
});
export type ConstructionSettingsInput = z.infer<typeof constructionSettingsSchema>;

// ───────────────────────── Forms ─────────────────────────

const phone = z.string().trim().max(20).refine(isNepalPhone, 'Enter a valid Nepal phone number, e.g. 98XXXXXXXX');

const requirementBase = z.object({
  needType: z.enum(NEED_TYPES, { error: 'Choose what you need' }),
  title: text(120).min(5, 'Give your requirement a short title (at least 5 characters)'),
  category: text(80).min(2, 'Choose or type a category'),
  description: text(4000).min(10, 'Describe what you need in a sentence or two'),
  quantity: optMoney,
  unit: optText(30),
  budget: optMoney,
  requiredDate: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
  location: z.object({
    province: z.enum(PROVINCES, { error: 'Choose a province' }),
    district: text(60).min(2, 'Choose a district'),
    municipality: text(80).min(2, 'Enter the municipality'),
    ward: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(1, 'Ward must be 1–35').max(35, 'Ward must be 1–35').optional()),
  }).refine((l) => isValidLocation(l.province, l.district), { message: 'This district is not in the selected province', path: ['district'] }),
  siteAddress: optText(300),
  needsDelivery: z.boolean().default(false),
  deliveryAddress: optText(300),
  attachmentFileIds: z.array(z.string().max(60)).max(10).default([]),
  contactName: text(120).min(2, 'Enter your name'),
  phone,
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().toLowerCase().email('Enter a valid email').max(200).optional()),
  preferredContact: z.enum(CONTACT_METHODS).default('PHONE'),
});
export const constructionRequirementSchema = requirementBase
  .refine((r) => r.quantity === undefined || Boolean(r.unit), { message: 'Choose a unit for the quantity', path: ['unit'] })
  .refine((r) => !r.needsDelivery || Boolean(r.deliveryAddress), { message: 'Enter the delivery location', path: ['deliveryAddress'] })
  .refine((r) => r.preferredContact !== 'EMAIL' || Boolean(r.email), { message: 'Add an email to be contacted by email', path: ['email'] });
export type ConstructionRequirementInput = z.infer<typeof constructionRequirementSchema>;

export const constructionQuoteSchema = z.object({
  offering: text(200).min(3, 'Describe the product or service offered'),
  unitPrice: money.refine((v) => v > 0, 'Enter the price'),
  quantity: z.coerce.number().positive('Quantity must be more than 0').max(1e9),
  unit: text(30).min(1, 'Choose a unit'),
  deliveryCharge: money.default(0),
  labourCharge: money.default(0),
  additionalCosts: money.default(0),
  completionTime: text(120).min(2, 'Enter the delivery or completion time'),
  conditions: text(3000).default(''),
  validUntil: isoDate,
  fileId: fileId,
});
export type ConstructionQuoteInput = z.infer<typeof constructionQuoteSchema>;

export const vendorProfileSchema = z.object({
  services: z.array(z.enum(SERVICE_GROUPS)).min(1, 'Choose at least one service'),
  serviceDistricts: z.array(text(60).min(2)).min(1, 'Choose at least one district').max(77),
  headline: text(160).min(5, 'Describe your business in a short line'),
  experienceYears: z.coerce.number().int().min(0).max(80),
});
export type VendorProfileInput = z.infer<typeof vendorProfileSchema>;

/** Price × quantity plus delivery, labour and additional costs, rounded to paisa. */
export function quoteTotal(q: Pick<QuoteFigures, 'unitPrice' | 'quantity' | 'deliveryCharge' | 'labourCharge' | 'additionalCosts'>) {
  const t = q.unitPrice * q.quantity + (q.deliveryCharge || 0) + (q.labourCharge || 0) + (q.additionalCosts || 0);
  return Math.round(t * 100) / 100;
}

export const REQUIREMENT_STATUS_LABELS: Record<ConstructionRequirementStatus, string> = {
  OPEN: 'Receiving quotations', VENDOR_CONFIRMING: 'Waiting for vendor confirmation', AWARDED: 'Vendor confirmed', COMPLETED: 'Completed',
  CLOSED: 'Closed', CANCELLED: 'Cancelled', SUSPENDED: 'Suspended by admin',
};
export const QUOTE_STATUS_LABELS: Record<ConstructionQuoteStatus, string> = {
  SUBMITTED: 'Submitted', WITHDRAWN: 'Withdrawn', REJECTED: 'Rejected by customer', SELECTED: 'Selected – awaiting your confirmation', CONFIRMED: 'Confirmed',
  DECLINED: 'Declined by vendor', NOT_SELECTED: 'Not selected',
};
