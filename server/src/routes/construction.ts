// Simple construction marketplace: landing content, customer requirements, vendor quotations, selection,
// vendor confirmation and contact reveal, plus admin management. Every privacy rule is enforced here:
// vendors receive a vendor-safe view that never contains the customer's identity or exact address until the
// customer has selected their quotation and they have confirmed it.
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { db } from '../db';
import { isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { suspendedServiceGroups } from '../../../shared/accounts';
import { ah, badRequest, conflict, forbidden, HttpError, newId, nextRef, notFound, now, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, notify, usersWithRole } from '../lib/services';
import { assertFeature, requireFeature, featureAccess } from '../lib/features';
import {
  SETTINGS_DOC, approvedVendorOf, deadlinePassed, getConstructionSettings, profileOf, quoteOf, servesNeed, vendorMaySee, vendorUserIds, type ApprovedVendor,
} from '../lib/constructionMarket';
import { ROOT_FEATURE } from '../../../shared/features';
import {
  CONSTRUCTION_IMAGE_MAX_BYTES, CONSTRUCTION_IMAGE_TYPES, FILTER_NEEDS, GROUP_KIND, NEED_LABELS, VENDOR_FILTERS,
  constructionQuoteSchema, constructionRequirementSchema, constructionSettingsSchema, quoteTotal, vendorProfileSchema,
  type ConstructionAward, type ConstructionMessage, type ConstructionPrivateDetails, type ConstructionQuote, type ConstructionRequirement,
  type ConstructionRequirementInput, type ConstructionSiteSettings, type QuoteFigures, type VendorFilter,
} from '../../../shared/constructionMarket';
import type { ConstructionProfile } from '../../../shared/construction';
import type { StoredFile, User, Vendor } from '../../../shared/types';

const r = Router();
const F = {
  root: ROOT_FEATURE,
  posting: 'construction.requirementPosting',
  quoting: 'construction.vendorBidding',
  revisions: 'construction.bidRevisions',
  reveal: 'construction.contactReveal',
};
const MAX_OPEN_PER_CUSTOMER = 30;
const fileUrl = (id?: string) => (id ? `/api/files/${id}` : undefined);

// ───────────────────────── Helpers ─────────────────────────

/** Phone numbers and emails typed into public text would bypass the contact protection. */
const PHONE_IN_TEXT = /(?:\+?977[\s-]?)?9[678]\d[\s-]?\d{3}[\s-]?\d{4}/;
const EMAIL_IN_TEXT = /[\w.+-]+@[\w-]+\.[\w.]+/;
function assertNoContactDetails(fields: Record<string, string | undefined>, message: string) {
  for (const [field, value] of Object.entries(fields)) {
    if (value && (PHONE_IN_TEXT.test(value) || EMAIL_IN_TEXT.test(value))) throw new HttpError(422, message, { fieldErrors: { [field]: [message] } });
  }
}
const CONTACT_IN_REQUIREMENT = 'Please remove phone numbers and email addresses. Your contact details are shared automatically, and only after you choose a vendor.';
const CONTACT_IN_MESSAGE = 'Please keep phone numbers and email addresses out of messages. Contact details are shared after the quotation is selected and confirmed.';

async function loadRequirement(id: string) {
  const req = await db().get<ConstructionRequirement>('constructionRequirements', id);
  if (!req) throw notFound('Requirement not found');
  return req;
}
async function loadQuote(id: string) {
  const q = await db().get<ConstructionQuote>('constructionQuotes', id);
  if (!q) throw notFound('Quotation not found');
  return q;
}

async function requireApprovedVendor(req: Request): Promise<ApprovedVendor> {
  const av = await approvedVendorOf(req.user);
  if (av) return av;
  if (!req.user?.vendorId) throw forbidden('Only approved construction vendors can do this. Register as a vendor first.');
  throw forbidden('Your business is not approved for construction requirements yet. Complete your construction profile and wait for admin approval.');
}

/** Requirement fields a vendor may read. No customer id, name, phone, email or exact address. */
function vendorView(r: ConstructionRequirement) {
  return {
    id: r.id, ref: r.ref, needType: r.needType, title: r.title, category: r.category, description: r.description, quantity: r.quantity, unit: r.unit,
    budget: r.budget, requiredDate: r.requiredDate, location: r.location, needsDelivery: r.needsDelivery,
    attachments: r.attachmentFileIds.map((id) => ({ id, url: fileUrl(id) })), quoteDeadline: r.quoteDeadline, status: r.status, createdAt: r.createdAt,
    quoteCount: r.quoteCount,
  };
}

async function vendorPublic(vendorId: string, profile?: ConstructionProfile | null) {
  const v = await db().get<Vendor>('vendors', vendorId);
  const p = profile === undefined ? await profileOf(vendorId) : profile;
  if (!v) return null;
  return {
    id: v.id, businessName: v.businessName, slug: v.slug, verified: v.status === 'VERIFIED' && p?.verification === 'VERIFIED', rating: v.rating, ratingCount: v.ratingCount,
    district: v.district, experienceYears: p?.experienceYears ?? v.yearsInBusiness, completedContracts: v.completedContracts, headline: p?.headline, services: p?.services ?? [],
  };
}

async function attachFiles(user: User, ids: string[], existing: string[] = []) {
  const unique = [...new Set(ids)];
  for (const id of unique) {
    if (existing.includes(id)) continue;
    const f = await db().get<StoredFile>('files', id);
    if (!f || f.ownerUserId !== user.id) throw badRequest('One of the attached files was not found. Upload it again.');
    if (f.scope.kind !== 'PRIVATE') throw badRequest('One of the attached files is already used elsewhere. Upload it again.');
  }
  return unique;
}

const termsHash = (q: ConstructionQuote) =>
  crypto.createHash('sha256').update(JSON.stringify({ id: q.id, offering: q.offering, unitPrice: q.unitPrice, quantity: q.quantity, unit: q.unit, deliveryCharge: q.deliveryCharge, labourCharge: q.labourCharge, additionalCosts: q.additionalCosts, total: q.total, completionTime: q.completionTime, conditions: q.conditions, validUntil: q.validUntil })).digest('hex');

async function settingsView(s: ConstructionSiteSettings) {
  return {
    ...s,
    banner: { ...s.banner, desktopImageUrl: fileUrl(s.banner.desktopImageFileId), mobileImageUrl: fileUrl(s.banner.mobileImageFileId) },
    categories: [...s.categories].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => ({ ...c, imageUrl: fileUrl(c.imageFileId) })),
  };
}

