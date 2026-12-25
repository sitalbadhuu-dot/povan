// Construction marketplace feature state for the current visitor (GET /api/features).
// Used only to show or hide navigation and to explain why something is unavailable. The server
// checks every request itself, so hiding a link here is never the security control.
import type { ReactNode } from 'react';
import { useAuth } from './auth';
import { useApi } from './hooks';
import { Empty } from '../components/ui';
import { Skeleton } from '../components/skeleton';

export interface FeatureState {
  emergency: boolean;
  features: Record<string, { available: boolean; nav: boolean; reason?: string; message?: string }>;
}

export function useFeatures() {
  const { user } = useAuth();
  // Re-load when the signed-in user changes: roles and vendor status change what is visible.
  const state = useApi<FeatureState>(`/features?u=${user?.id ?? 'anon'}`, { remember: true });
  const get = (key: string) => state.data?.features[key];
  return {
    ...state,
    available: (key: string) => Boolean(get(key)?.available),
    inNav: (key: string) => Boolean(get(key)?.nav),
    message: (key: string) => get(key)?.message ?? 'This feature is currently unavailable.',
  };
}

/** Shows `children` only while the feature is available; otherwise a plain unavailable message. */
export function FeatureGate({ feature, children }: { feature: string; children: ReactNode }) {
  const f = useFeatures();
  if (f.loading && !f.data) return <Skeleton as="page" />;
  if (!f.available(feature)) return <Empty title="Not available">{f.message(feature)}</Empty>;
  return <>{children}</>;
}
