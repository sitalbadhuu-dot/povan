// Shared procurement rules: who may see/manage a requirement, which vendors are eligible,
// time-based status transitions and vendor matching.
import { db, type Tx } from '../db';
import { isAdmin, can } from '../auth/auth';
import { forbidden, newId, notFound, now, nowIso, stamp } from '../lib/core';
import { getSettings, notify } from '../lib/services';
import type { Bid, Requirement, RequirementInvitation, RequirementStatus, User, Vendor } from '../../../shared/types';
import type { Role } from '../../../shared/roles';

const ORG_BUYER_ROLES: Role[] = ['ORGANIZATION_ADMIN', 'PROCUREMENT_OFFICER', 'APPROVING_AUTHORITY', 'EVALUATION_COMMITTEE', 'FINANCE_OFFICER'];
export const OPEN_STATUSES: RequirementStatus[] = ['PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'REOPENED'];
export const VALID_BID_STATUSES = ['SUBMITTED', 'LOCKED', 'SHORTLISTED', 'AWARDED', 'NOT_SELECTED'] as const;
import { requirementItems } from '../../../shared/calc';

/** Buyer-side read access: owner, members of the owning organization with a procurement role, or platform admins. */
export async function canViewRequirementAsBuyer(u: User, r: Requirement) {
  if (r.ownerUserId === u.id) return true;
  if (r.organizationId && u.organizationId === r.organizationId && u.roles.some((x) => ORG_BUYER_ROLES.includes(x))) return true;
  return isAdmin(u) && can(u, 'requirement:view_any');
}

/** Buyer-side management (edit, publish, issue PO): owner, or the org's procurement officers/admins. */
export function canManageRequirement(u: User, r: Requirement) {
  if (r.ownerUserId === u.id) return true;
  return Boolean(r.organizationId && u.organizationId === r.organizationId && (u.roles.includes('PROCUREMENT_OFFICER') || u.roles.includes('ORGANIZATION_ADMIN')));
}

export async function loadRequirementForBuyer(u: User, id: string) {
  const r = await db().get<Requirement>('requirements', id);
  if (!r || !(await canViewRequirementAsBuyer(u, r))) throw notFound('Requirement not found');
  return refreshStatus(r);
}

export function assertCanManage(u: User, r: Requirement) {
  if (!canManageRequirement(u, r)) throw forbidden('Only the requirement owner or the organization’s procurement officers can do this.');
}

/** Status implied by the clock for requirements that are open for bidding. */
export function timeStatus(r: Requirement, closingSoonHours: number): RequirementStatus {
  if (!OPEN_STATUSES.includes(r.status)) return r.status;
  const t = now().getTime();
  const deadline = Date.parse(r.bidDeadline);
  if (t >= deadline) return 'CLOSED';
  if (t >= deadline - closingSoonHours * 3600_000) return 'CLOSING_SOON';
  return r.status === 'REOPENED' ? 'REOPENED' : 'OPEN_FOR_BIDDING';
}

/** Applies clock-driven transitions (open → closing soon → closed) and locks bids at the deadline. */
export async function refreshStatus(r: Requirement): Promise<Requirement> {
  const s = await getSettings();
  const next = timeStatus(r, s.closingSoonHours);
  if (next === r.status) return r;
  const updated = await db().transaction(async (tx) => {
    const cur = (await tx.get<Requirement>('requirements', r.id))!;
    const target = timeStatus(cur, s.closingSoonHours);
    if (target === cur.status) return cur;
    let final: RequirementStatus = target;
    if (target === 'CLOSED') {
      const bids = await tx.list<Bid>('bids', { where: [['requirementId', '==', cur.id]] });
      for (const b of bids) if (b.status === 'SUBMITTED') tx.update('bids', b.id, { status: 'LOCKED', updatedAt: nowIso() });
      // No valid quotation by the deadline: the requirement expires (it can still be reopened).
      if (!bids.some((b) => b.status === 'SUBMITTED')) final = 'EXPIRED';
    }
    const patch = { status: final, updatedAt: nowIso(), statusHistory: [...cur.statusHistory, { status: final, at: nowIso(), by: 'system', note: final === 'EXPIRED' ? 'No quotations received by the deadline' : undefined }] };
    tx.update('requirements', cur.id, patch);
    return { ...cur, ...patch } as Requirement;
  });
  if (updated.status === 'CLOSING_SOON' && r.status !== 'CLOSING_SOON') {
    const inv = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', r.id]] });
    const bids = await db().list<Bid>('bids', { where: [['requirementId', '==', r.id]] });
    const submitted = new Set(bids.filter((b) => b.status === 'SUBMITTED').map((b) => b.vendorId));
    const vendors = await Promise.all(inv.filter((i) => i.status !== 'DECLINED' && !submitted.has(i.vendorId)).map((i) => db().get<Vendor>('vendors', i.vendorId)));
    await notify(vendors.filter(Boolean).map((v) => v!.ownerUserId), { event: 'bid.deadline_approaching', title: `Deadline approaching: ${r.reference}`, body: `Bids for “${r.title}” close at ${new Date(r.bidDeadline).toLocaleString()}.`, link: `/vendor/opportunities/${r.id}` });
  }
  if (updated.status === 'EXPIRED' && r.status !== 'EXPIRED') {
    await notify([r.ownerUserId], { event: 'requirement.expired', title: `No quotations received: ${r.reference}`, body: 'Bidding closed without any quotations. You can reopen the requirement with a new deadline.', link: `/procurement/requirements/${r.id}` });
  }
  if (updated.status === 'CLOSED' && r.status !== 'CLOSED') {
    await notify([r.ownerUserId], { event: 'bid.closed', title: `Bidding closed: ${r.reference}`, body: `Bids can be opened for evaluation from ${new Date(r.bidOpeningAt).toLocaleString()}.`, link: `/procurement/requirements/${r.id}` });
  }
  return updated;
}

const norm = (s: string) => s.trim().toLowerCase();
export function servesLocation(v: Vendor, location: string) {
  const loc = norm(location);
  return v.serviceAreas.some((a) => {
    const area = norm(a);
    return area === 'nationwide' || area === 'all' || loc.includes(area) || area.includes(loc);
  });
}

/** Finds vendors to invite when a requirement is published. Returns vendorId → reason. */
export function matchVendors(r: Requirement, vendors: Vendor[]) {
  const out = new Map<string, RequirementInvitation['reason']>();
  const textBlob = norm(`${r.title} ${r.description} ${r.specifications.map((s) => s.value).join(' ')}`);
  for (const v of vendors) {
    if (v.ownerUserId === r.ownerUserId) continue; // no self-dealing
    if (v.status !== 'VERIFIED' && (r.verifiedOnly || r.visibility === 'VERIFIED_ONLY' || v.status !== 'SUBMITTED')) continue;
    if (r.invitedVendorIds.includes(v.id)) { out.set(v.id, 'MANUAL'); continue; }
    if (r.visibility === 'INVITED_ONLY') continue;
    const inCategory = v.categories.includes(r.categoryId);
    const inArea = servesLocation(v, r.deliveryLocation);
    const specialist = v.brands.some((b) => textBlob.includes(norm(b)));
    if (r.visibility === 'LOCATION') { if (inCategory && inArea) out.set(v.id, 'LOCATION'); continue; }
    if (inCategory && inArea) out.set(v.id, specialist ? 'SPECIALIZATION' : 'CATEGORY');
    else if (r.visibility === 'PUBLIC' && specialist && inArea) out.set(v.id, 'SPECIALIZATION');
  }
  return out;
}

export interface Eligibility { ok: boolean; reason?: string; invitation?: RequirementInvitation }

export async function vendorEligibility(vendor: Vendor | null, r: Requirement, tx?: Tx): Promise<Eligibility> {
  if (!vendor) return { ok: false, reason: 'Register your vendor business to participate.' };
  if (vendor.status === 'SUSPENDED' || vendor.status === 'REJECTED') return { ok: false, reason: 'Your vendor account is not active.' };
  if ((r.verifiedOnly || r.visibility === 'VERIFIED_ONLY') && vendor.status !== 'VERIFIED') return { ok: false, reason: 'Only verified vendors can bid on this requirement.' };
  if (vendor.status === 'DRAFT') return { ok: false, reason: 'Submit your vendor profile for verification first.' };
  if (vendor.ownerUserId === r.ownerUserId) return { ok: false, reason: 'You cannot bid on your own requirement.' };
  // One account may buy and sell, but nobody on the seller's team may be on the buying side of this requirement.
  const team = await db().list<User>('users', { where: [['vendorId', '==', vendor.id]] });
  if (team.some((u) => u.id === r.ownerUserId || (r.organizationId && u.organizationId === r.organizationId))) return { ok: false, reason: 'Your business is linked to the buyer of this requirement, so it cannot bid on it.' };
  const where = [['requirementId', '==', r.id], ['vendorId', '==', vendor.id]] as [string, '==', string][];
  const [inv] = tx ? await tx.list<RequirementInvitation>('requirementInvitations', { where, limit: 1 }) : await db().list<RequirementInvitation>('requirementInvitations', { where, limit: 1 });
  if (inv?.status === 'DECLINED') return { ok: false, reason: 'You declined this invitation.', invitation: inv };
  if (inv) return { ok: true, invitation: inv };
  if (r.visibility === 'INVITED_ONLY') return { ok: false, reason: 'This requirement is by invitation only.' };
  if ((r.visibility === 'CATEGORY' || r.visibility === 'LOCATION') && !vendor.categories.includes(r.categoryId)) return { ok: false, reason: 'This requirement is limited to vendors in its category.' };
  if (r.visibility === 'LOCATION' && !servesLocation(vendor, r.deliveryLocation)) return { ok: false, reason: 'This requirement is limited to vendors serving the delivery location.' };
  return { ok: true };
}

/** Creates invitations + notifications for matched vendors (idempotent per vendor). */
export async function distribute(r: Requirement) {
  const vendors = await db().list<Vendor>('vendors');
  const matches = matchVendors(r, vendors);
  const existing = new Set((await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', r.id]] })).map((i) => i.vendorId));
  const created: RequirementInvitation[] = [];
  for (const [vendorId, reason] of matches) {
    if (existing.has(vendorId)) continue;
    const inv: RequirementInvitation = stamp({ id: newId('inv_'), requirementId: r.id, vendorId, reason, status: 'SENT' as const });
    await db().set('requirementInvitations', inv);
    created.push(inv);
  }
  const owners = created.map((i) => vendors.find((v) => v.id === i.vendorId)!.ownerUserId);
  await notify(owners, { event: 'requirement.invitation', title: `New opportunity: ${r.reference}`, body: `You're invited to quote for “${r.title}”. Bids close ${new Date(r.bidDeadline).toLocaleDateString()}.`, link: `/vendor/opportunities/${r.id}`, email: true });
  return created;
}

/** What a vendor is allowed to see of a requirement. */
export function vendorView(r: Requirement) {
  return {
    id: r.id, reference: r.reference, title: r.title, categoryId: r.categoryId, subcategoryId: r.subcategoryId, description: r.description, specifications: r.specifications, quantity: r.quantity, unit: r.unit,
    items: requirementItems(r).map((it) => ({ ...it, estimatedUnitPrice: r.budgetType === 'NOT_DISCLOSED' ? 0 : it.estimatedUnitPrice })), preferredBrand: r.preferredBrand, alternativeBrandsAllowed: r.alternativeBrandsAllowed ?? true, minimumSpecifications: r.minimumSpecifications,
    estimatedUnitPrice: r.budgetType === 'NOT_DISCLOSED' ? null : r.estimatedUnitPrice, estimatedBudget: r.budgetType === 'NOT_DISCLOSED' ? null : r.estimatedBudget, budgetType: r.budgetType,
    deliveryLocation: r.deliveryLocation, deliveryDeadline: r.deliveryDeadline, bidOpeningAt: r.bidOpeningAt, bidDeadline: r.bidDeadline, warrantyRequirement: r.warrantyRequirement,
    requiredDocuments: r.requiredDocuments, specialConditions: r.specialConditions, attachments: r.attachments, method: r.method, visibility: r.visibility, verifiedOnly: r.verifiedOnly,
    allowBidEdits: r.allowBidEdits, allowWithdrawal: r.allowWithdrawal, auction: r.auction, weights: r.weights, status: r.status, negotiation: r.negotiation && !r.negotiation.closed ? { round: r.negotiation.round, deadline: r.negotiation.deadline, note: r.negotiation.note } : null, amendmentCount: r.amendmentCount, publishedAt: r.publishedAt, sample: r.sample,
  };
}
