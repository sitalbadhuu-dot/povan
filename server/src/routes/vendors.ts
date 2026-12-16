import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, notFound, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, notify, usersWithRole } from '../lib/services';
import { publicVendor } from './catalog';
import { vendorSchema } from '../../../shared/schemas';
import type { StoredFile, User, Vendor, VendorDocument, VendorStatus } from '../../../shared/types';

const r = Router();
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60);
const mask = (acct: string) => `••••${acct.slice(-4)}`;

r.get('/vendors/me', requireAuth, ah(async (req, res) => {
  if (!req.user!.vendorId) return res.json({ vendor: null, documents: [] });
  const vendor = await db().get<Vendor>('vendors', req.user!.vendorId);
  const documents = await db().list<VendorDocument>('vendorDocuments', { where: [['vendorId', '==', req.user!.vendorId]] });
  res.json({ vendor, documents });
}));

r.post('/vendors', requirePerm('vendor:register'), ah(async (req, res) => {
  if (req.user!.vendorId) throw conflict('You already have a vendor profile.');
  if (req.user!.suspendedCapabilities?.SELLER) throw forbidden('Selling is suspended on your account. Contact support.');
  const { bankDetails, ...input } = parse(vendorSchema, req.body);
  const dup = await db().list<Vendor>('vendors', { where: [['registrationNumber', '==', input.registrationNumber]], limit: 1 });
  if (dup.length) throw conflict('A vendor with this registration number already exists.');
  const vendor: Vendor = stamp({
    id: newId('v_'), ownerUserId: req.user!.id, ...input, status: 'DRAFT' as VendorStatus, rating: 0, ratingCount: 0, completedContracts: 0,
    slug: `${slugify(input.businessName)}-${newId().slice(0, 4)}`,
    bankDetails: bankDetails ? { bankName: bankDetails.bankName, accountName: bankDetails.accountName, accountNumberMasked: mask(bankDetails.accountNumber) } : undefined,
  }, req.user!.id);
  await db().set('vendors', vendor);
  const roles = req.user!.roles.includes('VENDOR') ? req.user!.roles : [...req.user!.roles, 'VENDOR' as const];
  await db().update<User>('users', req.user!.id, { vendorId: vendor.id, roles });
  await audit(req, 'vendor.create', 'vendors', vendor.id);
  res.status(201).json(vendor);
}));

// ── Seller staff: the vendor owner can let other registered users manage listings, orders and quotations ──
async function ownedVendor(req: Express.Request) {
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  if (!vendor) throw notFound('Vendor profile not found');
  if (vendor.ownerUserId !== req.user!.id) throw forbidden('Only the vendor owner can manage staff.');
  return vendor;
}

r.get('/vendors/me/staff', requireAuth, ah(async (req, res) => {
  const vendor = await ownedVendor(req);
  const staff = (await db().list<User>('users', { where: [['vendorId', '==', vendor.id]] })).filter((u) => u.id !== vendor.ownerUserId);
  res.json(staff.map((u) => ({ id: u.id, name: u.name, email: u.email, roles: u.roles, status: u.status })));
}));

r.post('/vendors/me/staff', requireAuth, ah(async (req, res) => {
  const vendor = await ownedVendor(req);
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  if (!user) throw badRequest('No account uses this email. Ask them to register first, then add them.');
  if (user.id === req.user!.id) throw badRequest('You are already the owner.');
  if (user.vendorId) throw conflict(user.vendorId === vendor.id ? 'Already on your team.' : 'This user belongs to another vendor.');
  if (user.organizationId) throw conflict('Organization buyer accounts cannot be seller staff (conflict of interest).');
  if (user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'SUPPORT_STAFF', 'FINANCE_OFFICER'].includes(r))) throw conflict('Platform staff accounts cannot be seller staff.');
  await db().update<User>('users', user.id, { vendorId: vendor.id, roles: [...new Set([...user.roles, 'VENDOR_STAFF' as const])], updatedAt: nowIso() });
  await audit(req, 'vendor.staff_add', 'vendors', vendor.id, { userId: user.id });
  await notify([user.id], { event: 'vendor.staff_added', title: `You were added to ${vendor.businessName}`, body: 'You can now manage its listings, orders and quotations from the vendor dashboard.', link: '/vendor', email: true });
  res.status(201).json({ ok: true });
}));

