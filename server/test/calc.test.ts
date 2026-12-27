import { describe, expect, it } from 'vitest';
import { calcBidPricing, calcOrderTotals, scoreBids, validWeights } from '../../shared/calc';
import { bidSchema } from '../../shared/schemas';
import { hasPermission } from '../../shared/roles';

describe('bid pricing', () => {
  it('line total = qty × unit price; final = line − discount + tax + shipping + extras', () => {
    const p = calcBidPricing({ quantity: 10, unitPrice: 100000, discount: 10000, taxPercent: 13, shipping: 2500, additionalCosts: 500 });
    expect(p.lineTotal).toBe(1_000_000);
    expect(p.tax).toBe(128_700); // 13% of 990,000
    expect(p.total).toBe(1_000_000 - 10000 + 128_700 + 2500 + 500);
  });
  it('works from amounts in whole paisa, the same ones that are saved', () => {
    const terms = { warrantyMonths: 24, deliveryDays: 10, paymentTerms: '30 days', validityDays: 60 };
    const line = { productOffered: 'Laptop', brand: 'Dell', model: 'L', specifications: '', compliance: 'FULL', quantity: 3, availableStock: 5 };
    expect(bidSchema.parse({ ...terms, shipping: 0.005, line: { ...line, unitPrice: '33.3333' } })).toMatchObject({ line: { unitPrice: 33.33 }, shipping: 0.01 });
    expect(bidSchema.safeParse({ ...terms, line: { ...line, unitPrice: 0.001 } }).success).toBe(false);
  });
  it('caps discount at the line total and ignores negative inputs', () => {
    const p = calcBidPricing({ quantity: 1, unitPrice: 100, discount: 500, taxPercent: 13, shipping: -10, additionalCosts: -5 });
    expect(p.discount).toBe(100);
    expect(p.total).toBe(0);
  });
});

describe('order totals', () => {
  it('applies product discount, coupon, tax and shipping', () => {
    const t = calcOrderTotals([{ unitPrice: 1000, quantity: 2, discountPercent: 10, taxPercent: 13 }], { coupon: { type: 'PERCENT', value: 10, minSubtotal: 0, active: true }, shippingFee: 150 });
    expect(t.subtotal).toBe(2000);
    expect(t.couponDiscount).toBe(180);
    expect(t.discount).toBe(380);
    expect(t.tax).toBe(210.6);
    expect(t.total).toBe(2000 - 380 + 210.6 + 150);
  });
  it('ignores coupons below the minimum subtotal', () => {
    const t = calcOrderTotals([{ unitPrice: 100, quantity: 1, discountPercent: 0, taxPercent: 0 }], { coupon: { type: 'FIXED', value: 50, minSubtotal: 1000, active: true }, shippingFee: 0 });
    expect(t.couponDiscount).toBe(0);
  });
});

describe('weighted evaluation', () => {
  const w = { price: 40, technical: 30, warranty: 15, delivery: 10, experience: 5 };
  it('requires weights to total 100', () => {
    expect(validWeights(w)).toBe(true);
    expect(validWeights({ ...w, price: 50 })).toBe(false);
  });
  it('does not automatically pick the lowest price', () => {
    const res = scoreBids([
      { bidId: 'cheap', vendorId: 'a', vendorName: 'A', total: 800000, warrantyMonths: 12, deliveryDays: 30, compliance: 'PARTIAL', vendorYears: 1, vendorRating: 3 },
      { bidId: 'good', vendorId: 'b', vendorName: 'B', total: 900000, warrantyMonths: 36, deliveryDays: 10, compliance: 'FULL', vendorYears: 10, vendorRating: 4.6 },
    ], w);
    expect(res[0].bidId).toBe('good');
  });
  it('ranks technically failing bids last with zero score', () => {
    const res = scoreBids([
      { bidId: 'x', vendorId: 'a', vendorName: 'A', total: 1, warrantyMonths: 99, deliveryDays: 1, compliance: 'NON_COMPLIANT', vendorYears: 9, vendorRating: 5 },
      { bidId: 'y', vendorId: 'b', vendorName: 'B', total: 100, warrantyMonths: 12, deliveryDays: 10, compliance: 'FULL', vendorYears: 1, vendorRating: 3 },
    ], w);
    expect(res.map((r) => r.bidId)).toEqual(['y', 'x']);
    expect(res[1].weightedTotal).toBe(0);
  });
});

describe('role permissions table', () => {
  it('grants and withholds the right permissions', () => {
    expect(hasPermission(['VENDOR'], 'vendor:bid')).toBe(true);
    expect(hasPermission(['VENDOR'], 'award:approve')).toBe(false);
    expect(hasPermission(['PROCUREMENT_OFFICER'], 'award:approve')).toBe(false);
    expect(hasPermission(['APPROVING_AUTHORITY'], 'award:approve')).toBe(true);
    expect(hasPermission(['ADMIN'], 'settings:manage')).toBe(false);
    expect(hasPermission(['SUPER_ADMIN'], 'settings:manage')).toBe(true);
  });
});
