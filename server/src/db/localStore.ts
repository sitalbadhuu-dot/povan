// File-backed store for local development and tests. All operations are serialized through a
// single async lock, so transactions are atomic within this process. Data is written to disk
// atomically (write temp file + rename).
import fs from 'node:fs';
import path from 'node:path';
import { applyListOptions, type Collection, type ListOptions, type Store, type Tx } from './store';

type Data = Record<string, Record<string, Record<string, unknown>>>;

const clone = <T>(v: T): T => structuredClone(v);

export class LocalStore implements Store {
  readonly kind = 'local' as const;
  private data: Data = {};
  private lock: Promise<unknown> = Promise.resolve();
  private flushTimer: NodeJS.Timeout | null = null;

  constructor(private file: string | null) {
    if (file && fs.existsSync(file)) {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8')) as Data;
    }
  }

  private col(c: Collection) {
    return (this.data[c] ??= {});
  }

  private exclusive<R>(fn: () => Promise<R> | R): Promise<R> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private scheduleFlush() {
    if (!this.file) return;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushNow();
    }, 50);
  }

  flushNow() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  async get<T>(c: Collection, id: string) {
    const d = this.col(c)[id];
    return d ? (clone(d) as T) : null;
  }
  async list<T>(c: Collection, opts?: ListOptions) {
    return applyListOptions(Object.values(this.col(c)).map(clone) as T[], opts);
  }
  async count(c: Collection) {
    return Object.keys(this.col(c)).length;
  }
  set<T extends { id: string }>(c: Collection, doc: T) {
    return this.exclusive(() => {
      this.col(c)[doc.id] = clone(doc) as Record<string, unknown>;
      this.scheduleFlush();
      return clone(doc);
    });
  }
  update<T>(c: Collection, id: string, patch: Record<string, unknown>) {
    return this.exclusive(() => {
      const cur = this.col(c)[id];
      if (!cur) throw new Error(`${c}/${id} not found`);
      Object.assign(cur, clone(patch));
      this.scheduleFlush();
      return clone(cur) as T;
    });
  }
  delete(c: Collection, id: string) {
    return this.exclusive(() => {
      delete this.col(c)[id];
      this.scheduleFlush();
    });
  }

  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return this.exclusive(async () => {
      const writes: (() => void)[] = [];
      const tx: Tx = {
        get: async <T>(c: Collection, id: string) => {
          const d = this.col(c)[id];
          return d ? (clone(d) as T) : null;
        },
        list: async <T>(c: Collection, opts?: ListOptions) => applyListOptions(Object.values(this.col(c)).map(clone) as T[], opts),
        set: (c, doc) => writes.push(() => (this.col(c)[doc.id] = clone(doc) as Record<string, unknown>)),
        update: (c, id, patch) =>
          writes.push(() => {
            const cur = this.col(c)[id];
            if (!cur) throw new Error(`${c}/${id} not found`);
            Object.assign(cur, clone(patch));
          }),
        delete: (c, id) => writes.push(() => delete this.col(c)[id]),
      };
      const result = await fn(tx);
      // Commit: snapshot first so a failing write leaves data unchanged.
      const backup = clone(this.data);
      try {
        writes.forEach((w) => w());
      } catch (e) {
        this.data = backup;
        throw e;
      }
      this.scheduleFlush();
      return result;
    });
  }

  /** Test helper. */
  reset() {
    this.data = {};
  }
}
