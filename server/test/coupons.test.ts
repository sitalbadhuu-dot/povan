// Coupon management: create, edit, disable, archive, delete, and what checkout does with each.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, freshDb, login, loginAll } from './helpers';
import { db } from '../src/db';
import { LocalStore } from '../src/db/localStore';
import { clock } from '../src/lib/core';
import type { CouponView } from '../../shared/coupons';
import type { AuditLog, Cart, Coupon, Order } from '../../shared/types';

const LAPTOP = 'p_dl5440i5'; // TechNova
const ACCESS_POINT = 'p_tpeap225'; // NetLink
const DAY = 86_400_000;
const base = { code: 'DASHAIN15', type: 'PERCENT', value: 15, minSubtotal: 0 };

beforeEach(async () => {
  await freshDb();
  await loginAll('customer', 'admin', 'superadmin', 'vendor_technova');
});

const create = async (extra: object = {}) => {
  const res = await api('admin').post('/api/coupons', { ...base, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as CouponView;
};
const stored = (id: string) => db().get<Coupon>('coupons', id);
const add = async (productId = LAPTOP, quantity = 1) => expect((await api('customer').put('/api/cart/items', { productId, quantity })).status).toBe(200);
const apply = (code: string) => api('customer').post('/api/cart/coupon', { code });
const cart = async () => (await api('customer').get('/api/cart')).body;
let n = 0;
const checkout = (extra: object = {}) => api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: `coupon-${Date.now()}-${n++}`, ...extra });
async function buyWith(code: string, products = [LAPTOP]) {
  for (const p of products) await add(p);
  expect((await apply(code)).status).toBe(200);
  const res = await checkout();
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.orders as Order[];
}

