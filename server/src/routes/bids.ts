// Vendor bidding: drafts, submission, revision (versioned), withdrawal, reverse-auction decrements,
// and the buyer's sealed view of bids.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Tx } from '../db';
import { requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, now, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, notify } from '../lib/services';
import { bidSchema, type BidInput } from '../../../shared/schemas';
import { bidLines, calcBidPricing, calcBidPricingLines, requirementItems, round2 } from '../../../shared/calc';
import type { Bid, BidLine, BidRevision, Clarification, Requirement, StoredFile, Vendor } from '../../../shared/types';
import { loadRequirementForBuyer, OPEN_STATUSES, refreshStatus, VALID_BID_STATUSES, vendorEligibility } from './procurementAccess';
import { publicVendor } from './catalog';

const r = Router();

async function vendorContext(req: Request, requirementId: string, tx?: Tx) {
  const vendorId = req.user!.vendorId;
  if (!vendorId) throw forbidden('Register your vendor business first.');
  const vendor = tx ? await tx.get<Vendor>('vendors', vendorId) : await db().get<Vendor>('vendors', vendorId);
  const raw = tx ? await tx.get<Requirement>('requirements', requirementId) : await db().get<Requirement>('requirements', requirementId);
  if (!raw) throw notFound('Requirement not found');
  return { vendor: vendor!, requirement: raw };
}

/** Deadline is enforced against the server clock, never the browser's. */
function assertBiddingOpen(reqmt: Requirement) {
  if (!OPEN_STATUSES.includes(reqmt.status) && reqmt.status !== 'CLOSING_SOON') throw conflict('Bidding is not open for this requirement.');
  if (now().getTime() >= Date.parse(reqmt.bidDeadline)) throw conflict('The bid submission deadline has passed. Bids are locked.');
}

function snapshot(b: Bid): BidRevision['snapshot'] {
  return { line: b.line, lines: b.lines, pricing: b.pricing, warrantyMonths: b.warrantyMonths, deliveryDays: b.deliveryDays, paymentTerms: b.paymentTerms, validityDays: b.validityDays };
}

async function validateDocs(userId: string, input: BidInput, tx: Tx) {
  for (const d of input.documents) {
    const f = await tx.get<StoredFile>('files', d.fileId);
    if (!f || f.ownerUserId !== userId) throw badRequest(`Document ${d.fileName} was not uploaded by you.`);
  }
}

/** One priced line per requirement item, each for the full quantity. */
function normaliseLines(requirement: Requirement, input: BidInput): BidLine[] {
  const items = requirementItems(requirement);
  const given = input.lines?.length ? input.lines : input.line ? [input.line] : [];
  if (items.length === 1) {
    const l = given[0];
    if (!l) throw badRequest('Price the requested item.');
    if (l.quantity < items[0].quantity) throw badRequest(`Quote the full quantity of ${items[0].quantity} ${items[0].unit}.`);
    return [{ ...l, itemId: items[0].id }];
  }
  return items.map((item) => {
    const l = given.find((g) => g.itemId === item.id);
    if (!l) throw badRequest(`Price every line item: "${item.name}" is missing.`);
    if (l.quantity < item.quantity) throw badRequest(`Quote the full quantity of ${item.quantity} ${item.unit} for "${item.name}".`);
    return { ...l, itemId: item.id };
  });
}

