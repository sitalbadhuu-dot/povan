import type { Role } from './roles';
import type { SuspendedCapabilities } from './accounts';
import type { BulkDeal } from './bulk';
import type { CommissionSnapshot, FinanceSettings, InvoiceSettings, RefundLine } from './finance';

/** Every stored document carries these fields. Timestamps are ISO-8601 strings set by the server. */
export interface BaseDoc {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  /** true for records created by the demo seed. */
  sample?: boolean;
}

/** PENDING: signed up, waiting for an admin; can buy once the email is verified. REJECTED: an admin turned the sign-up down. See accessOf(). */
export const USER_STATUSES = ['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface User extends BaseDoc {
  email: string;
  name: string;
  phone?: string;
  roles: Role[];
  status: UserStatus;
  /** Why an admin turned the sign-up down or suspended the account. Shown to the person. */
  statusReason?: string;
  emailVerified: boolean;
  organizationId?: string;
  vendorId?: string;
  /** Bumped to revoke all existing sessions. */
  tokenVersion: number;
  passwordHash?: string;
  /** Consecutive wrong passwords since the last successful sign-in (local auth). */
  failedLoginCount?: number;
  /** Sign-in is refused until this time after too many wrong passwords. */
  lockedUntil?: string;
  authProvider: 'local' | 'firebase';
  firebaseUid?: string;
  addresses: Address[];
  wishlist: string[];
  /** Capabilities an admin has suspended on this account (the rest of the account keeps working). */
  suspendedCapabilities?: SuspendedCapabilities;
}
export type PublicUser = Omit<User, 'passwordHash' | 'tokenVersion' | 'failedLoginCount' | 'lockedUntil'>;

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  province: string;
  district: string;
  /** Municipality, metropolitan city or rural municipality. */
  municipality: string;
  ward?: number;
  /** Street / tole / locality. */
  street: string;
  landmark?: string;
  instructions?: string;
  country: string;
  isDefault?: boolean;
  /** Legacy fields from earlier versions (kept readable; new addresses use the structured fields). */
  line1?: string;
  city?: string;
}

// ───────────────────────── Organizations ─────────────────────────
export const ORG_TYPES = ['COMPANY', 'SME', 'EDUCATIONAL', 'HOSPITAL', 'HOTEL', 'NGO', 'INGO', 'CONTRACTOR', 'MUNICIPALITY', 'GOVERNMENT', 'OFFICE', 'OTHER'] as const;
export type OrgType = (typeof ORG_TYPES)[number];
export type OrgVerification = 'UNVERIFIED' | 'SUBMITTED' | 'VERIFIED' | 'REJECTED';
export interface Organization extends BaseDoc {
  name: string;
  type: OrgType;
  registrationNumber?: string;
  panVat?: string;
  address: string;
  country: string;
  email: string;
  phone?: string;
  contactPerson?: string;
  province?: string;
  district?: string;
  municipality?: string;
  ward?: number;
  verificationStatus?: OrgVerification;
  verificationNote?: string;
  documents?: { fileId: string; fileName: string; type: string }[];
  departments: Department[];
}
export interface Department {
  id: string;
  name: string;
  budget: number;
  spent: number;
}
export interface OrganizationMember extends BaseDoc {
  organizationId: string;
  userId: string;
  roles: Role[];
  departmentId?: string;
}

