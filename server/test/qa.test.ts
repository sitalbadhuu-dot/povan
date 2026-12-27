// QA v0.01 regression suite: one test per defect found in the strict QA pass,
// plus negative / edge-case probes for API robustness and access control.
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, hours, loginAll, sampleBid, store } from './helpers';
import { clock } from '../src/lib/core';
import { config } from '../src/config';
import type { Product, Requirement, RequirementInvitation } from '../../shared/types';

beforeEach(async () => {
  await freshDb();
});

const newRequirement = (extra: Record<string, unknown> = {}) => ({
  title: 'Supply of 10 laptops for QA', categoryId: 'c_laptops', description: 'Ten business laptops for QA testing.', quantity: 10, unit: 'pcs', estimatedUnitPrice: 100000,
  deliveryLocation: 'Kathmandu', deliveryDeadline: hours(24 * 30), bidDeadline: hours(72), bidOpeningAt: hours(72), method: 'RFQ', visibility: 'CATEGORY', requiredDocuments: [], ...extra,
});

async function publishedRequirement(extra: Record<string, unknown> = {}) {
  const c = await api('customer').post('/api/requirements', newRequirement(extra));
  expect(c.status).toBe(201);
  expect((await api('customer').post(`/api/requirements/${c.body.id}/submit`)).status).toBe(200);
  expect((await api('customer').post(`/api/requirements/${c.body.id}/publish`)).status).toBe(200);
  return c.body.id as string;
}

const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
async function upload(key: string, name = 'doc.pdf', body = pdf, type = 'application/pdf') {
  const { login } = await import('./helpers');
  const token = await login(key);
  return request(app).post('/api/files').set('Authorization', `Bearer ${token}`).attach('file', body, { filename: name, contentType: type });
}

describe('QA-001 inventory: unknown product variants', () => {
  it('refuses a variant that does not exist instead of selling without deducting stock', async () => {
    await loginAll('customer');
    const before = (await store.get<Product>('products', 'p_tpeap225'))!;
    const put = await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', variantId: 'ghost-variant', quantity: before.stock + 50 });
    expect(put.status).toBe(400);
    // Even if a stale cart line points at a variant that was removed, checkout must not oversell.
    await store.set('carts', { id: 'u_customer', userId: 'u_customer', items: [{ productId: 'p_tpeap225', variantId: 'ghost-variant', quantity: before.stock + 50 }], createdAt: before.createdAt, updatedAt: before.createdAt });
    const out = await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'qa-ghost-variant' });
    expect(out.status).toBe(409);
    expect((await store.get<Product>('products', 'p_tpeap225'))!.stock).toBe(before.stock);
  });
});

