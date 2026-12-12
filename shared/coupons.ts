// Coupon rules shared by the API and the admin screen. The API is the authority; the browser only displays.
import { z } from 'zod';
import type { Coupon } from './types';

const date = z.string().datetime({ offset: true, message: 'Enter a valid date and time' }).transform((v) => new Date(v).toISOString());
/** '' and null both mean "not set", so the form can clear a field. */
const blank = (v: unknown) => (v === '' || v === undefined ? null : v);

export const couponSchema = z.object({
  code: z.string().trim().toUpperCase().min(3, 'Use at least 3 characters').max(30, 'Use at most 30 characters').regex(/^[A-Z0-9_-]+$/, 'Use letters, numbers, - or _ only (no spaces)'),
  type: z.enum(['PERCENT', 'FIXED']),
  value: z.coerce.number().positive('Enter a discount above 0').max(100_000_000),
  minSubtotal: z.coerce.number().min(0, 'Cannot be negative').max(1_000_000_000).default(0),
  /** Highest discount a PERCENT coupon gives, in NPR. Not used for FIXED coupons. */
  maxDiscount: z.preprocess(blank, z.number().positive('Enter an amount above 0').max(1_000_000_000).nullable()),
  usageLimit: z.preprocess(blank, z.number().int('Enter a whole number').min(1, 'Enter 1 or more').max(100_000_000).nullable()),
  perUserLimit: z.preprocess(blank, z.number().int('Enter a whole number').min(1, 'Enter 1 or more').max(100_000_000).nullable()),
  startsAt: z.preprocess(blank, date.nullable()),
  expiresAt: z.preprocess(blank, date.nullable()),
  active: z.boolean().default(true),
}).superRefine((c, ctx) => {
  if (c.type === 'PERCENT' && c.value > 90) ctx.addIssue({ code: 'custom', path: ['value'], message: 'Percent coupons are capped at 90%.' });
  if (c.startsAt && c.expiresAt && c.expiresAt <= c.startsAt) ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'The expiry must be after the start.' });
  if (c.usageLimit && c.perUserLimit && c.perUserLimit > c.usageLimit) ctx.addIssue({ code: 'custom', path: ['perUserLimit'], message: 'Cannot be higher than the total usage limit.' });
});
export type CouponInput = z.infer<typeof couponSchema>;

export type CouponStatus = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'USED_UP' | 'DISABLED' | 'ARCHIVED';

/** `orders` counts every order that ever used the coupon; `uses` counts checkouts that still stand (cancelled ones give the use back). */
export interface CouponUsage { orders: number; uses: number }
export type CouponView = Coupon & { usage: CouponUsage; status: CouponStatus };

export function couponStatus(c: Coupon, at: number, uses = 0): CouponStatus {
  if (c.archivedAt) return 'ARCHIVED';
  if (!c.active) return 'DISABLED';
  if (c.expiresAt && at >= Date.parse(c.expiresAt)) return 'EXPIRED';
  if (c.usageLimit && uses >= c.usageLimit) return 'USED_UP';
  if (c.startsAt && at < Date.parse(c.startsAt)) return 'SCHEDULED';
  return 'ACTIVE';
}
