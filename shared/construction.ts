// Construction Marketplace data model (Phase 2). Types for every construction collection, shared by
// server and web. Validation schemas are added with the phase that first writes each record.
//
// Integrity rules that apply to all of these:
// - Ids reference other records (vendorId, requirementId, projectId…); the route that writes a record
//   checks inside its transaction that the referenced records exist and belong to the caller.
// - Financial records, commission snapshots, agreement versions and acceptances are never overwritten:
//   a correction is a new record (adjustment, revision, new version).
// - Customer identity and the exact site address are never stored on records that vendors can read
//   before the contact reveal (see `PrivateSite` and `Engagement`).
import type { BaseDoc } from './types';
import type { ConstructionKind } from './features';
import type { ServiceGroup } from './constructionMarket';

export type { ConstructionKind } from './features';

// ───────────────────────── Profiles ─────────────────────────

export const PROFESSIONAL_DISCIPLINES = [
  'CIVIL_ENGINEER', 'STRUCTURAL_ENGINEER', 'ELECTRICAL_ENGINEER', 'MECHANICAL_ENGINEER', 'SITE_ENGINEER', 'PROJECT_ENGINEER',
  'QUANTITY_SURVEYOR', 'ARCHITECT', 'INTERIOR_DESIGNER', 'LANDSCAPE_DESIGNER', 'OTHER_PROFESSIONAL',
] as const;
export type ProfessionalDiscipline = (typeof PROFESSIONAL_DISCIPLINES)[number];

export const CONTRACTOR_CATEGORIES = [
  'GENERAL', 'RESIDENTIAL', 'COMMERCIAL', 'CIVIL', 'TURNKEY', 'RENOVATION', 'LABOUR', 'INFRASTRUCTURE', 'ELECTRICAL', 'PLUMBING', 'ROOFING', 'SPECIALIST',
] as const;
export type ContractorCategory = (typeof CONTRACTOR_CATEGORIES)[number];

export type VerificationState = 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';

/** One per vendor: the construction side of an existing Vendor record. A business may hold several kinds. */
export interface ConstructionProfile extends BaseDoc {
  vendorId: string;
  kinds: ConstructionKind[];
  /** Services offered in the simple requirement marketplace (kinds are derived from these). */
  services?: ServiceGroup[];
  /** Individual professional or company / team. */
  entity: 'INDIVIDUAL' | 'COMPANY';
  headline: string;
  disciplines: ProfessionalDiscipline[];
  contractorCategories: ContractorCategory[];
  designation?: string;
  experienceYears: number;
  teamSize: number;
  equipment: string[];
  /** Largest single project the business can take on, NPR. */
  capacityNpr?: number;
  serviceDistricts: string[];
  officeDistrict?: string;
  expectedFee?: { amount: number; basis: 'PER_HOUR' | 'PER_DAY' | 'PER_SQFT' | 'PER_PROJECT' | 'PERCENT_OF_COST' };
  cvFileId?: string;
  verification: VerificationState;
  verifiedAt?: string;
  verifiedBy?: string;
  verificationNote?: string;
  /** Shown in directories only when true (set by admins after review). */
  listed: boolean;
}

/** A person under a company account (engineering company, contractor). Distinct from seller staff logins. */
export interface TeamMember extends BaseDoc {
  vendorId: string;
  name: string;
  discipline: ProfessionalDiscipline;
  designation: string;
  experienceYears: number;
  /** Key professionals cannot be replaced on a project without customer approval. */
  key: boolean;
  userId?: string;
  active: boolean;
}

