// Byapari-specific flows: Nepal validation, order lifecycle, payments safety, multi-line RFQ,
// shortlist → negotiation, tickets and organization verification.
import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { approve, api, app, freshDb, login, loginAll, store } from './helpers';
import { addressSchema, registerSchema } from '../../shared/schemas';
import { isNepalPhone, districtsOf, provinceOfDistrict } from '../../shared/nepal';
import { esewaSignedFields, gatewayConfigured, verifyEsewa } from '../src/lib/payments';
import { tierUnitPrice } from '../../shared/calc';
import { config } from '../src/config';
import type { Product } from '../../shared/types';

beforeEach(async () => {
  await freshDb();
});

describe('Nepal localisation', () => {
  it('validates phones, locations and structured addresses', () => {
    for (const ok of ['9841234567', '+977 9812345678', '977-9801234567', '01-4480000']) expect(isNepalPhone(ok)).toBe(true);
    for (const bad of ['12345', '+91 9841234567', '98412345']) expect(isNepalPhone(bad)).toBe(false);
    expect(districtsOf('Gandaki')).toContain('Kaski');
    expect(provinceOfDistrict('Lalitpur')).toBe('Bagmati');
    const base = { label: 'Home', fullName: 'Ram Thapa', phone: '9841234567', province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu Metropolitan City', ward: 4, street: 'Putalisadak' };
    expect(addressSchema.safeParse(base).success).toBe(true);
    expect(addressSchema.safeParse({ ...base, district: 'Kaski' }).success).toBe(false); // Kaski is in Gandaki
    expect(addressSchema.safeParse({ ...base, ward: 40 }).success).toBe(false);
    expect(registerSchema.safeParse({ name: 'Ram', email: 'r@x.np', phone: '+1 5551234567', password: 'secret123' }).success).toBe(false);
  });

  it('applies bulk price tiers and minimum order quantity', async () => {
    expect(tierUnitPrice(3450, [{ minQty: 5, unitPrice: 3300 }, { minQty: 20, unitPrice: 3150 }], 4)).toBe(3450);
    expect(tierUnitPrice(3450, [{ minQty: 5, unitPrice: 3300 }, { minQty: 20, unitPrice: 3150 }], 25)).toBe(3150);
    await loginAll('customer');
    expect((await api('customer').put('/api/cart/items', { productId: 'p_dlstpl', quantity: 1 })).status).toBe(400); // MOQ 2
    expect((await api('customer').put('/api/cart/items', { productId: 'p_dlstpl', quantity: 2 })).status).toBe(200);
  });
});

describe('search suggestions', () => {
  it('returns what the search tray shows and hides products that are not public', async () => {
    const found = (await request(app).get('/api/search/suggest?q=latitude')).body;
    expect(found.products[0]).toMatchObject({ slug: 'dell-latitude-5440-business-laptop', categoryId: 'c_laptops', price: expect.any(Number), discountPercent: expect.any(Number) });
    expect((await request(app).get('/api/search/suggest?q=neo%2050s')).body.products).toEqual([]); // still waiting for approval
    expect((await request(app).get('/api/search/suggest?q=l')).body).toEqual({ products: [], categories: [], brands: [] });
  });
});

describe('orders', () => {
  it('requires a courier before shipping, lets the buyer confirm delivery and only allows returns with a reason', async () => {
    await loginAll('customer', 'vendor_netlink');
    await api('customer').put('/api/cart/items', { productId: 'p_tpeap225', quantity: 1 });
    const o = (await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'COD', deliveryInstructions: 'Call before arriving', idempotencyKey: 'ship-test-1' })).body.orders[0];
    expect(o.status).toBe('PENDING');
    expect(o.address.instructions).toBe('Call before arriving');
    for (const s of ['CONFIRMED', 'PROCESSING', 'PACKED']) expect((await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: s })).status).toBe(200);
    expect((await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: 'SHIPPED' })).status).toBe(400);
    expect((await api('vendor_netlink').patch(`/api/orders/${o.id}/status`, { status: 'SHIPPED', shipment: { courier: 'Pathao Parcel', trackingNumber: 'PX-1' } })).status).toBe(200);
    expect((await api('customer').post(`/api/orders/${o.id}/confirm-delivery`)).status).toBe(200);
    const done = (await api('customer').get(`/api/orders/${o.id}`)).body;
    expect(done.order.status).toBe('DELIVERED');
    expect(done.order.shipment.trackingNumber).toBe('PX-1');
    expect(done.order.paymentStatus).toBe('PAID'); // COD collected on handover, also when the customer confirms
    expect(done.canReturn).toBe(true);
    expect((await api('customer').patch(`/api/orders/${o.id}/status`, { status: 'RETURN_REQUESTED' })).status).toBe(400);
  });

  it('lists orders and purchase orders in one history with a type filter', async () => {
    await loginAll('customer');
    const all = (await api('customer').get('/api/my/transactions')).body;
    const types = new Set(all.items.map((t: { type: string }) => t.type));
    expect(types.has('SHOPPING')).toBe(true);
    const proc = (await api('customer').get('/api/my/transactions?type=PROCUREMENT')).body;
    expect(proc.items.every((t: { type: string }) => t.type === 'PROCUREMENT')).toBe(true);
  });
});

