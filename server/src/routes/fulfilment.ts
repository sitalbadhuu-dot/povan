// Purchase orders, dispatch, goods receipt notes, vendor invoices, payments and refunds.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, getSettings, notify, usersWithRole } from '../lib/services';
import { orderInvoicePdf, purchaseOrderPdf } from '../lib/pdf';
import { bookPayment, bookRefund, refundedSoFar } from '../lib/finance';
import { round2 } from '../../../shared/calc';
import type { GoodsReceipt, Invoice, Order, Organization, Payment, POStatus, PurchaseOrder, Refund, Requirement, User, Vendor } from '../../../shared/types';
import { canManageRequirement, canViewRequirementAsBuyer } from './procurementAccess';

const r = Router();

type Access = { buyer: boolean; manage: boolean; vendor: boolean; finance: boolean };
async function poAccess(u: User, po: PurchaseOrder): Promise<Access> {
  const reqmt = await db().get<Requirement>('requirements', po.requirementId);
  const buyer = reqmt ? await canViewRequirementAsBuyer(u, reqmt) : false;
  const manage = reqmt ? canManageRequirement(u, reqmt) : false;
  const vendor = u.vendorId === po.vendorId;
  // Org finance officers see their org's POs; platform finance staff (no org) see individual buyers' POs.
  const finance = can(u, 'finance:manage') && (isAdmin(u) || (po.organizationId ? u.organizationId === po.organizationId : !u.organizationId));
  return { buyer, manage, vendor, finance };
}
async function loadPO(req: Request, id: string) {
  const po = await db().get<PurchaseOrder>('purchaseOrders', id);
  if (!po) throw notFound('Purchase order not found');
  const access = await poAccess(req.user!, po);
  if (!access.buyer && !access.vendor && !access.finance && !isAdmin(req.user)) throw notFound('Purchase order not found');
  return { po, access };
}
const hist = (po: PurchaseOrder, status: POStatus, by: string, note?: string) => ({ status, updatedAt: nowIso(), history: [...po.history, { status, at: nowIso(), by, note }] });

r.get('/purchase-orders', requireAuth, ah(async (req, res) => {
  const u = req.user!;
  const all = await db().list<PurchaseOrder>('purchaseOrders');
  const items: PurchaseOrder[] = [];
  for (const po of all) {
    const a = await poAccess(u, po);
    const scope = String(req.query.scope ?? 'auto');
    if (scope === 'vendor' ? a.vendor : scope === 'buyer' ? a.buyer : a.buyer || a.vendor || a.finance || isAdmin(u)) items.push(po);
  }
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(req.query.status ? items.filter((p) => p.status === req.query.status) : items, req.query));
}));

r.get('/purchase-orders/:id', requireAuth, ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  const receipts = await db().list<GoodsReceipt>('goodsReceipts', { where: [['purchaseOrderId', '==', po.id]] });
  const invoices = await db().list<Invoice>('invoices', { where: [['purchaseOrderId', '==', po.id]] });
  res.json({ purchaseOrder: po, receipts, invoices, access });
}));

r.get('/purchase-orders/:id/pdf', requireAuth, ah(async (req, res) => {
  const { po } = await loadPO(req, req.params.id);
  const vendor = await db().get<Vendor>('vendors', po.vendorId);
  const receipts = await db().list<GoodsReceipt>('goodsReceipts', { where: [['purchaseOrderId', '==', po.id]] });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${po.poNumber}.pdf"`);
  purchaseOrderPdf(res, await getSettings(), po, vendor, receipts);
}));

r.post('/purchase-orders/:id/issue', requirePerm('po:manage'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.manage) throw forbidden();
  if (po.status !== 'APPROVED') throw conflict('Only approved purchase orders can be issued.');
  const updated = await db().update<PurchaseOrder>('purchaseOrders', po.id, { ...hist(po, 'ISSUED', req.user!.id), signatures: [...po.signatures, { role: 'Procurement Officer', name: req.user!.name, at: nowIso() }] });
  const vendor = await db().get<Vendor>('vendors', po.vendorId);
  await notify([vendor!.ownerUserId], { event: 'po.issued', title: `Purchase order ${po.poNumber} issued`, body: `Please acknowledge and schedule delivery by ${new Date(po.deliveryDeadline).toLocaleDateString()}.`, link: `/purchase-orders/${po.id}`, email: true });
  await audit(req, 'po.issue', 'purchaseOrders', po.id);
  res.json(updated);
}));

