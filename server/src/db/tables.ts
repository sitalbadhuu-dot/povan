// Every table in the PostgreSQL database. See columns.ts for the building blocks.
//
// To change a table: change it here and in the record's type, then add the next file in migrations/. A test applies the
// migrations to an empty database and compares the result with this file, so neither can be forgotten.
import type { AccountControl, DemandStat, Suspension, UserActivity, UserPreferences } from '../../../shared/accounts';
import { CAPABILITIES, MODULES } from '../../../shared/accounts';
import type { BulkDeal, BulkOffer } from '../../../shared/bulk';
import {
  CONSTRUCTION_INVOICE_TYPES, CONTRACTOR_CATEGORIES, ENGAGEMENT_STATUSES, PROFESSIONAL_DISCIPLINES, PROJECT_STAGES,
  type CommissionSnapshot as ConstructionCommission, type ConstructionInvoice, type ConstructionInvoiceLine, type ConstructionProfile, type ConstructionProject, type Engagement,
} from '../../../shared/construction';
import {
  CONTACT_METHODS, NEED_TYPES, SERVICE_GROUPS,
  type ConstructionAward, type ConstructionCategoryCard, type ConstructionMessage, type ConstructionPrivateDetails, type ConstructionQuote, type ConstructionRequirement, type ConstructionSiteSettings,
} from '../../../shared/constructionMarket';
import { CONSTRUCTION_KINDS, FEATURE_AUDIENCES, FEATURE_VISIBILITIES, type FeatureFlag } from '../../../shared/features';
import {
  DELIVERY_STATUSES, LEDGER_ACCOUNTS, LEDGER_EVENTS, SETTLEMENT_STATUSES,
  type CodRemittance, type CommissionRule, type CommissionSnapshot, type CustomerInvoice, type Delivery, type DeliveryCharges, type DeliveryPartner, type DeliveryRate, type FinanceSettings,
  type InvoiceLine, type InvoiceSellerSection, type InvoiceSettings, type LedgerAccount, type LedgerEntry, type Posting, type RefundLine, type Settlement, type SettlementLine, type SettlementTotals, type VendorFinanceProfile,
} from '../../../shared/finance';
import {
  ALIGNS, BUTTON_STYLES, FOCALS, IMAGE_POSITIONS, PLACEMENTS, PROMO_LABELS, PROMO_TYPES, SECTION_LAYOUTS, SECTION_TYPES, TEMPLATES,
  type Design, type HeroBanner, type HomeLayout, type HomeSection, type PlacementConfig, type PromoSettings, type Promotion,
} from '../../../shared/promotions';
import { ROLES } from '../../../shared/roles';
import { THEME_IDS, type ThemeId } from '../../../shared/theme';
import {
  BID_STATUSES, CAMPAIGN_CLICK_TARGETS, CAMPAIGN_DEVICES, CAMPAIGN_FREQUENCIES, ORDER_STATUSES, ORG_TYPES, PO_STATUSES, PROCUREMENT_METHODS, PRODUCT_STATUSES, REQUIREMENT_STATUSES, TICKET_STATUSES, TICKET_TYPES,
  USER_STATUSES, VENDOR_STATUSES, VENDOR_TYPES,
  type Address, type Approval, type AuditLog, type BaseDoc, type Bid, type BidLine, type BidPricing, type BidRevision, type Brand, type Campaign, type Cart, type CartItem, type Category, type Clarification, type Coupon, type Department,
  type ErrorLog, type Evaluation, type EvaluationScore, type EvaluationWeights, type GoodsReceipt, type Invoice, type Notification, type Order, type OrderItem, type Organization, type OrganizationMember, type Payment, type PaymentMethodCode,
  type PlatformSettings, type Product, type ProductQuestion, type ProductVariant, type PurchaseOrder, type PurchaseOrderItem, type Refund, type Requirement, type RequirementAmendment, type RequirementInvitation, type RequirementItem,
  type RequirementQuestion, type Review, type ScoredBid, type StoredFile, type Ticket, type User, type Vendor, type VendorDocument,
} from '../../../shared/types';
import type { StoredEmail } from '../lib/mailSettings';
import type { OutboxItem } from '../lib/mailer';
import type { PromoStat } from '../lib/promotions';
import {
  actor, big, bool, day, dec, derived, group, ids, int, json, keyed, money, oneOf, ref, rows, someOf, table, text, texts, time, values,
  type Fields, type TableDef,
} from './columns';
import type { Collection } from './store';

