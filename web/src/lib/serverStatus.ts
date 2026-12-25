// Knows whether the server can be reached. A failed request reports it; from then on the server is asked every few seconds until it answers.
import { useSyncExternalStore } from 'react';

let down = false, asking = false;
const watchers = new Set<() => void>();
const set = (v: boolean) => { if (v === down) return; down = v; watchers.forEach((w) => w()); if (!v) window.dispatchEvent(new Event('ph:up')); };

export async function checkServer() {
  if (asking) return;
  asking = true;
  for (;;) {
    const ok = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.ok, () => false);
    set(!ok);
    if (ok) break;
    await new Promise((r) => window.setTimeout(r, 4000));
  }
  asking = false;
}
export const useServerDown = () => useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w); }, () => down);
