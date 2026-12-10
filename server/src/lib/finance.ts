// Marketplace finance engine: commission snapshots, delivery / COD records, ledger bookings for order events,
// refunds, settlement eligibility and building, scheduled statements, and customer invoices.
//
// Money flow (see docs/FINANCE.md):
//   prepaid payment confirmed → CASH / CUSTOMER_DEPOSITS
//   COD delivered             → the courier (platform delivery) or the seller (seller delivery) holds the cash
//   delivered                 → seller earns line totals (+ platform coupon subsidy); platform earns commission,
//                               and on platform deliveries the customer's delivery and COD charges
//   refund paid               → back out of CASH; after delivery the seller (and commission, if configured) bears it
//   settlement approved/paid  → VENDOR_PAYABLE → VENDOR_PAYOUT_PENDING → CASH
// Revenue is only recognised at delivery, and an expected COD amount is never treated as cash until it is remitted.
import { db, type Tx } from '../db';
import { badRequest, conflict, newId, nextRef, notFound, now, nowIso, stamp } from './core';
import { post } from './ledger';
import { getSettings } from './services';
import { round2 } from '../../../shared/calc';
import { formatAddress } from '../../../shared/nepal';
import {
  INVOICE_STAGE_STATUSES, SETTLEMENT_FLOW, calcCommission, codCollectionFee, describeRate, lastCompletedPeriod, ledgerId, matchDeliveryRate,
  summarizeSettlement, totalCharges, vendorPayableEffect,
  type CommissionRule, type CommissionSnapshot, type CustomerInvoice, type Delivery, type DeliveryPartner, type DeliveryRate, type LedgerEntry,
  type PayoutMethod, type Posting, type RefundLine, type Settlement, type SettlementLine, type SettlementSchedule, type SettlementStatus, type VendorFinanceProfile,
} from '../../../shared/finance';
import type { Order, OrderItem, PlatformSettings, Refund, Ticket, User, Vendor } from '../../../shared/types';

const SYSTEM = 'system';
export const isPrepaid = (o: Pick<Order, 'paymentMethod'>) => o.paymentMethod !== 'COD';
const itemsTotal = (o: Order) => round2(o.items.reduce((s, i) => s + i.lineTotal, 0));
const subsidyOf = (i: OrderItem) => (i.commission?.couponFundedBy === 'PLATFORM' ? i.commission.couponShare : 0);
const commissionOf = (o: Order) => round2(o.items.reduce((s, i) => s + (i.commission?.amount ?? 0), 0));
const historyAt = (o: Order, status: string) => [...o.history].reverse().find((h) => h.status === status)?.at;

// ───────────────────────── Commission ─────────────────────────
export async function commissionRules(tx?: Tx) {
  return tx ? tx.list<CommissionRule>('commissionRules') : db().list<CommissionRule>('commissionRules');
}

/** Order line extras computed at checkout: discount parts, VAT rate, weight and the frozen commission snapshot. */
export function lineFinance(
  l: { productId: string; vendorId: string; quantity: number; weightKg?: number },
  calc: { gross: number; productDiscount: number; couponShare: number; tax: number; lineTotal: number; taxPercent: number },
  rule: CommissionRule | null, settings: PlatformSettings,
): Pick<OrderItem, 'productDiscount' | 'couponDiscount' | 'taxPercent' | 'weightKg' | 'commission'> {
  const commission = calcCommission({ ...calc, quantity: l.quantity }, rule, { base: settings.finance.commissionBase, couponFundedBy: settings.finance.couponFundedBy, fallbackPercent: settings.commissionPercent });
  return { productDiscount: calc.productDiscount, couponDiscount: calc.couponShare, taxPercent: calc.taxPercent, weightKg: l.weightKg, commission };
}

// ───────────────────────── Delivery records ─────────────────────────
export function newDelivery(o: Order): Delivery {
  const managedBy = o.shipment?.managedBy ?? 'SELLER';
  return {
    id: o.id, orderId: o.id, orderNumber: o.orderNumber, vendorId: o.vendorIds[0], managedBy, status: 'PENDING', paymentMethod: o.paymentMethod,
    customerCharge: o.shipping, codCharge: o.codCharge ?? 0, weightKg: round2(o.items.reduce((s, i) => s + (i.weightKg ?? 0) * i.quantity, 0)),
    codExpected: o.paymentMethod === 'COD' ? o.total : 0, codCollected: 0, codRemitted: 0,
    charges: { partnerCharge: 0, codCollectionFee: 0, pickupFee: 0, returnFee: 0, failedDeliveryFee: 0, additional: [] },
    chargesBooked: 0, chargeBookings: 0, createdAt: o.createdAt, updatedAt: nowIso(),
    ...(o.shipment?.courier ? { partnerName: o.shipment.courier } : {}), ...(o.shipment?.trackingNumber ? { trackingNumber: o.shipment.trackingNumber } : {}),
  };
}
export async function deliveryFor(tx: Tx, o: Order) {
  return (await tx.get<Delivery>('deliveries', o.id)) ?? newDelivery(o);
}

