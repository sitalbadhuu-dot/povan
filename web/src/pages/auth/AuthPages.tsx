import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { Button, ErrorBox, Field, Input, Notice, Select } from '../../components/ui';
import { Logo } from '../../components/layout';

/** Only same-site paths are allowed after sign-in (blocks open redirects such as //evil.com or /\evil.com). */
export function safeNext(raw: string | null) {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\s]/.test(raw)) return '/dashboard';
  return raw;
}

function Shell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <div className="card p-6 sm:p-8">
          <h1 className="text-[28px] leading-tight font-bold text-navy-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

const DEMO = ['customer', 'procurement', 'approver', 'evaluator', 'vendor_technova', 'finance', 'orgadmin', 'superadmin'];

export function Login() {
  const { login, loginWithGoogle, config } = useAuth();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const act = useAction();
  const next = safeNext(sp.get('next'));
  const submit = async (email = form.email, password = form.password) => {
    const ok = await act.run(async () => { await login(email, password); return true; });
    if (ok) nav(next, { replace: true });
  };
  return (
    <Shell title="Sign in" subtitle={<>New here? <Link className="font-semibold text-brand-700" to="/register">Create an account</Link></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Email"><Input type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <ErrorBox message={act.error} />
        <Button className="w-full" busy={act.busy}>Sign in</Button>
        <div className="flex justify-between text-sm"><Link to="/forgot-password" className="text-brand-700">Forgot password?</Link></div>
      </form>
      <Button variant="secondary" className="mt-4 w-full" disabled={config?.authMode !== 'firebase'} title={config?.authMode !== 'firebase' ? 'Available when Firebase Authentication is configured' : undefined} onClick={() => act.run(async () => { await loginWithGoogle(); nav(next); })}>
        Continue with Google{config?.authMode !== 'firebase' && ' (not configured)'}
      </Button>
      {config?.demoLogin && (
        <div className="mt-6 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p className="font-semibold text-slate-700">Demo accounts (local development only)</p>
          <p className="mt-1">Click to sign in. Password for all: <code>Demo@1234</code></p>
          <div className="mt-2 flex flex-wrap gap-1">{DEMO.map((k) => <button key={k} type="button" onClick={() => submit(`${k}@byapari.test`, 'Demo@1234')} className="rounded border border-slate-300 bg-white px-2 py-1 hover:border-brand-500">{k}</button>)}</div>
        </div>
      )}
    </Shell>
  );
}

export function Register() {
  const { register } = useAuth();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', accountType: sp.get('type') ?? 'CUSTOMER' });
  const [devLink, setDevLink] = useState<string | null>(null);
  const act = useAction();
  if (devLink !== null) return (
    <Shell title="Check your email" subtitle="We sent a verification link to confirm your address.">
      <p className="text-sm text-slate-600">You can browse now; verification is required before submitting requirements, bids or vendor applications.</p>
      {devLink && <Notice tone="amber">Development mode — no email provider is connected. <a className="font-semibold underline" href={devLink}>Open verification link</a></Notice>}
      <Button className="mt-4 w-full" onClick={() => nav(form.accountType === 'VENDOR' ? '/account/sell' : form.accountType === 'ORGANIZATION' ? '/org' : '/account')}>Continue</Button>
    </Shell>
  );
  return (
    <Shell title="Create your account" subtitle={<>Already registered? <Link className="font-semibold text-brand-700" to="/login">Sign in</Link></>}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => register(form)); if (r) setDevLink(r.devVerificationLink ?? ''); }}>
        <Field label="I want to start as" hint="One account does everything: you can buy, and apply to sell, at any time."><Select value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value })}><option value="CUSTOMER">Customer / buyer</option><option value="ORGANIZATION">Organization (company, school, NGO, office)</option><option value="VENDOR">Seller / supplier (you can also buy)</option></Select></Field>
        <Field label="Full name" error={act.fieldErrors.name}><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></Field>
        <Field label="Email" error={act.fieldErrors.email}><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></Field>
        <Field label="Mobile number" error={act.fieldErrors.phone}><Input type="tel" required placeholder="+977 98XXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" /></Field>
        <Field label="Password" error={act.fieldErrors.password} hint="At least 8 characters with a letter and a number"><Input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></Field>
        <ErrorBox message={act.error} />
        <Button className="w-full" busy={act.busy}>Create account</Button>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ devResetLink?: string } | null>(null);
  const act = useAction();
  return (
    <Shell title="Reset your password" subtitle="We'll email you a link to choose a new password.">
      {sent ? (
        <div className="space-y-3 text-sm text-slate-600"><p>If an account exists for {email}, a reset link is on its way.</p>{sent.devResetLink && <Notice tone="amber">Development mode: <a className="font-semibold underline" href={sent.devResetLink}>open reset link</a></Notice>}</div>
      ) : (
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => sendPasswordReset(email)); if (r) setSent(r); }}>
          <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <ErrorBox message={act.error} />
          <Button className="w-full" busy={act.busy}>Send reset link</Button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const [sp] = useSearchParams();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const act = useAction();
  return (
    <Shell title="Choose a new password">
      {done ? <div className="text-sm"><Notice tone="green">Password updated. All other sessions were signed out.</Notice><Link to="/login" className="mt-4 block font-semibold text-brand-700">Sign in</Link></div> : (
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => api.post('/auth/reset-password', { token: sp.get('token'), password })); if (r) setDone(true); }}>
          <Field label="New password" error={act.fieldErrors.password} hint="At least 8 characters with a letter and a number"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <ErrorBox message={act.error} />
          <Button className="w-full" busy={act.busy}>Update password</Button>
        </form>
      )}
    </Shell>
  );
}

export function VerifyEmail() {
  const [sp] = useSearchParams();
  const { refresh } = useAuth();
  const [state, setState] = useState<'busy' | 'ok' | string>('busy');
  useEffect(() => {
    api.post('/auth/verify-email', { token: sp.get('token') }).then(() => { setState('ok'); refresh(); }).catch((e) => setState(e.message));
  }, [sp, refresh]);
  return (
    <Shell title="Email verification">
      {state === 'busy' ? <p className="text-sm text-slate-500">Verifying…</p> : state === 'ok' ? <div className="text-center"><CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" /><p className="mt-2 font-semibold text-navy-900">Your email is verified.</p><Link to="/dashboard" className="mt-4 inline-block font-semibold text-brand-700">Go to your dashboard</Link></div> : <ErrorBox message={state} />}
    </Shell>
  );
}
