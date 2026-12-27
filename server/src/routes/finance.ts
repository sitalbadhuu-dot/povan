// Marketplace finance API: commission rules, financial dashboard and reports, delivery partners / COD reconciliation,
// partial refunds, adjustments, vendor settlements and statements, the vendor's own finance area, and customer invoices.
// Every route is authorised here; the web app only hides what a user cannot use.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, now, nowIso, paginate, parse, stamp } from '../lib/core';
import { audit, getSettings, notify } from '../lib/services';
import { post } from '../lib/ledger';
import { sendRows, type Row } from '../lib/exporter';
import { customerInvoicePdf, settlementStatementPdf } from '../lib/pdf';
import { readStoredFile } from './files';
import {
  bookDeliveryCharges, buildSettlement, changeSettlementStatus, deliveryFor, financeProfile, issueCustomerInvoice, onOrderStatus, rateFor, runScheduledSettlements, validateRefund, vendorBalance,
} from '../lib/finance';
import { restoreStock } from '../lib/orderPayments';
import { round2 } from '../../../shared/calc';
import {
  SETTLEMENT_STATUSES, accountBalance, codCollectionFee, deliveryProfit, describeRate, nextPayoutDate, refundAmount, resolveCommissionRule, totalCharges, vendorPayableEffect,
  type CodRemittance, type CommissionRule, type CustomerInvoice, type Delivery, type DeliveryPartner, type DeliveryRate, type LedgerEntry, type Settlement, type SettlementStatus, type VendorFinanceProfile,
} from '../../../shared/finance';
import type { Order, Payment, Product, Refund, StoredFile, User, Vendor } from '../../../shared/types';

const r = Router();
const VIEW = requirePerm('finance:manage');
const PAYOUT = requirePerm('finance:payout');
const COMMISSION = requirePerm('commission:manage');
const money = z.coerce.number().min(0).max(1e9).transform(round2);
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');

/** Date range from ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive, Nepal days are close enough to UTC dates for filtering). */
function range(q: Request['query']) {
  const from = typeof q.from === 'string' && q.from ? new Date(`${q.from}T00:00:00.000Z`).toISOString() : '';
  const to = typeof q.to === 'string' && q.to ? new Date(`${q.to}T23:59:59.999Z`).toISOString() : '';
  return { from, to, within: (iso: string) => (!from || iso >= from) && (!to || iso <= to) };
}

/** Vendor names for finance filters and forms (finance staff do not have vendor-verification access). */
r.get('/finance/vendors', requirePerm('finance:manage', 'commission:manage'), ah(async (_req, res) => {
  const vendors = (await db().list<Vendor>('vendors')).sort((a, b) => a.businessName.localeCompare(b.businessName));
  res.json({ items: vendors.map((v) => ({ id: v.id, businessName: v.businessName, status: v.status })) });
}));

// ───────────────────────── Commission ─────────────────────────
r.get('/finance/commission', requirePerm('commission:manage', 'finance:manage'), ah(async (_req, res) => {
  const [rules, vendors, settings] = await Promise.all([db().list<CommissionRule>('commissionRules'), db().list<Vendor>('vendors'), getSettings()]);
  const at = nowIso();
  const productIds = [...new Set(rules.filter((x) => x.productId).map((x) => x.productId!))];
  const products = new Map((await Promise.all(productIds.map((id) => db().get<Product>('products', id)))).filter(Boolean).map((p) => [p!.id, p!]));
  const platform = resolveCommissionRule(rules.filter((x) => x.scope === 'PLATFORM'), { vendorId: '', productId: '', at });
  res.json({
    settings: settings.finance,
    platform,
    vendors: vendors.map((v) => { const rule = resolveCommissionRule(rules.filter((x) => x.scope !== 'PRODUCT'), { vendorId: v.id, productId: '', at }); return { vendorId: v.id, vendorName: v.businessName, rule, source: rule?.scope ?? 'PLATFORM' }; }),
    rules: rules.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((x) => ({ ...x, vendorName: vendors.find((v) => v.id === x.vendorId)?.businessName, productName: x.productId ? products.get(x.productId)?.name : undefined, status: x.effectiveFrom > at ? 'SCHEDULED' : 'IN_EFFECT' })),
  });
}));

const ruleSchema = z.object({
  scope: z.enum(['PLATFORM', 'VENDOR', 'PRODUCT']),
  vendorId: z.string().max(60).optional(),
  productId: z.string().max(60).optional(),
  type: z.enum(['PERCENT', 'FIXED_PER_ITEM']),
  value: z.coerce.number().min(0).max(1e6),
  effectiveFrom: isoDate.optional(),
  note: z.string().trim().max(300).optional(),
});
r.post('/finance/commission/rules', COMMISSION, ah(async (req, res) => {
  const input = parse(ruleSchema, req.body);
  if (input.type === 'PERCENT' && input.value > 50) throw badRequest('A percentage commission can be at most 50%.');
  if (input.scope === 'PLATFORM' && input.type !== 'PERCENT') throw badRequest('The platform default must be a percentage.');
  // New rates apply to future orders only: never backdated.
  const effectiveFrom = input.effectiveFrom ? new Date(input.effectiveFrom).toISOString() : nowIso();
  if (Date.parse(effectiveFrom) < now().getTime() - 60_000) throw badRequest('A commission change cannot be backdated. Orders already placed keep the rate they were placed with.');
  let vendorId: string | undefined;
  let productId: string | undefined;
  if (input.scope === 'VENDOR') {
    if (!input.vendorId || !(await db().get<Vendor>('vendors', input.vendorId))) throw badRequest('Choose a vendor.');
    vendorId = input.vendorId;
  }
  if (input.scope === 'PRODUCT') {
    const p = input.productId ? await db().get<Product>('products', input.productId) : null;
    if (!p) throw badRequest('Choose a product.');
    productId = p.id;
    vendorId = p.vendorId;
  }
  const rule: CommissionRule = stamp({ id: newId('cr_'), scope: input.scope, type: input.type, value: round2(input.value), effectiveFrom, ...(vendorId ? { vendorId } : {}), ...(productId ? { productId } : {}), ...(input.note ? { note: input.note } : {}) }, req.user!.id);
  await db().set('commissionRules', rule);
  if (input.scope === 'PLATFORM') {
    const settings = await getSettings();
    if (effectiveFrom <= nowIso()) await db().set('platformSettings', { id: 'platform', ...settings, commissionPercent: rule.value });
  }
  await audit(req, 'commission.rule_create', 'commissionRules', rule.id, { scope: rule.scope, vendorId, productId, type: rule.type, value: rule.value, effectiveFrom });
  res.status(201).json(rule);
}));

/** Only a rule that has not started yet can be withdrawn; rules already used by orders stay in the history. */
r.delete('/finance/commission/rules/:id', COMMISSION, ah(async (req, res) => {
  const rule = await db().get<CommissionRule>('commissionRules', req.params.id);
  if (!rule) throw notFound('Rule not found');
  if (rule.effectiveFrom <= nowIso()) throw conflict('This rate is already in effect and stays in the history. Add a new rate instead.');
  await db().delete('commissionRules', rule.id);
  await audit(req, 'commission.rule_withdraw', 'commissionRules', rule.id, { scope: rule.scope, value: rule.value, effectiveFrom: rule.effectiveFrom });
  res.json({ ok: true });
}));