async function assertImage(fileId: string | undefined, label: string) {
  if (!fileId) return;
  const f = await db().get<StoredFile>('files', fileId);
  if (!f) throw badRequest(`The ${label} was not found. Upload it again.`);
  if (f.scope.kind !== 'PUBLIC') throw badRequest(`Upload the ${label} as a public image.`);
  if (!CONSTRUCTION_IMAGE_TYPES.includes(f.mimeType)) throw badRequest(`The ${label} must be a PNG, JPEG or WEBP image.`);
  if (f.size > CONSTRUCTION_IMAGE_MAX_BYTES) throw badRequest(`The ${label} must be ${CONSTRUCTION_IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller.`);
}

// ───────────────────────── Public ─────────────────────────

/** Whether the header shows the Construction tab for this visitor, and where. */
r.get('/construction/nav', ah(async (req, res) => {
  const s = await getConstructionSettings();
  const a = await featureAccess(req.user, F.root);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ show: s.nav.enabled && a.available && a.nav, label: s.nav.label, position: s.nav.position });
}));

r.get('/construction/home', requireFeature(F.root, 'read'), ah(async (req, res) => {
  const s = await getConstructionSettings();
  const view = await settingsView(s);
  const featured = (await Promise.all(s.featuredVendorIds.map(async (id) => {
    const p = await profileOf(id);
    return p?.verification === 'VERIFIED' ? vendorPublic(id, p) : null;
  }))).filter((v) => v?.verified);
  const [posting, quoting] = await Promise.all([featureAccess(req.user, F.posting), featureAccess(req.user, F.quoting)]);
  res.json({
    banner: view.banner, categories: view.categories.filter((c) => c.visible), featured,
    postingAvailable: posting.available, quotingAvailable: quoting.available,
  });
}));

r.get('/construction/vendors', requireFeature(F.root, 'read'), ah(async (req, res) => {
  const service = String(req.query.service ?? '');
  const district = String(req.query.district ?? '');
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const s = await getConstructionSettings();
  const profiles = (await db().list<ConstructionProfile>('constructionProfiles')).filter((p) => p.verification === 'VERIFIED' && p.services?.length);
  const out = [];
  for (const p of profiles) {
    if (service && !p.services!.includes(service as never)) continue;
    if (district && !p.serviceDistricts.includes(district)) continue;
    const v = await vendorPublic(p.vendorId, p);
    if (!v?.verified) continue;
    if (q && !`${v.businessName} ${p.headline}`.toLowerCase().includes(q)) continue;
    out.push({ ...v, serviceDistricts: p.serviceDistricts, featured: s.featuredVendorIds.includes(p.vendorId) });
  }
  out.sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating || a.businessName.localeCompare(b.businessName));
  res.json(out);
}));

// ───────────────────────── Customer: requirements ─────────────────────────

function requirementDoc(input: ConstructionRequirementInput) {
  return {
    needType: input.needType, title: input.title, category: input.category, description: input.description,
    quantity: input.quantity, unit: input.quantity !== undefined ? input.unit : undefined, budget: input.budget, requiredDate: input.requiredDate,
    location: input.location, needsDelivery: input.needsDelivery,
  };
}
function privateDoc(input: ConstructionRequirementInput) {
  return {
    contactName: input.contactName, phone: input.phone, email: input.email ?? '', preferredContact: input.preferredContact,
    siteAddress: input.siteAddress ?? '', deliveryAddress: input.needsDelivery ? input.deliveryAddress ?? '' : '',
  };
}

/** Vendors whose services match, notified about a new requirement (in-app; email is queued for the outbox). */
async function notifyMatchingVendors(reqmt: ConstructionRequirement) {
  const profiles = (await db().list<ConstructionProfile>('constructionProfiles')).filter((p) => p.verification === 'VERIFIED' && servesNeed(p, reqmt));
  const ids: string[] = [];
  for (const p of profiles) {
    const v = await db().get<Vendor>('vendors', p.vendorId);
    if (v?.status !== 'VERIFIED') continue;
    const owner = await db().get<User>('users', v.ownerUserId);
    const blocked = suspendedServiceGroups(owner?.suspendedCapabilities);
    if (blocked.length && !servesNeed({ ...p, services: p.services?.filter((g) => !blocked.includes(g)) }, reqmt)) continue;
    const users = await vendorUserIds(p.vendorId);
    // One account can both post and quote, but never on the same requirement.
    if (!users.includes(reqmt.customerUserId)) ids.push(...users);
  }
  if (ids.length) await notify(ids, { event: 'construction.requirement_new', title: `New construction requirement: ${reqmt.title}`, body: `${NEED_LABELS[reqmt.needType].label} in ${reqmt.location.district}. Open it to send a quotation.`, link: `/vendor/construction/${reqmt.id}` });
}

r.post('/construction/requirements', requirePerm('construction:post'), requireFeature(F.posting), ah(async (req, res) => {
  const user = req.user!;
  const input = parse(constructionRequirementSchema, req.body);
  assertNoContactDetails({ title: input.title, description: input.description, category: input.category }, CONTACT_IN_REQUIREMENT);
  const mine = await db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', user.id]] });
  if (mine.filter((m) => ['OPEN', 'VENDOR_CONFIRMING'].includes(m.status)).length >= MAX_OPEN_PER_CUSTOMER) throw conflict(`You already have ${MAX_OPEN_PER_CUSTOMER} open requirements. Close some before posting more.`);
  const files = await attachFiles(user, input.attachmentFileIds);
  const s = await getConstructionSettings();
  const id = newId('cr_');
  const reqmt = await db().transaction(async (tx) => {
    const ref = await nextRef(tx, 'CR', 'CR');
    const doc: ConstructionRequirement = stamp({
      id, ref, customerUserId: user.id, ...requirementDoc(input), attachmentFileIds: files,
      quoteDeadline: s.quoteDays > 0 ? new Date(now().getTime() + s.quoteDays * 86400_000).toISOString() : undefined,
      status: 'OPEN' as const, quoteCount: 0, reports: [],
    }, user.id);
    tx.set('constructionRequirements', doc);
    tx.set('constructionPrivate', stamp({ id, requirementId: id, customerUserId: user.id, ...privateDoc(input) }) as ConstructionPrivateDetails);
    for (const f of files) tx.update('files', f, { scope: { kind: 'CONSTRUCTION', requirementId: id } });
    return doc;
  });
  await audit(req, 'construction.requirement_create', 'constructionRequirements', id, { ref: reqmt.ref, needType: reqmt.needType });
  await notifyMatchingVendors(reqmt);
  res.status(201).json({ id, ref: reqmt.ref, status: reqmt.status });
}));