// ───────────────────────── Vendors ─────────────────────────
export const VENDOR_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUESTED', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const;
export const VENDOR_TYPES = ['INDIVIDUAL', 'RETAILER', 'WHOLESALER', 'DISTRIBUTOR', 'MANUFACTURER', 'SERVICE_PROVIDER'] as const;
export type VendorType = (typeof VENDOR_TYPES)[number];
export type VendorStatus = (typeof VENDOR_STATUSES)[number];
export interface Vendor extends BaseDoc {
  ownerUserId: string;
  businessName: string;
  ownerName: string;
  authorizedRepresentative: string;
  email: string;
  phone: string;
  address: string;
  province?: string;
  district?: string;
  municipality?: string;
  vendorType?: VendorType;
  country: string;
  registrationNumber: string;
  panVat?: string;
  categories: string[];
  brands: string[];
  serviceAreas: string[];
  bankDetails?: { bankName: string; accountName: string; accountNumberMasked: string };
  status: VendorStatus;
  statusReason?: string;
  rating: number;
  ratingCount: number;
  yearsInBusiness: number;
  completedContracts: number;
  slug: string;
  description?: string;
  /** Company logo (PUBLIC file id), shown where the supplier is featured. */
  logoFileId?: string;
  /** Seller setting: stock at or below this counts as low (default 5). */
  lowStockAt?: number;
}
export interface VendorDocument extends BaseDoc {
  vendorId: string;
  type: string;
  fileId: string;
  fileName: string;
}

// ───────────────────────── Catalog ─────────────────────────
export interface Category extends BaseDoc {
  name: string;
  slug: string;
  parentId?: string;
  icon?: string;
  description?: string;
  sortOrder?: number;
  /** Hidden from shoppers when false (construction categories start inactive). Missing = active. */
  active?: boolean;
  /** Marketplace section the category belongs to. Missing = the ordinary shop. */
  vertical?: 'SHOP' | 'CONSTRUCTION';
  /** Category image (PUBLIC file id). */
  imageFileId?: string;
  /** Shown first among categories. */
  featured?: boolean;
  /** Missing = eligible. Hidden categories are never recommended. */
  recommendToBuyers?: boolean;
  recommendToSellers?: boolean;
}
export interface Brand extends BaseDoc {
  name: string;
  slug: string;
}
export interface ProductVariant {
  id: string;
  name: string;
  sku: string;
  priceDelta: number;
  stock: number;
}
export interface Product extends BaseDoc {
  vendorId: string;
  name: string;
  slug: string;
  sku: string;
  description: string;
  /** The seller's own Nepali texts, shown when a shopper reads the site in Nepali. */
  nameNe?: string;
  descriptionNe?: string;
  brandId?: string;
  manufacturer?: string;
  model?: string;
  categoryId: string;
  images: string[];
  specifications: { key: string; value: string }[];
  variants: ProductVariant[];
  unit: string;
  price: number;
  /** Wholesale / bulk price breaks: the highest minQty not above the ordered quantity applies. */
  priceTiers?: { minQty: number; unitPrice: number }[];
  /** Minimum order quantity (defaults to 1). */
  minOrderQty?: number;
  /** Set when the seller offers this product as a bulk listing. */
  bulkDeal?: BulkDeal | null;
  discountPercent: number;
  taxPercent: number;
  stock: number;
  /** Shipping weight per unit, used to price delivery partner charges. */
  weightKg?: number;
  warranty?: string;
  returnPolicy?: string;
  shippingInfo?: string;
  /** PENDING_REVIEW until an admin approves the listing (when product approval is enabled). */
  status: ProductStatus;
  reviewNote?: string;
  featured?: boolean;
  rating: number;
  ratingCount: number;
  soldCount: number;
}
/** Products a person can save in the browser before signing in. */
export const MAX_SAVED = 50;
/** What a product card shows. The homepage sends only this, because people who are not signed in see it too. */
export type CardProduct = Pick<Product, 'id' | 'name' | 'nameNe' | 'slug' | 'images' | 'categoryId' | 'manufacturer' | 'price' | 'discountPercent' | 'priceTiers' | 'minOrderQty' | 'stock' | 'rating' | 'ratingCount'> & { bulkDeal?: { active: boolean } | null; vendorName?: string };
export const PRODUCT_STATUSES = ['PENDING_REVIEW', 'ACTIVE', 'INACTIVE', 'OUT_OF_STOCK', 'REJECTED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export interface ProductQuestion extends BaseDoc {
  productId: string;
  vendorId: string;
  userId: string;
  userName: string;
  question: string;
  answer?: string;
  answeredAt?: string;
  answeredBy?: string;
}
export interface Review extends BaseDoc {
  productId: string;
  userId: string;
  userName: string;
  rating: number;
  comment: string;
}