/** Degree, licence or certificate, checked by an admin before any badge is shown. */
export interface Qualification extends BaseDoc {
  vendorId: string;
  teamMemberId?: string;
  type: 'DEGREE' | 'LICENSE' | 'COUNCIL_REGISTRATION' | 'CERTIFICATION' | 'INSURANCE' | 'BUSINESS_REGISTRATION' | 'PAN_VAT' | 'OTHER';
  title: string;
  institution?: string;
  /** e.g. Nepal Engineering Council registration number. Checked manually; no automatic verification. */
  registrationNumber?: string;
  issuedAt?: string;
  expiresAt?: string;
  fileId?: string;
  verification: VerificationState;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface PortfolioProject extends BaseDoc {
  vendorId: string;
  title: string;
  projectType: string;
  district: string;
  year: number;
  valueNpr?: number;
  description: string;
  imageFileIds: string[];
  clientReference?: string;
}

// ───────────────────────── Requirements and quotations ─────────────────────────

export const CONSTRUCTION_REQUIREMENT_TYPES = ['MATERIAL', 'PROFESSIONAL_SERVICE', 'CONTRACTOR_WORK', 'COMPLETE_PROJECT', 'LABOUR'] as const;
export type ConstructionRequirementType = (typeof CONSTRUCTION_REQUIREMENT_TYPES)[number];

export const CONSTRUCTION_STAGES = ['PLANNING', 'DESIGN', 'SITE_PREPARATION', 'FOUNDATION', 'STRUCTURE', 'FINISHING', 'RENOVATION'] as const;

/** Extra fields on an existing `requirements` record when `vertical === 'CONSTRUCTION'`. Visible to vendors. */
export interface ConstructionRequirementDetails {
  type: ConstructionRequirementType;
  /** Approximate location only: what vendors need to price transport and labour. */
  approximateLocation: { province: string; district: string; municipality: string; ward?: number };
  landAreaSqft?: number;
  buildingAreaSqft?: number;
  floors?: number;
  projectType?: string;
  stage?: (typeof CONSTRUCTION_STAGES)[number];
  labourRequirements?: string;
  materialRequirements?: string;
  estimatedDurationDays?: number;
  siteInspectionRequired: boolean;
  boqFileId?: string;
  drawingFileIds: string[];
  imageFileIds: string[];
  /** Professional disciplines or contractor categories invited to quote. */
  wantedKinds: ConstructionKind[];
}

/** Exact site and contact details. Never returned to a vendor before the engagement reaches CONTACTS_REVEALED. */
export interface PrivateSite extends BaseDoc {
  requirementId: string;
  ownerUserId: string;
  address: string;
  landmark?: string;
  gps?: { lat: number; lng: number };
  siteContactName?: string;
  siteContactPhone?: string;
}

export interface QuoteMilestone { title: string; days: number; percentOfTotal: number }

/** Extra fields on an existing `bids` record for construction quotations. */
export interface ConstructionQuoteDetails {
  scopeOfWork: string;
  boqFileId?: string;
  costs: { material: number; labour: number; equipment: number; professionalFee: number; transport: number; other: number };
  taxPercent: number;
  durationDays: number;
  milestones: QuoteMilestone[];
  paymentSchedule: QuoteMilestone[];
  warranty: string;
  exclusions: string;
  conditions: string;
  /** Material already priced inside this total (prevents a second material commission, Part 10). */
  includesMaterial: boolean;
  proposedTeam: { teamMemberId: string; role: string }[];
}

// ───────────────────────── Engagement and contact reveal ─────────────────────────

export const ENGAGEMENT_STATUSES = ['SELECTED', 'VENDOR_CONFIRMED', 'VENDOR_DECLINED', 'AGREEMENT_ISSUED', 'CONTACTS_REVEALED', 'PROJECT_ACTIVE', 'CANCELLED'] as const;
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];

/** From the customer's choice of bid to an active project. Contacts are released only at CONTACTS_REVEALED. */
export interface Engagement extends BaseDoc {
  reference: string;
  requirementId: string;
  bidId: string;
  vendorId: string;
  customerUserId: string;
  status: EngagementStatus;
  confirmedPrice?: number;
  agreementId?: string;
  customerAcceptanceId?: string;
  vendorAcceptanceId?: string;
  revealedAt?: string;
  projectId?: string;
  history: { status: EngagementStatus; at: string; by: string; note?: string }[];
}

// ───────────────────────── Projects ─────────────────────────

export const PROJECT_STAGES = [
  'AGREEMENT_CONFIRMED', 'ADVANCE_REQUESTED', 'ADVANCE_RECEIVED', 'SITE_PREPARATION', 'FOUNDATION', 'STRUCTURAL_WORK', 'BRICKWORK', 'ROOFING',
  'ELECTRICAL_PLUMBING', 'PLASTERING', 'FLOORING', 'PAINTING', 'FINISHING', 'INSPECTION', 'FINAL_HANDOVER',
] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];
export type ProjectStatus = 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED' | 'DISPUTED';

