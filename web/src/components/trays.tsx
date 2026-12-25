// Everything that opens from the top bar: the Shop and Get quotes menus, search suggestions and notifications.
import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, Bell, BellOff, Boxes, Building2, CheckCheck, ChevronRight, ClipboardCheck, ClipboardList, FileText, Gavel, Handshake, HardHat, LifeBuoy, Lightbulb, Megaphone, Package, PackageSearch, Percent, Search, ShoppingBag, Store, Tag, Truck, Wallet, X, type LucideIcon, UserPlus,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { ago, money } from '../lib/format';
import { cx } from './ui';
import { categoryIcon } from './categoryIcons';
import { finalPrice, ProductImage } from './product';
import type { Category, Notification } from '@shared/types';
import { nameOf, tr } from '../i18n/lang';

/** Open state of a small tray: closes on a click outside, on Escape (focus returns to its button) and when focus moves on. */
export function useTray() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus(); } };
    document.addEventListener('mousedown', out);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', out); window.removeEventListener('keydown', key); };
  }, [open]);
  const onBlur = (e: FocusEvent) => { if (e.relatedTarget && !ref.current?.contains(e.relatedTarget as Node)) setOpen(false); };
  return { open, setOpen, box: { ref, onBlur } };
}

/** A link with an icon, a name and an optional line of help. */
export function TrayLink({ to, icon: I, title, text, arrow, onClick, className }: { to: string; icon: LucideIcon; title: string; text?: string; arrow?: boolean; onClick?: () => void; className?: string }) {
  return (
    <Link to={to} onClick={onClick} className={cx('tile', className)}>
      <span className="chip"><I className="h-[22px] w-[22px]" aria-hidden /></span>
      <span className="min-w-0 flex-1"><b className="block leading-tight font-semibold text-navy-900">{title}</b>{text && <span className="mt-0.5 block text-sm leading-snug text-muted">{text}</span>}</span>
      {arrow && <ArrowRight className="tile-arrow h-5 w-5 shrink-0" aria-hidden />}
    </Link>
  );
}

// ───────────────────────── Shop and Get quotes ─────────────────────────
export type MenuId = 'shop' | 'quotes';
type Entry = [to: string, title: string, text: string, icon: LucideIcon];
const STRIP: Record<MenuId, Entry[]> = {
  shop: [
    ['/shop', 'All products', 'Browse with filters', ShoppingBag], ['/bulk-deals', 'Bulk deals', 'Lower prices for more', Boxes],
    ['/shop?onSale=1', 'Offers', 'Products on sale now', Percent], ['/account/tracking', 'Track an order', 'See where it is', Truck],
  ],
  quotes: [
    ['/how-it-works', 'How it works', 'Step by step', Lightbulb], ['/about', 'About us', 'Who runs this marketplace', Building2], ['/help', 'Help & support', 'Answers and contacts', LifeBuoy],
  ],
};
const QUOTES: Entry[] = [
  ['/bulk-procurement', 'Open requirements', 'See what buyers across Nepal are asking for right now.', Gavel],
  ['/suppliers', 'Find suppliers', 'Browse verified suppliers by category and district.', Store],
  ['/account/sell', 'Become a seller', 'Sell products and quote for bulk orders with the same account.', Handshake],
];

