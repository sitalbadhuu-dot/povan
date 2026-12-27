// PostgreSQL implementation: the database Byapari runs on.
//
// Every collection is its own table: `id` (primary key), `doc` (the record as JSONB), `seq` (insertion order) and
// `updated_at`. The fields the app filters by are indexed (see INDEXES), and rules that must never be broken, such as
// one account per email, are UNIQUE indexes enforced by the database itself.
//
// Transactions run at SERIALIZABLE isolation and are retried when two of them collide, so stock, counters and payments
// stay correct when requests arrive together. A transaction callback can therefore run more than once: it must not
// change anything outside itself, except by starting that work again from scratch.
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { COLLECTIONS, type Collection, type ListOptions, type Store, type Tx } from './store';

/** Fields used in `where` filters. Text fields get a B-tree index; ARRAY fields get a GIN index for `array-contains`. */
const INDEXES: Partial<Record<Collection, string[]>> = {
  users: ['vendorId', 'firebaseUid', 'organizationId'],
  organizationMembers: ['organizationId', 'userId'],
  vendors: ['status', 'slug', 'registrationNumber'],
  vendorDocuments: ['vendorId'],
  categories: ['parentId'],
  products: ['vendorId', 'categoryId', 'status', 'slug'],
  reviews: ['productId', 'userId'],
  coupons: ['code'],
  orders: ['userId', 'checkoutId', 'couponId', 'couponCode', 'createdAt'],
  payments: ['targetId', 'ref', 'gatewayRef', 'kind'],
  refunds: ['orderId', 'userId'],
  requirements: ['status'],
  requirementInvitations: ['requirementId', 'vendorId'],
  requirementQuestions: ['requirementId'],
  requirementAmendments: ['requirementId'],
  bids: ['requirementId', 'vendorId'],
  bidRevisions: ['bidId'],
  evaluations: ['requirementId'],
  evaluationScores: ['requirementId'],
  approvals: ['requirementId'],
  purchaseOrders: ['vendorId'],
  goodsReceipts: ['purchaseOrderId'],
  invoices: ['purchaseOrderId'],
  notifications: ['userId'],
  outbox: ['status'],
  auditLogs: ['entity', 'createdAt'],
  errorLogs: ['day'],
  productQuestions: ['productId', 'vendorId', 'userId'],
  clarifications: ['requirementId', 'bidId'],
  tickets: ['type'],
  ledgerEntries: ['vendorId', 'orderId'],
  deliveryRates: ['partnerId'],
  settlements: ['vendorId'],
  customerInvoices: ['userId'],
  constructionProfiles: ['vendorId', 'verification'],
  constructionRequirements: ['customerUserId', 'status'],
  constructionQuotes: ['requirementId', 'vendorId'],
  constructionMessages: ['requirementId'],
  constructionAwards: ['requirementId', 'quoteId'],
  promotions: ['ownerVendorId'],
  promoSeen: ['day'],
  demandStats: ['day'],
  bulkOffers: ['vendorId', 'buyerUserId'],
};
const ARRAY_INDEXES: Partial<Record<Collection, string[]>> = {
  users: ['roles'], orders: ['vendorIds'], payments: ['targetIds'], tickets: ['partyUserIds'],
};
const UNIQUE: Partial<Record<Collection, string[]>> = { users: ['email'], orders: ['orderNumber'] };

/** purchaseOrders -> purchase_orders */
export const tableName = (c: Collection) => c.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const table = (c: Collection) => `"${tableName(c)}"`;

