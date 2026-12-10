// Marketplace finance: commission snapshots, ledger, delivery / COD, refunds, settlements, invoices and permissions.
import { beforeEach, describe, expect, it } from 'vitest';
import { api, freshDb, loginAll } from './helpers';
import { db } from '../src/db';
import { clock } from '../src/lib/core';
import { round2 } from '../../shared/calc';
import { accountBalance, type Delivery, type LedgerEntry, type Settlement } from '../../shared/finance';
import type { Order, Refund } from '../../shared/types';

const DAY = 86_400_000;
const LAPTOP = 'p_dl5440i5'; // TechNova
const MONITOR = 'p_dlp2423h'; // TechNova
const ACCESS_POINT = 'p_tpeap225'; // NetLink
const vendorKey = (o: Order) => `vendor_${o.vendorIds[0].slice(2)}`;

beforeEach(async () => {
  await freshDb();
  await loginAll('customer', 'superadmin', 'platformfinance', 'vendor_technova', 'vendor_netlink', 'vendor_himalayan');
});

let keyN = 0;
async function checkout(lines: [string, number][], paymentMethod: 'COD' | 'BANK_TRANSFER', coupon?: string) {
  for (const [productId, quantity] of lines) expect((await api('customer').put('/api/cart/items', { productId, quantity })).status).toBe(200);
  if (coupon) expect((await api('customer').post('/api/cart/coupon', { code: coupon })).status).toBe(200);
  const res = await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod, idempotencyKey: `fin-${Date.now()}-${keyN++}` });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.orders as Order[];
}
async function move(o: Order, statuses: string[], shipment: Record<string, string> = { courier: 'Seller delivery', trackingNumber: 'TRK-1' }) {
  for (const status of statuses) {
    const res = await api(vendorKey(o)).patch(`/api/orders/${o.id}/status`, { status, ...(status === 'SHIPPED' ? { shipment } : {}) });
    expect(res.status, `${status}: ${JSON.stringify(res.body)}`).toBe(200);
  }
}
const deliver = (o: Order, shipment?: Record<string, string>) => move(o, ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED'], shipment);
async function payBank(o: Order, reference: string) {
  const pay = (await api('platformfinance').get('/api/payments?status=PENDING&pageSize=100')).body.items.find((p: { targetId: string }) => p.targetId === o.id);
  expect((await api('platformfinance').post(`/api/payments/${pay.id}/confirm`, { reference })).status).toBe(200);
}
const entries = () => db().list<LedgerEntry>('ledgerEntries');
const order = async (id: string) => (await db().get<Order>('orders', id))!;
async function expectBalancedLedger() {
  const all = await entries();
  for (const e of all) expect(round2(e.postings.reduce((s, p) => s + p.amount, 0)), e.id).toBe(0);
  expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
}
async function verifyPayoutAccount(vendor: string, vendorId: string) {
  expect((await api(vendor).put('/api/vendor/finance/payout-account', { method: 'BANK_TRANSFER', account: 'Nabil Bank 0123456789012' })).status).toBe(200);
  expect((await api('platformfinance').put(`/api/finance/vendors/${vendorId}/profile`, { schedule: null, minimumPayout: null, hold: false, verifyPayoutAccount: true })).status).toBe(200);
}

describe('checkout freezes commission and books the order', () => {
  it('one vendor, one product, COD delivered by the seller: the vendor owes only the commission', async () => {
    const [o] = await checkout([[LAPTOP, 1]], 'COD');
    const line = o.items[0];
    expect(line.commission).toMatchObject({ type: 'PERCENT', rate: 5, source: 'PLATFORM' });
    // 5% of the price after discount, excluding VAT (default commission base)
    const base = round2(line.unitPrice * line.quantity - line.discount);
    expect(line.commission!.baseAmount).toBe(base);
    expect(line.commission!.amount).toBe(round2(base * 0.05));
    expect(o.commission).toBe(line.commission!.amount);
    expect((await db().get<Delivery>('deliveries', o.id))!.codExpected).toBe(o.total);
    expect((await entries()).map((e) => e.event)).toEqual(['ORDER_CREATED']);

    await deliver(o);
    const events = (await entries()).filter((e) => e.orderId === o.id).map((e) => e.event).sort();
    expect(events).toEqual(['COD_COLLECTED', 'COMMISSION_EARNED', 'ORDER_CREATED', 'ORDER_DELIVERED']);
    await expectBalancedLedger();
    // The seller kept the cash (total) and earned total; what remains is the commission they owe.
    expect(accountBalance(await entries(), 'VENDOR_PAYABLE', { vendorId: o.vendorIds[0] })).toBe(o.commission);
    expect(accountBalance(await entries(), 'CASH')).toBe(0); // no money reached the platform

    // Return window still open: nothing is settleable yet.
    const dash = (await api('vendor_technova').get('/api/vendor/finance')).body;
    expect(dash.availableBalance).toBe(0);
    expect(dash.pendingEarnings).toBe(-o.commission!);
    expect(dash.waiting[0].reason).toContain('Return window open');
    expect(dash.totalCommission).toBe(o.commission);
  });

  it('gives every order of a multi-vendor checkout its own number and one combined customer invoice without commission', async () => {
    const orders = await checkout([[LAPTOP, 1], [ACCESS_POINT, 2]], 'BANK_TRANSFER');
    expect(orders).toHaveLength(2);
    expect(new Set(orders.map((o) => o.orderNumber)).size).toBe(2);
    expect(orders[0].checkoutId).toBeTruthy();
    expect(orders[0].checkoutId).toBe(orders[1].checkoutId);
    const payRefs = (await db().list<{ ref: string; kind: string }>('payments')).filter((p) => p.kind === 'ORDER').map((p) => p.ref);
    expect(new Set(payRefs).size).toBe(payRefs.length);

    const a = orders[0];
    expect((await api('customer').get(`/api/orders/${a.id}/customer-invoice`)).body.invoice).toBeNull();
    await move(orders[0], ['CONFIRMED']);
    expect((await api('customer').get(`/api/orders/${a.id}/customer-invoice`)).body.invoice).toBeNull(); // waits for every seller
    await move(orders[1], ['CONFIRMED']);
    const inv = (await api('customer').get(`/api/orders/${a.id}/customer-invoice`)).body.invoice;
    expect(inv.invoiceNumber).toMatch(/^CI-\d{4}-00001$/);
    expect(inv.sellers).toHaveLength(2);
    expect(inv.totals.total).toBe(round2(orders[0].total + orders[1].total));
    expect(JSON.stringify(inv).toLowerCase()).not.toContain('commission');
    // Same invoice from the other order of the checkout
    expect((await api('customer').get(`/api/orders/${orders[1].id}/customer-invoice`)).body.invoice.id).toBe(inv.id);
    const pdf = await api('customer').get(`/api/orders/${a.id}/customer-invoice.pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    // Only the buyer (and finance / admins) can open it
    expect((await api('vendor_technova').get(`/api/orders/${a.id}/customer-invoice.pdf`)).status).toBe(404);
    expect((await api('platformfinance').get(`/api/orders/${a.id}/customer-invoice`)).status).toBe(200);
  });
});

describe('commission rates', () => {
  it('applies product > vendor > platform rules to new orders only and refuses backdating', async () => {
    const backdated = await api('superadmin').post('/api/finance/commission/rules', { scope: 'VENDOR', vendorId: 'v_technova', type: 'PERCENT', value: 8, effectiveFrom: new Date(Date.now() - 2 * DAY).toISOString() });
    expect(backdated.status).toBe(400);
    expect((await api('platformfinance').post('/api/finance/commission/rules', { scope: 'VENDOR', vendorId: 'v_technova', type: 'PERCENT', value: 8 })).status).toBe(403);

    const [before] = await checkout([[LAPTOP, 1]], 'COD');
    expect(before.items[0].commission!.rate).toBe(5);

    expect((await api('superadmin').post('/api/finance/commission/rules', { scope: 'VENDOR', vendorId: 'v_technova', type: 'PERCENT', value: 8, note: 'Negotiated' })).status).toBe(201);
    expect((await api('superadmin').post('/api/finance/commission/rules', { scope: 'PRODUCT', productId: MONITOR, type: 'FIXED_PER_ITEM', value: 250 })).status).toBe(201);
    const future = (await api('superadmin').post('/api/finance/commission/rules', { scope: 'VENDOR', vendorId: 'v_netlink', type: 'PERCENT', value: 20, effectiveFrom: new Date(Date.now() + 30 * DAY).toISOString() })).body;

    const [after, net] = await checkout([[LAPTOP, 1], [MONITOR, 2], [ACCESS_POINT, 1]], 'COD');
    const laptop = after.items.find((i) => i.productId === LAPTOP)!;
    const monitor = after.items.find((i) => i.productId === MONITOR)!;
    expect(laptop.commission).toMatchObject({ source: 'VENDOR', rate: 8, amount: round2(laptop.commission!.baseAmount * 0.08) });
    expect(monitor.commission).toMatchObject({ source: 'PRODUCT', type: 'FIXED_PER_ITEM', amount: 500 });
    expect(net.items[0].commission).toMatchObject({ source: 'PLATFORM', rate: 5 }); // future rule not yet in effect

    // Earlier order keeps its snapshot; the scheduled rule can be withdrawn, a rule in effect cannot.
    expect((await order(before.id)).items[0].commission!.rate).toBe(5);
    expect((await api('superadmin').delete(`/api/finance/commission/rules/${future.id}`)).status).toBe(200);
    const rules = (await api('superadmin').get('/api/finance/commission')).body.rules;
    const inEffect = rules.find((r: { scope: string; vendorId?: string }) => r.scope === 'VENDOR' && r.vendorId === 'v_technova');
    expect((await api('superadmin').delete(`/api/finance/commission/rules/${inEffect.id}`)).status).toBe(409);

    // Changing the platform rate in settings becomes a new versioned rule
    const settings = (await api('superadmin').get('/api/admin/settings')).body;
    const saved = await api('superadmin').put('/api/admin/settings', { ...settings, commissionPercent: 7 });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const [later] = await checkout([[ACCESS_POINT, 1]], 'COD');
    expect(later.items[0].commission).toMatchObject({ source: 'PLATFORM', rate: 7 });
  });
});

describe('settlements', () => {
  it('prepaid weekly settlement: eligibility, approval, verified payout, and no duplicate payouts', async () => {
    const [o] = await checkout([[LAPTOP, 1]], 'BANK_TRANSFER');
    await payBank(o, 'NIBL-778812');
    await deliver(o);
    const vendorId = o.vendorIds[0];
    // Inside the return window: the weekly run creates nothing.
    expect((await api('platformfinance').post('/api/finance/settlements/run')).body.created).toEqual([]);

    clock.advance(8 * DAY);
    const run = (await api('platformfinance').post('/api/finance/settlements/run')).body;
    expect(run.created).toHaveLength(1);
    expect((await api('platformfinance').post('/api/finance/settlements/run')).body.created).toEqual([]); // same period never twice
    const [s] = (await api('platformfinance').get(`/api/finance/settlements?vendorId=${vendorId}`)).body.items as Settlement[];
    const expected = round2(o.items[0].lineTotal - o.commission!);
    expect(s.status).toBe('PENDING_REVIEW');
    expect(s.totals.net).toBe(expected);
    expect(s.ref).toMatch(/^STL-\d{4}-\d{5}$/);
    // A manual settlement now finds nothing left: each sale is settled once.
    expect((await api('platformfinance').post('/api/finance/settlements', { vendorId })).status).toBe(409);

    // Approval needs a verified payout account; the vendor cannot approve their own.
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'APPROVED' })).status).toBe(409);
    expect((await api('vendor_technova').post(`/api/finance/settlements/${s.id}/status`, { status: 'APPROVED' })).status).toBe(403);
    await verifyPayoutAccount('vendor_technova', vendorId);
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'APPROVED' })).status).toBe(200);
    expect(accountBalance(await entries(), 'VENDOR_PAYOUT_PENDING', { vendorId })).toBe(-expected);

    // Paid only with a verified transaction reference.
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'PAID', method: 'BANK_TRANSFER', reference: 'TXN-9001' })).status).toBe(400);
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'PAID', method: 'BANK_TRANSFER', reference: 'TXN-9001', verified: true })).status).toBe(200);
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'PAID', method: 'BANK_TRANSFER', reference: 'TXN-9002', verified: true })).status).toBe(409);
    const paid = (await entries()).filter((e) => e.event === 'VENDOR_PAYOUT_COMPLETED');
    expect(paid).toHaveLength(1);

    const all = await entries();
    expect(accountBalance(all, 'VENDOR_PAYABLE', { vendorId })).toBe(0);
    expect(accountBalance(all, 'VENDOR_PAYOUT_PENDING', { vendorId })).toBe(0);
    expect(accountBalance(all, 'CASH')).toBe(round2(o.total - expected)); // platform keeps commission + delivery charge
    await expectBalancedLedger();

    // A second payout cannot reuse the same bank reference.
    const [o2] = await checkout([[MONITOR, 1]], 'BANK_TRANSFER');
    await payBank(o2, 'NIBL-778813');
    await deliver(o2);
    clock.advance(8 * DAY);
    const s2 = (await api('platformfinance').post('/api/finance/settlements', { vendorId })).body as Settlement;
    expect(s2.status).toBe('DRAFT');
    expect((await api('platformfinance').post(`/api/finance/settlements/${s2.id}/status`, { status: 'PENDING_REVIEW' })).status).toBe(200);
    expect((await api('platformfinance').post(`/api/finance/settlements/${s2.id}/status`, { status: 'APPROVED' })).status).toBe(200);
    expect((await api('platformfinance').post(`/api/finance/settlements/${s2.id}/status`, { status: 'PAID', method: 'BANK_TRANSFER', reference: 'txn-9001', verified: true })).status).toBe(409);

    // Vendor dashboard and statement
    const dash = (await api('vendor_technova').get('/api/vendor/finance')).body;
    expect(dash.amountPaid).toBe(expected);
    expect(dash.payout.account).not.toContain('0123456789012');
    const pdf = await api('vendor_technova').get(`/api/finance/settlements/${s.id}/statement.pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await api('vendor_netlink').get(`/api/finance/settlements/${s.id}`)).status).toBe(404);
  });

  it('monthly schedule, minimum payout carried forward, holds and rejection releasing lines', async () => {
    const [o] = await checkout([[ACCESS_POINT, 1]], 'BANK_TRANSFER');
    await payBank(o, 'BANK-AP-1');
    await deliver(o);
    const vendorId = o.vendorIds[0];
    expect((await api('platformfinance').put(`/api/finance/vendors/${vendorId}/profile`, { schedule: 'MONTHLY', minimumPayout: 50000, hold: false })).status).toBe(200);
    clock.advance(40 * DAY);
    // Below the vendor's minimum: carried forward, nothing created.
    expect((await api('platformfinance').post('/api/finance/settlements/run')).body.created).toEqual([]);
    expect((await api('vendor_netlink').get('/api/vendor/finance')).body.availableBalance).toBeGreaterThan(0);

    expect((await api('platformfinance').put(`/api/finance/vendors/${vendorId}/profile`, { schedule: 'MONTHLY', minimumPayout: 0, hold: true })).status).toBe(400); // reason required
    expect((await api('platformfinance').put(`/api/finance/vendors/${vendorId}/profile`, { schedule: 'MONTHLY', minimumPayout: 0, hold: true, holdReason: 'KYC review' })).status).toBe(200);
    clock.advance(31 * DAY);
    const run = (await api('platformfinance').post('/api/finance/settlements/run')).body;
    expect(run.created).toHaveLength(1);
    const [s] = (await api('platformfinance').get(`/api/finance/settlements?vendorId=${vendorId}`)).body.items as Settlement[];
    expect(s.kind).toBe('MONTHLY');
    expect(s.status).toBe('ON_HOLD');
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'REJECTED' })).status).toBe(400); // reason required
    expect((await api('platformfinance').post(`/api/finance/settlements/${s.id}/status`, { status: 'REJECTED', note: 'Wrong period' })).status).toBe(200);
    // Lines go back to the open balance and can be settled again.
    expect((await api('platformfinance').post('/api/finance/settlements', { vendorId })).status).toBe(201);
  });
});

