// Construction marketplace feature control: loads the stored flags, works out what a user may use,
// guards routes (`requireFeature`) and measures what switching a feature off would affect.
// The rules themselves are pure functions in shared/features.ts.
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db';
import { HttpError } from './core';
import { hasPermission } from '../../../shared/roles';
import {
  ANONYMOUS_VIEWER, BLOCK_MESSAGES, CONSTRUCTION_KINDS, EMERGENCY_FEATURE, FEATURE_KEYS, ROOT_FEATURE,
  accessFor, computeStatuses, dependentsOf, type FeatureAccess, type FeatureAudience, type FeatureFlag, type FeatureViewer, type FlagMap,
} from '../../../shared/features';
import type { ConstructionProfile, ConstructionInvoice, ConstructionProject, Engagement } from '../../../shared/construction';
import type { Requirement, User, Vendor } from '../../../shared/types';
import type { Settlement } from '../../../shared/finance';
import { now } from './core';

export async function loadFlags(): Promise<FlagMap> {
  const out: FlagMap = {};
  for (const f of await db().list<FeatureFlag>('featureFlags')) out[f.id] = f;
  return out;
}

export async function viewerFor(user: User | undefined): Promise<FeatureViewer> {
  if (!user || user.status === 'SUSPENDED') return ANONYMOUS_VIEWER;
  const audiences = new Set<FeatureAudience>();
  for (const r of user.roles) if (r === 'SUPER_ADMIN' || r === 'ADMIN' || r === 'CUSTOMER') audiences.add(r);
  let approvedVendor = false;
  if (user.vendorId) {
    const vendor = await db().get<Vendor>('vendors', user.vendorId);
    approvedVendor = vendor?.status === 'VERIFIED';
    const [profile] = await db().list<ConstructionProfile>('constructionProfiles', { where: [['vendorId', '==', user.vendorId]], limit: 1 });
    // Construction kinds count only once the profile is verified by an admin.
    if (approvedVendor && profile?.verification === 'VERIFIED') for (const k of profile.kinds) if ((CONSTRUCTION_KINDS as string[]).includes(k)) audiences.add(k);
  }
  return { signedIn: true, audiences: [...audiences], approvedVendor };
}

export async function featureAccess(user: User | undefined, key: string, flags?: FlagMap): Promise<FeatureAccess> {
  const f = flags ?? (await loadFlags());
  return accessFor(f, computeStatuses(f, now()), key, await viewerFor(user));
}

/** Everything the current visitor may see, for navigation. Never used as an authorization decision. */
export async function publicFeatureState(user: User | undefined) {
  const flags = await loadFlags();
  const statuses = computeStatuses(flags, now());
  const viewer = await viewerFor(user);
  const features: Record<string, { available: boolean; nav: boolean; reason?: string; message?: string }> = {};
  for (const key of FEATURE_KEYS) {
    if (key === EMERGENCY_FEATURE) continue;
    const a = accessFor(flags, statuses, key, viewer);
    features[key] = { available: a.available, nav: a.nav, ...(a.reason ? { reason: a.reason, message: BLOCK_MESSAGES[a.reason] } : {}) };
  }
  return { emergency: statuses[EMERGENCY_FEATURE].active, features };
}

const unavailable = (a: FeatureAccess) => {
  const message = a.reason ? BLOCK_MESSAGES[a.reason] : BLOCK_MESSAGES.DISABLED;
  const status = a.reason === 'SIGN_IN' ? 401 : a.reason === 'NOT_ALLOWED' ? 403 : 409;
  return new HttpError(status, message, { feature: a.key, reason: a.reason, blockedBy: a.blockedBy, code: 'FEATURE_UNAVAILABLE' });
};

/** Throws when the user may not use the feature. `read` lets admins keep viewing history while a feature is off. */
export async function assertFeature(user: User | undefined, key: string, mode: 'read' | 'write' = 'write') {
  const a = await featureAccess(user, key);
  if (a.available) return a;
  if (mode === 'read' && user && (user.roles.includes('SUPER_ADMIN') || user.roles.includes('ADMIN'))) return a;
  throw unavailable(a);
}

