import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, freshDb, login, loginAll, store } from './helpers';
import { clock } from '../src/lib/core';
import { migrate } from '../src/lib/migrate';
import { purgeSeen } from '../src/lib/promotions';
import { bannerStatus, DEFAULT_DESIGN, DEFAULT_SECTIONS, isSafePromoLink, newSection, PLACEMENTS, promoStatus, type HomeView, type Promotion } from '../../shared/promotions';
import type { Product, Vendor } from '../../shared/types';

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const A = 'admin', S = 'vendor_technova', S2 = 'vendor_himalayan';

async function upload(key: string, scope = 'PUBLIC') {
  const res = await request(app).post('/api/files').set('Authorization', `Bearer ${await login(key)}`).field('scope', scope).attach('file', PNG, { filename: 'pic.png', contentType: 'image/png' });
  expect(res.status).toBe(201);
  return res.body.id as string;
}
const ad = (patch: Record<string, unknown> = {}) => ({
  type: 'BANNER', advertiserName: 'Everest Traders', title: 'Dashain offer', description: 'Big savings', linkUrl: '/shop?onSale=1', placements: ['HOME_PROMO'],
  startAt: at(-1), endAt: at(10), contactName: 'Secret Contact', contactPhone: '9800000000', budget: 5000, priority: 10, design: DEFAULT_DESIGN, ...patch,
});
const banner = (patch: Record<string, unknown> = {}) => ({ title: 'New year', subtitle: 'Hello', enabled: true, linkUrl: '/shop', design: DEFAULT_DESIGN, ...patch });
const home = async () => (await request(app).get('/api/home')).body as HomeView;
const live = async (placement: string, q = '') => (await request(app).get(`/api/promotions/live?placement=${placement}${q}`)).body.items as { id: string; label: string; linkUrl: string }[];
async function publish(patch: Record<string, unknown> = {}) {
  const c = await api(A).post('/api/admin/promotions', ad(patch));
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const ok = await api(A).post(`/api/admin/promotions/${c.body.id}/approve`);
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  return ok.body as Promotion & { status: string };
}
const track = (id: string, kind: string, visitor = 'visitor-0001', placement = 'HOME_PROMO') => request(app).post('/api/promotions/track').send({ visitor, events: [{ id, kind, placement }] });
const ownProduct = async (vendorId: string) => (await store.list<Product>('products', { where: [['vendorId', '==', vendorId], ['status', '==', 'ACTIVE']] }))[0];

beforeEach(async () => {
  await freshDb();
  await migrate();
  await loginAll(A, S, S2, 'customer');
});

describe('links', () => {
  it('accepts internal paths and https, refuses everything else', () => {
    for (const ok of ['/shop?category=c_x', 'https://example.com/a']) expect(isSafePromoLink(ok)).toBe(true);
    for (const bad of ['http://example.com', 'javascript:alert(1)', 'data:text/html,x', '//evil.com', '/\\evil.com', 'https://user:pw@evil.com', 'shop']) expect(isSafePromoLink(bad), bad).toBe(false);
  });
});

