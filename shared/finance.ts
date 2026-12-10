// Marketplace finance: commission, delivery / COD, ledger, settlements and customer invoices.
// Types plus pure calculation rules, shared by the API (which is the authority) and the web app (which only displays).
// Every amount is NPR, rounded to paisa (2 decimals).
import { round2 } from './calc';
import type { BaseDoc, OrderStatus, PaymentMethodCode } from './types';

// ───────────────────────── Commission ─────────────────────────
export type CommissionScope = 'PLATFORM' | 'VENDOR' | 'PRODUCT';
export type CommissionType = 'PERCENT' | 'FIXED_PER_ITEM';
/**
 * What the commission is charged on (VAT, delivery and COD charges are never part of it):
 * - NET_EXCL_TAX (default): item price after the seller's own discount (and after the coupon when the seller funds coupons), excluding VAT.
 * - NET_INCL_TAX: the same, including the VAT on it.
 * - GROSS_EXCL_TAX: list price × quantity, before any discount, excluding VAT.
 */
export type CommissionBase = 'NET_EXCL_TAX' | 'NET_INCL_TAX' | 'GROSS_EXCL_TAX';

/** Rules are never edited: a change is a new rule with a later effectiveFrom, so history stays intact. */
export interface CommissionRule extends BaseDoc {
  scope: CommissionScope;
  vendorId?: string;
  productId?: string;
  type: CommissionType;
  /** Percent (0–50) for PERCENT, NPR per unit for FIXED_PER_ITEM. */
  value: number;
  /** Applies to orders placed at or after this moment. Never in the past. */
  effectiveFrom: string;
  note?: string;
}

/** Frozen on every order line at checkout. Later rate changes never touch it. */
export interface CommissionSnapshot {
  ruleId: string | null;
  source: CommissionScope;
  type: CommissionType;
  rate: number;
  base: CommissionBase;
  baseAmount: number;
  amount: number;
  /** Coupon discount on this line and who pays for it. A platform-funded coupon is paid to the seller as a subsidy. */
  couponShare: number;
  couponFundedBy: 'PLATFORM' | 'VENDOR';
  /** What the seller earns for this line: line total (incl. VAT) + platform coupon subsidy − commission. */
  vendorEarning: number;
}

export interface LineForCommission { gross: number; productDiscount: number; couponShare: number; tax: number; lineTotal: number; quantity: number }

/** Most specific rule wins: product override, then vendor rate, then the platform default. Only rules already in effect at `at`. */
export function resolveCommissionRule(rules: CommissionRule[], q: { vendorId: string; productId: string; at: string }): CommissionRule | null {
  const live = rules.filter((r) => r.effectiveFrom <= q.at).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.createdAt.localeCompare(a.createdAt));
  return live.find((r) => r.scope === 'PRODUCT' && r.productId === q.productId)
    ?? live.find((r) => r.scope === 'VENDOR' && r.vendorId === q.vendorId)
    ?? live.find((r) => r.scope === 'PLATFORM')
    ?? null;
}

export function commissionBaseAmount(l: LineForCommission, base: CommissionBase, couponFundedBy: 'PLATFORM' | 'VENDOR') {
  const net = l.gross - l.productDiscount - (couponFundedBy === 'VENDOR' ? l.couponShare : 0);
  if (base === 'GROSS_EXCL_TAX') return round2(l.gross);
  if (base === 'NET_INCL_TAX') return round2(net + l.tax);
  return round2(net);
}

export function calcCommission(
  l: LineForCommission,
  rule: Pick<CommissionRule, 'id' | 'scope' | 'type' | 'value'> | null,
  opts: { base: CommissionBase; couponFundedBy: 'PLATFORM' | 'VENDOR'; fallbackPercent: number },
): CommissionSnapshot {
  const type = rule?.type ?? 'PERCENT';
  const rate = rule?.value ?? opts.fallbackPercent;
  const baseAmount = Math.max(commissionBaseAmount(l, opts.base, opts.couponFundedBy), 0);
  const raw = type === 'PERCENT' ? (baseAmount * rate) / 100 : rate * l.quantity;
  const amount = round2(Math.min(Math.max(raw, 0), baseAmount));
  const subsidy = opts.couponFundedBy === 'PLATFORM' ? l.couponShare : 0;
  return {
    ruleId: rule?.id ?? null, source: rule?.scope ?? 'PLATFORM', type, rate, base: opts.base, baseAmount, amount,
    couponShare: round2(l.couponShare), couponFundedBy: opts.couponFundedBy, vendorEarning: round2(l.lineTotal + subsidy - amount),
  };
}

