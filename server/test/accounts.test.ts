// One account with many capabilities: becoming a seller, dashboard switching, capability and module switches,
// bulk negotiation through checkout, recommendations from real activity, and who may see what.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { approve, api, app, freshDb, hours, login, store } from './helpers';
import { clock } from '../src/lib/core';
import { migrate } from '../src/lib/migrate';
import { purgeDemand } from '../src/lib/recommend';
import { ROOT_FEATURE } from '../../shared/features';
import { BUYER_FEATURES, DEFAULT_ACCOUNT_CONTROL, effectivePermissions, SELLER_FEATURES, type AccountControl, type DemandStat } from '../../shared/accounts';
import type { Order, Product, User, Vendor } from '../../shared/types';
import type { BulkOffer } from '../../shared/bulk';

const PDF = Buffer.from('%PDF-1.4\n% test\n');
let tokens: Record<string, string> = {};
beforeEach(async () => {
  await freshDb();
  tokens = {};
  for (const k of ['superadmin', 'admin', 'customer', 'vendor_technova', 'vendor_himalayan', 'vendor_annapurna']) tokens[k] = await login(k);
});

const caps = async (key: string) => Object.fromEntries((await api(key).get('/api/me/account')).body.capabilities.map((c: { key: string; status: string }) => [c.key, c.status]));
const setControl = async (change: (c: AccountControl) => void) => {
  const c = structuredClone(DEFAULT_ACCOUNT_CONTROL);
  change(c);
  const res = await api('superadmin').put('/api/admin/account-control', c);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
};
const capability = (userId: string, cap: string, action = 'SUSPEND', by = 'admin') => api(by).post(`/api/admin/accounts/${userId}/capabilities`, { capability: cap, action, reason: action === 'SUSPEND' ? 'Policy breach under review' : '' });

const BUSINESS = {
  businessName: 'Sita Traders', ownerName: 'Sita Sharma', authorizedRepresentative: 'Sita Sharma', email: 'shop@example.com', phone: '9851234567', address: 'Baneshwor 10', province: 'Bagmati', district: 'Kathmandu',
  municipality: 'Kathmandu Metropolitan City', vendorType: 'RETAILER', registrationNumber: 'REG-SITA-1', categories: ['c_laptops'], serviceAreas: ['Kathmandu'],
};
async function apply(key = 'customer') {
  expect((await api(key).post('/api/vendors', BUSINESS)).status).toBe(201);
  const up = await request(app).post('/api/files').set('Authorization', `Bearer ${tokens[key]}`).attach('file', PDF, { filename: 'reg.pdf', contentType: 'application/pdf' });
  expect((await api(key).post('/api/vendors/me/documents', { type: 'Company registration', fileId: up.body.id })).status).toBe(201);
  expect((await api(key).post('/api/vendors/me/submit')).status).toBe(200);
  return (await store.get<User>('users', 'u_customer'))!.vendorId!;
}
/** A live product of TechNova with no options, with a published bulk deal. */
async function deal(extra: Record<string, unknown> = {}) {
  const p = (await store.list<Product>('products')).find((x) => x.vendorId === 'v_technova' && x.status === 'ACTIVE' && !x.variants.length && x.stock >= 20)!;
  const res = await api('vendor_technova').put(`/api/products/${p.id}/bulk-deal`, { active: true, minQty: 10, unitPrice: Math.round(p.price * 0.9), negotiable: true, ...extra });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Product & { bulkDeal: { unitPrice: number } };
}