describe('payments never trust the browser', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('keeps gateways off without credentials and rejects forged eSewa responses', async () => {
    expect(gatewayConfigured('ESEWA')).toBe(false);
    expect(gatewayConfigured('FONEPAY')).toBe(false);
    const settings = (await request(app).get('/api/auth/config')).body;
    expect(settings.paymentMethods.ESEWA.enabled).toBe(false);
    expect(settings.paymentMethods.ESEWA.configured).toBe(false);
    expect(JSON.stringify(settings)).not.toMatch(/SECRET|secretKey/i);

    vi.stubEnv('ESEWA_PRODUCT_CODE', 'EPAYTEST');
    vi.stubEnv('ESEWA_SECRET_KEY', 'test-secret');
    const fields = esewaSignedFields({ amount: 100, paymentRef: 'PAY-1', description: 'x' } as never);
    const expected = crypto.createHmac('sha256', 'test-secret').update('total_amount=100.00,transaction_uuid=PAY-1,product_code=EPAYTEST').digest('base64');
    expect(fields.signature).toBe(expected);

    const forged = Buffer.from(JSON.stringify({ transaction_uuid: 'PAY-1', total_amount: '100.00', product_code: 'EPAYTEST', status: 'COMPLETE', signed_field_names: 'transaction_uuid,total_amount,product_code,status', signature: 'AAAA' })).toString('base64');
    expect((await verifyEsewa(forged, { paymentRef: 'PAY-1', amount: 100 })).ok).toBe(false);
  });
});

