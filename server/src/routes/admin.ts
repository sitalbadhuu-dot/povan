// Notifications, administration (users, roles, settings, audit) and reports/exports.
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, publicUser, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, notFound, nowIso, paginate, parse } from '../lib/core';
import { audit, getSettings, notify, sendSystemEmail, DEFAULT_SETTINGS } from '../lib/services';
import { emailServiceSchema, passwordSetSchema, roleAssignSchema, weightsSchema } from '../../../shared/schemas';
import { feeOn, round2 } from '../../../shared/calc';
import { addPlatformCommissionRule } from '../lib/finance';
import type { AuditLog, Bid, ErrorLog, Invoice, Notification, Order, Organization, PlatformSettings, Product, PurchaseOrder, Requirement, User, Vendor } from '../../../shared/types';
import { canViewRequirementAsBuyer, refreshStatus } from './procurementAccess';
import { savePassword } from './auth';
import { getTheme, saveTheme } from '../lib/theme';
import { THEME_IDS } from '../../../shared/theme';
import { checkEmail, drainOutbox, sendTestEmail } from '../lib/mailer';
import { emailConnected, emailView, removeEmail, saveEmail } from '../lib/mailSettings';
import { sendRows } from '../lib/exporter';
import { saveFailures } from '../lib/errorLog';
import { ORDER_STATUSES, type UserStatus } from '../../../shared/types';
import { config } from '../config';

const r = Router();

// ── Notifications ────────────────────────────────────────
r.get('/notifications', requireAuth, ah(async (req, res) => {
  const items = (await db().list<Notification>('notifications', { where: [['userId', '==', req.user!.id]] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ unread: items.filter((n) => !n.read).length, items: items.slice(0, Number(req.query.limit) || 50) });
}));
r.post('/notifications/:id/read', requireAuth, ah(async (req, res) => {
  const n = await db().get<Notification>('notifications', req.params.id);
  if (!n || n.userId !== req.user!.id) throw notFound();
  await db().update('notifications', n.id, { read: true });
  res.json({ ok: true });
}));
r.post('/notifications/read-all', requireAuth, ah(async (req, res) => {
  const items = await db().list<Notification>('notifications', { where: [['userId', '==', req.user!.id], ['read', '==', false]] });
  await db().transaction(async (tx) => { for (const n of items) tx.update('notifications', n.id, { read: true }); });
  res.json({ ok: true });
}));

// ── Users & roles ────────────────────────────────────────
r.get('/admin/users', requirePerm('user:manage'), ah(async (req, res) => {
  let items = await db().list<User>('users');
  const waiting = items.filter((u) => u.status === 'PENDING').length;
  if (req.query.status) items = items.filter((u) => u.status === req.query.status);
  if (req.query.q) { const q = String(req.query.q).toLowerCase(); items = items.filter((u) => u.email.includes(q) || u.name.toLowerCase().includes(q)); }
  if (req.query.role) items = items.filter((u) => u.roles.includes(req.query.role as never));
  // People waiting for a decision come first.
  items.sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || b.createdAt.localeCompare(a.createdAt));
  const page = paginate(items, req.query);
  res.json({ ...page, waiting, items: page.items.map(publicUser) });
}));

r.patch('/admin/users/:id/roles', requirePerm('user:manage'), ah(async (req, res) => {
  const { roles } = parse(roleAssignSchema, req.body);
  const target = await db().get<User>('users', req.params.id);
  if (!target) throw notFound('User not found');
  const actorSuper = req.user!.roles.includes('SUPER_ADMIN');
  if ((roles.includes('SUPER_ADMIN') || target.roles.includes('SUPER_ADMIN')) && !actorSuper) throw forbidden('Only a super admin can grant or change super admin access.');
  if (target.id === req.user!.id && !roles.includes('SUPER_ADMIN') && actorSuper) throw badRequest('You cannot remove your own super admin role.');
  const updated = await db().update<User>('users', target.id, { roles, tokenVersion: target.tokenVersion + (target.status === 'PENDING' ? 0 : 1), updatedAt: nowIso() });
  await audit(req, 'user.roles', 'users', target.id, { from: target.roles, to: roles });
  res.json(publicUser(updated));
}));