describe('homepage banners', () => {
  it('imports the old settings banners once', async () => {
    const imported = (await api(A).get('/api/admin/home-banners')).body as { id: string; enabled: boolean }[];
    expect(imported.length).toBeGreaterThan(0);
    // Untouched starters are hidden once, because the slideshow has its own first two slides. An admin can bring them back.
    expect(imported.every((b) => !b.enabled)).toBe(true);
    await api(A).put(`/api/admin/home-banners/${imported[0].id}`, banner()).expect(200);
    await migrate();
    expect((await home()).banners.map((b) => b.id)).toEqual([imported[0].id]);
    for (const b of imported) await api(A).delete(`/api/admin/home-banners/${b.id}`);
    await migrate();
    expect((await home()).banners).toHaveLength(0);
  });

  it('creates, replaces images, orders, disables and deletes', async () => {
    const [desktop, mobile, replacement] = [await upload(A), await upload(A), await upload(A)];
    const c = await api(A).post('/api/admin/home-banners', banner({ desktopImageFileId: desktop, mobileImageFileId: mobile }));
    expect(c.status).toBe(201);
    let shown = (await home()).banners.find((b) => b.id === c.body.id)!;
    expect(shown).toMatchObject({ imageUrl: `/api/files/${desktop}`, mobileImageUrl: `/api/files/${mobile}` });
    expect((await request(app).get(shown.imageUrl)).status).toBe(200);

    await api(A).put(`/api/admin/home-banners/${c.body.id}`, banner({ desktopImageFileId: replacement })).expect(200);
    shown = (await home()).banners.find((b) => b.id === c.body.id)!;
    expect(shown).toMatchObject({ imageUrl: `/api/files/${replacement}`, mobileImageUrl: '' });

    const ids = (await api(A).get('/api/admin/home-banners')).body.map((b: { id: string }) => b.id);
    await api(A).put('/api/admin/home-banners/order', { ids: [...ids].reverse() }).expect(200);
    expect((await home()).banners[0].id).toBe(c.body.id);
    expect((await api(A).put('/api/admin/home-banners/order', { ids: ids.slice(1) })).status).toBe(409);

    await api(A).put(`/api/admin/home-banners/${c.body.id}`, banner({ enabled: false })).expect(200);
    expect((await home()).banners.some((b) => b.id === c.body.id)).toBe(false);
    await api(A).delete(`/api/admin/home-banners/${c.body.id}`).expect(200);
    expect(await store.get('homeBanners', c.body.id)).toBeNull();
  });

  it('follows its schedule', async () => {
    const c = await api(A).post('/api/admin/home-banners', banner({ startAt: at(2), endAt: at(4) }));
    expect(c.body.status).toBe('SCHEDULED');
    const on = async () => (await home()).banners.some((b) => b.id === c.body.id);
    expect(await on()).toBe(false);
    clock.advance(3 * DAY);
    expect(await on()).toBe(true);
    clock.advance(2 * DAY);
    expect(await on()).toBe(false);
    expect(bannerStatus({ enabled: true, startAt: '', endAt: '' }, Date.now())).toBe('ACTIVE');
  });

  it('validates links, dates and images, and is closed to everyone else', async () => {
    expect((await api(A).post('/api/admin/home-banners', banner({ linkUrl: 'javascript:alert(1)' }))).status).toBe(422);
    expect((await api(A).post('/api/admin/home-banners', banner({ startAt: at(3), endAt: at(1) }))).status).toBe(422);
    expect((await api(A).post('/api/admin/home-banners', banner({ desktopImageFileId: 'f_nope' }))).status).toBe(400);
    expect((await api(A).post('/api/admin/home-banners', banner({ desktopImageFileId: await upload(A, 'PRIVATE') }))).status).toBe(400);
    for (const k of [S, 'customer']) expect((await api(k).post('/api/admin/home-banners', banner())).status).toBe(403);
    expect((await request(app).post('/api/admin/home-banners').send(banner())).status).toBe(401);
  });
});

