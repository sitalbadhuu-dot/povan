// PostgreSQL implementation: the database Byapari runs on.
//
// Every kind of record has its own table with typed columns, and its lists (order items, addresses, ...) have tables too. They
// are described in tables.ts and created by the files in migrations/. The database itself enforces links between
// tables, allowed values and uniqueness.
//
// Transactions run at SERIALIZABLE isolation and are retried when two of them collide, so stock, counters and payments
// stay correct when requests arrive together. A transaction callback can therefore run more than once: it must not
// change anything outside itself, except by starting that work again from scratch.
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { decode, encode, encodeValue, LAYOUTS, listStatements, selectSql, type Write } from './layout';
import { migrateDatabase } from './migrate';
import { COLLECTIONS, type Collection, type ListOptions, type Store, type Tx } from './store';

const table = (c: Collection) => `"${LAYOUTS[c].name}"`;
/** Numbers arrive as numbers and days as plain text. Moments become ISO strings in layout.ts. */
const PARSERS: Record<number, (v: string) => unknown> = { 20: Number, 1700: Number, 1082: (v) => v };
export const QUERY_TYPES = { getTypeParser: (oid: number, format?: 'text' | 'binary') => PARSERS[oid] ?? pg.types.getTypeParser(oid, format as 'text') } as pg.CustomTypesConfig;

export function buildSelect(c: Collection, opts: ListOptions = {}) {
  const l = LAYOUTS[c], values: unknown[] = [];
  const param = (v: unknown) => `$${values.push(v)}`;
  const column = (f: string) => { const col = f === 'id' ? undefined : l.byPath.get(f); if (!col && f !== 'id') throw new Error(`Unknown field: ${c}.${f}`); return { sql: `t."${col?.name ?? 'id'}"`, col }; };
  const conds = (opts.where ?? []).map(([f, op, v]) => {
    const list = l.listByPath.get(f);
    if (list) {
      if (op !== 'array-contains' || list.style !== 'values') throw new Error(`${c}.${f} can only be searched with array-contains`);
      return `EXISTS (SELECT 1 FROM "${list.name}" x WHERE x."${list.key[0]}" = t.id AND x."${list.cols[0].name}" = ${param(v)})`;
    }
    const { sql, col } = column(f);
    const enc = (x: unknown) => (col ? encodeValue(`${c}.${f}`, col.c, x) : x);
    switch (op) {
      // An empty text never means "has no value", except in columns that read back as ''.
      case '==': { const x = enc(v); if (v === '' && x === null && col?.c.empty !== 'blank') return 'FALSE'; return x === null ? `${sql} IS NULL` : `${sql} = ${param(x)}`; }
      case '!=': { const x = enc(v); return x === null ? `${sql} IS NOT NULL` : `${sql} IS DISTINCT FROM ${param(x)}`; }
      case 'in': return `${sql} = ANY(${param((v as unknown[]).map(enc))}::${col?.c.sql.replace(/\(.*/, '') ?? 'text'}[])`;
      case 'array-contains': return `${sql} @> ${param([v])}::text[]`;
      case '>=': case '<=': case '>': case '<': return `${sql}${col?.c.sql === 'text' ? ' COLLATE "C"' : ''} ${op} ${param(enc(v))}`;
    }
  });
  let text = selectSql(c);
  if (conds.length) text += ` WHERE ${conds.join(' AND ')}`;
  // seq is the order in which records were added. "C" compares text by character code, as JavaScript does.
  if (opts.orderBy) { const { sql, col } = column(opts.orderBy[0]); text += ` ORDER BY ${sql}${!col || col.c.sql === 'text' ? ' COLLATE "C"' : ''} ${opts.orderBy[1] === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, t.seq`; }
  else text += ' ORDER BY t.seq';
  if (opts.limit) text += ` LIMIT ${param(opts.limit)}`;
  return { text, values };
}

