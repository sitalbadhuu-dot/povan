// Requirement lifecycle: draft → approval → publish → bidding → (amend / reopen / cancel).
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, now, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, getSettings, notify, usersWithRole } from '../lib/services';
import { requirementSchema, type RequirementInput } from '../../../shared/schemas';
import { round2 } from '../../../shared/calc';
import type { Approval, Bid, Category, Organization, Requirement, RequirementAmendment, RequirementInvitation, RequirementQuestion, RequirementStatus, StoredFile, Vendor } from '../../../shared/types';
import { assertCanManage, canViewRequirementAsBuyer, distribute, loadRequirementForBuyer, OPEN_STATUSES, refreshStatus, vendorEligibility, vendorView } from './procurementAccess';

const r = Router();

function withStatus(req: Requirement, status: RequirementStatus, by: string, note?: string): Partial<Requirement> {
  return { status, updatedAt: nowIso(), statusHistory: [...req.statusHistory, { status, at: nowIso(), by, note }] };
}

/** Gives each line item an id and derives the summary quantity and budget from the items. */
function withItems(input: RequirementInput) {
  if (!input.items?.length) return { ...input, items: undefined, estimatedBudget: round2(input.quantity * input.estimatedUnitPrice) };
  const items = input.items.map((it, i) => ({ ...it, id: it.id || `item${i + 1}` }));
  const estimatedBudget = round2(items.reduce((s, it) => s + it.quantity * it.estimatedUnitPrice, 0));
  const single = items.length === 1;
  return { ...input, items, quantity: single ? items[0].quantity : items.reduce((s, it) => s + it.quantity, 0), unit: single ? items[0].unit : 'units', estimatedUnitPrice: single ? items[0].estimatedUnitPrice : 0, estimatedBudget };
}

async function validateOrgFields(userOrgId: string | undefined, input: RequirementInput) {
  if (!input.organizationId) return null;
  if (input.organizationId !== userOrgId) throw forbidden('You can only raise requirements for your own organization.');
  const org = await db().get<Organization>('organizations', input.organizationId);
  if (!org) throw badRequest('Organization not found');
  if (input.departmentId && !org.departments.some((d) => d.id === input.departmentId)) throw badRequest('Unknown department');
  return org;
}

/**
 * Attachments are uploaded as PRIVATE files. Once they are attached to a requirement, they are re-scoped
 * to it so that the buyer's colleagues and eligible vendors can download them (see canDownload in files.ts).
 * Only files the caller uploaded, or files already attached to this requirement, are accepted.
 */
async function assertAttachments(userId: string, requirementId: string, attachments: { fileId: string }[]) {
  for (const a of attachments) {
    const f = await db().get<StoredFile>('files', a.fileId);
    const alreadyHere = f?.scope.kind === 'REQUIREMENT' && f.scope.requirementId === requirementId;
    if (!f || (f.ownerUserId !== userId && !alreadyHere)) throw badRequest('Upload each attachment yourself before adding it.');
  }
}
async function scopeAttachments(requirementId: string, attachments: { fileId: string }[]) {
  for (const a of attachments) await db().update('files', a.fileId, { scope: { kind: 'REQUIREMENT', requirementId } });
}

r.post('/requirements', requirePerm('requirement:create'), ah(async (req, res) => {
  const input = parse(requirementSchema, req.body);
  const org = await validateOrgFields(req.user!.organizationId, input);
  const settings = await getSettings();
  const id = newId('rq_');
  await assertAttachments(req.user!.id, id, input.attachments);
  const doc: Requirement = await db().transaction(async (tx) => {
    const reference = await nextRef(tx, 'requirement', 'REQ');
    const d: Requirement = stamp({
      id, reference, ownerUserId: req.user!.id, ...withItems(input),
      requestingDepartment: input.requestingDepartment ?? org?.departments.find((x) => x.id === input.departmentId)?.name,
      visibility: input.method === 'DIRECT' ? 'INVITED_ONLY' as const : input.visibility,
      weights: input.weights ?? settings.defaultWeights, status: 'DRAFT' as RequirementStatus,
      statusHistory: [{ status: 'DRAFT' as RequirementStatus, at: nowIso(), by: req.user!.id }], amendmentCount: 0,
    }, req.user!.id);
    tx.set('requirements', d);
    return d;
  });
  await scopeAttachments(doc.id, doc.attachments);
  await audit(req, 'requirement.create', 'requirements', doc.id, { reference: doc.reference });
  res.status(201).json(doc);
}));