// ───────────────────────── Shopping ─────────────────────────
export interface CartItem {
  productId: string;
  variantId?: string;
  quantity: number;
  /** An accepted bulk offer: fixes the price for exactly this quantity. */
  bulkOfferId?: string;
}
export interface Cart extends BaseDoc {
  userId: string;
  items: CartItem[];
  couponCode?: string;
}
export interface Coupon extends BaseDoc {
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  minSubtotal: number;
  active: boolean;
  /** Optional rules; null or missing means "no limit". maxDiscount applies to PERCENT coupons only. */
  maxDiscount?: number | null;
  usageLimit?: number | null;
  perUserLimit?: number | null;
  startsAt?: string | null;
  expiresAt?: string | null;
  /** Set when a used coupon is retired. The record stays for order history. */
  archivedAt?: string | null;
  /** Codes this coupon had before it was renamed. */
  previousCodes?: string[];
  lastUsedAt?: string;
}
export const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
export interface OrderItem {
  productId: string;
  variantId?: string;
  vendorId: string;
  name: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  /** Seller discount plus this line's share of the coupon. */
  discount: number;
  tax: number;
  lineTotal: number;
  /** Since 0.0.2: the parts of `discount`, the VAT rate, unit weight and the commission frozen at checkout. */
  productDiscount?: number;
  couponDiscount?: number;
  taxPercent?: number;
  weightKg?: number;
  commission?: CommissionSnapshot;
  bulkOfferId?: string;
}
export interface Order extends BaseDoc {
  orderNumber: string;
  userId: string;
  items: OrderItem[];
  vendorIds: string[];
  address: Address;
  deliveryMethod: 'STANDARD' | 'EXPRESS' | 'PICKUP';
  paymentMethod: PaymentMethodCode;
  /** The code as it was at checkout; later coupon edits never change it. */
  couponCode?: string;
  couponId?: string;
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  total: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  history: { status: string; at: string; by: string; note?: string }[];
  idempotencyKey?: string;
  returnReason?: string;
  contactEmail?: string;
  shipment?: { managedBy: 'SELLER' | 'PLATFORM'; courier?: string; trackingNumber?: string; trackingUrl?: string; estimatedDelivery?: string };
  deliveryConfirmedAt?: string;
  /** Platform commission on this order, snapshotted at checkout (sum of the line snapshots). */
  commission?: number;
  /** All vendor orders from one checkout share this id (one customer invoice per checkout). */
  checkoutId?: string;
  /** Cash-on-delivery charge to the customer (included in total). */
  codCharge?: number;
  /** Seller earnings at checkout (lines + platform coupon subsidy − commission), before delivery/COD items. */
  vendorEarning?: number;
  /** 1 once the order's finance records (snapshot, delivery record, ledger) exist. */
  financeVersion?: number;
}
export type PaymentMethodCode = 'COD' | 'BANK_TRANSFER' | 'CARD' | 'ESEWA' | 'KHALTI' | 'FONEPAY';
export interface Payment extends BaseDoc {
  ref: string;
  kind: 'ORDER' | 'INVOICE' | 'REFUND';
  targetId: string;
  /** A single gateway payment can cover all vendor orders from one checkout. */
  targetIds?: string[];
  method: PaymentMethodCode;
  amount: number;
  status: PaymentStatus;
  gatewayRef?: string;
  recordedBy?: string;
  note?: string;
  /** Set once when an online payment stays unresolved at the gateway for too long and finance was asked to check it. */
  reviewFlaggedAt?: string;
}