describe('advertisements', () => {
  it('is invisible as a draft, live and labelled once approved, and never leaks private details', async () => {
    const c = await api(A).post('/api/admin/promotions', ad());
    expect(c.body.status).toBe('DRAFT');
    expect(await live('HOME_PROMO')).toHaveLength(0);
    await api(A).post(`/api/admin/promotions/${c.body.id}/approve`).expect(200);
    const res = await request(app).get('/api/promotions/live?placement=HOME_PROMO');
    expect(res.body.items[0]).toMatchObject({ id: c.body.id, label: 'Sponsored' });
    expect(JSON.stringify(res.body)).not.toMatch(/Secret Contact|9800000000|budget|reviewNote|payment/);
    expect((await home()).sections.find((s) => s.type === 'AD_BANNERS')!.promos!.map((p) => p.id)).toEqual([c.body.id]);
  });

  it('starts and expires by itself', async () => {
    const p = await publish({ startAt: at(2), endAt: at(5) });
    expect(p.status).toBe('APPROVED');
    expect(await live('HOME_PROMO')).toHaveLength(0);
    clock.advance(3 * DAY);
    expect(await live('HOME_PROMO')).toHaveLength(1);
    clock.advance(3 * DAY);
    expect(await live('HOME_PROMO')).toHaveLength(0);
    await loginAll(A);
    expect((await api(A).get(`/api/admin/promotions/${p.id}`)).body.status).toBe('EXPIRED');
    expect((await track(p.id, 'IMPRESSION')).body.counted).toBe(0);
  });

  it('pauses, resumes, rejects and archives', async () => {
    const p = await publish();
    await api(A).post(`/api/admin/promotions/${p.id}/pause`).expect(200);
    expect(await live('HOME_PROMO')).toHaveLength(0);
    await api(A).post(`/api/admin/promotions/${p.id}/resume`).expect(200);
    expect(await live('HOME_PROMO')).toHaveLength(1);
    expect((await api(A).post(`/api/admin/promotions/${p.id}/reject`, { note: '' })).status).toBe(422);
    await api(A).post(`/api/admin/promotions/${p.id}/reject`, { note: 'Misleading claim' }).expect(200);
    expect(await live('HOME_PROMO')).toHaveLength(0);
    expect((await api(A).delete(`/api/admin/promotions/${p.id}`)).body).toEqual({ removed: true, archived: true });
    expect((await store.get<Promotion>('promotions', p.id))!.archivedAt).not.toBe('');
    const draft = await api(A).post('/api/admin/promotions', ad());
    expect((await api(A).delete(`/api/admin/promotions/${draft.body.id}`)).body.archived).toBe(false);
    expect(await store.get('promotions', draft.body.id)).toBeNull();
  });

  it('orders by priority, honours the limit and explains what is crowded out', async () => {
    const [low, high] = [await publish({ priority: 1 }), await publish({ priority: 90 })];
    expect((await live('HOME_PROMO')).map((p) => p.id)).toEqual([high.id, low.id]);
    const conf = { enabled: true, maxAds: 1, template: 'HERO_FULL', sellerAllowed: true, dailyRate: 0 };
    await api(A).put('/api/admin/promo-placements/HOME_PROMO', conf).expect(200);
    expect((await live('HOME_PROMO')).map((p) => p.id)).toEqual([high.id]);
    const list = (await api(A).get('/api/admin/promotions')).body;
    expect(list.find((p: Promotion) => p.id === low.id).hidden[0]).toMatch(/limit of 1/);
    await api(A).put('/api/admin/promo-placements/HOME_PROMO', { ...conf, enabled: false }).expect(200);
    expect(await live('HOME_PROMO')).toHaveLength(0);
    expect((await api(S).put('/api/admin/promo-placements/HOME_PROMO', conf)).status).toBe(403);
  });

  it('serves every placement with a type it accepts and refuses the wrong type', async () => {
    const product = await ownProduct('v_technova');
    const byType = { BANNER: {}, PRODUCT: { type: 'PRODUCT', productId: product.id }, SUPPLIER: { type: 'SUPPLIER', vendorId: 'v_technova' } } as const;
    await publish({ placements: ['HOME_HERO', 'HOME_PROMO', 'HOME_SIDEBAR', 'SHOP_BANNER', 'SHOP_CATEGORY', 'PRODUCT_DETAIL', 'PROCUREMENT', 'FOOTER'] });
    await publish({ ...byType.PRODUCT, placements: ['HOME_PRODUCTS', 'LISTING'] });
    await publish({ ...byType.SUPPLIER, placements: ['HOME_COMPANIES', 'HOME_SUPPLIERS'] });
    for (const p of PLACEMENTS) expect(await live(p, '&category=c_electronics'), p).toHaveLength(1);
    const wrong = await api(A).post('/api/admin/promotions', ad({ ...byType.PRODUCT, placements: ['HOME_HERO'] }));
    expect(wrong.status).toBe(422);
  });

  it('targets categories and leaves out the product being viewed', async () => {
    const product = await ownProduct('v_technova');
    await publish({ placements: ['SHOP_CATEGORY'], categoryIds: ['c_electronics'] });
    expect(await live('SHOP_CATEGORY', '&category=c_electronics')).toHaveLength(1);
    expect(await live('SHOP_CATEGORY', '&category=c_laptops')).toHaveLength(1); // child of electronics
    expect(await live('SHOP_CATEGORY', '&category=c_construction')).toHaveLength(0);
    expect(await live('SHOP_CATEGORY')).toHaveLength(0);
    await publish({ type: 'PRODUCT', productId: product.id, placements: ['PRODUCT_DETAIL', 'LISTING'] });
    expect(await live('PRODUCT_DETAIL', `&product=${product.id}`)).toHaveLength(0);
    expect(await live('PRODUCT_DETAIL', '&product=other')).toHaveLength(1);
    expect(await live('LISTING', '&category=c_construction')).toHaveLength(0);
  });

  it('never promotes an unverified seller or an unavailable product, and company ads are not marked verified', async () => {
    const vendors = await store.list<Vendor>('vendors');
    const unverified = vendors.find((v) => v.status !== 'VERIFIED')!;
    expect((await api(A).post('/api/admin/promotions', ad({ type: 'SUPPLIER', vendorId: unverified.id, placements: ['HOME_SUPPLIERS'] }))).status).toBe(400);
    await publish({ type: 'COMPANY', placements: ['HOME_SUPPLIERS'], companyLocation: 'Kaski' });
    await publish({ type: 'SUPPLIER', vendorId: 'v_himalayan', placements: ['HOME_SUPPLIERS'] });
    const section = async () => (await home()).sections.find((s) => s.type === 'FEATURED_SUPPLIERS')!;
    const s = await section();
    expect(s.promos!.map((p) => [p.type, p.supplier!.verified]).sort()).toEqual([['COMPANY', false], ['SUPPLIER', true]]);
    expect(s.suppliers!.some((v) => v.id === 'v_himalayan')).toBe(false); // not listed twice
    await store.update('vendors', 'v_himalayan', { status: 'SUSPENDED' });
    expect((await section()).promos!.map((p) => p.type)).toEqual(['COMPANY']);

    const product = await ownProduct('v_technova');
    await publish({ type: 'PRODUCT', productId: product.id, placements: ['LISTING'] });
    await store.update('products', product.id, { status: 'INACTIVE' });
    expect(await live('LISTING')).toHaveLength(0);
  });
});

