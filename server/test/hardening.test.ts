// v0.0.2 hardening: abandoned online payments are settled with the gateway, never guessed,
// and accounts are paused after repeated wrong passwords.
// Gateways are simulated by stubbing fetch; no real eSewa or Khalti service is contacted.
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { DEMO_PASSWORD } from '../src/seed/seed';
import { clock } from '../src/lib/core';
import { DEFAULT_SETTINGS } from '../src/lib/services';
import { restoreStock, sweepOnlinePayments } from '../src/lib/orderPayments';
import type { Notification, Order, Payment, Product, Refund } from '../../shared/types';

const PRODUCT = 'p_tpeap225';
const minutes = (m: number) => clock.advance(m * 60_000);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Replies for the simulated gateways; tests change them between sweeps. */
let esewaStatus: string | Error = 'NOT_FOUND';
let khaltiStatus = 'Expired';

beforeEach(async () => {
  await freshDb();
  vi.stubEnv('ESEWA_PRODUCT_CODE', 'EPAYTEST');
  vi.stubEnv('ESEWA_SECRET_KEY', 'test-secret');
  vi.stubEnv('KHALTI_SECRET_KEY', 'test-khalti-key');
  await store.set('platformSettings', { id: 'platform', ...DEFAULT_SETTINGS, paymentMethods: { ...DEFAULT_SETTINGS.paymentMethods, ESEWA: { ...DEFAULT_SETTINGS.paymentMethods.ESEWA, enabled: true }, KHALTI: { ...DEFAULT_SETTINGS.paymentMethods.KHALTI, enabled: true } } });
  esewaStatus = 'NOT_FOUND';
  khaltiStatus = 'Expired';
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/epay/transaction/status/')) {
      if (esewaStatus instanceof Error) throw esewaStatus;
      return json({ status: esewaStatus, ref_id: 'ESW-REF-1' });
    }
    if (u.endsWith('/epayment/initiate/')) return json({ pidx: 'PIDX-1', payment_url: 'https://test-pay.khalti.com/?pidx=PIDX-1' });
    if (u.endsWith('/epayment/lookup/')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      const pay = (await store.list<Payment>('payments', { where: [['gatewayRef', '==', body.pidx]] }))[0];
      return json({ pidx: body.pidx, status: khaltiStatus, total_amount: Math.round((pay?.amount ?? 0) * 100), transaction_id: 'KH-TX-1' });
    }
    throw new Error(`Unexpected request in test: ${u}`);
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const stockOf = async () => (await store.get<Product>('products', PRODUCT))!.stock;

async function checkout(method: 'ESEWA' | 'KHALTI', key: string) {
  await loginAll('customer');
  await api('customer').put('/api/cart/items', { productId: PRODUCT, quantity: 2 });
  const res = await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: method, idempotencyKey: key });
  expect(res.status).toBe(201);
  const order = res.body.orders[0] as Order;
  const payment = (await store.list<Payment>('payments', { where: [['targetId', '==', order.id]] }))[0];
  return { order, payment };
}

const orderOf = async (id: string) => (await store.get<Order>('orders', id))!;

describe('stock release', () => {
  it('returns every line when one order holds several lines of the same product', async () => {
    const p = (await store.get<Product>('products', PRODUCT))!;
    await store.update('products', PRODUCT, { stock: 10, soldCount: 20, variants: [{ id: 'v_red', name: 'Red', sku: 'R', stock: 1, priceDelta: 0 }, { id: 'v_blue', name: 'Blue', sku: 'B', stock: 2, priceDelta: 0 }] });
    const line = { productId: PRODUCT, vendorId: p.vendorId, name: p.name, sku: p.sku, unitPrice: 1, discount: 0, tax: 0, lineTotal: 1 };
    await store.transaction((tx) => restoreStock(tx, [{ ...line, variantId: 'v_red', quantity: 3 }, { ...line, variantId: 'v_blue', quantity: 4 }, { ...line, quantity: 5 }]));
    const after = (await store.get<Product>('products', PRODUCT))!;
    expect(after.variants.find((v) => v.id === 'v_red')!.stock).toBe(4);
    expect(after.variants.find((v) => v.id === 'v_blue')!.stock).toBe(6);
    expect(after.stock).toBe(15);
    expect(after.soldCount).toBe(8);
  });
});