// ───────────────────────── Procurement ─────────────────────────
export const REQUIREMENT_STATUSES = [
  'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'CLOSED',
  'UNDER_EVALUATION', 'NEGOTIATION', 'AWARD_PENDING_APPROVAL', 'AWARDED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'REOPENED', 'EXPIRED',
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
export const PROCUREMENT_METHODS = ['RFQ', 'SEALED_BID', 'REVERSE_AUCTION', 'RFP', 'DIRECT'] as const;
export type ProcurementMethod = (typeof PROCUREMENT_METHODS)[number];
export type Visibility = 'PUBLIC' | 'CATEGORY' | 'LOCATION' | 'INVITED_ONLY' | 'VERIFIED_ONLY';

export interface EvaluationWeights {
  price: number;
  technical: number;
  warranty: number;
  delivery: number;
  experience: number;
}

/** One line of a multi-item requirement. Single-item requirements have exactly one. */
export interface RequirementItem {
  id: string;
  name: string;
  specifications: string;
  quantity: number;
  unit: string;
  estimatedUnitPrice: number;
  preferredBrand?: string;
}
export interface Requirement extends BaseDoc {
  reference: string;
  title: string;
  ownerUserId: string;
  organizationId?: string;
  departmentId?: string;
  requestingDepartment?: string;
  categoryId: string;
  subcategoryId?: string;
  description: string;
  specifications: { key: string; value: string }[];
  items?: RequirementItem[];
  preferredBrand?: string;
  alternativeBrandsAllowed?: boolean;
  minimumSpecifications?: string;
  negotiation?: { round: number; deadline: string; note: string; openedBy: string; openedAt: string; closed?: boolean };
  quantity: number;
  unit: string;
  estimatedUnitPrice: number;
  estimatedBudget: number;
  budgetType: 'FIXED' | 'ESTIMATED' | 'NOT_DISCLOSED';
  deliveryLocation: string;
  deliveryDeadline: string;
  bidOpeningAt: string;
  bidDeadline: string;
  warrantyRequirement?: string;
  requiredDocuments: string[];
  specialConditions?: string;
  attachments: { fileId: string; fileName: string }[];
  method: ProcurementMethod;
  visibility: Visibility;
  invitedVendorIds: string[];
  verifiedOnly: boolean;
  allowBidEdits: boolean;
  allowWithdrawal: boolean;
  auction?: { startAt: string; endAt: string; minDecrement: number; startingPrice?: number };
  weights: EvaluationWeights;
  status: RequirementStatus;
  statusHistory: { status: RequirementStatus; at: string; by: string; note?: string }[];
  amendmentCount: number;
  publishedAt?: string;
  awardedBidId?: string;
  awardedVendorId?: string;
  purchaseOrderId?: string;
  directReason?: string;
}

export interface RequirementInvitation extends BaseDoc {
  requirementId: string;
  vendorId: string;
  reason: 'CATEGORY' | 'LOCATION' | 'MANUAL' | 'SPECIALIZATION' | 'PUBLIC';
  status: 'SENT' | 'ACCEPTED' | 'DECLINED';
  respondedAt?: string;
}
export interface RequirementQuestion extends BaseDoc {
  requirementId: string;
  vendorId: string;
  question: string;
  answer?: string;
  answeredAt?: string;
  /** Answers are published to all participating vendors without naming the asker. */
  public: boolean;
}
export interface RequirementAmendment extends BaseDoc {
  requirementId: string;
  number: number;
  summary: string;
  changes: { field: string; from: unknown; to: unknown }[];
}

export const BID_STATUSES = ['DRAFT', 'SUBMITTED', 'WITHDRAWN', 'LOCKED', 'DISQUALIFIED', 'SHORTLISTED', 'REJECTED', 'AWARDED', 'NOT_SELECTED'] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

export interface BidLine {
  /** Requirement item this line prices (multi-item requirements). */
  itemId?: string;
  productOffered: string;
  brand: string;
  manufacturer?: string;
  model: string;
  specifications: string;
  compliance: 'FULL' | 'PARTIAL' | 'NON_COMPLIANT';
  quantity: number;
  availableStock: number;
  unitPrice: number;
}
export interface BidPricing {
  lineTotal: number;
  discount: number;
  taxPercent: number;
  tax: number;
  shipping: number;
  additionalCosts: number;
  total: number;
}
export interface Bid extends BaseDoc {
  requirementId: string;
  vendorId: string;
  quotationRef: string;
  /** First / only line (kept for single-item requirements and older records). */
  line: BidLine;
  /** One line per requirement item. */
  lines?: BidLine[];
  pricing: BidPricing;
  shortlistedAt?: string;
  rejectionReason?: string;
  negotiationRound?: number;
  warrantyMonths: number;
  deliveryDays: number;
  paymentTerms: string;
  validityDays: number;
  technicalProposal?: string;
  financialProposal?: string;
  remarks?: string;
  documents: { fileId: string; fileName: string; type: string }[];
  status: BidStatus;
  version: number;
  submittedAt?: string;
  disqualificationReason?: string;
}
export interface BidRevision extends BaseDoc {
  bidId: string;
  requirementId: string;
  vendorId: string;
  version: number;
  action: 'SUBMIT' | 'REVISE' | 'WITHDRAW' | 'AUCTION_DECREMENT' | 'NEGOTIATED_OFFER';
  snapshot: Pick<Bid, 'line' | 'lines' | 'pricing' | 'warrantyMonths' | 'deliveryDays' | 'paymentTerms' | 'validityDays'>;
}

export interface EvaluationScore extends BaseDoc {
  requirementId: string;
  bidId: string;
  evaluatorId: string;
  technicalPass: boolean;
  technicalScore: number; // 0..100
  experienceScore: number; // 0..100
  comment: string;
  submitted: boolean;
}
export interface ScoredBid {
  bidId: string;
  vendorId: string;
  vendorName: string;
  total: number;
  technicalPass: boolean;
  scores: EvaluationWeights; // weighted points per criterion
  weightedTotal: number;
  rank: number;
}
export interface Evaluation extends BaseDoc {
  requirementId: string;
  weights: EvaluationWeights;
  results: ScoredBid[];
  recommendedBidId?: string;
  recommendationNote?: string;
  status: 'IN_PROGRESS' | 'RECOMMENDED' | 'APPROVED' | 'RETURNED';
}

export type ApprovalSubject = 'REQUIREMENT_PUBLICATION' | 'AWARD';
export interface Approval extends BaseDoc {
  subject: ApprovalSubject;
  subjectId: string;
  requirementId: string;
  organizationId?: string;
  ownerUserId: string;
  level: number;
  amount: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED';
  requestedBy: string;
  decidedBy?: string;
  decidedAt?: string;
  comment?: string;
  delegatedTo?: string;
}

export const PO_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'ACKNOWLEDGED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED', 'CANCELLED'] as const;
export type POStatus = (typeof PO_STATUSES)[number];
export interface PurchaseOrderItem {
  description: string;
  brand: string;
  model: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  receivedQty: number;
  rejectedQty: number;
}
export interface PurchaseOrder extends BaseDoc {
  poNumber: string;
  requirementId: string;
  requirementRef: string;
  bidId: string;
  vendorId: string;
  ownerUserId: string;
  organizationId?: string;
  buyerName: string;
  vendorName: string;
  items: PurchaseOrderItem[];
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  additionalCosts: number;
  total: number;
  deliveryLocation: string;
  deliveryDeadline: string;
  paymentTerms: string;
  warranty: string;
  terms: string;
  status: POStatus;
  history: { status: POStatus; at: string; by: string; note?: string }[];
  signatures: { role: string; name: string; at: string }[];
  dispatch?: { carrier: string; trackingRef: string; dispatchedAt: string; expectedAt: string };
  /** Buyer's rating of the vendor once the PO is completed (one per PO). */
  vendorRating?: { score: number; comment?: string; by: string; at: string };
}
export interface GoodsReceipt extends BaseDoc {
  grnNumber: string;
  purchaseOrderId: string;
  receivedBy: string;
  lines: { index: number; receivedQty: number; acceptedQty: number; rejectedQty: number; note?: string }[];
  inspectionNote: string;
  evidenceFileIds: string[];
  confirmed: boolean;
}
export interface Invoice extends BaseDoc {
  invoiceNumber: string;
  kind: 'VENDOR' | 'CUSTOMER';
  purchaseOrderId?: string;
  orderId?: string;
  vendorId?: string;
  ownerUserId: string;
  organizationId?: string;
  amount: number;
  tax: number;
  status: 'SUBMITTED' | 'APPROVED' | 'PAID' | 'REJECTED';
  dueDate: string;
  fileId?: string;
  paidAmount: number;
}
export interface Refund extends BaseDoc {
  orderId: string;
  userId: string;
  amount: number;
  reason: string;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'PAID';
  /** What is refunded. Missing on old records = the whole order. */
  lines?: RefundLine[];
  shipping?: number;
  codCharge?: number;
  /** BEFORE_DELIVERY (cancelled / failed) or AFTER_DELIVERY (return, damaged or missing items). */
  stage?: 'BEFORE_DELIVERY' | 'AFTER_DELIVERY';
  reference?: string;
}

