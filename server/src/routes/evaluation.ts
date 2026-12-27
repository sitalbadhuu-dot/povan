// Bid opening, committee scoring, weighted comparative statement, award recommendation,
// multi-level approvals and purchase-order generation on award.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, requireAuth } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, now, nowIso, parse, stamp } from '../lib/core';
import { audit, getSettings, notify, usersWithRole } from '../lib/services';
import { scoreSchema, weightsSchema } from '../../../shared/schemas';
import { bidLines, feeOn, requirementItems, scoreBids, type ScoringInput } from '../../../shared/calc';
import type { Approval, Bid, Clarification, Evaluation, EvaluationScore, Organization, PurchaseOrder, Requirement, RequirementStatus, User, Vendor } from '../../../shared/types';
import { assertCanManage, loadRequirementForBuyer, VALID_BID_STATUSES } from './procurementAccess';
import { comparativePdf } from '../lib/pdf';

const r = Router();
const SECOND_LEVEL_ABOVE = 1_000_000;

function assertOpened(reqmt: Requirement) {
  const t = now().getTime();
  if (t < Date.parse(reqmt.bidDeadline) || t < Date.parse(reqmt.bidOpeningAt)) throw conflict(`Bids can be opened from ${new Date(reqmt.bidOpeningAt).toLocaleString()}.`);
}

const withStatus = (req: Requirement, status: RequirementStatus, by: string, note?: string): Partial<Requirement> => ({ status, updatedAt: nowIso(), statusHistory: [...req.statusHistory, { status, at: nowIso(), by, note }] });

/** A multi-line quotation is only as compliant as its weakest line. */
function worstCompliance(b: Bid) {
  const ls = bidLines(b);
  return ls.some((l) => l.compliance === 'NON_COMPLIANT') ? 'NON_COMPLIANT' : ls.some((l) => l.compliance === 'PARTIAL') ? 'PARTIAL' : 'FULL';
}

async function buildStatement(reqmt: Requirement) {
  const bids = (await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] })).filter((b) => (VALID_BID_STATUSES as readonly string[]).includes(b.status) || b.status === 'DISQUALIFIED');
  const scores = await db().list<EvaluationScore>('evaluationScores', { where: [['requirementId', '==', reqmt.id]] });
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  const inputs: ScoringInput[] = bids.map((b) => {
    const s = scores.filter((x) => x.bidId === b.id && x.submitted);
    const avg = (f: (x: EvaluationScore) => number) => (s.length ? s.reduce((t, x) => t + f(x), 0) / s.length : undefined);
    const v = vendors.get(b.vendorId)!;
    return {
      bidId: b.id, vendorId: b.vendorId, vendorName: v?.businessName ?? 'Vendor', total: b.pricing.total, warrantyMonths: b.warrantyMonths, deliveryDays: b.deliveryDays, compliance: worstCompliance(b),
      technicalScore: avg((x) => x.technicalScore), experienceScore: avg((x) => x.experienceScore),
      technicalPass: b.status === 'DISQUALIFIED' ? false : s.length ? s.every((x) => x.technicalPass) : undefined,
      vendorYears: v?.yearsInBusiness ?? 0, vendorRating: v?.rating ?? 0,
    };
  });
  const results = inputs.length ? scoreBids(inputs, reqmt.weights) : [];
  return { bids, scores, vendors, results };
}

r.get('/requirements/:id/evaluation', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertOpened(reqmt);
  if (reqmt.status === 'CLOSED') await db().update('requirements', reqmt.id, withStatus(reqmt, 'UNDER_EVALUATION', req.user!.id, 'Bids opened'));
  const { bids, scores, vendors, results } = await buildStatement(reqmt);
  const evaluation = (await db().list<Evaluation>('evaluations', { where: [['requirementId', '==', reqmt.id]], limit: 1 }))[0] ?? null;
  const evaluators = await Promise.all([...new Set(scores.map((s) => s.evaluatorId))].map((id) => db().get<User>('users', id)));
  res.json({
    requirement: (await db().get('requirements', reqmt.id)),
    weights: reqmt.weights,
    rows: bids.map((b) => {
      const v = vendors.get(b.vendorId);
      return { bid: b, vendor: v ? { id: v.id, businessName: v.businessName, status: v.status, rating: v.rating, yearsInBusiness: v.yearsInBusiness, completedContracts: v.completedContracts } : null, result: results.find((x) => x.bidId === b.id) ?? null };
    }),
    scores: scores.map((s) => ({ ...s, evaluatorName: evaluators.find((e) => e?.id === s.evaluatorId)?.name })),
    myScores: scores.filter((s) => s.evaluatorId === req.user!.id),
    evaluation,
    canScore: can(req.user, 'evaluation:score'),
    canRecommend: can(req.user, 'award:recommend'),
  });
}));