describe('procurement: multi-line RFQ, shortlist and negotiation', () => {
  it('requires every line, closes early, shortlists and accepts only lower negotiated offers', async () => {
    await loginAll('procurement', 'vendor_everest');
    const lines = [
      { itemId: 'item1', productOffered: 'Mesh chair', brand: 'Godrej', model: 'M1', compliance: 'FULL', quantity: 20, availableStock: 50, unitPrice: 16000 },
      { itemId: 'item2', productOffered: 'Desk 1.6m', brand: 'Godrej', model: 'D160', compliance: 'FULL', quantity: 10, availableStock: 12, unitPrice: 29000 },
      { itemId: 'item3', productOffered: 'A4 paper', brand: 'Deli', model: '80gsm', compliance: 'FULL', quantity: 40, availableStock: 300, unitPrice: 3200 },
    ];
    const bid = { discount: 0, taxPercent: 13, shipping: 0, additionalCosts: 0, warrantyMonths: 24, deliveryDays: 10, paymentTerms: '30 days', validityDays: 60, documents: [], submit: true };
    expect((await api('vendor_everest').put('/api/requirements/rq_office_kit/my-bid', { ...bid, lines: lines.slice(0, 2) })).status).toBe(400);
    const put = await api('vendor_everest').put('/api/requirements/rq_office_kit/my-bid', { ...bid, lines });
    expect(put.status).toBeLessThan(300);
    expect(put.body.pricing.lineTotal).toBe(20 * 16000 + 10 * 29000 + 40 * 3200);

    // Public listing never exposes buyer-confidential data.
    const pub = (await request(app).get('/api/public/requirements')).body;
    const listed = (pub.items ?? pub).find((x: { id: string }) => x.id === 'rq_office_kit');
    expect(listed).toBeTruthy();
    expect(JSON.stringify(listed)).not.toContain('16000');

    expect((await api('procurement').post('/api/requirements/rq_office_kit/close', { reason: 'Enough quotations received' })).status).toBe(200);
    const bids = (await api('procurement').get('/api/requirements/rq_office_kit/bids')).body;
    expect(bids.sealed).toBe(false);
    const b = bids.bids[0];
    expect((await api('procurement').post(`/api/requirements/rq_office_kit/bids/${b.id}/shortlist`)).body.status).toBe('SHORTLISTED');
    const deadline = new Date(Date.now() + 48 * 3600_000).toISOString();
    expect((await api('procurement').post('/api/requirements/rq_office_kit/negotiation', { deadline, note: 'Please give your best final price.' })).status).toBe(200);
    expect((await api('vendor_everest').post('/api/requirements/rq_office_kit/my-bid/negotiated-offer', { unitPrices: { item1: 17000 } })).status).toBe(400);
    const offer = await api('vendor_everest').post('/api/requirements/rq_office_kit/my-bid/negotiated-offer', { unitPrices: { item1: 15500 } });
    expect(offer.status).toBe(200);
    expect((await api('vendor_everest').post('/api/requirements/rq_office_kit/my-bid/negotiated-offer', { unitPrices: { item1: 15000 } })).status).toBe(409);
  });
});

describe('demo sign-in exposure', () => {
  it('offers demo sign-in in development but never on a production server', async () => {
    expect((await request(app).get('/api/auth/config')).body.demoLogin).toBe(true);
    const cfg = config as { isProd: boolean };
    cfg.isProd = true;
    try {
      expect((await request(app).get('/api/auth/config')).body.demoLogin).toBe(false);
    } finally {
      cfg.isProd = false;
    }
  });
});

describe('bank transfer details', () => {
  it('shows the account set by the admin at checkout and on the unpaid order only', async () => {
    await loginAll('superadmin', 'customer', 'vendor_technova');
    const order = async (key: string) => {
      await api('customer').put('/api/cart/items', { productId: 'p_dlp2423h', quantity: 1 });
      return (await api('customer').post('/api/orders/checkout', { addressId: 'a_demo', deliveryMethod: 'STANDARD', paymentMethod: 'BANK_TRANSFER', idempotencyKey: key })).body;
    };
    // Not set yet: the customer is pointed at support instead of a made-up account.
    expect((await order('bank-none-1')).payment.instructions).toContain('Contact support');

    const settings = (await api('superadmin').get('/api/admin/settings')).body;
    const put = await api('superadmin').put('/api/admin/settings', { ...settings, bankTransferDetails: 'Bank: Test Bank\nAccount number: 0001' });
    expect(put.status).toBe(200);
    const placed = await order('bank-set-01');
    expect(placed.payment.instructions).toContain('Account number: 0001');
    expect(placed.payment.instructions).toContain(placed.orders[0].orderNumber);
    const id = placed.orders[0].id;
    expect((await api('customer').get(`/api/orders/${id}`)).body.paymentInstructions).toContain('Test Bank');
    // The seller does not get the buyer's payment instructions.
    expect((await api('vendor_technova').get(`/api/orders/${id}`)).body.paymentInstructions ?? null).toBeNull();
  });
});

