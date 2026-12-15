// Role-based access control. The server is the source of truth: every route checks
// permissions with `hasPermission`; the web app uses the same table only to decide
// which navigation to show.

export const ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'CUSTOMER',
  'ORGANIZATION_ADMIN',
  'PROCUREMENT_OFFICER',
  'APPROVING_AUTHORITY',
  'EVALUATION_COMMITTEE',
  'VENDOR',
  'VENDOR_STAFF',
  'FINANCE_OFFICER',
  'DELIVERY_STAFF',
  'SUPPORT_STAFF',
] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  // marketplace
  'shop:buy',
  'product:manage_own',
  'product:manage_any',
  'catalog:manage',
  'order:view_any',
  'order:fulfil_own',
  // vendors
  'vendor:register',
  'vendor:verify',
  'vendor:bid',
  // organisations
  'org:create',
  'org:manage',
  // procurement
  'requirement:create',
  'requirement:approve',
  'requirement:publish',
  'requirement:view_any',
  'bid:open',
  'evaluation:score',
  'award:recommend',
  'award:approve',
  'po:manage',
  'po:acknowledge',
  'grn:record',
  'delivery:update',
  // finance
  'invoice:submit',
  'finance:manage',
  // administration
  'user:manage',
  'settings:manage',
  'audit:view',
  'report:view',
  // trust & support
  'ticket:handle',
  'product:approve',
  // marketing
  'campaign:manage',
  // a seller's own advertisements (always reviewed by an admin before they are shown)
  'promotion:submit_own',
  // marketplace finance
  'commission:manage',
  'finance:payout',
  'vendor:finance_own',
  // construction marketplace: change feature switches (Super Admin; other admins only when added as feature managers)
  'feature:manage',
  // construction marketplace: banner, categories, requirements, quotations, construction vendors
  'construction:manage',
  // post a construction requirement / send quotations (approval of the vendor is checked separately)
  'construction:post',
  'construction:quote',
  // bulk deals: make offers on / publish bulk listings (shopping side, not reverse bidding)
  'bulk:buy',
  'bulk:sell',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const BUYER: Permission[] = ['shop:buy', 'bulk:buy', 'construction:post', 'requirement:create', 'vendor:register', 'org:create', 'po:manage', 'grn:record', 'award:recommend', 'bid:open', 'evaluation:score'];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SUPER_ADMIN: [...PERMISSIONS],
  ADMIN: PERMISSIONS.filter((p) => p !== 'settings:manage' && p !== 'feature:manage'),
  // An individual customer acts as the buyer and approver of their own requirements.
  CUSTOMER: [...BUYER, 'award:approve', 'requirement:publish'],
  ORGANIZATION_ADMIN: [...BUYER, 'org:manage', 'requirement:publish', 'report:view'],
  PROCUREMENT_OFFICER: ['shop:buy', 'bulk:buy', 'construction:post', 'requirement:create', 'requirement:publish', 'bid:open', 'award:recommend', 'po:manage', 'grn:record', 'report:view'],
  APPROVING_AUTHORITY: ['construction:post', 'requirement:approve', 'award:approve', 'bid:open', 'report:view'],
  EVALUATION_COMMITTEE: ['construction:post', 'evaluation:score', 'bid:open'],
  VENDOR: ['shop:buy', 'bulk:buy', 'bulk:sell', 'construction:post', 'construction:quote', 'vendor:register', 'vendor:bid', 'product:manage_own', 'order:fulfil_own', 'po:acknowledge', 'invoice:submit', 'delivery:update', 'vendor:finance_own', 'promotion:submit_own'],
  VENDOR_STAFF: ['bulk:sell', 'construction:post', 'construction:quote', 'vendor:bid', 'product:manage_own', 'order:fulfil_own', 'delivery:update'],
  FINANCE_OFFICER: ['construction:post', 'finance:manage', 'finance:payout', 'report:view'],
  DELIVERY_STAFF: ['construction:post', 'delivery:update'],
  SUPPORT_STAFF: ['construction:post', 'ticket:handle', 'order:view_any', 'report:view'],
};

export function permissionsFor(roles: readonly Role[]): Set<Permission> {
  const out = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r] ?? []) out.add(p);
  return out;
}

export function hasPermission(roles: readonly Role[], perm: Permission): boolean {
  return permissionsFor(roles).has(perm);
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  CUSTOMER: 'Customer',
  ORGANIZATION_ADMIN: 'Organization Admin',
  PROCUREMENT_OFFICER: 'Procurement Staff',
  APPROVING_AUTHORITY: 'Approving Authority',
  EVALUATION_COMMITTEE: 'Evaluation Committee',
  VENDOR: 'Vendor',
  VENDOR_STAFF: 'Seller Staff',
  FINANCE_OFFICER: 'Finance Officer',
  DELIVERY_STAFF: 'Delivery Staff',
  SUPPORT_STAFF: 'Support Staff',
};

/** Roles an organization admin may grant to members of their own organization. */
export const ORG_ASSIGNABLE_ROLES: Role[] = ['PROCUREMENT_OFFICER', 'APPROVING_AUTHORITY', 'EVALUATION_COMMITTEE', 'FINANCE_OFFICER', 'DELIVERY_STAFF', 'ORGANIZATION_ADMIN'];