function ShopPanel({ all }: { all: Category[] }) {
  const open = all.filter((c) => c.active !== false && c.vertical !== 'CONSTRUCTION');
  const tops = open.filter((c) => !c.parentId).slice(0, 18);
  const [pick, setPick] = useState<string>();
  const rest = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rest.current), []);
  // Changes only when the pointer rests on a category, so crossing others on the way to the panel does nothing.
  const hover = (id: string) => { window.clearTimeout(rest.current); rest.current = window.setTimeout(() => setPick(id), 90); };
  const cat = tops.find((c) => c.id === pick) ?? tops[0];
  if (!cat) return null;
  const Icon = categoryIcon(cat.id);
  const subs = open.filter((c) => c.parentId === cat.id).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_350px] gap-10">
      <div>
        <div className="mb-2 flex items-center justify-between pr-2 pl-2.5"><h2 className="text-[26px] font-bold text-navy-900">Shop by category</h2><Link to="/categories" className="more">All categories <ArrowRight className="h-4 w-4" /></Link></div>
        <ul className="grid grid-cols-3 gap-x-3" onMouseLeave={() => window.clearTimeout(rest.current)}>
          {tops.map((c) => {
            const I = categoryIcon(c.id);
            return (
              <li key={c.id}>
                <Link to={`/shop?category=${c.id}`} data-on={c.id === cat.id} onMouseMove={() => hover(c.id)} onFocus={() => setPick(c.id)} className="tile !gap-3 !p-2">
                  <span className="chip !h-10 !w-10"><I className="h-5 w-5" aria-hidden /></span><span className="flex-1 leading-tight font-medium text-navy-900">{c.name}</span><ChevronRight className="tile-arrow h-4 w-4 shrink-0" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      <section aria-label={cat.name} className="relative flex flex-col overflow-hidden rounded-2xl bg-brand-50 p-6">
        <Icon aria-hidden strokeWidth={1} className="absolute right-4 bottom-12 h-32 w-32 text-brand-200/70" />
        <h3 className="text-2xl leading-tight font-bold text-navy-900">{cat.name}</h3>
        <ul className="relative mt-3 flex flex-wrap gap-2">
          {subs.map((s) => <li key={s.id}><Link to={`/shop?category=${s.id}`} className="flex min-h-10 items-center rounded-full bg-white px-4 font-medium text-navy-900 transition hover:bg-navy-900 hover:text-white">{s.name}</Link></li>)}
          {!subs.length && <li className="text-muted">See everything in this category, or ask suppliers for a bulk price.</li>}
        </ul>
        <div className="relative mt-auto grid grid-cols-2 gap-2 pt-6"><Link to={`/shop?category=${cat.id}`} className="btn">Shop all</Link><Link to={`/procurement/new?category=${cat.id}`} className="btn btn-line !px-2">Get bulk quotes</Link></div>
      </section>
    </div>
  );
}

function QuotesPanel() {
  const steps: [LucideIcon, string][] = [[ClipboardList, 'Say what you need'], [Store, 'Suppliers send quotes'], [ClipboardCheck, 'You pick the best']];
  return (
    <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-10">
      <section className="relative overflow-hidden rounded-2xl p-8 pb-24" style={{ background: 'var(--sky, var(--main))', color: 'var(--hero-ink, #fff)' }}>
        <div className="hero-scene" aria-hidden />
        <div className="relative">
          <h2 className="text-[32px] leading-tight font-bold">Buying in bulk? Get quotes</h2>
          <ol className="mt-6 mb-7 flex items-start">
            {steps.map(([I, t], i) => (
              <li key={t} className="flex flex-1 items-start last:flex-none">
                <span className="w-[104px] text-center leading-tight font-medium"><span className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-white text-navy-900"><I className="h-6 w-6" aria-hidden /></span>{t}</span>
                {i < 2 && <span aria-hidden className="mt-6 flex flex-1 items-center"><span className="h-0.5 flex-1 bg-current opacity-40" /><ChevronRight className="-my-2.5 -ml-3 h-5 w-5 opacity-80" /></span>}
              </li>
            ))}
          </ol>
          <Link to="/procurement/new" className="btn btn-red btn-big">Post a requirement</Link>
        </div>
      </section>
      <div className="flex flex-col justify-center gap-1.5">{QUOTES.map(([to, t, d, I]) => <TrayLink key={to} to={to} icon={I} title={t} text={d} arrow className="!p-4" />)}</div>
    </div>
  );
}

/** The full-width tray under the header for "Shop" and "Get quotes". */
export function MegaMenu({ id, categories, onClose }: { id: MenuId; categories: Category[]; onClose: () => void }) {
  return (
    <>
      <div className="fade-in absolute inset-x-0 top-full h-dvh bg-navy-950/45" onClick={onClose} />
      <div id={`menu-${id}`} className="tray-in mega absolute inset-x-0 top-full max-h-[calc(100dvh-var(--bar))] overflow-y-auto rounded-b-3xl bg-white text-ink shadow-2xl" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) onClose(); }}>
        <div key={id} className="fade-in">
          <div className="wrap pt-6 pb-6">{id === 'shop' ? <ShopPanel all={categories} /> : <QuotesPanel />}</div>
          <div className="border-t bg-slate-50"><div className={cx('wrap grid gap-3 py-3', id === 'shop' ? 'grid-cols-4' : 'grid-cols-3')}>{STRIP[id].map(([to, t, d, I]) => <TrayLink key={to} to={to} icon={I} title={t} text={d} className="on-tint" />)}</div></div>
        </div>
      </div>
    </>
  );
}

// ───────────────────────── Search ─────────────────────────
type Suggest = { products: { id: string; name: string; nameNe?: string; slug: string; price: number; discountPercent: number; image?: string; categoryId: string }[]; categories: { id: string; name: string }[]; brands: { id: string; name: string }[] };
interface Option { key: string; to: string; node: ReactNode }