export const describeRate = (s: Pick<CommissionSnapshot, 'type' | 'rate'>) => (s.type === 'PERCENT' ? `${s.rate}%` : `NPR ${s.rate}/item`);

// ───────────────────────── Ledger ─────────────────────────
/** Double-entry accounts. Positive posting = debit, negative = credit; every entry sums to zero. */
export const LEDGER_ACCOUNTS = {
  CASH: 'Money received by the platform (bank / wallet)',
  CUSTOMER_DEPOSITS: 'Customer money held until delivery',
  COD_RECEIVABLE: 'Cash collected by a delivery partner, not yet remitted',
  VENDOR_PAYABLE: 'Owed to vendors, not yet in an approved settlement',
  VENDOR_PAYOUT_PENDING: 'Approved settlements not yet paid',
  PARTNER_PAYABLE: 'Owed to delivery partners',
  COMMISSION_REVENUE: 'Platform commission',
  DELIVERY_REVENUE: 'Delivery charges paid by customers (platform deliveries)',
  COD_CHARGE_REVENUE: 'COD charges paid by customers (platform deliveries)',
  DELIVERY_EXPENSE: 'Delivery partner charges and fees',
  COUPON_EXPENSE: 'Platform-funded coupon discounts',
  ADJUSTMENTS: 'Manual adjustments and deductions',
  ROUNDING: 'Paisa rounding differences',
} as const;
export type LedgerAccount = keyof typeof LEDGER_ACCOUNTS;

export const LEDGER_EVENTS = [
  'ORDER_CREATED', 'PAYMENT_RECEIVED', 'COD_COLLECTED', 'COD_REMITTED', 'ORDER_DELIVERED', 'COMMISSION_EARNED', 'DELIVERY_FEE_CHARGED',
  'REFUND_ISSUED', 'VENDOR_PAYOUT_APPROVED', 'VENDOR_PAYOUT_REVERSED', 'VENDOR_PAYOUT_COMPLETED', 'MANUAL_ADJUSTMENT', 'PARTNER_PAYMENT',
] as const;
export type LedgerEvent = (typeof LEDGER_EVENTS)[number];

export interface Posting { account: LedgerAccount; amount: number; vendorId?: string; partnerId?: string }
export interface LedgerEntry {
  /** Derived from `key`, so the same event can never be booked twice. */
  id: string;
  key: string;
  event: LedgerEvent;
  occurredAt: string;
  createdAt: string;
  createdBy: string;
  memo: string;
  postings: Posting[];
  orderId?: string;
  orderNumber?: string;
  vendorId?: string;
  partnerId?: string;
  refundId?: string;
  settlementId?: string;
  remittanceId?: string;
  /** Informational amount for entries without postings (ORDER_CREATED records the order value only). */
  amount?: number;
}

export const ledgerId = (key: string) => `le_${key.replace(/[^A-Za-z0-9_:.-]/g, '_')}`;

/** Drops zero lines, rounds, and refuses unbalanced entries. */
export function balancePostings(postings: Posting[]) {
  const out = postings.map((p) => ({ ...p, amount: round2(p.amount) })).filter((p) => p.amount !== 0);
  const sum = round2(out.reduce((s, p) => s + p.amount, 0));
  if (sum !== 0) throw new Error(`Unbalanced ledger entry (difference ${sum})`);
  return out;
}

/** Sum of postings per account (optionally for one vendor / partner). Debit-positive. */
export function accountBalance(entries: Pick<LedgerEntry, 'postings'>[], account: LedgerAccount, f: { vendorId?: string; partnerId?: string } = {}) {
  let s = 0;
  for (const e of entries) for (const p of e.postings) {
    if (p.account !== account) continue;
    if (f.vendorId && p.vendorId !== f.vendorId) continue;
    if (f.partnerId && p.partnerId !== f.partnerId) continue;
    s += p.amount;
  }
  return round2(s);
}
/** What the platform owes the vendor through this entry (credit to VENDOR_PAYABLE = positive). */
export const vendorPayableEffect = (e: Pick<LedgerEntry, 'postings'>, vendorId: string) =>
  round2(-e.postings.filter((p) => p.account === 'VENDOR_PAYABLE' && p.vendorId === vendorId).reduce((s, p) => s + p.amount, 0));

