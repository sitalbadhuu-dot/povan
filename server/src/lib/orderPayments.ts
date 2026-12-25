// Order payment settlement and the abandoned online-payment sweep.
//
// eSewa / Khalti checkouts reserve stock when the order is placed. If the buyer never finishes paying,
// the sweep asks the gateway (server to server) what happened and then:
//   COMPLETE  → marks the payment and orders PAID (the browser return was lost);
//   NOT_PAID  → cancels the still-open orders and releases their stock;
//   PENDING / UNKNOWN → waits; after a day it asks platform finance to check it by hand.
// Nothing is ever cancelled on a guess: an unreachable gateway only delays the decision.
import type { Request } from 'express';
import { db, type Tx } from '../db';
import { newId, now, nowIso, stamp } from './core';
import { audit, getSettings, notify, usersWithRole } from './services';
import { gatewayStatus } from './payments';
import { bookPayment } from './finance';
import type { Order, OrderItem, Payment, Product, Refund, Vendor } from '../../../shared/types';

/** Puts the quantities of these order lines back into stock. Lines for the same product are combined first,
 *  because reads inside a transaction do not see the transaction's own pending writes. */
export async function restoreStock(tx: Tx, items: OrderItem[]) {
  const byProduct = new Map<string, OrderItem[]>();
  for (const it of items) byProduct.set(it.productId, [...(byProduct.get(it.productId) ?? []), it]);
  for (const [productId, lines] of byProduct) {
    const p = await tx.get<Product>('products', productId);
    if (!p) continue;
    let stock = p.stock;
    let variants = p.variants;
    let sold = p.soldCount;
    for (const it of lines) {
      if (it.variantId) variants = variants.map((v) => (v.id === it.variantId ? { ...v, stock: v.stock + it.quantity } : v));
      else stock += it.quantity;
      sold = Math.max(0, sold - it.quantity);
    }
    tx.update('products', p.id, { stock, variants, soldCount: sold, status: p.status === 'OUT_OF_STOCK' ? 'ACTIVE' : p.status });
  }
}

const targetsOf = (p: Payment) => p.targetIds ?? [p.targetId];

async function platformFinance() {
  return (await usersWithRole('FINANCE_OFFICER')).filter((u) => !u.organizationId).map((u) => u.id);
}

/**
 * Applies a server-side gateway verification result to a payment and its orders.
 * A payment that turns out to be PAID after its orders were cancelled becomes a refund for finance, never a silent loss.
 */
export async function markGatewayPayment(req: Request | null, payment: Payment, result: { ok: boolean; gatewayRef?: string; reason?: string; pending?: boolean }) {
  if (!result.ok) {
    if (!result.pending) {
      await db().update('payments', payment.id, { status: 'FAILED', note: result.reason, updatedAt: nowIso() });
      for (const id of targetsOf(payment)) {
        const o = await db().get<Order>('orders', id);
        if (o && o.paymentStatus !== 'PAID') await db().update('orders', id, { paymentStatus: 'FAILED', updatedAt: nowIso() });
      }
    }
    await audit(req, 'payment.verify_failed', 'payments', payment.id, { reason: result.reason });
    return { ok: false, pending: Boolean(result.pending), reason: result.reason };
  }
  const refunds: Refund[] = [];
  await db().transaction(async (tx) => {
    refunds.length = 0; // the database may run this again after a collision
    const cur = (await tx.get<Payment>('payments', payment.id))!;
    if (cur.status === 'PAID') return;
    tx.update('payments', cur.id, { status: 'PAID', gatewayRef: result.gatewayRef, updatedAt: nowIso() });
    for (const id of targetsOf(cur)) {
      const o = await tx.get<Order>('orders', id);
      if (!o) continue;
      await bookPayment(tx, o, o.total, result.gatewayRef ?? cur.ref, 'system');
      if (o.status === 'CANCELLED') {
        // Paid after the order was released: the buyer must get the money back.
        const refund: Refund = stamp({ id: newId('rf_'), orderId: o.id, userId: o.userId, amount: o.total, reason: `${cur.method} payment ${result.gatewayRef ?? cur.ref} arrived after the order was cancelled`, status: 'REQUESTED' as const, lines: o.items.map((i, index) => ({ index, quantity: i.quantity })), shipping: o.shipping, codCharge: o.codCharge ?? 0, stage: 'BEFORE_DELIVERY' as const });
        tx.set('refunds', refund);
        refunds.push(refund);
        tx.update('orders', id, { paymentStatus: 'REFUND_PENDING', updatedAt: nowIso() });
      } else tx.update('orders', id, { paymentStatus: 'PAID', updatedAt: nowIso() });
    }
  });
  const orders = (await Promise.all(targetsOf(payment).map((id) => db().get<Order>('orders', id)))).filter(Boolean) as Order[];
  if (orders[0]) await notify([orders[0].userId], { event: 'payment.received', title: 'Payment confirmed', body: `${payment.method} payment ${result.gatewayRef ?? payment.ref} for ${orders.map((o) => o.orderNumber).join(', ')} was verified.${refunds.length ? ' One or more of these orders had already been cancelled, so that amount will be refunded.' : ''}`, link: `/account/orders/${orders[0].id}`, email: true });
  if (refunds.length) await notify(await platformFinance(), { event: 'refund.late_payment', title: 'Refund needed: payment after cancellation', body: `${payment.method} payment ${payment.ref} was confirmed after its order(s) were cancelled. Refund ${refunds.length} order(s).`, link: '/finance/refunds', email: true });
  await audit(req, 'payment.verified', 'payments', payment.id, { gatewayRef: result.gatewayRef, method: payment.method, refunds: refunds.length });
  return { ok: true, orderIds: orders.map((o) => o.id) };
}