r.delete('/vendors/me/staff/:userId', requireAuth, ah(async (req, res) => {
  const vendor = await ownedVendor(req);
  const user = await db().get<User>('users', req.params.userId);
  if (!user || user.vendorId !== vendor.id || user.id === vendor.ownerUserId) throw notFound('Staff member not found');
  // Bumping tokenVersion signs them out so the removal takes effect immediately.
  await db().update<User>('users', user.id, { vendorId: null as unknown as undefined, roles: user.roles.filter((r) => r !== 'VENDOR_STAFF'), tokenVersion: user.tokenVersion + 1, updatedAt: nowIso() });
  await audit(req, 'vendor.staff_remove', 'vendors', vendor.id, { userId: user.id });
  res.json({ ok: true });
}));

r.put('/vendors/me', requireAuth, ah(async (req, res) => {
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  if (!vendor) throw notFound('Vendor profile not found');
  if (vendor.ownerUserId !== req.user!.id) throw forbidden('Only the vendor owner can edit the business profile.');
  const { bankDetails, ...input } = parse(vendorSchema, req.body);
  let patch: Partial<Vendor>;
  if (['DRAFT', 'REJECTED', 'DOCUMENTS_REQUESTED'].includes(vendor.status)) {
    patch = { ...input, ...(bankDetails ? { bankDetails: { bankName: bankDetails.bankName, accountName: bankDetails.accountName, accountNumberMasked: mask(bankDetails.accountNumber) } } : {}) };
  } else {
    // Verified identity fields are frozen; only commercial profile fields may change.
    patch = { categories: input.categories, brands: input.brands, serviceAreas: input.serviceAreas, description: input.description, phone: input.phone, address: input.address, province: input.province, district: input.district, municipality: input.municipality };
  }
  const updated = await db().update<Vendor>('vendors', vendor.id, { ...patch, updatedAt: nowIso() });
  await audit(req, 'vendor.update', 'vendors', vendor.id, { fields: Object.keys(patch) });
  res.json(updated);
}));

/** Day-to-day seller settings that need no verification. Owner and staff may change them. */
r.patch('/vendors/me/settings', requireAuth, ah(async (req, res) => {
  const { lowStockAt } = parse(z.object({ lowStockAt: z.coerce.number().int().min(0).max(100_000) }), req.body);
  if (!req.user!.vendorId || !can(req.user, 'product:manage_own')) throw forbidden();
  const updated = await db().update<Vendor>('vendors', req.user!.vendorId, { lowStockAt, updatedAt: nowIso() });
  await audit(req, 'vendor.settings', 'vendors', updated.id, { lowStockAt });
  res.json({ lowStockAt: updated.lowStockAt });
}));

r.post('/vendors/me/documents', requireAuth, ah(async (req, res) => {
  const { type, fileId } = parse(z.object({ type: z.string().trim().min(2).max(80), fileId: z.string().min(1).max(60) }), req.body);
  const vendorId = req.user!.vendorId;
  if (!vendorId) throw badRequest('Create your vendor profile first.');
  const file = await db().get<StoredFile>('files', fileId);
  if (!file || file.ownerUserId !== req.user!.id) throw badRequest('Upload the file first.');
  await db().update('files', fileId, { scope: { kind: 'VENDOR', vendorId } });
  const doc: VendorDocument = stamp({ id: newId('vd_'), vendorId, type, fileId, fileName: file.fileName }, req.user!.id);
  await db().set('vendorDocuments', doc);
  await audit(req, 'vendor.document_add', 'vendors', vendorId, { type });
  res.status(201).json(doc);
}));

r.post('/vendors/me/submit', requireAuth, ah(async (req, res) => {
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  if (!vendor) throw notFound('Vendor profile not found');
  if (!['DRAFT', 'REJECTED', 'DOCUMENTS_REQUESTED'].includes(vendor.status)) throw badRequest(`Your profile is already ${vendor.status.toLowerCase().replace('_', ' ')}.`);
  if (vendor.ownerUserId !== req.user!.id) throw forbidden('Only the vendor owner can submit the application.');
  if (req.user!.suspendedCapabilities?.SELLER) throw forbidden('Selling is suspended on your account. Contact support.');
  if (!req.user!.emailVerified) throw badRequest('Verify your email address before submitting for verification.');
  const docs = await db().list<VendorDocument>('vendorDocuments', { where: [['vendorId', '==', vendor.id]] });
  if (!docs.length) throw badRequest('Upload at least your business registration document.');
  const updated = await db().update<Vendor>('vendors', vendor.id, { status: 'SUBMITTED', statusReason: undefined, updatedAt: nowIso() });
  const admins = [...(await usersWithRole('ADMIN')), ...(await usersWithRole('SUPER_ADMIN'))];
  await notify(admins.map((a) => a.id), { event: 'vendor.submitted', title: 'Vendor awaiting verification', body: `${vendor.businessName} submitted their documents.`, link: '/admin/vendors' });
  await audit(req, 'vendor.submit', 'vendors', vendor.id);
  res.json(updated);
}));