describe('create and edit', () => {
  it('creates a coupon, edits every field in place and keeps exactly one record', async () => {
    const c = await create();
    const before = await db().count('coupons');
    const startsAt = new Date(Date.now() - DAY).toISOString();
    const expiresAt = new Date(Date.now() + 5 * DAY).toISOString();
    const edit = { code: 'tihar20', type: 'PERCENT', value: 20, minSubtotal: 500, maxDiscount: 900, usageLimit: 50, perUserLimit: 2, startsAt, expiresAt, active: true };
    const res = await api('admin').put(`/api/coupons/${c.id}`, edit);
    expect(res.status).toBe(200);
    const want = { ...edit, code: 'TIHAR20', id: c.id };
    expect(res.body).toMatchObject(want);
    expect(await stored(c.id)).toMatchObject(want);
    expect((await api('admin').get('/api/coupons')).body.find((x: Coupon) => x.id === c.id)).toMatchObject({ ...want, status: 'ACTIVE' });
    expect(await db().count('coupons')).toBe(before);

    // Optional rules can be cleared; fields left out of a request keep their value.
    expect((await api('admin').put(`/api/coupons/${c.id}`, { maxDiscount: null, usageLimit: '', expiresAt: '' })).body).toMatchObject({ code: 'TIHAR20', value: 20, perUserLimit: 2, maxDiscount: null, usageLimit: null, expiresAt: null });
    // The old code stops working, the new one works.
    await add();
    expect((await apply('DASHAIN15')).status).toBe(400);
    expect((await apply('TIHAR20')).status).toBe(200);
    const log = (await db().list<AuditLog>('auditLogs')).filter((a) => a.entityId === c.id).map((a) => a.action);
    expect(log).toEqual(expect.arrayContaining(['coupon.create', 'coupon.update']));
  });

  it('keeps codes unique, including when two are created at the same moment', async () => {
    const c = await create();
    const dup = await api('admin').post('/api/coupons', { ...base, code: 'dashain15' });
    expect(dup.status).toBe(409);
    expect(dup.body.details.fieldErrors.code[0]).toMatch(/already exists/);
    expect((await api('admin').put(`/api/coupons/${c.id}`, { code: 'WELCOME10' })).status).toBe(409);
    expect((await stored(c.id))!.code).toBe('DASHAIN15');
    const both = await Promise.all([0, 1].map(() => api('admin').post('/api/coupons', { ...base, code: 'RACE' })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('rejects invalid values with field errors and changes nothing', async () => {
    const c = await create();
    const bad: [object, string][] = [[{ value: 95 }, 'value'], [{ value: 0 }, 'value'], [{ code: 'A B C' }, 'code'], [{ usageLimit: 0 }, 'usageLimit'], [{ perUserLimit: 1.5 }, 'perUserLimit'], [{ expiresAt: 'soon' }, 'expiresAt'],
      [{ startsAt: '2027-01-02T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z' }, 'expiresAt'], [{ usageLimit: 2, perUserLimit: 3 }, 'perUserLimit'], [{ minSubtotal: -1 }, 'minSubtotal']];
    for (const [patch, field] of bad) {
      const res = await api('admin').put(`/api/coupons/${c.id}`, patch);
      expect(res.status, JSON.stringify(patch)).toBe(422);
      expect(res.body.details.fieldErrors[field], JSON.stringify(patch)).toBeTruthy();
    }
    expect((await stored(c.id))!.updatedAt).toBe(c.updatedAt);
    expect((await api('admin').put('/api/coupons/cp_none', base)).status).toBe(404);
  });
});

describe('delete and archive', () => {
  it('permanently deletes an unused coupon; it can no longer be applied or checked out', async () => {
    const c = await create();
    await add();
    expect((await apply(c.code)).status).toBe(200);
    expect((await api('admin').delete(`/api/coupons/${c.id}`)).status).toBe(200);
    expect(await stored(c.id)).toBeNull();
    expect((await api('admin').get('/api/coupons')).body.some((x: Coupon) => x.id === c.id)).toBe(false);
    expect((await api('admin').delete(`/api/coupons/${c.id}`)).status).toBe(404);

    expect(await cart()).toMatchObject({ couponApplied: false, couponDiscount: 0, couponMessage: 'This coupon code is not valid.' });
    expect((await checkout({ couponCode: c.code })).status).toBe(409);
    expect((await db().get<Cart>('carts', 'u_customer'))!.couponCode).toBeUndefined();
    expect((await apply(c.code)).status).toBe(400);
    const res = await checkout();
    expect(res.status).toBe(201);
    expect(res.body.orders[0].couponCode).toBeUndefined();
  });

  it('refuses to delete a used coupon, allows archiving, and leaves orders, payments and ledger untouched', async () => {
    const c = await create();
    const [o] = await buyWith(c.code);
    expect(o).toMatchObject({ couponCode: 'DASHAIN15', couponId: c.id });
    expect(o.items[0].couponDiscount).toBeGreaterThan(0);
    const history = async () => JSON.stringify([await db().list('orders'), await db().list('payments'), await db().list('ledgerEntries')]);
    const snapshot = await history();

    const del = await api('admin').delete(`/api/coupons/${c.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error).toMatch(/used in 1 order.*Archive/);
    expect(await stored(c.id)).not.toBeNull();

    // Renaming or repricing it does not unlock deletion and does not rewrite history.
    expect((await api('admin').put(`/api/coupons/${c.id}`, { code: 'NEWNAME', value: 50 })).body.usage).toEqual({ orders: 1, uses: 1 });
    expect((await api('admin').delete(`/api/coupons/${c.id}`)).status).toBe(409);

    const arch = await api('admin').post(`/api/coupons/${c.id}/archive`);
    expect(arch.body).toMatchObject({ status: 'ARCHIVED', active: false });
    expect((await apply('NEWNAME')).status).toBe(400);
    expect((await api('admin').put(`/api/coupons/${c.id}`, { value: 5 })).status).toBe(409);
    expect((await api('admin').patch(`/api/coupons/${c.id}/status`, { active: true })).status).toBe(409);
    expect((await api('admin').post('/api/coupons', { ...base, code: 'NEWNAME' })).status).toBe(409);
    expect((await api('admin').post(`/api/coupons/${c.id}/restore`)).body.status).toBe('DISABLED');
    expect(await history()).toBe(snapshot);
  });

  it('protects coupons used in orders placed before orders stored the coupon id', async () => {
    const c = await create();
    const [o] = await buyWith(c.code);
    const { couponId: _drop, ...legacy } = (await db().get<Order>('orders', o.id))!;
    await db().set('orders', legacy);
    await api('admin').put(`/api/coupons/${c.id}`, { code: 'RENAMED' });
    expect((await api('admin').delete(`/api/coupons/${c.id}`)).status).toBe(409);
  });
});

describe('checkout rules', () => {
  it('uses the updated discount and the maximum discount', async () => {
    const c = await create();
    await add();
    await apply(c.code);
    const at15 = (await cart()).couponDiscount;
    await api('admin').put(`/api/coupons/${c.id}`, { value: 30 });
    expect((await cart()).couponDiscount).toBeCloseTo(at15 * 2, 1);
    await api('admin').put(`/api/coupons/${c.id}`, { maxDiscount: 750 });
    expect((await cart()).couponDiscount).toBe(750);
    const res = await checkout();
    expect(res.body.orders[0].items[0].couponDiscount).toBe(750);
  });

  it('stops disabled, expired and not-yet-started coupons, also when already in the cart', async () => {
    const c = await create({ expiresAt: new Date(Date.now() + DAY).toISOString() });
    await add();
    expect((await apply(c.code)).status).toBe(200);
    expect((await api('admin').patch(`/api/coupons/${c.id}/status`, { active: false })).body.status).toBe('DISABLED');
    expect((await apply(c.code)).status).toBe(400);
    expect((await cart()).couponApplied).toBe(false);
    await api('admin').patch(`/api/coupons/${c.id}/status`, { active: true });
    expect((await cart()).couponApplied).toBe(true);

    clock.advance(2 * 3600_000);
    await api('admin').put(`/api/coupons/${c.id}`, { expiresAt: new Date(Date.now() + 3600_000).toISOString() });
    expect((await cart()).couponMessage).toMatch(/expired/);
    const res = await checkout();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/expired.*removed from your cart/);
    expect((await db().list<Order>('orders')).some((o) => o.couponCode)).toBe(false);
    expect((await cart()).items).toHaveLength(1);

    await api('admin').put(`/api/coupons/${c.id}`, { startsAt: new Date(Date.now() + 5 * DAY).toISOString(), expiresAt: null });
    expect((await apply(c.code)).body.error).toMatch(/not active yet/);
  });

  it('enforces total and per-customer limits; a split checkout is one use and a cancelled one gives it back', async () => {
    const c = await create({ usageLimit: 2, perUserLimit: 1 });
    const orders = await buyWith(c.code, [LAPTOP, ACCESS_POINT]);
    expect(orders).toHaveLength(2);
    expect((await api('admin').get('/api/coupons')).body.find((x: Coupon) => x.id === c.id).usage).toEqual({ orders: 2, uses: 1 });
    await add();
    expect((await apply(c.code)).body.error).toMatch(/maximum number of times/);
    expect((await checkout({ couponCode: c.code })).status).toBe(409);

    for (const o of orders) await db().update('orders', o.id, { status: 'CANCELLED' });
    expect((await apply(c.code)).status).toBe(200);

    await api('admin').put(`/api/coupons/${c.id}`, { usageLimit: 1, perUserLimit: null });
    expect((await checkout()).status).toBe(201);
    await add();
    expect((await apply(c.code)).body.error).toMatch(/usage limit/);
    expect((await api('admin').get('/api/coupons')).body.find((x: Coupon) => x.id === c.id).status).toBe('USED_UP');
  });

  it('lets only one of two simultaneous checkouts take the last use', async () => {
    const c = await create({ usageLimit: 1 });
    await login('superadmin');
    const admin = (await db().get<{ id: string; addresses: object[] }>('users', 'u_superadmin'))!;
    const address = (await db().get<{ id: string; addresses: object[] }>('users', 'u_customer'))!.addresses;
    await db().update('users', admin.id, { addresses: address });
    for (const u of ['customer', 'superadmin']) {
      expect((await api(u).put('/api/cart/items', { productId: LAPTOP, quantity: 1 })).status).toBe(200);
      expect((await api(u).post('/api/cart/coupon', { code: c.code })).status).toBe(200);
    }
    const res = await Promise.all(['customer', 'superadmin'].map((u) => api(u).post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: `race-${u}-${Date.now()}` })));
    expect(res.map((r) => r.status).sort(), JSON.stringify(res.map((r) => r.body.error))).toEqual([201, 409]);
  });
});

describe('access and storage', () => {
  it('blocks customers, sellers and visitors from every coupon management route', async () => {
    const c = await create();
    const calls: ['get' | 'post' | 'put' | 'patch' | 'delete', string][] = [['get', '/api/coupons'], ['post', '/api/coupons'], ['put', `/api/coupons/${c.id}`], ['patch', `/api/coupons/${c.id}/status`], ['post', `/api/coupons/${c.id}/archive`], ['post', `/api/coupons/${c.id}/restore`], ['delete', `/api/coupons/${c.id}`]];
    for (const [m, url] of calls) {
      for (const who of ['customer', 'vendor_technova']) expect((await api(who)[m](url, { ...base, active: false })).status, `${who} ${m} ${url}`).toBe(403);
      expect((await request(app)[m](url)).status, `visitor ${m} ${url}`).toBe(401);
    }
    expect(await stored(c.id)).toMatchObject({ code: 'DASHAIN15', active: true });
  });

  it('edits and deletions survive a restart of the file-backed database', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'byapari-coupons-')), 'db.json');
    const a = new LocalStore(file);
    await a.set('coupons', { id: 'x', value: 1 });
    await a.set('coupons', { id: 'y', value: 1 });
    await a.update('coupons', 'x', { value: 2 });
    await a.transaction(async (tx) => tx.delete('coupons', 'y'));
    a.flushNow();
    const b = new LocalStore(file);
    expect(await b.get('coupons', 'x')).toMatchObject({ value: 2 });
    expect(await b.get('coupons', 'y')).toBeNull();
  });
});