/** The typed letters in bold inside a suggestion. */
function Match({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 || !q ? <>{text}</> : <>{text.slice(0, i)}<b className="font-bold text-brand-700">{text.slice(i, i + q.length)}</b>{text.slice(i + q.length)}</>;
}

export function SearchBox({ className, categories }: { className?: string; categories: Category[] }) {
  const nav = useNavigate();
  const { guest } = useAuth();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const { data, refreshing } = useApi<Suggest>(!guest && debounced.length >= 2 ? `/search/suggest?q=${encodeURIComponent(debounced)}` : null);
  const go = (to: string) => { setOpen(false); setQ(''); setAt(-1); input.current?.blur(); nav(to); };
  const typed = q.trim();
  const ready = typed.length >= 2 && debounced.length >= 2 && Boolean(data);
  const icon = (I: LucideIcon) => <span className="chip !h-10 !w-10"><I className="h-5 w-5" aria-hidden /></span>;
  const name = (text: string) => <span className="line-clamp-2 min-w-0 flex-1 leading-snug font-medium text-navy-900"><Match text={text} q={debounced} /></span>;

  const groups: { title: string; options: Option[] }[] = [];
  if (!typed) {
    groups.push({ title: 'Browse a category', options: categories.filter((c) => !c.parentId && c.active !== false && c.vertical !== 'CONSTRUCTION').slice(0, 6).map((c) => ({ key: c.id, to: `/shop?category=${c.id}`, node: <>{icon(categoryIcon(c.id))}{name(tr(c.name))}</> })) });
  } else if (ready) {
    groups.push({ title: 'Products', options: data!.products.map((p) => ({ key: p.id, to: `/product/${p.slug}`, node: <><ProductImage product={{ id: p.id, name: nameOf(p), categoryId: p.categoryId, images: p.image ? [p.image] : [] }} className="h-12 w-14 shrink-0 rounded-lg" />{name(nameOf(p))}<span className="num shrink-0 font-semibold text-navy-900">{money(finalPrice(p))}</span></> })) });
    groups.push({ title: 'Categories', options: data!.categories.map((c) => ({ key: c.id, to: `/shop?category=${c.id}`, node: <>{icon(categoryIcon(c.id))}{name(tr(c.name))}</> })) });
    groups.push({ title: 'Brands', options: data!.brands.map((b) => ({ key: b.id, to: `/shop?brand=${b.id}`, node: <>{icon(Tag)}{name(b.name)}</> })) });
  }
  const shown = groups.filter((g) => g.options.length);
  const none = ready && !refreshing && !shown.length;
  const options = shown.flatMap((g) => g.options);
  const visible = open && (shown.length > 0 || none);
  const optionId = (i: number) => `${listId}-${i}`;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { setOpen(false); setAt(-1); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
      e.preventDefault();
      setOpen(true);
      const next = e.key === 'ArrowDown' ? (at + 1) % options.length : (at <= 0 ? options.length : at) - 1;
      setAt(next);
      document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter' && visible && options[at]) { e.preventDefault(); go(options[at].to); }
  };
  let n = -1;
  return (
    <form className={cx('relative', className)} role="search" onSubmit={(e) => { e.preventDefault(); go(typed ? `/shop?q=${encodeURIComponent(typed)}` : '/shop'); }}>
      <div className="find">
        <Search className="h-5 w-5 shrink-0" aria-hidden />
        <input
          ref={input} value={q} placeholder="Search products, brands, categories" aria-label="Search" autoComplete="off" role="combobox" aria-expanded={visible} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={visible && at >= 0 ? optionId(at) : undefined}
          onChange={(e) => { setQ(e.target.value); setAt(-1); setOpen(true); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => { setOpen(false); setAt(-1); }} onKeyDown={onKey}
        />
        {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(''); setAt(-1); input.current?.focus(); }} className="-mr-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-black/5"><X className="h-4 w-4" /></button>}
      </div>
      {/* Pressing the mouse here must not take focus from the box, or the tray would close before the click. */}
      {visible && (
        <div className="tray tray-in absolute right-0 top-full mt-2 w-full md:w-[max(100%,460px)] max-h-[min(70dvh,560px)] overflow-y-auto p-2" onMouseDown={(e) => e.preventDefault()}>
          <div id={listId} role="listbox" aria-label="Suggestions">
            {shown.map((g) => (
              <div key={g.title} role="group" aria-label={g.title}>
                <p className="px-2 pt-2 pb-1 text-sm font-semibold text-muted" aria-hidden>{g.title}</p>
                <div className={cx(!typed && 'sm:grid sm:grid-cols-2')}>
                  {g.options.map((o) => { const i = ++n; return <div key={o.key} id={optionId(i)} role="option" aria-selected={i === at} data-on={i === at} onMouseMove={() => at !== i && setAt(i)} onClick={() => go(o.to)} className="tile cursor-pointer !gap-3 !p-2">{o.node}</div>; })}
                </div>
              </div>
            ))}
          </div>
          {none && (
            <div className="flex flex-col items-center px-4 py-6 text-center">
              <span className="chip !h-14 !w-14 !rounded-full"><PackageSearch className="h-7 w-7" aria-hidden /></span>
              <p className="mt-3 font-head text-xl font-bold text-navy-900">Nothing called “{debounced}” yet</p>
              <p className="mt-1 text-muted">Check the spelling, or post a requirement and let suppliers find it for you.</p>
              <button type="button" onClick={() => go('/procurement/new')} className="btn mt-4">Post a requirement</button>
            </div>
          )}
          {ready && shown.length > 0 && <button type="submit" className="mt-1 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-50 font-semibold text-brand-700 hover:bg-brand-100">See all results for “{typed}” <ArrowRight className="h-4 w-4" aria-hidden /></button>}
        </div>
      )}
    </form>
  );
}

