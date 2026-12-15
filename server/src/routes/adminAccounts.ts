// Admin: Account & Role Management. Accounts with their capabilities, seller applications in one queue, per-capability
// suspension, and the control settings for modules, dashboard features and recommendations.
// Suspending never deletes anything: orders, products, quotations and finance records stay exactly as they are.
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { publicUser, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, HttpError, notFound, nowIso, paginate, parse } from '../lib/core';
import { audit, notify } from '../lib/services';
import { canSuspend, CONTROL_DOC, currentControl, describeAccount, loadControl } from '../lib/accounts';
import { accountControlSchema, applicationStatus, CAPABILITIES, CAPABILITY_INFO, moduleRoles, MODULES, suspendedList, type AccountControl, type ModuleKey } from '../../../shared/accounts';
import type { ConstructionProfile } from '../../../shared/construction';
import type { ConstructionRequirement } from '../../../shared/constructionMarket';
import type { AuditLog, Order, Product, User, Vendor, VendorDocument } from '../../../shared/types';

const r = Router();
const manage = requirePerm('user:manage');

r.get('/admin/accounts', manage, ah(async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const [users, vendors] = await Promise.all([db().list<User>('users'), db().list<Vendor>('vendors')]);
  const byId = new Map(vendors.map((v) => [v.id, v]));
  let items = users;
  if (q.q) {
    const s = q.q.toLowerCase();
    items = items.filter((u) => `${u.name} ${u.email} ${u.phone ?? ''} ${u.vendorId ? byId.get(u.vendorId)?.businessName ?? '' : ''}`.toLowerCase().includes(s));
  }
  const suspended = (u: User) => u.status === 'SUSPENDED' || suspendedList(u.suspendedCapabilities).length > 0 || (u.vendorId ? byId.get(u.vendorId)?.status === 'SUSPENDED' : false);
  if (q.filter === 'SELLERS') items = items.filter((u) => u.vendorId && byId.get(u.vendorId)?.status === 'VERIFIED');
  if (q.filter === 'BUYERS') items = items.filter((u) => !u.vendorId);
  if (q.filter === 'SUSPENDED') items = items.filter(suspended);
  if (q.filter === 'STAFF') items = items.filter((u) => u.roles.some((x) => ['SUPER_ADMIN', 'ADMIN', 'SUPPORT_STAFF', 'FINANCE_OFFICER', 'DELIVERY_STAFF'].includes(x)));
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = paginate(items, q);
  res.json({
    ...page,
    items: await Promise.all(page.items.map(async (u) => {
      const a = await describeAccount(u);
      return { id: u.id, name: u.name, email: u.email, roles: u.roles, status: u.status, createdAt: u.createdAt, businessName: a.vendor?.businessName, application: a.application, capabilities: a.capabilities.map((c) => ({ key: c.key, label: c.label, status: c.status })) };
    })),
  });
}));

r.get('/admin/accounts/:id', manage, ah(async (req, res) => {
  const u = await db().get<User>('users', req.params.id);
  if (!u) throw notFound('Account not found');
  const a = await describeAccount(u);
  const [orders, sales, products, projects, logs] = await Promise.all([
    db().list<Order>('orders', { where: [['userId', '==', u.id]] }),
    a.vendor ? db().list<Order>('orders', { where: [['vendorIds', 'array-contains', a.vendor.id]] }) : [],
    a.vendor ? db().list<Product>('products', { where: [['vendorId', '==', a.vendor.id]] }) : [],
    db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', u.id]] }),
    db().list<AuditLog>('auditLogs'),
  ]);
  const ids = new Set([u.id, a.vendor?.id, a.profile?.id].filter(Boolean));
  res.json({
    user: publicUser(u), vendor: a.vendor ? { id: a.vendor.id, businessName: a.vendor.businessName, status: a.vendor.status, statusReason: a.vendor.statusReason, slug: a.vendor.slug } : null, staff: a.staff,
    application: a.application, capabilities: a.capabilities, canSuspend: canSuspend(u) && u.id !== req.user!.id,
    counts: { orders: orders.length, sales: sales.length, products: products.length, constructionRequirements: projects.length },
    activity: logs.filter((l) => l.actorId === u.id || ids.has(l.entityId)).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).slice(0, 60)
      .map((l) => ({ id: l.id, at: l.createdAt, action: l.action, entity: l.entity, entityId: l.entityId, by: l.actorId === u.id ? 'This account' : l.actorEmail ?? 'System', details: l.details })),
  });
}));

/**
 * Suspends or restores one capability. For a business owner, selling and construction quoting follow the existing
 * approval records (vendor status, construction profile) so there is a single source of truth and staff are covered too.
 */