r.post('/purchase-orders/:id/acknowledge', requirePerm('po:acknowledge'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.vendor) throw forbidden();
  if (po.status !== 'ISSUED') throw conflict('Only issued purchase orders can be acknowledged.');
  const updated = await db().update<PurchaseOrder>('purchaseOrders', po.id, { ...hist(po, 'ACKNOWLEDGED', req.user!.id), signatures: [...po.signatures, { role: 'Vendor', name: req.user!.name, at: nowIso() }] });
  await notify([po.ownerUserId], { event: 'po.acknowledged', title: `${po.poNumber} acknowledged`, body: `${po.vendorName} accepted the purchase order.`, link: `/purchase-orders/${po.id}` });
  await audit(req, 'po.acknowledge', 'purchaseOrders', po.id);
  res.json(updated);
}));

r.post('/purchase-orders/:id/dispatch', requirePerm('delivery:update'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.vendor) throw forbidden();
  if (!['ACKNOWLEDGED', 'PARTIALLY_DELIVERED'].includes(po.status)) throw conflict('Acknowledge the purchase order before dispatching.');
  const input = parse(z.object({ carrier: z.string().trim().min(2).max(120), trackingRef: z.string().trim().min(2).max(120), expectedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s))) }), req.body);
  const updated = await db().update<PurchaseOrder>('purchaseOrders', po.id, { dispatch: { ...input, dispatchedAt: nowIso() }, updatedAt: nowIso() });
  await notify([po.ownerUserId], { event: 'po.dispatched', title: `${po.poNumber} dispatched`, body: `${input.carrier} · ref ${input.trackingRef} · expected ${new Date(input.expectedAt).toLocaleDateString()}`, link: `/purchase-orders/${po.id}` });
  await audit(req, 'po.dispatch', 'purchaseOrders', po.id, input);
  res.json(updated);
}));

r.post('/purchase-orders/:id/cancel', requirePerm('po:manage'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.manage) throw forbidden();
  const { reason } = parse(z.object({ reason: z.string().trim().min(5).max(1000) }), req.body);
  if (['DELIVERED', 'COMPLETED', 'CANCELLED', 'PARTIALLY_DELIVERED'].includes(po.status)) throw conflict('This purchase order can no longer be cancelled.');
  const updated = await db().update<PurchaseOrder>('purchaseOrders', po.id, hist(po, 'CANCELLED', req.user!.id, reason));
  const vendor = await db().get<Vendor>('vendors', po.vendorId);
  await notify([vendor!.ownerUserId], { event: 'po.cancelled', title: `${po.poNumber} cancelled`, body: reason, link: `/purchase-orders/${po.id}` });
  await audit(req, 'po.cancel', 'purchaseOrders', po.id, { reason });
  res.json(updated);
}));

/**
 * Goods Receipt Note. Accepted quantities count towards delivery. The PO is only COMPLETED
 * when everything is accepted AND the buyer confirms (or an approved exception is recorded).
 */
r.post('/purchase-orders/:id/receipts', requirePerm('grn:record'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.manage) throw forbidden('Only the buyer can record goods receipt.');
  if (!['ACKNOWLEDGED', 'PARTIALLY_DELIVERED', 'ISSUED'].includes(po.status)) throw conflict(`Cannot receive goods against a ${po.status.toLowerCase()} purchase order.`);
  const input = parse(z.object({
    lines: z.array(z.object({ index: z.number().int().min(0), receivedQty: z.coerce.number().int().min(0), acceptedQty: z.coerce.number().int().min(0), rejectedQty: z.coerce.number().int().min(0), note: z.string().max(500).optional() })).min(1),
    inspectionNote: z.string().trim().max(3000).default(''),
    evidenceFileIds: z.array(z.string().max(60)).max(10).default([]),
    confirm: z.boolean().default(false),
  }), req.body);
  const out = await db().transaction(async (tx) => {
    const cur = (await tx.get<PurchaseOrder>('purchaseOrders', po.id))!;
    const items = cur.items.map((i) => ({ ...i }));
    for (const l of input.lines) {
      const it = items[l.index];
      if (!it) throw badRequest('Unknown line');
      if (l.acceptedQty + l.rejectedQty !== l.receivedQty) throw badRequest('Accepted + rejected must equal the received quantity.');
      if (it.receivedQty + l.acceptedQty > it.quantity) throw badRequest(`Cannot accept more than ordered for ${it.description}.`);
      it.receivedQty += l.acceptedQty;
      it.rejectedQty += l.rejectedQty;
    }
    const grnNumber = await nextRef(tx, 'grn', 'GRN');
    const full = items.every((i) => i.receivedQty >= i.quantity);
    const grn: GoodsReceipt = stamp({ id: newId('grn_'), grnNumber, purchaseOrderId: cur.id, receivedBy: req.user!.id, lines: input.lines, inspectionNote: input.inspectionNote, evidenceFileIds: input.evidenceFileIds, confirmed: input.confirm && full }, req.user!.id);
    tx.set('goodsReceipts', grn);
    let status: POStatus = full ? 'DELIVERED' : 'PARTIALLY_DELIVERED';
    const signatures = [...cur.signatures];
    if (full && input.confirm) { status = 'COMPLETED'; signatures.push({ role: 'Receiving Officer', name: req.user!.name, at: nowIso() }); }
    tx.update('purchaseOrders', cur.id, { items, ...hist(cur, status, req.user!.id, grnNumber), signatures });
    if (status === 'COMPLETED') await completeSideEffects(tx, cur);
    return { grn, status };
  });
  const vendor = await db().get<Vendor>('vendors', po.vendorId);
  await notify([vendor!.ownerUserId], { event: 'goods.received', title: `Goods received against ${po.poNumber}`, body: `${out.grn.grnNumber}: status ${out.status.toLowerCase().replace('_', ' ')}.`, link: `/purchase-orders/${po.id}` });
  await audit(req, 'grn.record', 'purchaseOrders', po.id, { grn: out.grn.grnNumber, status: out.status });
  res.status(201).json(out);
}));