interface Runner { query(text: string | pg.QueryConfig | pg.QueryArrayConfig, values?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }> }
/** One connection runs one query at a time, so queries started together (Promise.all) are queued. */
function oneAtATime(client: pg.PoolClient): Runner {
  let last: Promise<unknown> = Promise.resolve();
  return { query: (text, values) => { const run = last.then(() => client.query(text as string, values)); last = run.catch(() => undefined); return run; } };
}
const rowsOf = async (q: Runner, text: string, values: unknown[] = []) => (await q.query({ text, values, rowMode: 'array', types: QUERY_TYPES })).rows as unknown[][];
const read = {
  get: async <T>(q: Runner, c: Collection, id: string) => { const [r] = await rowsOf(q, `${selectSql(c)} WHERE t.id = $1`, [id]); return (r ? decode(c, r) : null) as T | null; },
  list: async <T>(q: Runner, c: Collection, opts?: ListOptions) => { const { text, values } = buildSelect(c, opts); return (await rowsOf(q, text, values)).map((r) => decode(c, r) as T); },
};

/** Adds a record that does not exist yet, or puts it in place of the one with the same id. */
export async function insertRecord(q: Runner, c: Collection, id: string, w: Write) {
  const cols = w.cols.map((x) => `"${x}"`);
  const change = cols.length ? `UPDATE SET ${cols.map((x) => `${x} = EXCLUDED.${x}`).join(', ')}` : 'UPDATE SET id = EXCLUDED.id';
  const r = await q.query(`INSERT INTO ${table(c)} (${['id', ...cols].join(', ')}) VALUES (${['$1', ...cols.map((_, i) => `$${i + 2}`)].join(', ')}) ON CONFLICT (id) DO ${change} RETURNING (xmax = 0) AS fresh`, [id, ...w.values]);
  for (const s of listStatements(id, w.lists, r.rows[0].fresh as boolean)) await q.query(s.text, s.values);
}
async function updateRecord(q: Runner, c: Collection, id: string, w: Write) {
  // Without a changed column the record is only locked, so that two changes of the same list wait for each other.
  const r = w.cols.length
    ? await q.query(`UPDATE ${table(c)} SET ${w.cols.map((x, i) => `"${x}" = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...w.values])
    : await q.query(`SELECT 1 FROM ${table(c)} WHERE id = $1 FOR UPDATE`, [id]);
  if (!r.rowCount) throw new Error(`${c}/${id} not found`);
  for (const s of listStatements(id, w.lists, false)) await q.query(s.text, s.values);
}
const deleteRecord = (q: Runner, c: Collection, id: string) => q.query(`DELETE FROM ${table(c)} WHERE id = $1`, [id]);

