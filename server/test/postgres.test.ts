// The PostgreSQL store itself: filters, transactions under pressure, and database rules. Needs TEST_DATABASE_URL.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyListOptions, COLLECTIONS, type ListOptions } from '../src/db/store';
import { buildSelect, PostgresStore } from '../src/db/postgresStore';
import { encode } from '../src/db/layout';
import { round2 } from '../../shared/calc';
import type { Order, Product, Refund, User } from '../../shared/types';
import { freshDb, store as shared } from './helpers';

const at = '2026-01-01T00:00:00.000Z';
const stampOf = (id: string) => ({ id, createdAt: at, updatedAt: at });
const user = (id: string, extra: Partial<User> = {}) => ({ ...stampOf(id), email: `${id}@byapari.test`, name: id, roles: ['CUSTOMER'], status: 'ACTIVE', emailVerified: true, tokenVersion: 0, authProvider: 'local', addresses: [], wishlist: [], ...extra }) as User;
const product = (id: string, extra: Partial<Product> = {}) => ({
  ...stampOf(id), vendorId: 'v', categoryId: 'c', name: id, slug: id, sku: id, description: '', images: [], specifications: [], variants: [], unit: 'piece', price: 100, discountPercent: 0, taxPercent: 13, stock: 1,
  status: 'ACTIVE', rating: 0, ratingCount: 0, soldCount: 0, ...extra,
}) as Product;