/** Books any change in a platform delivery's partner charges (Dr DELIVERY_EXPENSE / Cr PARTNER_PAYABLE). Mutates `d`. */
export async function bookDeliveryCharges(tx: Tx, d: Delivery, by: string, at?: string) {
  if (d.managedBy !== 'PLATFORM' || !d.partnerId) return null;
  const delta = round2(totalCharges(d.charges) - d.chargesBooked);
  if (delta === 0) return null;
  const n = d.chargeBookings + 1;
  const e = await post(tx, {
    key: `delivery-fee:${d.orderId}:${n}`, event: 'DELIVERY_FEE_CHARGED', occurredAt: at, orderId: d.orderId, orderNumber: d.orderNumber, partnerId: d.partnerId,
    memo: n === 1 ? `${d.partnerName ?? 'Delivery partner'} charges for ${d.orderNumber}` : `Correction ${n - 1} to ${d.partnerName ?? 'delivery partner'} charges for ${d.orderNumber}`,
    postings: [{ account: 'DELIVERY_EXPENSE', amount: delta }, { account: 'PARTNER_PAYABLE', amount: -delta, partnerId: d.partnerId }],
  }, by);
  if (e) { d.chargesBooked = round2(d.chargesBooked + delta); d.chargeBookings = n; }
  return e;
}

async function partnerOf(tx: Tx, d: Delivery) {
  return d.partnerId ? tx.get<DeliveryPartner>('deliveryPartners', d.partnerId) : null;
}

// ───────────────────────── Order events ─────────────────────────
export async function bookOrderCreated(tx: Tx, o: Order, by: string) {
  return post(tx, { key: `order:${o.id}`, event: 'ORDER_CREATED', occurredAt: o.createdAt, orderId: o.id, orderNumber: o.orderNumber, vendorId: o.vendorIds[0], amount: o.total, memo: `Order ${o.orderNumber} placed (${o.paymentMethod})`, postings: [] }, by);
}

/** Prepaid money actually received by the platform (bank transfer confirmed, gateway verified). */
export async function bookPayment(tx: Tx, o: Order, amount: number, reference: string, by: string, at?: string) {
  return post(tx, {
    key: `payment:${o.id}`, event: 'PAYMENT_RECEIVED', occurredAt: at, orderId: o.id, orderNumber: o.orderNumber, vendorId: o.vendorIds[0],
    memo: `${o.paymentMethod} payment for ${o.orderNumber} (${reference})`,
    postings: [{ account: 'CASH', amount }, { account: 'CUSTOMER_DEPOSITS', amount: -amount }],
  }, by);
}

/** Delivery: COD collection, revenue recognition (seller earnings + platform delivery/COD charges) and commission. Mutates `d`. */
export async function bookDelivered(tx: Tx, o: Order, d: Delivery, by: string, at?: string) {
  const vendorId = o.vendorIds[0];
  const base = { occurredAt: at, orderId: o.id, orderNumber: o.orderNumber, vendorId };
  const platform = d.managedBy === 'PLATFORM';
  if (o.paymentMethod === 'COD') {
    const holder: Posting = platform ? { account: 'COD_RECEIVABLE', amount: o.total, ...(d.partnerId ? { partnerId: d.partnerId } : {}) } : { account: 'VENDOR_PAYABLE', amount: o.total, vendorId };
    const e = await post(tx, { ...base, key: `cod-collected:${o.id}`, event: 'COD_COLLECTED', partnerId: d.partnerId, memo: `COD ${o.orderNumber} collected by ${platform ? d.partnerName ?? 'delivery partner' : 'the seller'}`, postings: [holder, { account: 'CUSTOMER_DEPOSITS', amount: -o.total }] }, by);
    if (e) { d.codCollected = o.total; if (d.partnerId) d.codPartnerId = d.partnerId; }
  }
  const lines = itemsTotal(o);
  const subsidy = round2(o.items.reduce((s, i) => s + subsidyOf(i), 0));
  const shipping = o.shipping;
  const cod = o.codCharge ?? 0;
  const toVendor = round2(lines + subsidy + (platform ? 0 : shipping + cod));
  const postings: Posting[] = [
    { account: 'CUSTOMER_DEPOSITS', amount: o.total },
    { account: 'COUPON_EXPENSE', amount: subsidy },
    { account: 'VENDOR_PAYABLE', amount: -toVendor, vendorId },
    { account: 'DELIVERY_REVENUE', amount: platform ? -shipping : 0 },
    { account: 'COD_CHARGE_REVENUE', amount: platform ? -cod : 0 },
  ];
  const diff = round2(postings.reduce((s, p) => s + p.amount, 0));
  if (diff) postings.push({ account: 'ROUNDING', amount: -diff });
  await post(tx, { ...base, key: `delivered:${o.id}`, event: 'ORDER_DELIVERED', memo: `${o.orderNumber} delivered: seller sales${subsidy ? ' incl. coupon subsidy' : ''}${platform ? '' : ', delivery and COD charges'}`, postings }, by);
  const commission = commissionOf(o) || round2(o.commission ?? 0);
  await post(tx, { ...base, key: `commission:${o.id}`, event: 'COMMISSION_EARNED', memo: `Commission on ${o.orderNumber} (${[...new Set(o.items.map((i) => (i.commission ? describeRate(i.commission) : '')).filter(Boolean))].join(', ') || 'platform rate'})`, postings: [{ account: 'VENDOR_PAYABLE', amount: commission, vendorId }, { account: 'COMMISSION_REVENUE', amount: -commission }] }, by);
  if (platform && d.partnerId) {
    const partner = await partnerOf(tx, d);
    if (partner && o.paymentMethod === 'COD' && !d.charges.codCollectionFee) d.charges.codCollectionFee = codCollectionFee(partner, o.total);
    await bookDeliveryCharges(tx, d, by, at);
  }
  d.status = 'DELIVERED';
}

