// Input validation schemas shared by the API (authoritative) and the web forms (previews).
import { z } from 'zod';
import { ORG_TYPES, PROCUREMENT_METHODS, VENDOR_TYPES } from './types';
import { round2 } from './calc';
import { isNepalPhone, isValidLocation, PROVINCES } from './nepal';
import { ROLES } from './roles';

// Rounded here, so every total is worked out from the amounts that are saved.
const money = z.coerce.number().min(0).max(1e12).transform(round2);
const posInt = z.coerce.number().int().positive().max(1e9);
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
const text = (max = 500) => z.string().trim().max(max);
const specs = z.array(z.object({ key: text(100).min(1), value: text(500) })).max(60).default([]);
export const nepalPhone = z.string().trim().max(20).refine(isNepalPhone, 'Enter a valid Nepal phone number, e.g. 98XXXXXXXX');
const province = z.enum(PROVINCES, { error: 'Choose a province' });
const district = text(60).min(2, 'Choose a district');
const ward = z.coerce.number().int().min(1, 'Ward must be 1–35').max(35, 'Ward must be 1–35');

export const registerSchema = z.object({
  name: text(120).min(2, 'Name is required'),
  email: z.string().trim().toLowerCase().email(),
  phone: nepalPhone,
  password: z.string().min(8, 'At least 8 characters').max(128).regex(/[A-Za-z]/, 'Include a letter').regex(/[0-9]/, 'Include a number'),
  accountType: z.enum(['CUSTOMER', 'VENDOR', 'ORGANIZATION']).default('CUSTOMER'),
});
/** Super admins may leave out the current password; the server asks everyone else for it. */
export const passwordChangeSchema = z.object({ current: z.string().max(128).optional(), password: registerSchema.shape.password });
export const passwordSetSchema = passwordChangeSchema.pick({ password: true });
export const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(128) });
export const profileSchema = z.object({ name: text(120).min(2), phone: nepalPhone.optional() });

export const addressSchema = z.object({
  label: text(40).min(1),
  fullName: text(120).min(2),
  phone: nepalPhone,
  province,
  district,
  municipality: text(80).min(2, 'Enter the municipality or rural municipality'),
  ward,
  street: text(200).min(2, 'Enter the street, tole or locality'),
  landmark: text(120).optional(),
  instructions: text(300).optional(),
  country: z.literal('Nepal').default('Nepal'),
  isDefault: z.boolean().optional(),
}).refine((a) => isValidLocation(a.province, a.district), { path: ['district'], message: 'This district is not in the selected province' });

export const productSchema = z.object({
  name: text(200).min(2),
  sku: text(60).min(1),
  description: text(5000).default(''),
  nameNe: text(200).optional(),
  descriptionNe: text(5000).optional(),
  brandId: z.string().max(60).optional(),
  manufacturer: text(120).optional(),
  model: text(120).optional(),
  categoryId: z.string().min(1).max(60),
  images: z.array(z.string().max(500)).max(10).default([]),
  specifications: specs,
  variants: z.array(z.object({ id: z.string().max(40), name: text(80), sku: text(60), priceDelta: z.coerce.number().transform(round2), stock: z.coerce.number().int().min(0) })).max(30).default([]),
  unit: text(20).default('pcs'),
  price: money,
  priceTiers: z.array(z.object({ minQty: z.coerce.number().int().min(2), unitPrice: money })).max(10).default([]),
  minOrderQty: z.coerce.number().int().min(1).max(100000).default(1),
  discountPercent: z.coerce.number().min(0).max(90).default(0),
  taxPercent: z.coerce.number().min(0).max(50).default(13),
  stock: z.coerce.number().int().min(0).max(1e7),
  /** Shipping weight, used to match delivery partner rates. */
  weightKg: z.coerce.number().min(0).max(1000).optional(),
  warranty: text(200).optional(),
  returnPolicy: text(500).optional(),
  shippingInfo: text(500).optional(),
  /** Vendors choose to publish (ACTIVE) or keep unpublished (INACTIVE); approval state is set by the server. */
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  featured: z.boolean().optional(),
}).superRefine((p, ctx) => {
  const sorted = [...p.priceTiers].sort((a, b) => a.minQty - b.minQty);
  sorted.forEach((t, i) => {
    if (t.unitPrice >= p.price) ctx.addIssue({ code: 'custom', path: ['priceTiers', i, 'unitPrice'], message: 'Bulk price must be lower than the retail price' });
    if (i > 0 && t.unitPrice > sorted[i - 1].unitPrice) ctx.addIssue({ code: 'custom', path: ['priceTiers', i, 'unitPrice'], message: 'Larger quantities cannot cost more per unit' });
  });
});

export const cartItemSchema = z.object({ productId: z.string().min(1).max(60), variantId: z.string().max(40).optional(), quantity: z.coerce.number().int().min(0).max(1000),
  /** Only to remove an agreed bulk line (quantity 0); its quantity and price are fixed by the offer. */
  bulkOfferId: z.string().max(60).optional() });
