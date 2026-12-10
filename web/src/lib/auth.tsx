import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setTokenProvider } from './api';
import { permissionsFor, type Permission } from '@shared/roles';
import type { PaymentMethodCode, PlatformSettings, PublicUser } from '@shared/types';

export interface PublicConfig {
  authMode: 'local' | 'firebase';
  dataMode: 'local' | 'firebase';
  /** True only in development (or a forced demo site): enables the one-click demo sign-in panel. */
  demoLogin?: boolean;
  platformName: string;
  tagline: string;
  currency: string;
  paymentMethods: Record<PaymentMethodCode, { enabled: boolean; configured: boolean; label: string }>;
  shipping?: PlatformSettings['shipping'];
  vatPercent?: number;
  fees?: PlatformSettings['fees'];
  commissionPercent?: number;
  returnWindowDays?: number;
  onlinePaymentExpiryMinutes?: number;
  support?: PlatformSettings['support'];
  banners?: PlatformSettings['banners'];
  policies?: PlatformSettings['policies'];
  firebaseWeb: { apiKey?: string; authDomain?: string; projectId?: string; appId?: string } | null;
}

interface AuthState {
  user: PublicUser | null;
  config: PublicConfig | null;
  ready: boolean;
  can: (p: Permission) => boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  register: (input: { name: string; email: string; phone: string; password: string; accountType: string }) => Promise<{ devVerificationLink?: string }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: PublicUser) => void;
}

const Ctx = createContext<AuthState | null>(null);

// Firebase is loaded lazily and only in Firebase auth mode.
type FirebaseAuth = import('firebase/auth').Auth;
let fbAuth: FirebaseAuth | null = null;
async function firebase(cfg: NonNullable<PublicConfig['firebaseWeb']>) {
  if (fbAuth) return fbAuth;
  const { initializeApp } = await import('firebase/app');
  const { getAuth } = await import('firebase/auth');
  fbAuth = getAuth(initializeApp(cfg));
  return fbAuth;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api.get<{ user: PublicUser }>('/auth/me');
      setUser(user);
    } catch {
      setUser(null);
      localStorage.removeItem('ph_token');
    }
  }, []);

  useEffect(() => {
    (async () => {
      const cfg = await api.get<PublicConfig>('/auth/config').catch(() => null);
      setConfig(cfg);
      if (cfg?.platformName) document.title = cfg.platformName;
      if (cfg?.authMode === 'firebase' && cfg.firebaseWeb) {
        const auth = await firebase(cfg.firebaseWeb);
        setTokenProvider(async () => (auth.currentUser ? auth.currentUser.getIdToken() : null));
        const { onAuthStateChanged } = await import('firebase/auth');
        onAuthStateChanged(auth, async (fu) => {
          if (fu) await refresh();
          else setUser(null);
          setReady(true);
        });
        return;
      }
      if (localStorage.getItem('ph_token')) await refresh();
      setReady(true);
    })();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('ph:unauthorized', onUnauthorized);
    return () => window.removeEventListener('ph:unauthorized', onUnauthorized);
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    if (config?.authMode === 'firebase' && config.firebaseWeb) {
      const { signInWithEmailAndPassword } = await import('firebase/auth');
      await signInWithEmailAndPassword(await firebase(config.firebaseWeb), email, password);
      await refresh();
      return;
    }
    const res = await api.post<{ token: string; user: PublicUser }>('/auth/login', { email, password });
    localStorage.setItem('ph_token', res.token);
    setUser(res.user);
  }, [config, refresh]);

  const loginWithGoogle = useCallback(async () => {
    if (config?.authMode !== 'firebase' || !config.firebaseWeb) throw new Error('Google sign-in is available once Firebase Authentication is configured.');
    const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
    await signInWithPopup(await firebase(config.firebaseWeb), new GoogleAuthProvider());
    await refresh();
  }, [config, refresh]);

  const register = useCallback(async (input: { name: string; email: string; phone: string; password: string; accountType: string }) => {
    if (config?.authMode === 'firebase' && config.firebaseWeb) {
      const { createUserWithEmailAndPassword, sendEmailVerification, updateProfile } = await import('firebase/auth');
      const cred = await createUserWithEmailAndPassword(await firebase(config.firebaseWeb), input.email, input.password);
      await updateProfile(cred.user, { displayName: input.name });
      await sendEmailVerification(cred.user);
      await refresh();
      return {};
    }
    const res = await api.post<{ token: string; user: PublicUser; devVerificationLink?: string }>('/auth/register', input);
    localStorage.setItem('ph_token', res.token);
    setUser(res.user);
    return { devVerificationLink: res.devVerificationLink };
  }, [config, refresh]);

  const logout = useCallback(async () => {
    if (fbAuth) {
      const { signOut } = await import('firebase/auth');
      await signOut(fbAuth);
    }
    localStorage.removeItem('ph_token');
    setUser(null);
  }, []);

  const value = useMemo<AuthState>(() => {
    const perms = permissionsFor(user?.roles ?? []);
    return { user, config, ready, can: (p) => perms.has(p), login, loginWithGoogle, register, logout, refresh, setUser };
  }, [user, config, ready, login, loginWithGoogle, register, logout, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
