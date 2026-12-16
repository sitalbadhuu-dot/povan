import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Bell, Boxes, Briefcase, Building2, ClipboardCheck, ClipboardList, CreditCard, FileText, Gavel, Heart, Home, LayoutDashboard, LogOut, MapPin, Menu, Package,
  Megaphone, Receipt, ScrollText, Search, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Store, Tags, Truck, User, Users, Wallet, X, History, Star, LifeBuoy, MessageCircleQuestion,
  ToggleRight, HardHat, LayoutTemplate, ImagePlus, LayoutList, BadgePercent, LineChart, SlidersHorizontal, Handshake, MessageSquare, RotateCcw, Sparkles, UserCog, PackagePlus, Percent, PackageCheck,
  Lightbulb, FileCheck2, TrendingUp, Coins,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { cx, Empty } from './ui';
import { CampaignHost, isQuiet } from './campaignPopup';
import { PromoSlot } from './promo';
import type { Notification, PublicUser } from '@shared/types';
import type { Permission } from '@shared/roles';
import { APPLICATION_LABELS, BUYER_FEATURES, isPlatformAdmin, SELLER_FEATURES, type DashboardFeature, type MyAccount } from '@shared/accounts';

export function Logo({ light }: { light?: boolean }) {
  const { config } = useAuth();
  return (
    <Link to="/" className="flex items-center gap-2" aria-label="Home">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent-600 text-sm font-black text-white shadow">B</span>
      <span className={cx('text-lg font-bold tracking-tight', light ? 'text-white' : 'text-navy-900')}>{config?.platformName ?? 'Byapari'}</span>
    </Link>
  );
}

export interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean; /** Heading shown above this item. */ group?: string }
export interface Dashboard { id: string; label: string; to: string; nav: NavItem[] }

const ic = 'h-4 w-4';
/** Icons for the buyer and seller menus; the items themselves come from shared/accounts so admins can switch them. */
const FEATURE_ICONS: Record<string, typeof Bell> = {
  overview: LayoutDashboard, orders: ShoppingBag, tracking: Truck, wishlist: Heart, recent: History, recommendedProducts: Sparkles, recommendedVendors: Store, reviews: Star, bulkDeals: Boxes, bulkBids: Handshake,
  requirements: ClipboardList, constructionMarket: HardHat, construction: ClipboardCheck, quotations: FileText, messages: MessageSquare, returns: RotateCcw, invoices: Receipt, support: LifeBuoy, notifications: Bell,
  addresses: MapPin, personalization: SlidersHorizontal, profile: User, verification: ShieldCheck, products: Package, addProduct: PackagePlus, inventory: Boxes, discounts: Percent, promotions: Megaphone, fulfilment: PackageCheck,
  questions: MessageCircleQuestion, bulkListings: Boxes, negotiations: Gavel, opportunities: Briefcase, bids: Gavel, purchaseOrders: FileText, constructionQuotes: FileCheck2, analytics: BarChart3, performance: TrendingUp,
  recommendations: Lightbulb, commission: Coins, settlements: Wallet, reports: LineChart, settings: Settings,
};
function featureNav(list: DashboardFeature[], off: string[], can: (p: Permission) => boolean, root: string): NavItem[] {
  let group: string | undefined;
  return list.flatMap((f) => {
    // A heading moves to the next visible item when its first item is hidden.
    if (f.group) group = f.group;
    if (off.includes(f.key) || (f.perm && !can(f.perm))) return [];
    const Icon = FEATURE_ICONS[f.key] ?? LayoutDashboard;
    const item: NavItem = { to: f.to, label: f.label, icon: <Icon className={ic} />, end: f.to === root || f.to === '/vendor/products', ...(group ? { group } : {}) };
    group = undefined;
    return [item];
  });
}

