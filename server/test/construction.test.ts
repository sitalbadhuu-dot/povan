// Simple construction marketplace: admin banner/tab/category settings, customer requirements, vendor quotations,
// selection → vendor confirmation → contact reveal, privacy of customer details, admin moderation and feature switches.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, login, loginAll, store } from './helpers';
import { ROOT_FEATURE } from '../../shared/features';
import type { AuditLog } from '../../shared/types';
import type { ConstructionRequirement } from '../../shared/constructionMarket';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const PDF = Buffer.from('%PDF-1.4\n% test\n');
let tokens: Record<string, string> = {};

beforeEach(async () => {
  await freshDb();
  await loginAll('superadmin', 'admin', 'customer', 'vendor_technova', 'vendor_everest', 'vendor_annapurna');
  tokens = {};
  for (const k of ['admin', 'customer', 'vendor_technova']) tokens[k] = await login(k);
});

const upload = (key: string, buf: Buffer, name: string, type: string, scope = 'PRIVATE') =>
  request(app).post('/api/files').set('Authorization', `Bearer ${tokens[key]}`).field('scope', scope).attach('file', buf, { filename: name, contentType: type });

const FEATURE_BODY = { enabled: true, visibility: 'EVERYONE', roles: [], activateAt: null, deactivateAt: null, config: {} };
async function enable(...keys: string[]) {
  for (const k of keys) {
    const res = await api('superadmin').put(`/api/admin/features/${k}`, FEATURE_BODY);
    expect(res.status, `${k}: ${JSON.stringify(res.body)}`).toBe(200);
  }
}
const ALL = [ROOT_FEATURE, 'construction.requirementPosting', 'construction.anonymousBidding', 'construction.vendorBidding', 'construction.bidRevisions', 'construction.contactReveal'];

async function approveVendor(key: string, vendorId: string, services: string[], districts = ['Kathmandu']) {
  const p = await api(key).put('/api/construction/vendor/profile', { services, serviceDistricts: districts, headline: 'Reliable construction supplier', experienceYears: 8 });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  expect(p.body.verification).toBe('PENDING');
  const a = await api('admin').post(`/api/admin/construction/vendors/${vendorId}/verification`, { verification: 'VERIFIED' });
  expect(a.status, JSON.stringify(a.body)).toBe(200);
}

const requirement = (extra: Record<string, unknown> = {}) => ({
  needType: 'MATERIALS', title: 'Cement and rebar for a two-storey house', category: 'Cement',
  description: 'Need OPC cement and 12 mm rebar delivered to the site in two lots.', quantity: 300, unit: 'bags', budget: 250000,
  requiredDate: new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10),
  location: { province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', ward: 10 },
  siteAddress: 'House 42, Baneshwor Height', needsDelivery: true, deliveryAddress: 'Gate near the temple, Baneshwor Height',
  contactName: 'Sita Customer', phone: '9841234567', email: 'sita.private@example.com', preferredContact: 'PHONE', attachmentFileIds: [], ...extra,
});
const quote = (extra: Record<string, unknown> = {}) => ({
  offering: 'OPC cement 53 grade', unitPrice: 800, quantity: 300, unit: 'bags', deliveryCharge: 5000, labourCharge: 2000, additionalCosts: 500,
  completionTime: '3 days after order', conditions: '50% advance', validUntil: new Date(Date.now() + 10 * 86400_000).toISOString(), ...extra,
});

