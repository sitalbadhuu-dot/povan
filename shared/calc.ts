// Pure pricing and scoring functions. The server always recomputes these; values sent by
// the browser are only used for previews.
import type { BidLine, BidPricing, Coupon, EvaluationWeights, ScoredBid } from './types';

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface BidCostInput {
  quantity: number;
  unitPrice: number;
  discount: number; // absolute amount
  taxPercent: number;
  shipping: number;
  additionalCosts: number;
}

/** Line total = qty × unit price. Final = line total − discount + tax + shipping + additional. Tax applies after discount. */
export function calcBidPricing(i: BidCostInput): BidPricing {
  const lineTotal = round2(i.quantity * i.unitPrice);
  const discount = round2(Math.min(Math.max(i.discount, 0), lineTotal));
  const taxable = lineTotal - discount;
  const tax = round2((taxable * Math.max(i.taxPercent, 0)) / 100);
  const shipping = round2(Math.max(i.shipping, 0));
  const additionalCosts = round2(Math.max(i.additionalCosts, 0));
  const total = round2(taxable + tax + shipping + additionalCosts);
  return { lineTotal, discount, taxPercent: i.taxPercent, tax, shipping, additionalCosts, total };
}

/** Multi-line quotation: line totals are summed, then discount, tax and charges apply once. */
export function calcBidPricingLines(lines: { quantity: number; unitPrice: number }[], c: Omit<BidCostInput, 'quantity' | 'unitPrice'>): BidPricing {
  const sum = round2(lines.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  return calcBidPricing({ ...c, quantity: 1, unitPrice: sum });
}

/** A requirement's line items; older single-item requirements are presented as one item. */
export function requirementItems(r: { id: string; title: string; quantity: number; unit: string; estimatedUnitPrice: number; items?: { id: string; name: string; specifications: string; quantity: number; unit: string; estimatedUnitPrice: number; preferredBrand?: string }[]; specifications?: { key: string; value: string }[]; preferredBrand?: string }) {
  if (r.items?.length) return r.items;
  return [{ id: 'item1', name: r.title, specifications: (r.specifications ?? []).map((s) => `${s.key}: ${s.value}`).join('; '), quantity: r.quantity, unit: r.unit, estimatedUnitPrice: r.estimatedUnitPrice, preferredBrand: r.preferredBrand }];
}

/** Does a supplier sell what a requirement asks for? Its category or its subcategory is enough. */
export function sellsIn(categories: string[], r: { categoryId: string; subcategoryId?: string }) {
  return categories.includes(r.categoryId) || Boolean(r.subcategoryId && categories.includes(r.subcategoryId));
}

/** Bid lines, falling back to the single legacy `line`. */
export function bidLines<L>(b: { line: L; lines?: L[] }): L[] {
  return b.lines?.length ? b.lines : [b.line];
}

/** Retail price, or the best bulk tier whose minimum quantity the order reaches. */
export function tierUnitPrice(basePrice: number, tiers: { minQty: number; unitPrice: number }[] | undefined, qty: number) {
  let price = basePrice;
  for (const t of [...(tiers ?? [])].sort((a, b) => a.minQty - b.minQty)) if (qty >= t.minQty && t.unitPrice < price) price = t.unitPrice;
  return round2(price);
}

/** Platform fee on an amount at a configured percentage (never hardcoded). */
export function feeOn(amount: number, percent: number) {
  return round2((Math.max(amount, 0) * Math.max(percent, 0)) / 100);
}

export interface PricedLine {
  unitPrice: number;
  quantity: number;
  discountPercent: number;
  taxPercent: number;
}
export interface OrderTotals {
  subtotal: number;
  discount: number;
  couponDiscount: number;
  tax: number;
  shipping: number;
  total: number;
  lines: { gross: number; discount: number; tax: number; lineTotal: number; productDiscount: number; couponShare: number; taxPercent: number }[];
}

export function calcOrderTotals(
  lines: PricedLine[],
  opts: { coupon?: Pick<Coupon, 'type' | 'value' | 'minSubtotal' | 'active' | 'maxDiscount'> | null; shippingFee: number },
): OrderTotals {
  const computed = lines.map((l) => {
    const gross = round2(l.unitPrice * l.quantity);
    const discount = round2((gross * l.discountPercent) / 100);
    return { gross, discount, taxPercent: l.taxPercent };
  });
  const subtotal = round2(computed.reduce((s, l) => s + l.gross, 0));
  const productDiscount = round2(computed.reduce((s, l) => s + l.discount, 0));
  const afterProduct = subtotal - productDiscount;

  let couponDiscount = 0;
  const c = opts.coupon;
  if (c && c.active && afterProduct >= c.minSubtotal) {
    couponDiscount = c.type === 'PERCENT' ? (afterProduct * c.value) / 100 : c.value;
    if (c.type === 'PERCENT' && c.maxDiscount) couponDiscount = Math.min(couponDiscount, c.maxDiscount);
    couponDiscount = round2(Math.min(couponDiscount, afterProduct));
  }
  // Spread the coupon proportionally so tax is charged on the discounted price.
  const out = computed.map((l) => {
    const net = l.gross - l.discount;
    const share = afterProduct > 0 ? (net / afterProduct) * couponDiscount : 0;
    const taxable = net - share;
    const tax = round2((taxable * l.taxPercent) / 100);
    return { gross: l.gross, discount: round2(l.discount + share), tax, lineTotal: round2(taxable + tax), productDiscount: l.discount, couponShare: round2(share), taxPercent: l.taxPercent };
  });
  const tax = round2(out.reduce((s, l) => s + l.tax, 0));
  const shipping = round2(opts.shippingFee);
  const discount = round2(productDiscount + couponDiscount);
  const total = round2(subtotal - discount + tax + shipping);
  return { subtotal, discount, couponDiscount, tax, shipping, total, lines: out };
}

export function weightsTotal(w: EvaluationWeights) {
  return round2(w.price + w.technical + w.warranty + w.delivery + w.experience);
}
export function validWeights(w: EvaluationWeights) {
  return Object.values(w).every((v) => v >= 0) && Math.abs(weightsTotal(w) - 100) < 0.001;
}

export interface ScoringInput {
  bidId: string;
  vendorId: string;
  vendorName: string;
  total: number;
  warrantyMonths: number;
  deliveryDays: number;
  compliance: BidLine['compliance'];
  /** Average of submitted evaluator scores, if any. */
  technicalScore?: number;
  experienceScore?: number;
  technicalPass?: boolean;
  vendorYears: number;
  vendorRating: number;
}

const complianceScore = { FULL: 100, PARTIAL: 60, NON_COMPLIANT: 0 } as const;

/**
 * Weighted evaluation. Only technically passing bids are scored; others rank last with 0.
 * Price and delivery are relative to the best passing offer; warranty relative to the longest.
 */
export function scoreBids(inputs: ScoringInput[], w: EvaluationWeights): ScoredBid[] {
  const passing = inputs.filter((b) => (b.technicalPass ?? b.compliance !== 'NON_COMPLIANT'));
  const minTotal = Math.min(...passing.map((b) => b.total));
  const minDays = Math.min(...passing.map((b) => Math.max(b.deliveryDays, 1)));
  const maxWarranty = Math.max(...passing.map((b) => b.warrantyMonths), 1);

  const scored = inputs.map((b) => {
    const pass = b.technicalPass ?? b.compliance !== 'NON_COMPLIANT';
    if (!pass) {
      return { bidId: b.bidId, vendorId: b.vendorId, vendorName: b.vendorName, total: b.total, technicalPass: false, scores: { price: 0, technical: 0, warranty: 0, delivery: 0, experience: 0 }, weightedTotal: 0, rank: 0 };
    }
    const raw = {
      price: b.total > 0 ? (minTotal / b.total) * 100 : 0,
      technical: b.technicalScore ?? complianceScore[b.compliance],
      warranty: (b.warrantyMonths / maxWarranty) * 100,
      delivery: (minDays / Math.max(b.deliveryDays, 1)) * 100,
      experience: b.experienceScore ?? Math.min(100, b.vendorYears * 8 + b.vendorRating * 8),
    };
    const scores = {
      price: round2((raw.price * w.price) / 100),
      technical: round2((raw.technical * w.technical) / 100),
      warranty: round2((raw.warranty * w.warranty) / 100),
      delivery: round2((raw.delivery * w.delivery) / 100),
      experience: round2((raw.experience * w.experience) / 100),
    };
    const weightedTotal = round2(scores.price + scores.technical + scores.warranty + scores.delivery + scores.experience);
    return { bidId: b.bidId, vendorId: b.vendorId, vendorName: b.vendorName, total: b.total, technicalPass: true, scores, weightedTotal, rank: 0 };
  });
  scored.sort((a, b) => Number(b.technicalPass) - Number(a.technicalPass) || b.weightedTotal - a.weightedTotal || a.total - b.total);
  scored.forEach((s, i) => (s.rank = i + 1));
  return scored;
}

export function formatMoney(n: number, currency = 'NPR') {
  return `${currency} ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