describe('requirement attachments', () => {
  it('lets eligible vendors and colleagues download attachments, keeps strangers out and rejects other users\' files', async () => {
    await loginAll('procurement', 'approver', 'vendor_everest', 'customer');
    const upload = async (key: string) => (await request(app).post('/api/files').set('Authorization', `Bearer ${await login(key)}`)
      .attach('file', Buffer.from('%PDF-1.4 drawings'), { filename: 'drawings.pdf', contentType: 'application/pdf' })).body as { id: string; fileName: string };
    const mine = await upload('procurement');
    const foreign = await upload('customer');
    const cur = (await api('procurement').get('/api/requirements/rq_office_kit')).body.requirement;
    const amend = (attachments: object[]) => api('procurement').put('/api/requirements/rq_office_kit', { ...cur, attachments, amendmentSummary: 'Added layout drawings' });
    // A file uploaded by someone else cannot be attached.
    expect((await amend([{ fileId: foreign.id, fileName: foreign.fileName }])).status).toBe(400);
    expect((await amend([{ fileId: mine.id, fileName: mine.fileName }])).status).toBe(200);
    expect((await api('vendor_everest').get(`/api/files/${mine.id}`)).status).toBe(200);
    expect((await api('approver').get(`/api/files/${mine.id}`)).status).toBe(200);
    expect((await api('customer').get(`/api/files/${mine.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/files/${mine.id}`)).status).toBe(404);
  });
});

describe('tickets and verification', () => {
  it('routes a dispute to the order parties and support, and keeps strangers out', async () => {
    await loginAll('customer', 'vendor_technova', 'vendor_everest', 'support');
    const t = await api('customer').post('/api/tickets', { type: 'DISPUTE', subject: 'Laptop arrived damaged', body: 'The screen was cracked on arrival.', ref: { kind: 'ORDER', id: 'o_demo1' } });
    expect(t.status).toBe(201);
    expect(t.body.ref).toMatch(/^TKT-/);
    expect(t.body.priority).toBe('HIGH');
    expect((await api('vendor_technova').get(`/api/tickets/${t.body.id}`)).status).toBe(200);
    expect((await api('vendor_everest').get(`/api/tickets/${t.body.id}`)).status).toBe(404);
    expect((await api('vendor_technova').post(`/api/tickets/${t.body.id}/messages`, { body: 'We will replace it.' })).status).toBe(200);
    expect((await api('support').patch(`/api/tickets/${t.body.id}`, { status: 'RESOLVED' })).status).toBe(400);
    expect((await api('support').patch(`/api/tickets/${t.body.id}`, { status: 'RESOLVED', resolution: 'Vendor replaced the unit.' })).body.status).toBe('RESOLVED');
    expect((await api('customer').post('/api/tickets', { type: 'DISPUTE', subject: 'Not my order', body: 'Trying to see another order.', ref: { kind: 'ORDER', id: 'o_missing' } })).status).toBe(404);
  });

  it('needs an admin decision to verify an organization', async () => {
    await loginAll('admin');
    const orgToken = await login('orgadmin');
    await store.update('organizations', 'org_kvc', { verificationStatus: 'UNVERIFIED' });
    const file = await request(app).post('/api/files').set('Authorization', `Bearer ${orgToken}`).field('scope', 'PRIVATE').attach('file', Buffer.from('%PDF-1.4 test'), { filename: 'reg.pdf', contentType: 'application/pdf' });
    expect(file.status).toBe(201);
    expect((await api('orgadmin').post('/api/orgs/me/verification', { documents: [{ fileId: file.body.id, type: 'PAN_VAT' }] })).status).toBe(400);
    expect((await api('orgadmin').post('/api/orgs/me/verification', { documents: [{ fileId: file.body.id, type: 'REGISTRATION' }] })).body.verificationStatus).toBe('SUBMITTED');
    expect((await api('orgadmin').post('/api/orgs/org_kvc/verification/decision', { decision: 'VERIFIED' })).status).toBe(403);
    expect((await api('admin').post('/api/orgs/org_kvc/verification/decision', { decision: 'VERIFIED' })).body.verificationStatus).toBe('VERIFIED');
  });

  it('exports reports as PDF', async () => {
    await loginAll('admin');
    const r = await api('admin').get('/api/reports/orders?format=pdf');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/pdf');
  });
});

