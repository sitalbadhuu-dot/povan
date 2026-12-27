// Brings the PostgreSQL database up to date when the server starts: runs the files in migrations/ that it has not run yet, in
// order, and remembers them in schema_migrations. Everything happens in one transaction, so it works completely or changes nothing.
import fs from 'node:fs';
import type pg from 'pg';
import { fromDocuments, holdsDocuments, setDocumentsAside } from './fromDocuments';

const DIR = new URL('./migrations/', import.meta.url);
export const migrationFiles = () => fs.readdirSync(DIR).filter((f) => /^\d{4}_\w+\.sql$/.test(f)).sort();

export async function migrateDatabase(client: pg.PoolClient) {
  await client.query('BEGIN');
  try {
    // Two servers starting together must not do this at the same moment.
    await client.query('SELECT pg_advisory_xact_lock(724001)');
    await client.query("SET LOCAL client_min_messages = 'warning'");
    const old = await holdsDocuments(client);
    if (old) await setDocumentsAside(client);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name as string));
    const files = migrationFiles();
    const unknown = [...done].filter((n) => !files.includes(n));
    if (unknown.length) throw new Error(`The database was changed by a newer version of Byapari (${unknown.join(', ')}). Start that version, or restore a backup from before it.`);
    for (const f of files.filter((n) => !done.has(n))) {
      await client.query(fs.readFileSync(new URL(f, DIR), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      console.log(`Database: applied ${f}`);
    }
    if (old) console.log(`Database: moved ${await fromDocuments(client)} records into the new tables. The old ones are kept in the schema "documents_backup".`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}
