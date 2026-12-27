import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import type { Tx } from '../db/store';

// ── Errors ──────────────────────────────────────────────
export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (m: string, d?: unknown) => new HttpError(400, m, d);
export const forbidden = (m = 'You do not have permission to do this') => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;
/** Wraps an async route so rejections reach the error handler. */
export const ah = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(422, 'Please correct the highlighted fields', r.error.flatten());
  return r.data;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  // For the error log. Of a form that did not pass, only the names of the fields are kept.
  const form = err instanceof ZodError ? err.flatten() : err instanceof HttpError && err.status === 422 ? err.details as { fieldErrors?: object } | undefined : undefined;
  res.locals.failure = form?.fieldErrors ? { message: `Invalid input: ${Object.keys(form.fieldErrors).join(', ') || 'the form as a whole'}` } : err;
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err instanceof ZodError) return res.status(422).json({ error: 'Invalid input', details: err.flatten() });
  if ((err as { type?: string }).type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  if ((err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  // Upload limits (multer): too large, too many files or an unexpected field are the caller's mistake, not a server failure.
  if ((err as { name?: string }).name === 'MulterError') {
    const code = (err as { code?: string }).code;
    if (code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'The file is too large.' });
    return res.status(400).json({ error: 'The upload could not be accepted. Send one file in the "file" field.' });
  }
  // A UNIQUE index refused the save: two requests tried to create the same thing at once.
  if ((err as { code?: string }).code === '23505') return res.status(409).json({ error: 'This already exists. Refresh the page and check before trying again.' });
  // A link between two records refused it: one of them is gone, or is still needed by the other.
  if ((err as { code?: string }).code === '23503') return res.status(409).json({ error: 'This is linked to something that no longer exists, or is still in use. Refresh the page and try again.' });
  // Unexpected failure: log with the route (never the body, which may hold personal data) and return a generic message.
  // An address with broken characters, such as /%E0%A4%A, is not a failure of ours.
  if (err instanceof URIError) return res.status(400).json({ error: 'This address is not valid.' });
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl.split('?')[0]} failed:`, err);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}

// ── Clock (overridable in tests) ────────────────────────
let offsetMs = 0;
export const now = () => new Date(Date.now() + offsetMs);
export const nowIso = () => now().toISOString();
export const clock = {
  advance(ms: number) { offsetMs += ms; },
  reset() { offsetMs = 0; },
};

// ── IDs and reference numbers ───────────────────────────
export const newId = (prefix = '') => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20);

/** Allocates a gap-free sequence number inside a transaction, e.g. REQ-2026-00012. */
/** Numbers taken earlier in the same transaction: a transaction cannot read its own pending writes. */
const pendingRefs = new WeakMap<Tx, Map<string, number>>();
export async function nextRef(tx: Tx, key: string, prefix: string) {
  const year = now().getFullYear();
  const id = `${key}-${year}`;
  const taken = pendingRefs.get(tx) ?? new Map<string, number>();
  pendingRefs.set(tx, taken);
  const stored = taken.has(id) ? taken.get(id)! : ((await tx.get<{ id: string; value: number }>('counters', id))?.value ?? 0);
  const value = stored + 1;
  taken.set(id, value);
  tx.set('counters', { id, value });
  return `${prefix}-${year}-${String(value).padStart(5, '0')}`;
}

/** Same data, whatever the order of the keys (the database does not keep key order). Undefined fields count as missing. */
export const sameData = (a: unknown, b: unknown) => {
  const plain = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return isDeepStrictEqual(plain(a), plain(b));
};

export function paginate<T>(items: T[], q: { page?: unknown; pageSize?: unknown }) {
  const pageSize = Math.min(Math.max(Number(q.pageSize) || 20, 1), 100);
  const page = Math.max(Number(q.page) || 1, 1);
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}

export function stamp<T extends object>(data: T, by?: string) {
  const t = nowIso();
  return { ...data, createdAt: t, updatedAt: t, ...(by ? { createdBy: by } : {}) };
}