// ───────────────────────── Delivery and COD ─────────────────────────
export interface DeliveryPartner extends BaseDoc {
  name: string;
  active: boolean;
  phone?: string;
  email?: string;
  /** Fee the partner keeps for collecting cash: percent of the COD amount, with a minimum. */
  codFeePercent: number;
  codFeeMin: number;
  pickupFee: number;
  returnFee: number;
  failedDeliveryFee: number;
  note?: string;
}
/** What a partner charges the platform for one delivery. The most specific matching rule wins (district > province > anywhere). */
export interface DeliveryRate extends BaseDoc {
  partnerId: string;
  province?: string;
  district?: string;
  minWeightKg: number;
  maxWeightKg?: number;
  minOrderValue: number;
  maxOrderValue?: number;
  charge: number;
}
export const DELIVERY_STATUSES = ['PENDING', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export interface DeliveryCharges {
  partnerCharge: number;
  codCollectionFee: number;
  pickupFee: number;
  returnFee: number;
  failedDeliveryFee: number;
  additional: { label: string; amount: number }[];
}
/** One per vendor order (id = order id). The customer's delivery charge and the partner's charge are tracked separately. */
export interface Delivery {
  id: string;
  orderId: string;
  orderNumber: string;
  vendorId: string;
  managedBy: 'SELLER' | 'PLATFORM';
  partnerId?: string;
  partnerName?: string;
  trackingNumber?: string;
  status: DeliveryStatus;
  paymentMethod: PaymentMethodCode;
  customerCharge: number;
  codCharge: number;
  weightKg: number;
  /** COD: what the courier must collect, what it reported collected, and what reached the platform. */
  codExpected: number;
  codCollected: number;
  codRemitted: number;
  /** Partner holding the collected COD cash (set when it was collected). */
  codPartnerId?: string;
  charges: DeliveryCharges;
  /** Total of charges already booked to the ledger; corrections book only the difference. */
  chargesBooked: number;
  chargeBookings: number;
  createdAt: string;
  updatedAt: string;
}
export const totalCharges = (c: DeliveryCharges) => round2(c.partnerCharge + c.codCollectionFee + c.pickupFee + c.returnFee + c.failedDeliveryFee + c.additional.reduce((s, a) => s + a.amount, 0));
/** Platform delivery profit (+) or loss (−). Seller-managed deliveries are the seller's business: 0. */
export function deliveryProfit(d: Pick<Delivery, 'managedBy' | 'customerCharge' | 'codCharge' | 'charges' | 'status'>) {
  if (d.managedBy !== 'PLATFORM') return 0;
  const income = d.status === 'DELIVERED' ? d.customerCharge + d.codCharge : 0;
  return round2(income - totalCharges(d.charges));
}

export function matchDeliveryRate(rates: DeliveryRate[], q: { partnerId: string; province?: string; district?: string; weightKg: number; orderValue: number }) {
  const fits = rates.filter((r) => r.partnerId === q.partnerId
    && (!r.district || r.district === q.district) && (!r.province || r.province === q.province)
    && q.weightKg >= r.minWeightKg && (r.maxWeightKg == null || q.weightKg <= r.maxWeightKg)
    && q.orderValue >= r.minOrderValue && (r.maxOrderValue == null || q.orderValue <= r.maxOrderValue));
  const score = (r: DeliveryRate) => (r.district ? 2 : r.province ? 1 : 0);
  return fits.sort((a, b) => score(b) - score(a) || a.charge - b.charge)[0] ?? null;
}
export const codCollectionFee = (p: Pick<DeliveryPartner, 'codFeePercent' | 'codFeeMin'>, codAmount: number) =>
  codAmount > 0 ? round2(Math.max((codAmount * p.codFeePercent) / 100, p.codFeeMin)) : 0;

export interface CodRemittance extends BaseDoc {
  ref: string;
  partnerId: string;
  partnerName: string;
  /** Bank / wallet reference of the money the platform received. */
  reference: string;
  receivedAt: string;
  lines: { orderId: string; orderNumber: string; amount: number }[];
  /** Fees the partner kept from the cash instead of invoicing them. */
  deductions: number;
  netReceived: number;
  note?: string;
}

// ───────────────────────── Refunds ─────────────────────────
export interface RefundLine { index: number; quantity: number }
export interface RefundBreakdown { lines: RefundLine[]; shipping: number; codCharge: number }
/** Customer amount for refunding some lines (pro rata to quantity), plus optional delivery / COD charge refunds. */
export function refundAmount(items: { quantity: number; lineTotal: number }[], b: RefundBreakdown) {
  const lines = b.lines.reduce((s, l) => s + (items[l.index].lineTotal * l.quantity) / items[l.index].quantity, 0);
  return round2(lines + b.shipping + b.codCharge);
}

// ───────────────────────── Settlements ─────────────────────────
export const SETTLEMENT_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'PAID', 'ON_HOLD', 'REJECTED'] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];
export type SettlementSchedule = 'WEEKLY' | 'MONTHLY' | 'MANUAL';
export type PayoutMethod = 'BANK_TRANSFER' | 'ESEWA' | 'KHALTI' | 'OTHER';
export const SETTLEMENT_FLOW: Record<SettlementStatus, SettlementStatus[]> = {
  DRAFT: ['PENDING_REVIEW', 'ON_HOLD', 'REJECTED'],
  PENDING_REVIEW: ['APPROVED', 'ON_HOLD', 'REJECTED'],
  ON_HOLD: ['PENDING_REVIEW', 'REJECTED'],
  APPROVED: ['PROCESSING', 'PAID', 'ON_HOLD'],
  PROCESSING: ['PAID', 'APPROVED'],
  PAID: [],
  REJECTED: [],
};