describe('one account, from buyer to seller', () => {
  it('keeps the same account, orders and buyer access through every application status', async () => {
    const users = (await store.list<User>('users')).length;
    const before = (await api('customer').get('/api/me/account')).body;
    expect(before).toMatchObject({ application: { status: 'NOT_APPLIED' }, seller: { open: false } });
    expect((await api('customer').get('/api/me/seller/overview')).status).toBe(403);
    expect((await api('customer').put('/api/me/dashboard', { dashboard: 'seller' })).status).toBe(403);

    const vendorId = await apply();
    const status = async () => (await api('customer').get('/api/me/account')).body.application;
    expect((await status()).status).toBe('SUBMITTED');
    // Applied but not approved: still no seller functions.
    expect((await api('customer').get('/api/me/seller/overview')).status).toBe(403);
    const decide = (s: string, reason?: string) => api('admin').post(`/api/vendors/${vendorId}/status`, { status: s, reason });
    expect((await decide('UNDER_REVIEW')).status).toBe(200);
    expect((await status()).status).toBe('UNDER_REVIEW');
    await decide('DOCUMENTS_REQUESTED', 'Please add the PAN certificate');
    expect(await status()).toMatchObject({ status: 'ADDITIONAL_DOCUMENTS_REQUIRED', reason: 'Please add the PAN certificate' });
    expect((await api('customer').post('/api/vendors/me/submit')).status).toBe(200);
    expect((await decide('VERIFIED')).status).toBe(200);

    const after = (await api('customer').get('/api/me/account')).body;
    expect(after).toMatchObject({ application: { status: 'APPROVED' }, seller: { open: true } });
    expect(await caps('customer')).toMatchObject({ BUYER: 'ACTIVE', WHOLESALE_BUYER: 'ACTIVE', SELLER: 'ACTIVE' });
    // No second user was created, and buying still works with the same session.
    expect((await store.list<User>('users')).length).toBe(users);
    expect((await api('customer').put('/api/cart/items', { productId: 'p_dllat5450', quantity: 1 })).status).not.toBe(401);
    expect((await api('customer').get('/api/me/buyer/overview')).status).toBe(200);
  });

  it('takes a brand-new account from draft to the review queue, then lets it list a product and send a bid', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'Ram Supplier', email: 'ram@example.com', phone: '+977 9800002222', password: 'secret123', accountType: 'CUSTOMER' });
    await approve('ram@example.com');
    expect(reg.status).toBe(201);
    const auth = { Authorization: `Bearer ${reg.body.token}` };
    const as = (method: 'get' | 'post' | 'put', url: string) => request(app)[method](url).set(auth);
    const WAITING = '/api/vendors?status=SUBMITTED,UNDER_REVIEW,DOCUMENTS_REQUESTED';

    const created = await as('post', '/api/vendors').send({ ...BUSINESS, registrationNumber: 'REG-RAM-1', categories: ['c_furniture', 'c_laptops'] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const vendorId = created.body.id as string;
    const up = await as('post', '/api/files').attach('file', PDF, { filename: 'reg.pdf', contentType: 'application/pdf' });
    expect((await as('post', '/api/vendors/me/documents').send({ type: 'Company registration', fileId: up.body.id })).status).toBe(201);

    // Saved but not sent: the reviewer sees it only as a draft, and why it is stuck.
    const early = await as('post', '/api/vendors/me/submit');
    expect(early.status).toBe(400);
    expect(early.body.error ?? early.body.message).toMatch(/verify your email/i);
    expect((await api('admin').get(WAITING)).body.items.some((v: Vendor) => v.id === vendorId)).toBe(false);
    const drafts = (await api('admin').get('/api/vendors?status=DRAFT')).body.items as (Vendor & { ownerEmailVerified: boolean })[];
    expect(drafts.find((v) => v.id === vendorId)).toMatchObject({ ownerEmailVerified: false });

    const token = new URL(reg.body.devVerificationLink).searchParams.get('token');
    expect((await request(app).post('/api/auth/verify-email').send({ token })).status).toBe(200);
    expect((await as('post', '/api/vendors/me/submit')).status).toBe(200);
    expect((await api('admin').get(WAITING)).body.items.some((v: Vendor) => v.id === vendorId)).toBe(true);

    // Before approval: no products and no bids.
    const product = { name: 'Ergonomic mesh chair', sku: 'RAM-CHAIR-1', categoryId: 'c_furniture', price: 18000, stock: 40 };
    expect((await as('post', '/api/products').send(product)).status).toBe(403);
    expect((await api('admin').post(`/api/vendors/${vendorId}/status`, { status: 'VERIFIED' })).status).toBe(200);

    // After approval, the same login lists a product and quotes on a purchase requirement.
    const listed = await as('post', '/api/products').send(product);
    expect(listed.status, JSON.stringify(listed.body)).toBe(201);
    expect((await as('get', '/api/products?mine=1')).body.items.map((p: Product) => p.id)).toContain(listed.body.id);
    const opp = (await as('get', '/api/opportunities')).body as { id: string; eligible: boolean }[];
    expect((Array.isArray(opp) ? opp : (opp as unknown as { items: typeof opp }).items).find((o) => o.id === 'rq_office_kit')).toMatchObject({ eligible: true });
    const lines = [
      { itemId: 'item1', productOffered: 'Mesh chair', brand: 'Godrej', model: 'M1', compliance: 'FULL', quantity: 20, availableStock: 50, unitPrice: 16000 },
      { itemId: 'item2', productOffered: 'Desk 1.6m', brand: 'Godrej', model: 'D160', compliance: 'FULL', quantity: 10, availableStock: 12, unitPrice: 29000 },
      { itemId: 'item3', productOffered: 'A4 paper', brand: 'Deli', model: '80gsm', compliance: 'FULL', quantity: 40, availableStock: 300, unitPrice: 3200 },
    ];
    const bid = await as('put', '/api/requirements/rq_office_kit/my-bid').send({ discount: 0, taxPercent: 13, shipping: 0, additionalCosts: 0, warrantyMonths: 24, deliveryDays: 10, paymentTerms: '30 days', validityDays: 60, documents: [], lines, submit: true });
    expect(bid.status, JSON.stringify(bid.body)).toBeLessThan(300);
    expect(bid.body.status).toBe('SUBMITTED');
    // Buying still works for the same account.
    expect((await as('get', '/api/me/buyer/overview')).status).toBe(200);
    expect((await as('get', '/api/me/account')).body).toMatchObject({ seller: { open: true } });
  });

  it('switches dashboards in the same session and remembers the choice', async () => {
    const a = api('vendor_technova');
    expect((await a.put('/api/me/dashboard', { dashboard: 'seller' })).status).toBe(200);
    expect((await a.get('/api/me/account')).body.dashboard).toBe('seller');
    expect((await a.get('/api/me/buyer/overview')).status).toBe(200);
    expect((await a.get('/api/me/seller/overview')).status).toBe(200);
    expect((await a.put('/api/me/dashboard', { dashboard: 'buyer' })).status).toBe(200);
    expect((await a.get('/api/me/account')).body.dashboard).toBe('buyer');
    // Signing in again lands on the remembered dashboard.
    await login('vendor_technova');
    expect((await a.get('/api/me/account')).body.dashboard).toBe('buyer');
    expect((await request(app).get('/api/me/account')).status).toBe(401);
  });

  it('gives older seller accounts buyer access once, without changing anything else', async () => {
    const u = (await store.get<User>('users', 'u_vendor_technova'))!;
    await store.update<User>('users', u.id, { roles: ['VENDOR'] });
    await migrate();
    expect((await store.get<User>('users', u.id))!.roles.sort()).toEqual(['CUSTOMER', 'VENDOR']);
    await migrate();
    expect((await store.get<User>('users', u.id))!.roles).toHaveLength(2);
    expect((await store.get<User>('users', u.id))!.vendorId).toBe(u.vendorId);
  });

  it('shows each seller only their own records', async () => {
    const mine = (await api('vendor_technova').get('/api/me/seller/analytics?days=90')).body;
    const ids = new Set((await store.list<Product>('products')).filter((p) => p.vendorId === 'v_technova').map((p) => p.id));
    expect(mine.products.length).toBe(ids.size);
    expect(mine.products.every((p: { id: string }) => ids.has(p.id))).toBe(true);
    const p = await deal();
    const other = api('vendor_himalayan');
    expect((await other.put(`/api/products/${p.id}/bulk-deal`, { active: false, minQty: 10, unitPrice: 1, negotiable: true })).status).toBe(404);
    expect((await other.patch(`/api/products/${p.id}/discount`, { discountPercent: 90 })).status).toBeGreaterThanOrEqual(403);
    const offer = (await api('customer').post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: 10 })).body;
    expect((await other.post(`/api/bulk/offers/${offer.id}/reply`, { action: 'ACCEPT' })).status).toBe(404);
    expect((await other.get('/api/bulk/offers?side=seller')).body.total).toBe(0);
    expect((await api('customer').get('/api/bulk/offers?side=seller')).status).toBe(403);
  });
});