async function completeSideEffects(tx: Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0], po: PurchaseOrder) {
  const v = await tx.get<Vendor>('vendors', po.vendorId);
  if (v) tx.update('vendors', v.id, { completedContracts: v.completedContracts + 1 });
  const rq = await tx.get<Requirement>('requirements', po.requirementId);
  if (rq && rq.status === 'AWARDED') tx.update('requirements', rq.id, { status: 'COMPLETED', updatedAt: nowIso(), statusHistory: [...rq.statusHistory, { status: 'COMPLETED', at: nowIso(), by: 'system', note: `Purchase order ${po.poNumber} completed` }] });
  if (rq?.organizationId && rq.departmentId) {
    const org = await tx.get<Organization>('organizations', rq.organizationId);
    if (org) tx.update('organizations', org.id, { departments: org.departments.map((d) => (d.id === rq.departmentId ? { ...d, spent: round2(d.spent + po.total) } : d)) });
  }
}

r.post('/purchase-orders/:id/confirm', requirePerm('grn:record'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.manage) throw forbidden();
  if (po.status !== 'DELIVERED') throw conflict('All goods must be accepted before confirming completion.');
  await db().transaction(async (tx) => {
    tx.update('purchaseOrders', po.id, { ...hist(po, 'COMPLETED', req.user!.id, 'Receipt confirmed'), signatures: [...po.signatures, { role: 'Receiving Officer', name: req.user!.name, at: nowIso() }] });
    await completeSideEffects(tx, po);
  });
  await audit(req, 'po.complete', 'purchaseOrders', po.id);
  res.json(await db().get('purchaseOrders', po.id));
}));

r.post('/purchase-orders/:id/exception', requirePerm('award:approve'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.buyer) throw forbidden();
  const { reason } = parse(z.object({ reason: z.string().trim().min(10).max(2000) }), req.body);
  if (!['DELIVERED', 'PARTIALLY_DELIVERED'].includes(po.status)) throw conflict('Exceptions apply only to delivered or partially delivered orders.');
  await db().transaction(async (tx) => {
    tx.update('purchaseOrders', po.id, { ...hist(po, 'COMPLETED', req.user!.id, `Approved exception: ${reason}`), signatures: [...po.signatures, { role: 'Approving Authority (exception)', name: req.user!.name, at: nowIso() }] });
    await completeSideEffects(tx, po);
  });
  await audit(req, 'po.complete_exception', 'purchaseOrders', po.id, { reason });
  res.json(await db().get('purchaseOrders', po.id));
}));