const financeSettingsSchema = z.object({
  finance: z.object({
    commissionBase: z.enum(['NET_EXCL_TAX', 'NET_INCL_TAX', 'GROSS_EXCL_TAX']),
    couponFundedBy: z.enum(['PLATFORM', 'VENDOR']),
    refundCommissionOnReturn: z.boolean(),
    codCharge: money.refine((v) => v <= 1000, 'At most NPR 1,000'),
    settlementSchedule: z.enum(['WEEKLY', 'MONTHLY', 'MANUAL']),
    weekStartsOn: z.coerce.number().int().min(1).max(7),
    minimumPayout: money,
  }),
  invoice: z.object({
    title: z.string().trim().min(3).max(40),
    stage: z.enum(['CONFIRMED', 'DELIVERED']),
    legalName: z.string().trim().min(2).max(120),
    address: z.string().trim().max(300),
    panVat: z.string().trim().max(30),
    phone: z.string().trim().max(40),
    email: z.string().trim().email().or(z.literal('')),
    logoFileId: z.string().max(60).optional().or(z.literal('')),
    footer: z.string().trim().max(400),
  }),
});
r.put('/finance/settings', COMMISSION, ah(async (req, res) => {
  const input = parse(financeSettingsSchema, req.body);
  if (input.invoice.logoFileId) {
    const f = await db().get<StoredFile>('files', input.invoice.logoFileId);
    if (!f || f.scope.kind !== 'PUBLIC' || !['image/png', 'image/jpeg'].includes(f.mimeType)) throw badRequest('The invoice logo must be an uploaded PNG or JPEG image.');
  }
  const cur = await getSettings();
  const next = { ...cur, finance: input.finance, invoice: { ...input.invoice, logoFileId: input.invoice.logoFileId || undefined } };
  await db().set('platformSettings', { id: 'platform', ...next });
  await audit(req, 'finance.settings_update', 'settings', 'platform', { finance: input.finance, invoiceStage: input.invoice.stage });
  res.json({ finance: next.finance, invoice: next.invoice });
}));

// ───────────────────────── Dashboard and reports ─────────────────────────
interface Filters { from: string; to: string; within: (iso: string) => boolean; vendorId?: string; paymentMethod?: string; managedBy?: string; orderNumber?: string }
function filtersOf(q: Request['query']): Filters {
  const s = (k: string) => (typeof q[k] === 'string' && q[k] ? String(q[k]) : undefined);
  return { ...range(q), vendorId: s('vendorId'), paymentMethod: s('paymentMethod'), managedBy: s('managedBy'), orderNumber: s('orderNumber')?.toUpperCase() };
}
async function scopedData(f: Filters) {
  const [entries, orders, deliveries] = await Promise.all([db().list<LedgerEntry>('ledgerEntries'), db().list<Order>('orders'), db().list<Delivery>('deliveries')]);
  const dmap = new Map(deliveries.map((d) => [d.orderId, d]));
  const orderOk = (o: Order | undefined) => !o || ((!f.vendorId || o.vendorIds.includes(f.vendorId)) && (!f.paymentMethod || o.paymentMethod === f.paymentMethod)
    && (!f.managedBy || (dmap.get(o.id)?.managedBy ?? o.shipment?.managedBy ?? 'SELLER') === f.managedBy) && (!f.orderNumber || o.orderNumber.includes(f.orderNumber)));
  const omap = new Map(orders.map((o) => [o.id, o]));
  const scopedOrders = orders.filter((o) => orderOk(o));
  const orderFiltered = Boolean(f.paymentMethod || f.managedBy || f.orderNumber);
  const entryOk = (e: LedgerEntry) => (e.orderId ? omap.has(e.orderId) && orderOk(omap.get(e.orderId)) : !orderFiltered) && (!f.vendorId || e.vendorId === f.vendorId || e.postings.some((p) => p.vendorId === f.vendorId));
  return { entries: entries.filter(entryOk), orders: scopedOrders, omap, dmap };
}

const sumAcc = (entries: LedgerEntry[], account: LedgerEntry['postings'][number]['account'], pred: (e: LedgerEntry) => boolean = () => true) =>
  round2(entries.filter(pred).reduce((s, e) => s + e.postings.filter((p) => p.account === account).reduce((x, p) => x + p.amount, 0), 0));

r.get('/finance/overview', VIEW, ah(async (req, res) => {
  const f = filtersOf(req.query);
  const { entries, orders, dmap } = await scopedData(f);
  const inRange = entries.filter((e) => f.within(e.occurredAt));
  const periodOrders = orders.filter((o) => f.within(o.createdAt));
  const live = periodOrders.filter((o) => o.status !== 'CANCELLED');
  const lines = (o: Order) => round2(o.items.reduce((s, i) => s + i.lineTotal, 0));
  const sales = -sumAcc(inRange, 'VENDOR_PAYABLE', (e) => e.event === 'ORDER_DELIVERED');
  const returnsBack = inRange.filter((e) => e.event === 'REFUND_ISSUED').reduce((s, e) => s + e.postings.filter((p) => p.account === 'VENDOR_PAYABLE' || p.account === 'COMMISSION_REVENUE').reduce((x, p) => x + p.amount, 0), 0);
  const revenue = { commission: -sumAcc(inRange, 'COMMISSION_REVENUE'), delivery: -sumAcc(inRange, 'DELIVERY_REVENUE'), codCharges: -sumAcc(inRange, 'COD_CHARGE_REVENUE') };
  const expenses = { delivery: sumAcc(inRange, 'DELIVERY_EXPENSE'), coupons: sumAcc(inRange, 'COUPON_EXPENSE'), adjustments: sumAcc(inRange, 'ADJUSTMENTS'), rounding: sumAcc(inRange, 'ROUNDING') };
  const codFees = round2(periodOrders.reduce((s, o) => s + (dmap.get(o.id)?.charges.codCollectionFee ?? 0), 0));
  const settlements = (await db().list<Settlement>('settlements')).filter((s) => !f.vendorId || s.vendorId === f.vendorId);
  const outstanding = settlements.filter((s) => ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'ON_HOLD'].includes(s.status));
  const vendorF = f.vendorId ? { vendorId: f.vendorId } : {};
  res.json({
    filters: { from: f.from, to: f.to, vendorId: f.vendorId, paymentMethod: f.paymentMethod, managedBy: f.managedBy },
    // Orders placed in the period
    sales: {
      orders: periodOrders.length, cancelledOrders: periodOrders.length - live.length,
      gmv: round2(live.reduce((s, o) => s + lines(o), 0)), customerOrderValue: round2(live.reduce((s, o) => s + o.total, 0)),
    },
    // Ledger movements in the period
    netEligibleSales: round2(sales - returnsBack),
    deliveredSales: round2(sales),
    revenue: { ...revenue, total: round2(revenue.commission + revenue.delivery + revenue.codCharges) },
    expenses: { ...expenses, codCollectionFees: codFees, total: round2(expenses.delivery + expenses.coupons + expenses.adjustments + expenses.rounding) },
    platformNet: round2(revenue.commission + revenue.delivery + revenue.codCharges - expenses.delivery - expenses.coupons - expenses.adjustments - expenses.rounding),
    refunds: round2(-sumAcc(inRange, 'CASH', (e) => e.event === 'REFUND_ISSUED')),
    cash: {
      collected: round2(sumAcc(inRange, 'CASH', (e) => e.event === 'PAYMENT_RECEIVED' || e.event === 'COD_REMITTED')),
      vendorPayouts: round2(-sumAcc(inRange, 'CASH', (e) => e.event === 'VENDOR_PAYOUT_COMPLETED')),
      partnerPayments: round2(-sumAcc(inRange, 'CASH', (e) => e.event === 'PARTNER_PAYMENT')),
    },
    // Balances now (not limited by the date range)
    balances: {
      cash: accountBalance(entries, 'CASH'),
      customerDeposits: -accountBalance(entries, 'CUSTOMER_DEPOSITS'),
      vendorPayable: -accountBalance(entries, 'VENDOR_PAYABLE', vendorF),
      vendorPayoutPending: -accountBalance(entries, 'VENDOR_PAYOUT_PENDING', vendorF),
      pendingCodRemittance: accountBalance(entries, 'COD_RECEIVABLE'),
      partnerPayable: -accountBalance(entries, 'PARTNER_PAYABLE'),
    },
    settlements: { outstandingCount: outstanding.length, outstandingAmount: round2(outstanding.reduce((s, x) => s + x.totals.net, 0)), paidCount: settlements.filter((s) => s.status === 'PAID').length },
    byVendor: await byVendor(entries.filter((e) => f.within(e.occurredAt)), entries, f.vendorId),
  });
}));

