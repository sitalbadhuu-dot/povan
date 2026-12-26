// Construction Marketplace feature catalogue and the pure rules that decide whether a feature is
// usable. Shared by the server (authoritative checks) and the web app (navigation only).
//
// Stored state lives in the `featureFlags` collection. A feature with no stored document uses its
// default, and every default is OFF, so the existing shop and procurement are unchanged until an
// admin switches the construction marketplace on.
import { z } from 'zod';

export const ROOT_FEATURE = 'construction' as const;
export const EMERGENCY_FEATURE = 'construction.emergencyStop' as const;

/** Who a feature can be offered to. Construction business kinds come from the vendor's construction profile. */
export const FEATURE_AUDIENCES = [
  'SUPER_ADMIN', 'ADMIN', 'CUSTOMER', 'MATERIAL_SUPPLIER', 'ENGINEERING_PROFESSIONAL', 'ENGINEERING_COMPANY',
  'ARCHITECT', 'GENERAL_CONTRACTOR', 'CONSTRUCTION_COMPANY', 'SUBCONTRACTOR', 'LABOUR_TEAM',
] as const;
export type FeatureAudience = (typeof FEATURE_AUDIENCES)[number];
export const AUDIENCE_LABELS: Record<FeatureAudience, string> = {
  SUPER_ADMIN: 'Super Admin', ADMIN: 'Admin', CUSTOMER: 'Customer', MATERIAL_SUPPLIER: 'Material Supplier',
  ENGINEERING_PROFESSIONAL: 'Engineering Professional', ENGINEERING_COMPANY: 'Engineering Company', ARCHITECT: 'Architect',
  GENERAL_CONTRACTOR: 'General Contractor', CONSTRUCTION_COMPANY: 'Construction Company', SUBCONTRACTOR: 'Subcontractor', LABOUR_TEAM: 'Labour Team',
};
/** Construction business kinds (the audiences that are not platform roles). */
export const CONSTRUCTION_KINDS = FEATURE_AUDIENCES.filter((a) => !['SUPER_ADMIN', 'ADMIN', 'CUSTOMER'].includes(a)) as Exclude<FeatureAudience, 'SUPER_ADMIN' | 'ADMIN' | 'CUSTOMER'>[];
export type ConstructionKind = (typeof CONSTRUCTION_KINDS)[number];

export const FEATURE_VISIBILITIES = ['EVERYONE', 'SIGNED_IN', 'APPROVED_VENDORS', 'SELECTED_ROLES', 'HIDDEN_FROM_NAV', 'UNAVAILABLE'] as const;
export type FeatureVisibility = (typeof FEATURE_VISIBILITIES)[number];
export const VISIBILITY_LABELS: Record<FeatureVisibility, string> = {
  EVERYONE: 'Visible to everyone',
  SIGNED_IN: 'Visible to signed-in users',
  APPROVED_VENDORS: 'Visible to approved vendors only',
  SELECTED_ROLES: 'Visible to selected roles',
  HIDDEN_FROM_NAV: 'Hidden from public navigation',
  UNAVAILABLE: 'Temporarily unavailable',
};

export type FeatureGroup = 'CONTROL' | 'MODULE' | 'FEATURE';

export interface FeatureDef {
  key: string;
  label: string;
  description: string;
  group: FeatureGroup;
  /** Features that must be active for this one to work. The root `construction` is implied for every feature. */
  requires: string[];
  /** Financial or contractual: switching it off needs a confirmation and a written reason. */
  critical?: boolean;
}

const M = (key: string, label: string, description: string, requires: string[] = [], critical = false): FeatureDef => ({ key: `construction.${key}`, label, description, group: 'MODULE', requires: requires.map((r) => `construction.${r}`), critical });
const F = (key: string, label: string, description: string, requires: string[] = [], critical = false): FeatureDef => ({ key: `construction.${key}`, label, description, group: 'FEATURE', requires: requires.map((r) => `construction.${r}`), critical });

