import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { approve, api, app, freshDb, hours, login, loginAll, sampleBid, store } from './helpers';
import { clock } from '../src/lib/core';
import type { User } from '../../shared/types';

beforeEach(async () => {
  await freshDb();
});

describe('authentication', () => {
  it('registers, requires verification, logs in and revokes sessions', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'New Buyer', email: 'new@example.com', phone: '+977 9800001111', password: 'secret123', accountType: 'CUSTOMER' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.emailVerified).toBe(false);
    expect(reg.body.user.passwordHash).toBeUndefined();
    const token = new URL(reg.body.devVerificationLink).searchParams.get('token');
    const v = await request(app).post('/api/auth/verify-email').send({ token });
    expect(v.body.user.emailVerified).toBe(true);
    // token is single-use
    expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(400);

    const dup = await request(app).post('/api/auth/register').send({ name: 'Xy', email: 'new@example.com', phone: '+977 9800001111', password: 'secret123' });
    expect(dup.status).toBe(409);
    expect((await request(app).post('/api/auth/login').send({ email: 'new@example.com', password: 'wrong-pass1' })).status).toBe(401);

    const jwt = reg.body.token;
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${jwt}`)).status).toBe(200);
    await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${jwt}`);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${jwt}`)).status).toBe(401);
  });

  it('rejects weak passwords and resets passwords with a single-use link', async () => {
    const weak = await request(app).post('/api/auth/register').send({ name: 'W', email: 'w@example.com', phone: '+977 9800001111', password: 'short' });
    expect(weak.status).toBe(422);
    const f = await request(app).post('/api/auth/forgot-password').send({ email: 'customer@byapari.test' });
    const token = new URL(f.body.devResetLink).searchParams.get('token');
    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'newpass123' })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: 'customer@byapari.test', password: 'newpass123' })).status).toBe(200);
    // unknown emails get the same response (no enumeration)
    const u = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(u.status).toBe(200);
    expect(u.body.devResetLink).toBeUndefined();
  });

  it('blocks suspended users immediately', async () => {
    await loginAll('admin', 'customer');
    expect((await api('admin').post('/api/admin/users/u_customer/status', { status: 'SUSPENDED', reason: 'test' })).status).toBe(200);
    expect((await api('customer').get('/api/cart')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'customer@byapari.test', password: 'Demo@1234' })).status).toBe(403);
  });
});

describe('role permissions (server-side)', () => {
  it('denies protected actions to the wrong roles', async () => {
    await loginAll('customer', 'vendor_technova', 'admin', 'procurement');
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
    expect((await api('customer').get('/api/admin/users')).status).toBe(403);
    expect((await api('vendor_technova').get('/api/admin/audit-logs')).status).toBe(403);
    expect((await api('admin').put('/api/admin/settings', {})).status).toBe(403); // settings are super-admin only
    expect((await api('customer').post('/api/vendors/v_annapurna/status', { status: 'VERIFIED' })).status).toBe(403);
    expect((await api('procurement').patch('/api/admin/users/u_customer/roles', { roles: ['ADMIN'] })).status).toBe(403);
  });
  it('only super admins can grant super admin', async () => {
    await loginAll('admin');
    expect((await api('admin').patch('/api/admin/users/u_customer/roles', { roles: ['SUPER_ADMIN'] })).status).toBe(403);
  });
});

describe('vendor verification', () => {
  it('moves a submitted vendor to verified and lets them list products', async () => {
    await loginAll('admin', 'vendor_annapurna');
    const product = { name: 'HP 250 G9', sku: 'HP-250', categoryId: 'c_laptops', price: 70000, stock: 5 };
    expect((await api('vendor_annapurna').post('/api/products', product)).status).toBe(403);
    expect((await api('admin').post('/api/vendors/v_annapurna/status', { status: 'REJECTED' })).status).toBe(400); // reason required
    expect((await api('admin').post('/api/vendors/v_annapurna/status', { status: 'VERIFIED' })).status).toBe(200);
    const created = await api('vendor_annapurna').post('/api/products', product);
    expect(created.status).toBe(201);
    expect((await api('vendor_annapurna').post('/api/products', product)).status).toBe(409); // duplicate SKU
    const notifs = await api('vendor_annapurna').get('/api/notifications');
    expect(notifs.body.items.some((n: { event: string }) => n.event === 'vendor.verified')).toBe(true);
  });
  it('registration starts as draft and needs documents before submission', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'Vend', email: 'vend@example.com', phone: '+977 9800001111', password: 'secret123', accountType: 'VENDOR' });
    await approve('vend@example.com');
    const t = reg.body.token;
    const v = await request(app).post('/api/vendors').set('Authorization', `Bearer ${t}`).send({ businessName: 'New Co', ownerName: 'Owner', authorizedRepresentative: 'Owner', email: 'vend@example.com', phone: '9800001111', address: 'Kathmandu', registrationNumber: 'R-1', categories: ['c_laptops'], serviceAreas: ['Kathmandu'], bankDetails: { bankName: 'B', accountName: 'N', accountNumber: '0123456789' } });
    expect(v.status).toBe(201);
    expect(v.body.status).toBe('DRAFT');
    expect(v.body.bankDetails.accountNumberMasked).toBe('••••6789');
    const sub = await request(app).post('/api/vendors/me/submit').set('Authorization', `Bearer ${t}`);
    expect(sub.status).toBe(400);
  });
});

describe('products', () => {
  it('lets a vendor manage only their own products', async () => {
    await loginAll('vendor_technova', 'vendor_himalayan');
    const c = await api('vendor_technova').post('/api/products', { name: 'Dell Mouse', sku: 'DL-MS', categoryId: 'c_electronics', price: 1500, stock: 10 });
    expect(c.status).toBe(201);
    const body = { name: 'Dell Mouse v2', sku: 'DL-MS', categoryId: 'c_electronics', price: 1400, stock: 10 };
    expect((await api('vendor_himalayan').put(`/api/products/${c.body.id}`, body)).status).toBe(403);
    expect((await api('vendor_technova').put(`/api/products/${c.body.id}`, body)).body.price).toBe(1400);
    // New listings wait for admin approval and are hidden from the shop until then.
    expect(c.body.status).toBe('PENDING_REVIEW');
    expect((await request(app).get(`/api/products/${c.body.slug}`)).status).toBe(404);
    expect((await api('vendor_technova').post(`/api/products/${c.body.id}/review`, { decision: 'APPROVE' })).status).toBe(403);
    await loginAll('admin');
    expect((await api('admin').post(`/api/products/${c.body.id}/review`, { decision: 'REJECT' })).status).toBe(400);
    expect((await api('admin').post(`/api/products/${c.body.id}/review`, { decision: 'APPROVE' })).body.status).toBe('ACTIVE');
    expect((await api('vendor_technova').patch(`/api/products/${c.body.id}/stock`, { stock: 0 })).body.status).toBe('OUT_OF_STOCK');
    expect((await api('vendor_technova').delete(`/api/products/${c.body.id}`)).status).toBe(200);
    const list = await request(app).get('/api/products?q=mouse');
    expect(list.body.items.length).toBe(0);
  });
  it('supports search, filtering and sorting', async () => {
    const res = await request(app).get('/api/products?category=c_electronics&sort=price_asc&pageSize=50');
    const prices = res.body.items.map((p: { price: number }) => p.price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(res.body.items.every((p: { categoryId: string }) => ['c_electronics', 'c_laptops', 'c_network', 'c_printers'].includes(p.categoryId))).toBe(true);
  });
});

describe('cart, checkout and orders', () => {
  it('computes totals on the server, splits by vendor, reserves stock and is idempotent', async () => {
    await loginAll('customer', 'vendor_technova', 'vendor_everest');
    await api('customer').put('/api/cart/items', { productId: 'p_dl5440i5', quantity: 2 });
    await api('customer').put('/api/cart/items', { productId: 'p_gjmesh01', quantity: 1 });
    await api('customer').post('/api/cart/coupon', { code: 'WELCOME10' });
    const cart = await api('customer').get('/api/cart');
    expect(cart.body.vendorCount).toBe(2);
    expect(cart.body.couponApplied).toBe(true);
    const before = (await store.get<{ stock: number }>('products', 'p_dl5440i5'))!.stock;

    const body = { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'test-key-123456', total: 1 /* ignored */ };
    const res = await api('customer').post('/api/orders/checkout', body);
    expect(res.status).toBe(201);
    expect(res.body.orders).toHaveLength(2);
    const sum = res.body.orders.reduce((s: number, o: { total: number }) => s + o.total, 0);
    expect(Math.abs(sum - cart.body.total)).toBeLessThan(0.02);
    expect((await store.get<{ stock: number }>('products', 'p_dl5440i5'))!.stock).toBe(before - 2);

    const replay = await api('customer').post('/api/orders/checkout', body);
    expect(replay.status).toBe(200);
    expect(replay.body.orders.map((o: { id: string }) => o.id)).toEqual(res.body.orders.map((o: { id: string }) => o.id));

    // vendor fulfilment and isolation
    const techOrder = res.body.orders.find((o: { vendorIds: string[] }) => o.vendorIds[0] === 'v_technova');
    expect((await api('vendor_everest').get(`/api/orders/${techOrder.id}`)).status).toBe(404);
    expect((await api('vendor_technova').patch(`/api/orders/${techOrder.id}/status`, { status: 'DELIVERED' })).status).toBe(400); // must follow flow
    for (const s of ['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED']) expect((await api('vendor_technova').patch(`/api/orders/${techOrder.id}/status`, { status: s, ...(s === 'SHIPPED' ? { shipment: { courier: 'Seller delivery' } } : {}) })).status).toBe(200);
    const done = await api('customer').get(`/api/orders/${techOrder.id}`);
    expect(done.body.order.paymentStatus).toBe('PAID'); // COD collected on delivery
  });

  it('rejects unconfigured payment gateways and out-of-stock items', async () => {
    await loginAll('customer');
    await api('customer').put('/api/cart/items', { productId: 'p_dl5440i5', quantity: 1 });
    const r = await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'ESEWA', idempotencyKey: 'abcdefgh1' });
    expect(r.status).toBe(400);
    await api('customer').put('/api/cart/items', { productId: 'p_dl5440i5', quantity: 999 });
    const s = await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', idempotencyKey: 'abcdefgh2' });
    expect(s.status).toBe(409);
  });

  it('cancelling restores stock', async () => {
    await loginAll('customer');
    await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 3 });
    const o = (await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'PICKUP', paymentMethod: 'COD', idempotencyKey: 'cancel-123' })).body.orders[0];
    expect(o.shipping).toBe(0);
    const before = (await store.get<{ stock: number }>('products', 'p_tpeap225'))!.stock;
    expect((await api('customer').patch(`/api/orders/${o.id}/status`, { status: 'CANCELLED' })).status).toBe(200);
    expect((await store.get<{ stock: number }>('products', 'p_tpeap225'))!.stock).toBe(before + 3);
  });
});

const newRequirement = (extra: Record<string, unknown> = {}) => ({
  title: 'Supply of 10 laptops for test', categoryId: 'c_laptops', description: 'Ten business laptops for testing.', quantity: 10, unit: 'pcs', estimatedUnitPrice: 100000,
  deliveryLocation: 'Kathmandu', deliveryDeadline: hours(24 * 30), bidDeadline: hours(72), bidOpeningAt: hours(72), method: 'RFQ', visibility: 'CATEGORY', requiredDocuments: [], ...extra,
});

describe('procurement: individual buyer end-to-end', () => {
  it('creates, publishes, matches vendors, keeps bids sealed, enforces deadline, evaluates, awards, issues PO, receives goods and pays', async () => {
    await loginAll('customer', 'vendor_technova', 'vendor_himalayan', 'vendor_everest', 'vendor_annapurna', 'procurement');
    const c = await api('customer').post('/api/requirements', newRequirement());
    expect(c.status).toBe(201);
    expect(c.body.reference).toMatch(/^REQ-\d{4}-\d{5}$/);
    expect(c.body.estimatedBudget).toBe(1_000_000);
    const id = c.body.id;
    expect((await api('customer').post(`/api/requirements/${id}/publish`)).status).toBe(400); // must be approved first
    expect((await api('customer').post(`/api/requirements/${id}/submit`)).body.status).toBe('APPROVED');
    const pub = await api('customer').post(`/api/requirements/${id}/publish`);
    expect(pub.status).toBe(200);
    expect(pub.body.requirement.status).toBe('OPEN_FOR_BIDDING');

    // Vendor matching: laptop vendors serving Kathmandu are invited; furniture & unverified vendors are not.
    const detail = await api('customer').get(`/api/requirements/${id}`);
    const invited = detail.body.invitations.map((i: { vendorId: string }) => i.vendorId).sort();
    expect(invited).toEqual(['v_digitalbazaar', 'v_himalayan', 'v_netlink', 'v_technova']);

    // Org isolation: another org's staff cannot see an individual's requirement.
    expect((await api('procurement').get(`/api/requirements/${id}`)).status).toBe(404);

    // Eligibility
    expect((await api('vendor_everest').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(90000), submit: true })).status).toBe(403);
    expect((await api('vendor_annapurna').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(90000), submit: true })).status).toBe(403);
    expect((await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(90000, { line: { ...sampleBid(1).line, quantity: 5, unitPrice: 90000 } }), submit: true })).status).toBe(400); // must quote full qty

    // Submit + revise (versioned): server recalculates totals regardless of client values.
    const b1 = await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(100000), submit: true, pricing: { total: 1 } });
    expect(b1.status).toBe(200);
    expect(b1.body.version).toBe(1);
    expect(b1.body.pricing.total).toBe(1_130_000);
    const b1r = await api('vendor_technova').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(95000, { warrantyMonths: 36 }), submit: true });
    expect(b1r.body.version).toBe(2);
    const b2 = await api('vendor_himalayan').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(90000, { deliveryDays: 20, warrantyMonths: 12 }), submit: true });
    expect(b2.status).toBe(200);

    // Confidentiality: vendors cannot reach buyer endpoints, buyer sees only a count before opening.
    expect((await api('vendor_himalayan').get(`/api/requirements/${id}/bids`)).status).toBe(404);
    expect((await api('vendor_himalayan').get(`/api/bids/${b1.body.id}/revisions`)).status).toBe(404);
    const mine = await api('vendor_himalayan').get(`/api/requirements/${id}/my-bid`);
    expect(mine.body.bid.vendorId).toBe('v_himalayan');
    const sealed = await api('customer').get(`/api/requirements/${id}/bids`);
    expect(sealed.body).toMatchObject({ sealed: true, count: 2 });
    expect(sealed.body.bids).toBeUndefined();
    expect((await api('customer').get(`/api/requirements/${id}/evaluation`)).status).toBe(409);
    // Notifications to the buyer must not leak prices.
    const bn = await api('customer').get('/api/notifications');
    expect(JSON.stringify(bn.body.items.filter((n: { event: string }) => n.event === 'bid.submitted'))).not.toMatch(/95,?000|1,?130,?000/);

    // Deadline passes â†’ bids locked, late submissions refused.
    clock.advance(73 * 3600_000);
    expect((await api('vendor_himalayan').put(`/api/requirements/${id}/my-bid`, { ...sampleBid(80000), submit: true })).status).toBe(409);
    expect((await api('vendor_himalayan').post(`/api/requirements/${id}/my-bid/withdraw`)).status).toBe(409);
    const opened = await api('customer').get(`/api/requirements/${id}/bids`);
    expect(opened.body.sealed).toBe(false);
    expect(opened.body.bids.every((b: { status: string }) => b.status === 'LOCKED')).toBe(true);

    // Evaluation + comparative statement
    const ev = await api('customer').get(`/api/requirements/${id}/evaluation`);
    expect(ev.status).toBe(200);
    expect(ev.body.rows).toHaveLength(2);
    const score = await api('customer').put(`/api/requirements/${id}/evaluation/scores/${b1.body.id}`, { technicalPass: true, technicalScore: 90, experienceScore: 80, comment: 'ok', submit: true });
    expect(score.status).toBe(200);
    expect((await api('customer').put(`/api/requirements/${id}/evaluation/scores/${b1.body.id}`, { technicalPass: false, technicalScore: 0, experienceScore: 0, submit: true })).status).toBe(409); // immutable once submitted
    const pdf = await api('customer').get(`/api/requirements/${id}/comparative.pdf`);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // Recommend â†’ approve (individual buyer is their own approving authority) â†’ PO
    const rec = await api('customer').post(`/api/requirements/${id}/recommend`, { bidId: b1.body.id, note: 'Best value: longer warranty and faster delivery.' });
    expect(rec.status).toBe(200);
    const vendorTry = await api('vendor_technova').post(`/api/approvals/${rec.body.approval.id}/decide`, { decision: 'APPROVE' });
    expect(vendorTry.status).toBe(403);
    const dec = await api('customer').post(`/api/approvals/${rec.body.approval.id}/decide`, { decision: 'APPROVE', comment: 'Approved' });
    expect(dec.status).toBe(200);
    const po = dec.body.purchaseOrder;
    expect(po.poNumber).toMatch(/^PO-/);
    expect(po.total).toBe(b1r.body.pricing.total);
    expect(po.status).toBe('APPROVED');
    const losers = await api('vendor_himalayan').get('/api/notifications');
    const ns = losers.body.items.find((n: { event: string }) => n.event === 'bid.not_selected');
    expect(ns).toBeTruthy();
    expect(ns.body).not.toMatch(/TechNova/);

    // PO lifecycle and goods receipt
    expect((await api('vendor_technova').post(`/api/purchase-orders/${po.id}/acknowledge`)).status).toBe(409); // not issued yet
    expect((await api('customer').post(`/api/purchase-orders/${po.id}/issue`)).body.status).toBe('ISSUED');
    expect((await api('vendor_himalayan').get(`/api/purchase-orders/${po.id}`)).status).toBe(404);
    expect((await api('vendor_technova').post(`/api/purchase-orders/${po.id}/acknowledge`)).body.status).toBe('ACKNOWLEDGED');
    expect((await api('vendor_technova').post(`/api/purchase-orders/${po.id}/receipts`, { lines: [{ index: 0, receivedQty: 10, acceptedQty: 10, rejectedQty: 0 }] })).status).toBe(403); // vendor cannot self-certify
    const g1 = await api('customer').post(`/api/purchase-orders/${po.id}/receipts`, { lines: [{ index: 0, receivedQty: 6, acceptedQty: 5, rejectedQty: 1 }], inspectionNote: 'One damaged unit' });
    expect(g1.body.status).toBe('PARTIALLY_DELIVERED');
    expect((await api('customer').post(`/api/purchase-orders/${po.id}/receipts`, { lines: [{ index: 0, receivedQty: 6, acceptedQty: 6, rejectedQty: 0 }] })).status).toBe(400); // over-receipt
    const g2 = await api('customer').post(`/api/purchase-orders/${po.id}/receipts`, { lines: [{ index: 0, receivedQty: 5, acceptedQty: 5, rejectedQty: 0 }], confirm: false });
    expect(g2.body.status).toBe('DELIVERED'); // not complete until buyer confirms
    expect((await api('customer').post(`/api/purchase-orders/${po.id}/confirm`)).body.status).toBe('COMPLETED');

    // Invoice + payment with duplicate protection
    const inv = await api('vendor_technova').post(`/api/purchase-orders/${po.id}/invoices`, { amount: po.total + 1000, dueDate: hours(24 * 80) });
    expect(inv.status).toBe(400);
    const inv2 = await api('vendor_technova').post(`/api/purchase-orders/${po.id}/invoices`, { amount: po.total, dueDate: hours(24 * 80) });
    expect(inv2.status).toBe(201);
    expect((await api('customer').post(`/api/invoices/${inv2.body.id}/payments`, { amount: 100, reference: 'TXN-1' })).status).toBe(409); // not approved
    await api('customer').post(`/api/invoices/${inv2.body.id}/decide`, { approve: true });
    expect((await api('customer').post(`/api/invoices/${inv2.body.id}/payments`, { amount: 1000, reference: 'TXN-1' })).status).toBe(201);
    expect((await api('customer').post(`/api/invoices/${inv2.body.id}/payments`, { amount: 1000, reference: 'TXN-1' })).status).toBe(409);
    expect((await api('customer').post(`/api/invoices/${inv2.body.id}/payments`, { amount: po.total, reference: 'TXN-2' })).status).toBe(400); // exceeds balance
  });
});

describe('procurement: organization workflow', () => {
  it('requires approval by a different authority, isolates organizations, and uses two approval levels for large awards', async () => {
    await loginAll('procurement', 'approver', 'approver2', 'evaluator', 'customer', 'vendor_technova', 'orgadmin', 'admin');
    // Publication approval
    const c = await api('procurement').post('/api/requirements', newRequirement({ organizationId: 'org_kvc', departmentId: 'd_it' }));
    expect(c.status).toBe(201);
    expect((await api('customer').post('/api/requirements', newRequirement({ organizationId: 'org_kvc' }))).status).toBe(403);
    const sub = await api('procurement').post(`/api/requirements/${c.body.id}/submit`);
    expect(sub.body.status).toBe('PENDING_APPROVAL');
    const approvals = await api('approver').get('/api/approvals');
    const ap = approvals.body.find((a: { requirementId: string }) => a.requirementId === c.body.id);
    expect(ap.canDecide).toBe(true);
    expect((await api('procurement').post(`/api/approvals/${ap.id}/decide`, { decision: 'APPROVE' })).status).toBe(403);
    expect((await api('approver').post(`/api/approvals/${ap.id}/decide`, { decision: 'REJECT' })).status).toBe(400); // reason required
    expect((await api('approver').post(`/api/approvals/${ap.id}/decide`, { decision: 'APPROVE', comment: 'Budget OK' })).status).toBe(200);
    expect((await api('procurement').post(`/api/requirements/${c.body.id}/publish`)).status).toBe(200);
    // Isolation
    expect((await api('customer').get(`/api/requirements/${c.body.id}`)).status).toBe(404);
    expect((await api('orgadmin').get(`/api/requirements/${c.body.id}`)).status).toBe(200);
    // Published requirements change only via amendments
    const amend = await api('procurement').put(`/api/requirements/${c.body.id}`, { ...newRequirement({ organizationId: 'org_kvc', departmentId: 'd_it', quantity: 12, bidDeadline: hours(96), bidOpeningAt: hours(96) }) });
    expect(amend.status).toBe(422); // missing summary
    const amend2 = await api('procurement').put(`/api/requirements/${c.body.id}`, { ...newRequirement({ organizationId: 'org_kvc', departmentId: 'd_it', quantity: 12, bidDeadline: hours(96), bidOpeningAt: hours(96) }), amendmentSummary: 'Quantity increased to 12' });
    expect(amend2.status).toBe(200);
    expect(amend2.body.amendmentCount).toBe(1);
    const vn = await api('vendor_technova').get('/api/notifications');
    expect(vn.body.items.some((n: { event: string }) => n.event === 'requirement.amended')).toBe(true);

    // Seeded sealed laptop RFQ (already closed & opened): evaluate â†’ recommend â†’ 2-level approval.
    const ev = await api('evaluator').get('/api/requirements/rq_laptops_it/evaluation');
    expect(ev.status).toBe(200);
    expect(ev.body.rows).toHaveLength(4);
    expect((await api('vendor_technova').get('/api/requirements/rq_laptops_it/evaluation')).status).toBe(404);
    const best = ev.body.rows.map((r: { result: { rank: number; bidId: string } }) => r.result).sort((a: { rank: number }, b: { rank: number }) => a.rank - b.rank)[0];
    const lowest = ev.body.rows.map((r: { bid: { id: string; pricing: { total: number } } }) => r.bid).sort((a: { pricing: { total: number } }, b: { pricing: { total: number } }) => a.pricing.total - b.pricing.total)[0];
    expect(best.bidId).not.toBe(lowest.id); // lowest (partially compliant) is not automatically the winner
    expect((await api('evaluator').post('/api/requirements/rq_laptops_it/recommend', { bidId: best.bidId, note: 'Recommend top-ranked bid.' })).status).toBe(403);
    const rec = await api('procurement').post('/api/requirements/rq_laptops_it/recommend', { bidId: best.bidId, note: 'Top weighted score with 36-month warranty.' });
    expect(rec.status).toBe(200);
    const l1 = await api('approver').post(`/api/approvals/${rec.body.approval.id}/decide`, { decision: 'APPROVE', comment: 'Level 1 ok' });
    expect(l1.status).toBe(200);
    expect(l1.body.purchaseOrder).toBeNull(); // > 1,000,000 needs a second level
    const level2 = (await api('approver2').get('/api/approvals')).body.find((a: { level: number; requirementId: string; status: string }) => a.requirementId === 'rq_laptops_it' && a.level === 2);
    expect((await api('approver').post(`/api/approvals/${level2.id}/decide`, { decision: 'APPROVE', comment: 'again' })).status).toBe(403);
    const l2 = await api('approver2').post(`/api/approvals/${level2.id}/decide`, { decision: 'APPROVE', comment: 'Final approval' });
    expect(l2.body.purchaseOrder.vendorId).toBeDefined();

    // Administrators cannot alter submitted quotations: no such endpoint exists.
    expect((await api('admin').put(`/api/bids/${best.bidId}`, { pricing: { total: 1 } })).status).toBe(404);
    const audit = await api('admin').get('/api/admin/audit-logs?entityId=rq_laptops_it');
    expect(audit.body.items.some((a: { action: string }) => a.action === 'award.recommend')).toBe(true);
  });

  it('reverse auction: vendors see only their rank and must beat their price by the minimum decrement', async () => {
    await loginAll('vendor_technova', 'vendor_himalayan', 'procurement');
    const mine = await api('vendor_technova').get('/api/requirements/rq_laptops_admin/my-bid');
    expect(mine.body.auction.myRank).toBe(2);
    expect(mine.body.auction).not.toHaveProperty('bids');
    const cur = mine.body.bid.pricing.total;
    expect((await api('vendor_technova').post('/api/requirements/rq_laptops_admin/my-bid/decrement', { unitPrice: mine.body.bid.line.unitPrice - 10 })).status).toBe(400);
    const dec = await api('vendor_technova').post('/api/requirements/rq_laptops_admin/my-bid/decrement', { unitPrice: 97000 });
    expect(dec.status).toBe(200);
    expect(dec.body.pricing.total).toBeLessThan(cur);
    expect(dec.body.version).toBe(2);
    const after = await api('vendor_technova').get('/api/requirements/rq_laptops_admin/my-bid');
    expect(after.body.auction.myRank).toBe(1);
    // Buyer sees an anonymised live board, not vendor identities.
    const board = await api('procurement').get('/api/requirements/rq_laptops_admin/bids');
    expect(board.body.sealed).toBe(true);
    expect(board.body.auctionBoard[0].label).toBe('Bidder A');
    expect(JSON.stringify(board.body)).not.toMatch(/technova|himalayan/i);
  });
});

describe('organization management', () => {
  it('org admins manage members and budgets; others cannot', async () => {
    await loginAll('orgadmin', 'procurement');
    const reg = await request(app).post('/api/auth/register').send({ name: 'Staff', email: 'staff@example.com', phone: '+977 9800001111', password: 'secret123' });
    expect(reg.status).toBe(201);
    expect((await api('procurement').post('/api/orgs/me/members', { email: 'staff@example.com', roles: ['EVALUATION_COMMITTEE'] })).status).toBe(403);
    expect((await api('orgadmin').post('/api/orgs/me/members', { email: 'staff@example.com', roles: ['SUPER_ADMIN'] })).status).toBe(422);
    expect((await api('orgadmin').post('/api/orgs/me/members', { email: 'staff@example.com', roles: ['EVALUATION_COMMITTEE'] })).status).toBe(201);
    const u = (await store.list<User>('users', { where: [['email', '==', 'staff@example.com']] }))[0];
    expect(u.organizationId).toBe('org_kvc');
    expect(u.roles).toContain('EVALUATION_COMMITTEE');
    expect((await api('orgadmin').post('/api/orgs/me/departments', { name: 'Science Lab', budget: 500000 })).status).toBe(201);
  });
});

describe('payment verification', () => {
  it('refuses unverified gateway callbacks and only finance confirms bank transfers', async () => {
    await loginAll('customer', 'platformfinance');
    expect((await request(app).post('/api/payments/callback/esewa').send({ status: 'COMPLETE', amount: 100 })).status).toBe(404);
    await api('customer').put('/api/cart/items', { productId: 'p_dlp2423h', quantity: 1 });
    const o = (await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'BANK_TRANSFER', idempotencyKey: 'bank-123456' })).body.orders[0];
    expect(o.paymentStatus).toBe('PENDING');
    const pay = (await api('platformfinance').get('/api/payments?status=PENDING')).body.items.find((p: { targetId: string }) => p.targetId === o.id);
    expect((await api('customer').post(`/api/payments/${pay.id}/confirm`, { reference: 'BANK-1' })).status).toBe(403);
    expect((await api('platformfinance').post(`/api/payments/${pay.id}/confirm`, { reference: 'BANK-1' })).status).toBe(200);
    expect((await api('customer').get(`/api/orders/${o.id}`)).body.order.paymentStatus).toBe('PAID');
  });
});

describe('reports', () => {
  it('exports CSV and Excel', async () => {
    await login('superadmin');
    const csv = await api('superadmin').get('/api/reports/procurement?format=csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n')[0]).toContain('reference');
    const x = await api('superadmin').get('/api/reports/vendors?format=xlsx').buffer(true);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const summary = await api('superadmin').get('/api/reports/summary');
    expect(summary.body.marketplace.products).toBeGreaterThan(10);
  });
});
