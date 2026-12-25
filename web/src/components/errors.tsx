// What people see when something is missing or broken: a page of its own, a panel inside a page, or a small bar while the server is away.
import { Component, useEffect, type ReactNode } from 'react';
import { CloudOff, RotateCw, SearchX, Wrench, type LucideIcon } from 'lucide-react';
import { SERVER_FAILED, UNREACHABLE } from '../lib/api';
import { useServerDown } from '../lib/serverStatus';

type Kind = 'missing' | 'crash' | 'offline';
const TEXT: Record<Kind, { icon: LucideIcon; code?: string; title: string; text: string }> = {
  missing: { icon: SearchX, code: '404', title: 'This page does not exist', text: 'The link may be old, or the address may have a typing mistake.' },
  crash: { icon: Wrench, code: '500', title: 'Something went wrong', text: 'The problem is on our side, not yours. Try again, or come back in a few minutes.' },
  offline: { icon: CloudOff, title: "We can't reach the server", text: 'Check your internet connection. We keep trying, and the page opens by itself as soon as it works.' },
};
const reload = () => window.location.reload();

/** `full`: no header around it. Plain links on purpose: they load the site afresh, which also works after a crash. */
export function ErrorPage({ kind, full }: { kind: Kind; full?: boolean }) {
  const { icon: Icon, code, title, text } = TEXT[kind];
  return (
    <section role="alert" className="door error-page" style={full ? undefined : { minHeight: 'calc(100dvh - var(--bar))' }}>
      <div className="hero-scene" aria-hidden />
      <div className="relative m-auto w-full max-w-xl px-4 pt-10 pb-52 text-center">
        <span className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-white text-navy-900 shadow-xl"><Icon className="h-10 w-10" aria-hidden /></span>
        {code && <p className="mt-6 font-head text-[88px] leading-none font-extrabold sm:text-[120px]" aria-hidden>{code}</p>}
        <h1 className={code ? 'mt-2 text-[34px] leading-tight font-bold' : 'mt-7 text-[38px] leading-tight font-bold'}>{title}</h1>
        <p className="mx-auto mt-3 max-w-md text-lg">{text}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {kind !== 'missing' && <button type="button" className="btn btn-red btn-big" onClick={reload}><RotateCw className="h-5 w-5" aria-hidden />Try again</button>}
          {kind !== 'offline' && <a href="/" className={kind === 'missing' ? 'btn btn-red btn-big' : 'btn btn-line btn-big'}>Go to the homepage</a>}
          {kind === 'missing' && <a href="/help" className="btn btn-line btn-big">Get help</a>}
        </div>
      </div>
    </section>
  );
}

/** Instead of a page about one thing, such as a product: it is gone, or it could not be loaded. */
export function LoadError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  const kind = message === UNREACHABLE ? 'offline' : message === SERVER_FAILED ? 'crash' : 'missing';
  return kind === 'missing' ? <ErrorPage kind="missing" /> : <div className="mx-auto max-w-3xl px-4 py-12"><ErrorPanel kind={kind} onRetry={onRetry} /></div>;
}

/** The same message for one part of a page, such as a list that could not be loaded. */
export function ErrorPanel({ kind, onRetry }: { kind: Kind; onRetry: () => void }) {
  const { icon: Icon, title, text } = TEXT[kind];
  return (
    <div role="alert" className="card flex flex-col items-center px-6 py-10 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon className="h-7 w-7" aria-hidden /></span>
      <p className="mt-4 font-head text-2xl leading-tight font-bold text-navy-900">{title}</p>
      <p className="mt-1.5 max-w-md text-muted">{text}</p>
      <button type="button" className="btn mt-5" onClick={onRetry}><RotateCw className="h-4 w-4" aria-hidden />Try again</button>
    </div>
  );
}

// The code of a page could not be fetched: the server is away, or a new version of the site replaced the file.
const NOT_FETCHED = /dynamically imported module|module script failed|unable to preload/i;

/** Catches a page that breaks while it is drawn. Give it a new `key` to start over, for example for each address. */
export class CatchCrash extends Component<{ children: ReactNode; full?: boolean; panel?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  private back = () => { if (this.state.error && NOT_FETCHED.test(this.state.error.message)) reload(); };
  componentDidMount() { window.addEventListener('ph:up', this.back); }
  componentWillUnmount() { window.removeEventListener('ph:up', this.back); }
  componentDidCatch(error: Error) {
    if (!NOT_FETCHED.test(error.message)) return;
    // One reload fetches the new version. The time stops an endless loop when that does not help.
    const last = Number(sessionStorage.getItem('by_reloaded') ?? 0);
    if (Date.now() - last > 30_000) { sessionStorage.setItem('by_reloaded', String(Date.now())); fetch('/api/health').then((r) => { if (r.ok) reload(); }).catch(() => undefined); }
    import('../lib/serverStatus').then((s) => s.checkServer()).catch(() => undefined);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const kind = NOT_FETCHED.test(error.message) ? 'offline' : 'crash';
    return this.props.panel ? <ErrorPanel kind={kind} onRetry={reload} /> : <ErrorPage kind={kind} full={this.props.full} />;
  }
}

/** The site could not start because the server did not answer. */
export function ServerAway() {
  useEffect(() => { window.addEventListener('ph:up', reload); return () => window.removeEventListener('ph:up', reload); }, []);
  return <ErrorPage kind="offline" full />;
}

/** While someone is on a page and the server stops answering. What is on screen stays. */
export function ServerDownBar() {
  if (!useServerDown()) return null;
  return <div role="status" className="fade-in fixed inset-x-3 bottom-4 z-[70] mx-auto flex w-fit items-center gap-3 rounded-full bg-navy-950 py-2.5 pr-5 pl-4 font-medium text-white shadow-2xl"><CloudOff className="h-5 w-5 shrink-0" aria-hidden />We can't reach the server. Trying again…</div>;
}