// ───────────────────────── Notifications ─────────────────────────
const EVENT_ICONS: Record<string, LucideIcon> = {
  order: ShoppingBag, goods: Truck, po: FileText, invoice: FileText, bid: Gavel, negotiation: Handshake, bulk: Handshake, requirement: ClipboardList, clarification: ClipboardList, approval: ClipboardCheck, payment: Wallet, refund: Wallet, finance: Wallet,
  ticket: LifeBuoy, product: Package, construction: HardHat, promotion: Megaphone, admin: Megaphone, vendor: Store, org: Building2, user: UserPlus,
};

export function NotificationBell() {
  const { data, reload } = useApi<{ unread: number; items: Notification[] }>('/notifications?limit=8');
  const { open, setOpen, box } = useTray();
  const refresh = useCallback(() => { reload(); }, [reload]);
  useEffect(() => { const t = setInterval(refresh, 30000); return () => clearInterval(t); }, [refresh]);
  const unread = data?.unread ?? 0;
  return (
    <div className="relative" {...box}>
      <button aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} onClick={() => { setOpen(!open); reload(); }} className="act">
        <Bell className="h-[23px] w-[23px]" />
        {unread > 0 && <span className="count">{unread}</span>}
      </button>
      {open && (
        <div className="tray tray-in fixed inset-x-3 top-[calc(var(--bar)-4px)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[400px]">
          <div className="flex min-h-14 items-center gap-2.5 pt-2 pr-3 pl-5">
            <h2 className="text-[22px] font-bold text-navy-900">Notifications</h2>
            {unread > 0 && <span className="rounded-full bg-accent-600 px-2 text-sm font-semibold text-on-accent">{unread} new</span>}
            {unread > 0 && <button className="ml-auto flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50" onClick={async () => { await api.post('/notifications/read-all'); reload(); }}><CheckCheck className="h-4 w-4" aria-hidden />Mark all read</button>}
          </div>
          {data?.items.length ? (
            <>
              <ul className="max-h-[min(60dvh,440px)] overflow-y-auto p-2">
                {data.items.map((n) => {
                  const I = EVENT_ICONS[n.event.split('.')[0]!] ?? Bell;
                  return (
                    <li key={n.id}>
                      <Link to={n.link ?? '/notifications'} onClick={() => { api.post(`/notifications/${n.id}/read`).then(reload, () => undefined); setOpen(false); }} className="tile !items-start">
                        <span className="chip"><I className="h-[22px] w-[22px]" aria-hidden /></span>
                        <span className="min-w-0 flex-1">
                          <span className={cx('block leading-snug text-navy-900', n.read ? 'font-medium' : 'font-bold')}>{n.title}</span>
                          <span className="line-clamp-2 text-sm text-muted">{n.body}</span>
                          <span className="mt-0.5 block text-sm text-brand-700">{ago(n.createdAt)}</span>
                        </span>
                        {!n.read && <span role="img" aria-label="Unread" className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-accent-600" />}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t p-2"><Link to="/notifications" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl font-semibold text-brand-700 hover:bg-brand-50">See all notifications <ArrowRight className="h-4 w-4" aria-hidden /></Link></div>
            </>
          ) : (
            <div className="flex flex-col items-center px-6 pt-4 pb-8 text-center">
              <span className="chip !h-16 !w-16 !rounded-full"><BellOff className="h-7 w-7" aria-hidden /></span>
              <p className="mt-3 font-head text-xl font-bold text-navy-900">You’re all caught up</p>
              <p className="mt-1 text-muted">Order updates, quotations and messages will show up here.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
