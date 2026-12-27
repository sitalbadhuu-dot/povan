import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, setTokenProvider, type ApiError } from './api';
import { forgetKept } from './hooks';
import { forgetSaved, savedIds } from './saved';
import { isNepalPhone } from '@shared/nepal';
import type { Permission } from '@shared/roles';
import { accessOf, effectivePermissions, withAccess, type DashboardId, type MyAccount } from '@shared/accounts';
import { DEFAULT_THEME, isThemeId, type ThemeId } from '@shared/theme';
import type { PaymentMethodCode, PlatformSettings, PublicUser } from '@shared/types';

export interface PublicConfig {
  /** The site theme a super admin chose. */
  theme: ThemeId;
  authMode: 'local' | 'firebase';
  /** Visitors who are not signed in only see the sign-in pages. */
  membersOnly?: boolean;
  dataMode: 'postgres' | 'local' | 'firebase';
  /** True only in development (or a forced demo site): enables the one-click demo sign-in panel. */
  emailReady?: boolean;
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
  policies?: PlatformSettings['policies'];
  firebaseWeb: { apiKey?: string; authDomain?: string; projectId?: string; appId?: string } | null;
}

interface AuthState {
  user: PublicUser | null;
  config: PublicConfig | null;
  ready: boolean;
  /** Not signed in, on a site where visitors only see the homepage and a few information pages. */
  guest: boolean;
  /** Capabilities, seller application and dashboard settings of the signed-in account. Null while loading or signed out. */
  account: MyAccount | null;
  accountReady: boolean;
  reloadAccount: () => Promise<void>;
  rememberDashboard: (d: DashboardId) => void;
  can: (p: Permission) => boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  register: (input: { name: string; email: string; phone: string; password: string; accountType: string }) => Promise<{ devVerificationLink?: string }>;
  /** Firebase sends these emails itself; with local accounts the API does. */
  sendPasswordReset: (email: string) => Promise<{ devResetLink?: string }>;
  resendVerification: () => Promise<{ devVerificationLink?: string }>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: PublicUser) => void;
  setTheme: (t: ThemeId) => void;
}

/** Shows a theme on this page. The server already sends pages with the right one; this covers development and later changes. */
export const showTheme = (theme: unknown) => { document.documentElement.dataset.theme = isThemeId(theme) ? theme : DEFAULT_THEME; };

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