describe('seller staff', () => {
  it('lets only the vendor owner add and remove staff, and staff act for that vendor only', async () => {
    await loginAll('vendor_everest', 'vendor_technova', 'customer');
    const reg = await request(app).post('/api/auth/register').send({ name: 'Shop Helper', email: 'helper@example.com', phone: '9812345670', password: 'secret123', accountType: 'CUSTOMER' });
    await approve('helper@example.com');
    expect(reg.status).toBe(201);
    const helper = () => request(app).post('/api/auth/login').send({ email: 'helper@example.com', password: 'secret123' });
    // Customers and other vendors cannot manage this vendor's staff.
    expect((await api('customer').post('/api/vendors/me/staff', { email: 'helper@example.com' })).status).toBe(404);
    expect((await api('vendor_everest').post('/api/vendors/me/staff', { email: 'nobody@example.com' })).status).toBe(400);
    expect((await api('vendor_everest').post('/api/vendors/me/staff', { email: 'helper@example.com' })).status).toBe(201);
    expect((await api('vendor_technova').post('/api/vendors/me/staff', { email: 'helper@example.com' })).status).toBe(409);
    const staffList = await api('vendor_everest').get('/api/vendors/me/staff');
    expect(staffList.body.map((s: { email: string }) => s.email)).toEqual(['helper@example.com']);

    const tok = (await helper()).body.token as string;
    const as = (m: 'get' | 'post' | 'put', url: string, body?: object) => request(app)[m](url).set('Authorization', `Bearer ${tok}`).send(body);
    // Staff can list a product for the vendor, but cannot edit the business profile or the staff list.
    const prod = await as('post', '/api/products', { name: 'Staff Listed Stapler', categoryId: 'c_stationery', sku: 'STAFF-01', description: 'Heavy-duty stapler listed by seller staff.', price: 950, stock: 12 });
    expect(prod.status).toBe(201);
    expect(prod.body.vendorId).toBe('v_everest');
    expect((await as('get', '/api/vendors/me/staff')).status).toBe(403);
    expect((await as('put', '/api/vendors/me', {})).status).toBe(403);

    // Removal signs the staff member out immediately.
    const id = staffList.body[0].id;
    expect((await api('vendor_technova').delete(`/api/vendors/me/staff/${id}`)).status).toBe(404);
    expect((await api('vendor_everest').delete(`/api/vendors/me/staff/${id}`)).status).toBe(200);
    expect((await as('get', '/api/vendors/me')).status).toBe(401);
    const again = (await helper()).body;
    expect(again.user.vendorId ?? null).toBeNull();
    expect(again.user.roles).not.toContain('VENDOR_STAFF');
  });
});

describe('Product photos', () => {
  it('keeps several photos in the seller’s order, first one as the main photo, and sends changes for review', async () => {
    await loginAll('vendor_everest', 'admin');
    const base = { name: 'Bamboo Desk Organiser', categoryId: 'c_stationery', sku: 'BDO-01', description: 'Handmade bamboo organiser for pens and paper.', price: 1200, stock: 5 };
    const photos = ['/api/files/front', '/api/files/side', '/api/files/back'];
    const made = await api('vendor_everest').post('/api/products', { ...base, images: photos });
    expect(made.status).toBe(201);
    expect(made.body.images).toEqual(photos);
    expect((await api('admin').post(`/api/products/${made.body.id}/review`, { decision: 'APPROVE' })).status).toBe(200);

    const reordered = [photos[2], photos[0], photos[1]];
    const edited = await api('vendor_everest').put(`/api/products/${made.body.id}`, { ...base, images: reordered });
    expect(edited.body).toMatchObject({ images: reordered, status: 'PENDING_REVIEW' });
    expect((await api('vendor_everest').put(`/api/products/${made.body.id}`, { ...base, images: Array.from({ length: 11 }, (_, i) => `/api/files/${i}`) })).status).toBe(422);
  });

  it('has a file for every photo of the demo products', async () => {
    const products = await store.list<Product>('products');
    const live = products.filter((p) => p.status !== 'PENDING_REVIEW');
    expect(live.every((p) => p.images.length > 1)).toBe(true);
    for (const src of live.flatMap((p) => p.images)) expect(existsSync(new URL(`../../web/public${src}`, import.meta.url)), src).toBe(true);
  });
});