export function dashboardsFor(user: PublicUser | null, can: (p: Permission) => boolean, account: MyAccount | null = null): Dashboard[] {
  if (!user) return [];
  const out: Dashboard[] = [{ id: 'account', label: 'Buyer', to: '/account', nav: featureNav(BUYER_FEATURES, account?.buyerOff ?? [], can, '/account') }];
  if (account?.seller.open) out.push({ id: 'vendor', label: 'Seller', to: '/vendor', nav: featureNav(SELLER_FEATURES, account.sellerOff, can, '/vendor') });
  if (can('requirement:create') || can('evaluation:score') || can('award:approve') || can('requirement:approve')) out.push({
    id: 'procurement', label: 'Procurement', to: '/procurement', nav: [
      { to: '/procurement', label: 'Overview', icon: <LayoutDashboard className={ic} />, end: true },
      { to: '/procurement/requirements', label: 'Requirements', icon: <ClipboardList className={ic} /> },
      ...(can('requirement:create') ? [{ to: '/procurement/new', label: 'Post requirement', icon: <Gavel className={ic} /> }] : []),
      { to: '/procurement/approvals', label: 'Approvals', icon: <ClipboardCheck className={ic} /> },
      { to: '/procurement/purchase-orders', label: 'Purchase orders', icon: <FileText className={ic} /> },
      { to: '/reports', label: 'Reports', icon: <BarChart3 className={ic} /> },
    ],
  });
  if (can('finance:manage')) out.push({
    id: 'finance', label: 'Finance', to: '/finance', nav: [
      { to: '/finance/marketplace', label: 'Marketplace finance', icon: <LayoutDashboard className={ic} /> },
      { to: '/finance/settlements', label: 'Vendor settlements', icon: <Wallet className={ic} /> },
      { to: '/finance/delivery', label: 'Delivery & COD', icon: <Truck className={ic} /> },
      { to: '/finance/commission', label: 'Commission', icon: <Tags className={ic} /> },
      { to: '/finance/ledger', label: 'Ledger', icon: <ScrollText className={ic} /> },
      { to: '/finance', label: 'Invoices', icon: <Receipt className={ic} />, end: true },
      { to: '/finance/payments', label: 'Payments', icon: <CreditCard className={ic} /> },
      { to: '/finance/refunds', label: 'Refunds & returns', icon: <Wallet className={ic} /> },
      { to: '/procurement/purchase-orders', label: 'Purchase orders', icon: <FileText className={ic} /> },
      { to: '/reports', label: 'Reports', icon: <BarChart3 className={ic} /> },
    ],
  });
  if (user.organizationId || can('org:create')) out.push({
    id: 'org', label: 'Organization', to: '/org', nav: [
      { to: '/org', label: 'Organization', icon: <Building2 className={ic} />, end: true },
      { to: '/procurement/requirements', label: 'Procurement requests', icon: <ClipboardList className={ic} /> },
      { to: '/reports', label: 'Reports', icon: <BarChart3 className={ic} /> },
    ],
  });
  if (can('ticket:handle') && !can('user:manage')) out.push({
    id: 'support', label: 'Support', to: '/admin/support', nav: [
      { to: '/admin/support', label: 'Tickets & disputes', icon: <LifeBuoy className={ic} />, end: true },
      { to: '/reports', label: 'Reports', icon: <BarChart3 className={ic} /> },
    ],
  });
  if (can('user:manage')) out.push({
    id: 'admin', label: 'Admin', to: '/admin', nav: [
      { to: '/admin', label: 'Dashboard', icon: <LayoutDashboard className={ic} />, end: true },
      { to: '/admin/accounts', label: 'Account & Role Management', icon: <UserCog className={ic} /> },
      { to: '/admin/users', label: 'Users & roles', icon: <Users className={ic} /> },
      { to: '/admin/organizations', label: 'Organizations', icon: <Building2 className={ic} /> },
      { to: '/admin/vendors', label: 'Vendor verification', icon: <ShieldCheck className={ic} /> },
      { to: '/admin/catalog', label: 'Categories, brands & coupons', icon: <Tags className={ic} /> },
      { to: '/admin/products', label: 'Product approval & inventory', icon: <Boxes className={ic} /> },
      { to: '/admin/orders', label: 'Orders', icon: <ShoppingBag className={ic} /> },
      { to: '/procurement/requirements', label: 'Requirements & bids', icon: <ClipboardList className={ic} /> },
      { to: '/procurement/approvals', label: 'Approvals', icon: <ClipboardCheck className={ic} /> },
      { to: '/procurement/purchase-orders', label: 'POs & goods receipts', icon: <FileText className={ic} /> },
      { to: '/finance/marketplace', label: 'Marketplace finance', icon: <Wallet className={ic} /> },
      { to: '/finance/payments', label: 'Payments', icon: <CreditCard className={ic} /> },
      { to: '/finance', label: 'Invoices', icon: <Receipt className={ic} /> },
      { to: '/finance/refunds', label: 'Returns & refunds', icon: <Truck className={ic} /> },
      { to: '/admin/support', label: 'Tickets & disputes', icon: <LifeBuoy className={ic} /> },
      { to: '/admin/notifications', label: 'Notifications & email', icon: <Bell className={ic} /> },
      ...(can('campaign:manage') ? [
        { group: 'Homepage & advertising', to: '/admin/homepage', label: 'Homepage Management', icon: <LayoutTemplate className={ic} />, end: true },
        { to: '/admin/homepage/banners', label: 'Banner Management', icon: <ImagePlus className={ic} /> },
        { to: '/admin/homepage/sections', label: 'Homepage Section Builder', icon: <LayoutList className={ic} /> },
        { to: '/admin/promotions', label: 'Advertisement Management', icon: <Megaphone className={ic} />, end: true },
        { to: '/admin/promotions/companies', label: 'Sponsored Companies', icon: <Building2 className={ic} /> },
        { to: '/admin/promotions/products', label: 'Sponsored Products', icon: <BadgePercent className={ic} /> },
        { to: '/admin/promotions/approvals', label: 'Campaign Approvals', icon: <ClipboardCheck className={ic} /> },
        { to: '/admin/promotions/analytics', label: 'Advertising Analytics', icon: <LineChart className={ic} /> },
        { to: '/admin/promotions/settings', label: 'Advertising Settings', icon: <SlidersHorizontal className={ic} /> },
        { to: '/admin/campaigns', label: 'Popup campaigns', icon: <Megaphone className={ic} /> },
      ] : []),
      { group: 'System', to: '/reports', label: 'Reports', icon: <BarChart3 className={ic} /> },
      { to: '/admin/audit', label: 'Audit logs', icon: <ScrollText className={ic} /> },
      ...(can('construction:manage') ? [{ to: '/admin/construction', label: 'Construction management', icon: <HardHat className={ic} /> }] : []),
      { to: '/admin/features', label: 'Marketplace Feature Management', icon: <ToggleRight className={ic} /> },
      { to: '/admin/settings', label: 'System settings', icon: <Settings className={ic} /> },
    ],
  });
  return out;
}