describe('seller advertising', () => {
  const sponsored = async (patch = {}) => ad({ type: 'PRODUCT', productId: (await ownProduct('v_technova')).id, placements: ['HOME_PRODUCTS'], ...patch });

  it('needs admin approval, and any edit needs it again', async () => {
    const c = await api(S).post('/api/promotions/mine', await sponsored({ priority: 100, advertiserName: 'Someone Else', state: 'APPROVED' }));
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body).toMatchObject({ status: 'DRAFT', priority: 10, advertiserName: 'TechNova Solutions Pvt. Ltd.', ownerVendorId: 'v_technova' });
    const id = c.body.id;
    expect((await api(A).post(`/api/admin/promotions/${id}/approve`)).status).toBe(409); // not submitted
    const sub = await api(S).post(`/api/promotions/mine/${id}/submit`);
    expect(sub.body.status).toBe('PENDING');
    expect(await live('HOME_PRODUCTS')).toHaveLength(0);
    expect((await api(S).post(`/api/admin/promotions/${id}/approve`)).status).toBe(403);
    expect((await api(A).post(`/api/admin/promotions/${id}/approve`, { updatedAt: c.body.updatedAt })).status).toBe(409); // reviewer saw an older version
    expect((await api(A).post(`/api/admin/promotions/${id}/approve`, { updatedAt: sub.body.updatedAt })).status).toBe(200);
    expect(await live('HOME_PRODUCTS')).toHaveLength(1);
    const edit = await api(S).put(`/api/promotions/mine/${id}`, await sponsored({ title: 'Changed' }));
    expect(edit.body.status).toBe('DRAFT');
    expect(await live('HOME_PRODUCTS')).toHaveLength(0);
  });

  it('shows the rejection reason and lets the seller resubmit', async () => {
    const { id } = (await api(S).post('/api/promotions/mine', await sponsored())).body;
    await api(S).post(`/api/promotions/mine/${id}/submit`).expect(200);
    await api(A).post(`/api/admin/promotions/${id}/reject`, { note: 'Use a clearer title' }).expect(200);
    const mine = (await api(S).get('/api/promotions/mine')).body.items[0];
    expect(mine).toMatchObject({ status: 'REJECTED', reviewNote: 'Use a clearer title' });
    expect((await api(S).post(`/api/promotions/mine/${id}/submit`)).body.status).toBe('PENDING');
  });

  it('keeps sellers to their own advertisements, products, business and images', async () => {
    const { id } = (await api(S).post('/api/promotions/mine', await sponsored())).body;
    for (const res of [await api(S2).put(`/api/promotions/mine/${id}`, await sponsored()), await api(S2).post(`/api/promotions/mine/${id}/submit`), await api(S2).delete(`/api/promotions/mine/${id}`)]) expect([403, 404]).toContain(res.status);
    expect((await api(S2).get('/api/promotions/mine')).body.items).toHaveLength(0);
    expect((await api(S2).post('/api/promotions/mine', await sponsored())).status).toBe(403); // another seller's product
    const asOther = await api(S2).post('/api/promotions/mine', ad({ type: 'SUPPLIER', vendorId: 'v_technova', placements: ['HOME_SUPPLIERS'] }));
    expect(asOther.body.vendorId).toBe('v_himalayan');
    expect((await api(S2).post('/api/promotions/mine', ad({ imageFileId: await upload(S) }))).status).toBe(400);
    expect((await api(S2).post('/api/promotions/mine', ad({ imageFileId: await upload(S2) }))).status).toBe(201);
    expect((await api('customer').get('/api/promotions/mine')).status).toBe(403);
    for (const url of ['/api/admin/promotions', '/api/admin/promo-analytics', '/api/admin/promo-settings', '/api/admin/home-layout']) expect((await api(S).get(url)).status, url).toBe(403);
  });

  it('cannot undo an admin pause', async () => {
    const { id } = (await api(S).post('/api/promotions/mine', await sponsored())).body;
    await api(S).post(`/api/promotions/mine/${id}/submit`);
    await api(A).post(`/api/admin/promotions/${id}/approve`).expect(200);
    await api(S).post(`/api/promotions/mine/${id}/pause`).expect(200);
    await api(S).post(`/api/promotions/mine/${id}/resume`).expect(200);
    await api(A).post(`/api/admin/promotions/${id}/pause`).expect(200);
    expect((await api(S).post(`/api/promotions/mine/${id}/resume`)).status).toBe(403);
  });

  it('obeys the advertising settings and needs a recorded payment when payment is on', async () => {
    const set = (patch: object) => api(A).put('/api/admin/promo-settings', { sellerAdsEnabled: true, maxDays: 90, label: 'Sponsored', paymentRequired: false, paymentInstructions: '', ...patch });
    await set({ maxDays: 5 }).then((x) => expect(x.status).toBe(200));
    expect((await api(S).post('/api/promotions/mine', await sponsored())).status).toBe(400);
    await set({ sellerAdsEnabled: false });
    expect((await api(S).post('/api/promotions/mine', await sponsored())).status).toBe(403);
    expect((await set({ paymentRequired: true })).status).toBe(422); // needs instructions
    await set({ paymentRequired: true, paymentInstructions: 'Pay by bank transfer and quote the title' });
    await api(A).put('/api/admin/promo-placements/HOME_PRODUCTS', { enabled: true, maxAds: 8, template: 'THREE_COLUMN', sellerAllowed: true, dailyRate: 100 }).expect(200);
    const startAt = at(0); // one clock reading, so the campaign is exactly ten days
    const { id } = (await api(S).post('/api/promotions/mine', await sponsored({ startAt, endAt: new Date(Date.parse(startAt) + 10 * DAY).toISOString() }))).body;
    const sub = await api(S).post(`/api/promotions/mine/${id}/submit`);
    expect(sub.body.payment).toMatchObject({ status: 'UNPAID', amount: 1000 });
    expect((await api(A).post(`/api/admin/promotions/${id}/approve`)).status).toBe(400);
    expect((await api(S).post(`/api/admin/promotions/${id}/payment`, { reference: 'FAKE-1' })).status).toBe(403);
    await api(A).post(`/api/admin/promotions/${id}/payment`, { reference: 'NABIL-123' }).expect(200);
    await api(A).post(`/api/admin/promotions/${id}/approve`).expect(200);
    await api(A).put('/api/admin/promo-placements/HOME_PRODUCTS', { enabled: true, maxAds: 8, template: 'THREE_COLUMN', sellerAllowed: false, dailyRate: 100 }).expect(200);
    expect((await api(S).post('/api/promotions/mine', await sponsored())).status).toBe(400);
  });
});

