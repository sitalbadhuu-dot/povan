// Who gets in: new accounts wait for an admin, and only approved members reach anything but the sign-in pages.
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { config } from '../src/config';
import { userForFirebase } from '../src/auth/auth';
import type { HomeView, PublicSupplier } from '../../shared/promotions';
import type { CardProduct, Notification, Product, User } from '../../shared/types';

beforeEach(async () => { await freshDb(); config.membersOnly = true; });
afterAll(() => { config.membersOnly = false; });

const NEW = { name: 'Gita Rai', email: 'gita@example.com', phone: '9800001111', password: 'secret123', accountType: 'CUSTOMER' };
const signUp = async (over: object = {}) => {
  const res = await request(app).post('/api/auth/register').send({ ...NEW, ...over }).expect(201);
  const as = (method: 'get' | 'post' | 'put' | 'patch', url: string, body?: object) => request(app)[method](url).set('Authorization', `Bearer ${res.body.token}`).send(body);
  return { id: res.body.user.id as string, user: res.body.user as User, link: res.body.devVerificationLink as string, as };
};
const verify = async (link: string) => (await request(app).post('/api/auth/verify-email').send({ token: new URL(link).searchParams.get('token') })).body.user as User;
const decide = (who: string, id: string, status: string, reason?: string) => api(who).post(`/api/admin/users/${id}/status`, { status, reason });