/** A super admin chooses a new password for someone else. The person is told by email, without the password. */
r.post('/admin/users/:id/password', requirePerm('user:manage'), ah(async (req, res) => {
  if (!req.user!.roles.includes('SUPER_ADMIN')) throw forbidden('Only a super admin can set passwords.');
  const { password } = parse(passwordSetSchema, req.body);
  const target = await db().get<User>('users', req.params.id);
  if (!target) throw notFound('User not found');
  if (target.id === req.user!.id) throw badRequest('Change your own password under Profile & settings.');
  await savePassword(target, password);
  await audit(req, 'user.password_set', 'users', target.id);
  await sendSystemEmail(target.email, { subject: 'Your password was changed', body: `Hello ${target.name},\n\nAn administrator set a new password for your account. Ask them for it, then choose your own under Profile & settings.`, button: { label: 'Choose my own password', url: `${config.appUrl}/forgot-password` }, note: 'If you did not expect this, contact support.' });
  res.json({ ok: true });
}));

/** What an admin may do next with an account in each state. */
const NEXT_STATUS: Record<UserStatus, UserStatus[]> = { PENDING: ['ACTIVE', 'REJECTED'], REJECTED: ['ACTIVE'], ACTIVE: ['SUSPENDED'], SUSPENDED: ['ACTIVE'] };

/** Approves or turns down a sign-up, suspends an account or brings it back. */
r.post('/admin/users/:id/status', requirePerm('user:manage'), ah(async (req, res) => {
  const { status, reason } = parse(z.object({ status: z.enum(['ACTIVE', 'REJECTED', 'SUSPENDED']), reason: z.string().trim().max(500).optional() }), req.body);
  const target = await db().get<User>('users', req.params.id);
  if (!target) throw notFound('User not found');
  if (target.id === req.user!.id) throw badRequest('You cannot change your own access.');
  if (target.roles.includes('SUPER_ADMIN') && !req.user!.roles.includes('SUPER_ADMIN')) throw forbidden();
  if (!NEXT_STATUS[target.status].includes(status)) throw conflict('This account was already updated. Refresh the list to see its current status.');
  // Suspension revokes every active session. A person waiting for approval stays signed in and sees the decision.
  const decision = target.status === 'PENDING' || target.status === 'REJECTED';
  const updated = await db().update<User>('users', target.id, { status, statusReason: status === 'ACTIVE' ? '' : reason ?? '', tokenVersion: target.tokenVersion + (decision ? 0 : 1), updatedAt: nowIso() });
  await audit(req, decision && status === 'ACTIVE' ? 'user.approved' : `user.${status.toLowerCase()}`, 'users', target.id, { from: target.status, reason });
  if (decision && status === 'ACTIVE') {
    await notify([target.id], { event: 'user.approved', title: 'Welcome! Your account is approved', body: 'You can now use the whole site.', link: '/dashboard' });
    await sendSystemEmail(target.email, { subject: 'Your account is approved', body: `Hello ${target.name},\n\nWelcome! Your account is approved and you can now use the whole site.`, button: { label: 'Sign in', url: `${config.appUrl}/login` } });
  } else if (decision) await sendSystemEmail(target.email, { subject: 'Your sign-up was not approved', body: `Hello ${target.name},\n\n${reason || 'We could not approve your account.'}`, note: 'Contact support if you think this is a mistake.' });
  res.json(publicUser(updated));
}));