describe('analytics', () => {
  it('counts each visitor once a day and never more clicks than views', async () => {
    const p = await publish();
    await track(p.id, 'IMPRESSION'); await track(p.id, 'IMPRESSION');
    await track(p.id, 'CLICK'); await track(p.id, 'CLICK');
    await track(p.id, 'IMPRESSION', 'visitor-0002');
    await track(p.id, 'CLICK', 'visitor-0003'); // click whose view was missed
    await track(p.id, 'IMPRESSION', 'visitor-0004', 'FOOTER'); // not one of its placements
    await request(app).post('/api/promotions/track').set('User-Agent', 'Googlebot/2.1').send({ visitor: 'visitor-0005', events: [{ id: p.id, kind: 'IMPRESSION', placement: 'HOME_PROMO' }] });
    await api(A).post('/api/promotions/track', { visitor: 'visitor-0006', events: [{ id: p.id, kind: 'IMPRESSION', placement: 'HOME_PROMO' }] });
    const a = (await api(A).get('/api/admin/promo-analytics?days=7')).body;
    expect(a.totals).toMatchObject({ ads: 1, active: 1, pending: 0, impressions: 3, clicks: 2, ctr: 66.67 });
    expect(a.byPlacement.find((x: { id: string }) => x.id === 'HOME_PROMO')).toMatchObject({ impressions: 3, clicks: 2, live: 1 });
    expect(a.byAdvertiser[0]).toMatchObject({ name: 'Everest Traders', impressions: 3 });
    expect(a.byAd[0]).toMatchObject({ id: p.id, endAt: p.endAt });
    expect(a.byDay).toHaveLength(7);
    expect(a.byDay[6]).toMatchObject({ impressions: 3, clicks: 2 });
    clock.advance(DAY);
    expect((await track(p.id, 'IMPRESSION')).body.counted).toBe(1); // a new day counts again
    clock.advance(3 * DAY);
    expect(await purgeSeen()).toBeGreaterThan(0);
    expect(await store.list('promoStats')).toHaveLength(2);
  });

  it("does not count the advertiser's own views and keeps numbers after removal", async () => {
    const product = await ownProduct('v_technova');
    const { id } = (await api(S).post('/api/promotions/mine', ad({ type: 'PRODUCT', productId: product.id, placements: ['LISTING'] }))).body;
    await api(S).post(`/api/promotions/mine/${id}/submit`);
    await api(A).post(`/api/admin/promotions/${id}/approve`).expect(200);
    const body = { visitor: 'visitor-0001', events: [{ id, kind: 'IMPRESSION', placement: 'LISTING' }] };
    expect((await api(S).post('/api/promotions/track', body)).body.counted).toBe(0);
    expect((await api('customer').post('/api/promotions/track', body)).body.counted).toBe(1);
    expect((await api(S).get('/api/promotions/mine')).body.items[0].stats).toEqual({ impressions: 1, clicks: 0, ctr: 0 });
    await api(S).delete(`/api/promotions/mine/${id}`).expect(200);
    expect((await api(A).get('/api/admin/promo-analytics')).body.byAd[0]).toMatchObject({ id, status: 'REMOVED', impressions: 1 });
  });
});