/**
 * Finance side effects of an order status change, inside the same transaction. Returns refunds it created.
 * DELIVERED → bookings; RETURNED → partner return fee; CANCELLED → delivery cancelled and, if the customer paid, a refund request.
 */
export async function onOrderStatus(tx: Tx, before: Order, after: Order, by: string, current?: Delivery) {
  // Pass `current` when this transaction already changed the delivery record: a transaction cannot read its own writes.
  const d = current ?? (await deliveryFor(tx, after));
  if (!(d.managedBy === 'PLATFORM' && d.partnerId)) d.managedBy = after.shipment?.managedBy ?? d.managedBy;
  if (after.shipment?.trackingNumber) d.trackingNumber = after.shipment.trackingNumber;
  if (!d.partnerId && after.shipment?.courier) d.partnerName = after.shipment.courier;
  const created: Refund[] = [];
  const at = nowIso();
  if (after.status !== before.status) {
    if (after.status === 'DELIVERED') await bookDelivered(tx, after, d, by, at);
    else if (['SHIPPED', 'OUT_FOR_DELIVERY'].includes(after.status)) d.status = after.status === 'SHIPPED' ? 'PICKED_UP' : 'IN_TRANSIT';
    else if (after.status === 'RETURNED') {
      d.status = 'RETURNED';
      const partner = d.managedBy === 'PLATFORM' ? await partnerOf(tx, d) : null;
      if (partner && !d.charges.returnFee) d.charges.returnFee = partner.returnFee;
      await bookDeliveryCharges(tx, d, by, at);
    } else if (after.status === 'CANCELLED') {
      if (d.status !== 'FAILED') d.status = 'CANCELLED';
      if (before.paymentStatus === 'PAID') {
        const open = (await tx.list<Refund>('refunds', { where: [['orderId', '==', after.id]] })).some((r) => r.status !== 'REJECTED');
        if (!open) {
          const refund: Refund = stamp({ id: newId('rf_'), orderId: after.id, userId: after.userId, amount: after.total, reason: `Order ${after.orderNumber} cancelled after payment`, status: 'REQUESTED' as const, lines: after.items.map((i, index) => ({ index, quantity: i.quantity })), shipping: after.shipping, codCharge: after.codCharge ?? 0, stage: 'BEFORE_DELIVERY' as const });
          tx.set('refunds', refund);
          created.push(refund);
        }
      }
    }
  }
  d.updatedAt = at;
  tx.set('deliveries', d);
  return created;
}

// ───────────────────────── Refunds ─────────────────────────
/** Quantities (per line), delivery and COD charge already refunded or in progress for an order. */
export function refundedSoFar(o: Order, refunds: Refund[]) {
  const qty = o.items.map(() => 0);
  let shipping = 0;
  let cod = 0;
  for (const r of refunds) {
    if (r.status === 'REJECTED') continue;
    const lines = r.lines ?? o.items.map((i, index) => ({ index, quantity: i.quantity }));
    for (const l of lines) qty[l.index] += l.quantity;
    shipping += r.lines ? r.shipping ?? 0 : o.shipping;
    cod += r.lines ? r.codCharge ?? 0 : o.codCharge ?? 0;
  }
  return { qty, shipping: round2(shipping), codCharge: round2(cod) };
}

/** Validates a partial / full refund request against what is still refundable. */
export function validateRefund(o: Order, existing: Refund[], req: { lines: RefundLine[]; shipping: number; codCharge: number }) {
  const done = refundedSoFar(o, existing);
  for (const l of req.lines) {
    const item = o.items[l.index];
    if (!item) throw badRequest(`Order line ${l.index + 1} does not exist.`);
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw badRequest('Refund quantities must be whole numbers of at least 1.');
    if (done.qty[l.index] + l.quantity > item.quantity) throw badRequest(`${item.name}: only ${item.quantity - done.qty[l.index]} more can be refunded.`);
  }
  if (req.shipping < 0 || round2(done.shipping + req.shipping) > o.shipping) throw badRequest(`At most ${round2(o.shipping - done.shipping)} of the delivery charge can still be refunded.`);
  if (req.codCharge < 0 || round2(done.codCharge + req.codCharge) > (o.codCharge ?? 0)) throw badRequest('The COD charge refund is more than what is left.');
  if (!req.lines.length && !req.shipping && !req.codCharge) throw badRequest('Choose at least one item or charge to refund.');
}

