// Cloud Firestore implementation, used when FIREBASE_PROJECT_ID and a service account are configured.
// The server talks to Firestore with the Admin SDK; browsers are denied direct access to private
// collections by Firestore rules (set in the Firebase project), so every sensitive read/write goes through the API.
import type { Firestore, Query, Transaction } from 'firebase-admin/firestore';
import type { Collection, ListOptions, Store, Tx } from './store';

function buildQuery(db: Firestore, col: Collection, opts: ListOptions = {}): Query {
  let q: Query = db.collection(col);
  for (const [f, op, v] of opts.where ?? []) q = q.where(f, op, v);
  if (opts.orderBy) q = q.orderBy(opts.orderBy[0], opts.orderBy[1]);
  if (opts.limit) q = q.limit(opts.limit);
  return q;
}

export class FirestoreStore implements Store {
  readonly kind = 'firebase' as const;
  constructor(private db: Firestore) {}

  async get<T>(col: Collection, id: string) {
    const s = await this.db.collection(col).doc(id).get();
    return s.exists ? (s.data() as T) : null;
  }
  async list<T>(col: Collection, opts?: ListOptions) {
    const s = await buildQuery(this.db, col, opts).get();
    return s.docs.map((d) => d.data() as T);
  }
  async count(col: Collection) {
    const s = await this.db.collection(col).count().get();
    return s.data().count;
  }
  async set<T extends { id: string }>(col: Collection, doc: T) {
    await this.db.collection(col).doc(doc.id).set(JSON.parse(JSON.stringify(doc)));
    return doc;
  }
  async update<T>(col: Collection, id: string, patch: Record<string, unknown>) {
    const ref = this.db.collection(col).doc(id);
    await ref.update(JSON.parse(JSON.stringify(patch)));
    return (await ref.get()).data() as T;
  }
  async delete(col: Collection, id: string) {
    await this.db.collection(col).doc(id).delete();
  }
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return this.db.runTransaction(async (t: Transaction) => {
      const writes: ((t: Transaction) => void)[] = [];
      const tx: Tx = {
        get: async <T>(col: Collection, id: string) => {
          const s = await t.get(this.db.collection(col).doc(id));
          return s.exists ? (s.data() as T) : null;
        },
        list: async <T>(col: Collection, opts?: ListOptions) => (await t.get(buildQuery(this.db, col, opts))).docs.map((d) => d.data() as T),
        set: (col, doc) => writes.push((t) => t.set(this.db.collection(col).doc(doc.id), JSON.parse(JSON.stringify(doc)))),
        update: (col, id, patch) => writes.push((t) => t.update(this.db.collection(col).doc(id), JSON.parse(JSON.stringify(patch)))),
        delete: (col, id) => writes.push((t) => t.delete(this.db.collection(col).doc(id))),
      };
      const result = await fn(tx);
      writes.forEach((w) => w(t));
      return result;
    });
  }
}
