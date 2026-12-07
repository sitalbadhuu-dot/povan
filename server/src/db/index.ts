import { config } from '../config';
import { LocalStore } from './localStore';
import type { Store } from './store';

let store: Store | null = null;

export async function initStore(override?: Store): Promise<Store> {
  if (override) return (store = override);
  if (store) return store;
  if (config.dataMode === 'firebase') {
    const { getAdmin } = await import('../lib/firebaseAdmin');
    const { FirestoreStore } = await import('./firestoreStore');
    const { getFirestore } = await import('firebase-admin/firestore');
    store = new FirestoreStore(getFirestore(getAdmin()));
  } else {
    store = new LocalStore(config.dataFile);
  }
  return store;
}

export function db(): Store {
  if (!store) throw new Error('Store not initialised');
  return store;
}

export * from './store';
