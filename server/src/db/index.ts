import { config } from '../config';
import { LocalStore } from './localStore';
import { PostgresStore } from './postgresStore';
import type { Store } from './store';

let store: Store | null = null;

export async function initStore(override?: Store): Promise<Store> {
  if (override) return (store = override);
  if (store) return store;
  if (config.dataMode === 'postgres') {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not set. Start PostgreSQL with `npm run db:up` and see .env.example, or set DATA_MODE=local to use a JSON file for a quick trial.');
    // Development only: a missing database (for example byapari_dev) is created. In production that would hide a wrong setting.
    store = await new PostgresStore(config.databaseUrl, { ssl: config.databaseSsl, max: config.databasePoolSize }).init({ createDatabase: !config.isProd });
  } else if (config.dataMode === 'firebase') {
    const { getAdmin } = await import('../lib/firebaseAdmin');
    const { FirestoreStore } = await import('./firestoreStore');
    const { getFirestore } = await import('firebase-admin/firestore');
    store = new FirestoreStore(getFirestore(getAdmin()));
  } else {
    store = new LocalStore(config.dataFile);
  }
  return store;
}

/** Finishes open work and disconnects. Used on shutdown and at the end of scripts. */
export async function closeStore() {
  if (store instanceof LocalStore) store.flushNow();
  if (store instanceof PostgresStore) await store.close();
  store = null;
}

export function db(): Store {
  if (!store) throw new Error('Store not initialised');
  return store;
}

export * from './store';