export type SettlementLineKind = 'SALE' | 'COMMISSION' | 'REFUND' | 'COD_HELD' | 'ADJUSTMENT' | 'DEDUCTION';
export interface SettlementLine {
  entryId: string;
  event: LedgerEvent;
  kind: SettlementLineKind;
  occurredAt: string;
  orderId?: string;
  orderNumber?: string;
  description: string;
  /** Commission rate(s) of the order lines, e.g. "5%" or "3%, NPR 20/item". */
  commissionRate?: string;
  /** + increases what the vendor is paid, − reduces it. */
  amount: number;
  /** Earlier than the settlement period: carried over from previous periods. */
  carriedOver: boolean;
}
export interface SettlementTotals {
  previousBalance: number;
  eligibleSales: number;
  commission: number;
  refunds: number;
  deductions: number;
  adjustments: number;
  codHeldByVendor: number;
  net: number;
}
export interface Settlement extends BaseDoc {
  ref: string;
  vendorId: string;
  vendorName: string;
  kind: SettlementSchedule;
  periodStart?: string;
  periodEnd: string;
  status: SettlementStatus;
  lines: SettlementLine[];
  totals: SettlementTotals;
  minimumPayout: number;
  holdReason?: string;
  payoutAccount?: { method: PayoutMethod; account: string };
  payout?: { method: PayoutMethod; reference?: string; initiatedAt?: string; paidAt?: string; verifiedBy?: string; note?: string };
  history: { status: SettlementStatus; at: string; by: string; note?: string }[];
  generatedBy: 'SYSTEM' | string;
}

export function summarizeSettlement(lines: SettlementLine[]): SettlementTotals {
  const t: SettlementTotals = { previousBalance: 0, eligibleSales: 0, commission: 0, refunds: 0, deductions: 0, adjustments: 0, codHeldByVendor: 0, net: 0 };
  for (const l of lines) {
    if (l.carriedOver) { t.previousBalance += l.amount; t.net += l.amount; continue; }
    if (l.kind === 'SALE') t.eligibleSales += l.amount;
    else if (l.kind === 'COMMISSION') t.commission += -l.amount;
    else if (l.kind === 'REFUND') t.refunds += -l.amount;
    else if (l.kind === 'DEDUCTION') t.deductions += -l.amount;
    else if (l.kind === 'ADJUSTMENT') t.adjustments += l.amount;
    else if (l.kind === 'COD_HELD') t.codHeldByVendor += -l.amount;
    t.net += l.amount;
  }
  for (const k of Object.keys(t) as (keyof SettlementTotals)[]) t[k] = round2(t[k]);
  return t;
}

export interface VendorFinanceProfile {
  id: string; // = vendorId
  vendorId: string;
  /** null = use the platform default. */
  schedule: SettlementSchedule | null;
  minimumPayout: number | null;
  hold: boolean;
  holdReason?: string;
  payoutMethod?: PayoutMethod;
  /** Bank: "Bank, account name, account number"; wallet: registered ID. Shown masked to anyone but finance. */
  payoutAccount?: string;
  payoutAccountVerified: boolean;
  payoutAccountVerifiedBy?: string;
  updatedAt: string;
  createdAt: string;
}

/** Nepal Standard Time is UTC+05:45; settlement periods follow local calendar days. */
export const NPT_OFFSET_MS = (5 * 60 + 45) * 60_000;
const nptMidnightUtc = (y: number, m: number, d: number) => Date.UTC(y, m, d) - NPT_OFFSET_MS;