r.get('/construction/my-requirements', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const list = (await db().list<ConstructionRequirement>('constructionRequirements', { where: [['customerUserId', '==', req.user!.id]] }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(list.map((x) => ({ id: x.id, ref: x.ref, title: x.title, needType: x.needType, category: x.category, status: x.status, quoteCount: x.quoteCount, createdAt: x.createdAt, quoteDeadline: x.quoteDeadline, location: x.location })));
}));

/** One requirement, shaped for the caller: the customer and admins see everything; vendors see the vendor-safe view. */
r.get('/construction/requirements/:id', requireAuth, ah(async (req, res) => {
  const user = req.user!;
  const reqmt = await loadRequirement(req.params.id);
  const admin = isAdmin(user);
  if (reqmt.customerUserId === user.id || admin) {
    await assertFeature(user, F.root, 'read');
    const priv = await db().get<ConstructionPrivateDetails>('constructionPrivate', reqmt.id);
    const quotes = (await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', reqmt.id]] }))
      .filter((q) => admin || q.status !== 'WITHDRAWN')
      .sort((a, b) => a.total - b.total);
    const withVendors = await Promise.all(quotes.map(async (q) => ({ ...q, fileUrl: fileUrl(q.fileId), vendor: await vendorPublic(q.vendorId) })));
    const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['requirementId', '==', reqmt.id], ['status', 'in', ['SELECTED', 'CONFIRMED']]], limit: 1 });
    const reveal = await featureAccess(user, F.reveal);
    return res.json({
      viewer: admin && reqmt.customerUserId !== user.id ? 'ADMIN' : 'CUSTOMER',
      requirement: { ...reqmt, attachments: reqmt.attachmentFileIds.map((id) => ({ id, url: fileUrl(id) })) },
      private: priv, quotes: withVendors, award: award ?? null,
      contactAvailable: award?.status === 'CONFIRMED' && reveal.available,
    });
  }
  await assertFeature(user, F.root);
  const av = await requireApprovedVendor(req);
  const mine = await quoteOf(reqmt.id, av.vendor.id);
  if (!vendorMaySee(av, reqmt, Boolean(mine))) throw notFound('Requirement not found');
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['requirementId', '==', reqmt.id], ['vendorId', '==', av.vendor.id], ['status', 'in', ['SELECTED', 'CONFIRMED']]], limit: 1 });
  const reveal = await featureAccess(user, F.reveal);
  res.json({
    viewer: 'VENDOR', requirement: vendorView(reqmt), myQuote: mine ? { ...mine, fileUrl: fileUrl(mine.fileId) } : null, award: award ?? null,
    canQuote: (!mine || mine.status === 'WITHDRAWN') && reqmt.status === 'OPEN' && !deadlinePassed(reqmt), contactAvailable: award?.status === 'CONFIRMED' && reveal.available,
  });
}));

/** Customers can change a requirement only while it has no live quotation, so vendors never quote on changed terms. */
r.put('/construction/requirements/:id', requireAuth, requireFeature(F.posting), ah(async (req, res) => {
  const user = req.user!;
  const reqmt = await loadRequirement(req.params.id);
  if (reqmt.customerUserId !== user.id) throw notFound('Requirement not found');
  if (reqmt.status !== 'OPEN') throw conflict('Only requirements that are still receiving quotations can be edited.');
  const live = (await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', reqmt.id]] })).filter((q) => q.status === 'SUBMITTED');
  if (live.length) throw conflict('Vendors have already sent quotations, so the requirement can no longer be edited. You can close it and post a new one.');
  const input = parse(constructionRequirementSchema, req.body);
  assertNoContactDetails({ title: input.title, description: input.description, category: input.category }, CONTACT_IN_REQUIREMENT);
  const files = await attachFiles(user, input.attachmentFileIds, reqmt.attachmentFileIds);
  await db().transaction(async (tx) => {
    tx.update('constructionRequirements', reqmt.id, { ...requirementDoc(input), attachmentFileIds: files, updatedAt: nowIso() });
    tx.update('constructionPrivate', reqmt.id, { ...privateDoc(input), updatedAt: nowIso() });
    for (const f of files) if (!reqmt.attachmentFileIds.includes(f)) tx.update('files', f, { scope: { kind: 'CONSTRUCTION', requirementId: reqmt.id } });
  });
  await audit(req, 'construction.requirement_update', 'constructionRequirements', reqmt.id);
  res.json({ ok: true });
}));

async function endRequirement(req: Request, reqmt: ConstructionRequirement, status: 'CANCELLED' | 'CLOSED', reason: string) {
  const quotes = await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', reqmt.id]] });
  const affected = quotes.filter((q) => q.status === 'SUBMITTED' || q.status === 'SELECTED');
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['requirementId', '==', reqmt.id], ['status', '==', 'SELECTED']], limit: 1 });
  await db().transaction(async (tx) => {
    tx.update('constructionRequirements', reqmt.id, { status, closedReason: reason, updatedAt: nowIso() });
    for (const q of affected) tx.update('constructionQuotes', q.id, { status: 'NOT_SELECTED', updatedAt: nowIso() });
    if (award) tx.update('constructionAwards', award.id, { status: 'CANCELLED', updatedAt: nowIso() });
  });
  for (const q of affected) await notify(await vendorUserIds(q.vendorId), { event: 'construction.requirement_closed', title: `Requirement ${reqmt.ref} was ${status === 'CANCELLED' ? 'cancelled' : 'closed'}`, body: 'The customer is no longer accepting quotations for this requirement.', link: `/vendor/construction/${reqmt.id}` });
  await audit(req, status === 'CANCELLED' ? 'construction.requirement_cancel' : 'construction.requirement_close', 'constructionRequirements', reqmt.id, { reason, quotesClosed: affected.length });
}

r.post('/construction/requirements/:id/cancel', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  if (reqmt.customerUserId !== req.user!.id) throw notFound('Requirement not found');
  if (!['OPEN', 'VENDOR_CONFIRMING'].includes(reqmt.status)) throw conflict('This requirement can no longer be cancelled.');
  await endRequirement(req, reqmt, 'CANCELLED', String(req.body?.reason ?? '').slice(0, 300) || 'Cancelled by customer');
  res.json({ ok: true });
}));

r.post('/construction/requirements/:id/close', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  if (reqmt.customerUserId !== req.user!.id) throw notFound('Requirement not found');
  if (reqmt.status === 'AWARDED') {
    await db().update('constructionRequirements', reqmt.id, { status: 'COMPLETED', updatedAt: nowIso() });
    await audit(req, 'construction.requirement_complete', 'constructionRequirements', reqmt.id);
    return res.json({ ok: true, status: 'COMPLETED' });
  }
  if (reqmt.status !== 'OPEN') throw conflict('Only open or confirmed requirements can be closed.');
  await endRequirement(req, reqmt, 'CLOSED', String(req.body?.reason ?? '').slice(0, 300) || 'Closed by customer');
  res.json({ ok: true, status: 'CLOSED' });
}));