describe('refunds, cancellations, returns and failed deliveries', () => {
  it('partial refund after delivery takes back the seller earnings and commission for that item only', async () => {
    const [o] = await checkout([[ACCESS_POINT, 2]], 'BANK_TRANSFER');
    await payBank(o, 'BANK-PR-1');
    await deliver(o);
    const vendorId = o.vendorIds[0];
    const payableBefore = accountBalance(await entries(), 'VENDOR_PAYABLE', { vendorId });
    expect((await api('platformfinance').post(`/api/finance/orders/${o.id}/refunds`, { lines: [{ index: 0, quantity: 3 }], reason: 'Too many' })).status).toBe(400);
    const rf = (await api('platformfinance').post(`/api/finance/orders/${o.id}/refunds`, { lines: [{ index: 0, quantity: 1 }], reason: 'One unit arrived damaged' })).body as Refund;
    expect(rf.amount).toBe(round2(o.items[0].lineTotal / 2));
    // While the refund is open the order cannot be settled
    clock.advance(8 * DAY);
    expect((await api('vendor_netlink').get('/api/vendor/finance')).body.waiting.some((w: { reason: string }) => w.reason === 'Refund in progress')).toBe(true);
    expect((await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'APPROVED' })).status).toBe(200);
    expect((await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'PAID', reference: 'RF-BANK-1' })).status).toBe(200);
    const after = await order(o.id);
    expect(after.paymentStatus).toBe('PARTIALLY_REFUNDED');
    expect(after.status).toBe('DELIVERED');
    const all = await entries();
    const refundEntry = all.find((e) => e.event === 'REFUND_ISSUED')!;
    expect(refundEntry.postings.find((p) => p.account === 'CASH')!.amount).toBe(-rf.amount);
    // Seller loses half the sale but gets half the commission back
    const halfCommission = round2(o.commission! / 2);
    expect(round2(accountBalance(all, 'VENDOR_PAYABLE', { vendorId }) - payableBefore)).toBe(round2(rf.amount - halfCommission));
    await expectBalancedLedger();
    // The second unit can still be refunded, not a third
    expect((await api('platformfinance').post(`/api/finance/orders/${o.id}/refunds`, { lines: [{ index: 0, quantity: 2 }], reason: 'Again' })).status).toBe(400);
  });

  it('full cancellation of a paid order refunds the customer and leaves nothing for the seller', async () => {
    const [o] = await checkout([[MONITOR, 1]], 'BANK_TRANSFER');
    await payBank(o, 'BANK-CX-1');
    await move(o, ['CONFIRMED']);
    expect((await api('customer').patch(`/api/orders/${o.id}/status`, { status: 'CANCELLED', note: 'Changed my mind' })).status).toBe(200);
    const [rf] = await db().list<Refund>('refunds', { where: [['orderId', '==', o.id]] });
    expect(rf.amount).toBe(o.total);
    expect(rf.stage).toBe('BEFORE_DELIVERY');
    await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'APPROVED' });
    expect((await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'PAID' })).status).toBe(200);
    expect((await order(o.id)).paymentStatus).toBe('REFUNDED');
    const all = await entries();
    expect(accountBalance(all, 'CASH')).toBe(0);
    expect(accountBalance(all, 'CUSTOMER_DEPOSITS')).toBe(0);
    expect(accountBalance(all, 'VENDOR_PAYABLE', { vendorId: o.vendorIds[0] })).toBe(0);
    expect(all.some((e) => e.event === 'COMMISSION_EARNED')).toBe(false);
    await expectBalancedLedger();
  });

  it('a return reverses the sale; the seller keeps nothing for that order', async () => {
    const [o] = await checkout([[MONITOR, 1]], 'BANK_TRANSFER');
    await payBank(o, 'BANK-RT-1');
    await deliver(o);
    expect((await api('customer').patch(`/api/orders/${o.id}/status`, { status: 'RETURN_REQUESTED', note: 'Dead pixels on arrival' })).status).toBe(200);
    expect((await api('vendor_technova').get('/api/vendor/finance')).body.waiting.some((w: { reason: string }) => /Return requested|Refund in progress/.test(w.reason))).toBe(true);
    await move(o, ['RETURNED']);
    const [rf] = await db().list<Refund>('refunds', { where: [['orderId', '==', o.id]] });
    await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'APPROVED' });
    expect((await api('platformfinance').post(`/api/refunds/${rf.id}/decide`, { decision: 'PAID', reference: 'RET-1' })).status).toBe(200);
    expect((await order(o.id)).status).toBe('REFUNDED');
    const all = await entries();
    expect(accountBalance(all, 'VENDOR_PAYABLE', { vendorId: o.vendorIds[0] })).toBe(0);
    expect(accountBalance(all, 'COMMISSION_REVENUE')).toBe(0);
    expect(accountBalance(all, 'CASH')).toBe(0);
    await expectBalancedLedger();
  });

  it('platform COD: cash is not treated as received until the partner remits it; failed delivery books partner fees', async () => {
    const partner = (await api('platformfinance').post('/api/finance/partners', { name: 'Valley Couriers', codFeePercent: 1, codFeeMin: 50, pickupFee: 0, returnFee: 100, failedDeliveryFee: 80 })).body;
    expect((await api('platformfinance').post('/api/finance/delivery-rates', { partnerId: partner.id, province: 'Bagmati', charge: 150 })).status).toBe(201);
    const [o, failed] = await checkout([[ACCESS_POINT, 1], [LAPTOP, 1]], 'COD');
    for (const x of [o, failed]) {
      const r = await api('platformfinance').put(`/api/finance/deliveries/${x.id}`, { managedBy: 'PLATFORM', partnerId: partner.id });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.charges.partnerCharge).toBe(150);
    }
    // The seller ships with their default settings; the platform assignment stays.
    await deliver(o);
    const d = (await db().get<Delivery>('deliveries', o.id))!;
    expect(d.managedBy).toBe('PLATFORM');
    expect(d.codCollected).toBe(o.total);
    let all = await entries();
    expect(accountBalance(all, 'CASH')).toBe(0);
    expect(accountBalance(all, 'COD_RECEIVABLE', { partnerId: partner.id })).toBe(o.total);
    expect(accountBalance(all, 'PARTNER_PAYABLE', { partnerId: partner.id })).toBe(-round2(150 + Math.max(50, o.total * 0.01)));
    clock.advance(8 * DAY);
    expect((await api('vendor_netlink').get('/api/vendor/finance')).body.waiting.map((w: { reason: string }) => w.reason)).toContain('COD not yet remitted by the delivery partner');

    const lines = [{ orderId: o.id, amount: o.total }];
    expect((await api('platformfinance').post('/api/finance/cod-remittances', { partnerId: partner.id, reference: 'VC-REM-1', lines, deductions: 200, netReceived: o.total })).status).toBe(400);
    const rem = await api('platformfinance').post('/api/finance/cod-remittances', { partnerId: partner.id, reference: 'VC-REM-1', lines, deductions: 200, netReceived: round2(o.total - 200) });
    expect(rem.status, JSON.stringify(rem.body)).toBe(201);
    expect((await api('platformfinance').post('/api/finance/cod-remittances', { partnerId: partner.id, reference: 'vc-rem-1', lines, deductions: 0, netReceived: o.total })).status).toBe(409);
    all = await entries();
    expect(accountBalance(all, 'COD_RECEIVABLE')).toBe(0);
    expect(accountBalance(all, 'CASH')).toBe(round2(o.total - 200));
    const dash = (await api('vendor_netlink').get('/api/vendor/finance')).body;
    expect(dash.availableBalance).toBe(round2(o.items[0].lineTotal - o.commission!)); // seller is not charged for delivery

    // Failed delivery of the second order
    await move(failed, ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED']);
    const stockBefore = (await db().get<{ stock: number }>('products', LAPTOP))!.stock;
    const f = await api('platformfinance').post(`/api/finance/deliveries/${failed.id}/failed`, { note: 'Customer unreachable three times' });
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    expect((await order(failed.id)).status).toBe('CANCELLED');
    expect((await db().get<{ stock: number }>('products', LAPTOP))!.stock).toBe(stockBefore + 1);
    const fd = (await db().get<Delivery>('deliveries', failed.id))!;
    expect(fd.status).toBe('FAILED');
    expect(fd.chargesBooked).toBe(150 + 80 + 100);
    expect(fd.codCollected).toBe(0);
    expect(f.body.refunds).toHaveLength(0); // COD: nothing was paid
    await expectBalancedLedger();

    const overview = (await api('platformfinance').get('/api/finance/overview')).body;
    expect(overview.balances.pendingCodRemittance).toBe(0);
    expect(overview.revenue.delivery).toBe(o.shipping);
    const csv = await api('platformfinance').get('/api/finance/reports/cod?format=csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain(o.orderNumber);
  });
});