export const checkoutSchema = z.object({
  addressId: z.string().min(1),
  deliveryMethod: z.enum(['STANDARD', 'EXPRESS', 'PICKUP']),
  paymentMethod: z.enum(['COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY']),
  couponCode: z.string().trim().toUpperCase().max(30).optional(),
  deliveryInstructions: text(300).optional(),
  idempotencyKey: z.string().min(8).max(80),
});

export const vendorSchema = z.object({
  businessName: text(200).min(2),
  ownerName: text(120).min(2),
  authorizedRepresentative: text(120).min(2),
  email: z.string().trim().toLowerCase().email(),
  phone: nepalPhone,
  address: text(300).min(3),
  province: province.optional(),
  district: text(60).optional(),
  municipality: text(80).optional(),
  vendorType: z.enum(VENDOR_TYPES).default('RETAILER'),
  country: text(80).default('Nepal'),
  registrationNumber: text(60).min(2),
  panVat: text(30).optional(),
  categories: z.array(z.string().max(60)).min(1, 'Choose at least one category').max(30),
  brands: z.array(text(60)).max(50).default([]),
  serviceAreas: z.array(text(80)).min(1, 'Add at least one service area').max(80),
  yearsInBusiness: z.coerce.number().int().min(0).max(200).default(0),
  description: text(2000).optional(),
  bankDetails: z.object({ bankName: text(120), accountName: text(120), accountNumber: z.string().trim().regex(/^[0-9A-Za-z\-]{4,34}$/) }).optional(),
});

export const organizationSchema = z.object({
  name: text(200).min(2),
  type: z.enum(ORG_TYPES),
  registrationNumber: text(60).optional(),
  panVat: text(30).optional(),
  contactPerson: text(120).optional(),
  address: text(300).min(3),
  province: province.optional(),
  district: text(60).optional(),
  municipality: text(80).optional(),
  ward: ward.optional(),
  country: text(80).default('Nepal'),
  email: z.string().trim().toLowerCase().email(),
  phone: nepalPhone.optional(),
});

const weightsSchema = z.object({ price: z.coerce.number().min(0).max(100), technical: z.coerce.number().min(0).max(100), warranty: z.coerce.number().min(0).max(100), delivery: z.coerce.number().min(0).max(100), experience: z.coerce.number().min(0).max(100) })
  .refine((w) => Math.abs(w.price + w.technical + w.warranty + w.delivery + w.experience - 100) < 0.001, 'Weights must total 100%');
export { weightsSchema };

export const requirementSchema = z.object({
  title: text(200).min(5, 'Give the requirement a clear title'),
  organizationId: z.string().max(60).optional(),
  departmentId: z.string().max(60).optional(),
  requestingDepartment: text(120).optional(),
  categoryId: z.string().min(1, 'Choose a category').max(60),
  subcategoryId: z.string().max(60).optional(),
  description: text(5000).min(10, 'Describe what you need'),
  specifications: specs,
  items: z.array(z.object({
    id: z.string().max(40).optional(),
    name: text(200).min(2, 'Name each item'),
    specifications: text(3000).default(''),
    quantity: posInt,
    unit: text(20).min(1).default('pcs'),
    estimatedUnitPrice: money.default(0),
    preferredBrand: text(80).optional(),
  })).max(50).optional(),
  preferredBrand: text(80).optional(),
  alternativeBrandsAllowed: z.boolean().default(true),
  minimumSpecifications: text(3000).optional(),
  quantity: posInt,
  unit: text(20).min(1).default('pcs'),
  estimatedUnitPrice: money.default(0),
  budgetType: z.enum(['FIXED', 'ESTIMATED', 'NOT_DISCLOSED']).default('ESTIMATED'),
  deliveryLocation: text(200).min(2),
  deliveryDeadline: isoDate,
  bidOpeningAt: isoDate,
  bidDeadline: isoDate,
  warrantyRequirement: text(300).optional(),
  requiredDocuments: z.array(text(120)).max(20).default([]),
  specialConditions: text(3000).optional(),
  attachments: z.array(z.object({ fileId: z.string().max(60), fileName: text(200) })).max(10).default([]),
  method: z.enum(PROCUREMENT_METHODS).default('RFQ'),
  visibility: z.enum(['PUBLIC', 'CATEGORY', 'LOCATION', 'INVITED_ONLY', 'VERIFIED_ONLY']).default('CATEGORY'),
  invitedVendorIds: z.array(z.string().max(60)).max(200).default([]),
  verifiedOnly: z.boolean().default(true),
  allowBidEdits: z.boolean().default(true),
  allowWithdrawal: z.boolean().default(true),
  auction: z.object({ startAt: isoDate, endAt: isoDate, minDecrement: money, startingPrice: money.optional() }).optional(),
  weights: weightsSchema.optional(),
  directReason: text(1000).optional(),
}).superRefine((r, ctx) => {
  if (Date.parse(r.bidOpeningAt) < Date.parse(r.bidDeadline)) ctx.addIssue({ code: 'custom', path: ['bidOpeningAt'], message: 'Bid opening must be at or after the submission deadline' });
  if (Date.parse(r.deliveryDeadline) <= Date.parse(r.bidDeadline)) ctx.addIssue({ code: 'custom', path: ['deliveryDeadline'], message: 'Delivery deadline must be after the bid deadline' });
  if (r.method === 'REVERSE_AUCTION' && !r.auction) ctx.addIssue({ code: 'custom', path: ['auction'], message: 'Reverse auctions need an auction window and minimum decrement' });
  if (r.method === 'REVERSE_AUCTION' && r.auction) {
    if (Date.parse(r.auction.startAt) >= Date.parse(r.auction.endAt)) ctx.addIssue({ code: 'custom', path: ['auction'], message: 'Auction must end after it starts' });
    if (Date.parse(r.auction.endAt) > Date.parse(r.bidDeadline)) ctx.addIssue({ code: 'custom', path: ['auction'], message: 'Auction must end by the bid deadline' });
    if (!(r.auction.minDecrement > 0)) ctx.addIssue({ code: 'custom', path: ['auction'], message: 'Set a minimum decrement above zero' });
  }
  if (r.method === 'DIRECT' && !r.directReason) ctx.addIssue({ code: 'custom', path: ['directReason'], message: 'Direct procurement needs a justification' });
  if (r.visibility === 'INVITED_ONLY' && r.invitedVendorIds.length === 0) ctx.addIssue({ code: 'custom', path: ['invitedVendorIds'], message: 'Invite at least one vendor' });
});
export type RequirementInput = z.infer<typeof requirementSchema>;