/** Buyer-side list: own requirements, plus the organization's if the user has an org procurement role. */
r.get('/requirements', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  let items = await db().list<Requirement>('requirements');
  const visible: Requirement[] = [];
  for (const x of items) if (await canViewRequirementAsBuyer(u, x)) visible.push(x);
  items = await Promise.all(visible.map(refreshStatus));
  if (req.query.status) items = items.filter((x) => x.status === req.query.status);
  if (req.query.q) { const q = String(req.query.q).toLowerCase(); items = items.filter((x) => x.title.toLowerCase().includes(q) || x.reference.toLowerCase().includes(q)); }
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const bids = await db().list<Bid>('bids');
  const page = paginate(items, req.query);
  res.json({ ...page, items: page.items.map((x) => ({ ...x, bidCount: bids.filter((b) => b.requirementId === x.id && b.status !== 'DRAFT' && b.status !== 'WITHDRAWN').length })) });
}));

r.get('/requirements/:id', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  const [invitations, questions, amendments, approvals, bids] = await Promise.all([
    db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', reqmt.id]] }),
    db().list<RequirementQuestion>('requirementQuestions', { where: [['requirementId', '==', reqmt.id]] }),
    db().list<RequirementAmendment>('requirementAmendments', { where: [['requirementId', '==', reqmt.id]] }),
    db().list<Approval>('approvals', { where: [['requirementId', '==', reqmt.id]] }),
    db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] }),
  ]);
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  res.json({
    requirement: reqmt,
    invitations: invitations.map((i) => ({ ...i, vendorName: vendors.get(i.vendorId)?.businessName })),
    // Buyers see questions without the asking vendor's identity until bids are opened.
    questions: questions.map(({ vendorId: _v, ...q }) => q),
    amendments: amendments.sort((a, b) => a.number - b.number),
    approvals: approvals.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    bidCount: bids.filter((b) => !['DRAFT', 'WITHDRAWN'].includes(b.status)).length,
  });
}));

const AMENDABLE = ['description', 'specifications', 'items', 'minimumSpecifications', 'quantity', 'deliveryDeadline', 'bidDeadline', 'bidOpeningAt', 'specialConditions', 'requiredDocuments', 'warrantyRequirement', 'attachments', 'deliveryLocation'] as const;