describe('admin: capabilities, modules and dashboard features', () => {
  it('suspends one capability without touching the others or any record', async () => {
    const orders = (await store.list<Order>('orders')).length;
    const products = (await store.list<Product>('products')).length;
    expect((await api('customer').post('/api/admin/accounts/u_vendor_technova/capabilities', { capability: 'SELLER', action: 'SUSPEND', reason: 'no right' })).status).toBe(403);
    expect((await api('admin').post('/api/admin/accounts/u_vendor_technova/capabilities', { capability: 'SELLER', action: 'SUSPEND', reason: '' })).status).toBe(422);

    expect((await capability('u_vendor_technova', 'SELLER')).status).toBe(200);
    expect((await store.get<Vendor>('vendors', 'v_technova'))!.status).toBe('SUSPENDED');
    expect(await caps('vendor_technova')).toMatchObject({ SELLER: 'SUSPENDED', BUYER: 'ACTIVE' });
    // The dashboard stays open for existing orders, but nothing new can be published.
    expect((await api('vendor_technova').get('/api/me/seller/overview')).status).toBe(200);
    expect((await api('vendor_technova').get('/api/orders?scope=vendor')).status).toBe(200);
    const p = (await store.list<Product>('products')).find((x) => x.vendorId === 'v_technova' && x.status === 'ACTIVE')!;
    expect((await api('vendor_technova').put(`/api/products/${p.id}/bulk-deal`, { active: true, minQty: 2, unitPrice: 10, negotiable: true })).status).toBe(403);
    expect((await store.list<Order>('orders')).length).toBe(orders);
    expect((await store.list<Product>('products')).length).toBe(products);

    expect((await capability('u_vendor_technova', 'SELLER', 'RESTORE')).status).toBe(200);
    expect(await caps('vendor_technova')).toMatchObject({ SELLER: 'ACTIVE' });
  });

  it('blocks buying only, and protects administrators', async () => {
    expect((await capability('u_customer', 'WHOLESALE_BUYER')).status).toBe(200);
    const p = await deal();
    expect((await api('customer').post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: 10 })).status).toBe(403);
    expect((await api('customer').put('/api/cart/items', { productId: p.id, quantity: 1 })).status).toBe(200);
    expect((await capability('u_superadmin', 'BUYER')).status).toBe(403);
    expect((await capability('u_admin', 'BUYER')).status).toBe(400);
  });

  it('enforces module and role switches on the API, and leaves admins access', async () => {
    const p = await deal();
    expect((await api('admin').put('/api/admin/account-control', DEFAULT_ACCOUNT_CONTROL)).status).toBe(403);
    await setControl((c) => { c.modules.BULK_DEALS.enabled = false; });
    expect((await request(app).get('/api/bulk-deals')).body).toMatchObject({ enabled: false, total: 0 });
    expect((await api('customer').post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: 10 })).status).toBe(403);
    await setControl((c) => { c.modules.SHOPPING.blockedRoles = ['CUSTOMER']; });
    expect((await api('customer').put('/api/cart/items', { productId: p.id, quantity: 1 })).status).toBe(403);
    await setControl(() => undefined);
    expect((await api('customer').put('/api/cart/items', { productId: p.id, quantity: 1 })).status).toBe(200);
    expect(effectivePermissions({ roles: ['SUPER_ADMIN'] }, { SHOPPING: { enabled: false, blockedRoles: [] } }).has('shop:buy')).toBe(effectivePermissions({ roles: ['SUPER_ADMIN'] }).has('shop:buy'));
  });

  it('switches dashboard sections and recommendations, but never the locked ones', async () => {
    await setControl((c) => { c.buyerOff = ['wishlist']; c.sellerOff = ['analytics']; c.recommendations.buyer = false; c.recommendations.seller = false; });
    expect((await api('customer').get('/api/me/account')).body).toMatchObject({ buyerOff: ['wishlist', 'constructionMarket', 'construction'], sellerOff: ['analytics', 'construction'], recommendations: { buyer: false, seller: false } });
    expect((await api('customer').get('/api/me/recommendations/buyer')).body).toMatchObject({ enabled: false, sections: [] });
    expect((await api('vendor_technova').get('/api/me/recommendations/seller')).body).toMatchObject({ enabled: false, sections: [] });
    expect((await api('superadmin').put('/api/admin/account-control', { ...DEFAULT_ACCOUNT_CONTROL, buyerOff: ['orders'] })).status).toBe(422);
    // Menu items never repeat a key or a page.
    for (const list of [BUYER_FEATURES, SELLER_FEATURES]) { expect(new Set(list.map((f) => f.key)).size).toBe(list.length); expect(new Set(list.map((f) => f.to)).size).toBe(list.length); }
  });

  it('lists accounts, applications and history for admins only', async () => {
    for (const url of ['/api/admin/accounts', '/api/admin/applications', '/api/admin/accounts/u_customer', '/api/admin/account-control']) expect((await api('customer').get(url)).status, url).toBe(403);
    const apps = (await api('admin').get('/api/admin/applications')).body;
    expect(apps.sellers.some((s: { status: string }) => s.status === 'SUBMITTED')).toBe(true);
    await capability('u_customer', 'CONSTRUCTION_CUSTOMER');
    const d = (await api('admin').get('/api/admin/accounts/u_customer')).body;
    expect(d.activity.some((a: { action: string }) => a.action === 'capability.suspend')).toBe(true);
    expect(JSON.stringify(d)).not.toContain('passwordHash');
    expect((await api('admin').get('/api/admin/accounts?filter=SUSPENDED')).body.items.map((u: User) => u.id)).toContain('u_customer');
  });
});