export const FEATURES: FeatureDef[] = [
  { key: EMERGENCY_FEATURE, label: 'Emergency stop', description: 'Temporarily switches off the whole construction marketplace without deleting data. The ordinary shop and procurement keep working.', group: 'CONTROL', requires: [], critical: true },
  { key: ROOT_FEATURE, label: 'Construction Marketplace', description: 'The construction marketplace as a whole: navigation item, landing page and every construction module.', group: 'MODULE', requires: [], critical: true },
  // A. Main modules
  M('materials', 'Construction Material Marketplace', 'Construction material categories and product listings.'),
  M('materialBidding', 'Material Bidding', 'Customers post material requirements and suppliers bid.', ['materials', 'vendorBidding']),
  M('engineers', 'Engineering Professionals', 'Individual engineers and construction professionals: profiles and directory.'),
  M('engineeringCompanies', 'Engineering Companies', 'Engineering firms with several team members.'),
  M('engineeringTeams', 'Engineering Teams', 'Team members listed under an engineering company.', ['engineeringCompanies']),
  M('architects', 'Architects and Designers', 'Architects, interior and landscape designers.'),
  M('contractors', 'Contractor Marketplace', 'Contractor profiles, directory and dashboards.'),
  M('generalContractors', 'General Contractors', 'General and turnkey contractors.', ['contractors']),
  M('constructionCompanies', 'Construction Companies', 'Construction companies.', ['contractors']),
  M('subcontractors', 'Subcontractors', 'Specialist subcontractors.', ['contractors']),
  M('labourTeams', 'Skilled Labour Teams', 'Labour contractors and skilled labour teams.', ['contractors']),
  M('teamBuilder', 'Complete Project Team Builder', 'Customers assemble a professional team for a project.', ['engineers', 'projects']),
  M('projects', 'Construction Project Management', 'Project dashboards after a contract is confirmed.'),
  M('invoicing', 'Construction Invoicing', 'Quotation, material, labour, milestone and project invoices.', [], true),
  M('commission', 'Construction Commission', 'Platform commission on construction transactions (separate from shop commission).', ['invoicing'], true),
  M('settlements', 'Vendor Settlements', 'Construction settlement statements and payouts.', ['commission', 'invoicing'], true),
  M('agreements', 'Legal Agreements', 'Agreement templates, versions and acceptance records.', [], true),
  M('reviews', 'Reviews and Ratings', 'Construction vendor and professional reviews.'),
  M('banners', 'Construction Banner Management', 'Hero slides and landing-page sections managed by admins.'),
  // B. Individual features
  F('requirementPosting', 'Customer requirement posting', 'Customers post construction requirements.'),
  F('anonymousBidding', 'Anonymous bidding', 'Customer identity and exact site stay hidden from vendors. Bidding cannot run without it.', [], true),
  F('vendorBidding', 'Vendor bidding', 'Vendors submit quotations on construction requirements.', ['requirementPosting', 'anonymousBidding']),
  F('bidComparison', 'Bid comparison', 'Customers compare quotations side by side.', ['vendorBidding']),
  F('bidRevisions', 'Bid revisions', 'Vendors revise a quotation before the deadline.', ['vendorBidding']),
  F('contactReveal', 'Contact reveal', 'Contact details are shared after the customer selects a quotation and the vendor confirms it.', ['vendorBidding'], true),
  F('directHiring', 'Direct professional hiring', 'Customers hire a professional directly without bidding.', ['engineers']),
  F('engineeringTeamRegistration', 'Engineering team registration', 'Engineering companies register team members.', ['engineeringTeams']),
  F('contractorRegistration', 'Contractor registration', '"Register as Contractor" sign-up.', ['contractors']),
  F('contractorBidding', 'Contractor bidding', 'Contractors quote for complete projects and specialist work.', ['contractorRegistration', 'vendorBidding']),
  F('boqUpload', 'BOQ upload', 'Bill of quantities upload on requirements and quotations.', ['requirementPosting']),
  F('projectFileUpload', 'Project file upload', 'Drawings, documents and files inside a project.', ['projects']),
  F('siteInspections', 'Site inspection requests', 'Requests and records of site inspections.', ['projects']),
  F('milestoneTracking', 'Project milestone tracking', 'Stages and custom milestones.', ['projects']),
  F('progressPhotos', 'Progress photographs', 'Photos attached to progress reports.', ['milestoneTracking']),
  F('paymentMilestones', 'Payment milestones', 'Payment requests and confirmations per milestone.', ['milestoneTracking', 'invoicing'], true),
  F('projectContracts', 'Project contracts', 'Project agreements accepted by customer and vendor.', ['agreements', 'projects'], true),
  F('pdfGeneration', 'PDF generation', 'Downloadable construction PDFs.'),
  F('commissionCalculation', 'Commission calculation', 'Commission snapshots on construction invoices.', ['commission'], true),
  F('autoSettlementStatements', 'Automated settlement statements', 'Scheduled construction settlement statements (never pays anything).', ['settlements']),
  F('reviewSubmission', 'Submitting reviews and ratings', 'Customers write reviews after a project.', ['reviews']),
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);
const DEF = new Map(FEATURES.map((f) => [f.key, f]));
export const featureDef = (key: string) => DEF.get(key);
export const isFeatureKey = (key: string) => DEF.has(key);