r.put('/requirements/:id', requireAuth, ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  const input = parse(requirementSchema, req.body);
  await assertAttachments(req.user!.id, cur.id, input.attachments);
  if (['DRAFT', 'REJECTED'].includes(cur.status)) {
    await validateOrgFields(req.user!.organizationId, input);
    const updated = await db().update<Requirement>('requirements', cur.id, { ...withItems(input), weights: input.weights ?? cur.weights, updatedAt: nowIso(), ...(cur.status === 'REJECTED' ? withStatus(cur, 'DRAFT', req.user!.id, 'Revised') : {}) });
    await scopeAttachments(cur.id, input.attachments);
    await audit(req, 'requirement.update', 'requirements', cur.id);
    return res.json(updated);
  }
  if (!OPEN_STATUSES.includes(cur.status)) throw conflict(`A ${cur.status.toLowerCase().replace(/_/g, ' ')} requirement cannot be edited.`);
  // Published: only via a recorded amendment. Material fields are diffed and vendors notified.
  const { amendmentSummary: summary } = parse(z.object({ amendmentSummary: z.string().trim().min(5, 'Describe the amendment').max(1000) }), { amendmentSummary: req.body.amendmentSummary ?? '' });
  if (Date.parse(input.bidDeadline) < Date.parse(cur.bidDeadline)) throw badRequest('Amendments cannot bring the bid deadline forward.');
  if (Date.parse(input.bidDeadline) < now().getTime() + 24 * 3600_000) throw badRequest('After an amendment vendors need at least 24 hours: extend the deadline.');
  const next = withItems(input);
  if (Boolean(cur.items?.length) !== Boolean(next.items?.length) || (cur.items?.length ?? 1) !== (next.items?.length ?? 1)) throw badRequest('Line items cannot be added or removed after publication. Cancel and re-post the requirement instead.');
  const changes = AMENDABLE.filter((f) => JSON.stringify(cur[f] ?? null) !== JSON.stringify(next[f] ?? null)).map((f) => ({ field: f, from: cur[f], to: next[f] }));
  if (!changes.length) throw badRequest('No amendable fields changed.');
  const patch = Object.fromEntries(changes.map((c) => [c.field, c.to])) as Partial<Requirement>;
  if (patch.quantity || patch.items) patch.estimatedBudget = next.estimatedBudget;
  const amendment: RequirementAmendment = stamp({ id: newId('am_'), requirementId: cur.id, number: cur.amendmentCount + 1, summary, changes }, req.user!.id);
  await db().transaction(async (tx) => {
    tx.set('requirementAmendments', amendment);
    tx.update('requirements', cur.id, { ...patch, amendmentCount: amendment.number, updatedAt: nowIso() });
  });
  if (patch.attachments) await scopeAttachments(cur.id, patch.attachments);
  const inv = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', cur.id]] });
  const bids = await db().list<Bid>('bids', { where: [['requirementId', '==', cur.id]] });
  const vendorIds = new Set([...inv.filter((i) => i.status !== 'DECLINED').map((i) => i.vendorId), ...bids.map((b) => b.vendorId)]);
  const owners = (await Promise.all([...vendorIds].map((id) => db().get<Vendor>('vendors', id)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'requirement.amended', title: `Amendment ${amendment.number} to ${cur.reference}`, body: summary, link: `/vendor/opportunities/${cur.id}`, email: true });
  await audit(req, 'requirement.amend', 'requirements', cur.id, { amendment: amendment.number, fields: changes.map((c) => c.field) });
  res.json(await db().get('requirements', cur.id));
}));

r.post('/requirements/:id/submit', requireAuth, ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  if (cur.status !== 'DRAFT') throw badRequest('Only drafts can be submitted.');
  if (!req.user!.emailVerified) throw badRequest('Verify your email address before submitting requirements.');
  if (Date.parse(cur.bidDeadline) <= now().getTime() + 3600_000) throw badRequest('The bid deadline must be at least an hour from now.');
  if (!cur.organizationId) {
    // Individual buyers approve their own requirements; it is ready to publish.
    const updated = await db().update<Requirement>('requirements', cur.id, withStatus(cur, 'APPROVED', req.user!.id, 'Self-approved (individual buyer)'));
    await audit(req, 'requirement.submit', 'requirements', cur.id);
    return res.json(updated);
  }
  const org = (await db().get<Organization>('organizations', cur.organizationId))!;
  const dept = org.departments.find((d) => d.id === cur.departmentId);
  if (dept && cur.budgetType !== 'NOT_DISCLOSED' && cur.estimatedBudget > dept.budget - dept.spent) throw badRequest(`Estimated budget exceeds ${dept.name}'s remaining budget (${round2(dept.budget - dept.spent)}).`);
  const approval: Approval = stamp({ id: newId('ap_'), subject: 'REQUIREMENT_PUBLICATION' as const, subjectId: cur.id, requirementId: cur.id, organizationId: cur.organizationId, ownerUserId: cur.ownerUserId, level: 1, amount: cur.estimatedBudget, status: 'PENDING' as const, requestedBy: req.user!.id });
  await db().transaction(async (tx) => {
    tx.set('approvals', approval);
    tx.update('requirements', cur.id, withStatus(cur, 'PENDING_APPROVAL', req.user!.id));
  });
  const approvers = (await usersWithRole('APPROVING_AUTHORITY', cur.organizationId)).filter((u) => u.id !== req.user!.id);
  await notify(approvers.map((u) => u.id), { event: 'approval.requested', title: `Approval needed: ${cur.reference}`, body: `“${cur.title}” is waiting for publication approval.`, link: '/procurement/approvals', email: true });
  await audit(req, 'requirement.submit', 'requirements', cur.id);
  res.json(await db().get('requirements', cur.id));
}));