r.post('/construction/requirements/:id/report', requireAuth, ah(async (req, res) => {
  const user = req.user!;
  const reqmt = await loadRequirement(req.params.id);
  const reason = String(req.body?.reason ?? '').trim().slice(0, 500);
  if (reason.length < 5) throw new HttpError(422, 'Tell us briefly what is wrong (at least 5 characters).', { fieldErrors: { reason: ['Tell us briefly what is wrong'] } });
  let role: 'CUSTOMER' | 'VENDOR';
  if (reqmt.customerUserId === user.id) role = 'CUSTOMER';
  else {
    const av = await requireApprovedVendor(req);
    if (!vendorMaySee(av, reqmt, Boolean(await quoteOf(reqmt.id, av.vendor.id)))) throw notFound('Requirement not found');
    role = 'VENDOR';
  }
  await db().update('constructionRequirements', reqmt.id, { reports: [...reqmt.reports, { by: user.id, role, reason, at: nowIso() }], updatedAt: nowIso() });
  await notify((await usersWithRole('ADMIN')).map((u) => u.id), { event: 'construction.requirement_reported', title: `Construction requirement ${reqmt.ref} was reported`, body: reason.slice(0, 140), link: '/admin/construction?tab=reports' });
  await audit(req, 'construction.requirement_report', 'constructionRequirements', reqmt.id, { role });
  res.json({ ok: true });
}));

// ───────────────────────── Customer: quotations ─────────────────────────

async function customerQuote(req: Request) {
  const q = await loadQuote(req.params.quoteId);
  const reqmt = await loadRequirement(q.requirementId);
  if (reqmt.customerUserId !== req.user!.id) throw notFound('Quotation not found');
  return { q, reqmt };
}

r.post('/construction/quotes/:quoteId/reject', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const { q, reqmt } = await customerQuote(req);
  if (q.status !== 'SUBMITTED') throw conflict('Only submitted quotations can be rejected.');
  const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
  await db().update('constructionQuotes', q.id, { status: 'REJECTED', rejectedReason: reason, updatedAt: nowIso() });
  await notify(await vendorUserIds(q.vendorId), { event: 'construction.quote_rejected', title: `Your quotation for ${reqmt.ref} was not accepted`, body: reason || 'The customer chose not to go ahead with this quotation.', link: `/vendor/construction/${reqmt.id}` });
  await audit(req, 'construction.quote_reject', 'constructionQuotes', q.id, { requirementId: reqmt.id });
  res.json({ ok: true });
}));

/** The customer selects one quotation. Nothing is revealed yet: the vendor must confirm first. */
r.post('/construction/quotes/:quoteId/select', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const { q, reqmt } = await customerQuote(req);
  if (req.body?.confirm !== true) throw new HttpError(422, 'Confirm that you accept this quotation and its terms.', { fieldErrors: { confirm: ['Tick the confirmation box'] } });
  if (reqmt.status !== 'OPEN') throw conflict('A quotation has already been selected for this requirement.');
  if (q.status !== 'SUBMITTED') throw conflict('This quotation can no longer be selected.');
  if (Date.parse(q.validUntil) < now().getTime()) throw conflict('This quotation has expired. Ask the vendor to send an updated one.');
  const award: ConstructionAward = stamp({
    id: newId('caw_'), requirementId: reqmt.id, quoteId: q.id, vendorId: q.vendorId, customerUserId: reqmt.customerUserId, status: 'SELECTED' as const,
    termsHash: termsHash(q), customerAcceptedAt: nowIso(), customerIp: req.ip,
  });
  await db().transaction(async (tx) => {
    const fresh = await tx.get<ConstructionRequirement>('constructionRequirements', reqmt.id);
    if (fresh?.status !== 'OPEN') throw conflict('A quotation has already been selected for this requirement.');
    tx.update('constructionRequirements', reqmt.id, { status: 'VENDOR_CONFIRMING', acceptedQuoteId: q.id, updatedAt: nowIso() });
    tx.update('constructionQuotes', q.id, { status: 'SELECTED', selectedAt: nowIso(), updatedAt: nowIso() });
    tx.set('constructionAwards', award);
  });
  await notify(await vendorUserIds(q.vendorId), { event: 'construction.quote_selected', title: `Your quotation for ${reqmt.ref} was selected`, body: 'Confirm the price and your availability to start the project. Contact details are shared after you confirm.', link: `/vendor/construction/${reqmt.id}`, email: true });
  await audit(req, 'construction.quote_select', 'constructionQuotes', q.id, { requirementId: reqmt.id, termsHash: award.termsHash });
  res.json({ ok: true, awardId: award.id });
}));

r.get('/construction/requirements/:id/contact', requireAuth, requireFeature(F.reveal), ah(async (req, res) => {
  const user = req.user!;
  const reqmt = await loadRequirement(req.params.id);
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['requirementId', '==', reqmt.id], ['status', '==', 'CONFIRMED']], limit: 1 });
  if (!award) throw forbidden('Contact details are shared only after a quotation is selected and confirmed.');
  if (reqmt.customerUserId === user.id) {
    const v = await db().get<Vendor>('vendors', award.vendorId);
    await audit(req, 'construction.contact_view', 'constructionRequirements', reqmt.id, { side: 'CUSTOMER', vendorId: award.vendorId });
    return res.json({ party: 'VENDOR', businessName: v?.businessName, contactName: v?.authorizedRepresentative || v?.ownerName, phone: v?.phone, email: v?.email, address: v?.address });
  }
  if (!user.vendorId || user.vendorId !== award.vendorId) throw notFound('Requirement not found');
  const priv = await db().get<ConstructionPrivateDetails>('constructionPrivate', reqmt.id);
  await audit(req, 'construction.contact_view', 'constructionRequirements', reqmt.id, { side: 'VENDOR', vendorId: award.vendorId });
  res.json({
    party: 'CUSTOMER', contactName: priv?.contactName, phone: priv?.phone, email: priv?.email || undefined, preferredContact: priv?.preferredContact,
    siteAddress: priv?.siteAddress || undefined, deliveryAddress: reqmt.needsDelivery ? priv?.deliveryAddress || undefined : undefined,
  });
}));

// ───────────────────────── Messages ─────────────────────────