describe('QA-002 / QA-003 award integrity', () => {
  it('a requirement cancelled while its award awaits approval cannot be awarded afterwards', async () => {
    await loginAll('procurement', 'approver');
    const ev = await api('procurement').get('/api/requirements/rq_laptops_it/evaluation');
    const bidId = ev.body.rows[0].bid.id;
    const rec = await api('procurement').post('/api/requirements/rq_laptops_it/recommend', { bidId, note: 'QA recommendation for cancellation test.' });
    expect(rec.status).toBe(200);
    expect((await api('procurement').post('/api/requirements/rq_laptops_it/cancel', { reason: 'Budget withdrawn by the board' })).status).toBe(200);
    const dec = await api('approver').post(`/api/approvals/${rec.body.approval.id}/decide`, { decision: 'APPROVE', comment: 'ok' });
    expect(dec.status).toBe(409);
    expect((await store.get<Requirement>('requirements', 'rq_laptops_it'))!.status).toBe('CANCELLED');
    expect((await store.list('purchaseOrders')).filter((p) => (p as { requirementId: string }).requirementId === 'rq_laptops_it')).toHaveLength(0);
  });

  it('a cancelled requirement awaiting publication approval is not revived by the approver', async () => {
    await loginAll('procurement', 'approver');
    const c = await api('procurement').post('/api/requirements', newRequirement({ organizationId: 'org_kvc', departmentId: 'd_it' }));
    await api('procurement').post(`/api/requirements/${c.body.id}/submit`);
    const ap = (await api('approver').get('/api/approvals')).body.find((a: { requirementId: string }) => a.requirementId === c.body.id);
    expect((await api('procurement').post(`/api/requirements/${c.body.id}/cancel`, { reason: 'Not needed any more' })).status).toBe(200);
    expect((await api('approver').post(`/api/approvals/${ap.id}/decide`, { decision: 'APPROVE', comment: 'ok' })).status).toBe(409);
    expect((await store.get<Requirement>('requirements', c.body.id))!.status).toBe('CANCELLED');
  });

  it('awarded or completed requirements cannot be cancelled, and the winning bid cannot be disqualified', async () => {
    await loginAll('procurement', 'approver', 'approver2');
    const ev = await api('procurement').get('/api/requirements/rq_laptops_it/evaluation');
    const bidId = ev.body.rows.find((r: { result: { technicalPass: boolean } }) => r.result.technicalPass).bid.id;
    const rec = await api('procurement').post('/api/requirements/rq_laptops_it/recommend', { bidId, note: 'QA recommendation for award test.' });
    // Pending approval: the recommended bid must not be disqualified behind the approver's back.
    expect((await api('procurement').post(`/api/requirements/rq_laptops_it/bids/${bidId}/disqualify`, { reason: 'Late documents found' })).status).toBe(409);
    const l1 = await api('approver').post(`/api/approvals/${rec.body.approval.id}/decide`, { decision: 'APPROVE', comment: 'ok' });
    let po = l1.body.purchaseOrder;
    if (!po) {
      const l2 = (await api('approver2').get('/api/approvals')).body.find((a: { requirementId: string; level: number }) => a.requirementId === 'rq_laptops_it' && a.level === 2);
      po = (await api('approver2').post(`/api/approvals/${l2.id}/decide`, { decision: 'APPROVE', comment: 'ok' })).body.purchaseOrder;
    }
    expect(po).toBeTruthy();
    expect((await api('procurement').post(`/api/requirements/rq_laptops_it/bids/${bidId}/disqualify`, { reason: 'Changed our mind' })).status).toBe(409);
    expect((await api('procurement').post('/api/requirements/rq_laptops_it/cancel', { reason: 'Trying to cancel after award' })).status).toBe(400);
  });
});

describe('QA-004 reopen dates', () => {
  it('rejects a reopen request with dates that are not real dates', async () => {
    await loginAll('customer', 'vendor_technova');
    const id = await publishedRequirement();
    clock.advance(73 * 3600_000); // no bids → EXPIRED
    await api('customer').get(`/api/requirements/${id}`);
    const res = await api('customer').post(`/api/requirements/${id}/reopen`, { bidDeadline: 'not-a-date', bidOpeningAt: 'also-bad', reason: 'Extend for more vendors' });
    expect([400, 422]).toContain(res.status);
    expect((await store.get<Requirement>('requirements', id))!.bidDeadline).not.toBe('not-a-date');
  });
});

describe('QA-005 bid price validation', () => {
  it('rejects zero or negative unit prices', async () => {
    await loginAll('customer', 'vendor_technova');
    const id = await publishedRequirement();
    expect((await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(0), submit: true })).status).toBe(422);
    expect((await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(-5), submit: true })).status).toBe(422);
    expect((await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(95000), submit: true })).status).toBe(200);
  });
});