/** Books a paid refund. Before delivery it only returns the customer's deposit; after delivery the seller bears the items. */
export async function bookRefund(tx: Tx, rf: Refund, o: Order, settings: PlatformSettings, by: string) {
  const vendorId = o.vendorIds[0];
  const delivered = Boolean(await tx.get('ledgerEntries', ledgerId(`delivered:${o.id}`)));
  const base = { key: `refund:${rf.id}`, event: 'REFUND_ISSUED' as const, orderId: o.id, orderNumber: o.orderNumber, vendorId, refundId: rf.id };
  if (!delivered) {
    if (o.paymentMethod === 'COD') return null; // nothing was paid before delivery
    return post(tx, { ...base, memo: `Refund for ${o.orderNumber} (not delivered)`, postings: [{ account: 'CUSTOMER_DEPOSITS', amount: rf.amount }, { account: 'CASH', amount: -rf.amount }] }, by);
  }
  const lines = rf.lines ?? o.items.map((i, index) => ({ index, quantity: i.quantity }));
  const shipping = rf.lines ? rf.shipping ?? 0 : o.shipping;
  const cod = rf.lines ? rf.codCharge ?? 0 : o.codCharge ?? 0;
  const d = (await tx.get<Delivery>('deliveries', o.id)) ?? newDelivery(o);
  const platform = d.managedBy === 'PLATFORM';
  let vendorDebit = 0;
  let subsidy = 0;
  let commissionBack = 0;
  for (const l of lines) {
    const it = o.items[l.index];
    const f = l.quantity / it.quantity;
    vendorDebit += it.lineTotal * f;
    subsidy += subsidyOf(it) * f;
    if (settings.finance.refundCommissionOnReturn) commissionBack += (it.commission?.amount ?? 0) * f;
  }
  if (!platform) vendorDebit += shipping + cod;
  const postings: Posting[] = [
    { account: 'VENDOR_PAYABLE', amount: round2(vendorDebit + subsidy - commissionBack), vendorId },
    { account: 'COUPON_EXPENSE', amount: -round2(subsidy) },
    { account: 'COMMISSION_REVENUE', amount: round2(commissionBack) },
    { account: 'DELIVERY_REVENUE', amount: platform ? shipping : 0 },
    { account: 'COD_CHARGE_REVENUE', amount: platform ? cod : 0 },
    { account: 'CASH', amount: -rf.amount },
  ];
  const diff = round2(postings.reduce((s, p) => s + p.amount, 0));
  if (diff) postings.push({ account: 'ROUNDING', amount: -diff });
  return post(tx, { ...base, memo: `Refund for ${o.orderNumber}${rf.lines ? ' (partial)' : ''}: ${rf.reason}`, postings }, by);
}

// ───────────────────────── Settlement eligibility ─────────────────────────
const CLAIMABLE: LedgerEntry['event'][] = ['ORDER_DELIVERED', 'COMMISSION_EARNED', 'COD_COLLECTED', 'REFUND_ISSUED', 'MANUAL_ADJUSTMENT'];
const claimKey = (entryId: string) => `stl-claim:${entryId}`;

export interface EligibilityContext { orders: Map<string, Order | null>; deliveries: Map<string, Delivery | null>; refunds: Map<string, Refund[]>; disputes: Set<string>; settings: PlatformSettings; nowMs: number }

/** Why an order's money cannot be settled yet, or null when it can. */
export function orderHold(o: Order | null, d: Delivery | null, refunds: Refund[], ctx: Pick<EligibilityContext, 'disputes' | 'settings' | 'nowMs'>): string | null {
  if (!o) return 'Order not found';
  if (ctx.disputes.has(o.id)) return 'Open dispute';
  if (refunds.some((r) => r.status === 'REQUESTED' || r.status === 'APPROVED')) return 'Refund in progress';
  if (o.status === 'RETURN_REQUESTED') return 'Return requested';
  if (['DELIVERED'].includes(o.status)) {
    const at = historyAt(o, 'DELIVERED') ?? o.deliveryConfirmedAt;
    const until = (at ? Date.parse(at) : ctx.nowMs) + ctx.settings.returnWindowDays * 86_400_000;
    if (until > ctx.nowMs) return `Return window open until ${new Date(until).toISOString().slice(0, 10)}`;
  } else if (!['RETURNED', 'REFUNDED', 'CANCELLED'].includes(o.status)) return 'Not delivered yet';
  if (o.paymentMethod === 'COD' && d?.managedBy === 'PLATFORM' && d.codCollected > 0 && round2(d.codCollected - d.codRemitted) > 0.01) return 'COD not yet remitted by the delivery partner';
  return null;
}

async function eligibilityContext(tx: Tx, entries: LedgerEntry[], settings: PlatformSettings): Promise<EligibilityContext> {
  const ids = [...new Set(entries.map((e) => e.orderId).filter(Boolean) as string[])];
  const ctx: EligibilityContext = { orders: new Map(), deliveries: new Map(), refunds: new Map(), disputes: new Set(), settings, nowMs: now().getTime() };
  for (const id of ids) {
    ctx.orders.set(id, await tx.get<Order>('orders', id));
    ctx.deliveries.set(id, await tx.get<Delivery>('deliveries', id));
    ctx.refunds.set(id, await tx.list<Refund>('refunds', { where: [['orderId', '==', id]] }));
  }
  for (const t of await tx.list<Ticket>('tickets', { where: [['type', '==', 'DISPUTE']] })) {
    if (t.subject_ref?.kind === 'ORDER' && (t.status === 'OPEN' || t.status === 'IN_PROGRESS')) ctx.disputes.add(t.subject_ref.id);
  }
  return ctx;
}