describe('approval of new accounts', () => {
  it('keeps a new account out until the email is verified or an admin approves it, without signing in again', async () => {
    await loginAll('admin', 'superadmin', 'customer');
    const p = await signUp();
    expect(p.user.status).toBe('PENDING');
    for (const url of ['/api/products', '/api/categories', '/api/cart', '/api/me/account', '/api/notifications', '/api/home', '/api/vendors/directory', '/api/auth/me/addresses']) expect((await p.as('get', url)).status, url).toBe(403);
    expect((await p.as('put', '/api/cart/items', { productId: 'p_dllat5450', quantity: 1 })).status).toBe(403);
    expect((await p.as('post', '/api/auth/me/wishlist/p_dllat5450')).status).toBe(403);
    // Signing in again changes nothing, but the person can see where things stand and verify the email.
    expect((await request(app).post('/api/auth/login').send(NEW)).body.user.status).toBe('PENDING');
    expect((await p.as('get', '/api/auth/me')).body.user.status).toBe('PENDING');

    // Every admin is told, and the request is first in the list.
    for (const who of ['admin', 'superadmin']) {
      const inbox = (await api(who).get('/api/notifications')).body.items as Notification[];
      expect(inbox.find((n) => n.event === 'user.pending')?.link).toBe('/admin/users?status=PENDING');
    }
    const waiting = (await api('admin').get('/api/admin/users?status=PENDING')).body;
    expect([waiting.waiting, waiting.items.map((u: User) => u.id)]).toEqual([1, [p.id]]);
    expect((await api('admin').get('/api/admin/users')).body.items[0].id).toBe(p.id);

    expect((await decide('customer', p.id, 'ACTIVE')).status).toBe(403);
    expect((await p.as('post', `/api/admin/users/${p.id}/status`, { status: 'ACTIVE' })).status).toBe(403);
    expect((await decide('admin', p.id, 'ACTIVE')).status).toBe(200);
    expect((await p.as('get', '/api/products')).status).toBe(200);
    expect((await p.as('get', '/api/notifications')).body.items[0].event).toBe('user.approved');
    expect((await decide('superadmin', p.id, 'ACTIVE')).status).toBe(409); // a second admin acting on an old list
  });

  it('turns a sign-up down with a reason, and can still approve it later', async () => {
    await loginAll('admin');
    const p = await signUp();
    expect((await decide('admin', p.id, 'SUSPENDED')).status).toBe(409);
    expect((await decide('admin', p.id, 'REJECTED', 'We do not know this business.')).status).toBe(200);
    expect((await p.as('get', '/api/auth/me')).body.user).toMatchObject({ status: 'REJECTED', statusReason: 'We do not know this business.' });
    expect((await p.as('get', '/api/products')).status).toBe(403);
    expect((await decide('admin', p.id, 'ACTIVE')).status).toBe(200);
    expect((await p.as('get', '/api/products')).status).toBe(200);
    expect((await store.get<User>('users', p.id))?.statusReason).toBe('');
    // An approved member is suspended, not turned down, and is signed out.
    expect((await decide('admin', p.id, 'REJECTED', 'Too late')).status).toBe(409);
    expect((await decide('admin', p.id, 'SUSPENDED', 'Misuse')).status).toBe(200);
    expect((await p.as('get', '/api/auth/me')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send(NEW)).status).toBe(403);
  });

  it('lets an admin set roles before approving, and nobody can pick their own status', async () => {
    await loginAll('admin');
    const p = await signUp({ status: 'ACTIVE', roles: ['SUPER_ADMIN'] });
    expect([p.user.status, p.user.roles]).toEqual(['PENDING', ['CUSTOMER']]);
    await p.as('patch', '/api/auth/me', { name: 'Gita Rai', phone: '9800001111', status: 'ACTIVE' });
    expect((await store.get<User>('users', p.id))?.status).toBe('PENDING');
    expect((await api('admin').patch(`/api/admin/users/${p.id}/roles`, { roles: ['CUSTOMER', 'SUPPORT_STAFF'] })).status).toBe(200);
    expect((await p.as('get', '/api/auth/me')).body.user.roles).toContain('SUPPORT_STAFF'); // still on the waiting page
    expect((await p.as('get', '/api/tickets')).status).toBe(403);
  });

  it('lets a waiting account with a verified email shop and post requirements, but not sell', async () => {
    await loginAll('admin');
    const p = await signUp({ accountType: 'VENDOR' });
    expect((await verify(p.link)).status).toBe('PENDING');
    for (const url of ['/api/products', '/api/cart', '/api/orders', '/api/notifications', '/api/tickets', '/api/requirements', '/api/me/buyer/overview']) expect((await p.as('get', url)).status, url).toBe(200);
    expect((await p.as('put', '/api/cart/items', { productId: 'p_hpm404dn', quantity: 1 })).status).toBe(200);
    expect((await p.as('post', '/api/auth/me/wishlist/p_hpm404dn')).body.user.wishlist).toEqual(['p_hpm404dn']);
    const { permissions } = (await p.as('get', '/api/me/account')).body;
    expect(permissions).toEqual(expect.arrayContaining(['shop:buy', 'requirement:create', 'requirement:publish']));
    for (const no of ['product:manage_own', 'vendor:bid', 'vendor:register', 'org:create']) expect(permissions).not.toContain(no);
    expect((await p.as('post', '/api/vendors', {})).body.error).toMatch(/once an admin has approved/);
    expect((await p.as('post', '/api/orgs', {})).status).toBe(403);
    expect((await p.as('post', '/api/products', {})).status).toBe(403);
    // Turned down: everything closes at once. Approved: the seller role from the sign-up counts.
    await decide('admin', p.id, 'REJECTED', 'Unknown business');
    expect((await p.as('get', '/api/cart')).status).toBe(403);
    await decide('admin', p.id, 'ACTIVE');
    expect((await p.as('get', '/api/me/account')).body.permissions).toEqual(expect.arrayContaining(['product:manage_own', 'vendor:register']));
  });

  it('gives a waiting account no more than a customer, whatever an admin already prepared for it', async () => {
    await loginAll('admin', 'superadmin');
    const p = await signUp();
    await verify(p.link);
    const vendor = (await store.list<{ id: string }>('vendors'))[0];
    await store.update<User>('users', p.id, { roles: ['CUSTOMER', 'ADMIN', 'VENDOR_STAFF'], vendorId: vendor.id });
    for (const url of ['/api/admin/users', '/api/admin/audit-logs', '/api/orders?scope=vendor', '/api/me/seller/overview']) expect((await p.as('get', url)).status, url).toBe(403);
    expect((await p.as('post', `/api/admin/users/${p.id}/status`, { status: 'ACTIVE' })).status).toBe(403);
    // Using the account does not take away what was prepared.
    await p.as('post', '/api/auth/me/wishlist/p_hpm404dn');
    expect(await store.get<User>('users', p.id)).toMatchObject({ roles: ['CUSTOMER', 'ADMIN', 'VENDOR_STAFF'], vendorId: vendor.id });
    await decide('superadmin', p.id, 'ACTIVE');
    expect((await p.as('get', '/api/admin/users')).status).toBe(200);
  });

  it('lets an approved account work before its email is verified', async () => {
    await loginAll('admin');
    const p = await signUp();
    await decide('admin', p.id, 'ACTIVE');
    const in3days = new Date(Date.now() + 72 * 3600_000).toISOString();
    const made = await p.as('post', '/api/requirements', {
      title: 'Ten office chairs', categoryId: 'c_furniture', description: 'Ergonomic chairs for a new office.', specifications: [], quantity: 10, unit: 'pcs', estimatedUnitPrice: 9000, budgetType: 'ESTIMATED',
      deliveryLocation: 'Kathmandu', deliveryDeadline: new Date(Date.now() + 30 * 864e5).toISOString(), bidDeadline: in3days, bidOpeningAt: in3days, method: 'RFP', visibility: 'CATEGORY', requiredDocuments: [],
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.method).toBe('RFP');
    expect((await p.as('post', `/api/requirements/${made.body.id}/submit`)).status).toBe(200);
    expect((await p.as('get', '/api/auth/me')).body.user.emailVerified).toBe(false); // the dashboard asks for it
  });

  it('makes a first Google sign-in wait too, and tells admins once', async () => {
    const who = { uid: 'g1', email: 'g@example.com', email_verified: true, name: 'G' };
    const made = await Promise.all([1, 2, 3].map(() => userForFirebase(who)));
    expect(made.map((u) => u.status)).toEqual(['PENDING', 'PENDING', 'PENDING']);
    const told = (await store.list<Notification>('notifications')).filter((n) => n.event === 'user.pending');
    expect(new Set(told.map((n) => n.userId)).size).toBe(told.length);
  });
});

describe('members-only site', () => {
  it('shows visitors only the homepage and what the sign-in pages need', async () => {
    for (const url of ['/api/products', '/api/products?ids=p_dllat5450', '/api/products/p_dllat5450', '/api/brands', '/api/cart', '/api/features', '/api/construction/nav', '/api/public/requirements', '/api/stores/technova', '/api/bulk-deals', '/api/search/suggest?q=lap', '/api/auth/me']) expect((await request(app).get(url)).status, url).toBe(401);
    for (const url of ['/api/cart/items', '/api/auth/me/wishlist', '/api/auth/me/wishlist/p_dllat5450', '/api/home', '/api/categories']) expect((await request(app).post(url).send({ ids: [] })).status, url).toBe(401);
    for (const url of ['/api/health', '/api/home', '/api/home/products', '/api/home/suppliers', '/api/categories', '/api/promotions/live?placement=FOOTER', '/api/campaigns/active']) expect((await request(app).get(url)).status, url).toBe(200);
    expect((await request(app).get('/api/auth/config')).body.membersOnly).toBe(true);
    // Uploaded pictures are loaded without a sign-in; anything private stays hidden.
    expect((await request(app).get('/api/files/none')).status).toBe(404);
    config.membersOnly = false;
    expect((await request(app).get('/api/products')).status).toBe(200);
  });
  it('puts nothing on the public homepage beyond what a product card shows', async () => {
    const CARD = ['id', 'name', 'nameNe', 'slug', 'images', 'categoryId', 'manufacturer', 'price', 'discountPercent', 'priceTiers', 'minOrderQty', 'stock', 'rating', 'ratingCount', 'bulkDeal', 'vendorName'];
    const home = (await request(app).get('/api/home')).body as HomeView;
    const shown = home.sections.flatMap((s) => [...(s.products ?? []), ...(s.promos ?? []).flatMap((p) => p.product ?? [])]);
    const top = (await request(app).get('/api/home/products')).body as CardProduct[];
    expect(shown.length).toBeGreaterThan(0);
    expect(top).toHaveLength(3);
    for (const p of [...shown, ...top]) expect(Object.keys(p).filter((k) => !CARD.includes(k))).toEqual([]);
    const suppliers = (await request(app).get('/api/home/suppliers')).body as PublicSupplier[];
    expect(suppliers.map((s) => s.name)).toContain('Everest Office Supplies');
    expect(suppliers.map((s) => s.name)).not.toContain('Annapurna Electronics'); // not verified yet
    for (const s of suppliers) expect(Object.keys(s).filter((k) => !['id', 'name', 'slug', 'location', 'category', 'description', 'verified', 'rating', 'reviews', 'logoUrl'].includes(k))).toEqual([]);
    // A product that is not on sale cannot be looked up by its id either.
    await store.update<Product>('products', top[1].id, { status: 'PENDING_REVIEW' });
    const saved = (await request(app).get(`/api/home/products?ids=${top[0].id},${top[1].id},nothing`)).body as CardProduct[];
    expect(saved.map((p) => p.id)).toEqual([top[0].id]);
  });
  it('takes over what a visitor saved, once the account may be used', async () => {
    await loginAll('admin');
    const p = await signUp();
    const [a, b] = (await request(app).get('/api/home/products')).body as CardProduct[];
    expect((await p.as('post', '/api/auth/me/wishlist', { ids: [a.id] })).status).toBe(403);
    await decide('admin', p.id, 'ACTIVE');
    await p.as('post', `/api/auth/me/wishlist/${b.id}`);
    // Sent twice, with an unknown product: nothing is lost, doubled or switched off.
    for (let i = 0; i < 2; i++) expect((await p.as('post', '/api/auth/me/wishlist', { ids: [a.id, b.id, 'nothing'] })).body.user.wishlist).toEqual([b.id, a.id]);
    expect((await p.as('post', '/api/auth/me/wishlist', { ids: Array(51).fill(a.id) })).status).toBe(422);
  });
  it('keeps approved members working', async () => {
    await loginAll('customer');
    expect((await api('customer').get('/api/products')).status).toBe(200);
  });
});
