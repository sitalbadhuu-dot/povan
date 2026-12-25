// Products a visitor saved before signing in. They stay in this browser until an approved account takes them over.
import { useSyncExternalStore } from 'react';
import { MAX_SAVED } from '@shared/types';

const KEY = 'by_saved';
const watchers = new Set<() => void>();
const NONE: string[] = [];
let raw: string | null = null, ids = NONE;

export function savedIds(): string[] {
  const now = localStorage.getItem(KEY);
  if (now !== raw) {
    raw = now;
    try { const v = JSON.parse(now ?? '[]'); ids = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : NONE; } catch { ids = NONE; }
  }
  return ids;
}
const write = (next: string[]) => { if (next.length) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); watchers.forEach((w) => w()); };
/** The newest first; the oldest make room when the list is full. */
export const toggleSaved = (id: string) => { const had = savedIds().includes(id); write(had ? savedIds().filter((x) => x !== id) : [id, ...savedIds()].slice(0, MAX_SAVED)); return !had; };
export const forgetSaved = (done: string[]) => write(savedIds().filter((x) => !done.includes(x)));
/** Also follows changes made in another tab. */
export const useSavedIds = () => useSyncExternalStore((w) => { watchers.add(w); window.addEventListener('storage', w); return () => { watchers.delete(w); window.removeEventListener('storage', w); }; }, savedIds);