function lineFor(e: LedgerEntry, vendorId: string, orders: Map<string, Order | null>, periodStart?: string): SettlementLine {
  const amount = vendorPayableEffect(e, vendorId);
  const o = e.orderId ? orders.get(e.orderId) : null;
  const kind: SettlementLine['kind'] = e.event === 'ORDER_DELIVERED' ? 'SALE' : e.event === 'COMMISSION_EARNED' ? 'COMMISSION' : e.event === 'COD_COLLECTED' ? 'COD_HELD' : e.event === 'REFUND_ISSUED' ? 'REFUND' : amount >= 0 ? 'ADJUSTMENT' : 'DEDUCTION';
  const rates = o ? [...new Set(o.items.map((i) => (i.commission ? describeRate(i.commission) : '')).filter(Boolean))].join(', ') : '';
  return {
    entryId: e.id, event: e.event, kind, occurredAt: e.occurredAt, description: e.memo, amount, carriedOver: Boolean(periodStart && e.occurredAt < periodStart),
    ...(e.orderId ? { orderId: e.orderId } : {}), ...(e.orderNumber ? { orderNumber: e.orderNumber } : {}), ...(rates ? { commissionRate: rates } : {}),
  };
}

/** A vendor's unsettled ledger lines split into those that can be settled now and those still waiting (with the reason). */
export async function vendorBalance(tx: Tx, vendorId: string, upTo?: string) {
  const settings = await getSettings();
  const entries = (await tx.list<LedgerEntry>('ledgerEntries', { where: [['vendorId', '==', vendorId]] }))
    .filter((e) => CLAIMABLE.includes(e.event) && vendorPayableEffect(e, vendorId) !== 0 && (!upTo || e.occurredAt <= upTo))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const open: LedgerEntry[] = [];
  for (const e of entries) if (!(await tx.get('idempotency', claimKey(e.id)))) open.push(e);
  const ctx = await eligibilityContext(tx, open, settings);
  const ready: LedgerEntry[] = [];
  const waiting: { entry: LedgerEntry; reason: string }[] = [];
  for (const e of open) {
    const hold = e.orderId ? orderHold(ctx.orders.get(e.orderId) ?? null, ctx.deliveries.get(e.orderId) ?? null, ctx.refunds.get(e.orderId) ?? [], ctx) : null;
    if (hold) waiting.push({ entry: e, reason: hold }); else ready.push(e);
  }
  return { ready, waiting, ctx, settings };
}

export async function financeProfile(tx: Tx, vendorId: string): Promise<VendorFinanceProfile> {
  return (await tx.get<VendorFinanceProfile>('vendorFinance', vendorId)) ?? { id: vendorId, vendorId, schedule: null, minimumPayout: null, hold: false, payoutAccountVerified: false, createdAt: nowIso(), updatedAt: nowIso() };
}

/**
 * Builds a settlement from every eligible, unsettled line of a vendor up to `periodEnd`. Each ledger line can belong to one
 * settlement only (claim records), so the same sale can never be paid twice. Returns null when nothing is created.
 */
export async function buildSettlement(opts: { vendorId: string; kind: SettlementSchedule; periodStart?: string; periodEnd: string; by: string; autoKey?: string; note?: string }) {
  return db().transaction(async (tx) => {
    if (opts.autoKey && (await tx.get('idempotency', opts.autoKey))) return { settlement: null, skipped: 'already generated' };
    const vendor = await tx.get<Vendor>('vendors', opts.vendorId);
    if (!vendor) throw notFound('Vendor not found');
    const { ready, ctx, settings } = await vendorBalance(tx, vendor.id, opts.periodEnd);
    const profile = await financeProfile(tx, vendor.id);
    const minimumPayout = profile.minimumPayout ?? settings.finance.minimumPayout;
    const lines = ready.map((e) => lineFor(e, vendor.id, ctx.orders, opts.periodStart));
    const totals = summarizeSettlement(lines);
    const markPeriod = (result: string) => { if (opts.autoKey) tx.set('idempotency', { id: opts.autoKey, result, createdAt: nowIso() }); };
    if (!lines.length) { markPeriod('nothing eligible'); return { settlement: null, skipped: 'nothing eligible' }; }
    if (opts.kind !== 'MANUAL' && totals.net < minimumPayout) { markPeriod(`below minimum payout (${totals.net})`); return { settlement: null, skipped: `below minimum payout (${totals.net} < ${minimumPayout}); carried forward` }; }
    const status: SettlementStatus = profile.hold ? 'ON_HOLD' : opts.kind === 'MANUAL' ? 'DRAFT' : 'PENDING_REVIEW';
    const ref = await nextRef(tx, 'settlement', 'STL');
    const s: Settlement = stamp({
      id: newId('stl_'), ref, vendorId: vendor.id, vendorName: vendor.businessName, kind: opts.kind, periodEnd: opts.periodEnd, status, lines, totals, minimumPayout,
      ...(opts.periodStart ? { periodStart: opts.periodStart } : {}), ...(profile.hold ? { holdReason: profile.holdReason ?? 'Vendor payouts are on hold' } : {}),
      ...(profile.payoutMethod && profile.payoutAccount ? { payoutAccount: { method: profile.payoutMethod, account: profile.payoutAccount } } : {}),
      history: [{ status, at: nowIso(), by: opts.by, ...(opts.note ? { note: opts.note } : {}) }], generatedBy: opts.by,
    }, opts.by === SYSTEM ? undefined : opts.by);
    tx.set('settlements', s);
    for (const l of lines) tx.set('idempotency', { id: claimKey(l.entryId), settlementId: s.id, createdAt: nowIso() });
    markPeriod(s.id);
    return { settlement: s, skipped: null };
  });
}