r.put('/requirements/:id/evaluation/weights', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  const weights = parse(weightsSchema, req.body);
  const anyScored = (await db().list<EvaluationScore>('evaluationScores', { where: [['requirementId', '==', reqmt.id]] })).some((s) => s.submitted);
  // Weights are part of the published criteria: changing them after scores begin would be unfair.
  if (reqmt.publishedAt && (reqmt.status !== 'DRAFT')) throw conflict('Evaluation weights are fixed once the requirement is published.');
  if (anyScored) throw conflict('Weights cannot change after scores are submitted.');
  const updated = await db().update<Requirement>('requirements', reqmt.id, { weights, updatedAt: nowIso() });
  await audit(req, 'evaluation.weights', 'requirements', reqmt.id, { weights });
  res.json(updated);
}));

r.put('/requirements/:id/evaluation/scores/:bidId', requireAuth, ah(async (req, res) => {
  if (!can(req.user, 'evaluation:score')) throw forbidden('Only evaluation committee members can score bids.');
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertOpened(reqmt);
  if (['AWARDED', 'CANCELLED', 'AWARD_PENDING_APPROVAL'].includes(reqmt.status)) throw conflict('Evaluation is closed.');
  const input = parse(scoreSchema, req.body);
  const bid = await db().get<Bid>('bids', req.params.bidId);
  if (!bid || bid.requirementId !== reqmt.id) throw notFound('Bid not found');
  const id = `${reqmt.id}_${bid.id}_${req.user!.id}`;
  const saved = await db().transaction(async (tx) => {
    const cur = await tx.get<EvaluationScore>('evaluationScores', id);
    if (cur?.submitted) throw conflict('You already submitted this score. Submitted evaluations cannot be modified.');
    const doc: EvaluationScore = { ...(cur ?? stamp({ id, requirementId: reqmt.id, bidId: bid.id, evaluatorId: req.user!.id }, req.user!.id)), technicalPass: input.technicalPass, technicalScore: input.technicalScore, experienceScore: input.experienceScore, comment: input.comment, submitted: input.submit, updatedAt: nowIso() } as EvaluationScore;
    tx.set('evaluationScores', doc);
    return doc;
  });
  if (saved.submitted) await audit(req, 'evaluation.score_submit', 'bids', bid.id, { technicalPass: saved.technicalPass, technicalScore: saved.technicalScore });
  res.json(saved);
}));

r.post('/requirements/:id/bids/:bidId/disqualify', requireAuth, ah(async (req, res) => {
  if (!can(req.user, 'award:recommend')) throw forbidden();
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  assertOpened(reqmt);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(1000) }), req.body);
  // After a recommendation the bids are frozen: disqualifying the recommended or awarded bid would bypass the approvers.
  if (['AWARD_PENDING_APPROVAL', 'AWARDED', 'COMPLETED', 'CANCELLED'].includes(reqmt.status)) throw conflict('Evaluation is closed for this requirement.');
  const bid = await db().get<Bid>('bids', req.params.bidId);
  if (!bid || bid.requirementId !== reqmt.id || !(VALID_BID_STATUSES as readonly string[]).includes(bid.status)) throw notFound('Bid not found');
  // The bid itself is preserved: only its status and the reason are recorded.
  const updated = await db().update<Bid>('bids', bid.id, { status: 'DISQUALIFIED', disqualificationReason: reason, updatedAt: nowIso() });
  await audit(req, 'bid.disqualify', 'bids', bid.id, { reason });
  res.json(updated);
}));