describe('bulk deals and negotiation', () => {
  it('negotiates, then orders the agreed price through normal checkout', async () => {
    const p = await deal();
    const list = p.bulkDeal.unitPrice;
    const buyer = api('customer'), seller = api('vendor_technova');
    expect((await request(app).get('/api/bulk-deals')).body.items.map((x: Product) => x.id)).toContain(p.id);
    expect((await buyer.post('/api/bulk/offers', { productId: p.id, quantity: 5, unitPrice: list })).status).toBe(400);
    expect((await seller.post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: 10 })).status).toBe(400);

    const offer = (await buyer.post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: list - 200 })).body as BulkOffer;
    expect(offer.status).toBe('PENDING');
    expect((await buyer.post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: list - 100 })).status).toBe(409);
    // Only the side whose turn it is can answer, and nothing can be ordered yet.
    expect((await buyer.post(`/api/bulk/offers/${offer.id}/reply`, { action: 'ACCEPT' })).status).toBe(409);
    expect((await buyer.post(`/api/bulk/offers/${offer.id}/cart`)).status).toBe(409);
    expect((await seller.post(`/api/bulk/offers/${offer.id}/reply`, { action: 'COUNTER', unitPrice: list - 100, quantity: 12 })).body.status).toBe('COUNTERED');
    expect((await seller.get('/api/bulk/offers?side=seller&status=NEGOTIATING')).body.total).toBe(1);
    const agreed = (await buyer.post(`/api/bulk/offers/${offer.id}/reply`, { action: 'ACCEPT' })).body;
    expect(agreed).toMatchObject({ status: 'ACCEPTED', unitPrice: list - 100, quantity: 12 });

    expect((await buyer.post(`/api/bulk/offers/${offer.id}/cart`)).status).toBe(200);
    const line = (await buyer.get('/api/cart')).body.items.find((i: { bulkOfferId?: string }) => i.bulkOfferId === offer.id);
    expect(line).toMatchObject({ unitPrice: list - 100, quantity: 12, discountPercent: 0 });
    const stock = (await store.get<Product>('products', p.id))!.stock;
    const out = await buyer.post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'PICKUP', paymentMethod: 'COD', idempotencyKey: 'bulk-order-1' });
    expect(out.status, JSON.stringify(out.body)).toBe(201);
    const item = out.body.orders.flatMap((o: Order) => o.items).find((i: { productId: string }) => i.productId === p.id);
    expect(item).toMatchObject({ unitPrice: list - 100, quantity: 12 });
    expect((await store.get<Product>('products', p.id))!.stock).toBe(stock - 12);
    const done = (await store.get<BulkOffer>('bulkOffers', offer.id))!;
    expect(done.status).toBe('ORDERED');
    expect(done.orderId).toBeTruthy();
    expect((await buyer.post(`/api/bulk/offers/${offer.id}/cart`)).status).toBe(409);
    expect((await seller.get('/api/me/seller/overview')).body.stats.acceptedBids).toBe(1);
  });

  it('agrees at once at the published price, expires on time, and refuses forged bulk prices', async () => {
    const p = await deal();
    const buyer = api('customer');
    const offer = (await buyer.post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: p.price * 2 })).body as BulkOffer;
    expect(offer).toMatchObject({ status: 'ACCEPTED', unitPrice: p.bulkDeal.unitPrice });
    await buyer.post(`/api/bulk/offers/${offer.id}/cart`);
    clock.advance(8 * 86400_000);
    await login('customer');
    expect((await buyer.get('/api/bulk/offers?side=buyer')).body.items[0].status).toBe('EXPIRED');
    const line = (await buyer.get('/api/cart')).body.items.find((i: { bulkOfferId?: string }) => i.bulkOfferId === offer.id);
    expect(line.problem).toBeTruthy();
    expect((await buyer.post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'PICKUP', paymentMethod: 'COD', idempotencyKey: 'bulk-order-2' })).status).toBeGreaterThanOrEqual(400);
    clock.reset();
    // A shopper cannot attach an offer (and its price) to a cart line themselves.
    await login('customer');
    const forged = await buyer.put('/api/cart/items', { productId: p.id, quantity: 50, bulkOfferId: offer.id });
    const lines = (await buyer.get('/api/cart')).body.items.filter((i: { bulkOfferId?: string }) => i.bulkOfferId === offer.id);
    expect(forged.status >= 400 || lines.every((i: { quantity: number }) => i.quantity === 10)).toBe(true);
  });

  it('respects fixed prices and end dates', async () => {
    const p = await deal({ negotiable: false });
    expect((await api('customer').post('/api/bulk/offers', { productId: p.id, quantity: 10, unitPrice: 5 })).status).toBe(400);
    expect((await api('vendor_technova').put(`/api/products/${p.id}/bulk-deal`, { active: true, minQty: 10, unitPrice: 5, negotiable: true, endsAt: hours(-1) })).status).toBe(400);
    expect((await api('vendor_technova').put(`/api/products/${p.id}/bulk-deal`, { active: true, minQty: 10, unitPrice: p.price + 1, negotiable: true })).status).toBe(400);
  });
});