r.get('/requirements/:id/my-bid', requirePerm('vendor:bid'), ah(async (req, res) => {
  const vendorId = req.user!.vendorId;
  if (!vendorId) return res.json({ bid: null, revisions: [] });
  const [bid] = await db().list<Bid>('bids', { where: [['requirementId', '==', req.params.id], ['vendorId', '==', vendorId]], limit: 1 });
  const revisions = bid ? (await db().list<BidRevision>('bidRevisions', { where: [['bidId', '==', bid.id]] })).sort((a, b) => b.version - a.version) : [];
  let auction = null;
  const reqmt = await db().get<Requirement>('requirements', req.params.id);
  if (bid && reqmt?.method === 'REVERSE_AUCTION') {
    // Vendors see their own rank and the current best price, never competitor identities.
    const all = (await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] })).filter((b) => (VALID_BID_STATUSES as readonly string[]).includes(b.status)).sort((a, b) => a.pricing.total - b.pricing.total);
    auction = { lowestTotal: all[0]?.pricing.total ?? null, myRank: all.findIndex((b) => b.id === bid.id) + 1 || null, participants: all.length };
  }
  const clarifications = bid ? (await db().list<Clarification>('clarifications', { where: [['bidId', '==', bid.id]] })).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
  const negotiation = bid?.status === 'SHORTLISTED' && reqmt?.negotiation && !reqmt.negotiation.closed ? reqmt.negotiation : null;
  res.json({ bid: bid ?? null, revisions, auction, clarifications, negotiation, serverTime: nowIso() });
}));

/** During a negotiation round, a shortlisted vendor may submit one improved offer (price and terms). */
r.post('/requirements/:id/my-bid/negotiated-offer', requirePerm('vendor:bid'), ah(async (req, res) => {
  const input = parse(z.object({
    unitPrices: z.record(z.string().max(40), z.coerce.number().positive().max(1e12)),
    discount: z.coerce.number().min(0).default(0),
    deliveryDays: z.coerce.number().int().min(1).max(730).optional(),
    warrantyMonths: z.coerce.number().int().min(0).max(240).optional(),
    paymentTerms: z.string().trim().min(2).max(300).optional(),
    note: z.string().trim().max(1000).optional(),
  }), req.body);
  const out = await db().transaction(async (tx) => {
    const { vendor, requirement } = await vendorContext(req, req.params.id, tx);
    const n = requirement.negotiation;
    if (requirement.status !== 'NEGOTIATION' || !n || n.closed) throw conflict('There is no open negotiation round for this requirement.');
    if (now().getTime() >= Date.parse(n.deadline)) throw conflict('The negotiation deadline has passed.');
    const [b] = await tx.list<Bid>('bids', { where: [['requirementId', '==', requirement.id], ['vendorId', '==', vendor.id]], limit: 1 });
    if (!b || b.status !== 'SHORTLISTED') throw forbidden('Only shortlisted vendors can submit a negotiated offer.');
    if (b.negotiationRound === n.round) throw conflict('You have already submitted your offer for this negotiation round.');
    const lines = bidLines(b).map((l) => ({ ...l, unitPrice: input.unitPrices[l.itemId ?? 'item1'] ?? l.unitPrice }));
    const pricing = calcBidPricingLines(lines, { discount: input.discount, taxPercent: b.pricing.taxPercent, shipping: b.pricing.shipping, additionalCosts: b.pricing.additionalCosts });
    if (pricing.total > b.pricing.total) throw badRequest('A negotiated offer cannot be higher than your current offer.');
    const updated: Bid = {
      ...b, line: lines[0], lines, pricing, deliveryDays: input.deliveryDays ?? b.deliveryDays, warrantyMonths: input.warrantyMonths ?? b.warrantyMonths, paymentTerms: input.paymentTerms ?? b.paymentTerms,
      remarks: input.note ? `${b.remarks ? `${b.remarks}\n` : ''}Negotiation round ${n.round}: ${input.note}` : b.remarks, negotiationRound: n.round, version: b.version + 1, updatedAt: nowIso(),
    };
    tx.set('bids', updated);
    tx.set('bidRevisions', stamp({ id: newId('br_'), bidId: b.id, requirementId: requirement.id, vendorId: vendor.id, version: updated.version, action: 'NEGOTIATED_OFFER' as const, snapshot: snapshot(updated) }, req.user!.id));
    return { updated, requirement, from: b.pricing.total };
  });
  await notify([out.requirement.ownerUserId], { event: 'bid.negotiated', title: `Negotiated offer received on ${out.requirement.reference}`, body: 'A shortlisted vendor submitted an improved offer.', link: `/procurement/requirements/${out.requirement.id}` });
  await audit(req, 'bid.negotiated_offer', 'bids', out.updated.id, { from: out.from, to: out.updated.pricing.total, round: out.updated.negotiationRound });
  res.json(out.updated);
}));