describe('query building', () => {
  it('sends values as parameters and refuses unknown fields', () => {
    const q = buildSelect('users', { where: [['email', '==', "x'; DROP TABLE users; --"]], limit: 1 });
    expect(q.text).not.toContain('DROP');
    expect(q.values).toEqual(["x'; DROP TABLE users; --", 1]);
    expect(() => buildSelect('users', { where: [["a' OR 1=1", '==', 1]] })).toThrow('Unknown field');
  });
  it('refuses a field without a column instead of losing it', () => {
    expect(() => encode('products', { ...product('p'), colour: 'red' })).toThrow('no column for "colour"');
    expect(() => encode('products', { ...product('p'), stock: 'many' })).toThrow('products.stock cannot hold this string');
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL store', () => {
  const store = shared as PostgresStore;
  const put = (id: string, extra: Partial<Product> = {}) => store.set('products', product(id, extra));
  beforeEach(async () => {
    await store.reset();
    await store.set('users', user('owner'));
    await store.set('categories', { ...stampOf('c'), name: 'Laptops', slug: 'laptops' });
    await store.set('vendors', {
      ...stampOf('v'), ownerUserId: 'owner', businessName: 'V', ownerName: 'V', authorizedRepresentative: 'V', email: 'v@byapari.test', phone: '', address: '', country: 'Nepal', registrationNumber: '1', categories: ['c'], brands: [], serviceAreas: [],
      status: 'VERIFIED', rating: 0, ratingCount: 0, yearsInBusiness: 1, completedContracts: 0, slug: 'v',
    });
  });

  it('filters and sorts exactly like the in-memory store', async () => {
    const docs = [
      product('a', { name: 'Zebra', stock: 10, featured: true, model: 'M', createdAt: '2026-01-02T00:00:00.000Z' }), product('b', { name: 'apple', stock: 9, featured: false, createdAt: '2026-01-10T00:00:00.000Z' }),
      product('d', { name: 'नेपाली चिया', stock: 100, createdAt: '2025-12-31T00:00:00.000Z' }), product('e', { name: 'Apple', stock: 1, price: 99.5 }),
    ];
    for (const d of docs) await store.set('products', d);
    const cases: ListOptions[] = [
      {}, { limit: 2 }, { where: [['name', '==', 'apple']] }, { where: [['name', '==', 'नेपाली चिया']] }, { where: [['stock', '==', 10]] }, { where: [['featured', '==', false]] }, { where: [['featured', '!=', true]] }, { where: [['model', '==', undefined]] },
      { where: [['name', 'in', ['Zebra', 'Apple']]] }, { where: [['stock', 'in', [1, 100]]] }, { where: [['price', 'in', [99.5]]] }, { where: [['name', 'in', []]] }, { where: [['id', 'in', ['a', 'e']]] }, { where: [['stock', '>=', 10]] }, { where: [['stock', '<', 10]] },
      { where: [['brandId', '==', '']] }, { where: [['createdAt', '>', '2026-01-01T00:00:00.000Z'], ['featured', '==', true]] }, { orderBy: ['name', 'asc'] }, { orderBy: ['stock', 'desc'], limit: 3 }, { orderBy: ['createdAt', 'desc'] },
    ];
    for (const c of cases) expect((await store.list<Product>('products', c)).map((d) => d.id), JSON.stringify(c)).toEqual(applyListOptions(structuredClone(docs), c).map((d) => d.id));
    // Inside lists: words kept in one column, and links kept in a table.
    await store.set('users', user('fan', { roles: ['CUSTOMER', 'VENDOR'], wishlist: ['b', 'a'] }));
    expect((await store.list<User>('users', { where: [['roles', 'array-contains', 'VENDOR']] })).map((u) => u.id)).toEqual(['fan']);
    expect((await store.list<User>('users', { where: [['wishlist', 'array-contains', 'a']] })).map((u) => u.wishlist)).toEqual([['b', 'a']]);
  });

  it('gives back every record of the demo data exactly as it was saved', async () => {
    await freshDb();
    let n = 0;
    for (const c of COLLECTIONS) {
      for (const before of await store.list<{ id: string }>(c)) {
        await store.set(c, before);
        expect(await store.get(c, before.id), `${c}/${before.id}`).toEqual(before);
        n++;
      }
    }
    expect(n).toBeGreaterThan(150);
  }, 60_000);

  it('updates single fields and lists, removes undefined ones and reports missing records', async () => {
    const p = await put('p', { model: 'x', images: ['1', '2'], specifications: [{ key: 'RAM', value: '16 GB' }] });
    const { model: _, ...rest } = p;
    expect(await store.update('products', 'p', { stock: 2, model: undefined })).toEqual({ ...rest, stock: 2 });
    expect(await store.update('products', 'p', { images: ['3'] })).toEqual({ ...rest, stock: 2, images: ['3'] });
    await expect(store.update('products', 'nope', { stock: 1 })).rejects.toThrow('products/nope not found');
    await put('odd', { name: 'a\0b\ud800' });
    expect(await store.get('products', 'odd')).toMatchObject({ name: 'ab\ufffd' });
  });

  it('keeps apart a refund of the whole order and one of the charges only', async () => {
    const address = { id: 'a', label: 'Home', fullName: 'A', phone: '1', province: 'Bagmati', district: 'Kathmandu', municipality: 'Kathmandu', street: 'S', country: 'Nepal' };
    await store.set('orders', {
      ...stampOf('o'), orderNumber: 'O-1', userId: 'owner', items: [], vendorIds: ['v'], address, deliveryMethod: 'STANDARD', paymentMethod: 'COD', subtotal: 0, discount: 0, tax: 0, shipping: 50, total: 50, status: 'PENDING', paymentStatus: 'PENDING', history: [],
    } satisfies Partial<Order> as Order);
    const refund = { orderId: 'o', userId: 'owner', amount: 50, reason: 'x', status: 'REQUESTED' };
    await store.set('refunds', { ...stampOf('whole'), ...refund });
    await store.set('refunds', { ...stampOf('charges'), ...refund, lines: [], shipping: 50 });
    expect((await store.get<Refund>('refunds', 'whole'))!.lines).toBeUndefined();
    expect((await store.get<Refund>('refunds', 'charges'))!.lines).toEqual([]);
  });

  it('never loses an update when many transactions change the same record', async () => {
    await put('p', { stock: 25 });
    const buy = () => store.transaction(async (tx) => {
      const p = (await tx.get<Product>('products', 'p'))!;
      if (p.stock <= 0) return false;
      tx.update('products', 'p', { stock: p.stock - 1 });
      return true;
    });
    const results = await Promise.all(Array.from({ length: 40 }, buy));
    expect(results.filter(Boolean)).toHaveLength(25);
    expect(await store.get('products', 'p')).toMatchObject({ stock: 0 });
  }, 60_000);

  it('does not freeze when many transactions also read outside themselves', async () => {
    await put('p');
    const run = (i: number) => store.transaction(async (tx) => {
      await Promise.all([tx.get('products', 'p'), store.get('products', 'p'), store.list('platformSettings')]);
      tx.set('counters', { id: `c${i}`, value: i });
    });
    await Promise.all(Array.from({ length: 60 }, (_, i) => run(i)));
    expect(await store.count('counters')).toBe(60);
  }, 60_000);

  it('saves all of a transaction or none of it', async () => {
    await put('p');
    await expect(store.transaction(async (tx) => { tx.update('products', 'p', { stock: 0 }); tx.update('products', 'missing', { stock: 0 }); })).rejects.toThrow();
    await expect(store.transaction(async (tx) => { tx.delete('products', 'p'); throw new Error('stop'); })).rejects.toThrow('stop');
    // One record with its lists belongs together too: the second image is refused, so the new name is not saved either.
    await expect(store.update('products', 'p', { name: 'new', images: ['1', null] })).rejects.toThrow();
    expect(await store.get('products', 'p')).toMatchObject({ stock: 1, name: 'p', images: [] });
  });

  it('refuses what must not exist: a second account for an email, broken links, unknown choices, negative stock', async () => {
    const made = await Promise.allSettled(['u1', 'u2'].map((id) => store.set('users', user(id, { email: 'same@byapari.test' }))));
    expect(made.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(put('p', { vendorId: 'nobody' })).rejects.toMatchObject({ code: '23503' });
    await expect(put('p', { status: 'MAYBE' as never })).rejects.toMatchObject({ code: '23514' });
    await expect(put('p', { stock: -1 })).rejects.toMatchObject({ code: '23514' });
    await expect(put('p', { price: undefined })).rejects.toMatchObject({ code: '23502' });
    await put('p');
    await store.set('carts', { ...stampOf('owner'), userId: 'owner', items: [{ productId: 'p', quantity: 1 }] });
    await expect(store.delete('products', 'p')).rejects.toMatchObject({ code: '23503' });
    expect(await store.count('products')).toBe(1);
  });

  it('keeps money to the paisa, without the small errors of computer decimals', async () => {
    await put('p', { price: 0.1 + 0.2 });
    await put('q', { price: 99_999_999_999.99 });
    expect((await store.pool.query('SELECT sum(price)::text AS s FROM products')).rows[0].s).toBe('100000000000.29');
    expect((await store.get<Product>('products', 'p'))!.price).toBe(round2(0.1 + 0.2));
  });
});