async function byVendor(inRange: LedgerEntry[], all: LedgerEntry[], only?: string) {
  const vendors = (await db().list<Vendor>('vendors')).filter((v) => !only || v.id === only);
  return vendors.map((v) => {
    const mine = inRange.filter((e) => e.postings.some((p) => p.vendorId === v.id));
    const effect = (ev: LedgerEntry['event']) => round2(mine.filter((e) => e.event === ev).reduce((s, e) => s + vendorPayableEffect(e, v.id), 0));
    return { vendorId: v.id, vendorName: v.businessName, sales: effect('ORDER_DELIVERED'), commission: -effect('COMMISSION_EARNED'), refunds: -effect('REFUND_ISSUED'), codHeld: -effect('COD_COLLECTED'), adjustments: effect('MANUAL_ADJUSTMENT'), payable: -accountBalance(all, 'VENDOR_PAYABLE', { vendorId: v.id }), payoutPending: -accountBalance(all, 'VENDOR_PAYOUT_PENDING', { vendorId: v.id }) };
  }).filter((x) => x.sales || x.payable || x.payoutPending || x.commission || x.refunds);
}

r.get('/finance/ledger', VIEW, ah(async (req, res) => {
  const f = filtersOf(req.query);
  const { entries } = await scopedData(f);
  const ev = typeof req.query.event === 'string' ? req.query.event : '';
  const list = entries.filter((e) => f.within(e.occurredAt) && (!ev || e.event === ev)).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(list, req.query));
}));

async function reportRows(type: string, f: Filters): Promise<{ title: string; rows: Row[] }> {
  const { entries, orders, dmap } = await scopedData(f);
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v.businessName]));
  if (type === 'commission') {
    const rows: Row[] = [];
    for (const o of orders.filter((x) => f.within(x.createdAt))) for (const i of o.items) {
      rows.push({ date: o.createdAt.slice(0, 10), order: o.orderNumber, status: o.status, vendor: vendors.get(o.vendorIds[0]) ?? o.vendorIds[0], product: i.name, sku: i.sku, quantity: i.quantity, lineTotal: i.lineTotal, base: i.commission?.baseAmount ?? null, rate: i.commission ? describeRate(i.commission) : '', source: i.commission?.source ?? '', commission: i.commission?.amount ?? null, vendorEarning: i.commission?.vendorEarning ?? null });
    }
    return { title: 'Commission report', rows };
  }
  if (type === 'ledger') {
    const rows: Row[] = [];
    for (const e of entries.filter((x) => f.within(x.occurredAt)).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))) for (const p of e.postings) {
      rows.push({ date: e.occurredAt.slice(0, 19).replace('T', ' '), entry: e.id, event: e.event, order: e.orderNumber ?? '', account: p.account, vendor: p.vendorId ? vendors.get(p.vendorId) ?? p.vendorId : '', partner: p.partnerId ?? '', debit: p.amount > 0 ? p.amount : null, credit: p.amount < 0 ? -p.amount : null, memo: e.memo });
    }
    return { title: 'Financial ledger', rows };
  }
  if (type === 'settlements') {
    const list = (await db().list<Settlement>('settlements')).filter((s) => (!f.vendorId || s.vendorId === f.vendorId) && f.within(s.createdAt));
    return { title: 'Vendor settlements', rows: list.map((s) => ({ reference: s.ref, vendor: s.vendorName, kind: s.kind, periodStart: s.periodStart?.slice(0, 10) ?? '', periodEnd: s.periodEnd.slice(0, 10), status: s.status, previousBalance: s.totals.previousBalance, sales: s.totals.eligibleSales, commission: s.totals.commission, refunds: s.totals.refunds, codHeld: s.totals.codHeldByVendor, deductions: s.totals.deductions, adjustments: s.totals.adjustments, net: s.totals.net, payoutReference: s.payout?.reference ?? '', paidAt: s.payout?.paidAt?.slice(0, 10) ?? '' })) };
  }
  if (type === 'deliveries' || type === 'cod') {
    const list = orders.filter((o) => f.within(o.createdAt)).map((o) => dmap.get(o.id)).filter((d): d is Delivery => Boolean(d) && (type !== 'cod' || d!.paymentMethod === 'COD'));
    return { title: type === 'cod' ? 'COD reconciliation' : 'Delivery profit and loss', rows: list.map((d) => ({ order: d.orderNumber, vendor: vendors.get(d.vendorId) ?? d.vendorId, managedBy: d.managedBy, partner: d.partnerName ?? '', tracking: d.trackingNumber ?? '', status: d.status, customerCharge: d.customerCharge, codCharge: d.codCharge, partnerCharge: d.charges.partnerCharge, codCollectionFee: d.charges.codCollectionFee, otherFees: round2(d.charges.pickupFee + d.charges.returnFee + d.charges.failedDeliveryFee + d.charges.additional.reduce((s, a) => s + a.amount, 0)), profit: deliveryProfit(d), codExpected: d.codExpected, codCollected: d.codCollected, codRemitted: d.codRemitted, codOutstanding: round2(d.codCollected - d.codRemitted) })) };
  }
  throw notFound('Unknown report');
}
r.get('/finance/reports/:type', VIEW, ah(async (req, res) => {
  const f = filtersOf(req.query);
  const { title, rows } = await reportRows(req.params.type, f);
  const format = String(req.query.format ?? 'json');
  await audit(req, 'finance.export', 'reports', req.params.type, { format, rows: rows.length, from: f.from, to: f.to, vendorId: f.vendorId });
  await sendRows(res, format, `${req.params.type}-${new Date().toISOString().slice(0, 10)}`, title, rows);
}));