describe('construction settings (System Settings section)', () => {
  it('lets admins upload and publish the banner, tab and categories; validates images and links; saves in the database', async () => {
    expect((await api('customer').get('/api/admin/construction/settings')).status).toBe(403);
    const img = await upload('admin', PNG, 'banner.png', 'image/png', 'PUBLIC');
    expect(img.status).toBe(201);
    const priv = await upload('admin', PNG, 'private.png', 'image/png');
    const cur = (await api('admin').get('/api/admin/construction/settings')).body;
    const body = (banner: Record<string, unknown>, nav: Record<string, unknown> = {}) => ({
      banner: { ...cur.banner, ...banner }, nav: { ...cur.nav, ...nav }, categories: cur.categories.map(({ imageUrl: _u, ...c }: Record<string, unknown>) => c), quoteDays: cur.quoteDays, featuredVendorIds: [],
    });
    expect((await api('admin').put('/api/admin/construction/settings', body({ desktopImageFileId: priv.body.id }))).status).toBe(400);
    expect((await api('admin').put('/api/admin/construction/settings', body({ buttonLink: 'javascript:alert(1)' }))).status).toBe(422);
    const ok = await api('admin').put('/api/admin/construction/settings', body({ desktopImageFileId: img.body.id, mobileImageFileId: img.body.id, heading: 'Build with confidence', buttonLabel: 'Post Your Requirement' }, { label: 'Build', position: 1 }));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.banner.desktopImageUrl).toBe(`/api/files/${img.body.id}`);
    const saved = await store.get<{ banner: { heading: string } }>('constructionSettings', 'construction');
    expect(saved?.banner.heading).toBe('Build with confidence');
    expect((await store.list<AuditLog>('auditLogs')).some((l) => l.action === 'construction.settings_update')).toBe(true);

    // The tab is hidden while the module is off, and shown with the admin's name once it is on.
    expect((await request(app).get('/api/construction/nav')).body.show).toBe(false);
    await enable(ROOT_FEATURE);
    expect((await request(app).get('/api/construction/nav')).body).toMatchObject({ show: true, label: 'Build', position: 1 });
    const home = await request(app).get('/api/construction/home');
    expect(home.status).toBe(200);
    expect(home.body.banner.heading).toBe('Build with confidence');
    expect(home.body.categories).toHaveLength(3);
    // Removing the image clears it.
    const cleared = await api('admin').put('/api/admin/construction/settings', body({ desktopImageFileId: '', mobileImageFileId: '' }));
    expect(cleared.body.banner.desktopImageUrl).toBeUndefined();
  });

  it('blocks customer-facing functions while the module is off', async () => {
    expect((await request(app).get('/api/construction/home')).status).toBe(409);
    expect((await api('customer').post('/api/construction/requirements', requirement())).status).toBe(409);
  });
});