export interface Notification extends BaseDoc {
  userId: string;
  event: string;
  title: string;
  body: string;
  link?: string;
  read: boolean;
  channels: ('IN_APP' | 'EMAIL' | 'SMS' | 'PUSH')[];
}
/** One problem on one day: a request the server refused (4xx) or failed to answer (5xx), or a background job that failed. */
export interface ErrorLog {
  id: string; day: string; method: string; route: string; status: number; message: string;
  count: number; firstAt: string; lastAt: string;
  /** The most recent example. */
  path?: string; userId?: string; stack?: string;
}

export interface AuditLog extends BaseDoc {
  actorId: string;
  actorEmail?: string;
  action: string;
  entity: string;
  entityId: string;
  organizationId?: string;
  details?: Record<string, unknown>;
  ip?: string;
}
/** Buyer-to-vendor clarification request on a specific quotation. */
export interface Clarification extends BaseDoc {
  requirementId: string;
  bidId: string;
  vendorId: string;
  askedBy: string;
  message: string;
  response?: string;
  respondedAt?: string;
  respondedBy?: string;
}

export const TICKET_TYPES = ['SUPPORT', 'COMPLAINT', 'DISPUTE'] as const;
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export interface Ticket extends BaseDoc {
  ref: string;
  type: (typeof TICKET_TYPES)[number];
  status: (typeof TICKET_STATUSES)[number];
  subject: string;
  raisedBy: string;
  raisedByName: string;
  /** What the ticket is about. Parties to it (buyer, vendor) can read and reply. */
  subject_ref?: { kind: 'ORDER' | 'PURCHASE_ORDER' | 'PRODUCT' | 'VENDOR' | 'REQUIREMENT'; id: string; label?: string };
  partyUserIds: string[];
  assignedTo?: string;
  priority: 'LOW' | 'NORMAL' | 'HIGH';
  messages: { id: string; by: string; byName: string; role: 'REQUESTER' | 'PARTY' | 'SUPPORT'; body: string; at: string }[];
  resolution?: string;
}