/** Public directory of verified suppliers (public fields only): the Find Suppliers page and vendor invitations. */
r.get('/vendors/directory', ah(async (req, res) => {
  let items = (await db().list<Vendor>('vendors', { where: [['status', '==', 'VERIFIED']] }));
  const q = req.query as Record<string, string | undefined>;
  if (q.category) items = items.filter((v) => v.categories.includes(q.category!));
  if (q.type) items = items.filter((v) => v.vendorType === q.type);
  if (q.location) { const l = q.location.toLowerCase(); items = items.filter((v) => v.serviceAreas.some((a) => a.toLowerCase() === 'nationwide' || a.toLowerCase().includes(l)) || (v.district ?? '').toLowerCase() === l); }
  if (q.q) { const s = q.q.toLowerCase(); items = items.filter((v) => `${v.businessName} ${v.brands.join(' ')} ${v.description ?? ''}`.toLowerCase().includes(s)); }
  items.sort((a, b) => b.rating - a.rating || b.completedContracts - a.completedContracts);
  res.json(items.map(publicVendor));
}));

// ── Admin ────────────────────────────────────────────────
r.get('/vendors', requirePerm('vendor:verify'), ah(async (req, res) => {
  let items = await db().list<Vendor>('vendors');
  // One status, or several separated by commas ("SUBMITTED,UNDER_REVIEW").
  const wanted = String(req.query.status ?? '').split(',').filter(Boolean);
  if (wanted.length) items = items.filter((v) => wanted.includes(v.status));
  if (req.query.q) items = items.filter((v) => v.businessName.toLowerCase().includes(String(req.query.q).toLowerCase()));
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const page = paginate(items, req.query);
  // Drafts cannot be submitted until the owner verifies their email: show the reviewer why a draft is stuck.
  const owners = await Promise.all(page.items.map((v) => db().get<User>('users', v.ownerUserId)));
  res.json({ ...page, items: page.items.map((v, i) => ({ ...v, ownerEmailVerified: Boolean(owners[i]?.emailVerified) })) });
}));

r.get('/vendors/:id', requireAuth, ah(async (req, res) => {
  const v = await db().get<Vendor>('vendors', req.params.id);
  if (!v) throw notFound('Vendor not found');
  if (!isAdmin(req.user) && req.user!.vendorId !== v.id) return res.json({ vendor: publicVendor(v), documents: [] });
  const documents = await db().list<VendorDocument>('vendorDocuments', { where: [['vendorId', '==', v.id]] });
  res.json({ vendor: v, documents });
}));

const VENDOR_FLOW: Record<VendorStatus, VendorStatus[]> = {
  DRAFT: [], SUBMITTED: ['UNDER_REVIEW', 'DOCUMENTS_REQUESTED', 'VERIFIED', 'REJECTED'], UNDER_REVIEW: ['DOCUMENTS_REQUESTED', 'VERIFIED', 'REJECTED'],
  DOCUMENTS_REQUESTED: ['UNDER_REVIEW', 'REJECTED'], VERIFIED: ['SUSPENDED'], REJECTED: [], SUSPENDED: ['VERIFIED'],
};

r.post('/vendors/:id/status', requirePerm('vendor:verify'), ah(async (req, res) => {
  const { status, reason } = parse(z.object({ status: z.enum(['UNDER_REVIEW', 'DOCUMENTS_REQUESTED', 'VERIFIED', 'REJECTED', 'SUSPENDED']), reason: z.string().trim().max(1000).optional() }), req.body);
  const v = await db().get<Vendor>('vendors', req.params.id);
  if (!v) throw notFound('Vendor not found');
  if (!VENDOR_FLOW[v.status].includes(status)) throw badRequest(`Cannot move a ${v.status} vendor to ${status}.`);
  if (['REJECTED', 'SUSPENDED', 'DOCUMENTS_REQUESTED'].includes(status) && !reason) throw badRequest(status === 'DOCUMENTS_REQUESTED' ? 'List the documents the vendor must provide.' : 'Give a reason so the vendor knows what to fix.');
  const updated = await db().update<Vendor>('vendors', v.id, { status, statusReason: reason, updatedAt: nowIso() });
  await notify([v.ownerUserId], { event: `vendor.${status.toLowerCase()}`, title: `Vendor status: ${status.replace('_', ' ').toLowerCase()}`, body: reason ?? (status === 'VERIFIED' ? 'You can now list products and bid on procurement requirements.' : 'Your application is being reviewed.'), link: '/vendor/profile', email: true });
  await audit(req, 'vendor.status', 'vendors', v.id, { from: v.status, to: status, reason });
  res.json(updated);
}));

export default r;