const bidLine = z.object({
  itemId: z.string().max(40).optional(),
  productOffered: text(200).min(2, 'Describe the product offered'),
  brand: text(80).min(1, 'Brand is required'),
  manufacturer: text(120).optional(),
  model: text(120).min(1, 'Model is required'),
  specifications: text(5000).default(''),
  compliance: z.enum(['FULL', 'PARTIAL', 'NON_COMPLIANT']),
  quantity: posInt,
  availableStock: z.coerce.number().int().min(0),
  // A quotation must carry a real price: zero or negative unit prices would distort the comparison and the PO.
  unitPrice: money.refine((v) => v > 0, 'Enter a unit price above zero'),
});
export const bidSchema = z.object({
  /** Single-item requirements send line; multi-item requirements send lines (one per item). */
  line: bidLine.optional(),
  lines: z.array(bidLine).max(50).optional(),
  discount: money.default(0),
  taxPercent: z.coerce.number().min(0).max(50).default(13),
  shipping: money.default(0),
  additionalCosts: money.default(0),
  warrantyMonths: z.coerce.number().int().min(0).max(240),
  deliveryDays: z.coerce.number().int().min(1).max(730),
  paymentTerms: text(300).min(2),
  validityDays: z.coerce.number().int().min(1).max(365),
  technicalProposal: text(10000).optional(),
  financialProposal: text(10000).optional(),
  remarks: text(2000).optional(),
  documents: z.array(z.object({ fileId: z.string().max(60), fileName: text(200), type: text(80) })).max(20).default([]),
}).refine((b) => Boolean(b.line) || Boolean(b.lines?.length), { path: ['line'], message: 'Price at least one line' });
export type BidInput = z.infer<typeof bidSchema>;

export const scoreSchema = z.object({
  technicalPass: z.boolean(),
  technicalScore: z.coerce.number().min(0).max(100),
  experienceScore: z.coerce.number().min(0).max(100),
  comment: text(2000).default(''),
  submit: z.boolean().default(false),
});

export const ticketSchema = z.object({
  type: z.enum(['SUPPORT', 'COMPLAINT', 'DISPUTE']),
  subject: text(200).min(5, 'Add a short subject'),
  body: text(5000).min(10, 'Describe the issue'),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH']).default('NORMAL'),
  ref: z.object({ kind: z.enum(['ORDER', 'PURCHASE_ORDER', 'PRODUCT', 'VENDOR', 'REQUIREMENT']), id: z.string().min(1).max(60) }).optional(),
});

export const roleAssignSchema = z.object({ roles: z.array(z.enum(ROLES)).min(1) });

const emailSender = { key: z.string().trim().max(500).optional(), fromEmail: z.string().trim().email('Enter the sender email address'), fromName: z.string().trim().min(1, 'Enter the sender name').max(80).regex(/^[^\r\n]*$/) };
export const emailServiceSchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('SENDGRID'), ...emailSender, key: z.string().trim().max(500).regex(/^(SG\.[\w.-]+)?$/, 'A SendGrid API key starts with SG.').optional() }),
  z.object({ service: z.literal('SMTP'), ...emailSender, host: z.string().trim().max(200).regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i, 'Enter the server name, such as smtp.example.com'), port: z.coerce.number().int().min(1).max(65535), user: z.string().trim().max(200) }),
]);
export type EmailServiceInput = z.infer<typeof emailServiceSchema>;