async function threadAccess(req: Request, reqmt: ConstructionRequirement) {
  const user = req.user!;
  if (reqmt.customerUserId === user.id || isAdmin(user)) {
    const vendorId = String(req.query.vendorId ?? req.body?.vendorId ?? '');
    if (!vendorId || !(await quoteOf(reqmt.id, vendorId))) throw badRequest('Choose a vendor who has sent a quotation.');
    return { vendorId, role: 'CUSTOMER' as const, admin: reqmt.customerUserId !== user.id };
  }
  const av = await requireApprovedVendor(req);
  if (!(await quoteOf(reqmt.id, av.vendor.id))) throw forbidden('Send a quotation first to message the customer.');
  return { vendorId: av.vendor.id, role: 'VENDOR' as const, admin: false };
}

r.get('/construction/requirements/:id/messages', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  const t = await threadAccess(req, reqmt);
  const list = (await db().list<ConstructionMessage>('constructionMessages', { where: [['requirementId', '==', reqmt.id], ['vendorId', '==', t.vendorId]] }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json(list.map((m) => ({ id: m.id, fromRole: m.fromRole, body: m.body, createdAt: m.createdAt, mine: m.fromUserId === req.user!.id })));
}));

r.post('/construction/requirements/:id/messages', requireAuth, requireFeature(F.root), ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  const t = await threadAccess(req, reqmt);
  if (t.admin) throw forbidden('Admins can read but not post in customer–vendor conversations.');
  if (['CANCELLED', 'CLOSED', 'SUSPENDED'].includes(reqmt.status)) throw conflict('This requirement is no longer active.');
  const body = String(req.body?.body ?? '').trim();
  if (body.length < 2 || body.length > 2000) throw new HttpError(422, 'Write a message of 2 to 2000 characters.', { fieldErrors: { body: ['Write a message of 2 to 2000 characters'] } });
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['requirementId', '==', reqmt.id], ['vendorId', '==', t.vendorId], ['status', '==', 'CONFIRMED']], limit: 1 });
  if (!award) assertNoContactDetails({ body }, CONTACT_IN_MESSAGE);
  const doc: ConstructionMessage = stamp({ id: newId('cm_'), requirementId: reqmt.id, vendorId: t.vendorId, fromUserId: req.user!.id, fromRole: t.role, body });
  await db().set('constructionMessages', doc);
  if (t.role === 'CUSTOMER') await notify(await vendorUserIds(t.vendorId), { event: 'construction.message', title: `New message about ${reqmt.ref}`, body: body.slice(0, 120), link: `/vendor/construction/${reqmt.id}` });
  else await notify([reqmt.customerUserId], { event: 'construction.message', title: `A vendor replied about ${reqmt.title}`, body: body.slice(0, 120), link: `/account/construction/${reqmt.id}` });
  res.status(201).json({ id: doc.id });
}));

// ───────────────────────── Vendor ─────────────────────────

r.get('/construction/vendor/profile', requireAuth, ah(async (req, res) => {
  const user = req.user!;
  if (!user.vendorId) return res.json({ vendor: null, profile: null });
  const vendor = await db().get<Vendor>('vendors', user.vendorId);
  res.json({ vendor: vendor ? { id: vendor.id, businessName: vendor.businessName, status: vendor.status, district: vendor.district } : null, profile: await profileOf(user.vendorId) });
}));

r.put('/construction/vendor/profile', requireAuth, requireFeature(F.root), ah(async (req, res) => {
  const user = req.user!;
  if (!user.vendorId || !user.roles.includes('VENDOR')) throw forbidden('Only the vendor account owner can change the construction profile.');
  const input = parse(vendorProfileSchema, req.body);
  const cur = await profileOf(user.vendorId);
  if (cur?.verification === 'SUSPENDED') throw forbidden('Your construction profile is suspended. Contact support.');
  const servicesChanged = !cur || JSON.stringify([...(cur.services ?? [])].sort()) !== JSON.stringify([...input.services].sort());
  const verification = !cur || servicesChanged || cur.verification === 'REJECTED' || cur.verification === 'NOT_SUBMITTED' ? 'PENDING' : cur.verification;
  const patch = {
    services: input.services, kinds: [...new Set(input.services.map((g) => GROUP_KIND[g]))], serviceDistricts: input.serviceDistricts, headline: input.headline,
    experienceYears: input.experienceYears, verification, updatedAt: nowIso(),
  };
  let doc: ConstructionProfile;
  if (cur) doc = await db().update<ConstructionProfile>('constructionProfiles', cur.id, patch);
  else {
    doc = stamp({
      id: newId('cp_'), vendorId: user.vendorId, entity: 'COMPANY' as const, disciplines: [], contractorCategories: [], teamSize: 1, equipment: [], listed: true, ...patch,
    }, user.id) as ConstructionProfile;
    await db().set('constructionProfiles', doc);
  }
  if (verification === 'PENDING' && cur?.verification !== 'PENDING') await notify((await usersWithRole('ADMIN')).map((u) => u.id), { event: 'construction.vendor_pending', title: 'Construction vendor waiting for approval', body: 'A vendor asked to receive construction requirements.', link: '/admin/construction?tab=vendors' });
  await audit(req, 'construction.vendor_profile_update', 'constructionProfiles', doc.id, { services: input.services, verification });
  res.json(doc);
}));

function matchesFilter(f: VendorFilter, x: ConstructionRequirement, mine: ConstructionQuote | null, av: ApprovedVendor) {
  const needs = FILTER_NEEDS[f];
  if (needs) return needs.includes(x.needType);
  switch (f) {
    case 'NEARBY': return av.profile.serviceDistricts.includes(x.location.district);
    case 'NEW': return !mine && x.status === 'OPEN' && now().getTime() - Date.parse(x.createdAt) < 3 * 86400_000;
    case 'QUOTED': return mine?.status === 'SUBMITTED';
    case 'ACCEPTED': return mine?.status === 'SELECTED' || mine?.status === 'CONFIRMED';
    case 'CLOSED': return x.status !== 'OPEN' && x.status !== 'VENDOR_CONFIRMING';
    default: return true;
  }
}

