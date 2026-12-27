// What people see before they are allowed in: the frame around sign-in and register, and the waiting page for new accounts.
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { Check, Clock, LogOut, Mail, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date } from '../../lib/format';
import { cx, ErrorBox } from '../../components/ui';
import { Logo } from '../../components/layout';
import { accessOf } from '@shared/accounts';
import type { PublicUser } from '@shared/types';

export function DoorLayout() {
  const { config, user } = useAuth();
  const mail = config?.support?.email;
  return (
    <div className="door">
      <div className="hero-scene" aria-hidden />
      <header className="wrap relative flex items-center justify-between gap-4 py-5"><Logo light />{!user && <Link to="/" className="act">Back to homepage</Link>}</header>
      <main className="relative flex-1"><Suspense fallback={null}><Outlet /></Suspense></main>
      <footer className="relative bg-navy-950 text-foot"><div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 py-4 text-sm">
        <Link to="/terms" className="py-1 hover:text-white hover:underline">Terms</Link><Link to="/privacy" className="py-1 hover:text-white hover:underline">Privacy</Link>
        {mail && <a href={`mailto:${mail}`} className="py-1 hover:text-white hover:underline">{mail}</a>}
      </div></footer>
    </div>
  );
}

const CHECK_EVERY = 15_000;

/** Shown instead of the site until the email is verified or an admin approves. Looks for either by itself while the tab is open. */
export function WaitingForApproval() {
  const { user, setUser, logout, resendVerification, config } = useAuth();
  const nav = useNavigate();
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const act = useAction();
  const look = async () => {
    const { user: u } = await api.get<{ user: PublicUser }>('/auth/me');
    if (accessOf(u) !== 'NONE') nav(u.status === 'ACTIVE' && u.roles.includes('VENDOR') && !u.vendorId ? '/account/sell' : '/dashboard', { replace: true });
    setUser(u);
    return u;
  };
  useEffect(() => {
    const quietly = () => { if (document.visibilityState === 'visible') look().catch(() => undefined); };
    const t = setInterval(quietly, CHECK_EVERY);
    document.addEventListener('visibilitychange', quietly);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', quietly); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!user) return null;
  const refused = user.status === 'REJECTED';
  const mail = config?.support?.email;
  return (
    <div className="mx-auto w-full max-w-lg px-4 pt-4 pb-16 sm:pt-10">
      <div className="card p-6 shadow-2xl sm:p-9">
        <h1 className="text-[30px] leading-tight font-bold text-navy-900">{refused ? 'Your sign-up was not approved' : `Almost there, ${user.name.split(' ')[0]}`}</h1>
        <p className="mt-2 text-slate-600">{refused ? user.statusReason || 'An admin looked at your account and did not approve it.' : 'Verify your email and you can start shopping.'}</p>
        <ol className="mt-7">
          <Step state="done" title="Account created">{user.email} · {date(user.createdAt)}</Step>
          {!refused && (
            <Step state={user.emailVerified ? 'done' : 'todo'} title={user.emailVerified ? 'Email verified' : 'Verify your email'}>
              {!user.emailVerified && (link === null
                ? <>Open the link we emailed you. <button className="font-semibold text-brand-700 underline" disabled={act.busy} onClick={async () => { const r = await act.run(resendVerification); if (r) setLink(r.devVerificationLink ?? ''); }}>Send it again</button></>
                : link ? <>No email service is connected. <a className="font-semibold text-brand-700 underline" href={link}>Open verification link</a></> : config?.emailReady ? 'A new link is on its way.' : 'Email is not set up on this site yet. An admin can approve you without it.')}
            </Step>
          )}
          <Step state={refused ? 'no' : 'wait'} title={refused ? 'Not approved' : 'Waiting for approval'} last>
            {refused ? <>Think this is a mistake? {mail ? <a className="font-semibold text-brand-700 underline" href={`mailto:${mail}`}>{mail}</a> : 'Contact support.'}</> : 'An admin has your request. Once your email is verified you can shop while you wait. Selling and organizations open after approval.'}
          </Step>
        </ol>
        <ErrorBox message={act.error} />
        <div className="mt-7 flex flex-wrap items-center gap-2">
          <button className="btn" disabled={act.busy} onClick={async () => { const u = await act.run(look); if (u && accessOf(u) === 'NONE') setNote(u.status === 'PENDING' ? 'Still waiting.' : 'No change.'); }}>Check again</button>
          <button className="btn btn-ghost" onClick={async () => { await logout(); nav('/login'); }}><LogOut className="h-4 w-4" aria-hidden /> Sign out</button>
          <span role="status" className="text-sm text-slate-500">{note}</span>
        </div>
      </div>
    </div>
  );
}

function Step({ state, title, last, children }: { state: 'done' | 'todo' | 'wait' | 'no'; title: string; last?: boolean; children: ReactNode }) {
  const Icon = { done: Check, todo: Mail, wait: Clock, no: X }[state];
  return (
    <li className={cx('relative flex gap-4', !last && 'pb-7')}>
      {!last && <span aria-hidden className={cx('absolute top-11 bottom-0 left-[21px] w-0.5 rounded', state === 'done' ? 'bg-navy-900' : 'bg-slate-200')} />}
      <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-full', state === 'done' ? 'bg-navy-900 text-white' : state === 'no' ? 'bg-rose-100 text-rose-700' : state === 'wait' ? 'wait-ring bg-brand-50 text-brand-700' : 'bg-brand-50 text-brand-700')}><Icon className="h-5 w-5" aria-hidden /></span>
      <span className="min-w-0 pt-1.5"><b className="block font-head text-lg leading-tight text-navy-900">{title}</b><span className="text-[15px] break-words text-slate-600">{children}</span></span>
    </li>
  );
}