// ── Buyer actions on opened quotations: shortlist, reject, clarify, negotiate ──
async function loadOpenedBid(req: Request) {
  if (!can(req.user, 'award:recommend')) throw forbidden();
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  assertOpened(reqmt);
  if (['AWARDED', 'CANCELLED', 'AWARD_PENDING_APPROVAL', 'COMPLETED'].includes(reqmt.status)) throw conflict('Evaluation is closed for this requirement.');
  const bid = await db().get<Bid>('bids', req.params.bidId);
  if (!bid || bid.requirementId !== reqmt.id) throw notFound('Bid not found');
  const vendor = await db().get<Vendor>('vendors', bid.vendorId);
  return { reqmt, bid, vendor };
}

r.post('/requirements/:id/bids/:bidId/shortlist', requireAuth, ah(async (req, res) => {
  const { reqmt, bid, vendor } = await loadOpenedBid(req);
  if (!['LOCKED', 'SUBMITTED'].includes(bid.status)) throw conflict(`A ${bid.status.toLowerCase()} quotation cannot be shortlisted.`);
  const updated = await db().update<Bid>('bids', bid.id, { status: 'SHORTLISTED', shortlistedAt: nowIso(), updatedAt: nowIso() });
  if (reqmt.status === 'CLOSED') await db().update('requirements', reqmt.id, withStatus(reqmt, 'UNDER_EVALUATION', req.user!.id, 'Evaluation started'));
  if (vendor) await notify([vendor.ownerUserId], { event: 'bid.shortlisted', title: `You are shortlisted on ${reqmt.reference}`, body: 'Your quotation was shortlisted. The buyer may contact you for clarification or negotiation.', link: `/vendor/opportunities/${reqmt.id}`, email: true });
  await audit(req, 'bid.shortlist', 'bids', bid.id, { requirementId: reqmt.id });
  res.json(updated);
}));

r.post('/requirements/:id/bids/:bidId/unshortlist', requireAuth, ah(async (req, res) => {
  const { reqmt, bid } = await loadOpenedBid(req);
  if (bid.status !== 'SHORTLISTED') throw conflict('This quotation is not shortlisted.');
  const updated = await db().update<Bid>('bids', bid.id, { status: 'LOCKED', updatedAt: nowIso() });
  await audit(req, 'bid.unshortlist', 'bids', bid.id, { requirementId: reqmt.id });
  res.json(updated);
}));

r.post('/requirements/:id/bids/:bidId/reject', requireAuth, ah(async (req, res) => {
  const { reqmt, bid, vendor } = await loadOpenedBid(req);
  const { reason } = parse(z.object({ reason: z.string().trim().min(5, 'Give a reason (min 5 characters)').max(1000) }), req.body);
  if (!['LOCKED', 'SUBMITTED', 'SHORTLISTED'].includes(bid.status)) throw conflict(`A ${bid.status.toLowerCase()} quotation cannot be rejected.`);
  // The quotation content is never altered: only its status and the recorded reason.
  const updated = await db().update<Bid>('bids', bid.id, { status: 'REJECTED', rejectionReason: reason, updatedAt: nowIso() });
  if (vendor) await notify([vendor.ownerUserId], { event: 'bid.rejected', title: `${reqmt.reference}: quotation not accepted`, body: `Reason: ${reason}`, link: '/vendor/bids', email: true });
  await audit(req, 'bid.reject', 'bids', bid.id, { reason });
  res.json(updated);
}));

r.get('/requirements/:id/clarifications', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertOpened(reqmt);
  res.json((await db().list<Clarification>('clarifications', { where: [['requirementId', '==', reqmt.id]] })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
}));

r.post('/requirements/:id/bids/:bidId/clarifications', requireAuth, ah(async (req, res) => {
  const { reqmt, bid, vendor } = await loadOpenedBid(req);
  const { message } = parse(z.object({ message: z.string().trim().min(5, 'Write your question (min 5 characters)').max(3000) }), req.body);
  const doc: Clarification = stamp({ id: newId('cl_'), requirementId: reqmt.id, bidId: bid.id, vendorId: bid.vendorId, askedBy: req.user!.id, message }, req.user!.id);
  await db().set('clarifications', doc);
  if (vendor) await notify([vendor.ownerUserId], { event: 'clarification.requested', title: `Clarification requested on ${reqmt.reference}`, body: message.slice(0, 160), link: `/vendor/opportunities/${reqmt.id}`, email: true });
  await audit(req, 'clarification.request', 'bids', bid.id);
  res.status(201).json(doc);
}));