r.post('/requirements/:id/publish', requirePerm('requirement:publish'), ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  if (cur.status !== 'APPROVED') throw badRequest('Requirements must be approved before publication.');
  if (Date.parse(cur.bidDeadline) <= now().getTime() + 3600_000) throw badRequest('The bid deadline has passed or is too close. Edit the dates first.');
  const settings = await getSettings();
  const published = await db().update<Requirement>('requirements', cur.id, { ...withStatus(cur, 'PUBLISHED', req.user!.id), publishedAt: nowIso() });
  const open = await db().update<Requirement>('requirements', cur.id, withStatus(published, 'OPEN_FOR_BIDDING', 'system'));
  const invitations = await distribute(open);
  await refreshStatus(open);
  await audit(req, 'requirement.publish', 'requirements', cur.id, { invited: invitations.length, closingSoonHours: settings.closingSoonHours });
  res.json({ requirement: await db().get('requirements', cur.id), invited: invitations.length });
}));

r.post('/requirements/:id/cancel', requireAuth, ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(1000) }), req.body);
  // Once awarded, a purchase order exists: it is cancelled through the PO, not by cancelling the requirement.
  if (['AWARDED', 'COMPLETED', 'CANCELLED'].includes(cur.status)) throw badRequest(`A ${cur.status.toLowerCase()} requirement cannot be cancelled.`);
  await db().transaction(async (tx) => {
    const fresh = (await tx.get<Requirement>('requirements', cur.id))!;
    if (['AWARDED', 'COMPLETED', 'CANCELLED'].includes(fresh.status)) throw conflict(`A ${fresh.status.toLowerCase()} requirement cannot be cancelled.`);
    tx.update('requirements', cur.id, withStatus(fresh, 'CANCELLED', req.user!.id, reason));
    // Pending publication or award approvals lapse with the requirement, so nobody can approve them later.
    const pending = (await tx.list<Approval>('approvals', { where: [['requirementId', '==', cur.id]] })).filter((a) => a.status === 'PENDING');
    for (const a of pending) tx.update('approvals', a.id, { status: 'REJECTED', comment: `Requirement cancelled: ${reason}`, decidedBy: req.user!.id, decidedAt: nowIso(), updatedAt: nowIso() });
  });
  const bids = await db().list<Bid>('bids', { where: [['requirementId', '==', cur.id]] });
  const owners = (await Promise.all(bids.map((b) => db().get<Vendor>('vendors', b.vendorId)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'requirement.cancelled', title: `${cur.reference} cancelled`, body: reason, link: '/vendor/bids' });
  await audit(req, 'requirement.cancel', 'requirements', cur.id, { reason });
  res.json(await db().get('requirements', cur.id));
}));

