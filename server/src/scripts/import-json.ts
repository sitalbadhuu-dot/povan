// `npm run import-json` copies an older data/db.json into PostgreSQL. The JSON file is only read, never changed.
// Refuses to run when the database already has accounts, so it can never mix two sets of data.
import fs from 'node:fs';
import { config } from '../config';
import { closeStore, db, initStore } from '../db';
import { PostgresStore } from '../db/postgresStore';
import { upgradeDocument } from '../db/fromDocuments';

function fail(msg: string): never {
  console.error(`import-json: ${msg}`);
  process.exit(1);
}
if (config.dataMode !== 'postgres') fail('DATA_MODE must be postgres.');
if (!fs.existsSync(config.dataFile)) fail(`${config.dataFile} was not found.`);
const data = JSON.parse(fs.readFileSync(config.dataFile, 'utf8')) as Record<string, Record<string, { id: string }>>;
const records = Object.entries(data).flatMap(([c, docs]) => Object.values(docs).map((d) => upgradeDocument(c, d)));

const store = await initStore();
if (!(store instanceof PostgresStore)) fail('PostgreSQL is not in use.');
if (await db().count('users')) fail('the database already has accounts. Import only into an empty database.');
// One transaction: either everything arrives or nothing does.
await store.transaction(async (tx) => { for (const { collection, doc } of records) tx.set(collection, doc); });
for (const c of new Set(records.map((r) => r.collection))) {
  const want = records.filter((r) => r.collection === c).length, n = await db().count(c);
  if (n !== want) fail(`${c}: expected ${want} records but found ${n}.`);
}
console.log(`import-json: copied ${records.length} records from ${config.dataFile}. Uploaded files are not copied; keep the uploads folder.`);
await closeStore();