export interface ConstructionProject extends BaseDoc {
  reference: string;
  engagementId: string;
  requirementId: string;
  customerUserId: string;
  /** Main vendor (contractor or professional) under the confirmed agreement. */
  vendorId: string;
  title: string;
  contractValue: number;
  stage: ProjectStage;
  status: ProjectStatus;
  startedAt: string;
  completedAt?: string;
  completionCertificateFileId?: string;
}

export type ProjectRole = 'CUSTOMER' | 'MAIN_VENDOR' | 'PROFESSIONAL' | 'SUBCONTRACTOR' | 'SUPERVISOR' | 'VIEWER';

/** Team builder and project-level access. Key members change only with customer approval. */
export interface ProjectMember extends BaseDoc {
  projectId: string;
  role: ProjectRole;
  /** What the person does, e.g. "Structural Engineer". */
  title: string;
  vendorId?: string;
  teamMemberId?: string;
  userId?: string;
  key: boolean;
  status: 'PROPOSED' | 'APPROVED' | 'REMOVED';
  approvedBy?: string;
  approvedAt?: string;
}

export interface Milestone extends BaseDoc {
  projectId: string;
  stage?: ProjectStage;
  title: string;
  order: number;
  plannedEnd?: string;
  amount: number;
  status: 'PLANNED' | 'IN_PROGRESS' | 'SUBMITTED' | 'APPROVED' | 'PAID';
  submittedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
}

export interface ProgressReport extends BaseDoc {
  projectId: string;
  milestoneId?: string;
  authorUserId: string;
  summary: string;
  workDone: string;
  issues?: string;
  photoFileIds: string[];
  reportDate: string;
}

export interface SiteInspection extends BaseDoc {
  projectId?: string;
  requirementId?: string;
  requestedBy: string;
  scheduledFor?: string;
  inspector?: string;
  findings?: string;
  fileIds: string[];
  status: 'REQUESTED' | 'SCHEDULED' | 'DONE' | 'CANCELLED';
}

export interface MaterialDelivery extends BaseDoc {
  projectId: string;
  description: string;
  quantity: number;
  unit: string;
  supplierVendorId?: string;
  deliveredAt?: string;
  receivedBy?: string;
  status: 'EXPECTED' | 'DELIVERED' | 'REJECTED';
  note?: string;
}

export interface ChangeOrder extends BaseDoc {
  projectId: string;
  reference: string;
  title: string;
  description: string;
  amount: number;
  daysAdded: number;
  requestedBy: string;
  status: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  decidedBy?: string;
  decidedAt?: string;
  /** Approved additional work is commissionable only when the agreement says so. */
  commissionable: boolean;
}

export interface DefectReport extends BaseDoc {
  projectId: string;
  title: string;
  description: string;
  photoFileIds: string[];
  reportedBy: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'FIXED' | 'ACCEPTED' | 'DISPUTED';
  resolvedAt?: string;
}

// ───────────────────────── Billing and commission ─────────────────────────

export const CONSTRUCTION_INVOICE_TYPES = ['CUSTOMER_QUOTATION', 'FINAL_QUOTATION', 'MATERIAL', 'LABOUR', 'PROJECT', 'MILESTONE', 'ADDITIONAL_WORK', 'PLATFORM_COMMISSION'] as const;
export type ConstructionInvoiceType = (typeof CONSTRUCTION_INVOICE_TYPES)[number];

export interface ConstructionInvoiceLine {
  description: string;
  kind: 'MATERIAL' | 'LABOUR' | 'EQUIPMENT' | 'PROFESSIONAL_FEE' | 'TRANSPORT' | 'DELIVERY' | 'OTHER';
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  taxPercent: number;
  /** Frozen when the invoice is issued. */
  commission?: CommissionSnapshot;
}

export interface ConstructionInvoice extends BaseDoc {
  number: string;
  type: ConstructionInvoiceType;
  projectId?: string;
  engagementId?: string;
  milestoneId?: string;
  changeOrderId?: string;
  vendorId: string;
  customerUserId: string;
  lines: ConstructionInvoiceLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  advanceApplied: number;
  balanceDue: number;
  status: 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  issuedAt?: string;
  /** Replaces a cancelled invoice instead of editing it. */
  supersedes?: string;
}