function NotificationBell() {
  const { data, reload } = useApi<{ unread: number; items: Notification[] }>('/notifications?limit=8');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setInterval(reload, 30000);
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => { clearInterval(t); document.removeEventListener('mousedown', close); };
  }, [reload]);
  return (
    <div className="relative" ref={ref}>
      <button aria-label="Notifications" onClick={() => { setOpen(!open); reload(); }} className="relative rounded-lg p-2 text-slate-200 hover:bg-white/10">
        <Bell className="h-5 w-5" />
        {Boolean(data?.unread) && <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white">{data!.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-2 text-sm font-semibold">Notifications
            <button className="text-xs font-medium text-brand-700" onClick={async () => { await api.post('/notifications/read-all'); reload(); }}>Mark all read</button>
          </div>
          <ul className="max-h-96 divide-y overflow-y-auto">
            {data?.items.length ? data.items.map((n) => (
              <li key={n.id}>
                <Link to={n.link ?? '/notifications'} onClick={() => { api.post(`/notifications/${n.id}/read`); setOpen(false); }} className={cx('block px-4 py-2.5 text-sm hover:bg-slate-50', !n.read && 'bg-brand-50/60')}>
                  <p className="font-medium text-navy-900">{n.title}</p>
                  <p className="line-clamp-2 text-xs text-slate-500">{n.body}</p>
                </Link>
              </li>
            )) : <li className="px-4 py-6 text-center text-sm text-slate-500">You're all caught up.</li>}
          </ul>
          <Link to="/notifications" onClick={() => setOpen(false)} className="block border-t px-4 py-2 text-center text-xs font-semibold text-brand-700">View all</Link>
        </div>
      )}
    </div>
  );
}

