// One account, many capabilities: admin control settings, what an account can do, and personal preferences.
// The rules are pure functions in shared/accounts.ts; this file only loads the records they need.
import { config } from '../config';
import { db, type Store } from '../db';
import type { ConstructionProfile } from '../../../shared/construction';
import type { User, Vendor } from '../../../shared/types';
import {
  CAPABILITIES, CAPABILITY_GROUPS, CAPABILITY_INFO, CAPABILITY_PERMISSIONS, DEFAULT_ACCOUNT_CONTROL, DEFAULT_PREFERENCES, MODULES,
  applicationStatus, effectivePermissions, isPlatformAdmin, sellerDashboardOpen,
  type AccountControl, type ApplicationStatus, type Capability, type CapabilityState, type CapabilityView, type UserActivity, type UserPreferences,
} from '../../../shared/accounts';

// ───────────────────────── Admin control settings ─────────────────────────
export const CONTROL_DOC = 'accountControl';
/** Read on every signed-in request, so it is kept in memory briefly (only one server instance runs at a time). */
const CONTROL_TTL_MS = config.isTest ? 0 : 30_000;
let cached: { store: Store; value: AccountControl; at: number } | null = null;

export async function loadControl(fresh = false): Promise<AccountControl> {
  const store = db();
  if (!fresh && cached?.store === store && Date.now() - cached.at < CONTROL_TTL_MS) return cached.value;
  const stored = await store.get<Partial<AccountControl> & { id: string }>('accountControl', CONTROL_DOC);
  const d = DEFAULT_ACCOUNT_CONTROL;
  const value: AccountControl = {
    modules: Object.fromEntries(MODULES.map((m) => [m, { ...d.modules[m], ...stored?.modules?.[m] }])) as unknown as AccountControl['modules'],
    buyerOff: stored?.buyerOff ?? [], sellerOff: stored?.sellerOff ?? [],
    recommendations: { ...d.recommendations, ...stored?.recommendations },
  };
  cached = { store, value, at: Date.now() };
  return value;
}
/** The settings loaded for the current request (authenticate() refreshes them). */
export const currentControl = () => cached?.value ?? DEFAULT_ACCOUNT_CONTROL;

// ───────────────────────── What an account can do ─────────────────────────
const PROFILE_STATE: Record<string, CapabilityState> = {
  NOT_SUBMITTED: 'NOT_APPLIED', PENDING: 'SUBMITTED', VERIFIED: 'ACTIVE', REJECTED: 'REJECTED', SUSPENDED: 'SUSPENDED',
};

export interface AccountView {
  vendor: Vendor | null;
  profile: ConstructionProfile | null;
  /** True when the account belongs to seller staff rather than the business owner. */
  staff: boolean;
  application: ApplicationStatus;
  sellerOpen: boolean;
  capabilities: CapabilityView[];
}

export async function describeAccount(user: User): Promise<AccountView> {
  const vendor = user.vendorId ? await db().get<Vendor>('vendors', user.vendorId) : null;
  const profile = vendor ? (await db().list<ConstructionProfile>('constructionProfiles', { where: [['vendorId', '==', vendor.id]], limit: 1 }))[0] ?? null : null;
  const staff = Boolean(vendor && vendor.ownerUserId !== user.id);
  const owner = staff ? await db().get<User>('users', vendor!.ownerUserId) : null;
  const perms = effectivePermissions(user, currentControl().modules);
  const application = applicationStatus(vendor);
  const suspension = (c: Capability) => user.suspendedCapabilities?.[c] ?? owner?.suspendedCapabilities?.[c] ?? null;
  const selling: CapabilityState = suspension('SELLER') ? 'SUSPENDED' : application === 'APPROVED' ? 'ACTIVE' : application;
  const profileState = profile?.services?.length ? PROFILE_STATE[profile.verification] ?? 'NOT_APPLIED' : 'NOT_APPLIED';
  const building: CapabilityState = suspension('CONSTRUCTION_VENDOR') ? 'SUSPENDED' : profileState === 'ACTIVE' && selling !== 'ACTIVE' ? selling : profileState;

  const capabilities = CAPABILITIES.map((key): CapabilityView => {
    const s = suspension(key);
    let status: CapabilityState;
    let reason = s?.reason;
    if (s) status = 'SUSPENDED';
    else if (key === 'SELLER') { status = selling; reason = vendor?.statusReason; }
    else if (key === 'WHOLESALE_SELLER') status = selling === 'ACTIVE' || selling === 'SUSPENDED' ? selling : 'NOT_APPLIED';
    else if (key === 'CONSTRUCTION_VENDOR') { status = building; reason = suspension('CONSTRUCTION_VENDOR')?.reason ?? (profile?.verificationNote || undefined); }
    else if (CAPABILITY_GROUPS[key]) status = profile?.services?.some((g) => CAPABILITY_GROUPS[key]!.includes(g)) ? building : 'NOT_APPLIED';
    else status = 'ACTIVE';
    // Switched off for this account's roles by an admin (Module access).
    if (status === 'ACTIVE' && CAPABILITY_PERMISSIONS[key].length && !CAPABILITY_PERMISSIONS[key].some((p) => perms.has(p))) status = 'UNAVAILABLE';
    return { key, ...CAPABILITY_INFO[key], status, ...(reason && status !== 'ACTIVE' ? { reason } : {}) };
  });
  return { vendor, profile, staff, application, sellerOpen: Boolean(vendor) && sellerDashboardOpen(application), capabilities };
}

/** Platform administrators cannot have capabilities taken away one by one; change their roles instead. */
export const canSuspend = (target: User) => !isPlatformAdmin(target.roles);

// ───────────────────────── Preferences and history ─────────────────────────
export async function preferencesOf(userId: string): Promise<UserPreferences> {
  const stored = await db().get<UserPreferences>('userPreferences', userId);
  return { ...DEFAULT_PREFERENCES, ...stored, id: userId };
}
export async function activityOf(userId: string): Promise<UserActivity> {
  return (await db().get<UserActivity>('userActivity', userId)) ?? { id: userId, views: [], searches: [] };
}