r.post('/admin/accounts/:id/capabilities', manage, ah(async (req, res) => {
  const { capability, action, reason } = parse(z.object({ capability: z.enum(CAPABILITIES), action: z.enum(['SUSPEND', 'RESTORE']), reason: z.string().trim().max(500).default('') }), req.body);
  const suspend = action === 'SUSPEND';
  const target = await db().get<User>('users', req.params.id);
  if (!target) throw notFound('Account not found');
  if (target.id === req.user!.id) throw badRequest('You cannot change your own capabilities.');
  if (!canSuspend(target)) throw forbidden('Administrator accounts are managed through roles, not capabilities.');
  if (suspend && reason.length < 5) throw new HttpError(422, 'Give a reason (at least 5 characters). The person will see it.', { fieldErrors: { reason: ['Give a reason'] } });

  const a = await describeAccount(target);
  const owner = a.vendor && !a.staff ? a.vendor : null;
  const label = CAPABILITY_INFO[capability].label;
  if (owner && capability === 'SELLER' && ['VERIFIED', 'SUSPENDED'].includes(owner.status)) {
    if ((owner.status === 'SUSPENDED') === suspend) throw conflict(suspend ? 'Selling is already suspended.' : 'Selling is not suspended.');
    await db().update<Vendor>('vendors', owner.id, { status: suspend ? 'SUSPENDED' : 'VERIFIED', statusReason: suspend ? reason : '', updatedAt: nowIso() });
    await audit(req, 'vendor.status', 'vendors', owner.id, { from: owner.status, to: suspend ? 'SUSPENDED' : 'VERIFIED', reason });
  } else if (owner && capability === 'CONSTRUCTION_VENDOR' && a.profile && ['VERIFIED', 'SUSPENDED'].includes(a.profile.verification)) {
    if ((a.profile.verification === 'SUSPENDED') === suspend) throw conflict(suspend ? 'Construction quoting is already suspended.' : 'Construction quoting is not suspended.');
    await db().update<ConstructionProfile>('constructionProfiles', a.profile.id, { verification: suspend ? 'SUSPENDED' : 'VERIFIED', verificationNote: suspend ? reason : '', updatedAt: nowIso() });
    await audit(req, suspend ? 'construction.vendor_suspended' : 'construction.vendor_verified', 'constructionProfiles', a.profile.id, { vendorId: owner.id, note: reason });
  } else {
    if (Boolean(target.suspendedCapabilities?.[capability]) === suspend) throw conflict(suspend ? `${label} is already suspended.` : `${label} is not suspended.`);
    // Stored as null when restored, so a merge-style update clears it in every database.
    await db().update<User>('users', target.id, { suspendedCapabilities: { ...target.suspendedCapabilities, [capability]: suspend ? { reason, at: nowIso(), by: req.user!.id } : null }, updatedAt: nowIso() });
  }
  await audit(req, suspend ? 'capability.suspend' : 'capability.restore', 'users', target.id, { capability, reason });
  await notify([target.id], { event: `capability.${suspend ? 'suspended' : 'restored'}`, title: `${label}: ${suspend ? 'suspended' : 'restored'}`, body: suspend ? `${reason} Your existing orders and records are not affected.` : 'You can use it again.', link: '/account/profile', email: true });
  res.json({ capabilities: (await describeAccount((await db().get<User>('users', target.id))!)).capabilities });
}));

/** Everything waiting for a decision: seller applications and construction / professional approvals. */
r.get('/admin/applications', manage, ah(async (_req, res) => {
  const [vendors, profiles, documents] = await Promise.all([db().list<Vendor>('vendors'), db().list<ConstructionProfile>('constructionProfiles'), db().list<VendorDocument>('vendorDocuments')]);
  const byId = new Map(vendors.map((v) => [v.id, v]));
  const owner = new Map<string, User | null>();
  for (const v of vendors) if (!owner.has(v.ownerUserId)) owner.set(v.ownerUserId, await db().get<User>('users', v.ownerUserId));
  const who = (v?: Vendor) => { const u = v ? owner.get(v.ownerUserId) : null; return u ? { id: u.id, name: u.name, email: u.email } : null; };
  res.json({
    sellers: vendors.filter((v) => v.status !== 'DRAFT').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((v) => ({
      vendorId: v.id, businessName: v.businessName, status: applicationStatus(v), vendorStatus: v.status, reason: v.statusReason, updatedAt: v.updatedAt, owner: who(v), registrationNumber: v.registrationNumber, panVat: v.panVat, district: v.district, documents: documents.filter((d) => d.vendorId === v.id).map((d) => ({ id: d.id, type: d.type, fileId: d.fileId, fileName: d.fileName })),
    })),
    construction: profiles.filter((p) => p.services?.length).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => ({
      vendorId: p.vendorId, businessName: byId.get(p.vendorId)?.businessName ?? 'Business', sellerStatus: applicationStatus(byId.get(p.vendorId)), verification: p.verification, note: p.verificationNote, services: p.services, districts: p.serviceDistricts, headline: p.headline, updatedAt: p.updatedAt, owner: who(byId.get(p.vendorId)),
    })),
  });
}));

r.get('/admin/account-control', manage, ah(async (_req, res) => {
  const c = await loadControl(true);
  res.json({ control: c, roles: Object.fromEntries(MODULES.map((m) => [m, moduleRoles(m)])) });
}));

/** Same level of access as other platform switches: Super Admin. */
r.put('/admin/account-control', requirePerm('feature:manage'), ah(async (req, res) => {
  const input = parse(accountControlSchema, req.body) as AccountControl;
  for (const m of MODULES) {
    const allowed = moduleRoles(m);
    if (input.modules[m].blockedRoles.some((x) => !allowed.includes(x))) throw badRequest('That role does not use this module, or is always allowed.');
  }
  const before = currentControl();
  await db().set('settings', { id: CONTROL_DOC, ...input });
  const next = await loadControl(true);
  const changed = (Object.keys(input) as (keyof AccountControl)[]).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(next[k]));
  await audit(req, 'account.control_update', 'settings', CONTROL_DOC, {
    changed, modulesOff: MODULES.filter((m: ModuleKey) => !next.modules[m].enabled), buyerOff: next.buyerOff, sellerOff: next.sellerOff, recommendations: next.recommendations,
  });
  res.json({ control: next });
}));

export default r;