export interface ConstructionPayment extends BaseDoc {
  invoiceId: string;
  projectId?: string;
  amount: number;
  method: 'BANK_TRANSFER' | 'CASH' | 'CHEQUE' | 'ESEWA' | 'KHALTI' | 'OTHER';
  reference: string;
  /** Money is counted only once a finance officer confirms it. */
  status: 'RECORDED' | 'CONFIRMED' | 'REJECTED' | 'REFUNDED';
  recordedBy: string;
  confirmedBy?: string;
  confirmedAt?: string;
}

export const CONSTRUCTION_COMMISSION_SCOPES = ['DEFAULT', 'VENDOR', 'KIND', 'CATEGORY', 'MATERIAL_BIDDING', 'ADDITIONAL_WORK'] as const;

/** Versioned and future-only, like shop commission rules, but a separate rule set. */
export interface ConstructionCommissionRule extends BaseDoc {
  scope: (typeof CONSTRUCTION_COMMISSION_SCOPES)[number];
  vendorId?: string;
  kind?: ConstructionKind;
  categoryId?: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  /** When it is charged: on each milestone invoice, on the final project invoice, or per material invoice. */
  basis: 'MILESTONE' | 'PROJECT_TOTAL' | 'INVOICE';
  effectiveFrom: string;
  effectiveTo?: string;
  active: boolean;
  note?: string;
}

export interface CommissionSnapshot {
  ruleId: string;
  scope: ConstructionCommissionRule['scope'];
  type: 'PERCENT' | 'FIXED';
  value: number;
  base: number;
  amount: number;
  /** Not charged because the material is already inside a contractor's project billing. */
  waivedReason?: string;
}

// ───────────────────────── Agreements ─────────────────────────

export const AGREEMENT_AUDIENCES = ['CUSTOMER', 'MATERIAL_SUPPLIER', 'ENGINEERING_PROFESSIONAL', 'ENGINEERING_COMPANY', 'GENERAL_CONTRACTOR', 'SUBCONTRACTOR', 'PLATFORM'] as const;
export type AgreementAudience = (typeof AGREEMENT_AUDIENCES)[number];

/** A template version. Once PUBLISHED it is never edited: a change is a new version. */
export interface AgreementTemplate extends BaseDoc {
  templateKey: string;
  audience: AgreementAudience;
  title: string;
  version: number;
  /** Text with {{placeholders}} filled from the project, quotation and commission terms. */
  body: string;
  status: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
  effectiveFrom?: string;
  legalReviewed: boolean;
  publishedBy?: string;
}

/** Append-only proof of acceptance: who accepted exactly which text, when and from where. */
export interface AgreementAcceptance extends BaseDoc {
  templateId: string;
  templateVersion: number;
  engagementId?: string;
  projectId?: string;
  userId: string;
  party: AgreementAudience;
  typedName: string;
  /** SHA-256 of the exact rendered text that was shown. */
  textHash: string;
  renderedFileId?: string;
  acceptedAt: string;
  ip?: string;
  userAgent?: string;
}

// ───────────────────────── Landing page content ─────────────────────────

export interface CmsBanner extends BaseDoc {
  title: string;
  subtitle?: string;
  desktopImageFileId: string;
  mobileImageFileId?: string;
  linkUrl?: string;
  ctaLabel?: string;
  startAt?: string | null;
  endAt?: string | null;
  order: number;
  enabled: boolean;
  /** Edits go to the draft; publishing copies it to the live fields. */
  draft?: Partial<Omit<CmsBanner, 'draft' | 'id'>>;
  publishedAt?: string;
}

export const CMS_SECTION_TYPES = ['CATEGORIES', 'FEATURED_VENDORS', 'FEATURED_PROFESSIONALS', 'FEATURED_CONTRACTORS', 'FEATURED_PROJECTS', 'ACTIVE_REQUIREMENTS', 'CALL_TO_ACTION', 'RICH_TEXT'] as const;

export interface CmsSection extends BaseDoc {
  type: (typeof CMS_SECTION_TYPES)[number];
  heading: string;
  description?: string;
  order: number;
  visible: boolean;
  /** Hand-picked ids for featured sections, or settings for the section type. */
  itemIds: string[];
  settings: Record<string, string | number | boolean>;
  draft?: Partial<Omit<CmsSection, 'draft' | 'id'>>;
  publishedAt?: string;
}