/** Moves a settlement through its workflow. Approval and payment are booked to the ledger; nothing is ever paid automatically. */
export async function changeSettlementStatus(id: string, to: SettlementStatus, input: { note?: string; method?: PayoutMethod; reference?: string; verified?: boolean }, user: User) {
  return db().transaction(async (tx) => {
    const s = await tx.get<Settlement>('settlements', id);
    if (!s) throw notFound('Settlement not found');
    if (!SETTLEMENT_FLOW[s.status].includes(to)) throw conflict(`A settlement that is ${s.status.replace(/_/g, ' ').toLowerCase()} cannot be moved to ${to.replace(/_/g, ' ').toLowerCase()}.`);
    if (user.vendorId === s.vendorId) throw conflict('You cannot act on your own settlement.');
    const patch: Partial<Settlement> = { status: to, updatedAt: nowIso(), history: [...s.history, { status: to, at: nowIso(), by: user.id, ...(input.note ? { note: input.note } : {}) }] };
    const approvals = s.history.filter((h) => h.status === 'APPROVED').length;
    const base = { orderId: undefined, vendorId: s.vendorId, settlementId: s.id };
    const net = s.totals.net;
    if (to === 'APPROVED' && s.status === 'PENDING_REVIEW') {
      const profile = await financeProfile(tx, s.vendorId);
      if (profile.hold) throw conflict(`Payouts to this vendor are on hold: ${profile.holdReason ?? 'no reason given'}.`);
      if (net > 0 && !profile.payoutAccountVerified) throw conflict('Verify the vendor\'s payout account before approving a payout.');
      await post(tx, { ...base, key: `stl-approve:${s.id}:${approvals + 1}`, event: 'VENDOR_PAYOUT_APPROVED', memo: `Settlement ${s.ref} approved`, postings: [{ account: 'VENDOR_PAYABLE', amount: net, vendorId: s.vendorId }, { account: 'VENDOR_PAYOUT_PENDING', amount: -net, vendorId: s.vendorId }] }, user.id);
      patch.payoutAccount = profile.payoutMethod && profile.payoutAccount ? { method: profile.payoutMethod, account: profile.payoutAccount } : s.payoutAccount;
    }
    if (to === 'ON_HOLD') {
      if (!input.note || input.note.trim().length < 3) throw badRequest('Give a reason for the hold.');
      patch.holdReason = input.note;
      if (s.status === 'APPROVED') await post(tx, { ...base, key: `stl-reverse:${s.id}:${approvals}`, event: 'VENDOR_PAYOUT_REVERSED', memo: `Settlement ${s.ref} approval withdrawn: ${input.note}`, postings: [{ account: 'VENDOR_PAYOUT_PENDING', amount: net, vendorId: s.vendorId }, { account: 'VENDOR_PAYABLE', amount: -net, vendorId: s.vendorId }] }, user.id);
    }
    if (to === 'PROCESSING') {
      if (!input.method) throw badRequest('Choose the payout method.');
      patch.payout = { method: input.method, initiatedAt: nowIso(), ...(input.reference ? { reference: input.reference } : {}), ...(input.note ? { note: input.note } : {}) };
    }
    if (to === 'APPROVED' && s.status === 'PROCESSING') {
      if (!input.note) throw badRequest('Say why the payout did not go through.');
      patch.payout = undefined;
    }
    if (to === 'PAID') {
      const method = input.method ?? s.payout?.method;
      const reference = (input.reference ?? '').trim();
      if (!method) throw badRequest('Choose the payout method.');
      if (reference.length < 3) throw badRequest('Enter the bank / wallet transaction reference of the payout.');
      if (input.verified !== true) throw badRequest('Confirm that you checked the payout in the bank or wallet statement. A payout is only recorded once it is verified.');
      const refKey = `payout-ref:${method}:${reference.toUpperCase()}`;
      if (await tx.get('idempotency', refKey)) throw conflict('This transaction reference is already recorded for another payout.');
      tx.set('idempotency', { id: refKey, settlementId: s.id, createdAt: nowIso() });
      const e = await post(tx, { ...base, key: `stl-paid:${s.id}`, event: 'VENDOR_PAYOUT_COMPLETED', memo: `Settlement ${s.ref} paid by ${method} (${reference})`, postings: [{ account: 'VENDOR_PAYOUT_PENDING', amount: net, vendorId: s.vendorId }, { account: 'CASH', amount: -net }] }, user.id);
      if (!e) throw conflict('This settlement has already been paid.');
      patch.payout = { ...(s.payout ?? { method }), method, reference, paidAt: nowIso(), verifiedBy: user.id, ...(input.note ? { note: input.note } : {}) };
    }
    if (to === 'REJECTED') {
      if (!input.note || input.note.trim().length < 3) throw badRequest('Give a reason for rejecting the settlement.');
      for (const l of s.lines) tx.delete('idempotency', claimKey(l.entryId)); // lines go back to the vendor's open balance
    }
    if (to === 'PENDING_REVIEW' && s.status === 'ON_HOLD') patch.holdReason = '';
    tx.update('settlements', s.id, patch as Record<string, unknown>);
    return { ...s, ...patch } as Settlement;
  });
}

