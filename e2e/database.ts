// The end-to-end run has its own database. It is emptied at every start, so its name is fixed and it must be on this computer.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

export const ROOT = path.resolve(__dirname, '..');
export const PORT = 4790;
export const SITE = `http://localhost:${PORT}`;
const NAME = 'byapari_e2e';

/** Settings from the .env files, without putting them into this program's environment. */
export function envFiles(): Record<string, string> {
  const read = (f: string) => (fs.existsSync(f) ? dotenv.parse(fs.readFileSync(f)) : {});
  return { ...read(path.join(ROOT, '.env')), ...read(path.join(ROOT, 'server', '.env')) };
}

export function databaseUrl(name = NAME) {
  const from = process.env.E2E_DATABASE_URL || envFiles().DATABASE_URL;
  if (!from) throw new Error('No database: set DATABASE_URL in .env (see README) or E2E_DATABASE_URL.');
  const url = new URL(from);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('The end-to-end tests only use a database on this computer.');
  url.pathname = `/${name}`;
  return url.toString();
}

async function sql(text: string, values: unknown[] = [], name?: string) {
  const c = new pg.Client({ connectionString: databaseUrl(name) });
  await c.connect().catch((e) => { throw new Error(`PostgreSQL does not answer (${e.code ?? e.message}). Start it with: npm run db:up`); });
  try { return await c.query(text, values); } finally { await c.end(); }
}

export async function emptyDatabase() {
  await sql(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`, [], 'postgres');
  await sql(`CREATE DATABASE ${NAME}`, [], 'postgres');
  // Nothing here has to survive a power cut, so a busy disk does not slow the tests down.
  await sql(`ALTER DATABASE ${NAME} SET synchronous_commit = off`, [], 'postgres');
}

/** Bidding runs for days. This moves one requirement's deadline into the past, as if the time had gone by. */
export async function passDeadline(requirementId: string) {
  const r = await sql(`UPDATE requirements SET bid_deadline = now() - interval '1 minute', bid_opening_at = now() - interval '1 minute' WHERE id = $1`, [requirementId]);
  if (r.rowCount !== 1) throw new Error(`Requirement ${requirementId} is not in the test database.`);
}