describe('homepage section builder', () => {
  const types = async () => (await home()).sections.map((s) => s.id);
  const save = (version: number, sections: unknown) => api(A).put('/api/admin/home-layout', { version, sections });

  it('keeps drafts private until published, and reorders, disables and removes sections', async () => {
    const start = await types();
    expect(start).toEqual(DEFAULT_SECTIONS.map((s) => s.id));
    const changed = [...DEFAULT_SECTIONS].reverse().filter((s) => s.id !== 'brands').map((s) => (s.id === 'best' ? { ...s, enabled: false } : s));
    const d = await save(0, changed);
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(await types()).toEqual(start);
    const preview = await api(A).post('/api/admin/home-layout/preview', { sections: changed });
    expect(preview.body.sections[0].id).toBe('recent');
    await api(A).post('/api/admin/home-layout/publish', { version: 1 }).expect(200);
    const after = await types();
    expect(after[0]).toBe('recent');
    expect(after).not.toContain('brands');
    expect(after).not.toContain('best');
    await save(1, changed.map((s) => ({ ...s, enabled: true }))).then((x) => expect(x.status).toBe(200));
    await api(A).post('/api/admin/home-layout/publish', { version: 2 }).expect(200);
    expect(await types()).toContain('best');
  });

  it('refuses to overwrite another admin and validates the content', async () => {
    await save(0, DEFAULT_SECTIONS).then((x) => expect(x.status).toBe(200));
    expect((await save(0, DEFAULT_SECTIONS)).status).toBe(409);
    expect((await api(A).post('/api/admin/home-layout/publish', { version: 9 })).status).toBe(409);
    expect((await save(1, [newSection('HERO_BANNERS', 'a'), newSection('HERO_BANNERS', 'b')])).status).toBe(422);
    expect((await save(1, [newSection('CUSTOM_CONTENT', 'a', { linkUrl: 'javascript:alert(1)' })])).status).toBe(422);
    expect((await save(1, [newSection('FEATURED_SUPPLIERS', 'a', { vendorIds: ['v_nope'] })])).status).toBe(400);
    expect((await save(1, [newSection('FEATURED_PRODUCTS', 'a', { productIds: ['p_nope'] })])).status).toBe(400);
    expect((await api(S).put('/api/admin/home-layout', { version: 1, sections: [] })).status).toBe(403);
  });

  it('shows the hero lists an admin chose, fills open places, and can leave a list out', async () => {
    const hero = async () => (await home()).sections.find((s) => s.type === 'HERO_BANNERS')!;
    const auto = await hero();
    const [ids, suppliers] = [auto.products!.map((p) => p.id), auto.suppliers!.map((v) => v.id)];
    expect(ids).toHaveLength(3);
    expect(suppliers.length).toBeGreaterThan(1);
    const other = (await store.list<Product>('products')).find((p) => p.status === 'ACTIVE' && p.stock > 0 && p.images.length && p.vendorId === 'v_himalayan' && !ids.includes(p.id))!;
    const last = suppliers.at(-1)!;
    const publish = async (version: number, patch: object) => {
      expect((await save(version, [newSection('HERO_BANNERS', 'hero', patch)])).status).toBe(200);
      await api(A).post('/api/admin/home-layout/publish', { version: version + 1 }).expect(200);
    };
    await publish(0, { productIds: [other.id], vendorIds: [last] });
    expect((await hero()).products!.map((p) => p.id)).toEqual([other.id, ids[0], ids[1]]);
    expect((await hero()).suppliers!.map((v) => v.id)).toEqual([last, ...suppliers.slice(0, -1)]);
    // Sold out later: the place goes to a best seller instead of staying empty.
    await store.update<Product>('products', other.id, { stock: 0 });
    expect((await hero()).products!.map((p) => p.id)).toEqual(ids);
    await publish(1, { hideProducts: true });
    expect([(await hero()).products, (await hero()).suppliers!.length]).toEqual([[], suppliers.length]);
  });

  it('shows the chosen products, suppliers and themed categories', async () => {
    const products = (await store.list<Product>('products')).filter((p) => p.status === 'ACTIVE' && ['v_technova', 'v_himalayan'].includes(p.vendorId)).slice(0, 2).reverse();
    const sections = [
      newSection('FEATURED_PRODUCTS', 'pick', { productIds: products.map((p) => p.id), limit: 1 }),
      newSection('FEATURED_SUPPLIERS', 'sup', { vendorIds: ['v_himalayan', 'v_technova'] }),
      newSection('ELECTRONICS', 'elec', { limit: 24 }), newSection('CONSTRUCTION_MATERIALS', 'con', { limit: 24 }), newSection('SPECIAL_OFFERS', 'off'),
      newSection('PROMO_CARDS', 'cards', { cards: [{ id: 'c1', title: 'Card', text: '', imageFileId: await upload(A), linkUrl: '/shop', buttonText: 'Go', background: '' }] }),
    ];
    expect((await save(0, sections)).status).toBe(200);
    await api(A).post('/api/admin/home-layout/publish', { version: 1 }).expect(200);
    const s = Object.fromEntries((await home()).sections.map((x) => [x.id, x]));
    expect(s.pick.products!.map((p) => p.id)).toEqual(products.map((p) => p.id));
    expect(s.sup.suppliers!.map((v) => v.id)).toEqual(['v_himalayan', 'v_technova']);
    const cats = await store.list<{ id: string; parentId?: string }>('categories');
    const top = (id: string) => cats.find((c) => c.id === id)?.parentId ?? id;
    expect(s.elec.products!.length).toBeGreaterThan(0);
    expect(new Set(s.elec.products!.map((p) => top(p.categoryId)))).toEqual(new Set(['c_electronics']));
    for (const p of s.con.products!) expect(top(p.categoryId)).toBe('c_construction');
    expect(s.off.products!.every((p) => p.discountPercent > 0)).toBe(true);
    expect((await request(app).get(s.cards.cardImages.c1)).status).toBe(200);
  });
});

it('derives the status from the state and the dates', () => {
  const t = Date.now();
  const s = (state: Promotion['state'], a = -1, b = 1) => promoStatus({ state, startAt: at(a), endAt: at(b) }, t);
  expect([s('DRAFT'), s('PENDING'), s('APPROVED'), s('APPROVED', 1, 2), s('PAUSED'), s('REJECTED'), s('APPROVED', -3, -1), s('PAUSED', -3, -1)]).toEqual(['DRAFT', 'PENDING', 'ACTIVE', 'APPROVED', 'PAUSED', 'REJECTED', 'EXPIRED', 'EXPIRED']);
});