/** Text of the "become a seller" entry: the call to action, or where the application stands. */
export const sellLabel = (a: MyAccount) =>
  a.application.status === 'NOT_APPLIED' ? (a.application.hasDraft ? 'Finish your seller application' : 'Become a Seller') : `Seller application: ${APPLICATION_LABELS[a.application.status].toLowerCase()}`;

/** Buyer / Seller switch. Same session and account: it only opens the other dashboard and remembers the choice. */
export function DashboardSwitcher({ current, className }: { current?: string; className?: string }) {
  const { account, user } = useAuth();
  // Staff accounts are not offered the seller application.
  if (!account || (isPlatformAdmin(user?.roles ?? []) && !account.seller.open)) return null;
  const seg = (on: boolean) => cx('flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-2 text-xs font-semibold whitespace-nowrap transition', on ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-700 hover:bg-white');
  return (
    <nav aria-label="Switch dashboard" className={cx('flex gap-1 rounded-lg bg-slate-100 p-1', className)}>
      <Link to="/account" aria-current={current === 'account' ? 'true' : undefined} className={seg(current === 'account')}><ShoppingBag className="h-4 w-4" />Buyer</Link>
      {account.seller.open
        ? <Link to="/vendor" aria-current={current === 'vendor' ? 'true' : undefined} className={seg(current === 'vendor')}><Store className="h-4 w-4" />Seller</Link>
        : <Link to="/account/sell" title={sellLabel(account)} className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2 py-2 text-xs font-semibold text-brand-700 hover:bg-white"><Store className="h-4 w-4 shrink-0" /><span className="truncate">{account.application.status === 'NOT_APPLIED' ? 'Become a Seller' : 'Application'}</span></Link>}
    </nav>
  );
}

/** Buyer / Seller switch in the top bar, on every page, for people who can sell (or may apply to). */
function HeaderSwitch() {
  const { user, account } = useAuth();
  const loc = useLocation();
  if (!user || !account || (isPlatformAdmin(user.roles) && !account.seller.open)) return null;
  if (!account.seller.open) return <Link to="/account/sell" className="hidden rounded-lg border border-white/30 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 lg:block">{account.application.status === 'NOT_APPLIED' ? 'Become a Seller' : 'Seller application'}</Link>;
  const onSeller = loc.pathname === '/vendor' || loc.pathname.startsWith('/vendor/');
  const onBuyer = loc.pathname === '/account' || loc.pathname.startsWith('/account/');
  const seg = (on: boolean) => cx('flex items-center gap-1 rounded-md px-2.5 py-1.5 transition', on ? 'bg-white text-navy-900 shadow-sm' : 'text-white hover:bg-white/10');
  return (
    <nav aria-label="Switch dashboard (top bar)" className="hidden items-center gap-0.5 rounded-lg bg-white/10 p-0.5 text-xs font-semibold sm:flex">
      <Link to="/account" aria-current={onBuyer ? 'page' : undefined} className={seg(onBuyer)}><ShoppingBag className="h-3.5 w-3.5" />Buyer</Link>
      <Link to="/vendor" aria-current={onSeller ? 'page' : undefined} className={seg(onSeller)}><Store className="h-3.5 w-3.5" />Seller</Link>
    </nav>
  );
}

function AccountMenu() {
  const { user, logout, can, account } = useAuth();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  if (!user) return null;
  const boards = dashboardsFor(user, can, account);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-white hover:bg-white/10" aria-haspopup="menu" aria-expanded={open}>
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-600 text-xs font-bold">{user.name.slice(0, 1).toUpperCase()}</span>
        <span className="hidden max-w-32 truncate md:inline">{user.name}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm text-slate-700 shadow-xl">
          <div className="border-b px-4 py-2"><p className="font-semibold text-navy-900">{user.name}</p><p className="truncate text-xs text-slate-500">{user.email}</p></div>
          <p className="px-4 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">Dashboards</p>
          {boards.map((b) => <Link role="menuitem" key={b.id} to={b.to} onClick={() => setOpen(false)} className="block px-4 py-1.5 hover:bg-slate-50">{b.label} dashboard</Link>)}
          {account && !account.seller.open && !isPlatformAdmin(user.roles) && <Link role="menuitem" to="/account/sell" onClick={() => setOpen(false)} className="block px-4 py-1.5 font-semibold text-brand-700 hover:bg-slate-50">{sellLabel(account)}</Link>}
          <button role="menuitem" onClick={async () => { await logout(); nav('/'); }} className="mt-1 flex w-full items-center gap-2 border-t px-4 py-2 text-left text-rose-600 hover:bg-rose-50"><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

const MAIN_NAV: { to: string; label: string }[] = [
  { to: '/', label: 'Home' },
  { to: '/shop', label: 'Shop Products' },
  { to: '/categories', label: 'Categories' },
  { to: '/bulk-deals', label: 'Bulk Deals' },
  { to: '/bulk-procurement', label: 'Bulk Procurement' },
  { to: '/procurement/new', label: 'Post a Requirement' },
  { to: '/suppliers', label: 'Find Suppliers' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/about', label: 'About Us' },
  { to: '/help', label: 'Help & Support' },
];

/** Main navigation with the admin-managed Construction tab (hidden while the module is off for this visitor). */
function useMainNav() {
  const { user } = useAuth();
  const { data } = useApi<{ show: boolean; label: string; position: number }>(`/construction/nav?u=${user?.id ?? 'anon'}`);
  if (!data?.show) return MAIN_NAV;
  const list = [...MAIN_NAV];
  list.splice(Math.min(data.position, list.length), 0, { to: '/construction', label: data.label });
  return list;
}

type Suggest = { products: { id: string; name: string; slug: string }[]; categories: { id: string; name: string }[]; brands: { id: string; name: string }[] };

function SearchBox({ className, onDone }: { className?: string; onDone?: () => void }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const { data } = useApi<Suggest>(debounced.length >= 2 ? `/search/suggest?q=${encodeURIComponent(debounced)}` : null);
  const go = (to: string) => { setOpen(false); setQ(''); onDone?.(); nav(to); };
  const has = Boolean(data && (data.products.length || data.categories.length || data.brands.length));
  return (
    <form className={cx('relative', className)} role="search" onSubmit={(e) => { e.preventDefault(); go(`/shop?q=${encodeURIComponent(q)}`); }}>
      <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Search products, brands, categories…" aria-label="Search" className="w-full rounded-lg border-0 bg-white py-2 pr-3 pl-9 text-sm text-ink placeholder:text-slate-400 focus:ring-2 focus:ring-brand-500 focus:outline-none" />
      {open && has && debounced.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white text-sm text-ink shadow-xl">
          {data!.products.map((p) => <button type="button" key={p.id} onMouseDown={() => go(`/product/${p.slug}`)} className="block w-full truncate px-3 py-2 text-left hover:bg-slate-50">{p.name}</button>)}
          {data!.categories.map((c) => <button type="button" key={c.id} onMouseDown={() => go(`/shop?category=${c.id}`)} className="block w-full px-3 py-2 text-left text-slate-600 hover:bg-slate-50">in <b>{c.name}</b></button>)}
          {data!.brands.map((b) => <button type="button" key={b.id} onMouseDown={() => go(`/shop?brand=${b.id}`)} className="block w-full px-3 py-2 text-left text-slate-600 hover:bg-slate-50">Brand: <b>{b.name}</b></button>)}
        </div>
      )}
    </form>
  );
}

function Header({ onMenu }: { onMenu?: () => void }) {
  const { user } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const cart = useApi<{ items: { quantity: number }[] }>(user ? '/cart' : null);
  const loc = useLocation();
  useEffect(() => { if (user) cart.reload(); setDrawer(false); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onCart = () => cart.reload();
    window.addEventListener('ph:cart', onCart);
    return () => window.removeEventListener('ph:cart', onCart);
  }, [cart.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = cart.data?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const mainNav = useMainNav();
  const iconBtn = 'relative rounded-lg p-2 text-slate-200 hover:bg-white/10';
  return (
    <header className="sticky top-0 z-30 bg-navy-900 shadow-md">
      <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-4 py-3">
        <button aria-label="Open menu" onClick={onMenu ?? (() => setDrawer(true))} className={cx('rounded p-1.5 text-white hover:bg-white/10', onMenu ? 'lg:hidden' : 'xl:hidden')}><Menu className="h-5 w-5" /></button>
        <Logo light />
        <SearchBox className="mx-2 hidden max-w-xl flex-1 md:block" />
        <nav className="ml-auto flex items-center gap-1" aria-label="Account">
          <Link to="/procurement/new" className="hidden rounded-lg bg-accent-600 px-3 py-2 text-xs font-bold tracking-wide text-white uppercase shadow hover:bg-accent-700 sm:block">Post a Requirement</Link>
          {user && <Link to="/account/wishlist" aria-label="Wishlist" className={iconBtn}><Heart className="h-5 w-5" /></Link>}
          <Link to="/cart" aria-label={`Cart, ${count} items`} className={iconBtn}>
            <ShoppingCart className="h-5 w-5" />
            {count > 0 && <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent-600 px-1 text-[10px] font-bold text-white">{count}</span>}
          </Link>
          {user ? (<><HeaderSwitch /><NotificationBell /><AccountMenu /></>) : (
            <>
              <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-white hover:bg-white/10">Login</Link>
              <Link to="/register" className="hidden rounded-lg border border-white/30 px-3 py-2 text-sm font-medium text-white hover:bg-white/10 sm:block">Register</Link>
            </>
          )}
        </nav>
      </div>
      <div className="hidden border-t border-white/10 xl:block">
        <nav className="mx-auto flex max-w-[1400px] items-center gap-1 px-4" aria-label="Main">
          {mainNav.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => cx('px-3 py-2 text-sm font-medium', isActive ? 'text-white shadow-[inset_0_-2px_0_var(--color-accent-600)]' : 'text-slate-300 hover:text-white')}>{n.label}</NavLink>)}
        </nav>
      </div>
      <div className="px-4 pb-3 md:hidden"><SearchBox /></div>
      {drawer && (
        <div className="fixed inset-0 z-50 bg-navy-950/50 xl:hidden" onClick={() => setDrawer(false)}>
          <div className="h-full w-72 overflow-y-auto bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between"><Logo /><button aria-label="Close menu" onClick={() => setDrawer(false)} className="rounded p-1.5 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
            <nav className="space-y-0.5" aria-label="Main">
              {mainNav.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => cx('block rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-navy-900 text-white' : 'text-slate-700 hover:bg-slate-100')}>{n.label}</NavLink>)}
            </nav>
            <div className="mt-4 border-t pt-4 text-sm">
              {user ? <Link to="/dashboard" className="block rounded-lg px-3 py-2 font-medium text-brand-700 hover:bg-slate-100">My account</Link> : <><Link to="/login" className="block rounded-lg px-3 py-2 hover:bg-slate-100">Login</Link><Link to="/register" className="block rounded-lg px-3 py-2 hover:bg-slate-100">Register</Link></>}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
function DataModeBanner() {
  const { config } = useAuth();
  // Shown only on development / demo installs, never on a production server that happens to use the local store.
  if (!config || config.dataMode === 'firebase' || !config.demoLogin) return null;
  return <div className="bg-amber-100 px-4 py-1 text-center text-xs text-amber-900">Local development mode: data is stored in <code>data/db.json</code> and records labelled <b>Sample data</b> are demonstration records. Connect Firebase in <code>.env</code> for production.</div>;
}

export function PublicLayout() {
  const { config } = useAuth();
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <DataModeBanner />
      <Header />
      <main className="flex-1"><Outlet /></main>
      <CampaignHost />
      {!isQuiet(pathname) && <PromoSlot placement="FOOTER" className="mx-auto mt-12 w-full max-w-[1400px] px-4" />}
      <footer className="mt-16 bg-navy-950 text-slate-400">
        <div className="mx-auto grid max-w-[1400px] gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2"><Logo light /><p className="mt-3 max-w-sm text-sm">{config?.tagline}</p>{config?.support?.email && <p className="mt-3 text-sm">Support: <a href={`mailto:${config.support.email}`} className="hover:text-white">{config.support.email}</a>{config.support.phone && <> · {config.support.phone}</>}</p>}</div>
          <div><p className="mb-2 text-sm font-semibold text-white">Shop</p><ul className="space-y-1 text-sm"><li><Link to="/shop" className="hover:text-white">All products</Link></li><li><Link to="/categories" className="hover:text-white">Categories</Link></li><li><Link to="/bulk-deals" className="hover:text-white">Bulk deals</Link></li><li><Link to="/shop?onSale=1" className="hover:text-white">Offers</Link></li><li><Link to="/account/orders" className="hover:text-white">Track an order</Link></li></ul></div>
          <div><p className="mb-2 text-sm font-semibold text-white">Procurement</p><ul className="space-y-1 text-sm"><li><Link to="/procurement/new" className="hover:text-white">Post a requirement</Link></li><li><Link to="/bulk-procurement" className="hover:text-white">Open requirements</Link></li><li><Link to="/suppliers" className="hover:text-white">Find suppliers</Link></li><li><Link to="/account/sell" className="hover:text-white">Become a seller</Link></li></ul></div>
          <div><p className="mb-2 text-sm font-semibold text-white">Company</p><ul className="space-y-1 text-sm"><li><Link to="/about" className="hover:text-white">About us</Link></li><li><Link to="/how-it-works" className="hover:text-white">How it works</Link></li><li><Link to="/help" className="hover:text-white">Help & support</Link></li><li><Link to="/terms" className="hover:text-white">Terms</Link></li><li><Link to="/privacy" className="hover:text-white">Privacy</Link></li><li><Link to="/returns" className="hover:text-white">Returns & refunds</Link></li></ul></div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs">© {new Date().getFullYear()} {config?.platformName ?? 'Byapari'}. All rights reserved. Prices in NPR.</div>
      </footer>
    </div>
  );
}

export function DashboardLayout({ board }: { board: string }) {
  const { user, can, account, rememberDashboard, reloadAccount } = useAuth();
  const boards = dashboardsFor(user, can, account);
  // Shared pages (notifications, support, reports) keep the menu of the dashboard the person is working in.
  const wanted = board === 'shared' ? (account?.dashboard === 'seller' ? 'vendor' : 'account') : board;
  const current = boards.find((b) => b.id === wanted) ?? boards.find((b) => b.id === 'support') ?? boards[0];
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => { reloadAccount(); }, [reloadAccount, board]); // picks up approvals and admin changes
  const side = board === 'account' ? 'buyer' : board === 'vendor' ? 'seller' : null;
  const remembered = account?.dashboard;
  useEffect(() => { if (side && account && remembered !== side) rememberDashboard(side); }, [side, Boolean(account), remembered]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = boards.filter((b) => b.id !== 'account' && b.id !== 'vendor');
  // A page whose dashboard section an admin switched off.
  const off = side === 'buyer' ? BUYER_FEATURES.filter((f) => account?.buyerOff.includes(f.key)) : side === 'seller' ? SELLER_FEATURES.filter((f) => account?.sellerOff.includes(f.key)) : [];
  const blocked = off.find((f) => loc.pathname === f.to || loc.pathname.startsWith(`${f.to}/`));
  // The admin menu is longer than the screen: bring the current page into view after a reload.
  const menu = (el: HTMLElement | null) => {
    const item = el?.querySelector<HTMLElement>('[aria-current=page]');
    if (el && item && !el.dataset.ready) { el.dataset.ready = '1'; el.scrollTop = Math.max(0, item.offsetTop - el.offsetTop - el.clientHeight / 2); }
  };
  const nav = useNavigate();
  const sidebar = (
    <aside className="flex h-full w-64 flex-col border-r border-slate-200 bg-white">
      <div className="border-b border-slate-100 p-3">
        <DashboardSwitcher current={current?.id} />
        {others.length > 0 && (
          <select className="input mt-2" aria-label="Other workspaces" value={others.some((b) => b.id === current?.id) ? current!.id : ''} onChange={(e) => { const b = others.find((z) => z.id === e.target.value); if (b) nav(b.to); }}>
            <option value="" disabled>Other workspaces…</option>
            {others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        )}
      </div>
      <nav ref={menu} className="flex-1 space-y-0.5 overflow-y-auto p-3">
        {current?.nav.map((n) => (
          <div key={n.to + n.label}>{n.group && <p className="px-3 pt-4 pb-1 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{n.group}</p>}<NavLink to={n.to} end={n.end} className={({ isActive }) => cx('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition', isActive ? 'bg-navy-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900')}>
            {n.icon}{n.label}
          </NavLink></div>
        ))}
      </nav>
      <div className="border-t border-slate-100 p-3 text-xs text-slate-500">
        <Link to="/" className="flex items-center gap-2 hover:text-navy-900"><Home className="h-3.5 w-3.5" />Back to marketplace</Link>
        <Link to="/shop" className="mt-1 flex items-center gap-2 hover:text-navy-900"><Store className="h-3.5 w-3.5" />Shop</Link>
      </div>
    </aside>
  );
  return (
    <div className="flex min-h-screen flex-col">
      <DataModeBanner />
      <Header onMenu={() => setOpen(true)} />
      <div className="mx-auto flex w-full max-w-[1400px] flex-1">
        <div className="sticky top-[60px] hidden h-[calc(100vh-60px)] lg:block">{sidebar}</div>
        {open && (
          <div className="fixed inset-0 z-40 flex bg-navy-950/40 lg:hidden" onClick={() => setOpen(false)}>
            <div onClick={(e) => e.stopPropagation()} className="relative h-full">{sidebar}<button aria-label="Close menu" className="absolute top-3 -right-10 rounded bg-white p-1.5" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button></div>
          </div>
        )}
        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <DashboardSwitcher current={current?.id} className="mb-4 max-w-sm lg:hidden" />
          {side === 'seller' && account?.application.status === 'SUSPENDED' && <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Selling is suspended{account.application.reason ? `: ${account.application.reason}` : ''}. You can finish existing orders and see your records, but not sell, quote or advertise. <Link to="/support/new" className="font-semibold underline">Contact support</Link></div>}
          {blocked ? <Empty title={`${blocked.label} is switched off`}>This section is not available right now.</Empty> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