describe('requirement → quotation → selection → confirmation', () => {
  beforeEach(async () => {
    await enable(...ALL);
  });

  it('runs the whole workflow and protects customer contact details until the vendor confirms', async () => {
    // Vendor not yet approved for construction.
    expect((await api('vendor_technova').get('/api/construction/vendor/requirements')).status).toBe(403);
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    await approveVendor('vendor_everest', 'v_everest', ['ENGINEERING']);

    // Contact details typed into the description are refused.
    const leak = await api('customer').post('/api/construction/requirements', requirement({ description: 'Call me on 9841234567 for the cement order please' }));
    expect(leak.status).toBe(422);

    const photo = await upload('customer', PNG, 'site.png', 'image/png');
    const created = await api('customer').post('/api/construction/requirements', requirement({ attachmentFileIds: [photo.body.id] }));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.ref).toMatch(/^CR-\d{4}-\d{5}$/);
    const id = created.body.id as string;

    // Matching vendor sees it, without any private detail; the non-matching vendor cannot.
    const list = await api('vendor_technova').get('/api/construction/vendor/requirements?filter=MATERIALS');
    expect(list.body.items.map((x: { id: string }) => x.id)).toContain(id);
    const vview = await api('vendor_technova').get(`/api/construction/requirements/${id}`);
    expect(vview.status).toBe(200);
    const raw = JSON.stringify([list.body, vview.body]);
    for (const secret of ['9841234567', 'sita.private@example.com', 'Sita Customer', 'Baneshwor Height', 'u_customer']) expect(raw).not.toContain(secret);
    expect(vview.body.requirement.location.district).toBe('Kathmandu');
    expect((await api('vendor_everest').get(`/api/construction/requirements/${id}`)).status).toBe(404);
    expect((await api('vendor_everest').get(`/api/files/${photo.body.id}`)).status).toBe(404);
    expect((await api('vendor_technova').get(`/api/files/${photo.body.id}`)).status).toBe(200);
    expect((await api('vendor_technova').get(`/api/construction/requirements/${id}/contact`)).status).toBe(403);

    // Quotation with a PDF; the total is calculated on the server.
    const pdf = await upload('vendor_technova', PDF, 'quote.pdf', 'application/pdf');
    const q = await api('vendor_technova').post(`/api/construction/requirements/${id}/quotes`, quote({ fileId: pdf.body.id, total: 1 }));
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    expect(q.body.total).toBe(800 * 300 + 5000 + 2000 + 500);
    expect((await api('vendor_technova').post(`/api/construction/requirements/${id}/quotes`, quote())).status).toBe(409);
    expect((await api('customer').get(`/api/files/${pdf.body.id}`)).status).toBe(200);
    expect((await api('vendor_everest').get(`/api/files/${pdf.body.id}`)).status).toBe(404);

    // Once quoted, the customer can no longer edit (but sees the quotation).
    expect((await api('customer').put(`/api/construction/requirements/${id}`, requirement())).status).toBe(409);
    const cview = await api('customer').get(`/api/construction/requirements/${id}`);
    expect(cview.body.quotes).toHaveLength(1);
    expect(cview.body.quotes[0].vendor).toMatchObject({ businessName: 'TechNova Solutions Pvt. Ltd.', verified: true });
    expect(cview.body.private.phone).toBe('9841234567');

    // Revision keeps history.
    const rev = await api('vendor_technova').put(`/api/construction/quotes/${q.body.id}`, quote({ unitPrice: 780 }));
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
    const stored = await store.get<{ revisions: unknown[]; total: number }>('constructionQuotes', q.body.id);
    expect(stored?.revisions).toHaveLength(1);
    expect(stored?.total).toBe(780 * 300 + 7500);

    // Messages through the platform; contact details are refused before the award.
    expect((await api('customer').post(`/api/construction/requirements/${id}/messages`, { vendorId: 'v_technova', body: 'Can you deliver on Saturday?' })).status).toBe(201);
    expect((await api('vendor_technova').post(`/api/construction/requirements/${id}/messages`, { body: 'Yes. Call 9851000000 to arrange' })).status).toBe(422);
    expect((await api('vendor_technova').get(`/api/construction/requirements/${id}/messages`)).body).toHaveLength(1);

    // Selection needs a confirmation tick, and still reveals nothing.
    expect((await api('customer').post(`/api/construction/quotes/${q.body.id}/select`, {})).status).toBe(422);
    expect((await api('customer').post(`/api/construction/quotes/${q.body.id}/select`, { confirm: true })).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.status).toBe('VENDOR_CONFIRMING');
    expect((await api('vendor_technova').get(`/api/construction/requirements/${id}/contact`)).status).toBe(403);
    expect((await api('vendor_technova').put(`/api/construction/quotes/${q.body.id}`, quote())).status).toBe(409);

    // Vendor confirms → contact details are shared with both sides and the event is logged.
    expect((await api('vendor_technova').post(`/api/construction/quotes/${q.body.id}/confirm`, { confirm: true })).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.status).toBe('AWARDED');
    const contact = await api('vendor_technova').get(`/api/construction/requirements/${id}/contact`);
    expect(contact.status).toBe(200);
    expect(contact.body).toMatchObject({ phone: '9841234567', contactName: 'Sita Customer', deliveryAddress: 'Gate near the temple, Baneshwor Height' });
    const vendorContact = await api('customer').get(`/api/construction/requirements/${id}/contact`);
    expect(vendorContact.body.businessName).toBe('TechNova Solutions Pvt. Ltd.');
    const actions = (await store.list<AuditLog>('auditLogs')).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['construction.quote_select', 'construction.contact_reveal', 'construction.contact_view']));
    // The customer can mark the project completed.
    expect((await api('customer').post(`/api/construction/requirements/${id}/close`)).body.status).toBe('COMPLETED');
  });

  it('lets the vendor decline a selection, which reopens the requirement; customers can reject and cancel', async () => {
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    const id = (await api('customer').post('/api/construction/requirements', requirement())).body.id;
    const q = (await api('vendor_technova').post(`/api/construction/requirements/${id}/quotes`, quote())).body;
    await api('customer').post(`/api/construction/quotes/${q.id}/select`, { confirm: true });
    expect((await api('vendor_technova').post(`/api/construction/quotes/${q.id}/decline`, { reason: 'Stock sold out' })).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.status).toBe('OPEN');
    expect((await api('customer').post(`/api/construction/quotes/${q.id}/reject`)).status).toBe(409);
    expect((await api('customer').post(`/api/construction/requirements/${id}/cancel`)).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.status).toBe('CANCELLED');
  });

  it('lets customers edit before any quotation, and vendors withdraw a quotation', async () => {
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    const id = (await api('customer').post('/api/construction/requirements', requirement())).body.id;
    expect((await api('customer').put(`/api/construction/requirements/${id}`, requirement({ title: 'Cement for boundary wall only' }))).status).toBe(200);
    const q = (await api('vendor_technova').post(`/api/construction/requirements/${id}/quotes`, quote())).body;
    expect((await api('vendor_technova').post(`/api/construction/quotes/${q.id}/withdraw`)).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.quoteCount).toBe(0);
    expect((await api('customer').get(`/api/construction/requirements/${id}`)).body.quotes).toHaveLength(0);
  });

  it('switching a feature off stops new submissions but keeps existing records', async () => {
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    const id = (await api('customer').post('/api/construction/requirements', requirement())).body.id;
    const off = await api('superadmin').put('/api/admin/features/construction.requirementPosting', { ...FEATURE_BODY, enabled: false, confirm: true, reason: 'Pausing new posts' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect((await api('customer').post('/api/construction/requirements', requirement())).status).toBe(409);
    expect((await api('customer').get(`/api/construction/requirements/${id}`)).status).toBe(200);
    expect((await api('customer').get('/api/construction/my-requirements')).body).toHaveLength(1);
    // Quotation submission depends on posting, so it is paused too.
    expect((await api('vendor_technova').post(`/api/construction/requirements/${id}/quotes`, quote())).status).toBe(409);
  });
});

