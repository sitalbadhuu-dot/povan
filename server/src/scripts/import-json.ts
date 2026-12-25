// `npm run import-json` copies an older data/db.json into PostgreSQL. The JSON file is only read, never changed.
// Refuses to run when the database already has accounts, so it can never mix two sets of data.
import fs from 'node:fs';
import { config } from '../config';
import { closeStore, db, initStore } from '../db';
import { PostgresStore } from '../db/postgresStore';
import { COLLECTIONS, type Collection } from '../db/store';

function fail(msg: string): never {
  console.error(`import-json: ${msg}`);
  process.exit(1);
}
if (config.dataMode !== 'postgres') fail('DATA_MODE must be postgres.');
if (!fs.existsSync(config.dataFile)) fail(`${config.dataFile} was not found.`);
const data = JSON.parse(fs.readFileSync(config.dataFile, 'utf8')) as Record<string, Record<string, { id: string }>>;
const unknown = Object.keys(data).filter((k) => !(COLLECTIONS as readonly string[]).includes(k));
if (unknown.length) fail(`the file has collections this version does not know: ${unknown.join(', ')}`);

const store = await initStore();
if (!(store instanceof PostgresStore)) fail('PostgreSQL is not in use.');
if (await db().count('users')) fail('the database already has accounts. Import only into an empty database.');
// One transaction: either everything arrives or nothing does.
const total = await store.transaction(async (tx) => {
  let n = 0;
  for (const [c, docs] of Object.entries(data)) for (const d of Object.values(docs)) { tx.set(c as Collection, d); n++; }
  return n;
});
for (const [c, docs] of Object.entries(data)) {
  const n = await db().count(c as Collection);
  if (n !== Object.keys(docs).length) fail(`${c}: expected ${Object.keys(docs).length} records but found ${n}.`);
}
console.log(`import-json: copied ${total} records from ${config.dataFile}. Uploaded files are not copied; keep the uploads folder.`);
await closeStore();