r.get('/construction/vendor/requirements', requireAuth, requireFeature(F.root), ah(async (req, res) => {
  const av = await requireApprovedVendor(req);
  const filter = (VENDOR_FILTERS as readonly string[]).includes(String(req.query.filter)) ? (req.query.filter as VendorFilter) : 'ALL';
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const myQuotes = await db().list<ConstructionQuote>('constructionQuotes', { where: [['vendorId', '==', av.vendor.id]] });
  const byReq = new Map<string, ConstructionQuote>();
  for (const x of myQuotes.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) byReq.set(x.requirementId, x);
  const all = await db().list<ConstructionRequirement>('constructionRequirements');
  const own = new Set(await vendorUserIds(av.vendor.id));
  const visible = all.filter((x) => !own.has(x.customerUserId) && vendorMaySee(av, x, byReq.has(x.id)) && matchesFilter(filter, x, byReq.get(x.id) ?? null, av))
    .filter((x) => !q || `${x.title} ${x.category} ${x.ref} ${x.location.district} ${x.location.municipality}`.toLowerCase().includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = paginate(visible, req.query);
  res.json({ ...page, items: page.items.map((x) => ({ ...vendorView(x), myQuoteStatus: byReq.get(x.id)?.status ?? null, nearby: av.profile.serviceDistricts.includes(x.location.district) })) });
}));

function quoteDoc(input: ReturnType<typeof constructionQuoteSchema.parse>): QuoteFigures & { total: number } {
  return {
    offering: input.offering, unitPrice: input.unitPrice, quantity: input.quantity, unit: input.unit, deliveryCharge: input.deliveryCharge, labourCharge: input.labourCharge,
    additionalCosts: input.additionalCosts, completionTime: input.completionTime, conditions: input.conditions, validUntil: input.validUntil, fileId: input.fileId,
    total: quoteTotal(input),
  };
}
function assertValidity(validUntil: string) {
  if (Date.parse(validUntil) <= now().getTime()) throw new HttpError(422, 'The quotation must stay valid until a future date.', { fieldErrors: { validUntil: ['Choose a future date'] } });
}

r.post('/construction/requirements/:id/quotes', requirePerm('construction:quote'), requireFeature(F.quoting), ah(async (req, res) => {
  const user = req.user!;
  const av = await requireApprovedVendor(req);
  const reqmt = await loadRequirement(req.params.id);
  if ((await vendorUserIds(av.vendor.id)).includes(reqmt.customerUserId)) throw forbidden('You cannot send a quotation on a requirement posted by your own business.');
  const existing = await quoteOf(reqmt.id, av.vendor.id);
  if (!vendorMaySee(av, reqmt, Boolean(existing))) throw notFound('Requirement not found');
  if (reqmt.status !== 'OPEN') throw conflict('This requirement is no longer receiving quotations.');
  if (deadlinePassed(reqmt)) throw conflict('The deadline for quotations has passed.');
  if (existing && existing.status !== 'WITHDRAWN') throw conflict('You have already sent a quotation. Edit it instead.');
  const input = parse(constructionQuoteSchema, req.body);
  assertValidity(input.validUntil);
  const files = input.fileId ? await attachFiles(user, [input.fileId]) : [];
  const doc: ConstructionQuote = stamp({ id: newId('cq_'), requirementId: reqmt.id, vendorId: av.vendor.id, submittedBy: user.id, ...quoteDoc(input), status: 'SUBMITTED' as const, revisions: [] }, user.id);
  await db().transaction(async (tx) => {
    const fresh = await tx.get<ConstructionRequirement>('constructionRequirements', reqmt.id);
    if (fresh?.status !== 'OPEN') throw conflict('This requirement is no longer receiving quotations.');
    tx.set('constructionQuotes', doc);
    tx.update('constructionRequirements', reqmt.id, { quoteCount: (fresh.quoteCount ?? 0) + 1, updatedAt: nowIso() });
    for (const f of files) tx.update('files', f, { scope: { kind: 'CONSTRUCTION_QUOTE', requirementId: reqmt.id, vendorId: av.vendor.id } });
  });
  await notify([reqmt.customerUserId], { event: 'construction.quote_new', title: `New quotation for "${reqmt.title}"`, body: `${av.vendor.businessName} sent a quotation. Compare quotations in your account.`, link: `/account/construction/${reqmt.id}`, email: true });
  await audit(req, 'construction.quote_submit', 'constructionQuotes', doc.id, { requirementId: reqmt.id });
  res.status(201).json({ ...doc, fileUrl: fileUrl(doc.fileId) });
}));

async function ownQuote(req: Request) {
  const av = await requireApprovedVendor(req);
  const q = await loadQuote(req.params.quoteId);
  if (q.vendorId !== av.vendor.id) throw notFound('Quotation not found');
  return { av, q, reqmt: await loadRequirement(q.requirementId) };
}

/** Edits keep the earlier figures in `revisions`. Allowed while the requirement is open and before the deadline. */
r.put('/construction/quotes/:quoteId', requirePerm('construction:quote'), requireFeature(F.revisions), ah(async (req, res) => {
  const { av, q, reqmt } = await ownQuote(req);
  if (q.status !== 'SUBMITTED') throw conflict('Only a submitted quotation can be edited.');
  if (reqmt.status !== 'OPEN' || deadlinePassed(reqmt)) throw conflict('Quotations can no longer be changed for this requirement.');
  const input = parse(constructionQuoteSchema, req.body);
  assertValidity(input.validUntil);
  if (input.fileId && input.fileId !== q.fileId) await attachFiles(req.user!, [input.fileId]);
  const { id: _i, requirementId: _r, vendorId: _v, submittedBy: _s, status: _st, revisions, createdAt: _c, updatedAt: _u, createdBy: _cb, ...prev } = q as ConstructionQuote & { createdBy?: string };
  const next = quoteDoc(input);
  await db().transaction(async (tx) => {
    tx.update('constructionQuotes', q.id, { ...next, fileId: next.fileId ?? '', revisions: [...revisions, { ...(prev as QuoteFigures & { total: number }), revisedAt: nowIso() }], updatedAt: nowIso() });
    if (input.fileId && input.fileId !== q.fileId) tx.update('files', input.fileId, { scope: { kind: 'CONSTRUCTION_QUOTE', requirementId: reqmt.id, vendorId: av.vendor.id } });
  });
  await notify([reqmt.customerUserId], { event: 'construction.quote_revised', title: `A quotation for "${reqmt.title}" was updated`, body: `${av.vendor.businessName} revised its quotation.`, link: `/account/construction/${reqmt.id}` });
  await audit(req, 'construction.quote_revise', 'constructionQuotes', q.id, { requirementId: reqmt.id, previousTotal: q.total, total: next.total });
  res.json({ ok: true, total: next.total });
}));

r.post('/construction/quotes/:quoteId/withdraw', requireAuth, requireFeature(F.root), ah(async (req, res) => {
  const { q, reqmt } = await ownQuote(req);
  if (q.status !== 'SUBMITTED') throw conflict('Only a submitted quotation can be withdrawn. A selected quotation must be confirmed or declined.');
  await db().transaction(async (tx) => {
    const fresh = await tx.get<ConstructionRequirement>('constructionRequirements', reqmt.id);
    tx.update('constructionQuotes', q.id, { status: 'WITHDRAWN', withdrawnAt: nowIso(), updatedAt: nowIso() });
    tx.update('constructionRequirements', reqmt.id, { quoteCount: Math.max(0, (fresh?.quoteCount ?? 1) - 1), updatedAt: nowIso() });
  });
  await audit(req, 'construction.quote_withdraw', 'constructionQuotes', q.id, { requirementId: reqmt.id });
  res.json({ ok: true });
}));

/** The vendor confirms price and availability. This is the moment contact details are shared with both sides. */
r.post('/construction/quotes/:quoteId/confirm', requireAuth, requireFeature(F.root), ah(async (req, res) => {
  const { av, q, reqmt } = await ownQuote(req);
  if (req.body?.confirm !== true) throw new HttpError(422, 'Confirm the price, your availability and the terms.', { fieldErrors: { confirm: ['Tick the confirmation box'] } });
  if (q.status !== 'SELECTED' || reqmt.status !== 'VENDOR_CONFIRMING') throw conflict('This quotation is not waiting for your confirmation.');
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['quoteId', '==', q.id], ['status', '==', 'SELECTED']], limit: 1 });
  if (!award) throw conflict('This quotation is not waiting for your confirmation.');
  if (award.termsHash !== termsHash(q)) throw conflict('The quotation changed after it was selected. Ask the customer to select it again.');
  const others = (await db().list<ConstructionQuote>('constructionQuotes', { where: [['requirementId', '==', reqmt.id]] })).filter((x) => x.id !== q.id && x.status === 'SUBMITTED');
  const t = nowIso();
  await db().transaction(async (tx) => {
    tx.update('constructionQuotes', q.id, { status: 'CONFIRMED', confirmedAt: t, updatedAt: t });
    tx.update('constructionRequirements', reqmt.id, { status: 'AWARDED', awardedVendorId: av.vendor.id, updatedAt: t });
    tx.update('constructionAwards', award.id, { status: 'CONFIRMED', vendorConfirmedAt: t, vendorConfirmedBy: req.user!.id, vendorIp: req.ip, contactRevealedAt: t, updatedAt: t });
    for (const o of others) tx.update('constructionQuotes', o.id, { status: 'NOT_SELECTED', updatedAt: t });
  });
  await notify([reqmt.customerUserId], { event: 'construction.vendor_confirmed', title: `${av.vendor.businessName} confirmed your project`, body: 'Contact details are now available on the requirement page.', link: `/account/construction/${reqmt.id}`, email: true });
  for (const o of others) await notify(await vendorUserIds(o.vendorId), { event: 'construction.quote_not_selected', title: `Requirement ${reqmt.ref} was awarded to another vendor`, body: 'Thank you for your quotation.', link: `/vendor/construction/${reqmt.id}` });
  await audit(req, 'construction.contact_reveal', 'constructionRequirements', reqmt.id, { quoteId: q.id, vendorId: av.vendor.id, termsHash: award.termsHash });
  res.json({ ok: true });
}));