/** Full dependency list, including the implied root (never for the root or the emergency control). */
export function requirementsOf(key: string): string[] {
  const d = DEF.get(key);
  if (!d || key === ROOT_FEATURE || key === EMERGENCY_FEATURE) return [];
  return [...new Set([ROOT_FEATURE, ...d.requires])];
}

// ── Stored state ────────────────────────────────────────

export interface FeatureFlag {
  /** The feature key, e.g. `construction.vendorBidding`. */
  id: string;
  enabled: boolean;
  visibility: FeatureVisibility;
  /** Audiences allowed to use the feature. Empty = everyone the visibility setting admits. */
  roles: FeatureAudience[];
  activateAt?: string | null;
  deactivateAt?: string | null;
  /** Module-specific settings (simple values only). */
  config: Record<string, string | number | boolean>;
  updatedBy?: string;
  updatedAt?: string;
  createdAt?: string;
  /** Reason recorded with the last change (required for critical switch-offs). */
  reason?: string;
}

export const defaultFlag = (key: string): FeatureFlag => ({ id: key, enabled: false, visibility: 'EVERYONE', roles: [], activateAt: null, deactivateAt: null, config: {} });

export const featureUpdateSchema = z.object({
  enabled: z.boolean(),
  visibility: z.enum(FEATURE_VISIBILITIES),
  roles: z.array(z.enum(FEATURE_AUDIENCES)).max(FEATURE_AUDIENCES.length).default([]),
  activateAt: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date').nullable().optional(),
  deactivateAt: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date').nullable().optional(),
  config: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, 'Use letters, numbers and _ in setting names'), z.union([z.string().max(500), z.number().finite(), z.boolean()]))
    .refine((c) => Object.keys(c).length <= 30, 'At most 30 settings').default({}),
  /** Required to switch off a critical feature or one with dependents / live records. */
  confirm: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
}).refine((v) => !v.activateAt || !v.deactivateAt || Date.parse(v.activateAt) < Date.parse(v.deactivateAt), { message: 'The deactivation date must be after the activation date', path: ['deactivateAt'] })
  .refine((v) => v.visibility !== 'SELECTED_ROLES' || v.roles.length > 0, { message: 'Choose at least one role for "Visible to selected roles"', path: ['roles'] });
export type FeatureUpdate = z.infer<typeof featureUpdateSchema>;

export const featureSwitchAllSchema = z.object({ enabled: z.boolean(), confirm: z.boolean().optional(), reason: z.string().trim().max(500).optional() });
export const emergencySchema = z.object({ active: z.boolean(), reason: z.string().trim().max(500).optional(), confirm: z.boolean().optional() });

// ── Effective state ─────────────────────────────────────

export type FeatureBlock = 'DISABLED' | 'SCHEDULED' | 'EXPIRED' | 'DEPENDENCY' | 'EMERGENCY' | 'UNAVAILABLE';
export type AccessBlock = FeatureBlock | 'SIGN_IN' | 'NOT_ALLOWED';

export interface FeatureStatus {
  key: string;
  /** Switched on and inside its schedule, with every dependency active and no emergency stop. */
  active: boolean;
  block?: FeatureBlock;
  /** The dependency (or root) that keeps it inactive. */
  blockedBy?: string;
}

export type FlagMap = Record<string, FeatureFlag>;

export function flagOf(flags: FlagMap, key: string): FeatureFlag {
  return flags[key] ?? defaultFlag(key);
}