/** Field names are written into the SQL, so only plain names (with dots for nested fields) are accepted. */
function path(field: string) {
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/.test(field)) throw new Error(`Invalid field name: ${field}`);
  return field.split('.');
}
const jsonAt = (field: string) => { const p = path(field); return p.length === 1 ? `(doc -> '${p[0]}')` : `(doc #> '{${p.join(',')}}')`; };
/** "C" collation compares by character code, like JavaScript does, whatever the server's language is. */
const textAt = (field: string) => { const p = path(field); return `(${p.length === 1 ? `(doc ->> '${p[0]}')` : `(doc #>> '{${p.join(',')}}')`} COLLATE "C")`; };

export function schemaSql() {
  const out: string[] = [];
  for (const c of COLLECTIONS) {
    const t = tableName(c);
    out.push(`CREATE TABLE IF NOT EXISTS "${t}" (id text PRIMARY KEY, seq bigint GENERATED ALWAYS AS IDENTITY, doc jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), CHECK (doc ->> 'id' = id));`);
    out.push(`CREATE INDEX IF NOT EXISTS "${t}_seq_idx" ON "${t}" (seq);`);
    const index = (f: string, unique: boolean) => out.push(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "${t}_${f.toLowerCase()}_${unique ? 'key' : 'idx'}" ON "${t}" (${textAt(f)});`);
    for (const f of INDEXES[c] ?? []) index(f, false);
    for (const f of UNIQUE[c] ?? []) index(f, true);
    for (const f of ARRAY_INDEXES[c] ?? []) out.push(`CREATE INDEX IF NOT EXISTS "${t}_${f.toLowerCase()}_gin" ON "${t}" USING gin (${jsonAt(f)} jsonb_path_ops);`);
  }
  return out.join('\n');
}

/** PostgreSQL refuses NUL characters and broken emoji halves in JSON, so they are cleaned instead of failing the request. */
const clean = (_k: string, v: unknown) => (typeof v === 'string' ? (v.replaceAll('\0', '') as string & { toWellFormed(): string }).toWellFormed() : v);
const toJson = (v: unknown) => JSON.stringify(v, clean);

export function buildSelect(c: Collection, opts: ListOptions = {}) {
  const values: unknown[] = [];
  const param = (v: unknown) => `$${values.push(v)}`;
  const conds = (opts.where ?? []).map(([f, op, v]) => {
    switch (op) {
      case '==':
        if (v === undefined) return `${jsonAt(f)} IS NULL`;
        return typeof v === 'string' ? `${textAt(f)} = ${param(v)}` : `${jsonAt(f)} = ${param(toJson(v))}::jsonb`;
      case '!=': return v === undefined ? `${jsonAt(f)} IS NOT NULL` : `${jsonAt(f)} IS DISTINCT FROM ${param(toJson(v))}::jsonb`;
      case 'in': {
        const list = v as unknown[];
        return list.every((x) => typeof x === 'string') ? `${textAt(f)} = ANY(${param(list)}::text[])` : `${jsonAt(f)} = ANY(${param(list.map((x) => toJson(x)))}::jsonb[])`;
      }
      case 'array-contains': return `(jsonb_typeof(${jsonAt(f)}) = 'array' AND ${jsonAt(f)} @> ${param(toJson([v]))}::jsonb)`;
      case '>=': case '<=': case '>': case '<':
        return typeof v === 'number'
          ? `(CASE WHEN jsonb_typeof(${jsonAt(f)}) = 'number' THEN ${jsonAt(f)}::numeric END) ${op} ${param(v)}`
          : `${textAt(f)} ${op} ${param(v)}`;
    }
  });
  let text = `SELECT doc FROM ${table(c)}`;
  if (conds.length) text += ` WHERE ${conds.join(' AND ')}`;
  // jsonb order would put numbers after text; within one field the values share a type, so text order is only used for text.
  if (opts.orderBy) {
    const [f, dir] = opts.orderBy;
    const d = dir === 'desc' ? 'DESC NULLS LAST' : 'ASC NULLS LAST';
    text += ` ORDER BY (CASE WHEN jsonb_typeof(${jsonAt(f)}) = 'number' THEN ${jsonAt(f)}::numeric END) ${d}, ${textAt(f)} ${d}, seq`;
  } else text += ' ORDER BY seq';
  if (opts.limit) text += ` LIMIT ${param(opts.limit)}`;
  return { text, values };
}

interface Runner { query(text: string | { text: string; values: unknown[] }, values?: unknown[]): Promise<pg.QueryResult> }
/** One connection runs one query at a time, so queries started together (Promise.all) are queued. */
function oneAtATime(client: pg.PoolClient): Runner {
  let last: Promise<unknown> = Promise.resolve();
  return { query: (text, values) => { const run = last.then(() => client.query(text as string, values)); last = run.catch(() => undefined); return run; } };
}
const read = {
  get: async <T>(q: Runner, c: Collection, id: string) => ((await q.query(`SELECT doc FROM ${table(c)} WHERE id = $1`, [id])).rows[0]?.doc ?? null) as T | null,
  list: async <T>(q: Runner, c: Collection, opts?: ListOptions) => (await q.query(buildSelect(c, opts))).rows.map((r) => r.doc as T),
};
const write = {
  set: (q: Runner, c: Collection, doc: { id: string }) =>
    q.query(`INSERT INTO ${table(c)} (id, doc) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`, [doc.id, toJson(doc)]),
  update: async <T>(q: Runner, c: Collection, id: string, patch: Record<string, unknown>) => {
    // A field set to undefined is removed, the same as in the in-memory store.
    const removed = Object.keys(patch).filter((k) => patch[k] === undefined);
    const r = await q.query(`UPDATE ${table(c)} SET doc = (doc - $2::text[]) || $3::jsonb, updated_at = now() WHERE id = $1 RETURNING doc`, [id, removed, toJson(patch)]);
    if (!r.rowCount) throw new Error(`${c}/${id} not found`);
    return r.rows[0].doc as T;
  },
  delete: (q: Runner, c: Collection, id: string) => q.query(`DELETE FROM ${table(c)} WHERE id = $1`, [id]),
};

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

  /** Waits for the database, then creates any missing tables and indexes. Never drops or changes existing data. */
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
    try {
      await client.query('BEGIN');
      // Two servers starting together must not create the same table at the same moment.
      await client.query('SELECT pg_advisory_xact_lock(724001)');
      await client.query("SET LOCAL client_min_messages = 'warning'");
      await client.query(schemaSql());
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => undefined); throw e; } finally { client.release(); }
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
  async set<T extends { id: string }>(c: Collection, doc: T) { await this.retry(() => write.set(this.pool, c, doc)); return doc; }
  update<T>(c: Collection, id: string, patch: Record<string, unknown>) { return this.retry(() => write.update<T>(this.pool, c, id, patch)); }
  async delete(c: Collection, id: string) { await this.retry(() => write.delete(this.pool, c, id)); }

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
          // Copied now, so a later change to the object does not alter what is saved.
          set: (c, doc) => { const d = structuredClone(doc); writes.push(() => write.set(q, c, d)); },
          update: (c, id, patch) => { const p = structuredClone(patch); writes.push(() => write.update(q, c, id, p)); },
          delete: (c, id) => { writes.push(() => write.delete(q, c, id)); },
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
  async reset() { await this.pool.query(`TRUNCATE ${COLLECTIONS.map(table).join(', ')} RESTART IDENTITY`); }
}
