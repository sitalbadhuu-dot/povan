// The database's own history: the migration files build exactly what tables.ts describes, and data saved by earlier versions
// as JSON documents arrives complete or not at all. Needs TEST_DATABASE_URL; uses databases of its own next to it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { snake } from '../src/db/columns';
import { initStore } from '../src/db';
import { schemaSql } from '../src/db/layout';
import { LocalStore } from '../src/db/localStore';
import { migrationFiles } from '../src/db/migrate';
import { PostgresStore } from '../src/db/postgresStore';
import { COLLECTIONS, type Store } from '../src/db/store';
import { seedDemo } from '../src/seed/seed';
import { store as shared } from './helpers';

const base = process.env.TEST_DATABASE_URL;
const urlOf = (suffix: string) => { const u = new URL(base!); u.pathname += suffix; return u.toString(); };
const open: PostgresStore[] = [];
const made = new Set<string>();
/** A database of its own: empty, or a copy of another one. */
async function emptyDb(suffix: string, copyOf?: string) {
  const name = new URL(urlOf(suffix)).pathname.slice(1);
  await (shared as PostgresStore).pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await (shared as PostgresStore).pool.query(`CREATE DATABASE "${name}"${copyOf ? ` TEMPLATE "${copyOf}"` : ''}`);
  made.add(name);
  const s = new PostgresStore(urlOf(suffix));
  open.push(s);
  return s;
}
const names = async (pool: pg.Pool, schema: string) => (await pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1', [schema])).rows.map((r) => r.table_name as string);

describe.skipIf(!base)('database migrations', () => {
  afterAll(async () => {
    await Promise.all(open.map((s) => s.close()));
    for (const name of made) await (shared as PostgresStore).pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await initStore(shared);
  }, 180_000);

  it('build the tables that tables.ts describes', async () => {
    const [migrated, described] = [await emptyDb('_migrated'), await emptyDb('_described')];
    await migrated.init();
    await described.pool.query(schemaSql());
    const look = async (pool: pg.Pool) => ({
      columns: (await pool.query(`SELECT c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END || ' ' || a.attidentity::text || a.attgenerated::text || coalesce(pg_get_expr(d.adbin, d.adrelid), '') AS x
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped AND c.relname <> 'schema_migrations' ORDER BY 1`)).rows.map((r) => r.x),
      rules: (await pool.query(`SELECT conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) AS x FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text <> 'schema_migrations' ORDER BY 1`)).rows.map((r) => r.x),
      indexes: (await pool.query(`SELECT indexdef AS x FROM pg_indexes WHERE schemaname = 'public' AND tablename <> 'schema_migrations' ORDER BY 1`)).rows.map((r) => r.x),
    });
    const [a, b] = [await look(migrated.pool), await look(described.pool)];
    expect(a.columns.length).toBeGreaterThan(1000);
    // Different? Add the next file in db/migrations/ with the ALTER TABLE statements that are missing.
    expect(a).toEqual(b);
  }, 60_000);

  it('run once, and refuse a database from a newer version', async () => {
    const s = await emptyDb('_twice');
    await s.init();
    await s.init();
    expect((await s.pool.query('SELECT name FROM schema_migrations ORDER BY 1')).rows.map((r) => r.name)).toEqual(migrationFiles());
    await s.pool.query("INSERT INTO schema_migrations (name) VALUES ('9999_future.sql')");
    await expect(s.init()).rejects.toThrow('newer version');
  }, 60_000);

  describe('data from the document tables', () => {
    const SETTINGS: Record<string, string> = { platformSettings: 'platform', accountControl: 'accountControl', constructionSettings: 'construction', promoSettings: 'promotions', emailSettings: 'email', themeSettings: 'theme', featureManagers: 'featureManagers' };
    let source: Store, template: string, saved = 0;
    beforeAll(async () => {
      if (!base) return;
      source = new LocalStore(null);
      await initStore(source);
      await seedDemo();
      // One `doc` column per table, and all settings in one table.
      const old = await emptyDb('_documents');
      for (const c of COLLECTIONS) { const docs = await source.list<{ id: string }>(c); await add(old.pool, SETTINGS[c] ? 'settings' : snake(c), docs); saved += docs.length; }
      template = new URL(urlOf('_documents')).pathname.slice(1);
      await old.close();
      open.splice(open.indexOf(old), 1);
    }, 60_000);
    const add = async (pool: pg.Pool, table: string, docs: object[]) => {
      await pool.query(`CREATE TABLE IF NOT EXISTS "${table}" (id text PRIMARY KEY, seq bigserial, doc jsonb NOT NULL)`);
      await pool.query(`INSERT INTO "${table}" (id, doc) SELECT doc->>'id', doc FROM json_array_elements($1::json) WITH ORDINALITY x(d, n), LATERAL (SELECT d::jsonb AS doc) y ORDER BY n`, [JSON.stringify(docs)]);
    };
    /** A copy of the demo data in the layout of earlier versions. */
    const oldDatabase = (suffix: string) => emptyDb(suffix, template);

    it('arrives complete, in the same order, and the old tables are kept aside', async () => {
      const s = await oldDatabase('_old');
      const [u] = await source.list<{ id: string }>('users');
      // Carts used to start without a creation time.
      await add(s.pool, 'carts', [{ id: u.id, userId: u.id, items: [], createdAt: '', updatedAt: '2026-01-01T00:00:00.000Z' }]);
      await s.init();
      let after = 0;
      for (const c of COLLECTIONS) {
        const [old, now] = [await source.list<{ id: string }>(c), await s.list<{ id: string }>(c)];
        after += now.length;
        if (c === 'carts') continue;
        expect(now.map((d) => d.id), c).toEqual(old.map((d) => d.id));
        // Lists that were left out when empty stay out; everything else is the same.
        for (const [i, d] of now.entries()) expect(d, `${c}/${d.id}`).toMatchObject(JSON.parse(JSON.stringify(old[i])));
      }
      expect(after).toBe(saved + 1);
      expect(await s.get('carts', u.id)).toMatchObject({ createdAt: '2026-01-01T00:00:00.000Z' });
      expect(await names(s.pool, 'documents_backup')).toContain('users');
      await s.init(); // starting again changes nothing
      expect(await s.count('users')).toBe(await source.count('users'));
    }, 60_000);

    it.each([
      ['a link to something that does not exist', 'reviews', { id: 'bad', productId: 'gone', userId: 'gone', userName: 'x', rating: 5, comment: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }, /reviews/],
      ['a field without a column', 'brands', { id: 'bad', name: 'x', slug: 'x', colour: 'red', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }, /no column for "colour"/],
      ['a record nobody knows', 'milestones', { id: 'bad' }, /no table for milestones\/bad/],
    ])('changes nothing at all when there is %s', async (_name, table, doc, message) => {
      const s = await oldDatabase(`_broken_${table}`);
      await add(s.pool, table, [doc]);
      const before = await names(s.pool, 'public');
      await expect(s.init()).rejects.toThrow(message);
      expect(await names(s.pool, 'public')).toEqual(before);
      expect(await names(s.pool, 'documents_backup')).toEqual([]);
      expect((await s.pool.query('SELECT count(*)::int AS n FROM users WHERE doc IS NOT NULL')).rows[0].n).toBe(await source.count('users'));
    }, 60_000);
  });
});