// ── Settings ─────────────────────────────────────────────
r.get('/admin/settings', requirePerm('settings:manage', 'user:manage'), ah(async (_req, res) => res.json(await getSettings())));
r.put('/admin/settings', requirePerm('settings:manage'), ah(async (req, res) => {
  const input = parse(z.object({
    platformName: z.string().trim().min(2).max(60), tagline: z.string().trim().max(160), currency: z.string().trim().min(3).max(3),
    commissionPercent: z.coerce.number().min(0).max(50), defaultWeights: weightsSchema,
    shipping: z.object({ standard: z.coerce.number().min(0), express: z.coerce.number().min(0), freeOver: z.coerce.number().min(0) }),
    awardApprovalThreshold: z.coerce.number().min(0), closingSoonHours: z.coerce.number().int().min(1).max(240),
    paymentMethods: z.record(z.string(), z.object({ enabled: z.boolean() })).optional(),
    vatPercent: z.coerce.number().min(0).max(30).optional(),
    productApprovalRequired: z.boolean().optional(),
    returnWindowDays: z.coerce.number().int().min(0).max(60).optional(),
    fees: z.object({ listingFee: z.coerce.number().min(0), procurementServiceFeePercent: z.coerce.number().min(0).max(20), awardFeePercent: z.coerce.number().min(0).max(20), sellerSubscriptionMonthly: z.coerce.number().min(0), vendorSubscriptionMonthly: z.coerce.number().min(0) }).optional(),
    notifications: z.object({ email: z.boolean(), sms: z.boolean() }).optional(),
    support: z.object({ email: z.string().trim().email().or(z.literal('')), phone: z.string().trim().max(40), hours: z.string().trim().max(120) }).optional(),
    banners: z.array(z.object({ id: z.string().trim().min(1).max(40), title: z.string().trim().min(2).max(120), subtitle: z.string().trim().max(240), ctaLabel: z.string().trim().max(40), ctaLink: z.string().trim().regex(/^\/[\w\-/?=&]*$/, 'Banner links must be internal paths such as /shop'), tone: z.enum(['navy', 'blue', 'red']) })).max(8).optional(),
    policies: z.object({ terms: z.string().max(20000), privacy: z.string().max(20000), returns: z.string().max(20000) }).optional(),
    bankTransferDetails: z.string().trim().max(1000).optional(),
    onlinePaymentExpiryMinutes: z.coerce.number().int().min(15).max(1440).optional(),
  }), req.body);
  const cur = await getSettings();
  const paymentMethods = { ...cur.paymentMethods };
  for (const [k, v] of Object.entries(input.paymentMethods ?? {})) {
    const key = k as keyof PlatformSettings['paymentMethods'];
    if (!paymentMethods[key]) continue;
    // A method can only be enabled if its adapter is actually configured.
    if (v.enabled && !paymentMethods[key].configured) throw badRequest(`${paymentMethods[key].label} cannot be enabled until its gateway is configured.`);
    paymentMethods[key] = { ...paymentMethods[key], enabled: v.enabled };
  }
  const next = { ...DEFAULT_SETTINGS, ...cur, ...input, paymentMethods };
  await db().set('platformSettings', { id: 'platform', ...next });
  // The platform commission is versioned: a change applies to orders placed from now on only.
  if (input.commissionPercent !== cur.commissionPercent) await addPlatformCommissionRule(input.commissionPercent, req.user!.id, 'Changed in platform settings');
  await audit(req, 'settings.update', 'settings', 'platform', { changed: Object.keys(input) });
  res.json(next);
}));

/** Site-wide colour theme: everyone sees it, only a super admin can change it. */
r.put('/admin/theme', requireAuth, ah(async (req, res) => {
  if (!req.user!.roles.includes('SUPER_ADMIN')) throw forbidden('Only a super admin can change the site theme.');
  const { theme } = parse(z.object({ theme: z.enum(THEME_IDS) }), req.body);
  const before = await getTheme();
  await saveTheme(theme, req.user!.id, nowIso());
  if (theme !== before) await audit(req, 'settings.theme_update', 'settings', 'theme', { before, after: theme });
  res.json({ theme });
}));

/** The email service holds a secret key, so only a super admin may see or change it. The key itself is never sent back. */
const superOnly = ah(async (req, _res, next) => { if (!req.user!.roles.includes('SUPER_ADMIN')) throw forbidden('Only a super admin can manage the email service.'); next(); });
r.get('/admin/email', requireAuth, superOnly, ah(async (_req, res) => res.json(await emailView())));
r.put('/admin/email', requireAuth, superOnly, ah(async (req, res) => {
  const input = parse(emailServiceSchema, req.body);
  const { keyChanged } = await saveEmail(input, req.user!.id);
  await audit(req, 'settings.email_update', 'settings', 'email', { service: input.service, fromEmail: input.fromEmail, keyChanged });
  const problem = await checkEmail();
  if (!problem) drainOutbox().catch((e) => console.error('outbox drain failed', e));
  res.json({ ...(await emailView()), problem });
}));
r.delete('/admin/email', requireAuth, superOnly, ah(async (req, res) => {
  await removeEmail();
  await audit(req, 'settings.email_remove', 'settings', 'email');
  res.json(await emailView());
}));
r.post('/admin/email/test', requireAuth, superOnly, ah(async (req, res) => {
  const problem = await sendTestEmail(req.user!.email);
  await audit(req, 'settings.email_test', 'settings', 'email', { sent: !problem });
  if (problem) throw badRequest(problem);
  res.json({ sentTo: req.user!.email });
}));

