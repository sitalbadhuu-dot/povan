// Moves data saved by earlier versions, which kept every record as one JSON document, into the real tables.
// Runs once, inside the same transaction that creates the tables. Every record is read back and compared with the original:
// when anything is missing or different, the whole update is undone and the server does not start.
import type pg from 'pg';
import { round2 } from '../../../shared/calc';
import { sameData } from '../lib/core';
import { decode, encode, selectSql } from './layout';
import { insertRecord, QUERY_TYPES } from './postgresStore';
import { COLLECTIONS, type Collection } from './store';
import { TABLES } from './tables';

type Doc = Record<string, any> & { id: string };
const BACKUP = 'documents_backup';

export async function holdsDocuments(client: pg.PoolClient) {
  return (await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'doc'")).rowCount! > 0;
}
export async function setDocumentsAside(client: pg.PoolClient) {
  const tables = (await client.query("SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'doc'")).rows.map((r) => r.table_name as string);
  await client.query(`CREATE SCHEMA ${BACKUP}`);
  for (const t of tables) await client.query(`ALTER TABLE public."${t}" SET SCHEMA ${BACKUP}`);
}

/** All settings used to share one collection. */
const SETTINGS: Record<string, Collection> = {
  platform: 'platformSettings', accountControl: 'accountControl', construction: 'constructionSettings', promotions: 'promoSettings', email: 'emailSettings', theme: 'themeSettings', featureManagers: 'featureManagers',
};
/** Where a record from an earlier version belongs now, with the few fields filled in that every record has today. */
export function upgradeDocument(collection: string, old: Doc): { collection: Collection; doc: Doc } {
  const c = collection === 'settings' ? SETTINGS[old.id] : (COLLECTIONS as readonly string[]).includes(collection) ? collection as Collection : undefined;
  if (!c) throw new Error(`There is no table for ${collection}/${old.id}.`);
  const doc = structuredClone(old);
  if (c === 'carts') doc.createdAt ||= doc.updatedAt;
  if (c === 'homeLayouts') for (const s of doc.sections) { s.hideProducts ??= false; s.hideVendors ??= false; }
  return { collection: c, doc };
}

/** Missing, null, '' and an empty list mean the same here, and money has two decimals. */
function plain(v: unknown): unknown {
  if (Array.isArray(v)) return v.length ? v.map(plain) : undefined;
  if (v && typeof v === 'object') {
    const kept = Object.entries(v).map(([k, x]) => [k, plain(x)]).filter(([, x]) => x !== undefined);
    return kept.length ? Object.fromEntries(kept) : undefined;
  }
  if (typeof v === 'number') return round2(v) === round2(Number(v.toFixed(6))) ? Number(v.toFixed(6)) : v;
  return v === null || v === '' ? undefined : v;
}
const differences = (a: any, b: any) => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter((k) => !sameData(a?.[k], b?.[k]));

export async function fromDocuments(client: pg.PoolClient) {
  const problems: string[] = [];
  const expected = new Map<Collection, Map<string, Doc>>();
  const tables = (await client.query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [BACKUP])).rows.map((r) => r.table_name as string);
  let moved = 0;
  for (const t of tables) {
    const name = t.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase());
    for (const { doc: old } of (await client.query(`SELECT doc FROM ${BACKUP}."${t}" ORDER BY seq`)).rows as { doc: Doc }[]) {
      try {
        const { collection, doc } = upgradeDocument(name, old);
        if (expected.get(collection)?.has(doc.id)) throw new Error(`${collection}/${doc.id} is stored twice, in ${t} and in another table.`);
        const w = encode(collection, doc); // before the first statement, so a problem is reported with the others
        await insertRecord(client, collection, doc.id, w);
        const want = structuredClone(doc);
        TABLES[collection].save?.(want);
        TABLES[collection].load?.(want);
        expected.set(collection, (expected.get(collection) ?? new Map<string, Doc>()).set(doc.id, want));
        moved++;
      } catch (e) {
        // The database refuses everything after an error, so its own errors end the update here. They name no values.
        if ((e as { code?: string }).code) throw new Error(`${t}/${old.id} could not be moved: ${(e as Error).message}`);
        problems.push((e as Error).message);
      }
    }
  }
  if (problems.length) throw new Error(`Some records could not be moved:\n${[...new Set(problems)].slice(0, 30).join('\n')}`);
  // Links are checked at the end of a transaction: check them now, so a broken one is reported here.
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  for (const [c, docs] of expected) {
    const rows = (await client.query({ text: selectSql(c), rowMode: 'array', types: QUERY_TYPES })).rows as unknown[][];
    if (rows.length !== docs.size) problems.push(`${c}: ${docs.size} records before, ${rows.length} after`);
    for (const r of rows) {
      const got = plain(decode(c, r)) as Doc, want = plain(docs.get(r[0] as string)) as Doc;
      if (!sameData(got, want)) problems.push(`${c}/${r[0]} changed in: ${differences(want, got).join(', ')}`);
    }
  }
  if (problems.length) throw new Error(`The moved data is not the same as before:\n${problems.slice(0, 30).join('\n')}`);
  return moved;
}