describe('QA-006 sealed bid documents', () => {
  it('nobody but the bidder (not even an admin) can download a bid document before bid opening', async () => {
    await loginAll('customer', 'vendor_technova', 'admin', 'superadmin');
    const id = await publishedRequirement({ requiredDocuments: ['PAN certificate'] });
    const f = await upload('vendor_technova', 'pan.pdf');
    expect(f.status).toBe(201);
    const bid = await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(95000, { documents: [{ fileId: f.body.id, fileName: 'pan.pdf', type: 'PAN certificate' }] }), submit: true });
    expect(bid.status).toBe(200);
    expect((await api('vendor_technova').get(`/api/files/${f.body.id}`)).status).toBe(200);
    expect((await api('customer').get(`/api/files/${f.body.id}`)).status).toBe(404);
    expect((await api('admin').get(`/api/files/${f.body.id}`)).status).toBe(404);
    expect((await api('superadmin').get(`/api/files/${f.body.id}`)).status).toBe(404);
    clock.advance(73 * 3600_000);
    expect((await api('customer').get(`/api/files/${f.body.id}`)).status).toBe(200);
  });

  it('requirement attachments are limited to vendors who are eligible to see the requirement', async () => {
    await loginAll('customer', 'vendor_technova', 'vendor_everest');
    const f = await upload('customer', 'spec.pdf');
    const id = await publishedRequirement({ attachments: [{ fileId: f.body.id, fileName: 'spec.pdf' }] });
    expect((await api('vendor_technova').get(`/api/files/${f.body.id}`)).status).toBe(200); // laptop vendor
    expect((await api('vendor_everest').get(`/api/files/${f.body.id}`)).status).toBe(404); // furniture vendor, CATEGORY visibility
    expect(id).toBeTruthy();
  });
});

describe('API robustness (negative tests)', () => {
  it('returns clean 4xx errors for malformed, unauthenticated and forged requests', async () => {
    await loginAll('customer');
    const malformed = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": broken');
    expect(malformed.status).toBe(400);
    expect((await request(app).get('/api/products/%E0%A4%A')).status).toBe(400);
    expect((await request(app).get('/api/cart')).status).toBe(401);
    const forged = jwt.sign({ sub: 'u_superadmin', v: 0 }, 'not-the-real-secret');
    expect((await request(app).get('/api/admin/users').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
    const expired = jwt.sign({ sub: 'u_customer', v: 0 }, config.jwtSecret, { expiresIn: -10 });
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status).toBe(401);
    expect((await api('customer').get('/api/orders/does-not-exist')).status).toBe(404);
    expect((await api('customer').get('/api/requirements/does-not-exist')).status).toBe(404);
    expect((await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: -1 })).status).toBe(422);
    expect((await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 'abc' })).status).toBe(422);
    expect((await api('customer').put('/api/cart/items', { productId: 'x'.repeat(5000), quantity: 1 })).status).toBe(422);
    expect((await request(app).post('/api/auth/register').send({ name: 'A', email: 'not-an-email', phone: '98', password: 'x' })).status).toBe(422);
  });

  it('refuses unsupported, disguised and oversized uploads', async () => {
    const html = await upload('customer', 'x.html', Buffer.from('<script>alert(1)</script>'), 'text/html');
    expect(html.status).toBe(400);
    const fake = await upload('customer', 'fake.pdf', Buffer.from('<script>alert(1)</script>'), 'application/pdf');
    expect(fake.status).toBe(400);
    const big = await upload('customer', 'big.pdf', Buffer.concat([pdf, Buffer.alloc(config.maxUploadBytes + 10)]), 'application/pdf');
    expect([400, 413]).toContain(big.status);
  });

  it('keeps one vendor out of another vendor\'s bids, orders, products and finance', async () => {
    await loginAll('customer', 'vendor_technova', 'vendor_himalayan');
    const id = await publishedRequirement();
    const b = await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(95000), submit: true });
    expect((await api('vendor_himalayan').get(`/api/bids/${b.body.id}/revisions`)).status).toBe(404);
    const mine = await api('vendor_himalayan').get(`/api/requirements/${id}/my-bid`);
    expect(mine.body.bid).toBeNull();
    expect((await api('vendor_himalayan').get(`/api/requirements/${id}/bids`)).status).toBe(404);
    expect((await api('customer').get('/api/vendor/finance')).status).toBe(403);
    expect((await api('vendor_himalayan').get('/api/finance/overview')).status).toBe(403);
  });

  it('a duplicate bid submission keeps one bid per vendor', async () => {
    await loginAll('customer', 'vendor_technova');
    const id = await publishedRequirement();
    const results = await Promise.all([1, 2, 3].map(() => api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(95000), submit: true })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const bids = (await store.list<{ requirementId: string; vendorId: string }>('bids')).filter((x) => x.requirementId === id);
    expect(bids).toHaveLength(1);
  });

  it('concurrent checkouts never oversell the last unit', async () => {
    await loginAll('customer', 'orgadmin');
    await store.update('products', 'p_tpeap225', { stock: 1 });
    await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 1 });
    await api('orgadmin').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 1 });
    const me = (await api('orgadmin').get('/api/auth/me')).body;
    const addressId = me.user?.addresses?.[0]?.id ?? me.addresses?.[0]?.id;
    const tries = await Promise.all([
      api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'qa-race-1' }),
      addressId ? api('orgadmin').post('/api/orders/checkout', { addressId, deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'qa-race-2' }) : Promise.resolve({ status: 409 }),
    ]);
    expect(tries.filter((t) => t.status === 201)).toHaveLength(1);
    expect((await store.get<Product>('products', 'p_tpeap225'))!.stock).toBe(0);
  });
});