// ── Vendor invoices ──────────────────────────────────────
// Buyer rates the vendor after completion; the vendor's public rating is a running average of these.
r.post('/purchase-orders/:id/rate', requireAuth, ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.manage) throw forbidden('Only the buyer who manages this requirement can rate the vendor.');
  if (po.status !== 'COMPLETED') throw conflict('You can rate the vendor after the purchase order is completed.');
  if (po.vendorRating) throw conflict('This purchase order has already been rated.');
  const { score, comment } = parse(z.object({ score: z.coerce.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }), req.body);
  await db().transaction(async (tx) => {
    const v = await tx.get<Vendor>('vendors', po.vendorId);
    tx.update('purchaseOrders', po.id, { vendorRating: { score, comment, by: req.user!.id, at: nowIso() }, updatedAt: nowIso() });
    if (v) { const count = v.ratingCount + 1; tx.update('vendors', v.id, { ratingCount: count, rating: Math.round(((v.rating * v.ratingCount + score) / count) * 10) / 10 }); }
  });
  const v = await db().get<Vendor>('vendors', po.vendorId);
  if (v) await notify([v.ownerUserId], { event: 'po.rated', title: `You were rated ${score}/5 on ${po.poNumber}`, body: comment ?? '', link: `/purchase-orders/${po.id}` });
  await audit(req, 'po.rate', 'purchaseOrders', po.id, { score });
  res.json(await db().get('purchaseOrders', po.id));
}));

r.post('/purchase-orders/:id/invoices', requirePerm('invoice:submit'), ah(async (req, res) => {
  const { po, access } = await loadPO(req, req.params.id);
  if (!access.vendor) throw forbidden();
  if (!['PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED'].includes(po.status)) throw conflict('Invoices can be raised after goods are received.');
  const input = parse(z.object({ amount: z.coerce.number().positive(), dueDate: z.string().refine((s) => !Number.isNaN(Date.parse(s))), fileId: z.string().max(60).optional() }), req.body);
  const invoice = await db().transaction(async (tx) => {
    const prior = (await tx.list<Invoice>('invoices', { where: [['purchaseOrderId', '==', po.id]] })).filter((i) => i.status !== 'REJECTED');
    const acceptedValue = round2(po.items.reduce((s, i) => s + i.receivedQty * i.unitPrice, 0) / Math.max(po.subtotal, 1) * po.total);
    const invoiced = round2(prior.reduce((s, i) => s + i.amount, 0));
    if (round2(invoiced + input.amount) > round2(acceptedValue) + 0.01) throw badRequest(`Invoice exceeds the value of accepted goods. Remaining: ${round2(acceptedValue - invoiced)}.`);
    const invoiceNumber = await nextRef(tx, 'invoice', 'INV');
    const doc: Invoice = stamp({ id: newId('inv_'), invoiceNumber, kind: 'VENDOR' as const, purchaseOrderId: po.id, vendorId: po.vendorId, ownerUserId: po.ownerUserId, organizationId: po.organizationId, amount: round2(input.amount), tax: round2((input.amount * po.tax) / Math.max(po.total, 1)), status: 'SUBMITTED' as const, dueDate: input.dueDate, fileId: input.fileId, paidAmount: 0 }, req.user!.id);
    tx.set('invoices', doc);
    return doc;
  });
  const finance = po.organizationId ? await usersWithRole('FINANCE_OFFICER', po.organizationId) : [];
  await notify([po.ownerUserId, ...finance.map((f) => f.id)], { event: 'invoice.uploaded', title: `Invoice ${invoice.invoiceNumber} received`, body: `${po.vendorName} invoiced against ${po.poNumber}.`, link: '/finance' });
  await audit(req, 'invoice.submit', 'invoices', invoice.id, { amount: invoice.amount });
  res.status(201).json(invoice);
}));

async function invoiceAccess(u: User, inv: Invoice) {
  if (isAdmin(u)) return { pay: true, view: true };
  if (u.vendorId && u.vendorId === inv.vendorId) return { pay: false, view: true };
  const isOrgFinance = Boolean(inv.organizationId && u.organizationId === inv.organizationId && can(u, 'finance:manage'));
  const isIndividualBuyer = !inv.organizationId && inv.ownerUserId === u.id;
  return { pay: isOrgFinance || isIndividualBuyer, view: isOrgFinance || isIndividualBuyer || inv.ownerUserId === u.id || Boolean(inv.organizationId && u.organizationId === inv.organizationId && u.roles.includes('ORGANIZATION_ADMIN')) };
}

r.get('/invoices', requireAuth, ah(async (req, res) => {
  const all = await db().list<Invoice>('invoices');
  const items: (Invoice & { canPay: boolean; vendorName?: string })[] = [];
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v.businessName]));
  for (const i of all) { const a = await invoiceAccess(req.user!, i); if (a.view) items.push({ ...i, canPay: a.pay, vendorName: vendors.get(i.vendorId ?? '') }); }
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(items, req.query));
}));