// ───────────────────────── Delivery partners, rates and deliveries ─────────────────────────
const partnerSchema = z.object({
  name: z.string().trim().min(2).max(80), active: z.boolean().default(true), phone: z.string().trim().max(40).optional(), email: z.string().trim().email().or(z.literal('')).optional(),
  codFeePercent: z.coerce.number().min(0).max(10), codFeeMin: money, pickupFee: money, returnFee: money, failedDeliveryFee: money, note: z.string().trim().max(300).optional(),
});
r.get('/finance/partners', VIEW, ah(async (_req, res) => {
  const [partners, entries] = await Promise.all([db().list<DeliveryPartner>('deliveryPartners'), db().list<LedgerEntry>('ledgerEntries')]);
  res.json(partners.sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ ...p, codOutstanding: accountBalance(entries, 'COD_RECEIVABLE', { partnerId: p.id }), payable: -accountBalance(entries, 'PARTNER_PAYABLE', { partnerId: p.id }) })));
}));
r.post('/finance/partners', VIEW, ah(async (req, res) => {
  const input = parse(partnerSchema, req.body);
  const doc: DeliveryPartner = stamp({ id: newId('dp_'), ...input }, req.user!.id);
  await db().set('deliveryPartners', doc);
  await audit(req, 'delivery.partner_create', 'deliveryPartners', doc.id, { name: doc.name });
  res.status(201).json(doc);
}));
r.put('/finance/partners/:id', VIEW, ah(async (req, res) => {
  if (!(await db().get('deliveryPartners', req.params.id))) throw notFound('Partner not found');
  const input = parse(partnerSchema, req.body);
  const doc = await db().update<DeliveryPartner>('deliveryPartners', req.params.id, { ...input, updatedAt: nowIso() });
  await audit(req, 'delivery.partner_update', 'deliveryPartners', req.params.id, input);
  res.json(doc);
}));

const rateSchema = z.object({
  partnerId: z.string().max(60), province: z.string().trim().max(40).optional().or(z.literal('')), district: z.string().trim().max(40).optional().or(z.literal('')),
  minWeightKg: z.coerce.number().min(0).max(1000).default(0), maxWeightKg: z.coerce.number().min(0).max(1000).nullable().optional(),
  minOrderValue: money.default(0), maxOrderValue: z.coerce.number().min(0).nullable().optional(), charge: money,
});
r.get('/finance/delivery-rates', VIEW, ah(async (_req, res) => res.json(await db().list<DeliveryRate>('deliveryRates'))));
r.post('/finance/delivery-rates', VIEW, ah(async (req, res) => {
  const i = parse(rateSchema, req.body);
  if (!(await db().get('deliveryPartners', i.partnerId))) throw badRequest('Choose a delivery partner.');
  if (i.maxWeightKg != null && i.maxWeightKg < i.minWeightKg) throw badRequest('The maximum weight must be above the minimum.');
  if (i.maxOrderValue != null && i.maxOrderValue < i.minOrderValue) throw badRequest('The maximum order value must be above the minimum.');
  const doc: DeliveryRate = stamp({ id: newId('drt_'), partnerId: i.partnerId, minWeightKg: i.minWeightKg, minOrderValue: i.minOrderValue, charge: i.charge, ...(i.province ? { province: i.province } : {}), ...(i.district ? { district: i.district } : {}), ...(i.maxWeightKg != null ? { maxWeightKg: i.maxWeightKg } : {}), ...(i.maxOrderValue != null ? { maxOrderValue: i.maxOrderValue } : {}) }, req.user!.id);
  await db().set('deliveryRates', doc);
  await audit(req, 'delivery.rate_create', 'deliveryRates', doc.id, i);
  res.status(201).json(doc);
}));
r.delete('/finance/delivery-rates/:id', VIEW, ah(async (req, res) => {
  if (!(await db().get('deliveryRates', req.params.id))) throw notFound('Rate not found');
  await db().delete('deliveryRates', req.params.id);
  await audit(req, 'delivery.rate_delete', 'deliveryRates', req.params.id);
  res.json({ ok: true });
}));