// ── Parts used in several tables ──
const base: Fields<BaseDoc> = { createdAt: time(), updatedAt: time(), createdBy: actor().opt(), sample: bool().opt() };
const PAYMENT_METHODS = ['COD', 'BANK_TRANSFER', 'CARD', 'ESEWA', 'KHALTI', 'FONEPAY'] as const;
const PAYMENT_STATUSES = ['PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;
const PAYOUT_METHODS = ['BANK_TRANSFER', 'ESEWA', 'KHALTI', 'OTHER'] as const;
const SCHEDULES = ['WEEKLY', 'MONTHLY', 'MANUAL'] as const;
const FUNDERS = ['PLATFORM', 'VENDOR'] as const;
const COMMISSION_SCOPES = ['PLATFORM', 'VENDOR', 'PRODUCT'] as const;
const COMMISSION_TYPES = ['PERCENT', 'FIXED_PER_ITEM'] as const;
const COMMISSION_BASES = ['NET_EXCL_TAX', 'NET_INCL_TAX', 'GROSS_EXCL_TAX'] as const;
const INVOICE_STAGES = ['CONFIRMED', 'DELIVERED'] as const;
const VERIFICATIONS = ['NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const;
const NEED_STATUSES = ['OPEN', 'VENDOR_CONFIRMING', 'AWARDED', 'COMPLETED', 'CLOSED', 'CANCELLED', 'SUSPENDED'] as const;
const ACCOUNTS = Object.keys(LEDGER_ACCOUNTS) as LedgerAccount[];

const address = {
  id: text(), label: text(), fullName: text(), phone: text(), province: text(), district: text(), municipality: text(), ward: int().opt(), street: text(),
  landmark: text().opt(), instructions: text().opt(), country: text(), isDefault: bool().opt(), line1: text().opt(), city: text().opt(),
};
const weights = group<EvaluationWeights>({ price: dec(), technical: dec(), warranty: dec(), delivery: dec(), experience: dec() });
const design = group<Design>({ background: text(), textAlign: oneOf(ALIGNS), imagePosition: oneOf(IMAGE_POSITIONS), focal: oneOf(FOCALS), buttonText: text(), buttonStyle: oneOf(BUTTON_STYLES) });
const fileList = (name: string) => rows<{ fileId: string; fileName: string; type: string }>(name, { fileId: ref('files'), fileName: text(), type: text() });
const history = <S extends string>(name: string, statuses: readonly S[]) =>
  rows<{ status: S; at: string; by: string; note?: string }>(name, { status: oneOf(statuses), at: time(), by: actor(), note: text().opt() });
const bidLines = (name: string) => rows<BidLine>(name, {
  itemId: text().opt(), productOffered: text(), brand: text(), manufacturer: text().opt(), model: text(), specifications: text(), compliance: oneOf(['FULL', 'PARTIAL', 'NON_COMPLIANT']),
  quantity: dec(), availableStock: dec(), unitPrice: money(),
}).opt();
const pricing = group<BidPricing>({ lineTotal: money(), discount: money(), taxPercent: dec(), tax: money(), shipping: money(), additionalCosts: money(), total: money() });
/** `line` is the first of `lines`, so only the list is stored. */
const saveLines = (b: Record<string, any>) => { if (b.line && !b.lines?.length) b.lines = [b.line]; };
const loadLines = (b: Record<string, any>) => { b.line = b.lines?.[0]; };

export const TABLES: Record<Collection, TableDef> = {
  // ───────────────────────── Accounts ─────────────────────────
  users: table<User>('users', {
    ...base, email: text().unique(), name: text(), phone: text().opt(), roles: someOf(ROLES).index(), status: oneOf(USER_STATUSES).index(), statusReason: text().opt(), emailVerified: bool(),
    organizationId: ref('organizations').opt(), vendorId: ref('vendors').opt(), tokenVersion: int(), passwordHash: text().opt(), failedLoginCount: int().opt(), lockedUntil: time().opt(),
    authProvider: oneOf(['local', 'firebase']), firebaseUid: text().unique().opt(),
    addresses: rows<Address>('user_addresses', address), wishlist: ids('user_wishlist', 'productId', 'products'),
    suspendedCapabilities: keyed<(typeof CAPABILITIES)[number], Suspension>('user_suspensions', 'capability', CAPABILITIES, { reason: text(), at: time(), by: actor() }).opt(),
  }),
  userPreferences: table<UserPreferences>('user_preferences', {
    lastDashboard: oneOf(['buyer', 'seller']).opt(), personalization: bool(), useLocation: bool(), district: text().opt(),
    favouriteCategoryIds: ids('user_favourite_categories', 'categoryId', 'categories'), hiddenCategoryIds: ids('user_hidden_categories', 'categoryId', 'categories'),
    priceMin: money().orNull(), priceMax: money().orNull(),
  }, { idRef: 'users', key: 'user_id' }),
  userActivity: table<UserActivity>('user_activity', {
    views: rows<UserActivity['views'][number]>('user_product_views', { productId: ref('products'), at: time() }),
    searches: rows<UserActivity['searches'][number]>('user_searches', { q: text(), at: time() }),
  }, { idRef: 'users', key: 'user_id' }),
  authTokens: table<{ id: string; userId: string; purpose: 'VERIFY' | 'RESET'; expiresAt: string; used: boolean }>('auth_tokens', { userId: ref('users'), purpose: oneOf(['VERIFY', 'RESET']), expiresAt: time(), used: bool() }),
  organizations: table<Organization>('organizations', {
    ...base, name: text(), type: oneOf(ORG_TYPES), registrationNumber: text().opt(), panVat: text().opt(), address: text(), country: text(), email: text(), phone: text().opt(), contactPerson: text().opt(),
    province: text().opt(), district: text().opt(), municipality: text().opt(), ward: int().opt(), verificationStatus: oneOf(['UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'REJECTED']).opt(), verificationNote: text().opt(),
    documents: fileList('organization_documents').opt(), departments: rows<Department>('organization_departments', { id: text(), name: text(), budget: money(), spent: money() }),
  }),
  organizationMembers: table<OrganizationMember>('organization_members', { ...base, organizationId: ref('organizations'), userId: ref('users'), roles: someOf(ROLES), departmentId: text().opt() }, { unique: [['organizationId', 'userId']] }),

  // ───────────────────────── Sellers and catalogue ─────────────────────────
  vendors: table<Vendor>('vendors', {
    ...base, ownerUserId: ref('users'), businessName: text(), ownerName: text(), authorizedRepresentative: text(), email: text(), phone: text(), address: text(), province: text().opt(), district: text().opt(), municipality: text().opt(),
    vendorType: oneOf(VENDOR_TYPES).opt(), country: text(), registrationNumber: text().index(), panVat: text().opt(), categories: ids('vendor_categories', 'categoryId', 'categories'), brands: texts(), serviceAreas: texts(),
    bankDetails: group<NonNullable<Vendor['bankDetails']>>({ bankName: text(), accountName: text(), accountNumberMasked: text() }).opt(),
    status: oneOf(VENDOR_STATUSES).index(), statusReason: text().opt(), rating: dec(), ratingCount: int(), yearsInBusiness: dec(), completedContracts: int(), slug: text().unique(), description: text().opt(), logoFileId: ref('files').opt(), lowStockAt: int().opt(),
  }),
  vendorDocuments: table<VendorDocument>('vendor_documents', { ...base, vendorId: ref('vendors'), type: text(), fileId: ref('files'), fileName: text() }),
  categories: table<Category>('categories', {
    ...base, name: text(), slug: text(), parentId: ref('categories').opt(), icon: text().opt(), description: text().opt(), sortOrder: int().opt(), active: bool().opt(), vertical: oneOf(['SHOP', 'CONSTRUCTION']).opt(), imageFileId: ref('files').opt(),
    featured: bool().opt(), recommendToBuyers: bool().opt(), recommendToSellers: bool().opt(),
  }),
  brands: table<Brand>('brands', { ...base, name: text(), slug: text() }),
  products: table<Product>('products', {
    ...base, vendorId: ref('vendors'), name: text(), slug: text().unique(), sku: text(), description: text(), nameNe: text().opt(), descriptionNe: text().opt(), brandId: ref('brands').opt(), manufacturer: text().opt(), model: text().opt(), categoryId: ref('categories'),
    images: values('product_images', 'url'), specifications: rows<Product['specifications'][number]>('product_specifications', { key: text().as('name'), value: text() }),
    variants: rows<ProductVariant>('product_variants', { id: text(), name: text(), sku: text(), priceDelta: money(), stock: int().atLeast(0) }),
    unit: text(), price: money().atLeast(0), priceTiers: rows<NonNullable<Product['priceTiers']>[number]>('product_price_tiers', { minQty: int(), unitPrice: money().atLeast(0) }).opt(), minOrderQty: int().opt(),
    bulkDeal: group<BulkDeal>({ active: bool(), minQty: int(), unitPrice: money(), negotiable: bool(), note: text().opt(), endsAt: time().orNull() }).opt(),
    discountPercent: dec(), taxPercent: dec(), stock: int().atLeast(0), weightKg: dec().opt(), warranty: text().opt(), returnPolicy: text().opt(), shippingInfo: text().opt(), status: oneOf(PRODUCT_STATUSES).index(), reviewNote: text().opt(), featured: bool().opt(),
    rating: dec(), ratingCount: int(), soldCount: int(),
  }, { unique: [['vendorId', 'sku']] }),
  reviews: table<Review>('reviews', { ...base, productId: ref('products'), userId: ref('users'), userName: text(), rating: dec(), comment: text() }, { unique: [['productId', 'userId']] }),
  productQuestions: table<ProductQuestion>('product_questions', { ...base, productId: ref('products'), vendorId: ref('vendors'), userId: ref('users'), userName: text(), question: text(), answer: text().opt(), answeredAt: time().opt(), answeredBy: actor().opt() }),

  // ───────────────────────── Shopping ─────────────────────────
  carts: table<Cart>('carts', { ...base, userId: ref('users'), items: rows<CartItem>('cart_items', { productId: ref('products'), variantId: text().opt(), quantity: int(), bulkOfferId: ref('bulkOffers').opt() }), couponCode: text().opt() }),
  coupons: table<Coupon>('coupons', {
    ...base, code: text().unique(), type: oneOf(['PERCENT', 'FIXED']), value: dec(), minSubtotal: money(), active: bool(), maxDiscount: money().orNull(), usageLimit: int().orNull(), perUserLimit: int().orNull(), startsAt: time().orNull(), expiresAt: time().orNull(),
    archivedAt: time().orNull(), previousCodes: texts().opt(), lastUsedAt: time().opt(),
  }),
  orders: table<Order>('orders', {
    ...base, orderNumber: text().unique(), userId: ref('users'),
    items: rows<OrderItem>('order_items', {
      productId: ref('products'), variantId: text().opt(), vendorId: ref('vendors'), name: text(), sku: text(), unitPrice: money(), quantity: int(), discount: money(), tax: money(), lineTotal: money(), productDiscount: money().opt(), couponDiscount: money().opt(),
      taxPercent: dec().opt(), weightKg: dec().opt(),
      commission: group<CommissionSnapshot>({
        ruleId: ref('commissionRules').orNull(), source: oneOf(COMMISSION_SCOPES), type: oneOf(COMMISSION_TYPES), rate: dec(), base: oneOf(COMMISSION_BASES), baseAmount: money(), amount: money(), couponShare: money(), couponFundedBy: oneOf(FUNDERS), vendorEarning: money(),
      }).opt(),
      bulkOfferId: ref('bulkOffers').opt(),
    }),
    vendorIds: ids('order_vendors', 'vendorId', 'vendors'), address: group<Address>(address), deliveryMethod: oneOf(['STANDARD', 'EXPRESS', 'PICKUP']), paymentMethod: oneOf(PAYMENT_METHODS), couponCode: text().index().opt(), couponId: ref('coupons').opt(),
    subtotal: money(), discount: money(), tax: money(), shipping: money(), total: money().atLeast(0), status: oneOf(ORDER_STATUSES).index(), paymentStatus: oneOf(PAYMENT_STATUSES),
    history: rows<Order['history'][number]>('order_history', { status: text(), at: time(), by: actor(), note: text().opt() }), idempotencyKey: text().opt(), returnReason: text().opt(), contactEmail: text().opt(),
    shipment: group<NonNullable<Order['shipment']>>({ managedBy: oneOf(['SELLER', 'PLATFORM']), courier: text().opt(), trackingNumber: text().opt(), trackingUrl: text().opt(), estimatedDelivery: text().opt() }).opt(),
    deliveryConfirmedAt: time().opt(), commission: money().opt(), checkoutId: text().index().opt(), codCharge: money().opt(), vendorEarning: money().opt(), financeVersion: int().opt(),
  }),
  payments: table<Payment>('payments', {
    ...base, ref: text().unique(), kind: oneOf(['ORDER', 'INVOICE', 'REFUND']).index(), targetId: text().index(), targetIds: ids('payment_orders', 'orderId', 'orders').opt(), method: oneOf(PAYMENT_METHODS), amount: money(), status: oneOf(PAYMENT_STATUSES),
    gatewayRef: text().index().opt(), recordedBy: actor().opt(), note: text().opt(), reviewFlaggedAt: time().opt(),
  }, { links: { orderId: { from: 'targetId', when: "kind IN ('ORDER', 'REFUND')", to: 'orders' }, invoiceId: { from: 'targetId', when: "kind = 'INVOICE'", to: 'invoices' } } }),
  refunds: table<Refund>('refunds', {
    ...base, orderId: ref('orders'), userId: ref('users'), amount: money(), reason: text(), status: oneOf(['REQUESTED', 'APPROVED', 'REJECTED', 'PAID']),
    // Without a list the whole order is refunded; an empty list means only charges are.
    lines: rows<RefundLine>('refund_lines', { index: int().as('item_position'), quantity: int() }).opt('itemized'),
    shipping: money().opt(), codCharge: money().opt(), stage: oneOf(['BEFORE_DELIVERY', 'AFTER_DELIVERY']).opt(), reference: text().opt(),
  }),
  bulkOffers: table<BulkOffer>('bulk_offers', {
    ...base, ref: text().unique(), productId: ref('products'), productName: text(), unit: text(), vendorId: ref('vendors'), buyerUserId: ref('users'), buyerName: text(), quantity: int(), unitPrice: money(),
    status: oneOf(['PENDING', 'COUNTERED', 'ACCEPTED', 'ORDERED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']), expiresAt: time(),
    history: rows<BulkOffer['history'][number]>('bulk_offer_history', { by: oneOf(['BUYER', 'SELLER']), action: oneOf(['OFFER', 'COUNTER', 'ACCEPT', 'REJECT', 'WITHDRAW']), unitPrice: money(), quantity: int(), note: text().opt(), at: time() }), orderId: ref('orders').opt(),
  }),

  // ───────────────────────── Reverse bidding ─────────────────────────
  requirements: table<Requirement>('requirements', {
    ...base, reference: text().unique(), title: text(), ownerUserId: ref('users'), organizationId: ref('organizations').opt(), departmentId: text().opt(), requestingDepartment: text().opt(), categoryId: ref('categories'), subcategoryId: ref('categories').opt(), description: text(),
    specifications: rows<Requirement['specifications'][number]>('requirement_specifications', { key: text().as('name'), value: text() }),
    items: rows<RequirementItem>('requirement_items', { id: text(), name: text(), specifications: text(), quantity: dec(), unit: text(), estimatedUnitPrice: money(), preferredBrand: text().opt() }).opt(),
    preferredBrand: text().opt(), alternativeBrandsAllowed: bool().opt(), minimumSpecifications: text().opt(),
    negotiation: group<NonNullable<Requirement['negotiation']>>({ round: int(), deadline: time(), note: text(), openedBy: actor(), openedAt: time(), closed: bool().opt() }).opt(),
    quantity: dec(), unit: text(), estimatedUnitPrice: money(), estimatedBudget: money(), budgetType: oneOf(['FIXED', 'ESTIMATED', 'NOT_DISCLOSED']), deliveryLocation: text(), deliveryDeadline: time(), bidOpeningAt: time(), bidDeadline: time(), warrantyRequirement: text().opt(),
    requiredDocuments: texts(), specialConditions: text().opt(), attachments: rows<Requirement['attachments'][number]>('requirement_attachments', { fileId: ref('files'), fileName: text() }), method: oneOf(PROCUREMENT_METHODS),
    visibility: oneOf(['PUBLIC', 'CATEGORY', 'LOCATION', 'INVITED_ONLY', 'VERIFIED_ONLY']), invitedVendorIds: ids('requirement_invited_vendors', 'vendorId', 'vendors'), verifiedOnly: bool(), allowBidEdits: bool(), allowWithdrawal: bool(),
    auction: group<NonNullable<Requirement['auction']>>({ startAt: time(), endAt: time(), minDecrement: money(), startingPrice: money().opt() }).opt(), weights, status: oneOf(REQUIREMENT_STATUSES).index(),
    statusHistory: history('requirement_history', REQUIREMENT_STATUSES), amendmentCount: int(), publishedAt: time().opt(), awardedBidId: ref('bids').opt(), awardedVendorId: ref('vendors').opt(), purchaseOrderId: ref('purchaseOrders').opt(), directReason: text().opt(),
  }),
  requirementInvitations: table<RequirementInvitation>('requirement_invitations', {
    ...base, requirementId: ref('requirements'), vendorId: ref('vendors'), reason: oneOf(['CATEGORY', 'LOCATION', 'MANUAL', 'SPECIALIZATION', 'PUBLIC']), status: oneOf(['SENT', 'ACCEPTED', 'DECLINED']), respondedAt: time().opt(),
  }, { unique: [['requirementId', 'vendorId']] }),
  requirementQuestions: table<RequirementQuestion>('requirement_questions', { ...base, requirementId: ref('requirements'), vendorId: ref('vendors'), question: text(), answer: text().opt(), answeredAt: time().opt(), public: bool() }),
  requirementAmendments: table<RequirementAmendment>('requirement_amendments', {
    ...base, requirementId: ref('requirements'), number: int(), summary: text(),
    changes: rows<RequirementAmendment['changes'][number]>('requirement_amendment_changes', { field: text(), from: json<unknown>().as('old_value').opt(), to: json<unknown>().as('new_value').opt() }),
  }, { unique: [['requirementId', 'number']] }),
  bids: table<Bid>('bids', {
    ...base, requirementId: ref('requirements'), vendorId: ref('vendors'), quotationRef: text(), line: derived<BidLine>(), lines: bidLines('bid_lines'), pricing, shortlistedAt: time().opt(), rejectionReason: text().opt(), negotiationRound: int().opt(),
    warrantyMonths: dec(), deliveryDays: dec(), paymentTerms: text(), validityDays: int(), technicalProposal: text().opt(), financialProposal: text().opt(), remarks: text().opt(), documents: fileList('bid_documents'), status: oneOf(BID_STATUSES), version: int(),
    submittedAt: time().opt(), disqualificationReason: text().opt(),
  }, { unique: [['requirementId', 'vendorId']], save: saveLines, load: loadLines }),
  bidRevisions: table<BidRevision>('bid_revisions', {
    ...base, bidId: ref('bids'), requirementId: ref('requirements'), vendorId: ref('vendors'), version: int(), action: oneOf(['SUBMIT', 'REVISE', 'WITHDRAW', 'AUCTION_DECREMENT', 'NEGOTIATED_OFFER']),
    snapshot: group<BidRevision['snapshot']>({ line: derived<BidLine>(), lines: bidLines('bid_revision_lines'), pricing, warrantyMonths: dec(), deliveryDays: dec(), paymentTerms: text(), validityDays: int() }),
  }, { save: (r) => { if (r.snapshot) saveLines(r.snapshot); }, load: (r) => loadLines(r.snapshot) }),
  clarifications: table<Clarification>('clarifications', { ...base, requirementId: ref('requirements'), bidId: ref('bids'), vendorId: ref('vendors'), askedBy: actor(), message: text(), response: text().opt(), respondedAt: time().opt(), respondedBy: actor().opt() }),
  evaluations: table<Evaluation>('evaluations', {
    ...base, requirementId: ref('requirements'), weights,
    results: rows<ScoredBid>('evaluation_results', { bidId: ref('bids'), vendorId: ref('vendors'), vendorName: text(), total: money(), technicalPass: bool(), scores: weights, weightedTotal: dec(), rank: int() }),
    recommendedBidId: ref('bids').opt(), recommendationNote: text().opt(), status: oneOf(['IN_PROGRESS', 'RECOMMENDED', 'APPROVED', 'RETURNED']),
  }),
  evaluationScores: table<EvaluationScore>('evaluation_scores', {
    ...base, requirementId: ref('requirements'), bidId: ref('bids'), evaluatorId: ref('users'), technicalPass: bool(), technicalScore: dec(), experienceScore: dec(), comment: text(), submitted: bool(),
  }),
  approvals: table<Approval>('approvals', {
    ...base, subject: oneOf(['REQUIREMENT_PUBLICATION', 'AWARD']), subjectId: text(), requirementId: ref('requirements'), organizationId: ref('organizations').opt(), ownerUserId: ref('users'), level: int(), amount: money(),
    status: oneOf(['PENDING', 'APPROVED', 'REJECTED', 'RETURNED']), requestedBy: actor(), decidedBy: actor().opt(), decidedAt: time().opt(), comment: text().opt(), delegatedTo: ref('users').opt(),
  }, { links: { awardBidId: { from: 'subjectId', when: "subject = 'AWARD'", to: 'bids' } } }),
  purchaseOrders: table<PurchaseOrder>('purchase_orders', {
    ...base, poNumber: text().unique(), requirementId: ref('requirements'), requirementRef: text(), bidId: ref('bids'), vendorId: ref('vendors'), ownerUserId: ref('users'), organizationId: ref('organizations').opt(), buyerName: text(), vendorName: text(),
    items: rows<PurchaseOrderItem>('purchase_order_items', { description: text(), brand: text(), model: text(), quantity: dec(), unit: text(), unitPrice: money(), receivedQty: dec(), rejectedQty: dec() }),
    subtotal: money(), discount: money(), tax: money(), shipping: money(), additionalCosts: money(), total: money(), deliveryLocation: text(), deliveryDeadline: time(), paymentTerms: text(), warranty: text(), terms: text(), status: oneOf(PO_STATUSES),
    history: history('purchase_order_history', PO_STATUSES), signatures: rows<PurchaseOrder['signatures'][number]>('purchase_order_signatures', { role: text(), name: text(), at: time() }),
    dispatch: group<NonNullable<PurchaseOrder['dispatch']>>({ carrier: text(), trackingRef: text(), dispatchedAt: time(), expectedAt: time() }).opt(),
    vendorRating: group<NonNullable<PurchaseOrder['vendorRating']>>({ score: dec(), comment: text().opt(), by: actor(), at: time() }).opt(),
  }),
  goodsReceipts: table<GoodsReceipt>('goods_receipts', {
    ...base, grnNumber: text().unique(), purchaseOrderId: ref('purchaseOrders'), receivedBy: actor(),
    lines: rows<GoodsReceipt['lines'][number]>('goods_receipt_lines', { index: int().as('item_position'), receivedQty: dec(), acceptedQty: dec(), rejectedQty: dec(), note: text().opt() }),
    inspectionNote: text(), evidenceFileIds: ids('goods_receipt_files', 'fileId', 'files'), confirmed: bool(),
  }),
  invoices: table<Invoice>('invoices', {
    ...base, invoiceNumber: text(), kind: oneOf(['VENDOR', 'CUSTOMER']), purchaseOrderId: ref('purchaseOrders').opt(), orderId: ref('orders').opt(), vendorId: ref('vendors').opt(), ownerUserId: ref('users'), organizationId: ref('organizations').opt(),
    amount: money(), tax: money(), status: oneOf(['SUBMITTED', 'APPROVED', 'PAID', 'REJECTED']), dueDate: time(), fileId: ref('files').opt(), paidAmount: money(),
  }),

  // ───────────────────────── Money between the platform, sellers and delivery partners ─────────────────────────
  commissionRules: table<CommissionRule>('commission_rules', { ...base, scope: oneOf(COMMISSION_SCOPES), vendorId: ref('vendors').opt(), productId: ref('products').opt(), type: oneOf(COMMISSION_TYPES), value: dec(), effectiveFrom: time(), note: text().opt() }),
  ledgerEntries: table<LedgerEntry>('ledger_entries', {
    createdAt: time(), createdBy: actor(), key: text().unique(), event: oneOf(LEDGER_EVENTS), occurredAt: time(), memo: text(),
    postings: rows<Posting>('ledger_postings', { account: oneOf(ACCOUNTS), amount: money(), vendorId: ref('vendors').opt(), partnerId: ref('deliveryPartners').opt() }),
    orderId: ref('orders').opt(), orderNumber: text().opt(), vendorId: ref('vendors').opt(), partnerId: ref('deliveryPartners').opt(), refundId: ref('refunds').opt(), settlementId: ref('settlements').opt(), remittanceId: ref('codRemittances').opt(), amount: money().opt(),
  }, { key: 'entry_id' }),
  deliveries: table<Delivery>('deliveries', {
    createdAt: time(), updatedAt: time(), orderId: ref('orders').unique(), orderNumber: text(), vendorId: ref('vendors'), managedBy: oneOf(['SELLER', 'PLATFORM']), partnerId: ref('deliveryPartners').opt(), partnerName: text().opt(), trackingNumber: text().opt(), status: oneOf(DELIVERY_STATUSES),
    paymentMethod: oneOf(PAYMENT_METHODS), customerCharge: money(), codCharge: money(), weightKg: dec(), codExpected: money(), codCollected: money(), codRemitted: money(), codPartnerId: ref('deliveryPartners').opt(),
    charges: group<DeliveryCharges>({
      partnerCharge: money(), codCollectionFee: money(), pickupFee: money(), returnFee: money(), failedDeliveryFee: money(), additional: rows<DeliveryCharges['additional'][number]>('delivery_extra_charges', { label: text(), amount: money() }),
    }),
    chargesBooked: money(), chargeBookings: int(),
  }),
  deliveryPartners: table<DeliveryPartner>('delivery_partners', { ...base, name: text(), active: bool(), phone: text().opt(), email: text().opt(), codFeePercent: dec(), codFeeMin: money(), pickupFee: money(), returnFee: money(), failedDeliveryFee: money(), note: text().opt() }),
  deliveryRates: table<DeliveryRate>('delivery_rates', {
    ...base, partnerId: ref('deliveryPartners'), province: text().opt(), district: text().opt(), minWeightKg: dec(), maxWeightKg: dec().opt(), minOrderValue: money(), maxOrderValue: money().opt(), charge: money(),
  }),
  codRemittances: table<CodRemittance>('cod_remittances', {
    ...base, ref: text().unique(), partnerId: ref('deliveryPartners'), partnerName: text(), reference: text(), receivedAt: time(),
    lines: rows<CodRemittance['lines'][number]>('cod_remittance_lines', { orderId: ref('orders'), orderNumber: text(), amount: money() }), deductions: money(), netReceived: money(), note: text().opt(),
  }),
  settlements: table<Settlement>('settlements', {
    ...base, ref: text().unique(), vendorId: ref('vendors'), vendorName: text(), kind: oneOf(SCHEDULES), periodStart: time().opt(), periodEnd: time(), status: oneOf(SETTLEMENT_STATUSES),
    lines: rows<SettlementLine>('settlement_lines', {
      entryId: ref('ledgerEntries'), event: oneOf(LEDGER_EVENTS), kind: oneOf(['SALE', 'COMMISSION', 'REFUND', 'COD_HELD', 'ADJUSTMENT', 'DEDUCTION']), occurredAt: time(), orderId: ref('orders').opt(), orderNumber: text().opt(), description: text(), commissionRate: text().opt(),
      amount: money(), carriedOver: bool(),
    }),
    totals: group<SettlementTotals>({ previousBalance: money(), eligibleSales: money(), commission: money(), refunds: money(), deductions: money(), adjustments: money(), codHeldByVendor: money(), net: money() }),
    minimumPayout: money(), holdReason: text().opt(), payoutAccount: group<NonNullable<Settlement['payoutAccount']>>({ method: oneOf(PAYOUT_METHODS), account: text() }).opt(),
    payout: group<NonNullable<Settlement['payout']>>({ method: oneOf(PAYOUT_METHODS), reference: text().opt(), initiatedAt: time().opt(), paidAt: time().opt(), verifiedBy: actor().opt(), note: text().opt() }).opt(),
    history: history('settlement_history', SETTLEMENT_STATUSES), generatedBy: actor(),
  }),
  vendorFinance: table<VendorFinanceProfile>('vendor_finance', {
    createdAt: time(), updatedAt: time(), vendorId: ref('vendors').unique(), schedule: oneOf(SCHEDULES).orNull(), minimumPayout: money().orNull(), hold: bool(), holdReason: text().opt(), payoutMethod: oneOf(PAYOUT_METHODS).opt(), payoutAccount: text().opt(),
    payoutAccountVerified: bool(), payoutAccountVerifiedBy: actor().opt(),
  }),
  customerInvoices: table<CustomerInvoice>('customer_invoices', {
    createdAt: time(), invoiceNumber: text().unique(), checkoutId: text().index(), orderIds: ids('customer_invoice_orders', 'orderId', 'orders'), userId: ref('users'), issuedAt: time(), stage: oneOf(INVOICE_STAGES), title: text(),
    company: group<CustomerInvoice['company']>({ name: text(), address: text(), panVat: text(), phone: text(), email: text(), logoFileId: ref('files').opt(), footer: text() }),
    customer: group<CustomerInvoice['customer']>({ name: text(), phone: text(), email: text().opt(), address: text() }), paymentMethod: oneOf(PAYMENT_METHODS),
    sellers: rows<InvoiceSellerSection>('customer_invoice_sellers', {
      vendorId: ref('vendors'), sellerName: text(), sellerPan: text().opt(), sellerAddress: text().opt(), orderId: ref('orders'), orderNumber: text(),
      items: rows<InvoiceLine>('customer_invoice_lines', { name: text(), sku: text(), quantity: int(), unitPrice: money(), subtotal: money(), productDiscount: money(), couponDiscount: money(), taxPercent: dec(), tax: money(), lineTotal: money() }),
      subtotal: money(), productDiscount: money(), couponDiscount: money(), tax: money(), delivery: money(), codCharge: money(), total: money(),
    }),
    totals: group<CustomerInvoice['totals']>({ subtotal: money(), productDiscount: money(), couponDiscount: money(), tax: money(), delivery: money(), codCharge: money(), total: money() }),
  }),

  // ───────────────────────── Construction ─────────────────────────
  featureFlags: table<FeatureFlag>('feature_flags', {
    createdAt: time().opt(), updatedAt: time().opt(), enabled: bool(), visibility: oneOf(FEATURE_VISIBILITIES), roles: someOf(FEATURE_AUDIENCES), activateAt: time().orNull(), deactivateAt: time().orNull(),
    config: json<FeatureFlag['config']>(), updatedBy: actor().opt(), reason: text().opt(),
  }),
  constructionProfiles: table<ConstructionProfile>('construction_profiles', {
    ...base, vendorId: ref('vendors').unique(), kinds: someOf(CONSTRUCTION_KINDS), services: someOf(SERVICE_GROUPS).opt(), entity: oneOf(['INDIVIDUAL', 'COMPANY']), headline: text(), disciplines: someOf(PROFESSIONAL_DISCIPLINES), contractorCategories: someOf(CONTRACTOR_CATEGORIES),
    designation: text().opt(), experienceYears: dec(), teamSize: int(), equipment: texts(), capacityNpr: money().opt(), serviceDistricts: texts(), officeDistrict: text().opt(),
    expectedFee: group<NonNullable<ConstructionProfile['expectedFee']>>({ amount: money(), basis: oneOf(['PER_HOUR', 'PER_DAY', 'PER_SQFT', 'PER_PROJECT', 'PERCENT_OF_COST']) }).opt(), cvFileId: ref('files').opt(),
    verification: oneOf(VERIFICATIONS).index(), verifiedAt: time().opt(), verifiedBy: actor().opt(), verificationNote: text().opt(), listed: bool(),
  }),
  constructionRequirements: table<ConstructionRequirement>('construction_requirements', {
    ...base, ref: text().unique(), customerUserId: ref('users'), needType: oneOf(NEED_TYPES), title: text(), category: text(), description: text(), quantity: dec().opt(), unit: text().opt(), budget: money().opt(), requiredDate: day().opt(),
    location: group<ConstructionRequirement['location']>({ province: text(), district: text(), municipality: text(), ward: int().opt() }), needsDelivery: bool(), attachmentFileIds: ids('construction_requirement_files', 'fileId', 'files'), quoteDeadline: time().opt(),
    status: oneOf(NEED_STATUSES).index(), statusBeforeSuspension: oneOf(NEED_STATUSES).opt(), quoteCount: int(), acceptedQuoteId: ref('constructionQuotes').opt(), awardedVendorId: ref('vendors').opt(), closedReason: text().opt(),
    reports: rows<ConstructionRequirement['reports'][number]>('construction_requirement_reports', { by: ref('users'), role: oneOf(['CUSTOMER', 'VENDOR']), reason: text(), at: time(), resolved: bool().opt() }),
  }, { key: 'requirement_id' }),
  constructionPrivate: table<ConstructionPrivateDetails>('construction_private', {
    ...base, requirementId: ref('constructionRequirements').unique(), customerUserId: ref('users'), contactName: text(), phone: text(), email: text().opt(), preferredContact: oneOf(CONTACT_METHODS), siteAddress: text().opt(), deliveryAddress: text().opt(),
  }),
  constructionQuotes: table<ConstructionQuote>('construction_quotes', {
    ...base, requirementId: ref('constructionRequirements'), vendorId: ref('vendors'), submittedBy: actor(), offering: text(), unitPrice: money(), quantity: dec(), unit: text(), deliveryCharge: money(), labourCharge: money(), additionalCosts: money(), completionTime: text(),
    conditions: text(), validUntil: time(), fileId: ref('files').opt(), total: money(), status: oneOf(['SUBMITTED', 'WITHDRAWN', 'REJECTED', 'SELECTED', 'CONFIRMED', 'DECLINED', 'NOT_SELECTED']),
    revisions: rows<ConstructionQuote['revisions'][number]>('construction_quote_revisions', {
      offering: text(), unitPrice: money(), quantity: dec(), unit: text(), deliveryCharge: money(), labourCharge: money(), additionalCosts: money(), completionTime: text(), conditions: text(), validUntil: time(), fileId: ref('files').opt(), total: money(), revisedAt: time(),
    }),
    selectedAt: time().opt(), confirmedAt: time().opt(), declinedReason: text().opt(), rejectedReason: text().opt(), withdrawnAt: time().opt(),
  }, { key: 'quote_id', unique: [['requirementId', 'vendorId']] }),
  constructionMessages: table<ConstructionMessage>('construction_messages', { ...base, requirementId: ref('constructionRequirements'), vendorId: ref('vendors'), fromUserId: ref('users'), fromRole: oneOf(['CUSTOMER', 'VENDOR']), body: text() }),
  constructionAwards: table<ConstructionAward>('construction_awards', {
    ...base, requirementId: ref('constructionRequirements'), quoteId: ref('constructionQuotes'), vendorId: ref('vendors'), customerUserId: ref('users'), status: oneOf(['SELECTED', 'CONFIRMED', 'DECLINED', 'CANCELLED']), termsHash: text(), customerAcceptedAt: time(), customerIp: text().opt(),
    vendorConfirmedAt: time().opt(), vendorConfirmedBy: actor().opt(), vendorIp: text().opt(), contactRevealedAt: time().opt(),
  }),
  // Not used by the website yet: the feature switches only count them, so their links to each other are not enforced.
  engagements: table<Engagement>('engagements', {
    ...base, reference: text(), requirementId: text(), bidId: text(), vendorId: ref('vendors'), customerUserId: ref('users'), status: oneOf(ENGAGEMENT_STATUSES), confirmedPrice: money().opt(), agreementId: text().opt(), customerAcceptanceId: text().opt(), vendorAcceptanceId: text().opt(),
    revealedAt: time().opt(), projectId: text().opt(), history: history('engagement_history', ENGAGEMENT_STATUSES),
  }),
  constructionProjects: table<ConstructionProject>('construction_projects', {
    ...base, reference: text(), engagementId: text(), requirementId: text(), customerUserId: ref('users'), vendorId: ref('vendors'), title: text(), contractValue: money(), stage: oneOf(PROJECT_STAGES), status: oneOf(['ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED', 'DISPUTED']),
    startedAt: time(), completedAt: time().opt(), completionCertificateFileId: ref('files').opt(),
  }),
  constructionInvoices: table<ConstructionInvoice>('construction_invoices', {
    ...base, number: text(), type: oneOf(CONSTRUCTION_INVOICE_TYPES), projectId: ref('constructionProjects').opt(), engagementId: ref('engagements').opt(), milestoneId: text().opt(), changeOrderId: text().opt(), vendorId: ref('vendors'), customerUserId: ref('users'),
    lines: rows<ConstructionInvoiceLine>('construction_invoice_lines', {
      description: text(), kind: oneOf(['MATERIAL', 'LABOUR', 'EQUIPMENT', 'PROFESSIONAL_FEE', 'TRANSPORT', 'DELIVERY', 'OTHER']), quantity: dec(), unit: text(), unitPrice: money(), discount: money(), taxPercent: dec(),
      commission: group<ConstructionCommission>({
        ruleId: text(), scope: oneOf(['DEFAULT', 'VENDOR', 'KIND', 'CATEGORY', 'MATERIAL_BIDDING', 'ADDITIONAL_WORK']), type: oneOf(['PERCENT', 'FIXED']), value: dec(), base: money(), amount: money(), waivedReason: text().opt(),
      }).opt(),
    }),
    subtotal: money(), discount: money(), tax: money(), total: money(), advanceApplied: money(), balanceDue: money(), status: oneOf(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED']), issuedAt: time().opt(), supersedes: ref('constructionInvoices').opt(),
  }, { key: 'invoice_id' }),

  // ───────────────────────── Homepage and advertising ─────────────────────────
  homeBanners: table<HeroBanner>('home_banners', {
    ...base, title: text(), subtitle: text(), desktopImageFileId: ref('files').orBlank(), mobileImageFileId: ref('files').orBlank(), enabled: bool(), startAt: time().orBlank(), endAt: time().orBlank(), linkUrl: text(), design, order: int().as('sort_order'),
  }),
  homeLayouts: table<HomeLayout>('home_layouts', {
    version: int(), updatedAt: time(), updatedBy: actor(),
    sections: rows<HomeSection>('home_sections', {
      id: text(), type: oneOf(SECTION_TYPES), enabled: bool(), title: text(), subtitle: text(), background: text(), imageFileId: ref('files').orBlank(), columns: int(), limit: int().as('item_limit'), layout: oneOf(SECTION_LAYOUTS), width: oneOf(['FULL', 'HALF']), textAlign: oneOf(ALIGNS),
      template: oneOf(TEMPLATES).orBlank(), productIds: ids('home_section_products', 'productId', 'products'), vendorIds: ids('home_section_vendors', 'vendorId', 'vendors'), categoryId: ref('categories').orBlank(),
      hideProducts: bool(), hideVendors: bool(), linkLabel: text(), linkUrl: text(),
      cards: rows<HomeSection['cards'][number]>('home_section_cards', { id: text(), title: text(), text: text().as('body'), imageFileId: ref('files').orBlank(), linkUrl: text(), buttonText: text(), background: text() }),
    }),
  }, { key: 'layout_id' }),
  promotions: table<Promotion>('promotions', {
    ...base, type: oneOf(PROMO_TYPES), advertiserName: text(), title: text(), description: text(), logoFileId: ref('files').orBlank(), imageFileId: ref('files').orBlank(), mobileImageFileId: ref('files').orBlank(), linkUrl: text(), contactName: text(), contactPhone: text(), contactEmail: text(),
    companyLocation: text(), companyCategory: text(), vendorId: ref('vendors').orBlank(), productId: ref('products').orBlank(), placements: someOf(PLACEMENTS), categoryIds: ids('promotion_categories', 'categoryId', 'categories'), startAt: time(), endAt: time(),
    budget: money().orNull(), priority: int(), design, source: oneOf(['ADMIN', 'SELLER']), ownerVendorId: ref('vendors').orBlank(), state: oneOf(['DRAFT', 'PENDING', 'APPROVED', 'PAUSED', 'REJECTED']), reviewNote: text(), reviewedBy: text(), reviewedAt: time().orBlank(), submittedAt: time().orBlank(),
    pausedBy: oneOf(['ADMIN', 'SELLER']).orBlank(), payment: group<Promotion['payment']>({ status: oneOf(['NOT_REQUIRED', 'UNPAID', 'PAID']), amount: money(), reference: text(), recordedBy: text(), recordedAt: time().orBlank() }), archivedAt: time().orBlank(),
  }),
  promoPlacements: table<PlacementConfig>('promo_placements', { enabled: bool(), maxAds: int(), template: oneOf(TEMPLATES), sellerAllowed: bool(), dailyRate: money() }),
  promoStats: table<PromoStat>('promo_stats', { promoId: ref('promotions', true), placement: oneOf(PLACEMENTS), day: day(), impressions: int(), clicks: int() }, { unique: [['promoId', 'placement', 'day']] }),
  promoSeen: table<{ id: string; day: string }>('promo_seen', { day: day().index() }),
  campaigns: table<Campaign>('campaigns', {
    ...base, name: text(), description: text().opt(), imageFileId: ref('files'), linkUrl: text(), openInNewTab: bool(), clickTarget: oneOf(CAMPAIGN_CLICK_TARGETS), ctaText: text().opt(), enabled: bool(), durationSeconds: dec().orNull(), frequency: oneOf(CAMPAIGN_FREQUENCIES), delaySeconds: dec(),
    startAt: time().opt(), endAt: time().opt(), devices: oneOf(CAMPAIGN_DEVICES), priority: int(),
  }),
  demandStats: table<DemandStat>('demand_stats', { ...base, day: day().index(), kind: oneOf(['VIEW', 'SEARCH']), key: text(), categoryId: ref('categories').opt(), district: text().opt(), count: int() }),

  // ───────────────────────── Messages, files and records of what happened ─────────────────────────
  notifications: table<Notification>('notifications', { ...base, userId: ref('users'), event: text(), title: text(), body: text(), link: text().opt(), read: bool(), channels: someOf(['IN_APP', 'EMAIL', 'SMS', 'PUSH']) }),
  outbox: table<OutboxItem>('outbox', {
    createdAt: time(), updatedAt: time(), userId: ref('users').opt(), to: text().as('recipient').opt(), channel: oneOf(['EMAIL', 'SMS', 'PUSH']), event: text().opt(), subject: text(), body: text(), link: text().opt(),
    button: group<NonNullable<OutboxItem['button']>>({ label: text(), url: text() }).opt(), note: text().opt(), sendBefore: time().opt(), status: oneOf(['QUEUED', 'SENT', 'FAILED', 'SKIPPED']).index(), attempts: int().opt(), error: text().opt(), providerId: text().opt(),
  }),
  tickets: table<Ticket>('tickets', {
    ...base, ref: text().unique(), type: oneOf(TICKET_TYPES).index(), status: oneOf(TICKET_STATUSES), subject: text(), raisedBy: ref('users'), raisedByName: text(),
    subject_ref: group<NonNullable<Ticket['subject_ref']>>({ kind: oneOf(['ORDER', 'PURCHASE_ORDER', 'PRODUCT', 'VENDOR', 'REQUIREMENT']), id: text(), label: text().opt() }).opt(),
    partyUserIds: ids('ticket_parties', 'userId', 'users'), assignedTo: ref('users').opt(), priority: oneOf(['LOW', 'NORMAL', 'HIGH']),
    messages: rows<Ticket['messages'][number]>('ticket_messages', { id: text(), by: ref('users'), byName: text(), role: oneOf(['REQUESTER', 'PARTY', 'SUPPORT']), body: text(), at: time() }), resolution: text().opt(),
  }),
  files: table<StoredFile>('files', {
    ...base, ownerUserId: ref('users'), fileName: text(), mimeType: text(), size: big(), storagePath: text(),
    scope: group<{ kind: StoredFile['scope']['kind']; requirementId?: string; vendorId?: string }>({ kind: oneOf(['PUBLIC', 'PRIVATE', 'VENDOR', 'REQUIREMENT', 'BID', 'CONSTRUCTION', 'CONSTRUCTION_QUOTE']), requirementId: text().opt(), vendorId: ref('vendors').opt() }),
  }, {
    links: {
      procurementRequirementId: { from: 'scope.requirementId', when: "scope_kind IN ('REQUIREMENT', 'BID')", to: 'requirements' },
      constructionRequirementId: { from: 'scope.requirementId', when: "scope_kind IN ('CONSTRUCTION', 'CONSTRUCTION_QUOTE')", to: 'constructionRequirements' },
    },
  }),
  auditLogs: table<AuditLog>('audit_logs', { ...base, actorId: actor().index(), actorEmail: text().opt(), action: text(), entity: text().index(), entityId: text().index(), organizationId: text().opt(), details: json<Record<string, unknown>>().opt(), ip: text().opt() }),
  errorLogs: table<ErrorLog>('error_logs', { day: day().index(), method: text(), route: text(), status: int(), message: text(), count: int(), firstAt: time(), lastAt: time(), path: text().opt(), userId: actor().opt(), stack: text().opt() }),

  // ───────────────────────── Settings: one row each ─────────────────────────
  platformSettings: table<PlatformSettings>('platform_settings', {
    platformName: text(), tagline: text(), currency: text(), commissionPercent: dec(), defaultWeights: weights, shipping: group<PlatformSettings['shipping']>({ standard: money(), express: money(), freeOver: money() }),
    paymentMethods: keyed<PaymentMethodCode, PlatformSettings['paymentMethods']['COD']>('platform_payment_methods', 'method', PAYMENT_METHODS, { enabled: bool(), configured: bool(), label: text() }) as never,
    awardApprovalThreshold: money(), closingSoonHours: dec(), vatPercent: dec(), productApprovalRequired: bool(),
    fees: group<PlatformSettings['fees']>({ listingFee: money(), procurementServiceFeePercent: dec(), awardFeePercent: dec(), sellerSubscriptionMonthly: money(), vendorSubscriptionMonthly: money() }),
    notifications: group<PlatformSettings['notifications']>({ email: bool(), sms: bool() }), support: group<PlatformSettings['support']>({ email: text(), phone: text(), hours: text() }),
    banners: rows<PlatformSettings['banners'][number]>('platform_banners', { id: text(), title: text(), subtitle: text(), ctaLabel: text(), ctaLink: text(), tone: oneOf(['navy', 'blue', 'red']) }),
    policies: group<PlatformSettings['policies']>({ terms: text(), privacy: text(), returns: text() }), returnWindowDays: int(), bankTransferDetails: text(), onlinePaymentExpiryMinutes: int(),
    finance: group<FinanceSettings>({ commissionBase: oneOf(COMMISSION_BASES), couponFundedBy: oneOf(FUNDERS), refundCommissionOnReturn: bool(), codCharge: money(), settlementSchedule: oneOf(SCHEDULES), weekStartsOn: int(), minimumPayout: money() }),
    invoice: group<InvoiceSettings>({ title: text(), stage: oneOf(INVOICE_STAGES), legalName: text(), address: text(), panVat: text(), phone: text(), email: text(), logoFileId: ref('files').opt(), footer: text() }),
  }, { key: 'settings_id' }),
  accountControl: table<AccountControl>('account_control', {
    modules: keyed<(typeof MODULES)[number], AccountControl['modules']['SHOPPING']>('module_rules', 'module', MODULES, { enabled: bool(), blockedRoles: someOf(ROLES) }) as never, buyerOff: texts(), sellerOff: texts(),
    recommendations: group<AccountControl['recommendations']>({ buyer: bool(), seller: bool(), buyerSectionsOff: texts(), sellerSectionsOff: texts() }),
  }, { key: 'control_id' }),
  constructionSettings: table<ConstructionSiteSettings>('construction_settings', {
    banner: group<ConstructionSiteSettings['banner']>({
      enabled: bool(), heading: text(), description: text(), buttonLabel: text(), buttonLink: text(), secondaryLabel: text(), secondaryLink: text(), desktopImageFileId: ref('files').opt(), mobileImageFileId: ref('files').opt(),
    }),
    nav: group<ConstructionSiteSettings['nav']>({ enabled: bool(), label: text(), position: int() }),
    categories: rows<ConstructionCategoryCard>('construction_category_cards', { id: text(), name: text(), description: text(), imageFileId: ref('files').opt(), needType: oneOf(NEED_TYPES), visible: bool(), sortOrder: int() }),
    quoteDays: int(), featuredVendorIds: ids('construction_featured_vendors', 'vendorId', 'vendors'), updatedAt: time().opt(), updatedBy: actor().opt(),
  }, { key: 'settings_id' }),
  promoSettings: table<PromoSettings & { bannersImported?: boolean; startersHidden?: boolean }>('promo_settings', {
    sellerAdsEnabled: bool(), maxDays: int(), label: oneOf(PROMO_LABELS), paymentRequired: bool(), paymentInstructions: text(), bannersImported: bool().opt(), startersHidden: bool().opt(),
  }),
  emailSettings: table<StoredEmail>('email_settings', { service: oneOf(['SENDGRID', 'SMTP']), host: text(), port: int(), user: text().as('username'), secret: text().opt(), hint: text().opt(), fromEmail: text(), fromName: text(), updatedAt: time(), updatedBy: actor() }),
  themeSettings: table<{ id: string; theme: ThemeId; updatedAt: string; updatedBy: string }>('theme_settings', { theme: oneOf(THEME_IDS), updatedAt: time(), updatedBy: actor() }),
  featureManagers: table<{ id: string; userIds: string[]; updatedAt: string; updatedBy: string }>('feature_managers', { userIds: ids('feature_manager_users', 'userId', 'users'), updatedAt: time(), updatedBy: actor() }, { key: 'list_id' }),

  // ───────────────────────── Bookkeeping ─────────────────────────
  counters: table<{ id: string; value: number }>('counters', { value: int() }),
  idempotency: table<{ id: string; createdAt: string; result?: string; orderIds?: string[]; paymentId?: string; settlementId?: string; remittanceId?: string }>('idempotency', {
    createdAt: time(), result: text().opt(), orderIds: ids('idempotency_orders', 'orderId', 'orders').opt(), paymentId: ref('payments').opt(), settlementId: ref('settlements').opt(), remittanceId: ref('codRemittances').opt(),
  }, { key: 'idempotency_id' }),
};