r.post('/clarifications/:id/respond', requirePerm('vendor:bid'), ah(async (req, res) => {
  const { response } = parse(z.object({ response: z.string().trim().min(2).max(3000) }), req.body);
  const c = await db().get<Clarification>('clarifications', req.params.id);
  if (!c || c.vendorId !== req.user!.vendorId) throw notFound('Clarification not found');
  if (c.response) throw conflict('This clarification has already been answered.');
  const doc = await db().update<Clarification>('clarifications', c.id, { response, respondedAt: nowIso(), respondedBy: req.user!.id, updatedAt: nowIso() });
  const reqmt = await db().get<Requirement>('requirements', c.requirementId);
  if (reqmt) await notify([c.askedBy, reqmt.ownerUserId], { event: 'clarification.answered', title: `Clarification answered on ${reqmt.reference}`, body: 'A vendor responded to your clarification request.', link: `/procurement/requirements/${reqmt.id}` });
  await audit(req, 'clarification.respond', 'clarifications', c.id);
  res.json(doc);
}));

/** Create or update a bid. `submit: true` submits (or re-submits a revision) and bumps the version. */
r.put('/requirements/:id/my-bid', requirePerm('vendor:bid'), ah(async (req, res) => {
  const input = parse(bidSchema, req.body);
  const submit = req.body.submit === true;
  const result = await db().transaction(async (tx) => {
    const { vendor, requirement } = await vendorContext(req, req.params.id, tx);
    assertBiddingOpen(requirement);
    const el = await vendorEligibility(vendor, requirement, tx);
    if (!el.ok) throw forbidden(el.reason);
    if (submit && !req.user!.emailVerified) throw badRequest('Verify your email address before submitting bids.');
    const lines = normaliseLines(requirement, input);
    await validateDocs(req.user!.id, input, tx);
    const missingDocs = requirement.requiredDocuments.filter((t) => !input.documents.some((d) => d.type === t));
    if (submit && missingDocs.length) throw badRequest(`Attach the required documents: ${missingDocs.join(', ')}.`);
    const pricing = calcBidPricingLines(lines, { discount: input.discount, taxPercent: input.taxPercent, shipping: input.shipping, additionalCosts: input.additionalCosts });
    const [existing] = await tx.list<Bid>('bids', { where: [['requirementId', '==', requirement.id], ['vendorId', '==', vendor.id]], limit: 1 });
    const fields = {
      line: lines[0], lines, pricing, warrantyMonths: input.warrantyMonths, deliveryDays: input.deliveryDays, paymentTerms: input.paymentTerms, validityDays: input.validityDays,
      technicalProposal: input.technicalProposal, financialProposal: input.financialProposal, remarks: input.remarks, documents: input.documents,
    };
    let bid: Bid;
    let action: BidRevision['action'] | null = null;
    if (!existing || existing.status === 'WITHDRAWN') {
      const quotationRef = existing?.quotationRef ?? (await nextRef(tx, 'quotation', 'QTN'));
      bid = stamp({ id: existing?.id ?? newId('bid_'), requirementId: requirement.id, vendorId: vendor.id, quotationRef, ...fields, status: submit ? 'SUBMITTED' as const : 'DRAFT' as const, version: (existing?.version ?? 0) + (submit ? 1 : 0), submittedAt: submit ? nowIso() : undefined }, req.user!.id);
      if (submit) action = 'SUBMIT';
    } else {
      if (existing.status === 'SUBMITTED' && !requirement.allowBidEdits) throw conflict('This requirement does not allow bid revisions.');
      if (existing.status === 'SUBMITTED' && requirement.method === 'REVERSE_AUCTION' && now().getTime() >= Date.parse(requirement.auction!.startAt)) throw conflict('During the auction, change your price with an auction decrement.');
      if (!['DRAFT', 'SUBMITTED'].includes(existing.status)) throw conflict(`A ${existing.status.toLowerCase()} bid cannot be changed.`);
      const wasSubmitted = existing.status === 'SUBMITTED';
      if (wasSubmitted && !submit) throw badRequest('A submitted bid can only be replaced by submitting a revision.');
      bid = { ...existing, ...fields, status: submit ? 'SUBMITTED' : 'DRAFT', version: existing.version + (submit ? 1 : 0), submittedAt: submit ? nowIso() : existing.submittedAt, updatedAt: nowIso() };
      if (submit) action = wasSubmitted ? 'REVISE' : 'SUBMIT';
    }
    tx.set('bids', bid);
    if (action) {
      const rev: BidRevision = stamp({ id: newId('br_'), bidId: bid.id, requirementId: requirement.id, vendorId: vendor.id, version: bid.version, action, snapshot: snapshot(bid) }, req.user!.id);
      tx.set('bidRevisions', rev);
      // Bid documents become readable by the buyer (after opening) through the BID scope.
      for (const d of bid.documents) tx.update('files', d.fileId, { scope: { kind: 'BID', requirementId: requirement.id } });
    }
    return { bid, action, requirement, vendor };
  });
  if (result.action) {
    // The buyer learns that a bid arrived, never its content (sealed until opening).
    await notify([result.requirement.ownerUserId], { event: 'bid.submitted', title: `New bid on ${result.requirement.reference}`, body: `A vendor ${result.action === 'REVISE' ? 'revised' : 'submitted'} a quotation. Bids open ${new Date(result.requirement.bidOpeningAt).toLocaleString()}.`, link: `/procurement/requirements/${result.requirement.id}` });
    await notify([req.user!.id], { event: 'bid.receipt', title: `Bid ${result.bid.quotationRef} v${result.bid.version} received`, body: `Submitted at ${new Date(result.bid.submittedAt!).toLocaleString()} for ${result.requirement.reference}.`, link: `/vendor/opportunities/${result.requirement.id}` });
    await audit(req, `bid.${result.action.toLowerCase()}`, 'bids', result.bid.id, { requirementId: result.requirement.id, version: result.bid.version });
  }
  res.json(result.bid);
}));