export interface StoredFile extends BaseDoc {
  ownerUserId: string;
  fileName: string;
  mimeType: string;
  size: number;
  storagePath: string;
  /** Who may download: the owner, plus these scopes. */
  scope: { kind: 'PUBLIC' } | { kind: 'VENDOR'; vendorId: string } | { kind: 'REQUIREMENT'; requirementId: string } | { kind: 'BID'; requirementId: string } | { kind: 'PRIVATE' }
    | { kind: 'CONSTRUCTION'; requirementId: string } | { kind: 'CONSTRUCTION_QUOTE'; requirementId: string; vendorId: string };
}

// ───────────────────────── Advertisement / campaign popups ─────────────────────────
export const CAMPAIGN_FREQUENCIES = ['EVERY_VISIT', 'ONCE_PER_SESSION', 'ONCE_PER_DAY', 'ONCE_PER_VISITOR'] as const;
export type CampaignFrequency = (typeof CAMPAIGN_FREQUENCIES)[number];
export const CAMPAIGN_DEVICES = ['ALL', 'DESKTOP', 'MOBILE'] as const;
export type CampaignDevice = (typeof CAMPAIGN_DEVICES)[number];
/** Which part of the popup opens the destination link. */
export const CAMPAIGN_CLICK_TARGETS = ['IMAGE_AND_BUTTON', 'IMAGE', 'BUTTON'] as const;
export type CampaignClickTarget = (typeof CAMPAIGN_CLICK_TARGETS)[number];
export type CampaignStatus = 'ACTIVE' | 'INACTIVE' | 'SCHEDULED' | 'EXPIRED';