r.post('/invoices/:id/decide', requireAuth, ah(async (req, res) => {
  const inv = await db().get<Invoice>('invoices', req.params.id);
  if (!inv) throw notFound('Invoice not found');
  if (!(await invoiceAccess(req.user!, inv)).pay) throw forbidden();
  const { approve, reason } = parse(z.object({ approve: z.boolean(), reason: z.string().max(1000).optional() }), req.body);
  if (inv.status !== 'SUBMITTED') throw conflict('Invoice already processed.');
  const updated = await db().update<Invoice>('invoices', inv.id, { status: approve ? 'APPROVED' : 'REJECTED', updatedAt: nowIso() });
  const vendor = await db().get<Vendor>('vendors', inv.vendorId!);
  await notify([vendor!.ownerUserId], { event: `invoice.${approve ? 'approved' : 'rejected'}`, title: `Invoice ${inv.invoiceNumber} ${approve ? 'approved' : 'rejected'}`, body: reason ?? '', link: '/vendor/invoices' });
  await audit(req, approve ? 'invoice.approve' : 'invoice.reject', 'invoices', inv.id, { reason });
  res.json(updated);
}));

/** Records an offline payment (bank transfer etc.). The reference makes the call idempotent. */
r.post('/invoices/:id/payments', requireAuth, ah(async (req, res) => {
  const inv = await db().get<Invoice>('invoices', req.params.id);
  if (!inv) throw notFound('Invoice not found');
  if (!(await invoiceAccess(req.user!, inv)).pay) throw forbidden();
  const input = parse(z.object({ amount: z.coerce.number().positive(), method: z.enum(['BANK_TRANSFER', 'COD']).default('BANK_TRANSFER'), reference: z.string().trim().min(3).max(80) }), req.body);
  const out = await db().transaction(async (tx) => {
    const cur = (await tx.get<Invoice>('invoices', inv.id))!;
    const dupId = `invpay:${cur.id}:${input.reference}`;
    if (await tx.get('idempotency', dupId)) throw conflict('A payment with this reference was already recorded.');
    if (cur.status !== 'APPROVED') throw conflict('Approve the invoice before paying it.');
    if (round2(cur.paidAmount + input.amount) > cur.amount + 0.01) throw badRequest(`Payment exceeds the outstanding balance (${round2(cur.amount - cur.paidAmount)}).`);
    const ref = await nextRef(tx, 'payment', 'PAY');
    const pay: Payment = stamp({ id: newId('pay_'), ref, kind: 'INVOICE' as const, targetId: cur.id, method: input.method, amount: round2(input.amount), status: 'PAID' as const, gatewayRef: input.reference, recordedBy: req.user!.id });
    const paidAmount = round2(cur.paidAmount + input.amount);
    tx.set('payments', pay);
    tx.set('idempotency', { id: dupId, createdAt: nowIso() });
    tx.update('invoices', cur.id, { paidAmount, status: paidAmount >= cur.amount - 0.01 ? 'PAID' : 'APPROVED', updatedAt: nowIso() });
    return pay;
  });
  const vendor = await db().get<Vendor>('vendors', inv.vendorId!);
  await notify([vendor!.ownerUserId], { event: 'payment.completed', title: `Payment received for ${inv.invoiceNumber}`, body: `Reference ${input.reference}.`, link: '/vendor/invoices', email: true });
  await audit(req, 'invoice.payment', 'invoices', inv.id, { amount: input.amount, reference: input.reference });
  res.status(201).json(out);
}));

// ── Marketplace payments & refunds (finance) ─────────────
r.get('/payments', requirePerm('finance:manage'), ah(async (req, res) => {
  const items = (await db().list<Payment>('payments')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(req.query.status ? items.filter((p) => p.status === req.query.status) : items, req.query));
}));