/** The most recent completed period before `nowMs`: weekly periods end on the day before `weekStartsOn` (1 = Monday … 7 = Sunday). */
export function lastCompletedPeriod(schedule: 'WEEKLY' | 'MONTHLY', nowMs: number, weekStartsOn = 1) {
  const local = new Date(nowMs + NPT_OFFSET_MS);
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  if (schedule === 'MONTHLY') {
    const end = nptMidnightUtc(y, m, 1);
    const start = nptMidnightUtc(y, m - 1, 1);
    return { start: new Date(start).toISOString(), end: new Date(end - 1).toISOString(), key: `${new Date(start + NPT_OFFSET_MS).toISOString().slice(0, 7)}` };
  }
  const dow = local.getUTCDay() === 0 ? 7 : local.getUTCDay();
  const back = (dow - weekStartsOn + 7) % 7;
  const end = nptMidnightUtc(y, m, d - back);
  const start = end - 7 * 86_400_000;
  return { start: new Date(start).toISOString(), end: new Date(end - 1).toISOString(), key: new Date(start + NPT_OFFSET_MS).toISOString().slice(0, 10) };
}
/** When the next scheduled statement is generated (start of the next local period). */
export function nextPayoutDate(schedule: SettlementSchedule, nowMs: number, weekStartsOn = 1): string | null {
  if (schedule === 'MANUAL') return null;
  const last = lastCompletedPeriod(schedule, nowMs, weekStartsOn);
  const currentStart = Date.parse(last.end) + 1;
  if (schedule === 'MONTHLY') {
    const l = new Date(currentStart + NPT_OFFSET_MS);
    return new Date(nptMidnightUtc(l.getUTCFullYear(), l.getUTCMonth() + 1, 1)).toISOString();
  }
  return new Date(currentStart + 7 * 86_400_000).toISOString();
}

// ───────────────────────── Customer invoice ─────────────────────────
export interface InvoiceLine { name: string; sku: string; quantity: number; unitPrice: number; subtotal: number; productDiscount: number; couponDiscount: number; taxPercent: number; tax: number; lineTotal: number }
export interface InvoiceSellerSection {
  vendorId: string;
  sellerName: string;
  sellerPan?: string;
  sellerAddress?: string;
  orderId: string;
  orderNumber: string;
  items: InvoiceLine[];
  subtotal: number;
  productDiscount: number;
  couponDiscount: number;
  tax: number;
  delivery: number;
  codCharge: number;
  total: number;
}
/** Issued once per checkout and never changed. Contains nothing about commission or platform margin. */
export interface CustomerInvoice {
  id: string;
  invoiceNumber: string;
  checkoutId: string;
  orderIds: string[];
  userId: string;
  issuedAt: string;
  stage: 'CONFIRMED' | 'DELIVERED';
  title: string;
  company: { name: string; address: string; panVat: string; phone: string; email: string; logoFileId?: string; footer: string };
  customer: { name: string; phone: string; email?: string; address: string };
  paymentMethod: PaymentMethodCode;
  sellers: InvoiceSellerSection[];
  totals: { subtotal: number; productDiscount: number; couponDiscount: number; tax: number; delivery: number; codCharge: number; total: number };
  createdAt: string;
}

export interface FinanceSettings {
  commissionBase: CommissionBase;
  couponFundedBy: 'PLATFORM' | 'VENDOR';
  /** On a return, the commission on the returned items goes back to the seller. */
  refundCommissionOnReturn: boolean;
  /** Charged to the customer on each cash-on-delivery seller order. 0 = none. */
  codCharge: number;
  settlementSchedule: SettlementSchedule;
  /** Weekly periods start on this weekday (1 = Monday … 7 = Sunday). */
  weekStartsOn: number;
  minimumPayout: number;
}
export interface InvoiceSettings {
  title: string;
  /** When the invoice is issued: once every seller order in the checkout is confirmed, or delivered. */
  stage: 'CONFIRMED' | 'DELIVERED';
  legalName: string;
  address: string;
  panVat: string;
  phone: string;
  email: string;
  logoFileId?: string;
  footer: string;
}

/** Order statuses at or past each invoice stage (cancelled orders are left out of the invoice). */
export const INVOICE_STAGE_STATUSES: Record<InvoiceSettings['stage'], OrderStatus[]> = {
  CONFIRMED: ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED'],
  DELIVERED: ['DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED'],
};