r.post('/requirements/:id/reopen', requireAuth, ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  const date = z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date and time');
  const input = parse(z.object({ bidDeadline: date, bidOpeningAt: date, reason: z.string().trim().min(5).max(1000) }), req.body);
  if (!['CLOSED', 'UNDER_EVALUATION', 'EXPIRED'].includes(cur.status)) throw badRequest('Only closed or expired requirements without an award can be reopened.');
  if (Date.parse(input.bidDeadline) < now().getTime() + 24 * 3600_000 || Date.parse(input.bidOpeningAt) < Date.parse(input.bidDeadline)) throw badRequest('Give vendors at least 24 hours, and open bids after the new deadline.');
  const amendment: RequirementAmendment = stamp({ id: newId('am_'), requirementId: cur.id, number: cur.amendmentCount + 1, summary: `Reopened: ${input.reason}`, changes: [{ field: 'bidDeadline', from: cur.bidDeadline, to: input.bidDeadline }, { field: 'bidOpeningAt', from: cur.bidOpeningAt, to: input.bidOpeningAt }] }, req.user!.id);
  await db().transaction(async (tx) => {
    const bids = await tx.list<Bid>('bids', { where: [['requirementId', '==', cur.id]] });
    for (const b of bids) if (b.status === 'LOCKED') tx.update('bids', b.id, { status: 'SUBMITTED' });
    tx.set('requirementAmendments', amendment);
    tx.update('requirements', cur.id, { ...withStatus(cur, 'REOPENED', req.user!.id, input.reason), bidDeadline: input.bidDeadline, bidOpeningAt: input.bidOpeningAt, amendmentCount: amendment.number });
  });
  const inv = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', cur.id]] });
  const owners = (await Promise.all(inv.map((i) => db().get<Vendor>('vendors', i.vendorId)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'requirement.reopened', title: `${cur.reference} reopened`, body: `New deadline ${new Date(input.bidDeadline).toLocaleString()}.`, link: `/vendor/opportunities/${cur.id}` });
  await audit(req, 'requirement.reopen', 'requirements', cur.id, input);
  res.json(await refreshStatus((await db().get<Requirement>('requirements', cur.id))!));
}));

// ── Clarifications ───────────────────────────────────────
r.post('/requirements/:id/questions', requirePerm('vendor:bid'), ah(async (req, res) => {
  const reqmt = await db().get<Requirement>('requirements', req.params.id);
  if (!reqmt) throw notFound('Requirement not found');
  const fresh = await refreshStatus(reqmt);
  if (!OPEN_STATUSES.includes(fresh.status) && fresh.status !== 'CLOSING_SOON') throw badRequest('Clarifications are closed for this requirement.');
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  const el = await vendorEligibility(vendor, fresh);
  if (!el.ok) throw forbidden(el.reason);
  const { question } = parse(z.object({ question: z.string().trim().min(5).max(2000) }), req.body);
  const q: RequirementQuestion = stamp({ id: newId('q_'), requirementId: fresh.id, vendorId: vendor!.id, question, public: true }, req.user!.id);
  await db().set('requirementQuestions', q);
  await notify([fresh.ownerUserId], { event: 'clarification.requested', title: `Clarification requested on ${fresh.reference}`, body: question.slice(0, 140), link: `/procurement/requirements/${fresh.id}` });
  res.status(201).json(q);
}));

r.post('/requirements/:id/questions/:qid/answer', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  const { answer } = parse(z.object({ answer: z.string().trim().min(2).max(4000) }), req.body);
  const q = await db().get<RequirementQuestion>('requirementQuestions', req.params.qid);
  if (!q || q.requirementId !== reqmt.id) throw notFound('Question not found');
  const updated = await db().update<RequirementQuestion>('requirementQuestions', q.id, { answer, answeredAt: nowIso(), updatedAt: nowIso() });
  // Answers go to every participating vendor, without naming who asked.
  const inv = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', reqmt.id]] });
  const ids = new Set([...inv.map((i) => i.vendorId), q.vendorId]);
  const owners = (await Promise.all([...ids].map((id) => db().get<Vendor>('vendors', id)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'clarification.answered', title: `Clarification published: ${reqmt.reference}`, body: 'A buyer response was published for this requirement.', link: `/vendor/opportunities/${reqmt.id}` });
  await audit(req, 'requirement.answer', 'requirements', reqmt.id, { questionId: q.id });
  const { vendorId: _v, ...safe } = updated;
  res.json(safe);
}));