describe('finance permissions', () => {
  it('keeps every finance area to its owner', async () => {
    expect((await api('vendor_technova').get('/api/finance/overview')).status).toBe(403);
    expect((await api('customer').get('/api/finance/overview')).status).toBe(403);
    expect((await api('customer').get('/api/vendor/finance')).status).toBe(403);
    expect((await api('vendor_technova').post('/api/finance/adjustments', { vendorId: 'v_technova', kind: 'CREDIT', amount: 1000, reason: 'Give me money' })).status).toBe(403);
    expect((await api('platformfinance').get('/api/finance/overview')).status).toBe(200);
    expect((await api('superadmin').get('/api/finance/ledger')).status).toBe(200);
    // Adjustments are ledger entries owned by finance; a vendor sees only their own.
    expect((await api('platformfinance').post('/api/finance/adjustments', { vendorId: 'v_technova', kind: 'DEDUCTION', amount: 300, reason: 'Packaging damage claim' })).status).toBe(201);
    expect((await api('vendor_technova').get('/api/vendor/finance')).body.adjustments).toBe(-300);
    expect((await api('vendor_netlink').get('/api/vendor/finance')).body.adjustments).toBe(0);
    const [o] = await checkout([[LAPTOP, 1]], 'COD');
    const theirs = (await api('vendor_netlink').get('/api/vendor/finance/orders')).body.items as { orderNumber: string }[];
    expect(theirs.some((x) => x.orderNumber === o.orderNumber)).toBe(false);
  });
});

describe('migration of earlier orders', () => {
  it('backfills orders placed before the finance module once, with their historical commission', async () => {
    const { migrate } = await import('../src/lib/migrate');
    const legacy = await order('o_demo1');
    expect(legacy.financeVersion).toBeUndefined();
    await migrate();
    await migrate(); // idempotent
    const up = await order('o_demo1');
    expect(up.financeVersion).toBe(1);
    expect(up.items[0].commission).toBeTruthy();
    const mine = (await entries()).filter((e) => e.orderId === 'o_demo1');
    expect(mine.map((e) => e.event).sort()).toEqual(['COD_COLLECTED', 'COMMISSION_EARNED', 'ORDER_CREATED', 'ORDER_DELIVERED']);
    await expectBalancedLedger();
    const platformRules = (await api('superadmin').get('/api/finance/commission')).body.rules.filter((r: { scope: string }) => r.scope === 'PLATFORM');
    expect(platformRules).toHaveLength(1);
  });
});
