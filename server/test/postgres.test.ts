// The PostgreSQL store itself: filters, transactions under pressure, and database rules. Needs TEST_DATABASE_URL.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyListOptions, type ListOptions } from '../src/db/store';
import { buildSelect, PostgresStore } from '../src/db/postgresStore';
import { store as shared } from './helpers';

describe('query building', () => {
  it('sends values as parameters and refuses unsafe field names', () => {
    const q = buildSelect('users', { where: [['email', '==', "x'; DROP TABLE users; --"]], limit: 1 });
    expect(q.text).not.toContain('DROP');
    expect(q.values).toEqual(["x'; DROP TABLE users; --", 1]);
    expect(() => buildSelect('users', { where: [["a' OR 1=1", '==', 1]] })).toThrow('Invalid field name');
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL store', () => {
  const store = shared as PostgresStore;
  beforeEach(() => store.reset());
  const put = (id: string, x: Record<string, unknown>) => store.set('products', { id, ...x });

  it('filters and sorts exactly like the in-memory store', async () => {
    const docs = [
      { id: 'a', name: 'Zebra', n: 10, on: true, tags: ['x', 'y'], day: '2026-01-02', deep: { k: 'v' } },
      { id: 'b', name: 'apple', n: 9, on: false, tags: [], day: '2026-01-10' },
      { id: 'c', name: 'नेपाली चिया', n: 100, tags: ['y'], day: '2025-12-31' },
      { id: 'd', name: 'Apple', n: 1, on: null, tags: 'y' },
    ];
    for (const { id, ...x } of docs) await put(id, x);
    const cases: ListOptions[] = [
      {}, { limit: 2 }, { where: [['name', '==', 'apple']] }, { where: [['name', '==', 'नेपाली चिया']] }, { where: [['n', '==', 10]] }, { where: [['on', '==', false]] },
      { where: [['on', '!=', true]] }, { where: [['on', '==', undefined]] }, { where: [['name', 'in', ['Zebra', 'Apple']]] }, { where: [['n', 'in', [1, 100]]] }, { where: [['name', 'in', []]] },
      { where: [['tags', 'array-contains', 'y']] }, { where: [['n', '>=', 10]] }, { where: [['n', '<', 10]] }, { where: [['deep.k', '==', 'v']] },
      { where: [['day', '>', '2026-01-01'], ['on', '==', true]] }, { orderBy: ['name', 'asc'] }, { orderBy: ['n', 'desc'], limit: 3 },
    ];
    for (const c of cases) expect((await store.list<{ id: string }>('products', c)).map((d) => d.id), JSON.stringify(c)).toEqual(applyListOptions(structuredClone(docs) as { id: string }[], c).map((d) => d.id));
  });

  it('updates single fields, removes undefined ones and reports missing records', async () => {
    await put('p', { name: 'A', note: 'x', stock: 1 });
    expect(await store.update('products', 'p', { stock: 2, note: undefined })).toEqual({ id: 'p', name: 'A', stock: 2 });
    await expect(store.update('products', 'nope', { stock: 1 })).rejects.toThrow('products/nope not found');
    await put('odd', { name: 'a\0b\ud800' });
    expect(await store.get('products', 'odd')).toMatchObject({ name: 'ab\ufffd' });
  });

  it('never loses an update when many transactions change the same record', async () => {
    await put('p', { stock: 25 });
    const buy = () => store.transaction(async (tx) => {
      const p = (await tx.get<{ stock: number }>('products', 'p'))!;
      if (p.stock <= 0) return false;
      tx.update('products', 'p', { stock: p.stock - 1 });
      return true;
    });
    const results = await Promise.all(Array.from({ length: 40 }, buy));
    expect(results.filter(Boolean)).toHaveLength(25);
    expect(await store.get('products', 'p')).toMatchObject({ stock: 0 });
  }, 60_000);

  it('does not freeze when many transactions also read outside themselves', async () => {
    await put('p', { stock: 1 });
    const run = (i: number) => store.transaction(async (tx) => {
      await Promise.all([tx.get('products', 'p'), store.get('products', 'p'), store.list('settings')]);
      tx.set('counters', { id: `c${i}`, value: i });
    });
    await Promise.all(Array.from({ length: 60 }, (_, i) => run(i)));
    expect(await store.count('counters')).toBe(60);
  }, 60_000);

  it('saves all of a transaction or none of it', async () => {
    await put('p', { stock: 1 });
    await expect(store.transaction(async (tx) => { tx.update('products', 'p', { stock: 0 }); tx.update('products', 'missing', { stock: 0 }); })).rejects.toThrow();
    await expect(store.transaction(async (tx) => { tx.delete('products', 'p'); throw new Error('stop'); })).rejects.toThrow('stop');
    expect(await store.get('products', 'p')).toMatchObject({ stock: 1 });
  });

  it('allows one account per email, even when two sign-ups arrive together', async () => {
    const made = await Promise.allSettled(['u1', 'u2'].map((id) => store.set('users', { id, email: 'same@byapari.test' })));
    expect(made.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await store.count('users')).toBe(1);
  });
});
