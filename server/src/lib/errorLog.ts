// The error log: which requests and background jobs failed, how often and why, so there is a place to look when something breaks.
// The same problem on the same day is one record with a counter, which keeps the log readable and small even when somebody
// floods the site. Records wait in memory for a few seconds, so an error is not lost while the database cannot be reached.
// Never kept: what was sent (it can hold passwords and personal data), query strings and IP addresses.
import crypto from 'node:crypto';
import http from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../db';
import { now, nowIso } from './core';
import { nepalDay } from './promotions';
import type { ErrorLog } from '../../../shared/types';

export const KEEP_DAYS = 30;
/** Different problems kept per day. Anything beyond that is counted under one record per status. */
const MAX_KINDS = 1000;

const waiting = new Map<string, ErrorLog>();
let kinds = { day: '', ids: new Set<string>() };

const merge = (a: ErrorLog, b: ErrorLog): ErrorLog => ({ ...a, ...b, count: a.count + b.count, firstAt: a.firstAt < b.firstAt ? a.firstAt : b.firstAt });
const keep = (e: ErrorLog) => { const cur = waiting.get(e.id); waiting.set(e.id, cur ? merge(cur, e) : e); };

export interface Failure { method: string; route: string; path?: string; status: number; message: string; userId?: string; stack?: string }
export function recordFailure(f: Failure) {
  const day = nepalDay(), at = nowIso();
  // "Only 3 left" and "Only 2 left" are the same problem.
  const idOf = (route: string, message: string) => crypto.createHash('sha256').update([day, f.method, route, f.status, message.replace(/\d+/g, '#')].join('|')).digest('hex').slice(0, 24);
  let { route } = f, message = f.message.slice(0, 500);
  if (kinds.day !== day) kinds = { day, ids: new Set() };
  let id = idOf(route, message);
  if (!kinds.ids.has(id) && kinds.ids.size >= MAX_KINDS) { route = '(other addresses)'; message = http.STATUS_CODES[f.status] ?? ''; id = idOf(route, message); }
  kinds.ids.add(id);
  keep({
    id, day, method: f.method, route, status: f.status, message, count: 1, firstAt: at, lastAt: at,
    ...(f.path ? { path: f.path.slice(0, 200) } : {}), ...(f.userId ? { userId: f.userId } : {}), ...(f.stack ? { stack: f.stack.slice(0, 4000) } : {}),
  });
}

/** A background job that failed. Also printed, like every server failure, so `docker compose logs app` shows it. */
export function jobFailed(job: string, e: unknown) {
  console.error(`[${new Date().toISOString()}] ${job} failed:`, e);
  recordFailure({ method: 'JOB', route: job, status: 500, message: (e as Error)?.message ?? String(e), stack: (e as Error)?.stack });
}

/** /api/products/hp-laserjet becomes /api/products/:id, using the route that answered. Without one, only the first part is kept. */
function routeOf(req: Request, path: string) {
  const parts = path.split('/');
  const pattern = typeof req.route?.path === 'string' ? req.route.path.split('/').filter(Boolean) : null;
  return pattern ? [...parts.slice(0, parts.length - pattern.length), ...pattern].join('/') : parts.slice(0, 3).join('/').slice(0, 60);
}

/** Notes every answer from 400 up, whichever part of the server gave it. */
export function watchFailures(req: Request, res: Response, next: NextFunction) {
  const path = req.originalUrl.split('?')[0].replace(/(.)\/+$/, '$1');
  res.on('finish', () => {
    if (res.statusCode < 400) return;
    const err = res.locals.failure as { message?: string; stack?: string } | undefined;
    recordFailure({
      method: req.method, route: routeOf(req, path), path, status: res.statusCode, message: err?.message || http.STATUS_CODES[res.statusCode] || '', userId: req.user?.id,
      ...(res.statusCode >= 500 ? { stack: err?.stack } : {}),
    });
  });
  next();
}

/** Writes what is waiting. If the database is away it all stays in memory for the next try. */
export async function saveFailures() {
  const batch = [...waiting.values()];
  waiting.clear();
  for (const [i, e] of batch.entries()) {
    try {
      await db().transaction(async (tx) => {
        const cur = await tx.get<ErrorLog>('errorLogs', e.id);
        tx.set('errorLogs', cur ? merge(cur, e) : e);
      });
    } catch (err) {
      batch.slice(i).forEach(keep);
      throw err;
    }
  }
}

export async function purgeFailures() {
  const old = await db().list<ErrorLog>('errorLogs', { where: [['day', '<', nepalDay(now().getTime() - KEEP_DAYS * 86_400_000)]], limit: 2000 });
  for (const e of old) await db().delete('errorLogs', e.id);
  return old.length;
}