const FIREBASE_ERRORS: Record<string, string> = {
  'auth/invalid-credential': 'Incorrect email or password.', 'auth/wrong-password': 'Incorrect email or password.', 'auth/user-not-found': 'Incorrect email or password.',
  'auth/email-already-in-use': 'An account with this email already exists. Try signing in.', 'auth/weak-password': 'Choose a stronger password.',
  'auth/too-many-requests': 'Too many attempts. Try again in a few minutes.', 'auth/user-disabled': 'Your account is disabled. Contact support.',
  'auth/popup-closed-by-user': 'The Google sign-in window was closed.', 'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection.',
  'auth/unauthorized-domain': 'This website address is not allowed in Firebase Authentication yet (Settings → Authorized domains).',
  'auth/operation-not-allowed': 'This sign-in method is not switched on in Firebase Authentication.',
};
/** Runs a Firebase call and replaces its technical error with a readable one. */
async function fb<T>(call: Promise<T>): Promise<T> {
  try { return await call; } catch (e) {
    throw new Error(FIREBASE_ERRORS[(e as { code?: string }).code ?? ''] ?? (e as Error).message);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [signedIn, setUser] = useState<PublicUser | null>(null);
  const user = useMemo(() => signedIn && withAccess(signedIn), [signedIn]); // the API limits a waiting account in the same way
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api.get<{ user: PublicUser }>('/auth/me');
      setUser(user);
    } catch (e) {
      // Only a refused sign-in ends the session. A server that is away for a moment must not sign anybody out.
      if (![401, 403].includes((e as ApiError).status)) return;
      setUser(null);
      localStorage.removeItem('ph_token');
    }
  }, []);

  useEffect(() => {
    (async () => {
      // Local sign-in keeps its token here, so both questions can be asked at once.
      const me = localStorage.getItem('ph_token') ? refresh() : null;
      const cfg = await api.get<PublicConfig>('/auth/config').catch(() => null);
      setConfig(cfg);
      if (cfg) showTheme(cfg.theme);
      if (cfg?.platformName) document.title = cfg.platformName;
      if (cfg?.authMode === 'firebase' && cfg.firebaseWeb) {
        const auth = await firebase(cfg.firebaseWeb);
        setTokenProvider(async () => (auth.currentUser ? auth.currentUser.getIdToken() : null));
        const { onAuthStateChanged } = await import('firebase/auth');
        onAuthStateChanged(auth, async (fu) => {
          if (fu) {
            // A token issued before the email was verified stays "unverified" for up to an hour: renew it.
            if (fu.emailVerified && !(await fu.getIdTokenResult()).claims.email_verified) await fu.getIdToken(true).catch(() => undefined);
            await refresh();
          } else setUser(null);
          setReady(true);
        });
        return;
      }
      await me;
      setReady(true);
    })();
    const onUnauthorized = () => setUser(null);
    window.addEventListener('ph:unauthorized', onUnauthorized);
    return () => window.removeEventListener('ph:unauthorized', onUnauthorized);
  }, [refresh]);

  // A page left open picks up a new site theme when its tab is looked at again.
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      const cfg = await api.get<PublicConfig>('/auth/config').catch(() => null);
      if (cfg) { setTheme(cfg.theme); }
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  /** Applies a theme here at once, for example after a super admin saved it. */
  const setTheme = useCallback((theme: ThemeId) => { setConfig((c) => (c && c.theme !== theme ? { ...c, theme } : c)); showTheme(theme); }, []);

  // Somebody who shops while waiting for approval gets the rest of the site without signing in again.
  const waiting = user?.status === 'PENDING' && accessOf(user) === 'CUSTOMER';
  useEffect(() => {
    if (!waiting) return;
    const look = () => { if (document.visibilityState === 'visible') refresh(); };
    const t = setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, [waiting, refresh]);

  const login = useCallback(async (email: string, password: string) => {
    if (config?.authMode === 'firebase' && config.firebaseWeb) {
      const { signInWithEmailAndPassword } = await import('firebase/auth');
      await fb(signInWithEmailAndPassword(await firebase(config.firebaseWeb), email, password));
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
    await fb(signInWithPopup(await firebase(config.firebaseWeb), new GoogleAuthProvider()));
    await refresh();
  }, [config, refresh]);

  const register = useCallback(async (input: { name: string; email: string; phone: string; password: string; accountType: string }) => {
    if (config?.authMode === 'firebase' && config.firebaseWeb) {
      const { createUserWithEmailAndPassword, sendEmailVerification, updateProfile } = await import('firebase/auth');
      // Check before the account exists, so a mistake here does not leave a half-finished registration.
      if (!isNepalPhone(input.phone)) throw new Error('Enter a valid Nepal phone number');
      const cred = await fb(createUserWithEmailAndPassword(await firebase(config.firebaseWeb), input.email, input.password));
      await updateProfile(cred.user, { displayName: input.name });
      await fb(sendEmailVerification(cred.user));
      await api.patch('/auth/me', { name: input.name, phone: input.phone });
      await refresh();
      return {};
    }
    const res = await api.post<{ token: string; user: PublicUser; devVerificationLink?: string }>('/auth/register', input);
    localStorage.setItem('ph_token', res.token);
    setUser(res.user);
    return { devVerificationLink: res.devVerificationLink };
  }, [config, refresh]);

  const sendPasswordReset = useCallback(async (email: string) => {
    if (config?.authMode === 'firebase' && config.firebaseWeb) {
      const { sendPasswordResetEmail } = await import('firebase/auth');
      // An unknown address gets the same answer, so the form does not reveal who has an account.
      await fb(sendPasswordResetEmail(await firebase(config.firebaseWeb), email).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; }));
      return {};
    }
    return api.post<{ devResetLink?: string }>('/auth/forgot-password', { email });
  }, [config]);

  const resendVerification = useCallback(async () => {
    if (config?.authMode === 'firebase' && fbAuth?.currentUser) {
      const { sendEmailVerification } = await import('firebase/auth');
      await fb(sendEmailVerification(fbAuth.currentUser));
      return {};
    }
    return api.post<{ devVerificationLink?: string }>('/auth/resend-verification');
  }, [config]);

  const logout = useCallback(async () => {
    if (fbAuth) {
      const { signOut } = await import('firebase/auth');
      await signOut(fbAuth);
    }
    localStorage.removeItem('ph_token');
    setUser(null);
  }, []);

  // Loaded for each sign-in and again whenever roles or the business change (for example after an approval).
  const [loaded, setLoaded] = useState<{ key: string; account: MyAccount | null } | null>(null);
  const key = user && accessOf(user) !== 'NONE' ? `${user.id}:${user.status}:${user.vendorId ?? ''}:${user.roles.join()}` : '';
  const seen = useRef(key);
  if (seen.current !== key) { seen.current = key; forgetKept(); } // before the new person's pages render
  const keyRef = useRef(key);
  keyRef.current = key;
  const reloadAccount = useCallback(async () => {
    const k = keyRef.current;
    if (!k) return setLoaded(null);
    const a = await api.get<MyAccount>('/me/account').catch(() => null);
    if (keyRef.current === k) setLoaded((prev) => ({ key: k, account: a ?? (prev?.key === k ? prev.account : null) }));
  }, []);
  useEffect(() => { reloadAccount(); }, [key, reloadAccount]);
  // What was saved before signing in moves to the account, once the account may be used.
  useEffect(() => {
    const ids = savedIds();
    if (key && ids.length) api.post<{ user: PublicUser }>('/auth/me/wishlist', { ids }).then((r) => { setUser(r.user); forgetSaved(ids); }).catch(() => undefined); // kept here and tried again next time
  }, [Boolean(key)]); // eslint-disable-line react-hooks/exhaustive-deps
  const account = loaded?.key === key ? loaded.account : null;
  const accountReady = !key || loaded?.key === key;
  const rememberDashboard = useCallback((d: DashboardId) => {
    setLoaded((l) => (l?.account ? { ...l, account: { ...l.account, dashboard: d } } : l));
    api.put('/me/dashboard', { dashboard: d }).catch(() => undefined); // a convenience only: never blocks switching
  }, []);

  const value = useMemo<AuthState>(() => {
    const perms: Set<Permission> = account ? new Set(account.permissions) : user ? effectivePermissions(user) : new Set();
    return { account, accountReady, reloadAccount, rememberDashboard, user, config, ready, guest: ready && !user && Boolean(config?.membersOnly), can: (p) => perms.has(p), login, loginWithGoogle, register, sendPasswordReset, resendVerification, logout, refresh, setUser, setTheme };
  }, [account, accountReady, reloadAccount, rememberDashboard, user, config, ready, login, loginWithGoogle, register, sendPasswordReset, resendVerification, logout, refresh, setTheme]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