/** Opens a negotiation round: shortlisted vendors may each submit one improved offer before the deadline. */
r.post('/requirements/:id/negotiation', requireAuth, ah(async (req, res) => {
  if (!can(req.user, 'award:recommend')) throw forbidden();
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  assertOpened(reqmt);
  if (!['CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION'].includes(reqmt.status)) throw conflict('Negotiation is only possible during evaluation.');
  if (reqmt.method === 'REVERSE_AUCTION') throw conflict('Reverse auctions are already price-competitive; negotiation is not available.');
  const { deadline, note } = parse(z.object({ deadline: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'), note: z.string().trim().min(5, 'Explain what you would like vendors to improve').max(1000) }), req.body);
  if (Date.parse(deadline) < now().getTime() + 3600_000) throw badRequest('Give vendors at least one hour to respond.');
  const shortlisted = (await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] })).filter((b) => b.status === 'SHORTLISTED');
  if (!shortlisted.length) throw badRequest('Shortlist at least one quotation before opening negotiation.');
  const round = (reqmt.negotiation?.round ?? 0) + 1;
  const updated = await db().update<Requirement>('requirements', reqmt.id, { ...withStatus(reqmt, 'NEGOTIATION', req.user!.id, `Negotiation round ${round}`), negotiation: { round, deadline, note, openedBy: req.user!.id, openedAt: nowIso() } });
  const owners = (await Promise.all(shortlisted.map((b) => db().get<Vendor>('vendors', b.vendorId)))).filter(Boolean).map((v) => v!.ownerUserId);
  await notify(owners, { event: 'negotiation.opened', title: `Negotiation invited: ${reqmt.reference}`, body: `${note} Respond by ${new Date(deadline).toLocaleString()}.`, link: `/vendor/opportunities/${reqmt.id}`, email: true });
  await audit(req, 'negotiation.open', 'requirements', reqmt.id, { round, deadline, vendors: shortlisted.length });
  res.json(updated);
}));

r.post('/requirements/:id/negotiation/close', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  if (reqmt.status !== 'NEGOTIATION' || !reqmt.negotiation) throw conflict('No negotiation is open.');
  const updated = await db().update<Requirement>('requirements', reqmt.id, { ...withStatus(reqmt, 'UNDER_EVALUATION', req.user!.id, `Negotiation round ${reqmt.negotiation.round} closed`), negotiation: { ...reqmt.negotiation, closed: true } });
  await audit(req, 'negotiation.close', 'requirements', reqmt.id);
  res.json(updated);
}));

r.post('/requirements/:id/recommend', requireAuth, ah(async (req, res) => {
  if (!can(req.user, 'award:recommend')) throw forbidden();
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertCanManage(req.user!, reqmt);
  assertOpened(reqmt);
  if (!['CLOSED', 'UNDER_EVALUATION', 'NEGOTIATION'].includes(reqmt.status)) throw conflict('This requirement is not under evaluation.');
  const { bidId, note } = parse(z.object({ bidId: z.string().min(1), note: z.string().trim().min(10, 'Justify the recommendation (min 10 characters)').max(3000) }), req.body);
  const { results } = await buildStatement(reqmt);
  const pick = results.find((x) => x.bidId === bidId);
  if (!pick) throw badRequest('Bid not found in the comparative statement.');
  if (!pick.technicalPass) throw badRequest('A technically non-compliant or disqualified bid cannot be recommended.');
  const settings = await getSettings();
  const levels = reqmt.organizationId ? (pick.total > SECOND_LEVEL_ABOVE ? 2 : 1) : 1;
  const existing = (await db().list<Evaluation>('evaluations', { where: [['requirementId', '==', reqmt.id]], limit: 1 }))[0];
  const evaluation: Evaluation = { ...(existing ?? stamp({ id: newId('ev_'), requirementId: reqmt.id }, req.user!.id)), weights: reqmt.weights, results, recommendedBidId: bidId, recommendationNote: note, status: 'RECOMMENDED', updatedAt: nowIso() } as Evaluation;
  const approval: Approval = stamp({ id: newId('ap_'), subject: 'AWARD' as const, subjectId: bidId, requirementId: reqmt.id, organizationId: reqmt.organizationId, ownerUserId: reqmt.ownerUserId, level: 1, amount: pick.total, status: 'PENDING' as const, requestedBy: req.user!.id }, req.user!.id);
  await db().transaction(async (tx) => {
    tx.set('evaluations', evaluation);
    tx.set('approvals', approval);
    tx.update('requirements', reqmt.id, { ...withStatus(reqmt, 'AWARD_PENDING_APPROVAL', req.user!.id, `Recommended ${pick.vendorName}`), ...(reqmt.negotiation ? { negotiation: { ...reqmt.negotiation, closed: true } } : {}) });
  });
  const approvers = reqmt.organizationId ? (await usersWithRole('APPROVING_AUTHORITY', reqmt.organizationId)).filter((u) => u.id !== req.user!.id).map((u) => u.id) : [reqmt.ownerUserId];
  await notify(approvers, { event: 'approval.requested', title: `Award approval needed: ${reqmt.reference}`, body: `Recommendation ready for “${reqmt.title}”${levels > 1 ? ' (2 approval levels)' : ''}.`, link: '/procurement/approvals', email: true });
  await audit(req, 'award.recommend', 'requirements', reqmt.id, { bidId, weightedTotal: pick.weightedTotal, threshold: settings.awardApprovalThreshold });
  res.json({ evaluation, approval });
}));