r.post('/requirements/:id/my-bid/withdraw', requirePerm('vendor:bid'), ah(async (req, res) => {
  const bid = await db().transaction(async (tx) => {
    const { vendor, requirement } = await vendorContext(req, req.params.id, tx);
    assertBiddingOpen(requirement);
    if (!requirement.allowWithdrawal) throw conflict('Withdrawal is not permitted for this requirement.');
    const [b] = await tx.list<Bid>('bids', { where: [['requirementId', '==', requirement.id], ['vendorId', '==', vendor.id]], limit: 1 });
    if (!b || !['SUBMITTED', 'DRAFT'].includes(b.status)) throw badRequest('There is no active bid to withdraw.');
    const updated: Bid = { ...b, status: 'WITHDRAWN', updatedAt: nowIso() };
    tx.set('bids', updated);
    tx.set('bidRevisions', stamp({ id: newId('br_'), bidId: b.id, requirementId: requirement.id, vendorId: vendor.id, version: b.version, action: 'WITHDRAW' as const, snapshot: snapshot(b) }, req.user!.id));
    return updated;
  });
  await audit(req, 'bid.withdraw', 'bids', bid.id);
  res.json(bid);
}));

r.post('/requirements/:id/my-bid/decrement', requirePerm('vendor:bid'), ah(async (req, res) => {
  const { unitPrice } = parse(z.object({ unitPrice: z.coerce.number().positive() }), req.body);
  const out = await db().transaction(async (tx) => {
    const { vendor, requirement } = await vendorContext(req, req.params.id, tx);
    if (requirement.method !== 'REVERSE_AUCTION' || !requirement.auction) throw badRequest('This requirement is not a reverse auction.');
    const t = now().getTime();
    if (t < Date.parse(requirement.auction.startAt) || t >= Date.parse(requirement.auction.endAt)) throw conflict('The auction window is not open.');
    assertBiddingOpen(requirement);
    const [b] = await tx.list<Bid>('bids', { where: [['requirementId', '==', requirement.id], ['vendorId', '==', vendor.id]], limit: 1 });
    if (!b || b.status !== 'SUBMITTED') throw badRequest('Submit an initial quotation before the auction to participate.');
    if (bidLines(b).length > 1) throw badRequest('Auction decrements apply to single-item requirements.');
    const pricing = calcBidPricing({ quantity: b.line.quantity, unitPrice, discount: b.pricing.discount, taxPercent: b.pricing.taxPercent, shipping: b.pricing.shipping, additionalCosts: b.pricing.additionalCosts });
    const needed = round2(b.pricing.total - requirement.auction.minDecrement);
    if (pricing.total > needed) throw badRequest(`Each new offer must be at least ${requirement.auction.minDecrement} lower than your previous total (≤ ${needed}).`);
    const updated: Bid = { ...b, line: { ...b.line, unitPrice }, lines: [{ ...b.line, unitPrice }], pricing, version: b.version + 1, submittedAt: nowIso(), updatedAt: nowIso() };
    tx.set('bids', updated);
    tx.set('bidRevisions', stamp({ id: newId('br_'), bidId: b.id, requirementId: requirement.id, vendorId: vendor.id, version: updated.version, action: 'AUCTION_DECREMENT' as const, snapshot: snapshot(updated) }, req.user!.id));
    return { updated, from: b.pricing.total };
  });
  await audit(req, 'bid.auction_decrement', 'bids', out.updated.id, { from: out.from, to: out.updated.pricing.total, version: out.updated.version });
  res.json(out.updated);
}));