describe('admin construction management', () => {
  beforeEach(async () => {
    await enable(...ALL);
  });

  it('approves, rejects and suspends construction vendors; unverified businesses cannot be approved', async () => {
    const p = await api('vendor_annapurna').put('/api/construction/vendor/profile', { services: ['MATERIALS'], serviceDistricts: ['Kaski'], headline: 'Building materials in Pokhara', experienceYears: 2 });
    expect(p.status).toBe(200);
    expect((await api('admin').post('/api/admin/construction/vendors/v_annapurna/verification', { verification: 'VERIFIED' })).status).toBe(409);
    expect((await api('admin').post('/api/admin/construction/vendors/v_annapurna/verification', { verification: 'REJECTED' })).status).toBe(422);
    expect((await api('admin').post('/api/admin/construction/vendors/v_annapurna/verification', { verification: 'REJECTED', note: 'Business not verified yet' })).status).toBe(200);
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    expect((await api('admin').post('/api/admin/construction/vendors/v_technova/verification', { verification: 'SUSPENDED', note: 'Complaints under review' })).status).toBe(200);
    expect((await api('vendor_technova').get('/api/construction/vendor/requirements')).status).toBe(403);
    expect((await api('customer').get('/api/admin/construction/vendors')).status).toBe(403);
  });

  it('suspends and restores reported requirements, lists everything and shows activity', async () => {
    await approveVendor('vendor_technova', 'v_technova', ['MATERIALS']);
    const id = (await api('customer').post('/api/construction/requirements', requirement())).body.id;
    expect((await api('vendor_technova').post(`/api/construction/requirements/${id}/report`, { reason: 'Looks like spam' })).status).toBe(200);
    expect((await api('admin').get('/api/admin/construction/requirements?reported=1')).body.items).toHaveLength(1);
    expect((await api('admin').post(`/api/admin/construction/requirements/${id}/suspend`, { reason: 'Reported as spam' })).status).toBe(200);
    expect((await api('vendor_technova').get(`/api/construction/requirements/${id}`)).status).toBe(404);
    expect((await api('admin').post(`/api/admin/construction/requirements/${id}/restore`)).status).toBe(200);
    expect((await store.get<ConstructionRequirement>('constructionRequirements', id))?.status).toBe('OPEN');
    expect((await api('admin').post(`/api/admin/construction/requirements/${id}/resolve-reports`)).status).toBe(200);
    const summary = (await api('admin').get('/api/admin/construction/summary')).body;
    expect(summary).toMatchObject({ open: 1, reported: 0, vendorsApproved: 1 });
    expect((await api('admin').get('/api/admin/construction/activity')).body.items.length).toBeGreaterThan(0);
    // The admin sees the full record, including private contact details, for dispute handling.
    expect((await api('admin').get(`/api/construction/requirements/${id}`)).body).toMatchObject({ viewer: 'ADMIN', private: { phone: '9841234567' } });
  });
});