let settling = false;
/** Generates scheduled (weekly / monthly) statements for the last completed period. Never pays anything. Safe to repeat. */
export async function runScheduledSettlements(by = SYSTEM) {
  if (settling) return { created: [] as string[], skipped: [] as string[] };
  settling = true;
  try {
    const settings = await getSettings();
    const created: string[] = [];
    const skipped: string[] = [];
    const vendorIds = new Set((await db().list<LedgerEntry>('ledgerEntries')).map((e) => e.vendorId).filter(Boolean) as string[]);
    for (const vendorId of vendorIds) {
      const profile = await db().transaction((tx) => financeProfile(tx, vendorId));
      const schedule = profile.schedule ?? settings.finance.settlementSchedule;
      if (schedule === 'MANUAL') continue;
      const p = lastCompletedPeriod(schedule, now().getTime(), settings.finance.weekStartsOn);
      const r = await buildSettlement({ vendorId, kind: schedule, periodStart: p.start, periodEnd: p.end, by, autoKey: `stl-auto:${vendorId}:${schedule}:${p.key}` });
      if (r.settlement) created.push(r.settlement.ref); else if (r.skipped && r.skipped !== 'already generated') skipped.push(`${vendorId}: ${r.skipped}`);
    }
    return { created, skipped };
  } finally {
    settling = false;
  }
}

// ───────────────────────── Customer invoice ─────────────────────────
/**
 * Issues the one customer invoice for a checkout once every seller order in it has reached the configured stage
 * (cancelled orders are left out). Safe to call after any status change; the invoice is created only once.
 */
export async function issueCustomerInvoice(order: Order) {
  const settings = await getSettings();
  const groupId = order.checkoutId ?? order.id;
  const id = `ci_${groupId}`;
  if (await db().get('customerInvoices', id)) return null;
  const group = order.checkoutId ? await db().list<Order>('orders', { where: [['checkoutId', '==', order.checkoutId]] }) : [order];
  const live = group.filter((o) => o.status !== 'CANCELLED').sort((a, b) => a.orderNumber.localeCompare(b.orderNumber));
  const reached = INVOICE_STAGE_STATUSES[settings.invoice.stage];
  if (!live.length || !live.every((o) => reached.includes(o.status))) return null;
  const user = await db().get<User>('users', order.userId);
  const vendors = new Map<string, Vendor | null>();
  for (const o of live) vendors.set(o.vendorIds[0], await db().get<Vendor>('vendors', o.vendorIds[0]));
  return db().transaction(async (tx) => {
    if (await tx.get('customerInvoices', id)) return null;
    const sellers = live.map((o) => {
      const v = vendors.get(o.vendorIds[0]);
      const items = o.items.map((i) => {
        const subtotal = round2(i.unitPrice * i.quantity);
        const couponDiscount = i.couponDiscount ?? 0;
        const productDiscount = i.productDiscount ?? round2(i.discount - couponDiscount);
        const taxable = subtotal - productDiscount - couponDiscount;
        return { name: i.name, sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice, subtotal, productDiscount, couponDiscount, taxPercent: i.taxPercent ?? (taxable > 0 ? round2((i.tax / taxable) * 100) : 0), tax: i.tax, lineTotal: i.lineTotal };
      });
      const sum = (k: 'subtotal' | 'productDiscount' | 'couponDiscount' | 'tax') => round2(items.reduce((s, i) => s + i[k], 0));
      return {
        vendorId: o.vendorIds[0], sellerName: v?.businessName ?? 'Seller', ...(v?.panVat ? { sellerPan: v.panVat } : {}), ...(v?.address ? { sellerAddress: v.address } : {}),
        orderId: o.id, orderNumber: o.orderNumber, items, subtotal: sum('subtotal'), productDiscount: sum('productDiscount'), couponDiscount: sum('couponDiscount'), tax: sum('tax'),
        delivery: o.shipping, codCharge: o.codCharge ?? 0, total: o.total,
      };
    });
    const tot = (k: 'subtotal' | 'productDiscount' | 'couponDiscount' | 'tax' | 'delivery' | 'codCharge' | 'total') => round2(sellers.reduce((s, x) => s + x[k], 0));
    const inv = settings.invoice;
    const doc: CustomerInvoice = {
      id, invoiceNumber: await nextRef(tx, 'customerInvoice', 'CI'), checkoutId: groupId, orderIds: live.map((o) => o.id), userId: order.userId, issuedAt: nowIso(), stage: inv.stage, title: inv.title,
      company: { name: inv.legalName || settings.platformName, address: inv.address, panVat: inv.panVat, phone: inv.phone || settings.support.phone, email: inv.email || settings.support.email, footer: inv.footer, ...(inv.logoFileId ? { logoFileId: inv.logoFileId } : {}) },
      customer: { name: order.address.fullName || user?.name || 'Customer', phone: order.address.phone || user?.phone || '', ...(order.contactEmail ?? user?.email ? { email: order.contactEmail ?? user?.email } : {}), address: formatAddress(order.address) },
      paymentMethod: order.paymentMethod, sellers,
      totals: { subtotal: tot('subtotal'), productDiscount: tot('productDiscount'), couponDiscount: tot('couponDiscount'), tax: tot('tax'), delivery: tot('delivery'), codCharge: tot('codCharge'), total: tot('total') },
      createdAt: nowIso(),
    };
    tx.set('customerInvoices', doc);
    return doc;
  });
}

