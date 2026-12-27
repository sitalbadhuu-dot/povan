// Shared server helpers for the simple construction marketplace: site settings, who counts as an approved
// construction vendor, and which requirements a vendor may see. Used by the construction routes and by the
// file-download check, so the same rule protects records and their attachments.
import { db } from '../db';
import { suspendedServiceGroups } from '../../../shared/accounts';
import { now } from './core';
import type { ConstructionProfile } from '../../../shared/construction';
import {
  DEFAULT_CONSTRUCTION_SETTINGS, NEED_GROUPS, type ConstructionQuote, type ConstructionRequirement, type ConstructionSiteSettings,
} from '../../../shared/constructionMarket';
import type { User, Vendor } from '../../../shared/types';

export const SETTINGS_DOC = 'construction';

export async function getConstructionSettings(): Promise<ConstructionSiteSettings> {
  const stored = await db().get<ConstructionSiteSettings & { id: string }>('constructionSettings', SETTINGS_DOC);
  if (!stored) return structuredClone(DEFAULT_CONSTRUCTION_SETTINGS);
  const { id: _id, ...rest } = stored;
  const d = DEFAULT_CONSTRUCTION_SETTINGS;
  return { ...d, ...rest, banner: { ...d.banner, ...rest.banner }, nav: { ...d.nav, ...rest.nav }, categories: rest.categories ?? d.categories, featuredVendorIds: rest.featuredVendorIds ?? [] };
}

export async function profileOf(vendorId: string) {
  const [p] = await db().list<ConstructionProfile>('constructionProfiles', { where: [['vendorId', '==', vendorId]], limit: 1 });
  return p ?? null;
}

export interface ApprovedVendor { vendor: Vendor; profile: ConstructionProfile }

/** The caller's vendor and construction profile when both are verified by an admin; otherwise null. */
export async function approvedVendorOf(user: User | undefined): Promise<ApprovedVendor | null> {
  if (!user?.vendorId || user.status !== 'ACTIVE') return null;
  const vendor = await db().get<Vendor>('vendors', user.vendorId);
  if (!vendor || vendor.status !== 'VERIFIED') return null;
  const profile = await profileOf(vendor.id);
  if (!profile || profile.verification !== 'VERIFIED' || !profile.services?.length) return null;
  // Engineering or contractor work suspended by an admin: those requirement types disappear, the rest keeps working.
  const owner = vendor.ownerUserId === user.id ? user : await db().get<User>('users', vendor.ownerUserId);
  const blocked = [...suspendedServiceGroups(owner?.suspendedCapabilities), ...suspendedServiceGroups(user.suspendedCapabilities)];
  if (!blocked.length) return { vendor, profile };
  const services = profile.services.filter((g) => !blocked.includes(g));
  return services.length ? { vendor, profile: { ...profile, services } } : null;
}

export async function quoteOf(requirementId: string, vendorId: string) {
  const list = await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', requirementId], ['vendorId', '==', vendorId]] });
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export const deadlinePassed = (r: ConstructionRequirement) => Boolean(r.quoteDeadline && Date.parse(r.quoteDeadline) <= now().getTime());

/** Matches the requirement's need to the vendor's services. */
export const servesNeed = (profile: ConstructionProfile, r: Pick<ConstructionRequirement, 'needType'>) =>
  NEED_GROUPS[r.needType].some((g) => profile.services?.includes(g));

/**
 * A vendor may read a requirement while it is open for quotations and matches its services, or at any time
 * once it has quoted on it (so it can follow the outcome). Admin suspension hides it from vendors who have not quoted.
 */
export function vendorMaySee(av: ApprovedVendor, r: ConstructionRequirement, hasQuote: boolean) {
  if (hasQuote) return true;
  return r.status === 'OPEN' && !deadlinePassed(r) && servesNeed(av.profile, r);
}

/** Users who act for a vendor (owner and staff): recipients of vendor notifications. */
export async function vendorUserIds(vendorId: string) {
  const users = await db().list<User>('users', { where: [['vendorId', '==', vendorId]] });
  return users.filter((u) => u.status === 'ACTIVE').map((u) => u.id);
}

/** Download rule for construction attachments (requirement photos/plans and quotation PDFs). */
export async function canDownloadConstructionFile(user: User, scope: { kind: 'CONSTRUCTION'; requirementId: string } | { kind: 'CONSTRUCTION_QUOTE'; requirementId: string; vendorId: string }) {
  const r = await db().get<ConstructionRequirement>('constructionRequirements', scope.requirementId);
  if (!r) return false;
  if (r.customerUserId === user.id) return true;
  if (scope.kind === 'CONSTRUCTION_QUOTE') return user.vendorId === scope.vendorId;
  const av = await approvedVendorOf(user);
  if (!av) return false;
  return vendorMaySee(av, r, Boolean(await quoteOf(r.id, av.vendor.id)));
}