r.get('/requirements/:id/comparative.pdf', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  assertOpened(reqmt);
  const { bids, vendors, results } = await buildStatement(reqmt);
  const settings = await getSettings();
  const evaluation = (await db().list<Evaluation>('evaluations', { where: [['requirementId', '==', reqmt.id]], limit: 1 }))[0];
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="comparative-${reqmt.reference}.pdf"`);
  comparativePdf(res, { settings, requirement: reqmt, bids, vendors, results, recommendedBidId: evaluation?.recommendedBidId, note: evaluation?.recommendationNote });
}));

// ── Approvals ────────────────────────────────────────────
function canDecide(u: User, a: Approval) {
  if (a.delegatedTo) return a.delegatedTo === u.id;
  const perm = a.subject === 'AWARD' ? 'award:approve' : 'requirement:approve';
  if (!can(u, perm)) return false;
  if (a.organizationId) return u.organizationId === a.organizationId && u.roles.includes('APPROVING_AUTHORITY');
  return a.ownerUserId === u.id || isAdmin(u);
}

r.get('/approvals', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  const all = await db().list<Approval>('approvals');
  const mine = all.filter((a) => canDecide(u, a) || a.requestedBy === u.id || (a.organizationId && a.organizationId === u.organizationId && u.roles.includes('ORGANIZATION_ADMIN')));
  const reqs = new Map<string, Requirement | null>();
  for (const a of mine) if (!reqs.has(a.requirementId)) reqs.set(a.requirementId, await db().get<Requirement>('requirements', a.requirementId));
  const items = mine.map((a) => ({ ...a, canDecide: a.status === 'PENDING' && canDecide(u, a) && (a.requestedBy !== u.id || !a.organizationId), requirementRef: reqs.get(a.requirementId)?.reference, requirementTitle: reqs.get(a.requirementId)?.title }));
  items.sort((a, b) => Number(b.canDecide) - Number(a.canDecide) || b.createdAt.localeCompare(a.createdAt));
  res.json(items);
}));

r.post('/approvals/:id/delegate', requireAuth, ah(async (req, res) => {
  const a = await db().get<Approval>('approvals', req.params.id);
  if (!a || a.status !== 'PENDING' || !canDecide(req.user!, a)) throw notFound('Approval not found');
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
  const [to] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  if (!to || to.id === req.user!.id || !to.roles.includes('APPROVING_AUTHORITY') || to.organizationId !== a.organizationId) throw badRequest('Delegate to another approving authority in the same organization.');
  const updated = await db().update<Approval>('approvals', a.id, { delegatedTo: to.id, updatedAt: nowIso() });
  await notify([to.id], { event: 'approval.delegated', title: 'Approval delegated to you', body: `${req.user!.name} delegated an approval to you.`, link: '/procurement/approvals' });
  await audit(req, 'approval.delegate', 'approvals', a.id, { to: to.id });
  res.json(updated);
}));

r.post('/approvals/:id/decide', requireAuth, ah(async (req, res) => {
  const { decision, comment } = parse(z.object({ decision: z.enum(['APPROVE', 'REJECT', 'RETURN']), comment: z.string().trim().max(2000).default('') }), req.body);
  const a = await db().get<Approval>('approvals', req.params.id);
  if (!a) throw notFound('Approval not found');
  if (!canDecide(req.user!, a)) throw forbidden('You do not have authority to decide this approval.');
  if (a.organizationId && a.requestedBy === req.user!.id) throw forbidden('Separation of duties: you cannot approve your own request.');
  if (a.status !== 'PENDING') throw conflict('This approval has already been decided.');
  if (a.level > 1) {
    const prior = (await db().list<Approval>('approvals', { where: [['requirementId', '==', a.requirementId], ['subjectId', '==', a.subjectId]] })).filter((x) => x.level < a.level);
    if (prior.some((x) => x.decidedBy === req.user!.id)) throw forbidden('A different approver must decide the next approval level.');
  }
  if (decision !== 'APPROVE' && comment.length < 5) throw badRequest('Give a reason when rejecting or returning.');
  const reqmt = (await db().get<Requirement>('requirements', a.requirementId))!;
  const settings = await getSettings();
  const status = decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'RETURNED';

  const out = await db().transaction(async (tx) => {
    const cur = (await tx.get<Approval>('approvals', a.id))!;
    if (cur.status !== 'PENDING') throw conflict('This approval has already been decided.');
    const rq = (await tx.get<Requirement>('requirements', a.requirementId))!;
    // The requirement must still be waiting for this decision (it may have been cancelled or returned meanwhile).
    const waitingFor: RequirementStatus = a.subject === 'AWARD' ? 'AWARD_PENDING_APPROVAL' : 'PENDING_APPROVAL';
    if (rq.status !== waitingFor) throw conflict(`This approval no longer applies: the requirement is ${rq.status.toLowerCase().replace(/_/g, ' ')}.`);
    if (a.subject === 'AWARD') {
      const winnerBid = await tx.get<Bid>('bids', a.subjectId);
      if (!winnerBid || !(VALID_BID_STATUSES as readonly string[]).includes(winnerBid.status)) throw conflict('The recommended quotation is no longer valid.');
    }
    tx.update('approvals', a.id, { status, decidedBy: req.user!.id, decidedAt: nowIso(), comment, updatedAt: nowIso() });
    if (a.subject === 'REQUIREMENT_PUBLICATION') {
      tx.update('requirements', rq.id, withStatus(rq, decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'DRAFT', req.user!.id, comment || undefined));
      return { po: null, next: null };
    }
    // AWARD
    if (decision !== 'APPROVE') {
      const [ev] = await tx.list<Evaluation>('evaluations', { where: [['requirementId', '==', rq.id]], limit: 1 });
      if (ev) tx.update('evaluations', ev.id, { status: 'RETURNED', updatedAt: nowIso() });
      tx.update('requirements', rq.id, withStatus(rq, 'UNDER_EVALUATION', req.user!.id, `Award ${status.toLowerCase()}: ${comment}`));
      return { po: null, next: null };
    }
    const needsSecond = Boolean(rq.organizationId) && a.amount > SECOND_LEVEL_ABOVE && a.level === 1;
    if (needsSecond) {
      const next: Approval = stamp({ id: newId('ap_'), subject: 'AWARD' as const, subjectId: a.subjectId, requirementId: a.requirementId, organizationId: a.organizationId, ownerUserId: a.ownerUserId, level: 2, amount: a.amount, status: 'PENDING' as const, requestedBy: a.requestedBy }, req.user!.id);
      tx.set('approvals', next);
      return { po: null, next };
    }
    const bids = await tx.list<Bid>('bids', { where: [['requirementId', '==', rq.id]] });
    const winner = bids.find((b) => b.id === a.subjectId)!;
    const vendor = (await tx.get<Vendor>('vendors', winner.vendorId))!;
    const owner = (await tx.get<User>('users', rq.ownerUserId))!;
    const org = rq.organizationId ? await tx.get<Organization>('organizations', rq.organizationId) : null;
    const [ev] = await tx.list<Evaluation>('evaluations', { where: [['requirementId', '==', rq.id]], limit: 1 });
    for (const b of bids) {
      if (b.id === winner.id) tx.update('bids', b.id, { status: 'AWARDED', updatedAt: nowIso() });
      else if ((VALID_BID_STATUSES as readonly string[]).includes(b.status)) tx.update('bids', b.id, { status: 'NOT_SELECTED', updatedAt: nowIso() });
    }
    const poNumber = await nextRef(tx, 'po', 'PO');
    const p = winner.pricing;
    const po: PurchaseOrder = stamp({
      id: newId('po_'), poNumber, requirementId: rq.id, requirementRef: rq.reference, bidId: winner.id, vendorId: vendor.id, ownerUserId: rq.ownerUserId, organizationId: rq.organizationId,
      buyerName: org?.name ?? owner.name, vendorName: vendor.businessName,
      // The PO preserves the accepted quotation exactly: every priced line, at the awarded price.
      items: bidLines(winner).map((l) => ({ description: l.productOffered, brand: l.brand, model: l.model, quantity: l.quantity, unit: requirementItems(rq).find((it) => it.id === l.itemId)?.unit ?? rq.unit, unitPrice: l.unitPrice, receivedQty: 0, rejectedQty: 0 })),
      subtotal: p.lineTotal, discount: p.discount, tax: p.tax, shipping: p.shipping, additionalCosts: p.additionalCosts, total: p.total,
      deliveryLocation: rq.deliveryLocation, deliveryDeadline: rq.deliveryDeadline, paymentTerms: winner.paymentTerms, warranty: `${winner.warrantyMonths} months`,
      terms: `${rq.specialConditions ?? 'Goods must match the awarded quotation and requirement specifications. Payment after acceptance per payment terms.'}${settings.fees.awardFeePercent > 0 ? ` Platform award fee: ${settings.fees.awardFeePercent}% of the PO value (NPR ${feeOn(p.total, settings.fees.awardFeePercent).toLocaleString('en-IN')}), payable by the vendor.` : ''}`,
      status: 'APPROVED' as const, history: [{ status: 'APPROVED' as const, at: nowIso(), by: req.user!.id, note: 'Generated on award approval' }],
      signatures: [{ role: 'Approving Authority', name: req.user!.name, at: nowIso() }],
    }, req.user!.id);
    tx.set('purchaseOrders', po);
    if (ev) tx.update('evaluations', ev.id, { status: 'APPROVED', updatedAt: nowIso() });
    tx.update('requirements', rq.id, { ...withStatus(rq, 'AWARDED', req.user!.id, comment || 'Award approved'), awardedBidId: winner.id, awardedVendorId: vendor.id, purchaseOrderId: po.id });
    return { po, next: null, winner, bids };
  });

  if (out.next) {
    const approvers = (await usersWithRole('APPROVING_AUTHORITY', a.organizationId)).filter((u) => u.id !== req.user!.id && u.id !== a.requestedBy);
    await notify(approvers.map((u) => u.id), { event: 'approval.requested', title: `Second-level approval: ${reqmt.reference}`, body: 'An award above the threshold needs a second approval.', link: '/procurement/approvals' });
  }
  if (out.po && 'winner' in out && out.winner) {
    const vendors = await db().list<Vendor>('vendors');
    const owners = new Map(vendors.map((v) => [v.id, v.ownerUserId]));
    await notify([owners.get(out.winner.vendorId)!], { event: 'bid.awarded', title: `Congratulations — ${reqmt.reference} awarded to you`, body: `Purchase order ${out.po.poNumber} will be issued shortly.`, link: '/vendor/purchase-orders', email: true });
    const losers = out.bids!.filter((b) => b.id !== out.winner!.id && b.status !== 'DRAFT' && b.status !== 'WITHDRAWN').map((b) => owners.get(b.vendorId)!);
    // "Not selected" notices never reveal the winner's identity or price.
    await notify(losers, { event: 'bid.not_selected', title: `${reqmt.reference}: not selected`, body: 'Thank you for your quotation. Another offer was selected for this requirement.', link: '/vendor/bids', email: true });
  }
  await notify([a.requestedBy, reqmt.ownerUserId], { event: 'approval.decided', title: `${a.subject === 'AWARD' ? 'Award' : 'Publication'} ${status.toLowerCase()}: ${reqmt.reference}`, body: comment || `Decision by ${req.user!.name}.`, link: `/procurement/requirements/${reqmt.id}` });
  await audit(req, `approval.${decision.toLowerCase()}`, 'approvals', a.id, { subject: a.subject, requirementId: a.requirementId, level: a.level, comment });
  res.json({ approval: await db().get('approvals', a.id), purchaseOrder: out.po });
}));

export type { Request };
export default r;