r.get('/admin/outbox', requirePerm('settings:manage'), ah(async (_req, res) => {
  const items = (await db().list<{ id: string; status: string; channel: string; subject: string; error?: string; createdAt: string }>('outbox')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counts = items.reduce<Record<string, number>>((m, o) => { m[o.status] = (m[o.status] ?? 0) + 1; return m; }, {});
  res.json({ smtpConfigured: await emailConnected(), smsConfigured: false, counts, recent: items.slice(0, 30).map((o) => ({ id: o.id, status: o.status, channel: o.channel, subject: o.subject, error: o.error, createdAt: o.createdAt })) });
}));

r.get('/admin/audit-logs', requirePerm('audit:view'), ah(async (req, res) => {
  let items = await db().list<AuditLog>('auditLogs');
  if (req.query.entity) items = items.filter((a) => a.entity === req.query.entity);
  if (req.query.entityId) items = items.filter((a) => a.entityId === req.query.entityId);
  if (req.query.action) items = items.filter((a) => a.action.startsWith(String(req.query.action)));
  if (req.query.actor) items = items.filter((a) => (a.actorEmail ?? '').includes(String(req.query.actor)));
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(items, req.query));
}));

/** What went wrong lately, newest first. Super admins only: the technical details show how the server works inside. */
r.get('/admin/error-logs', requirePerm('settings:manage'), ah(async (req, res) => {
  await saveFailures();
  let items = await db().list<ErrorLog>('errorLogs');
  if (req.query.kind === 'server') items = items.filter((e) => e.status >= 500);
  if (req.query.kind === 'refused') items = items.filter((e) => e.status < 500);
  if (req.query.q) { const q = String(req.query.q).toLowerCase(); items = items.filter((e) => `${e.status} ${e.method} ${e.route} ${e.path ?? ''} ${e.message}`.toLowerCase().includes(q)); }
  items.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  const page = paginate(items, req.query);
  const people = new Map((await Promise.all([...new Set(page.items.flatMap((e) => e.userId ?? []))].map((id) => db().get<User>('users', id)))).flatMap((u) => (u ? [[u.id, u.email] as const] : [])));
  res.json({ ...page, items: page.items.map((e) => ({ ...e, userEmail: e.userId && people.get(e.userId) })) });
}));

r.post('/admin/broadcast', requirePerm('user:manage'), ah(async (req, res) => {
  const { title, body, role } = parse(z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(1000), role: z.string().optional() }), req.body);
  const users = (await db().list<User>('users')).filter((u) => !role || u.roles.includes(role as never));
  await notify(users.map((u) => u.id), { event: 'admin.broadcast', title, body });
  await audit(req, 'notification.broadcast', 'notifications', 'broadcast', { count: users.length, role });
  res.json({ sent: users.length });
}));

// ── Reports ──────────────────────────────────────────────
async function scopedProcurement(u: User) {
  const reqs: Requirement[] = [];
  for (const x of await db().list<Requirement>('requirements')) if (await canViewRequirementAsBuyer(u, x)) reqs.push(await refreshStatus(x));
  const ids = new Set(reqs.map((x) => x.id));
  const bids = (await db().list<Bid>('bids')).filter((b) => ids.has(b.requirementId) && !['DRAFT', 'WITHDRAWN'].includes(b.status));
  const pos = (await db().list<PurchaseOrder>('purchaseOrders')).filter((p) => ids.has(p.requirementId));
  return { reqs, bids, pos };
}