// ── Vendor opportunity marketplace ──────────────────────
r.get('/opportunities', requirePerm('vendor:bid'), ah(async (req, res) => {
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  const all = await db().list<Requirement>('requirements');
  const cats = new Map((await db().list<Category>('categories')).map((c) => [c.id, c.name]));
  const myBids = vendor ? await db().list<Bid>('bids', { where: [['vendorId', '==', vendor.id]] }) : [];
  const out = [];
  for (const raw of all) {
    if (![...OPEN_STATUSES, 'CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION', 'AWARD_PENDING_APPROVAL', 'AWARDED', 'COMPLETED', 'EXPIRED'].includes(raw.status)) continue;
    const x = await refreshStatus(raw);
    const el = await vendorEligibility(vendor, x);
    const bid = myBids.find((b) => b.requirementId === x.id);
    const isOpen = OPEN_STATUSES.includes(x.status) || x.status === 'CLOSING_SOON';
    if (!isOpen && !bid) continue;
    if (!el.ok && !bid && !el.invitation) continue;
    out.push({ ...vendorView(x), categoryName: cats.get(x.categoryId), eligible: el.ok, ineligibleReason: el.reason, invitation: el.invitation ?? null, myBidStatus: bid?.status ?? null });
  }
  res.json(paginate(filterOpportunities(out, req.query as Record<string, string | undefined>), req.query));
}));

type OppRow = ReturnType<typeof vendorView> & { categoryName?: string; invitation?: unknown; myBidStatus?: string | null };
/** Shared search / filter / sort for vendor and public procurement listings. */
function filterOpportunities<T extends OppRow>(rows: T[], q: Record<string, string | undefined>) {
  let items = rows;
  if (q.tab === 'invited') items = items.filter((x) => x.invitation);
  if (q.tab === 'recommended') items = items.filter((x) => x.invitation || x.myBidStatus);
  if (q.q) { const s = q.q.toLowerCase(); items = items.filter((x) => `${x.title} ${x.reference} ${x.description}`.toLowerCase().includes(s)); }
  if (q.category) items = items.filter((x) => x.categoryId === q.category || x.subcategoryId === q.category);
  if (q.location) { const l = q.location.toLowerCase(); items = items.filter((x) => x.deliveryLocation.toLowerCase().includes(l)); }
  if (q.minBudget) items = items.filter((x) => x.estimatedBudget != null && x.estimatedBudget >= Number(q.minBudget));
  if (q.maxBudget) items = items.filter((x) => x.estimatedBudget != null && x.estimatedBudget <= Number(q.maxBudget));
  if (q.minQty) items = items.filter((x) => x.quantity >= Number(q.minQty));
  if (q.closesWithinDays) items = items.filter((x) => Date.parse(x.bidDeadline) - now().getTime() <= Number(q.closesWithinDays) * 86400000);
  if (q.sort === 'newest') items.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  else if (q.sort === 'budget') items.sort((a, b) => (b.estimatedBudget ?? 0) - (a.estimatedBudget ?? 0));
  else items.sort((a, b) => a.bidDeadline.localeCompare(b.bidDeadline));
  return items;
}

/** Public "Bulk Procurement" board: open requirements that are not invitation-only. Buyer identity is shown by type only. */
r.get('/public/requirements', ah(async (req, res) => {
  const all = await db().list<Requirement>('requirements');
  const cats = new Map((await db().list<Category>('categories')).map((c) => [c.id, c.name]));
  const orgs = new Map((await db().list<Organization>('organizations')).map((o) => [o.id, o]));
  const bids = await db().list<Bid>('bids');
  const out = [];
  for (const raw of all) {
    if (!OPEN_STATUSES.includes(raw.status) || raw.visibility === 'INVITED_ONLY') continue;
    const x = await refreshStatus(raw);
    if (!OPEN_STATUSES.includes(x.status) && x.status !== 'CLOSING_SOON') continue;
    const org = x.organizationId ? orgs.get(x.organizationId) : null;
    const disclose = x.method === 'REVERSE_AUCTION' || x.method === 'RFQ';
    out.push({
      ...vendorView(x), categoryName: cats.get(x.categoryId),
      buyerType: org ? org.type : 'INDIVIDUAL', buyerVerified: org?.verificationStatus === 'VERIFIED',
      bidCount: disclose ? bids.filter((b) => b.requirementId === x.id && ['SUBMITTED', 'LOCKED'].includes(b.status)).length : null,
    });
  }
  res.json(paginate(filterOpportunities(out, req.query as Record<string, string | undefined>), req.query));
}));