export interface Campaign extends BaseDoc {
  name: string;
  description?: string;
  /** Banner image: a PUBLIC image in `files`, served by GET /api/files/:id. */
  imageFileId: string;
  /** Absolute http(s) URL or an internal path such as /shop?category=c_electronics. */
  linkUrl: string;
  openInNewTab: boolean;
  clickTarget: CampaignClickTarget;
  /** CTA button text; no button when empty. */
  ctaText?: string;
  enabled: boolean;
  /** Seconds the popup stays open before closing itself; null = stays until the visitor closes it. */
  durationSeconds: number | null;
  frequency: CampaignFrequency;
  /** Seconds after the page loads before the popup appears; 0 = immediately. */
  delaySeconds: number;
  startAt?: string;
  endAt?: string;
  devices: CampaignDevice;
  /** Higher shows first when several campaigns are live; only one popup is shown per page load. */
  priority: number;
}
/** What the storefront receives: only live campaigns, without admin bookkeeping. */
export type PublicCampaign = Pick<Campaign, 'id' | 'name' | 'description' | 'linkUrl' | 'openInNewTab' | 'clickTarget' | 'ctaText' | 'durationSeconds' | 'frequency' | 'delaySeconds' | 'devices' | 'priority' | 'updatedAt'> & { imageUrl: string };

/** What the settings page may know about the email service. The key itself never leaves the server. */
export interface EmailServiceView {
  source: 'SAVED' | 'SERVER' | 'NONE'; service: 'SENDGRID' | 'SMTP'; host: string; port: number; user: string; fromEmail: string; fromName: string;
  keySaved: boolean; keyUnreadable: boolean; keyHint?: string; updatedAt?: string;
}

export interface PlatformSettings {
  platformName: string;
  tagline: string;
  currency: string;
  commissionPercent: number;
  defaultWeights: EvaluationWeights;
  shipping: { standard: number; express: number; freeOver: number };
  paymentMethods: Record<PaymentMethodCode, { enabled: boolean; configured: boolean; label: string }>;
  awardApprovalThreshold: number;
  closingSoonHours: number;
  /** Default VAT for new listings and quotations (Nepal VAT is 13%). */
  vatPercent: number;
  productApprovalRequired: boolean;
  fees: { listingFee: number; procurementServiceFeePercent: number; awardFeePercent: number; sellerSubscriptionMonthly: number; vendorSubscriptionMonthly: number };
  notifications: { email: boolean; sms: boolean };
  support: { email: string; phone: string; hours: string };
  /** Legacy: imported once into `homeBanners` and no longer shown or edited here. */
  banners: { id: string; title: string; subtitle: string; ctaLabel: string; ctaLink: string; tone: 'navy' | 'blue' | 'red' }[];
  policies: { terms: string; privacy: string; returns: string };
  returnWindowDays: number;
  /** Bank account details shown to customers who choose Bank Transfer (bank, account name and number, branch). */
  bankTransferDetails: string;
  /** Unpaid eSewa / Khalti orders are cancelled (stock released) after this many minutes, once the gateway confirms they were not paid. */
  onlinePaymentExpiryMinutes: number;
  /** Commission base, coupon funding, COD charge and settlement schedule (0.0.2). */
  finance: FinanceSettings;
  /** Customer invoice: title, stage and the company details printed on it (0.0.2). */
  invoice: InvoiceSettings;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