// ───────────────────────── Earlier orders ─────────────────────────
/**
 * Brings an order created before the finance module up to date, idempotently: commission snapshot from the commission
 * stored on it at checkout (its historical rate), a delivery record, and ledger entries for what already happened.
 */
export async function backfillOrderFinance(o: Order) {
  if (o.financeVersion) return false;
  const settings = await getSettings();
  await db().transaction(async (tx) => {
    const cur = await tx.get<Order>('orders', o.id);
    if (!cur || cur.financeVersion) return;
    const base = round2(cur.subtotal - cur.discount);
    const rate = base > 0 && cur.commission != null ? round2((cur.commission / base) * 100) : settings.commissionPercent;
    const items: OrderItem[] = cur.items.map((i) => {
      if (i.commission) return i;
      const gross = round2(i.unitPrice * i.quantity);
      const snap: CommissionSnapshot = calcCommission({ gross, productDiscount: i.discount, couponShare: 0, tax: i.tax, lineTotal: i.lineTotal, quantity: i.quantity }, null, { base: 'NET_EXCL_TAX', couponFundedBy: 'VENDOR', fallbackPercent: rate });
      return { ...i, productDiscount: i.discount, couponDiscount: 0, commission: snap };
    });
    const upgraded: Order = { ...cur, items, commission: round2(items.reduce((s, i) => s + (i.commission?.amount ?? 0), 0)), vendorEarning: round2(items.reduce((s, i) => s + (i.commission?.vendorEarning ?? 0), 0)), financeVersion: 1 };
    await bookOrderCreated(tx, upgraded, SYSTEM);
    if (isPrepaid(cur) && ['PAID', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(cur.paymentStatus)) await bookPayment(tx, upgraded, cur.total, 'recorded before the finance ledger', SYSTEM, cur.createdAt);
    const d = await deliveryFor(tx, upgraded);
    const deliveredAt = historyAt(cur, 'DELIVERED');
    if (deliveredAt) await bookDelivered(tx, upgraded, d, SYSTEM, deliveredAt);
    else if (cur.status === 'CANCELLED') d.status = 'CANCELLED';
    tx.set('deliveries', d);
    for (const rf of await tx.list<Refund>('refunds', { where: [['orderId', '==', cur.id]] })) if (rf.status === 'PAID') await bookRefund(tx, rf, upgraded, settings, SYSTEM);
    tx.update('orders', cur.id, { items, commission: upgraded.commission, vendorEarning: upgraded.vendorEarning, financeVersion: 1 });
  });
  return true;
}

export { SYSTEM, type DeliveryRate };
export const rateFor = matchDeliveryRate;

/** A new platform default rate, effective now (orders already placed keep their snapshot). */
export async function addPlatformCommissionRule(percent: number, by: string, note?: string) {
  const rule: CommissionRule = stamp({ id: newId('cr_'), scope: 'PLATFORM' as const, type: 'PERCENT' as const, value: round2(percent), effectiveFrom: nowIso(), ...(note ? { note } : {}) }, by);
  await db().set('commissionRules', rule);
  return rule;
}
/** First run: the platform rate from settings becomes the initial rule (effective from the beginning). */
export async function ensurePlatformCommissionRule() {
  const rules = await db().list<CommissionRule>('commissionRules', { where: [['scope', '==', 'PLATFORM']] });
  if (rules.length) return null;
  const settings = await getSettings();
  const rule: CommissionRule = stamp({ id: newId('cr_'), scope: 'PLATFORM' as const, type: 'PERCENT' as const, value: settings.commissionPercent, effectiveFrom: new Date(0).toISOString(), note: 'Initial platform rate (from settings)' }, SYSTEM);
  await db().set('commissionRules', rule);
  return rule;
}