/** Activation state for everyone, ignoring who is asking. */
export function computeStatuses(flags: FlagMap, now: Date): Record<string, FeatureStatus> {
  const out: Record<string, FeatureStatus> = {};
  const emergency = flagOf(flags, EMERGENCY_FEATURE).enabled;
  const own = (key: string): FeatureStatus => {
    const f = flagOf(flags, key);
    if (key === EMERGENCY_FEATURE) return { key, active: f.enabled };
    if (emergency) return { key, active: false, block: 'EMERGENCY' };
    if (!f.enabled) return { key, active: false, block: 'DISABLED' };
    if (f.activateAt && Date.parse(f.activateAt) > now.getTime()) return { key, active: false, block: 'SCHEDULED' };
    if (f.deactivateAt && Date.parse(f.deactivateAt) <= now.getTime()) return { key, active: false, block: 'EXPIRED' };
    if (f.visibility === 'UNAVAILABLE') return { key, active: false, block: 'UNAVAILABLE' };
    return { key, active: true };
  };
  const visit = (key: string, stack: string[]): FeatureStatus => {
    if (out[key]) return out[key];
    if (stack.includes(key)) throw new Error(`Feature dependency cycle: ${[...stack, key].join(' → ')}`);
    let s = own(key);
    if (s.active) {
      for (const dep of requirementsOf(key)) {
        const ds = visit(dep, [...stack, key]);
        if (!ds.active) { s = { key, active: false, block: 'DEPENDENCY', blockedBy: dep }; break; }
      }
    }
    out[key] = s;
    return s;
  };
  for (const k of FEATURE_KEYS) visit(k, []);
  return out;
}

export interface FeatureViewer {
  signedIn: boolean;
  audiences: FeatureAudience[];
  /** Owns or works for a VERIFIED vendor. */
  approvedVendor: boolean;
}
export const ANONYMOUS_VIEWER: FeatureViewer = { signedIn: false, audiences: [], approvedVendor: false };
const isAdminViewer = (v: FeatureViewer) => v.audiences.includes('SUPER_ADMIN') || v.audiences.includes('ADMIN');

export interface FeatureAccess {
  key: string;
  /** May this viewer use the feature now? */
  available: boolean;
  /** Should navigation show it to this viewer? */
  nav: boolean;
  reason?: AccessBlock;
  blockedBy?: string;
}

/** Visibility and role checks for one viewer, on top of the activation state. */
export function accessFor(flags: FlagMap, statuses: Record<string, FeatureStatus>, key: string, viewer: FeatureViewer): FeatureAccess {
  const s = statuses[key];
  if (!s) return { key, available: false, nav: false, reason: 'DISABLED' };
  if (!s.active) return { key, available: false, nav: false, reason: s.block, blockedBy: s.blockedBy };
  const allowed = (k: string): AccessBlock | null => {
    const f = flagOf(flags, k);
    if (isAdminViewer(viewer)) return null;
    switch (f.visibility) {
      case 'SIGNED_IN': if (!viewer.signedIn) return 'SIGN_IN'; break;
      case 'APPROVED_VENDORS': if (!viewer.signedIn) return 'SIGN_IN'; if (!viewer.approvedVendor) return 'NOT_ALLOWED'; break;
      case 'SELECTED_ROLES': if (!viewer.signedIn) return 'SIGN_IN'; break;
      default: break;
    }
    if (f.roles.length) {
      if (!viewer.signedIn) return 'SIGN_IN';
      if (!f.roles.some((r) => viewer.audiences.includes(r))) return 'NOT_ALLOWED';
    }
    return null;
  };
  // A viewer who may not use a parent feature may not use its children either.
  for (const k of [...requirementsOf(key), key]) {
    const why = allowed(k);
    if (why) return { key, available: false, nav: false, reason: why, blockedBy: k === key ? undefined : k };
  }
  return { key, available: true, nav: flagOf(flags, key).visibility !== 'HIDDEN_FROM_NAV' };
}

/** Features that depend on `key`, directly or through other features (never the root itself). */
export function dependentsOf(key: string): string[] {
  const out = new Set<string>();
  const walk = (k: string) => {
    for (const f of FEATURES) if (!out.has(f.key) && requirementsOf(f.key).includes(k)) { out.add(f.key); walk(f.key); }
  };
  walk(key);
  out.delete(EMERGENCY_FEATURE);
  return [...out];
}

/** Features active before a change and inactive after it (other than the changed one). */
export function newlyBlocked(before: Record<string, FeatureStatus>, after: Record<string, FeatureStatus>, exclude?: string): string[] {
  return FEATURE_KEYS.filter((k) => k !== exclude && before[k]?.active && !after[k]?.active);
}

export const BLOCK_MESSAGES: Record<AccessBlock, string> = {
  DISABLED: 'This feature is currently switched off.',
  SCHEDULED: 'This feature is not available yet.',
  EXPIRED: 'This feature is no longer available.',
  DEPENDENCY: 'This feature is unavailable because a feature it depends on is switched off.',
  EMERGENCY: 'The construction marketplace is temporarily unavailable.',
  UNAVAILABLE: 'This feature is temporarily unavailable.',
  SIGN_IN: 'Please sign in to use this feature.',
  NOT_ALLOWED: 'This feature is not available for your account.',
};