/** Route guard. Every construction endpoint uses it; switching a feature off stops new submissions on the server. */
export function requireFeature(key: string, mode: 'read' | 'write' = 'write') {
  return (req: Request, _res: Response, next: NextFunction) => {
    assertFeature(req.user, key, mode).then(() => next(), next);
  };
}

// ── Who may change feature settings ─────────────────────

export const FEATURE_MANAGERS_DOC = 'featureManagers';

export async function featureManagerIds(): Promise<string[]> {
  const doc = await db().get<{ id: string; userIds: string[] }>('settings', FEATURE_MANAGERS_DOC);
  return doc?.userIds ?? [];
}

/** Super Admins always; other admins only when a Super Admin has added them to the feature managers list. */
export async function canManageFeatures(user: User | undefined) {
  if (!user || user.status === 'SUSPENDED') return false;
  if (hasPermission(user.roles, 'feature:manage')) return true;
  if (!user.roles.includes('ADMIN')) return false;
  return (await featureManagerIds()).includes(user.id);
}

// ── Impact of switching something off ───────────────────

export interface ImpactItem { label: string; count: number }

const OPEN_REQUIREMENT = ['PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION', 'AWARD_PENDING_APPROVAL'];

/** Live construction records, measured once. Construction requirements carry `vertical: 'CONSTRUCTION'`. */
async function liveCounts() {
  const reqs = (await db().list<Requirement & { vertical?: string }>('requirements')).filter((r) => r.vertical === 'CONSTRUCTION');
  const engagements = await db().list<Engagement>('engagements');
  const projects = await db().list<ConstructionProject>('constructionProjects');
  const invoices = await db().list<ConstructionInvoice>('constructionInvoices');
  const settlements = (await db().list<Settlement & { stream?: string }>('settlements')).filter((s) => s.stream === 'CONSTRUCTION');
  return {
    openRequirements: { label: 'Open construction requirements', count: reqs.filter((r) => OPEN_REQUIREMENT.includes(r.status)).length },
    engagements: { label: 'Accepted bids awaiting confirmation or agreement', count: engagements.filter((e) => ['SELECTED', 'VENDOR_CONFIRMED', 'AGREEMENT_ISSUED'].includes(e.status)).length },
    projects: { label: 'Active construction projects', count: projects.filter((p) => ['ACTIVE', 'ON_HOLD', 'DISPUTED'].includes(p.status)).length },
    invoices: { label: 'Unpaid construction invoices', count: invoices.filter((i) => ['ISSUED', 'PARTIALLY_PAID'].includes(i.status)).length },
    settlements: { label: 'Construction settlements not yet paid', count: settlements.filter((s) => !['PAID', 'REJECTED'].includes(s.status)).length },
  };
}
type CountKey = keyof Awaited<ReturnType<typeof liveCounts>>;

const IMPACT: Record<string, CountKey[]> = {
  [ROOT_FEATURE]: ['openRequirements', 'engagements', 'projects', 'invoices', 'settlements'],
  'construction.materialBidding': ['openRequirements'],
  'construction.requirementPosting': ['openRequirements'],
  'construction.vendorBidding': ['openRequirements', 'engagements'],
  'construction.anonymousBidding': ['openRequirements', 'engagements'],
  'construction.contractorBidding': ['openRequirements'],
  'construction.contactReveal': ['engagements'],
  'construction.agreements': ['engagements', 'projects'],
  'construction.projectContracts': ['engagements', 'projects'],
  'construction.projects': ['projects'],
  'construction.teamBuilder': ['projects'],
  'construction.milestoneTracking': ['projects'],
  'construction.paymentMilestones': ['projects', 'invoices'],
  'construction.invoicing': ['invoices'],
  'construction.commission': ['invoices', 'settlements'],
  'construction.commissionCalculation': ['invoices'],
  'construction.settlements': ['settlements'],
  'construction.autoSettlementStatements': ['settlements'],
};

/** Live records touched when `keys` stop working. Nothing is deleted; this only informs the warning. */
export async function impactOf(keys: string[]): Promise<ImpactItem[]> {
  const wanted = new Set<CountKey>();
  for (const k of keys) for (const c of IMPACT[k] ?? []) wanted.add(c);
  if (!wanted.size) return [];
  const counts = await liveCounts();
  return [...wanted].map((c) => counts[c]).filter((i) => i.count > 0);
}

export { dependentsOf };
