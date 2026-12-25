import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type SetStateAction } from 'react';
import { api } from './api';

// Answers worth showing again at once when a page is reopened, until the fresh one arrives.
const kept = new Map<string, unknown>();
const keep = (url: string, data: unknown) => { kept.delete(url); kept.set(url, data); if (kept.size > 60) kept.delete(kept.keys().next().value!); };
let era = 0; // an answer asked for by the previous person is not kept for the next one
export const forgetKept = () => { era++; kept.clear(); };

// How many lists on the page are being replaced by another filter, tab or page of themselves.
let swaps = 0;
const watchers = new Set<() => void>();
const countSwap = (n: 1 | -1) => { swaps += n; watchers.forEach((w) => w()); };
export const useSwapping = () => useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w); }, () => swaps > 0);

/**
 * Loads a GET endpoint; re-runs when the url changes. Pass null to skip.
 * `loading` is true only while there is nothing to show yet. A reload, or the same address with another filter or page,
 * keeps the current data on screen and sets `refreshing`. Another address (a different record) starts empty.
 * `remember` is for read-only views: they reopen with the last answer. Never use it for data that fills a form.
 */
export function useApi<T>(url: string | null, { remember = false } = {}) {
  const path = url?.split('?')[0] ?? null;
  const [got, setGot] = useState<{ path: string; url: string; data: T | null } | null>(() => (remember && url && path && kept.has(url) ? { path, url, data: kept.get(url) as T } : null));
  const [failed, setFailed] = useState<{ path: string; message: string } | null>(null);
  const [busy, setBusy] = useState(Boolean(url));
  const seq = useRef(0);
  const shown = useRef(got);
  shown.current = got;
  const load = useCallback(async () => {
    const id = ++seq.current; // also drops an answer that is still on its way when there is no url any more
    if (!url || !path) return;
    const swap = shown.current?.path === path && shown.current.url !== url;
    const asked = era;
    setBusy(true);
    setFailed(null);
    if (swap) countSwap(1);
    try {
      const data = await api.get<T>(url);
      if (id === seq.current) { setGot({ path, url, data }); if (remember && asked === era) keep(url, data); }
    } catch (e) {
      if (id === seq.current) setFailed({ path, message: (e as Error).message });
    } finally {
      if (swap) countSwap(-1);
      if (id === seq.current) setBusy(false);
    }
  }, [url, path, remember]);
  useEffect(() => {
    load();
  }, [load]);
  // Loads what is missing as soon as the server can be reached again.
  const broken = failed !== null;
  useEffect(() => {
    if (!broken) return;
    window.addEventListener('ph:up', load);
    return () => window.removeEventListener('ph:up', load);
  }, [broken, load]);
  const setData = useCallback((v: SetStateAction<T | null>) => setGot((g) => g && { ...g, data: typeof v === 'function' ? (v as (d: T | null) => T | null)(g.data) : v }), []);
  const has = got !== null && got.path === path;
  const error = failed !== null && failed.path === path ? failed.message : null;
  return { data: has ? got.data : null, error, loading: path !== null && !has && !error, refreshing: busy && has, reload: load, setData };
}

/** Wraps an async action with busy/error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const run = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      return await fn();
    } catch (e) {
      const err = e as Error & { details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] } };
      setError(err.message);
      setFieldErrors(err.details?.fieldErrors ?? {});
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, fieldErrors, run, setError };
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