describe('recommendations and privacy', () => {
  it('recommends from real activity, explains why, and forgets on request', async () => {
    const p = (await store.list<Product>('products')).find((x) => x.vendorId === 'v_technova' && x.status === 'ACTIVE' && x.stock > 0)!;
    const me = api('customer');
    expect((await me.post('/api/me/activity', { type: 'VIEW', productId: p.id })).body.recorded).toBe(true);
    await me.post('/api/me/activity', { type: 'SEARCH', q: 'laptop' });
    const recs = (await me.get('/api/me/recommendations/buyer')).body;
    const recent = recs.sections.find((s: { key: string }) => s.key === 'recentlyViewed');
    expect(recent.products[0].id).toBe(p.id);
    expect(recs.sections.every((s: { reason: string }) => s.reason.length > 0)).toBe(true);
    expect((await api('vendor_himalayan').get('/api/me/history')).body).toEqual([]);

    expect((await me.delete('/api/me/history')).status).toBe(200);
    expect((await me.get('/api/me/history')).body).toEqual([]);

    await me.post('/api/me/activity', { type: 'VIEW', productId: p.id });
    const prefs = { personalization: false, useLocation: false, favouriteCategoryIds: [], hiddenCategoryIds: [] };
    expect((await me.put('/api/me/preferences', prefs)).status).toBe(200);
    expect(await store.get('userActivity', 'u_customer')).toBeNull();
    expect((await me.post('/api/me/activity', { type: 'VIEW', productId: p.id })).body.recorded).toBe(false);
    expect((await me.get('/api/me/recommendations/buyer')).body.personal).toBe(false);
  });

  it('hides categories the shopper or the admin excluded, and needs consent for nearby vendors', async () => {
    const me = api('customer');
    const keys = async () => (await me.get('/api/me/recommendations/buyer?limit=24')).body.sections as { key: string; products?: Product[] }[];
    const offers = (await keys()).find((s) => s.key === 'offers')!;
    const cat = offers.products![0].categoryId;
    expect((await keys()).some((s) => s.key === 'nearbyVendors')).toBe(false);
    const prefs = { personalization: true, useLocation: true, district: 'Kathmandu', favouriteCategoryIds: [], hiddenCategoryIds: [cat] };
    await me.put('/api/me/preferences', prefs);
    const after = await keys();
    expect(after.flatMap((s) => s.products ?? []).some((p) => p.categoryId === cat)).toBe(false);
    expect(after.some((s) => s.key === 'nearbyVendors')).toBe(true);
    await me.put('/api/me/preferences', { ...prefs, hiddenCategoryIds: [] });
    const c = (await request(app).get('/api/categories')).body.find((x: { id: string }) => x.id === cat);
    expect((await api('admin').put(`/api/categories/${cat}`, { name: c.name, parentId: c.parentId, recommendToBuyers: false })).status).toBe(200);
    expect((await keys()).flatMap((s) => s.products ?? []).some((p) => p.categoryId === cat)).toBe(false);
  });

  it('shows sellers demand only above the minimum, without naming anyone, and deletes old counters', async () => {
    const p = (await store.list<Product>('products')).find((x) => x.vendorId === 'v_technova' && x.status === 'ACTIVE' && x.stock > 0)!;
    const views = async () => (await api('vendor_technova').get('/api/me/seller/analytics?days=30')).body.products.find((x: { id: string }) => x.id === p.id).views;
    for (const k of ['customer', 'vendor_himalayan']) await api(k).post('/api/me/activity', { type: 'VIEW', productId: p.id });
    await api('customer').post('/api/me/activity', { type: 'VIEW', productId: p.id }); // same person, same day: counted once
    expect(await views()).toBeNull();
    await api('vendor_annapurna').post('/api/me/activity', { type: 'VIEW', productId: p.id });
    expect(await views()).toBe(3);
    const stats = await store.list<DemandStat>('demandStats');
    expect(JSON.stringify(stats)).not.toContain('u_customer');
    // A seller's own visits are not demand.
    await api('vendor_technova').post('/api/me/activity', { type: 'VIEW', productId: p.id });
    expect(await views()).toBe(3);
    const tips = (await api('vendor_technova').get('/api/me/recommendations/seller')).body;
    expect(tips.sections.flatMap((s: { tips: { basis: string }[] }) => s.tips).every((t: { basis: string }) => t.basis.length > 0)).toBe(true);
    clock.advance(91 * 86400_000);
    await purgeDemand();
    expect(await store.list('demandStats')).toEqual([]);
    clock.reset();
  });

  it('keeps the seller engine away from buyers and unapproved sellers', async () => {
    expect((await api('customer').get('/api/me/recommendations/seller')).status).toBe(403);
    expect((await api('vendor_annapurna').get('/api/me/recommendations/seller')).status).toBe(403);
    expect((await api('customer').get('/api/me/messages?side=seller')).status).toBe(403);
  });
});