r.get('/reports/summary', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  const out: Record<string, unknown> = {};
  if (isAdmin(u) || can(u, 'finance:manage')) {
    const [orders, products, vendors, users, orgs] = await Promise.all([db().list<Order>('orders'), db().list<Product>('products'), db().list<Vendor>('vendors'), db().list<User>('users'), db().count('organizations')]);
    const live = orders.filter((o) => o.status !== 'CANCELLED');
    const settings = await getSettings();
    out.marketplace = {
      orders: orders.length, revenue: round2(live.reduce((s, o) => s + o.total, 0)), paid: round2(live.filter((o) => o.paymentStatus === 'PAID').reduce((s, o) => s + o.total, 0)),
      commission: round2(live.filter((o) => o.status === 'DELIVERED').reduce((s, o) => s + (o.commission ?? feeOn(o.subtotal - o.discount, settings.commissionPercent)), 0)),
      products: products.length, lowStock: products.filter((p) => p.stock > 0 && p.stock < 5).length, outOfStock: products.filter((p) => p.stock === 0).length,
      pendingProducts: products.filter((p) => p.status === 'PENDING_REVIEW').length, pendingPayments: (await db().list<{ status: string }>('payments')).filter((p) => p.status === 'PENDING').length, openTickets: (await db().list<{ status: string }>('tickets')).filter((t) => ['OPEN', 'IN_PROGRESS'].includes(t.status)).length, pendingOrgVerifications: (await db().list<Organization>('organizations')).filter((o) => o.verificationStatus === 'SUBMITTED').length,
      vendors: vendors.length, pendingVendors: vendors.filter((v) => ['SUBMITTED', 'UNDER_REVIEW'].includes(v.status)).length, users: users.length, pendingUsers: users.filter((x) => x.status === 'PENDING').length, organizations: orgs,
      byStatus: Object.fromEntries(ORDER_STATUSES.map((s) => [s, orders.filter((o) => o.status === s).length])),
      salesByDay: Object.entries(live.reduce<Record<string, number>>((m, o) => { const d = o.createdAt.slice(0, 10); m[d] = round2((m[d] ?? 0) + o.total); return m; }, {})).sort().slice(-14),
    };
  }
  const { reqs, bids, pos } = await scopedProcurement(u);
  if (reqs.length || can(u, 'requirement:create')) {
    const awarded = reqs.filter((x) => x.status === 'AWARDED');
    const spend = round2(pos.filter((p) => p.status !== 'CANCELLED').reduce((s, p) => s + p.total, 0));
    const savings = round2(awarded.reduce((s, x) => { const po = pos.find((p) => p.requirementId === x.id); return s + (po && x.estimatedBudget ? x.estimatedBudget - (po.total) : 0); }, 0));
    const cycle = awarded.map((x) => { const pub = x.publishedAt ? Date.parse(x.publishedAt) : Date.parse(x.createdAt); const aw = x.statusHistory.find((h) => h.status === 'AWARDED'); return aw ? (Date.parse(aw.at) - pub) / 86400000 : null; }).filter((d): d is number => d !== null);
    out.procurement = {
      requirements: reqs.length, open: reqs.filter((x) => ['OPEN_FOR_BIDDING', 'CLOSING_SOON', 'REOPENED', 'PUBLISHED'].includes(x.status)).length, underEvaluation: reqs.filter((x) => ['CLOSED', 'UNDER_EVALUATION', 'AWARD_PENDING_APPROVAL'].includes(x.status)).length,
      awarded: awarded.length, bidsReceived: bids.length, avgBids: reqs.length ? round2(bids.length / Math.max(1, reqs.filter((x) => x.publishedAt).length)) : 0,
      spend, savings, avgCycleDays: cycle.length ? round2(cycle.reduce((a, b) => a + b, 0) / cycle.length) : null,
      byStatus: Object.fromEntries([...new Set(reqs.map((x) => x.status))].map((s) => [s, reqs.filter((x) => x.status === s).length])),
    };
  }
  if (u.vendorId) {
    const myBids = await db().list<Bid>('bids', { where: [['vendorId', '==', u.vendorId]] });
    const myOrders = await db().list<Order>('orders', { where: [['vendorIds', 'array-contains', u.vendorId]] });
    const myPos = await db().list<PurchaseOrder>('purchaseOrders', { where: [['vendorId', '==', u.vendorId]] });
    const myProducts = await db().list<Product>('products', { where: [['vendorId', '==', u.vendorId]] });
    out.vendor = {
      bids: myBids.filter((b) => b.status !== 'DRAFT').length, lost: myBids.filter((b) => ['NOT_SELECTED', 'REJECTED'].includes(b.status)).length, shortlisted: myBids.filter((b) => b.status === 'SHORTLISTED').length, drafts: myBids.filter((b) => b.status === 'DRAFT').length, won: myBids.filter((b) => b.status === 'AWARDED').length,
      winRate: myBids.filter((b) => ['AWARDED', 'NOT_SELECTED', 'REJECTED'].includes(b.status)).length ? round2(myBids.filter((b) => b.status === 'AWARDED').length / myBids.filter((b) => ['AWARDED', 'NOT_SELECTED', 'REJECTED'].includes(b.status)).length * 100) : null,
      orders: myOrders.length, openOrders: myOrders.filter((o) => ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED'].includes(o.status)).length, sales: round2(myOrders.filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + o.total, 0)),
      purchaseOrders: myPos.length, poValue: round2(myPos.filter((p) => p.status !== 'CANCELLED').reduce((s, p) => s + p.total, 0)), products: myProducts.length, pendingReview: myProducts.filter((p) => p.status === 'PENDING_REVIEW').length, unansweredQuestions: (await db().list<{ vendorId: string; answer?: string }>('productQuestions', { where: [['vendorId', '==', u.vendorId]] })).filter((q) => !q.answer).length, lowStock: myProducts.filter((p) => p.stock < 5).length,
    };
  }
  if (u.organizationId) {
    const org = await db().get<Organization>('organizations', u.organizationId);
    if (org) out.organization = { name: org.name, departments: org.departments.map((d) => ({ ...d, utilization: d.budget ? round2(d.spent / d.budget * 100) : 0 })) };
  }
  res.json(out);
}));

