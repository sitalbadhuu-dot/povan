// The English / Nepali switch, in the account menu, the phone menu and the top bar.
import { Fragment, useSyncExternalStore, useState, type ReactNode } from 'react';
import { lang, setLang, type Lang } from '../i18n/lang';
import { cx, useToast } from './ui';

const listeners = new Set<() => void>();
const useLang = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => lang);

/** Draws everything inside again when the language changes. */
export const InLanguage = ({ children }: { children: ReactNode }) => <Fragment key={useLang()}>{children}</Fragment>;

function useSwitch() {
  const now = useLang();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const change = async (next: Lang) => {
    if (next === now || busy) return;
    setBusy(true);
    try { await setLang(next); listeners.forEach((f) => f()); } catch { toast('The Nepali texts could not be loaded. Try again.', 'error'); } finally { setBusy(false); }
  };
  return { now, busy, change };
}

const NAMES: [Lang, string, string][] = [['en', 'English', 'EN'], ['ne', 'नेपाली', 'ने']];
/** A small two-way toggle. */
export function LanguageSwitch() {
  const { now, busy, change } = useSwitch();
  return (
    <div role="group" aria-label="Language" className={cx('flex shrink-0 rounded-full bg-slate-100 p-0.5', busy && 'opacity-60')}>
      {NAMES.map(([id, name, short]) => <button key={id} type="button" lang={id} translate="no" aria-label={name} aria-pressed={now === id} onClick={() => change(id)} className={cx('h-6 min-w-8 rounded-full px-2 text-xs leading-none font-semibold transition', now === id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500 hover:text-navy-900')}>{short}</button>)}
    </div>
  );
}
/** One button that offers the other language, for people who are not signed in. */
export function LanguageButton({ className }: { className?: string }) {
  const { now, change } = useSwitch();
  const [id, name] = NAMES[now === 'en' ? 1 : 0];
  return <button type="button" lang={id} translate="no" onClick={() => change(id)} className={cx('act !text-sm', className)}>{name}</button>;
}