describe('abandoned online payments', () => {
  it('waits for the time limit, then cancels and releases stock only when eSewa says unpaid', async () => {
    const before = await stockOf();
    const { order, payment } = await checkout('ESEWA', 'expire-esewa-1');
    expect(await stockOf()).toBe(before - 2);

    minutes(10); // still inside the 30-minute limit
    expect((await sweepOnlinePayments()).checked).toBe(0);
    expect((await orderOf(order.id)).status).toBe('PENDING');

    minutes(25);
    const s = await sweepOnlinePayments();
    expect(s.cancelledOrders).toBe(1);
    const o = await orderOf(order.id);
    expect(o.status).toBe('CANCELLED');
    expect(o.paymentStatus).toBe('FAILED');
    expect(o.history.at(-1)?.by).toBe('system');
    expect(await stockOf()).toBe(before);
    expect((await store.get<Payment>('payments', payment.id))!.status).toBe('FAILED');
    const notes = await store.list<Notification>('notifications', { where: [['userId', '==', order.userId]] });
    expect(notes.some((n) => n.event === 'order.payment_expired')).toBe(true);

    // A second sweep changes nothing.
    expect((await sweepOnlinePayments()).checked).toBe(0);
    expect(await stockOf()).toBe(before);
  });

  it('marks the order paid when eSewa confirms a payment whose browser return was lost', async () => {
    const before = await stockOf();
    const { order } = await checkout('ESEWA', 'expire-esewa-2');
    esewaStatus = 'COMPLETE';
    minutes(31);
    expect((await sweepOnlinePayments()).paid).toBe(1);
    const o = await orderOf(order.id);
    expect(o.status).toBe('PENDING');
    expect(o.paymentStatus).toBe('PAID');
    expect(await stockOf()).toBe(before - 2);
  });

  it('never cancels while the gateway is unreachable or pending, and flags it for finance after a day', async () => {
    const before = await stockOf();
    const { order, payment } = await checkout('ESEWA', 'expire-esewa-3');
    esewaStatus = new Error('network down');
    minutes(60);
    let s = await sweepOnlinePayments();
    expect(s.waiting).toBe(1);
    expect(s.cancelledOrders).toBe(0);
    expect((await orderOf(order.id)).status).toBe('PENDING');

    esewaStatus = 'PENDING';
    minutes(24 * 60);
    s = await sweepOnlinePayments();
    expect(s.flagged).toBe(1);
    expect((await store.get<Payment>('payments', payment.id))!.reviewFlaggedAt).toBeTruthy();
    expect((await sweepOnlinePayments()).flagged).toBe(0); // finance is asked once
    expect((await orderOf(order.id)).status).toBe('PENDING');
    expect(await stockOf()).toBe(before - 2);
  });

  it('turns a payment that arrives after cancellation into a refund instead of losing it', async () => {
    const { order, payment } = await checkout('ESEWA', 'expire-esewa-4');
    minutes(31);
    await sweepOnlinePayments();
    expect((await orderOf(order.id)).status).toBe('CANCELLED');

    // The buyer's browser comes back late with a genuine, correctly signed eSewa response.
    esewaStatus = 'COMPLETE';
    const fields = { transaction_code: 'ESW-TX', status: 'COMPLETE', total_amount: payment.amount.toFixed(2), transaction_uuid: payment.ref, product_code: 'EPAYTEST', signed_field_names: 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names' };
    const message = fields.signed_field_names.split(',').map((f) => `${f}=${fields[f as keyof typeof fields]}`).join(',');
    const data = Buffer.from(JSON.stringify({ ...fields, signature: crypto.createHmac('sha256', 'test-secret').update(message).digest('base64') })).toString('base64');
    const res = await api('customer').post('/api/payments/esewa/verify', { data });
    expect(res.body.ok).toBe(true);

    const o = await orderOf(order.id);
    expect(o.status).toBe('CANCELLED');
    expect(o.paymentStatus).toBe('REFUND_PENDING');
    const refunds = await store.list<Refund>('refunds', { where: [['orderId', '==', order.id]] });
    expect(refunds).toHaveLength(1);
    expect(refunds[0].amount).toBe(o.total);
  });

  it('cancels expired Khalti payments after a lookup, and keeps orders the seller already started', async () => {
    const before = await stockOf();
    const first = await checkout('KHALTI', 'expire-khalti-1');
    expect(first.payment.gatewayRef).toBe('PIDX-1');
    khaltiStatus = 'Initiated';
    minutes(31);
    expect((await sweepOnlinePayments()).waiting).toBe(1);
    khaltiStatus = 'Expired';
    expect((await sweepOnlinePayments()).cancelledOrders).toBe(1);
    expect((await orderOf(first.order.id)).status).toBe('CANCELLED');
    expect(await stockOf()).toBe(before);

    // Seller packed an unpaid order: it is not cancelled automatically; finance is told instead.
    const second = await checkout('KHALTI', 'expire-khalti-2');
    await store.update('orders', second.order.id, { status: 'PACKED' });
    minutes(31);
    expect((await sweepOnlinePayments()).cancelledOrders).toBe(0);
    const o = await orderOf(second.order.id);
    expect(o.status).toBe('PACKED');
    expect(o.paymentStatus).toBe('FAILED');
  });
});

describe('sign-in lockout', () => {
  const login = (email: string, password: string) => request(app).post('/api/auth/login').send({ email, password });
  const EMAIL = 'customer@byapari.test';

  it('pauses an account after 5 wrong passwords, even for the right password, then recovers', async () => {
    for (let i = 0; i < 4; i++) expect((await login(EMAIL, 'Wrong@1234')).status).toBe(401);
    const fifth = await login(EMAIL, 'Wrong@1234');
    expect(fifth.status).toBe(429);
    expect(fifth.body.error).toMatch(/paused for 15 more minutes/);
    expect((await login(EMAIL, DEMO_PASSWORD)).status).toBe(429);
    const mails = await store.list<{ to: string; subject: string }>('outbox', { where: [['to', '==', EMAIL]] });
    expect(mails.some((m) => /Sign-in paused/.test(m.subject))).toBe(true);

    minutes(16);
    const ok = await login(EMAIL, DEMO_PASSWORD);
    expect(ok.status).toBe(200);
    expect(ok.body.user.failedLoginCount).toBeUndefined();
    expect(ok.body.user.lockedUntil).toBeUndefined();
    // The counter starts again from zero after a successful sign-in.
    for (let i = 0; i < 4; i++) expect((await login(EMAIL, 'Wrong@1234')).status).toBe(401);
    expect((await login(EMAIL, DEMO_PASSWORD)).status).toBe(200);
  });

  it('never reveals unknown emails through the lock message', async () => {
    for (let i = 0; i < 7; i++) {
      const r = await login('nobody@byapari.test', 'Wrong@1234');
      expect(r.status).toBe(401);
      expect(r.body.error).toBe('Incorrect email or password.');
    }
  });

  it('lets the owner unlock the account by resetting the password', async () => {
    for (let i = 0; i < 5; i++) await login(EMAIL, 'Wrong@1234');
    expect((await login(EMAIL, DEMO_PASSWORD)).status).toBe(429);
    const link = (await request(app).post('/api/auth/forgot-password').send({ email: EMAIL })).body.devResetLink as string;
    const token = new URL(link).searchParams.get('token');
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'Fresh@5678' })).status).toBe(200);
    expect((await login(EMAIL, 'Fresh@5678')).status).toBe(200);
  });
});
