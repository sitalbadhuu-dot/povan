// `npm run seed` — wipes the development database and reloads demonstration data.
import fs from 'node:fs';
import { config } from '../config';
import { closeStore, initStore } from '../db';
import { PostgresStore } from '../db/postgresStore';
import { ensureSuperAdmin } from '../lib/bootstrap';
import { seedDemo, DEMO_PASSWORD } from './seed';

if (config.isProd && !config.allowDemoInProduction) {
  console.error('Refusing to seed in production: demo accounts share a published password. Use `npm run create-admin` to create a real admin.');
  process.exit(1);
}
if (config.dataMode === 'firebase') {
  console.error('Refusing to seed: DATA_MODE is firebase. Seed a Firebase project deliberately with SEED_FIREBASE=1.');
  if (process.env.SEED_FIREBASE !== '1') process.exit(1);
}
if (config.dataMode === 'local' && fs.existsSync(config.dataFile)) fs.rmSync(config.dataFile);
const store = await initStore();
if (store instanceof PostgresStore) await store.reset();
await seedDemo();
await ensureSuperAdmin();
await closeStore();
console.log(`Demo data loaded. Sign in with e.g. procurement@byapari.test / ${DEMO_PASSWORD}`);
process.exit(0);