const MAX_ATTEMPTS = 12;
/** 40001 serialization failure, 40P01 deadlock: nothing was saved, and running the transaction again is safe. */
const retryable = (e: unknown) => ['40001', '40P01'].includes((e as { code?: string }).code ?? '');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  readonly pool: pg.Pool;
  /**
   * The transaction the current code runs inside, if any. Helpers called from a transaction (such as getSettings) read
   * with db() instead of tx; they must share its connection, or enough simultaneous checkouts would each hold one
   * connection while waiting for a second, and none could finish.
   */
  private current = new AsyncLocalStorage<{ runner: Runner; open: boolean }>();
  private get reader(): Runner { const t = this.current.getStore(); return t?.open ? t.runner : this.pool; }

  constructor(private url: string, opts: { max?: number; ssl?: boolean } = {}) {
    this.pool = new pg.Pool({ connectionString: url, max: opts.max ?? 10, connectionTimeoutMillis: 10_000, ...(opts.ssl ? { ssl: { rejectUnauthorized: true } } : {}) });
    // An idle connection can drop when the database restarts; the pool replaces it, so this must not stop the server.
    this.pool.on('error', (e) => console.error('database connection lost:', e.message));
  }

  /** Waits for the database, then brings its tables up to date (see migrate.ts). */
  async init({ waitMs = 30_000, createDatabase = false } = {}) {
    const until = Date.now() + waitMs;
    for (;;) {
      try { await this.pool.query('SELECT 1'); break; } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === '3D000' && createDatabase) { await this.createDatabase(); continue; }
        // A wrong password or missing database will not fix itself; anything else may be the database still starting.
        if (['28P01', '28000', '3D000'].includes(code ?? '') || Date.now() > until) throw e;
        await sleep(1000);
      }
    }
    const client = await this.pool.connect();
    try { await migrateDatabase(client); } finally { client.release(); }
    return this;
  }

  private async createDatabase() {
    const u = new URL(this.url);
    const name = decodeURIComponent(u.pathname.slice(1));
    u.pathname = '/postgres';
    const admin = new pg.Client({ connectionString: u.toString() });
    await admin.connect();
    try { await admin.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`); } catch (e) { if ((e as { code?: string }).code !== '42P04') throw e; } finally { await admin.end(); }
  }

  get<T>(c: Collection, id: string) { return read.get<T>(this.reader, c, id); }
  list<T>(c: Collection, opts?: ListOptions) { return read.list<T>(this.reader, c, opts); }
  async count(c: Collection) { return Number((await this.reader.query(`SELECT count(*) AS n FROM ${table(c)}`)).rows[0].n); }
  async set<T extends { id: string }>(c: Collection, doc: T) { const w = encode(c, doc); await this.write(w.lists.length > 0, (q) => insertRecord(q, c, doc.id, w)); return doc; }
  update<T>(c: Collection, id: string, patch: Record<string, unknown>) {
    const w = encode(c, patch, true);
    return this.write(w.lists.length > 0, async (q) => { await updateRecord(q, c, id, w); return (await read.get<T>(q, c, id))!; });
  }
  async delete(c: Collection, id: string) { await this.write(false, (q) => deleteRecord(q, c, id)); }
  /** Several statements belong together, so they are saved together. One alone needs no transaction. */
  private write<R>(several: boolean, run: (q: Runner) => Promise<R>): Promise<R> {
    return this.retry(async () => {
      if (!several) return run(this.pool);
      const client = await this.pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('BEGIN');
        const out = await run(client);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch((x: Error) => { broken = x; });
        throw e;
      } finally { client.release(broken); }
    });
  }

  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return this.retry(async () => {
      const client = await this.pool.connect();
      const scope = { runner: oneAtATime(client), open: true };
      const q = scope.runner;
      let broken: Error | undefined;
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        const writes: (() => Promise<unknown>)[] = [];
        const tx: Tx = {
          get: (c, id) => read.get(q, c, id),
          list: (c, opts) => read.list(q, c, opts),
          // Turned into columns now, so a later change to the object does not alter what is saved.
          set: (c, doc) => { const w = encode(c, doc); writes.push(() => insertRecord(q, c, doc.id, w)); },
          update: (c, id, patch) => { const w = encode(c, patch, true); writes.push(() => updateRecord(q, c, id, w)); },
          delete: (c, id) => { writes.push(() => deleteRecord(q, c, id)); },
        };
        const result = await this.current.run(scope, () => fn(tx));
        for (const w of writes) await w();
        await q.query('COMMIT');
        return result;
      } catch (e) {
        await q.query('ROLLBACK').catch((x: Error) => { broken = x; });
        throw e;
      } finally { scope.open = false; client.release(broken); }
    });
  }

  private async retry<R>(run: () => Promise<R>): Promise<R> {
    for (let attempt = 1; ; attempt++) {
      try { return await run(); } catch (e) {
        if (!retryable(e) || attempt >= MAX_ATTEMPTS) throw e;
        await sleep(Math.random() * Math.min(10 * 2 ** attempt, 400));
      }
    }
  }

  async ping() { await this.pool.query('SELECT 1'); }
  async close() { await this.pool.end(); }
  /** Empties every table. Used only by the tests and by `npm run seed`, which is refused in production. */
  async reset() { await this.pool.query(COLLECTIONS.map((c) => `DELETE FROM ${table(c)}`).join('; ')); }
}