r.get('/finance/deliveries', VIEW, ah(async (req, res) => {
  const f = filtersOf(req.query);
  const { orders, dmap } = await scopedData(f);
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const codOnly = req.query.codOutstanding === '1';
  const rows = orders.filter((o) => f.within(o.createdAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((o) => {
    const d = dmap.get(o.id) ?? null;
    return d ? { ...d, orderStatus: o.status, address: `${o.address.municipality ?? ''}, ${o.address.district ?? ''}`, total: o.total, totalCharges: totalCharges(d.charges), profit: deliveryProfit(d), codOutstanding: round2(d.codCollected - d.codRemitted) } : null;
  }).filter((d) => d && (!status || d.status === status) && (!codOnly || (d.managedBy === 'PLATFORM' && d.codOutstanding > 0.009)));
  res.json(paginate(rows, req.query));
}));

const deliveryUpdateSchema = z.object({
  managedBy: z.enum(['SELLER', 'PLATFORM']),
  partnerId: z.string().max(60).optional().or(z.literal('')),
  trackingNumber: z.string().trim().max(80).optional(),
  partnerCharge: money.optional(),
  pickupFee: money.optional(),
  additional: z.array(z.object({ label: z.string().trim().min(2).max(60), amount: money })).max(10).optional(),
  reason: z.string().trim().max(300).optional(),
});
/** Assign the delivery partner and record its charges. Charges already booked are corrected by booking only the difference. */
r.put('/finance/deliveries/:orderId', VIEW, ah(async (req, res) => {
  const input = parse(deliveryUpdateSchema, req.body);
  const result = await db().transaction(async (tx) => {
    const o = await tx.get<Order>('orders', req.params.orderId);
    if (!o) throw notFound('Order not found');
    const d = await deliveryFor(tx, o);
    const booked = d.chargesBooked > 0;
    if (input.managedBy !== d.managedBy && (d.status === 'DELIVERED' || d.codCollected > 0)) throw conflict('Who handled the delivery cannot change after delivery.');
    d.managedBy = input.managedBy;
    if (input.managedBy === 'PLATFORM') {
      const partner = input.partnerId ? await tx.get<DeliveryPartner>('deliveryPartners', input.partnerId) : null;
      if (input.partnerId && !partner) throw badRequest('Delivery partner not found.');
      if (partner && d.partnerId && partner.id !== d.partnerId && d.codCollected > 0) throw conflict('The COD cash is already with the first partner; the partner cannot be changed.');
      if (partner) {
        d.partnerId = partner.id;
        d.partnerName = partner.name;
        if (d.status === 'PENDING') d.status = 'ASSIGNED';
        if (input.partnerCharge === undefined && !d.charges.partnerCharge) {
          const rate = rateFor(await tx.list<DeliveryRate>('deliveryRates', { where: [['partnerId', '==', partner.id]] }), { partnerId: partner.id, province: o.address.province, district: o.address.district, weightKg: d.weightKg, orderValue: round2(o.total - o.shipping - (o.codCharge ?? 0)) });
          if (rate) d.charges.partnerCharge = rate.charge;
        }
        if (input.pickupFee === undefined && !d.charges.pickupFee) d.charges.pickupFee = partner.pickupFee;
        if (o.paymentMethod === 'COD' && !d.charges.codCollectionFee) d.charges.codCollectionFee = codCollectionFee(partner, o.total);
      }
    }
    if (booked && (input.partnerCharge !== undefined || input.additional) && !input.reason) throw badRequest('Give a reason for changing charges that are already booked.');
    if (input.partnerCharge !== undefined) d.charges.partnerCharge = input.partnerCharge;
    if (input.pickupFee !== undefined) d.charges.pickupFee = input.pickupFee;
    if (input.additional) d.charges.additional = input.additional;
    if (input.trackingNumber !== undefined) d.trackingNumber = input.trackingNumber;
    // Charges are booked once the delivery ends (delivered / returned / failed); corrections after that book the difference.
    if (['DELIVERED', 'RETURNED', 'FAILED'].includes(d.status)) await bookDeliveryCharges(tx, d, req.user!.id);
    d.updatedAt = nowIso();
    tx.set('deliveries', d);
    tx.update('orders', o.id, { shipment: { ...(o.shipment ?? {}), managedBy: d.managedBy, ...(d.partnerName ? { courier: d.partnerName } : {}), ...(d.trackingNumber ? { trackingNumber: d.trackingNumber } : {}) }, updatedAt: nowIso() });
    return d;
  });
  await audit(req, 'delivery.update', 'deliveries', result.id, { ...input, chargesBooked: result.chargesBooked });
  res.json(result);
}));

/** Failed delivery: the order is cancelled, stock comes back, partner failure / return fees are booked, and a paid order gets a refund request. */
r.post('/finance/deliveries/:orderId/failed', VIEW, ah(async (req, res) => {
  const input = parse(z.object({ note: z.string().trim().min(5).max(500), failedDeliveryFee: money.optional(), returnFee: money.optional() }), req.body);
  const out = await db().transaction(async (tx) => {
    const o = await tx.get<Order>('orders', req.params.orderId);
    if (!o) throw notFound('Order not found');
    if (!['SHIPPED', 'OUT_FOR_DELIVERY'].includes(o.status)) throw conflict('Only a shipped order can be marked as a failed delivery.');
    const d = await deliveryFor(tx, o);
    const partner = d.partnerId ? await tx.get<DeliveryPartner>('deliveryPartners', d.partnerId) : null;
    d.status = 'FAILED';
    d.charges.failedDeliveryFee = input.failedDeliveryFee ?? partner?.failedDeliveryFee ?? 0;
    d.charges.returnFee = input.returnFee ?? partner?.returnFee ?? 0;
    if (o.paymentMethod === 'COD') d.charges.codCollectionFee = 0; // nothing was collected
    await bookDeliveryCharges(tx, d, req.user!.id);
    await restoreStock(tx, o.items);
    const patch: Partial<Order> = { status: 'CANCELLED', updatedAt: nowIso(), history: [...o.history, { status: 'CANCELLED', at: nowIso(), by: req.user!.id, note: `Delivery failed: ${input.note}` }], ...(o.paymentStatus === 'PAID' ? { paymentStatus: 'REFUND_PENDING' as const } : {}) };
    tx.update('orders', o.id, patch);
    const refunds = await onOrderStatus(tx, o, { ...o, ...patch, shipment: { ...(o.shipment ?? { managedBy: d.managedBy }), managedBy: d.managedBy } } as Order, req.user!.id, d);
    return { order: { ...o, ...patch } as Order, refunds };
  });
  await notify([out.order.userId], { event: 'order.delivery_failed', title: `Delivery of ${out.order.orderNumber} failed`, body: `${input.note}${out.refunds.length ? ' Your payment will be refunded.' : ''}`, link: `/account/orders/${out.order.id}`, email: true });
  const vendor = await db().get<Vendor>('vendors', out.order.vendorIds[0]);
  if (vendor) await notify([vendor.ownerUserId], { event: 'order.delivery_failed', title: `${out.order.orderNumber}: delivery failed`, body: `${input.note} The items are coming back to you.`, link: '/vendor/orders' });
  await audit(req, 'delivery.failed', 'orders', out.order.id, { note: input.note, refunds: out.refunds.length });
  res.json(out);
}));

// ───────────────────────── COD remittances and partner payments ─────────────────────────
const remittanceSchema = z.object({
  partnerId: z.string().max(60),
  reference: z.string().trim().min(3).max(80),
  receivedAt: isoDate.optional(),
  lines: z.array(z.object({ orderId: z.string().max(60), amount: money })).min(1).max(500),
  deductions: money.default(0),
  netReceived: money,
  note: z.string().trim().max(300).optional(),
});
r.get('/finance/cod-remittances', VIEW, ah(async (req, res) => res.json(paginate((await db().list<CodRemittance>('codRemittances')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), req.query))));
/** Records COD cash actually received from a partner. Only now does expected COD become platform cash. */
r.post('/finance/cod-remittances', VIEW, ah(async (req, res) => {
  const input = parse(remittanceSchema, req.body);
  const gross = round2(input.lines.reduce((s, l) => s + l.amount, 0));
  if (round2(gross - input.deductions) !== input.netReceived) throw badRequest(`Order amounts (${gross}) minus deductions (${input.deductions}) must equal the amount received (${input.netReceived}).`);
  if (new Set(input.lines.map((l) => l.orderId)).size !== input.lines.length) throw badRequest('Each order can appear only once in a remittance.');
  const doc = await db().transaction(async (tx) => {
    const partner = await tx.get<DeliveryPartner>('deliveryPartners', input.partnerId);
    if (!partner) throw badRequest('Delivery partner not found.');
    const refKey = `codref:${partner.id}:${input.reference.toUpperCase()}`;
    if (await tx.get('idempotency', refKey)) throw conflict('A remittance with this reference is already recorded for this partner.');
    const id = newId('rem_');
    const lines: CodRemittance['lines'] = [];
    const postings: LedgerEntry['postings'] = [{ account: 'CASH', amount: input.netReceived }, { account: 'PARTNER_PAYABLE', amount: input.deductions, partnerId: partner.id }];
    for (const l of input.lines) {
      const d = await tx.get<Delivery>('deliveries', l.orderId);
      if (!d || d.paymentMethod !== 'COD' || d.managedBy !== 'PLATFORM') throw badRequest(`${d?.orderNumber ?? l.orderId} is not a platform cash-on-delivery order.`);
      if (d.partnerId !== partner.id) throw badRequest(`${d.orderNumber} was delivered by another partner.`);
      const outstanding = round2(d.codCollected - d.codRemitted);
      if (outstanding <= 0) throw conflict(`${d.orderNumber}: nothing left to remit (collected ${d.codCollected}, already remitted ${d.codRemitted}).`);
      if (l.amount > outstanding + 0.001) throw badRequest(`${d.orderNumber}: at most ${outstanding} is outstanding.`);
      tx.update('deliveries', d.id, { codRemitted: round2(d.codRemitted + l.amount), updatedAt: nowIso() });
      postings.push({ account: 'COD_RECEIVABLE', amount: -l.amount, ...(d.codPartnerId ? { partnerId: d.codPartnerId } : {}) });
      lines.push({ orderId: d.orderId, orderNumber: d.orderNumber, amount: l.amount });
    }
    const rem: CodRemittance = stamp({ id, ref: await nextRef(tx, 'codRemittance', 'REM'), partnerId: partner.id, partnerName: partner.name, reference: input.reference, receivedAt: input.receivedAt ? new Date(input.receivedAt).toISOString() : nowIso(), lines, deductions: input.deductions, netReceived: input.netReceived, ...(input.note ? { note: input.note } : {}) }, req.user!.id);
    tx.set('codRemittances', rem);
    tx.set('idempotency', { id: refKey, remittanceId: id, createdAt: nowIso() });
    await post(tx, { key: `cod-remit:${id}`, event: 'COD_REMITTED', occurredAt: rem.receivedAt, partnerId: partner.id, remittanceId: id, memo: `COD remittance ${rem.ref} from ${partner.name} (${input.reference}) for ${lines.length} order(s)`, postings }, req.user!.id);
    return rem;
  });
  await audit(req, 'cod.remittance', 'codRemittances', doc.id, { partner: doc.partnerName, reference: doc.reference, netReceived: doc.netReceived, orders: doc.lines.length });
  res.status(201).json(doc);
}));

r.post('/finance/partners/:id/payments', PAYOUT, ah(async (req, res) => {
  const input = parse(z.object({ amount: money.refine((v) => v > 0, 'Enter an amount'), reference: z.string().trim().min(3).max(80), note: z.string().trim().max(300).optional() }), req.body);
  const entry = await db().transaction(async (tx) => {
    const partner = await tx.get<DeliveryPartner>('deliveryPartners', req.params.id);
    if (!partner) throw notFound('Partner not found');
    const e = await post(tx, { key: `partner-pay:${partner.id}:${input.reference.toUpperCase()}`, event: 'PARTNER_PAYMENT', partnerId: partner.id, memo: `Paid ${partner.name} (${input.reference})${input.note ? `: ${input.note}` : ''}`, postings: [{ account: 'PARTNER_PAYABLE', amount: input.amount, partnerId: partner.id }, { account: 'CASH', amount: -input.amount }] }, req.user!.id);
    if (!e) throw conflict('A payment with this reference is already recorded for this partner.');
    return e;
  });
  await audit(req, 'delivery.partner_payment', 'deliveryPartners', req.params.id, input);
  res.status(201).json(entry);
}));

// ───────────────────────── Refunds (partial) and adjustments ─────────────────────────
/** Finance raises a refund for some items or charges of an order (damaged / missing items, partial delivery, goodwill). */
r.post('/finance/orders/:id/refunds', VIEW, ah(async (req, res) => {
  const input = parse(z.object({
    lines: z.array(z.object({ index: z.coerce.number().int().min(0), quantity: z.coerce.number().int().min(1) })).max(50).default([]),
    shipping: money.default(0), codCharge: money.default(0), reason: z.string().trim().min(5).max(500),
  }), req.body);
  const refund = await db().transaction(async (tx) => {
    const o = await tx.get<Order>('orders', req.params.id);
    if (!o) throw notFound('Order not found');
    const delivered = ['DELIVERED', 'RETURN_REQUESTED', 'RETURNED'].includes(o.status) || o.paymentStatus === 'PARTIALLY_REFUNDED';
    if (!delivered && o.paymentStatus !== 'PAID') throw conflict('Nothing has been paid for this order yet.');
    if (o.paymentMethod === 'COD' && !delivered) throw conflict('A cash-on-delivery order is only paid on delivery.');
    const existing = await tx.list<Refund>('refunds', { where: [['orderId', '==', o.id]] });
    validateRefund(o, existing, input);
    const amount = refundAmount(o.items, input);
    const doc: Refund = stamp({ id: newId('rf_'), orderId: o.id, userId: o.userId, amount, reason: input.reason, status: 'REQUESTED' as const, lines: input.lines, shipping: input.shipping, codCharge: input.codCharge, stage: delivered ? 'AFTER_DELIVERY' as const : 'BEFORE_DELIVERY' as const }, req.user!.id);
    tx.set('refunds', doc);
    return doc;
  });
  await audit(req, 'refund.create', 'refunds', refund.id, { orderId: refund.orderId, amount: refund.amount, lines: refund.lines });
  res.status(201).json(refund);
}));

r.post('/finance/adjustments', PAYOUT, ah(async (req, res) => {
  const input = parse(z.object({ vendorId: z.string().max(60), kind: z.enum(['CREDIT', 'DEDUCTION']), amount: money.refine((v) => v > 0, 'Enter an amount'), reason: z.string().trim().min(5).max(300), orderId: z.string().max(60).optional() }), req.body);
  const vendor = await db().get<Vendor>('vendors', input.vendorId);
  if (!vendor) throw badRequest('Vendor not found.');
  let orderNumber: string | undefined;
  if (input.orderId) {
    const o = await db().get<Order>('orders', input.orderId);
    if (!o || !o.vendorIds.includes(vendor.id)) throw badRequest('That order does not belong to this vendor.');
    orderNumber = o.orderNumber;
  }
  const id = newId('adj_');
  const signed = input.kind === 'CREDIT' ? input.amount : -input.amount;
  const entry = await db().transaction((tx) => post(tx, {
    key: `adj:${id}`, event: 'MANUAL_ADJUSTMENT', vendorId: vendor.id, ...(input.orderId ? { orderId: input.orderId, orderNumber } : {}),
    memo: `${input.kind === 'CREDIT' ? 'Adjustment' : 'Deduction'}: ${input.reason}`,
    postings: [{ account: 'ADJUSTMENTS', amount: signed }, { account: 'VENDOR_PAYABLE', amount: -signed, vendorId: vendor.id }],
  }, req.user!.id));
  await audit(req, 'finance.adjustment', 'vendors', vendor.id, { ...input, entryId: entry?.id });
  await notify([vendor.ownerUserId], { event: 'finance.adjustment', title: `${input.kind === 'CREDIT' ? 'Credit' : 'Deduction'} of NPR ${input.amount} on your account`, body: input.reason, link: '/vendor/finance' });
  res.status(201).json(entry);
}));

// ───────────────────────── Settlements ─────────────────────────
r.get('/finance/settlements', VIEW, ah(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const vendorId = typeof req.query.vendorId === 'string' ? req.query.vendorId : '';
  const list = (await db().list<Settlement>('settlements')).filter((s) => (!status || s.status === status) && (!vendorId || s.vendorId === vendorId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(list.map(({ lines, ...s }) => ({ ...s, lineCount: lines.length })), req.query));
}));

/** What each vendor could be settled for right now, and what is still waiting (with the reason). */
r.get('/finance/settlements/preview', VIEW, ah(async (req, res) => {
  const vendors = (await db().list<Vendor>('vendors')).filter((v) => !req.query.vendorId || v.id === req.query.vendorId);
  const settings = await getSettings();
  const out = [];
  for (const v of vendors) {
    const { ready, waiting } = await db().transaction((tx) => vendorBalance(tx, v.id));
    const profile = await db().transaction((tx) => financeProfile(tx, v.id));
    if (!ready.length && !waiting.length) continue;
    out.push({
      vendorId: v.id, vendorName: v.businessName, available: round2(ready.reduce((s, e) => s + vendorPayableEffect(e, v.id), 0)), pending: round2(waiting.reduce((s, w) => s + vendorPayableEffect(w.entry, v.id), 0)),
      readyLines: ready.length, waiting: waiting.slice(0, 20).map((w) => ({ order: w.entry.orderNumber, memo: w.entry.memo, amount: vendorPayableEffect(w.entry, v.id), reason: w.reason })),
      schedule: profile.schedule ?? settings.finance.settlementSchedule, minimumPayout: profile.minimumPayout ?? settings.finance.minimumPayout, hold: profile.hold, payoutAccountVerified: profile.payoutAccountVerified,
    });
  }
  res.json(out);
}));

r.post('/finance/settlements', PAYOUT, ah(async (req, res) => {
  const input = parse(z.object({ vendorId: z.string().max(60), note: z.string().trim().max(300).optional() }), req.body);
  const r1 = await buildSettlement({ vendorId: input.vendorId, kind: 'MANUAL', periodEnd: nowIso(), by: req.user!.id, note: input.note });
  if (!r1.settlement) throw conflict(`No settlement was created: ${r1.skipped}.`);
  await audit(req, 'settlement.create', 'settlements', r1.settlement.id, { ref: r1.settlement.ref, vendorId: input.vendorId, net: r1.settlement.totals.net });
  res.status(201).json(r1.settlement);
}));

/** Runs the weekly / monthly statement generation now (the server also runs it every hour). Creates statements only; pays nothing. */
r.post('/finance/settlements/run', PAYOUT, ah(async (req, res) => {
  const out = await runScheduledSettlements(req.user!.id);
  await audit(req, 'settlement.run_schedule', 'settlements', 'schedule', out);
  res.json(out);
}));

r.get('/finance/settlements/:id', requireAuth, ah(async (req, res) => {
  const s = await settlementFor(req, req.params.id);
  res.json(s);
}));

r.post('/finance/settlements/:id/status', PAYOUT, ah(async (req, res) => {
  const input = parse(z.object({
    status: z.enum(SETTLEMENT_STATUSES), note: z.string().trim().max(500).optional(),
    method: z.enum(['BANK_TRANSFER', 'ESEWA', 'KHALTI', 'OTHER']).optional(), reference: z.string().trim().max(80).optional(), verified: z.boolean().optional(),
  }), req.body);
  const s = await changeSettlementStatus(req.params.id, input.status as SettlementStatus, input, req.user!);
  await audit(req, `settlement.${input.status.toLowerCase()}`, 'settlements', s.id, { ref: s.ref, net: s.totals.net, note: input.note, method: input.method, reference: input.reference });
  const vendor = await db().get<Vendor>('vendors', s.vendorId);
  if (vendor && ['APPROVED', 'PAID', 'ON_HOLD', 'REJECTED'].includes(input.status)) {
    await notify([vendor.ownerUserId], { event: `settlement.${input.status.toLowerCase()}`, title: `Settlement ${s.ref} ${input.status === 'ON_HOLD' ? 'on hold' : input.status.toLowerCase()}`, body: input.status === 'PAID' ? `NPR ${s.totals.net} paid (reference ${input.reference}).` : input.note ?? '', link: '/vendor/finance', email: input.status === 'PAID' });
  }
  res.json(s);
}));

async function settlementFor(req: Request, id: string) {
  const s = await db().get<Settlement>('settlements', id);
  const u = req.user!;
  // Vendors see only their own settlements; finance sees all. Anything else is "not found".
  if (!s || !(can(u, 'finance:manage') || (u.vendorId === s.vendorId && can(u, 'vendor:finance_own')))) throw notFound('Settlement not found');
  return s;
}
r.get('/finance/settlements/:id/statement.pdf', requireAuth, ah(async (req, res) => {
  const s = await settlementFor(req, req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="statement-${s.ref}.pdf"`);
  settlementStatementPdf(res, s, { settings: await getSettings(), vendor: await db().get<Vendor>('vendors', s.vendorId) });
}));

// Vendor payout profile (finance side)
r.get('/finance/vendors/:vendorId/profile', VIEW, ah(async (req, res) => res.json(await db().transaction((tx) => financeProfile(tx, req.params.vendorId)))));
r.put('/finance/vendors/:vendorId/profile', PAYOUT, ah(async (req, res) => {
  const input = parse(z.object({
    schedule: z.enum(['WEEKLY', 'MONTHLY', 'MANUAL']).nullable(), minimumPayout: money.nullable(), hold: z.boolean(), holdReason: z.string().trim().max(300).optional(), verifyPayoutAccount: z.boolean().optional(),
  }), req.body);
  if (!(await db().get('vendors', req.params.vendorId))) throw notFound('Vendor not found');
  if (input.hold && !input.holdReason) throw badRequest('Give a reason for holding payouts.');
  const doc = await db().transaction(async (tx) => {
    const cur = await financeProfile(tx, req.params.vendorId);
    if (input.verifyPayoutAccount && !cur.payoutAccount) throw badRequest('The vendor has not entered a payout account yet.');
    const next: VendorFinanceProfile = { ...cur, schedule: input.schedule, minimumPayout: input.minimumPayout, hold: input.hold, holdReason: input.hold ? input.holdReason : '', updatedAt: nowIso(), ...(input.verifyPayoutAccount ? { payoutAccountVerified: true, payoutAccountVerifiedBy: req.user!.id } : {}) };
    tx.set('vendorFinance', next);
    return next;
  });
  await audit(req, 'finance.vendor_profile', 'vendors', req.params.vendorId, input);
  res.json(doc);
}));

// ───────────────────────── Vendor's own finance area ─────────────────────────
const OWN = requirePerm('vendor:finance_own');
function ownVendor(req: Request) {
  const id = req.user!.vendorId;
  if (!id) throw forbidden('Only a registered seller has a finance area.');
  return id;
}
const maskAccount = (s?: string) => (s ? s.replace(/\d(?=\d{4})/g, '•') : undefined);

r.get('/vendor/finance', OWN, ah(async (req, res) => {
  const vendorId = ownVendor(req);
  const settings = await getSettings();
  const [orders, entries, settlements, rules] = await Promise.all([
    db().list<Order>('orders', { where: [['vendorIds', 'array-contains', vendorId]] }), db().list<LedgerEntry>('ledgerEntries', { where: [['vendorId', '==', vendorId]] }),
    db().list<Settlement>('settlements', { where: [['vendorId', '==', vendorId]] }), db().list<CommissionRule>('commissionRules'),
  ]);
  const { ready, waiting } = await db().transaction((tx) => vendorBalance(tx, vendorId));
  const profile = await db().transaction((tx) => financeProfile(tx, vendorId));
  const effect = (ev: LedgerEntry['event']) => round2(entries.filter((e) => e.event === ev).reduce((s, e) => s + vendorPayableEffect(e, vendorId), 0));
  const live = orders.filter((o) => o.status !== 'CANCELLED');
  const rule = resolveCommissionRule(rules.filter((x) => x.scope !== 'PRODUCT'), { vendorId, productId: '', at: nowIso() });
  const schedule = profile.schedule ?? settings.finance.settlementSchedule;
  const sum = (list: Order[]) => round2(list.reduce((s, o) => s + o.items.reduce((x, i) => x + i.lineTotal, 0), 0));
  res.json({
    totalSales: sum(live), orders: live.length,
    deliveredSales: effect('ORDER_DELIVERED'),
    cancelledOrders: orders.filter((o) => o.status === 'CANCELLED').length,
    returnedOrders: orders.filter((o) => ['RETURNED', 'REFUNDED'].includes(o.status)).length,
    commissionRate: rule ? describeRate({ type: rule.type, rate: rule.value }) : `${settings.commissionPercent}%`,
    productOverrides: rules.filter((x) => x.scope === 'PRODUCT' && x.vendorId === vendorId && x.effectiveFrom <= nowIso()).length,
    totalCommission: round2(-effect('COMMISSION_EARNED')),
    refundDeductions: round2(-effect('REFUND_ISSUED')),
    codHeld: round2(-effect('COD_COLLECTED')),
    adjustments: effect('MANUAL_ADJUSTMENT'),
    pendingEarnings: round2(waiting.reduce((s, w) => s + vendorPayableEffect(w.entry, vendorId), 0)),
    availableBalance: round2(ready.reduce((s, e) => s + vendorPayableEffect(e, vendorId), 0)),
    inSettlement: round2(settlements.filter((s) => ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'ON_HOLD'].includes(s.status)).reduce((s, x) => s + x.totals.net, 0)),
    amountPaid: round2(settlements.filter((s) => s.status === 'PAID').reduce((s, x) => s + x.totals.net, 0)),
    schedule, nextPayoutDate: nextPayoutDate(schedule, now().getTime(), settings.finance.weekStartsOn), minimumPayout: profile.minimumPayout ?? settings.finance.minimumPayout,
    hold: profile.hold, holdReason: profile.hold ? profile.holdReason : undefined,
    payout: { method: profile.payoutMethod, account: maskAccount(profile.payoutAccount), verified: profile.payoutAccountVerified },
    waiting: waiting.slice(0, 30).map((w) => ({ order: w.entry.orderNumber, memo: w.entry.memo, amount: vendorPayableEffect(w.entry, vendorId), reason: w.reason })),
    settlements: settlements.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((s) => ({ id: s.id, ref: s.ref, kind: s.kind, periodStart: s.periodStart, periodEnd: s.periodEnd, status: s.status, net: s.totals.net, totals: s.totals, paidAt: s.payout?.paidAt, reference: s.payout?.reference, createdAt: s.createdAt })),
  });
}));

/** The vendor's orders with the commission frozen on each line (never other vendors' data). */
r.get('/vendor/finance/orders', OWN, ah(async (req, res) => {
  const vendorId = ownVendor(req);
  const orders = (await db().list<Order>('orders', { where: [['vendorIds', 'array-contains', vendorId]] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rows = orders.map((o) => ({ id: o.id, orderNumber: o.orderNumber, createdAt: o.createdAt, status: o.status, paymentMethod: o.paymentMethod, sales: round2(o.items.reduce((s, i) => s + i.lineTotal, 0)), commission: o.commission ?? 0, rate: [...new Set(o.items.map((i) => (i.commission ? describeRate(i.commission) : '')).filter(Boolean))].join(', '), earning: o.vendorEarning ?? null }));
  if (req.query.format && req.query.format !== 'json') return sendRows(res, String(req.query.format), 'my-commission', 'My orders and commission', rows.map(({ id: _id, ...x }) => x));
  res.json(paginate(rows, req.query));
}));

r.put('/vendor/finance/payout-account', OWN, ah(async (req, res) => {
  const vendorId = ownVendor(req);
  if (!(await db().get<Vendor>('vendors', vendorId))) throw notFound('Vendor not found');
  const input = parse(z.object({ method: z.enum(['BANK_TRANSFER', 'ESEWA', 'KHALTI']), account: z.string().trim().min(5).max(200) }), req.body);
  const doc = await db().transaction(async (tx) => {
    const cur = await financeProfile(tx, vendorId);
    // A changed payout account must be verified by finance again before any payout is approved.
    const next: VendorFinanceProfile = { ...cur, payoutMethod: input.method, payoutAccount: input.account, payoutAccountVerified: false, payoutAccountVerifiedBy: '', updatedAt: nowIso() };
    tx.set('vendorFinance', next);
    return next;
  });
  await audit(req, 'finance.payout_account_change', 'vendors', vendorId, { method: input.method });
  res.json({ method: doc.payoutMethod, account: maskAccount(doc.payoutAccount), verified: false });
}));

// ───────────────────────── Customer invoice ─────────────────────────
async function invoiceOrder(req: Request) {
  const o = await db().get<Order>('orders', req.params.id);
  const u = req.user!;
  // Customers: own orders only. Finance / admins may open any. Vendors never see the combined customer invoice.
  if (!o || !(o.userId === u.id || can(u, 'finance:manage') || isAdmin(u))) throw notFound('Order not found');
  return o;
}
r.get('/orders/:id/customer-invoice', requireAuth, ah(async (req, res) => {
  const o = await invoiceOrder(req);
  const inv = (await db().get<CustomerInvoice>('customerInvoices', `ci_${o.checkoutId ?? o.id}`)) ?? (await issueCustomerInvoice(o));
  const settings = await getSettings();
  res.json(inv ? { invoice: inv } : { invoice: null, reason: settings.invoice.stage === 'CONFIRMED' ? 'The invoice is issued once every seller has confirmed their part of this order.' : 'The invoice is issued once every part of this order has been delivered.' });
}));
r.get('/orders/:id/customer-invoice.pdf', requireAuth, ah(async (req, res) => {
  const o = await invoiceOrder(req);
  const inv = (await db().get<CustomerInvoice>('customerInvoices', `ci_${o.checkoutId ?? o.id}`)) ?? (await issueCustomerInvoice(o));
  if (!inv) throw conflict('The invoice for this order has not been issued yet.');
  const orders = (await Promise.all(inv.orderIds.map((id) => db().get<Order>('orders', id)))).filter(Boolean) as Order[];
  const statuses = orders.map((x) => x.paymentStatus);
  const paymentStatus = statuses.every((s) => s === statuses[0]) ? statuses[0] : 'MIXED';
  const logoFile = inv.company.logoFileId ? await db().get<StoredFile>('files', inv.company.logoFileId) : null;
  const logo = logoFile ? await readStoredFile(logoFile) : null;
  const settings = await getSettings();
  await audit(req, 'invoice.download', 'customerInvoices', inv.id, { invoiceNumber: inv.invoiceNumber });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNumber}.pdf"`);
  customerInvoicePdf(res, inv, { currency: settings.currency, paymentStatus, orderStatus: Object.fromEntries(orders.map((x) => [x.id, x.status])), logo });
}));

/** Finance view of an order's money: snapshot, delivery, refunds, payments and ledger entries. */
r.get('/finance/orders/:id', VIEW, ah(async (req, res) => {
  const o = await db().get<Order>('orders', req.params.id);
  if (!o) throw notFound('Order not found');
  const [delivery, refunds, payments, entries] = await Promise.all([
    db().get<Delivery>('deliveries', o.id), db().list<Refund>('refunds', { where: [['orderId', '==', o.id]] }), db().list<Payment>('payments', { where: [['targetId', '==', o.id]] }),
    db().list<LedgerEntry>('ledgerEntries', { where: [['orderId', '==', o.id]] }),
  ]);
  res.json({ order: o, delivery, refunds, payments, ledger: entries.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)) });
}));

export type { User };
export default r;
