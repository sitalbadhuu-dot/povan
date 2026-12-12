// Coupon lookup, usage counting and the checks made when a coupon is applied and again at checkout.
// Usage is counted from the orders themselves, so it can never drift from the real history.
import { db, type Tx } from '../db';
import { now } from './core';
import { couponStatus, type CouponUsage } from '../../../shared/coupons';
import type { Coupon, Order } from '../../../shared/types';

type Reader = Pick<Tx, 'list'>;

/** Orders that used this coupon. Orders placed before `couponId` existed are matched by the codes the coupon has had. */
export async function couponOrders(c: Coupon, reader: Reader = db()): Promise<Order[]> {
  const byId = await reader.list<Order>('orders', { where: [['couponId', '==', c.id]] });
  const codes = new Set([c.code, ...(c.previousCodes ?? [])]);
  for (const code of codes) {
    const legacy = await reader.list<Order>('orders', { where: [['couponCode', '==', code]] });
    byId.push(...legacy.filter((o) => !o.couponId && o.createdAt >= c.createdAt));
  }
  return byId;
}

/** One checkout is one use, even when it was split into an order per seller. Cancelled checkouts do not count. */
const countUses = (orders: Order[]) => new Set(orders.filter((o) => o.status !== 'CANCELLED').map((o) => o.checkoutId ?? o.id)).size;

export const usageOf = (orders: Order[]): CouponUsage => ({ orders: orders.length, uses: countUses(orders) });

/** The coupon behind a code. If old data holds the same code twice, the usable one wins. */
export async function findCoupon(code: string, reader: Reader = db()): Promise<Coupon | null> {
  const found = await reader.list<Coupon>('coupons', { where: [['code', '==', code]] });
  return found.find((c) => c.active && !c.archivedAt) ?? found[0] ?? null;
}

/** Why the customer cannot use this coupon right now, or null when they can. The minimum order amount is checked with the totals. */
export async function couponProblem(c: Coupon | null, userId: string, reader: Reader = db()): Promise<string | null> {
  if (!c) return 'This coupon code is not valid.';
  const orders = c.usageLimit || c.perUserLimit ? await couponOrders(c, reader) : [];
  switch (couponStatus(c, now().getTime(), countUses(orders))) {
    case 'ARCHIVED':
    case 'DISABLED': return 'This coupon code is not valid.';
    case 'EXPIRED': return 'This coupon has expired.';
    case 'SCHEDULED': return 'This coupon is not active yet.';
    case 'USED_UP': return 'This coupon has reached its usage limit.';
  }
  if (c.perUserLimit && countUses(orders.filter((o) => o.userId === userId)) >= c.perUserLimit) return 'You have already used this coupon the maximum number of times.';
  return null;
}