r.post('/construction/quotes/:quoteId/decline', requireAuth, requireFeature(F.root, 'read'), ah(async (req, res) => {
  const { av, q, reqmt } = await ownQuote(req);
  if (q.status !== 'SELECTED') throw conflict('This quotation is not waiting for your confirmation.');
  const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
  const [award] = await db().list<ConstructionAward>('constructionAwards', { where: [['quoteId', '==', q.id], ['status', '==', 'SELECTED']], limit: 1 });
  await db().transaction(async (tx) => {
    tx.update('constructionQuotes', q.id, { status: 'DECLINED', declinedReason: reason, updatedAt: nowIso() });
    tx.update('constructionRequirements', reqmt.id, { status: 'OPEN', acceptedQuoteId: '', updatedAt: nowIso() });
    if (award) tx.update('constructionAwards', award.id, { status: 'DECLINED', updatedAt: nowIso() });
  });
  await notify([reqmt.customerUserId], { event: 'construction.vendor_declined', title: `${av.vendor.businessName} could not take your project`, body: reason || 'You can select another quotation.', link: `/account/construction/${reqmt.id}`, email: true });
  await audit(req, 'construction.quote_decline', 'constructionQuotes', q.id, { requirementId: reqmt.id });
  res.json({ ok: true });
}));

// ───────────────────────── Admin ─────────────────────────

const admin = requirePerm('construction:manage');

r.get('/admin/construction/settings', admin, ah(async (_req, res) => res.json(await settingsView(await getConstructionSettings()))));

r.put('/admin/construction/settings', admin, ah(async (req, res) => {
  const input = parse(constructionSettingsSchema, req.body);
  const cur = await getConstructionSettings();
  if (input.banner.desktopImageFileId !== cur.banner.desktopImageFileId) await assertImage(input.banner.desktopImageFileId, 'desktop banner image');
  if (input.banner.mobileImageFileId !== cur.banner.mobileImageFileId) await assertImage(input.banner.mobileImageFileId, 'mobile banner image');
  for (const c of input.categories) if (c.imageFileId && c.imageFileId !== cur.categories.find((x) => x.id === c.id)?.imageFileId) await assertImage(c.imageFileId, `image for "${c.name}"`);
  for (const id of input.featuredVendorIds) if (!(await db().get('vendors', id))) throw badRequest('One of the featured vendors no longer exists.');
  // Cleared images are stored as '' so the Firestore adapter (which drops undefined) also clears them.
  const doc = {
    id: SETTINGS_DOC, ...input,
    banner: { ...input.banner, desktopImageFileId: input.banner.desktopImageFileId ?? '', mobileImageFileId: input.banner.mobileImageFileId ?? '' },
    categories: input.categories.map((c) => ({ ...c, imageFileId: c.imageFileId ?? '' })),
    updatedAt: nowIso(), updatedBy: req.user!.id,
  };
  await db().set('settings', doc);
  const changed = (['banner', 'nav', 'categories', 'quoteDays', 'featuredVendorIds'] as const).filter((k) => JSON.stringify(input[k]) !== JSON.stringify(cur[k]));
  await audit(req, 'construction.settings_update', 'settings', SETTINGS_DOC, { changed, bannerEnabled: input.banner.enabled, navEnabled: input.nav.enabled });
  res.json(await settingsView(await getConstructionSettings()));
}));

r.get('/admin/construction/summary', admin, ah(async (_req, res) => {
  const reqs = await db().list<ConstructionRequirement>('constructionRequirements');
  const quotes = await db().list<ConstructionQuote>('constructionQuotes');
  const profiles = await db().list<ConstructionProfile>('constructionProfiles');
  const by = (s: string) => reqs.filter((x) => x.status === s).length;
  res.json({
    open: by('OPEN'), confirming: by('VENDOR_CONFIRMING'), active: by('AWARDED'), completed: by('COMPLETED'), total: reqs.length,
    quotes: quotes.filter((q) => q.status !== 'WITHDRAWN').length, reported: reqs.filter((x) => x.reports.some((p) => !p.resolved)).length,
    vendorsPending: profiles.filter((p) => p.verification === 'PENDING' && p.services?.length).length,
    vendorsApproved: profiles.filter((p) => p.verification === 'VERIFIED' && p.services?.length).length,
  });
}));