r.post('/payments/:id/confirm', requirePerm('finance:manage'), ah(async (req, res) => {
  const { reference } = parse(z.object({ reference: z.string().trim().min(3).max(80) }), req.body);
  const out = await db().transaction(async (tx) => {
    const p = await tx.get<Payment>('payments', req.params.id);
    if (!p) throw notFound('Payment not found');
    if (p.status !== 'PENDING' || p.method !== 'BANK_TRANSFER') throw conflict('Only pending bank transfers can be confirmed manually.');
    tx.update('payments', p.id, { status: 'PAID', gatewayRef: reference, recordedBy: req.user!.id, updatedAt: nowIso() });
    if (p.kind === 'ORDER') {
      tx.update('orders', p.targetId, { paymentStatus: 'PAID', updatedAt: nowIso() });
      const order = await tx.get<Order>('orders', p.targetId);
      if (order) await bookPayment(tx, order, p.amount, reference, req.user!.id);
    }
    return p;
  });
  const order = await db().get<Order>('orders', out.targetId);
  if (order) await notify([order.userId], { event: 'payment.received', title: `Payment received for ${order.orderNumber}`, body: 'Thank you — your bank transfer was confirmed.', link: `/account/orders/${order.id}` });
  await audit(req, 'payment.confirm', 'payments', out.id, { reference });
  res.json(await db().get('payments', out.id));
}));

r.get('/refunds', requirePerm('finance:manage'), ah(async (_req, res) => res.json((await db().list<Refund>('refunds')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)))));

r.post('/refunds/:id/decide', requirePerm('finance:manage'), ah(async (req, res) => {
  const { decision, note, reference } = parse(z.object({ decision: z.enum(['APPROVED', 'REJECTED', 'PAID']), note: z.string().max(500).optional(), reference: z.string().trim().max(80).optional() }), req.body);
  const settings = await getSettings();
  const rf = await db().get<Refund>('refunds', req.params.id);
  if (!rf) throw notFound('Refund not found');
  const allowed: Record<string, string[]> = { REQUESTED: ['APPROVED', 'REJECTED'], APPROVED: ['PAID'] };
  if (!allowed[rf.status]?.includes(decision)) throw conflict(`Cannot move a ${rf.status.toLowerCase()} refund to ${decision.toLowerCase()}.`);
  await db().transaction(async (tx) => {
    const cur = (await tx.get<Refund>('refunds', rf.id))!;
    if (cur.status !== rf.status) throw conflict('This refund was just updated by someone else. Refresh and try again.');
    tx.update('refunds', rf.id, { status: decision, updatedAt: nowIso(), ...(reference ? { reference } : {}) });
    if (decision === 'PAID') {
      const ord = (await tx.get<Order>('orders', rf.orderId))!;
      // Fully refunded only when every item and charge has been refunded; otherwise the order stays as it is.
      const all = (await tx.list<Refund>('refunds', { where: [['orderId', '==', rf.orderId]] })).map((x) => (x.id === rf.id ? { ...x, status: 'PAID' as const } : x)).filter((x) => x.status === 'PAID');
      const done = refundedSoFar(ord, all);
      const full = done.qty.every((q, i) => q >= ord.items[i].quantity) && done.shipping >= ord.shipping && done.codCharge >= (ord.codCharge ?? 0);
      const status = full && ['DELIVERED', 'RETURN_REQUESTED', 'RETURNED'].includes(ord.status) ? 'REFUNDED' as const : ord.status;
      tx.update('orders', rf.orderId, { paymentStatus: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED', status, updatedAt: nowIso(), history: [...ord.history, { status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED', at: nowIso(), by: req.user!.id, note: note ?? `Refund of ${rf.amount}` }] });
      tx.set('payments', stamp({ id: newId('pay_'), ref: await nextRef(tx, 'payment', 'PAY'), kind: 'REFUND' as const, targetId: rf.orderId, method: 'BANK_TRANSFER' as const, amount: -rf.amount, status: 'REFUNDED' as const, recordedBy: req.user!.id, note, ...(reference ? { gatewayRef: reference } : {}) }));
      await bookRefund(tx, { ...cur, status: 'PAID' }, ord, settings, req.user!.id);
    }
  });
  await notify([rf.userId], { event: `refund.${decision.toLowerCase()}`, title: `Refund ${decision.toLowerCase()}`, body: note ?? '', link: '/account/orders' });
  await audit(req, 'refund.decide', 'refunds', rf.id, { decision, note });
  res.json(await db().get('refunds', rf.id));
}));

r.get('/orders/:id/invoice.pdf', requireAuth, ah(async (req, res) => {
  const o = await db().get<Order>('orders', req.params.id);
  if (!o || (o.userId !== req.user!.id && !(req.user!.vendorId && o.vendorIds.includes(req.user!.vendorId)) && !can(req.user, 'finance:manage') && !isAdmin(req.user))) throw notFound('Order not found');
  const vendor = await db().get<Vendor>('vendors', o.vendorIds[0]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="invoice-${o.orderNumber}.pdf"`);
  orderInvoicePdf(res, await getSettings(), o, vendor?.businessName ?? 'Vendor');
}));

export default r;