const REVIEW_AFTER_MS = 24 * 3600_000;
/** Orders still in these states can be released automatically; anything further along goes to finance instead. */
const RELEASABLE = ['PENDING', 'CONFIRMED'];

async function expire(payment: Payment, reason: string, minutes: number) {
  const cancelled: Order[] = [];
  const stuck: Order[] = [];
  await db().transaction(async (tx) => {
    cancelled.length = 0; stuck.length = 0; // the database may run this again after a collision
    const cur = await tx.get<Payment>('payments', payment.id);
    if (!cur || cur.status === 'PAID') return;
    tx.update('payments', cur.id, { status: 'FAILED', note: `Not paid: ${reason}`, updatedAt: nowIso() });
    for (const id of targetsOf(cur)) {
      const o = await tx.get<Order>('orders', id);
      if (!o || o.status === 'CANCELLED' || o.paymentStatus === 'PAID') continue;
      if (!RELEASABLE.includes(o.status)) { stuck.push(o); tx.update('orders', id, { paymentStatus: 'FAILED', updatedAt: nowIso() }); continue; }
      await restoreStock(tx, o.items);
      tx.update('orders', id, {
        status: 'CANCELLED', paymentStatus: 'FAILED', updatedAt: nowIso(),
        history: [...o.history, { status: 'CANCELLED', at: nowIso(), by: 'system', note: `Payment was not completed within ${minutes} minutes (${reason}).` }],
      });
      cancelled.push(o);
    }
  });
  for (const o of cancelled) {
    await notify([o.userId], { event: 'order.payment_expired', title: `Order ${o.orderNumber} cancelled`, body: `We did not receive your ${o.paymentMethod === 'ESEWA' ? 'eSewa' : 'Khalti'} payment, so the order was cancelled and the items were released. You can order again at any time.`, link: `/account/orders/${o.id}`, email: true });
    const vendor = await db().get<Vendor>('vendors', o.vendorIds[0]);
    if (vendor) await notify([vendor.ownerUserId], { event: 'order.cancelled', title: `Order ${o.orderNumber} cancelled (not paid)`, body: 'The buyer did not complete online payment. Do not ship this order.', link: '/vendor/orders' });
    await audit(null, 'order.payment_expired', 'orders', o.id, { payment: payment.ref, reason });
  }
  if (stuck.length) await notify(await platformFinance(), { event: 'payment.review', title: `Check unpaid order(s): ${stuck.map((o) => o.orderNumber).join(', ')}`, body: `${payment.method} payment ${payment.ref} was not paid (${reason}), but the seller has already started on the order. Contact the buyer and seller.`, link: '/finance/payments', email: true });
  await audit(null, 'payment.expired', 'payments', payment.id, { reason, cancelled: cancelled.length, needsReview: stuck.length });
  return cancelled.length;
}

let running = false;

/** One pass over unpaid online payments older than the expiry time. Safe to call repeatedly; overlapping calls are skipped. */
export async function sweepOnlinePayments() {
  const summary = { checked: 0, paid: 0, cancelledOrders: 0, waiting: 0, flagged: 0 };
  if (running) return summary;
  running = true;
  try {
    const settings = await getSettings();
    const minutes = settings.onlinePaymentExpiryMinutes;
    const t = now().getTime();
    const candidates = (await db().list<Payment>('payments', { where: [['kind', '==', 'ORDER']] }))
      .filter((p) => (p.method === 'ESEWA' || p.method === 'KHALTI') && (p.status === 'PENDING' || p.status === 'FAILED') && t - Date.parse(p.createdAt) >= minutes * 60_000);
    for (const p of candidates) {
      const orders = (await Promise.all(targetsOf(p).map((id) => db().get<Order>('orders', id)))).filter(Boolean) as Order[];
      if (!orders.some((o) => o.status !== 'CANCELLED' && o.paymentStatus !== 'PAID')) continue;
      summary.checked++;
      const s = await gatewayStatus(p);
      if (s.state === 'COMPLETE') {
        await markGatewayPayment(null, p, { ok: true, gatewayRef: s.gatewayRef });
        summary.paid++;
      } else if (s.state === 'NOT_PAID') {
        summary.cancelledOrders += await expire(p, s.reason, minutes);
      } else {
        summary.waiting++;
        if (!p.reviewFlaggedAt && t - Date.parse(p.createdAt) >= REVIEW_AFTER_MS) {
          await db().update('payments', p.id, { reviewFlaggedAt: nowIso(), updatedAt: nowIso() });
          await notify(await platformFinance(), { event: 'payment.review', title: `Unresolved ${p.method} payment ${p.ref}`, body: `After a day the gateway still reports: ${s.reason}. The order's stock stays reserved until this is resolved. Check the payment in the ${p.method === 'ESEWA' ? 'eSewa' : 'Khalti'} merchant portal.`, link: '/finance/payments', email: true });
          await audit(null, 'payment.review_flagged', 'payments', p.id, { reason: s.reason });
          summary.flagged++;
        }
      }
    }
    return summary;
  } finally {
    running = false;
  }
}