describe('both sides in one account', () => {
  it('does not let a seller quote on their own construction requirement', async () => {
    for (const k of [ROOT_FEATURE, 'construction.requirementPosting', 'construction.anonymousBidding', 'construction.vendorBidding']) await api('superadmin').put(`/api/admin/features/${k}`, { enabled: true, visibility: 'EVERYONE', roles: [], activateAt: null, deactivateAt: null, config: {} });
    await api('vendor_technova').put('/api/construction/vendor/profile', { services: ['MATERIALS'], serviceDistricts: ['Kathmandu'], headline: 'Reliable construction supplier', experienceYears: 8 });
    await api('admin').post('/api/admin/construction/vendors/v_technova/verification', { verification: 'VERIFIED' });
    expect((await api('vendor_technova').get('/api/me/account')).body).toMatchObject({ buyerOff: [], sellerOff: [] }); // back in the menus once the module is on
    const post = (key: string) => api(key).post('/api/construction/requirements', {
      needType: 'MATERIALS', title: 'Cement for a small house', category: 'Cement', description: 'Need OPC cement delivered to the site in two lots.', quantity: 300, unit: 'bags', requiredDate: hours(480).slice(0, 10),
      location: { province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', ward: 10 }, siteAddress: 'House 42, Baneshwor', needsDelivery: false, contactName: 'Owner', phone: '9841234567', preferredContact: 'PHONE', attachmentFileIds: [],
    });
    const quote = { offering: 'OPC cement', unitPrice: 800, quantity: 300, unit: 'bags', deliveryCharge: 0, labourCharge: 0, additionalCosts: 0, completionTime: '3 days', conditions: '', validUntil: hours(240) };
    const own = await post('vendor_technova');
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    expect((await api('vendor_technova').post(`/api/construction/requirements/${own.body.id}/quotes`, quote)).status).toBeGreaterThanOrEqual(400);
    const other = (await post('customer')).body;
    expect((await api('vendor_technova').get('/api/construction/vendor/requirements')).body.items.map((x: { id: string }) => x.id)).toEqual([other.id]);
    const sent = await api('vendor_technova').post(`/api/construction/requirements/${other.id}/quotes`, quote);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect((await api('vendor_technova').get('/api/me/seller/construction-quotes')).body).toMatchObject([{ ref: other.ref, status: 'SUBMITTED' }]);
    const received = (await api('customer').get('/api/me/quotations')).body;
    expect(received).toHaveLength(1);
    expect(JSON.stringify(received)).not.toContain('98510000'); // vendor phone stays private until the reveal
    // Suspending construction quoting keeps the quotation.
    expect((await capability('u_vendor_technova', 'CONSTRUCTION_VENDOR')).status).toBe(200);
    expect((await api('customer').get('/api/me/quotations')).body).toHaveLength(1);
    expect((await post('customer')).status).toBe(201);
  });

  it('filters orders by several statuses and stock by the seller\'s own limit', async () => {
    const all = (await api('vendor_technova').get('/api/orders?scope=vendor&pageSize=100')).body.items as Order[];
    const want = ['PENDING', 'DELIVERED'];
    expect((await api('vendor_technova').get(`/api/orders?scope=vendor&pageSize=100&status=${want.join(',')}`)).body.total).toBe(all.filter((o) => want.includes(o.status)).length);
    expect((await api('vendor_technova').patch('/api/vendors/me/settings', { lowStockAt: 100000 })).status).toBe(200);
    const low = (await api('vendor_technova').get('/api/products?mine=1&stock=low&pageSize=100')).body;
    expect(low.total).toBe((await api('vendor_technova').get('/api/me/seller/overview')).body.stats.lowStockProducts);
    expect(low.total).toBeGreaterThan(0);
  });
});