describe('QA-008 return window uses the server clock', () => {
  it('refuses a return after the return window, consistently with finance eligibility', async () => {
    await loginAll('customer', 'vendor_netlink');
    await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 1 });
    const o = (await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'qa-return-window' })).body.orders[0];
    for (const s of ['CONFIRMED', 'PROCESSING', 'PACKED']) await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: s });
    await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: 'SHIPPED', shipment: { courier: 'Seller delivery' } });
    expect((await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: 'DELIVERED' })).status).toBe(200);
    const settings = (await api('customer').get(`/api/orders/${o.id}`)).body;
    expect(settings.canReturn).toBe(true);
    clock.advance((settings.returnWindowDays + 1) * 86400000);
    expect((await api('customer').get(`/api/orders/${o.id}`)).body.canReturn).toBe(false);
    expect((await api('customer').patch(`/api/orders/${o.id}/status`, { status: 'RETURN_REQUESTED', note: 'Too late to return this' })).status).toBe(400);
  });
});

describe('suppliers registered under a subcategory only', () => {
  // NetLink sells in "Networking" and "Laptops & Computers", but did not choose "Electronics" itself.
  const inLaptops = { categoryId: 'c_electronics', subcategoryId: 'c_laptops' };
  const invited = async (id: string) => (await store.list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', id]] })).map((i) => i.vendorId);

  it('are invited to a requirement in that subcategory, find it and can bid', async () => {
    await loginAll('customer', 'vendor_netlink');
    const id = await publishedRequirement(inLaptops);
    expect(await invited(id)).toEqual(expect.arrayContaining(['v_netlink', 'v_technova']));
    expect((await api('vendor_netlink').get('/api/opportunities')).body.items.map((x: { id: string }) => x.id)).toContain(id);
    expect((await api('vendor_netlink').get(`/api/opportunities/${id}`)).status).toBe(200);
    expect((await api('vendor_netlink').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(90000), submit: true })).status).toBeLessThan(300);
  });

  it('can open one that was published before they joined, without an invitation', async () => {
    await loginAll('customer', 'vendor_netlink');
    const id = await publishedRequirement(inLaptops);
    for (const i of await store.list<RequirementInvitation>('requirementInvitations', { where: [['requirementId', '==', id], ['vendorId', '==', 'v_netlink']] })) await store.delete('requirementInvitations', i.id);
    expect((await api('vendor_netlink').get(`/api/opportunities/${id}`)).status).toBe(200);
  });

  it('are left out of other subcategories, and of requirements for the whole category', async () => {
    await loginAll('customer', 'vendor_netlink');
    for (const place of [{ categoryId: 'c_electronics', subcategoryId: 'c_printers' }, { categoryId: 'c_electronics' }]) {
      const id = await publishedRequirement(place);
      expect(await invited(id)).not.toContain('v_netlink');
      expect((await api('vendor_netlink').get(`/api/opportunities/${id}`)).status).toBe(404);
    }
  });
});
