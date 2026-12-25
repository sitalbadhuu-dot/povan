import request from 'supertest';
import { initStore } from '../src/db';
import { LocalStore } from '../src/db/localStore';
import { PostgresStore } from '../src/db/postgresStore';
import { createApp } from '../src/app';
import { seedDemo, DEMO_PASSWORD } from '../src/seed/seed';
import { clock } from '../src/lib/core';
import { config } from '../src/config';
import type { User } from '../../shared/types';

// Most tests also look at the site as a visitor. The members-only rule has its own tests in access.test.ts.
config.membersOnly = false;

// With TEST_DATABASE_URL the whole suite runs on PostgreSQL (CI does this). Without it, on a quick in-memory store.
const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl && !/test/.test(new URL(testUrl).pathname)) throw new Error('TEST_DATABASE_URL must name a database with "test" in it: the tests empty every table.');
export const store = testUrl ? await new PostgresStore(testUrl).init({ createDatabase: true }) : new LocalStore(null);
export const app = createApp();

export async function freshDb() {
  clock.reset();
  await store.reset();
  await initStore(store);
  await seedDemo();
}

const tokens = new Map<string, string>();
export async function login(key: string) {
  const res = await request(app).post('/api/auth/login').send({ email: `${key}@byapari.test`, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`login ${key} failed: ${res.status} ${JSON.stringify(res.body)}`);
  tokens.set(key, res.body.token);
  return res.body.token as string;
}

/** Authenticated request helper: api('customer').get('/api/cart') */
export function api(key: string) {
  const t = () => tokens.get(key)!;
  return {
    get: (url: string) => request(app).get(url).set('Authorization', `Bearer ${t()}`),
    post: (url: string, body: object = {}) => request(app).post(url).set('Authorization', `Bearer ${t()}`).send(body),
    put: (url: string, body: object = {}) => request(app).put(url).set('Authorization', `Bearer ${t()}`).send(body),
    patch: (url: string, body: object = {}) => request(app).patch(url).set('Authorization', `Bearer ${t()}`).send(body),
    delete: (url: string) => request(app).delete(url).set('Authorization', `Bearer ${t()}`),
  };
}

/** What an admin does for a new sign-up. */
export async function approve(email: string) {
  const [u] = await store.list<User>('users', { where: [['email', '==', email]] });
  await store.update('users', u.id, { status: 'ACTIVE' });
}

export async function loginAll(...keys: string[]) {
  for (const k of keys) await login(k);
}

export const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

export const sampleBid = (unitPrice: number, extra: Record<string, unknown> = {}) => ({
  line: { productOffered: 'Business laptop', brand: 'Dell', model: 'Latitude', specifications: 'i5/16GB/512GB', compliance: 'FULL', quantity: 10, availableStock: 20, unitPrice },
  discount: 0, taxPercent: 13, shipping: 0, additionalCosts: 0, warrantyMonths: 24, deliveryDays: 10, paymentTerms: '30 days', validityDays: 60, documents: [], ...extra,
});