type Row = Record<string, string | number | null | undefined>;
async function reportRows(type: string, u: User): Promise<Row[]> {
  const admin = isAdmin(u) || can(u, 'finance:manage');
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  switch (type) {
    case 'sales':
    case 'orders': {
      if (!admin) throw forbidden();
      return (await db().list<Order>('orders')).map((o) => ({ order: o.orderNumber, date: o.createdAt.slice(0, 10), vendor: vendors.get(o.vendorIds[0])?.businessName, status: o.status, payment: o.paymentMethod, paymentStatus: o.paymentStatus, subtotal: o.subtotal, discount: o.discount, tax: o.tax, shipping: o.shipping, total: o.total }));
    }
    case 'inventory': {
      const products = await db().list<Product>('products');
      const mine = admin ? products : products.filter((p) => p.vendorId === u.vendorId);
      if (!admin && !u.vendorId) throw forbidden();
      return mine.map((p) => ({ sku: p.sku, product: p.name, vendor: vendors.get(p.vendorId)?.businessName, price: p.price, stock: p.stock, sold: p.soldCount, status: p.status, rating: p.rating }));
    }
    case 'vendors': {
      if (!admin) throw forbidden();
      const bids = await db().list<Bid>('bids');
      return [...vendors.values()].map((v) => ({ vendor: v.businessName, status: v.status, country: v.country, rating: v.rating, years: v.yearsInBusiness, bids: bids.filter((b) => b.vendorId === v.id && b.status !== 'DRAFT').length, won: bids.filter((b) => b.vendorId === v.id && b.status === 'AWARDED').length, completedContracts: v.completedContracts }));
    }
    case 'requirements':
    case 'procurement': {
      const { reqs, bids, pos } = await scopedProcurement(u);
      return reqs.map((x) => { const po = pos.find((p) => p.requirementId === x.id); const rb = bids.filter((b) => b.requirementId === x.id); return { reference: x.reference, title: x.title, method: x.method, status: x.status, quantity: x.quantity, estimatedBudget: x.estimatedBudget, bids: rb.length, lowestBid: rb.length ? Math.min(...rb.map((b) => b.pricing.total)) : null, awardedVendor: x.awardedVendorId ? vendors.get(x.awardedVendorId)?.businessName : null, poNumber: po?.poNumber, awardedValue: po?.total ?? null, savings: po && x.estimatedBudget ? round2(x.estimatedBudget - po.total) : null, poStatus: po?.status }; });
    }
    case 'invoices': {
      const invoices = await db().list<Invoice>('invoices');
      const visible = admin ? invoices : invoices.filter((i) => i.vendorId === u.vendorId || i.ownerUserId === u.id || (i.organizationId && i.organizationId === u.organizationId && can(u, 'finance:manage')));
      return visible.map((i) => ({ invoice: i.invoiceNumber, vendor: vendors.get(i.vendorId ?? '')?.businessName, amount: i.amount, paid: i.paidAmount, outstanding: round2(i.amount - i.paidAmount), status: i.status, due: i.dueDate.slice(0, 10) }));
    }
    default:
      throw notFound('Unknown report');
  }
}

r.get('/reports/:type', requirePerm('report:view', 'requirement:create', 'vendor:bid', 'finance:manage', 'product:manage_own'), ah(async (req, res) => {
  const format = String(req.query.format ?? 'json');
  const rows = await reportRows(req.params.type, req.user!);
  await audit(req, 'report.export', 'reports', req.params.type, { format, rows: rows.length });
  await sendRows(res, format, `${req.params.type}-report`, `${req.params.type[0].toUpperCase()}${req.params.type.slice(1)} report`, rows);
}));

export default r;
