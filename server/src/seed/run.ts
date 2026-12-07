// `npm run seed` — wipes the LOCAL data file and reloads demonstration data.
import fs from 'node:fs';
import { config } from '../config';
import { initStore } from '../db';
import { LocalStore } from '../db/localStore';
import { seedDemo, DEMO_PASSWORD } from './seed';

if (config.isProd && !config.allowDemoInProduction) {
  console.error('Refusing to seed in production: demo accounts share a published password. Use `npm run create-admin` to create a real admin.');
  process.exit(1);
}
if (config.dataMode !== 'local') {
  console.error('Refusing to seed: DATA_MODE is not local. Seed a Firebase project deliberately with SEED_FIREBASE=1.');
  if (process.env.SEED_FIREBASE !== '1') process.exit(1);
}
if (config.dataMode === 'local' && fs.existsSync(config.dataFile)) fs.rmSync(config.dataFile);
const store = await initStore();
await seedDemo();
if (store instanceof LocalStore) store.flushNow();
console.log(`Demo data loaded. Sign in with e.g. procurement@byapari.test / ${DEMO_PASSWORD}`);
process.exit(0);