r.get('/admin/construction/requirements', admin, ah(async (req, res) => {
  const status = String(req.query.status ?? '');
  const q = String(req.query.q ?? '').trim().toLowerCase();
  const reported = req.query.reported === '1';
  const list = (await db().list<ConstructionRequirement>('constructionRequirements'))
    .filter((x) => !status || (status === 'PROJECTS' ? ['AWARDED', 'COMPLETED'].includes(x.status) : x.status === status))
    .filter((x) => !reported || x.reports.some((p) => !p.resolved))
    .filter((x) => !q || `${x.ref} ${x.title} ${x.category} ${x.location.district}`.toLowerCase().includes(q))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = paginate(list, req.query);
  res.json({ ...page, items: await Promise.all(page.items.map(async (x) => ({ ...x, awardedVendor: x.awardedVendorId ? (await db().get<Vendor>('vendors', x.awardedVendorId))?.businessName : undefined }))) });
}));

r.get('/admin/construction/quotes', admin, ah(async (req, res) => {
  const list = (await db().list<ConstructionQuote>('constructionQuotes')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = paginate(list, req.query);
  const reqs = new Map((await db().list<ConstructionRequirement>('constructionRequirements')).map((x) => [x.id, x]));
  res.json({ ...page, items: await Promise.all(page.items.map(async (q) => ({ ...q, requirement: reqs.get(q.requirementId) ? { id: q.requirementId, ref: reqs.get(q.requirementId)!.ref, title: reqs.get(q.requirementId)!.title } : null, vendorName: (await db().get<Vendor>('vendors', q.vendorId))?.businessName }))) });
}));

r.post('/admin/construction/requirements/:id/suspend', admin, ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  const reason = String(req.body?.reason ?? '').trim();
  if (reason.length < 5) throw new HttpError(422, 'Give a reason (at least 5 characters).', { fieldErrors: { reason: ['Give a reason'] } });
  if (reqmt.status === 'SUSPENDED') throw conflict('This requirement is already suspended.');
  await db().update('constructionRequirements', reqmt.id, { status: 'SUSPENDED', statusBeforeSuspension: reqmt.status, closedReason: reason, updatedAt: nowIso() });
  await notify([reqmt.customerUserId], { event: 'construction.requirement_suspended', title: `Your requirement ${reqmt.ref} was suspended`, body: reason, link: `/account/construction/${reqmt.id}` });
  await audit(req, 'construction.requirement_suspend', 'constructionRequirements', reqmt.id, { reason });
  res.json({ ok: true });
}));

r.post('/admin/construction/requirements/:id/restore', admin, ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  if (reqmt.status !== 'SUSPENDED') throw conflict('This requirement is not suspended.');
  await db().update('constructionRequirements', reqmt.id, { status: reqmt.statusBeforeSuspension ?? 'OPEN', closedReason: '', updatedAt: nowIso() });
  await audit(req, 'construction.requirement_restore', 'constructionRequirements', reqmt.id);
  res.json({ ok: true });
}));

r.post('/admin/construction/requirements/:id/resolve-reports', admin, ah(async (req, res) => {
  const reqmt = await loadRequirement(req.params.id);
  await db().update('constructionRequirements', reqmt.id, { reports: reqmt.reports.map((p) => ({ ...p, resolved: true })), updatedAt: nowIso() });
  await audit(req, 'construction.reports_resolve', 'constructionRequirements', reqmt.id, { note: String(req.body?.note ?? '').slice(0, 300) });
  res.json({ ok: true });
}));

r.get('/admin/construction/vendors', admin, ah(async (req, res) => {
  const want = String(req.query.verification ?? '');
  const s = await getConstructionSettings();
  const profiles = (await db().list<ConstructionProfile>('constructionProfiles')).filter((p) => p.services?.length && (!want || p.verification === want));
  const out = await Promise.all(profiles.map(async (p) => {
    const v = await db().get<Vendor>('vendors', p.vendorId);
    return { profile: p, vendor: v ? { id: v.id, businessName: v.businessName, status: v.status, district: v.district, slug: v.slug } : null, featured: s.featuredVendorIds.includes(p.vendorId) };
  }));
  res.json(out.sort((a, b) => b.profile.updatedAt.localeCompare(a.profile.updatedAt)));
}));

r.post('/admin/construction/vendors/:vendorId/verification', admin, ah(async (req, res) => {
  const profile = await profileOf(req.params.vendorId);
  if (!profile) throw notFound('This vendor has no construction profile.');
  const verification = String(req.body?.verification ?? '');
  if (!['VERIFIED', 'REJECTED', 'SUSPENDED'].includes(verification)) throw badRequest('Choose approve, reject or suspend.');
  const note = String(req.body?.note ?? '').trim().slice(0, 300);
  if (verification !== 'VERIFIED' && note.length < 5) throw new HttpError(422, 'Give a reason (at least 5 characters).', { fieldErrors: { note: ['Give a reason'] } });
  const vendor = await db().get<Vendor>('vendors', profile.vendorId);
  if (verification === 'VERIFIED' && vendor?.status !== 'VERIFIED') throw conflict('Verify the vendor business first (Vendor verification), then approve it for construction.');
  await db().update('constructionProfiles', profile.id, { verification, verificationNote: note, verifiedAt: nowIso(), verifiedBy: req.user!.id, updatedAt: nowIso() });
  const label = verification === 'VERIFIED' ? 'approved' : verification === 'REJECTED' ? 'not approved' : 'suspended';
  await notify(await vendorUserIds(profile.vendorId), { event: 'construction.vendor_verification', title: `Construction profile ${label}`, body: verification === 'VERIFIED' ? 'You can now see construction requirements and send quotations.' : note, link: '/vendor/construction' });
  await audit(req, `construction.vendor_${verification.toLowerCase()}`, 'constructionProfiles', profile.id, { vendorId: profile.vendorId, note });
  res.json({ ok: true });
}));

r.get('/admin/construction/activity', admin, ah(async (req, res) => {
  const logs = (await db().list<{ id: string; action: string; createdAt: string; actorEmail?: string; actorId: string; entity: string; entityId: string; details?: unknown }>('auditLogs'))
    .filter((l) => l.action.startsWith('construction.') || l.action.startsWith('feature.'))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(logs, req.query));
}));

export default r;