r.get('/my-bids', requirePerm('vendor:bid'), ah(async (req, res) => {
  if (!req.user!.vendorId) return res.json(paginate([], req.query));
  const bids = await db().list<Bid>('bids', { where: [['vendorId', '==', req.user!.vendorId]] });
  const items = await Promise.all(bids.map(async (b) => {
    const rq = await db().get<Requirement>('requirements', b.requirementId);
    const fresh = rq ? await refreshStatus(rq) : null;
    return { ...b, requirementRef: fresh?.reference, requirementTitle: fresh?.title, requirementStatus: fresh?.status, bidDeadline: fresh?.bidDeadline };
  }));
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json(paginate(items, req.query));
}));

/**
 * Buyer view of bids. Sealed until the bid opening time: before it, only the count is returned.
 * Reverse auctions expose the live best price (anonymised) during the auction.
 */
r.get('/requirements/:id/bids', requireAuth, ah(async (req, res) => {
  const reqmt = await loadRequirementForBuyer(req.user!, req.params.id);
  const all = (await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] })).filter((b) => b.status !== 'DRAFT');
  const opened = now().getTime() >= Date.parse(reqmt.bidOpeningAt) && now().getTime() >= Date.parse(reqmt.bidDeadline);
  if (!opened) {
    const live = reqmt.method === 'REVERSE_AUCTION'
      ? all.filter((b) => b.status === 'SUBMITTED').sort((a, b) => a.pricing.total - b.pricing.total).map((b, i) => ({ label: `Bidder ${String.fromCharCode(65 + i)}`, total: b.pricing.total }))
      : null;
    return res.json({ sealed: true, opensAt: reqmt.bidOpeningAt, count: all.filter((b) => b.status !== 'WITHDRAWN').length, auctionBoard: live });
  }
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  res.json({ sealed: false, count: all.length, bids: all.map((b) => ({ ...b, vendor: vendors.get(b.vendorId) ? publicVendor(vendors.get(b.vendorId)!) : null })) });
}));

r.get('/bids/:id/revisions', requireAuth, ah(async (req, res) => {
  const bid = await db().get<Bid>('bids', req.params.id);
  if (!bid) throw notFound('Bid not found');
  if (req.user!.vendorId !== bid.vendorId) {
    const reqmt = await loadRequirementForBuyer(req.user!, bid.requirementId);
    if (now().getTime() < Date.parse(reqmt.bidOpeningAt)) throw notFound('Bid not found');
  }
  res.json((await db().list<BidRevision>('bidRevisions', { where: [['bidId', '==', bid.id]] })).sort((a, b) => a.version - b.version));
}));

export default r;