/** Close bidding early (RFQ and direct procurement only: sealed bids and auctions keep their published deadline). */
r.post('/requirements/:id/close', requireAuth, ah(async (req, res) => {
  const cur = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, cur);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Give a reason for closing early').max(500) }), req.body);
  if (!OPEN_STATUSES.includes(cur.status) && cur.status !== 'CLOSING_SOON') throw badRequest('Bidding is not open.');
  if (!['RFQ', 'DIRECT'].includes(cur.method)) throw conflict('Sealed bids, RFPs and reverse auctions must run until their published deadline.');
  const at = nowIso();
  await db().transaction(async (tx) => {
    const bids = await tx.list<Bid>('bids', { where: [['requirementId', '==', cur.id]] });
    for (const b of bids) if (b.status === 'SUBMITTED') tx.update('bids', b.id, { status: 'LOCKED', updatedAt: at });
    tx.update('requirements', cur.id, { ...withStatus(cur, 'CLOSED', req.user!.id, `Closed early: ${reason}`), bidDeadline: at, bidOpeningAt: at });
  });
  const inv = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', cur.id]] });
  const owners = (await Promise.all(inv.map((i) => db().get<Vendor>('vendors', i.vendorId)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'requirement.closed', title: `${cur.reference}: bidding closed`, body: `The buyer closed bidding early. Reason: ${reason}`, link: `/vendor/opportunities/${cur.id}` });
  await audit(req, 'requirement.close_early', 'requirements', cur.id, { reason });
  res.json(await db().get('requirements', cur.id));
}));

r.get('/opportunities/:id', requirePerm('vendor:bid'), ah(async (req, res) => {
  const raw = await db().get<Requirement>('requirements', req.params.id);
  if (!raw || ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'].includes(raw.status)) throw notFound('Opportunity not found');
  const x = await refreshStatus(raw);
  const vendor = req.user!.vendorId ? await db().get<Vendor>('vendors', req.user!.vendorId) : null;
  const el = await vendorEligibility(vendor, x);
  const [bid] = vendor ? await db().list<Bid>('bids', { where: [['requirementId', '==', x.id], ['vendorId', '==', vendor.id]], limit: 1 }) : [];
  if (!el.ok && !bid && !el.invitation) throw notFound('Opportunity not found');
  const questions = (await db().list<RequirementQuestion>('requirementQuestions', { where: [['requirementId', '==', x.id]] }))
    .filter((q) => (q.public && q.answer) || q.vendorId === vendor?.id)
    .map(({ vendorId, ...q }) => ({ ...q, mine: vendorId === vendor?.id }));
  const amendments = await db().list<RequirementAmendment>('requirementAmendments', { where: [['requirementId', '==', x.id]] });
  const category = await db().get<Category>('categories', x.categoryId);
  res.json({ requirement: { ...vendorView(x), categoryName: category?.name }, eligible: el.ok, ineligibleReason: el.reason, invitation: el.invitation ?? null, questions, amendments, serverTime: nowIso() });
}));

r.post('/opportunities/:id/respond', requirePerm('vendor:bid'), ah(async (req, res) => {
  const { accept } = parse(z.object({ accept: z.boolean() }), req.body);
  const vendorId = req.user!.vendorId;
  if (!vendorId) throw forbidden();
  const [inv] = await db().list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', req.params.id], ['vendorId', '==', vendorId]], limit: 1 });
  if (!inv) throw notFound('Invitation not found');
  const [bid] = await db().list<Bid>('bids', { where: [['requirementId', '==', req.params.id], ['vendorId', '==', vendorId]], limit: 1 });
  if (!accept && bid && bid.status === 'SUBMITTED') throw badRequest('Withdraw your bid before declining.');
  const updated = await db().update<RequirementInvitation>('requirementInvitations', inv.id, { status: accept ? 'ACCEPTED' : 'DECLINED', respondedAt: nowIso(), updatedAt: nowIso() });
  await audit(req, accept ? 'invitation.accept' : 'invitation.decline', 'requirementInvitations', inv.id);
  res.json(updated);
}));

export default r;
