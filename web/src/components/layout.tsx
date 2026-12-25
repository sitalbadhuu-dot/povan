import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, Bell, Boxes, Briefcase, Building2, ClipboardCheck, ClipboardList, CreditCard, FileText, Gavel, Heart, Home, LayoutDashboard, LogOut, MapPin, Menu, Package,
  Megaphone, Receipt, ScrollText, Search, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Store, Tags, Truck, User, Users, Wallet, X, History, Star, LifeBuoy, MessageCircleQuestion,
  ToggleRight, HardHat, LayoutTemplate, ImagePlus, LayoutList, BadgePercent, LineChart, SlidersHorizontal, Handshake, MessageSquare, RotateCcw, Sparkles, UserCog, PackagePlus, Percent, PackageCheck,
  Lightbulb, FileCheck2, TrendingUp, Coins, ArrowRight, ChevronDown, Palette,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { cx, Empty } from './ui';
import { categoryIcon } from './categoryIcons';
import { CampaignHost, isQuiet } from './campaignPopup';
import { PromoSlot } from './promo';
import type { Category, Notification, PublicUser } from '@shared/types';
import type { Permission } from '@shared/roles';
import { APPLICATION_LABELS, BUYER_FEATURES, isPlatformAdmin, SELLER_FEATURES, type DashboardFeature, type MyAccount } from '@shared/accounts';

export function Logo({ light }: { light?: boolean }) {
  const { config } = useAuth();
  return (
    <Link to="/" className={cx('flex min-h-11 items-center gap-2.5 font-head text-[22px] leading-none font-bold sm:text-[25px]', !light && 'text-navy-900')} aria-label="Home">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[9px] bg-accent-600 pt-0.5 text-[22px] font-extrabold text-on-accent">{(config?.platformName ?? 'Byapari').slice(0, 1).toUpperCase()}</span>
      <span className={cx('whitespace-nowrap', light && 'in-[footer]:text-white')}>{config?.platformName ?? 'Byapari'}</span>
    </Link>
  );
}

export interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean; /** Heading shown above this item. */ group?: string }
export interface Dashboard { id: string; label: string; to: string; nav: NavItem[] }

const ic = 'h-5 w-5';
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
      ...(user.roles.includes('SUPER_ADMIN') ? [{ to: '/admin/theme', label: 'Site theme', icon: <Palette className={ic} /> }] : []),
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
      <button aria-label="Notifications" onClick={() => { setOpen(!open); reload(); }} className="act">
        <Bell className="h-[23px] w-[23px]" />
        {Boolean(data?.unread) && <span className="count">{data!.unread}</span>}
      </button>
      {open && (
        <div className="fixed inset-x-3 top-[calc(var(--bar)-4px)] z-40 overflow-hidden rounded-xl border bg-white text-ink shadow-xl sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96">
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
  const seg = (on: boolean) => cx('flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold whitespace-nowrap transition', on ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-700 hover:bg-white/60');
  return (
    <nav aria-label="Switch dashboard" className={cx('flex gap-1 rounded-[11px] bg-brand-50 p-1', className)}>
      <Link to="/account" aria-current={current === 'account' ? 'true' : undefined} className={seg(current === 'account')}><ShoppingBag className="h-4 w-4" />Buyer</Link>
      {account.seller.open
        ? <Link to="/vendor" aria-current={current === 'vendor' ? 'true' : undefined} className={seg(current === 'vendor')}><Store className="h-4 w-4" />Seller</Link>
        : <Link to="/account/sell" title={sellLabel(account)} className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2 py-2 text-sm font-semibold text-brand-700 hover:bg-white"><Store className="h-4 w-4 shrink-0" /><span className="truncate">{account.application.status === 'NOT_APPLIED' ? 'Sell' : 'Seller'}</span></Link>}
    </nav>
  );
}

/** Buyer / Seller switch in the top bar, on every page, for people who can sell (or may apply to). */
function HeaderSwitch() {
  const { user, account } = useAuth();
  const loc = useLocation();
  if (!user || !account || (isPlatformAdmin(user.roles) && !account.seller.open)) return null;
  if (!account.seller.open) return <Link to="/account/sell" className="act hidden !px-3 text-sm shadow-[inset_0_0_0_1px_color-mix(in_srgb,currentColor_30%,transparent)] 2xl:inline-flex">{account.application.status === 'NOT_APPLIED' ? 'Become a Seller' : 'Seller application'}</Link>;
  const onSeller = loc.pathname === '/vendor' || loc.pathname.startsWith('/vendor/');
  const onBuyer = loc.pathname === '/account' || loc.pathname.startsWith('/account/');
  const seg = (on: boolean) => cx('flex items-center gap-1 rounded-lg px-2.5 py-1.5 transition', on ? 'bg-white text-navy-900 shadow-sm' : 'hover:bg-current/10');
  return (
    <nav aria-label="Switch dashboard (top bar)" className="mx-1 hidden items-center gap-0.5 rounded-[10px] bg-current/12 p-1 text-sm font-semibold sm:flex">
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
      <button onClick={() => setOpen(!open)} className="act !px-2" aria-label={`Account menu, ${user.name}`} aria-haspopup="menu" aria-expanded={open}>
        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border bg-white py-1 text-sm text-ink shadow-xl">
          <div className="border-b px-4 py-2"><p className="font-semibold text-navy-900">{user.name}</p><p className="truncate text-xs text-slate-500">{user.email}</p></div>
          <p className="px-4 pt-2 pb-1 text-xs font-semibold text-muted">Dashboards</p>
          {boards.map((b) => <Link role="menuitem" key={b.id} to={b.to} onClick={() => setOpen(false)} className="block px-4 py-2 hover:bg-slate-50">{b.label} dashboard</Link>)}
          <Link role="menuitem" to="/account/wishlist" onClick={() => setOpen(false)} className="block border-t px-4 py-2 hover:bg-slate-50 sm:hidden">Wishlist</Link>
          {account && !account.seller.open && !isPlatformAdmin(user.roles) && <Link role="menuitem" to="/account/sell" onClick={() => setOpen(false)} className="block px-4 py-1.5 font-semibold text-brand-700 hover:bg-slate-50">{sellLabel(account)}</Link>}
          <button role="menuitem" onClick={async () => { await logout(); nav('/'); }} className="mt-1 flex w-full items-center gap-2 border-t px-4 py-2 text-left text-rose-600 hover:bg-rose-50"><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
    </div>
  );
}

const MAIN_NAV: { to: string; label: string; icon: typeof Bell }[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/shop', label: 'Shop products', icon: ShoppingBag },
  { to: '/categories', label: 'Categories', icon: LayoutList },
  { to: '/bulk-deals', label: 'Bulk deals', icon: Boxes },
  { to: '/bulk-procurement', label: 'Bulk procurement', icon: Gavel },
  { to: '/procurement/new', label: 'Post a requirement', icon: ClipboardList },
  { to: '/suppliers', label: 'Find suppliers', icon: Store },
  { to: '/how-it-works', label: 'How it works', icon: Lightbulb },
  { to: '/about', label: 'About us', icon: Building2 },
  { to: '/help', label: 'Help & support', icon: LifeBuoy },
];

/** The admin-managed Construction tab. Null while the module is off for this visitor. */
function useConstructionTab() {
  const { user } = useAuth();
  const { data } = useApi<{ show: boolean; label: string; position: number }>(`/construction/nav?u=${user?.id ?? 'anon'}`);
  return data?.show ? data : null;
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
  const row = 'block w-full truncate px-4 py-2.5 text-left hover:bg-slate-50';
  return (
    <form className={cx('relative', className)} role="search" onSubmit={(e) => { e.preventDefault(); go(`/shop?q=${encodeURIComponent(q)}`); }}>
      <div className="find">
        <Search className="h-5 w-5 shrink-0" aria-hidden />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} placeholder="Search products, brands, categories" aria-label="Search" />
      </div>
      {open && has && debounced.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-lg border bg-white text-sm text-ink shadow-xl">
          {data!.products.map((p) => <button type="button" key={p.id} onMouseDown={() => go(`/product/${p.slug}`)} className={row}>{p.name}</button>)}
          {data!.categories.map((c) => <button type="button" key={c.id} onMouseDown={() => go(`/shop?category=${c.id}`)} className={cx(row, 'text-slate-600')}>in <b>{c.name}</b></button>)}
          {data!.brands.map((b) => <button type="button" key={b.id} onMouseDown={() => go(`/shop?brand=${b.id}`)} className={cx(row, 'text-slate-600')}>Brand: <b>{b.name}</b></button>)}
        </div>
      )}
    </form>
  );
}

type MenuId = 'shop' | 'quotes';
const SIDE_LINKS: Record<MenuId, { title: string; links: [string, string, string][] }> = {
  shop: { title: 'Ways to buy', links: [
    ['/shop', 'All products', 'Browse everything with filters'], ['/bulk-deals', 'Bulk deals', 'Lower prices for larger quantities'],
    ['/shop?onSale=1', 'Offers', 'Products on sale now'], ['/account/tracking', 'Track an order', 'See where your delivery is'],
  ] },
  quotes: { title: 'Learn more', links: [
    ['/how-it-works', 'How it works', 'Shopping and reverse bidding, step by step'], ['/about', 'About us', 'Who runs this marketplace'], ['/help', 'Help & support', 'Answers and contact details'],
  ] },
};
const QUOTE_LINKS: [string, string, string, typeof Bell][] = [
  ['/procurement/new', 'Post a requirement', 'Say what you need, how many and by when. Verified suppliers send sealed quotations.', ClipboardList],
  ['/bulk-procurement', 'Open requirements', 'See what buyers across Nepal are asking for right now.', Gavel],
  ['/suppliers', 'Find suppliers', 'Browse verified suppliers by category and district.', Store],
  ['/account/sell', 'Become a seller', 'Sell products and quote for bulk orders with the same account.', Handshake],
];

/** The full-width panel under the header for "Shop" and "Get quotes". */
function MegaMenu({ id, categories, onClose }: { id: MenuId; categories: Category[]; onClose: () => void }) {
  const side = SIDE_LINKS[id];
  return (
    <>
      <div className="absolute inset-x-0 top-full h-dvh bg-navy-950/35" onClick={onClose} />
      <div id={`menu-${id}`} className="absolute inset-x-0 top-full max-h-[calc(100dvh-var(--bar))] overflow-y-auto border-b bg-white text-ink shadow-2xl">
        <div className="wrap grid grid-cols-[minmax(0,3fr)_minmax(0,1fr)] gap-12 pt-7 pb-9" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) onClose(); }}>
          {id === 'shop' ? (
            <div>
              <div className="mb-3 flex items-center justify-between"><h2 className="text-[26px] font-bold text-navy-900">Categories</h2><Link to="/categories" className="more">All categories <ArrowRight className="h-4 w-4" /></Link></div>
              <ul className="cats grid grid-cols-3 gap-x-10">{categories.map((c) => { const I = categoryIcon(c.id); return <li key={c.id}><Link to={`/shop?category=${c.id}`}><I className="h-6 w-6 shrink-0 text-brand-600" />{c.name}</Link></li>; })}</ul>
            </div>
          ) : (
            <div>
              <h2 className="mb-3 text-[26px] font-bold text-navy-900">Get quotes for bulk orders</h2>
              <ul className="grid grid-cols-2 gap-x-10 gap-y-2">{QUOTE_LINKS.map(([to, t, d, I]) => <li key={to}><Link to={to} className="group flex gap-4 rounded-lg py-3"><I className="mt-0.5 h-6 w-6 shrink-0 text-brand-600" /><span><b className="block text-lg leading-tight text-navy-900 group-hover:text-brand-700">{t}</b><span className="text-muted">{d}</span></span></Link></li>)}</ul>
            </div>
          )}
          <div><h2 className="mb-3 text-[26px] font-bold text-navy-900">{side.title}</h2>{side.links.map(([to, t, d]) => <Link key={to} to={to} className="group block border-b py-2.5"><b className="block font-semibold text-navy-900 group-hover:text-brand-700">{t}</b><span className="text-sm text-muted">{d}</span></Link>)}</div>
        </div>
      </div>
    </>
  );
}

/** Menu panel for small screens. */
function Drawer({ categories, tab, onClose }: { categories: Category[]; tab: { label: string; position: number } | null; onClose: () => void }) {
  const { user } = useAuth();
  const list = [...MAIN_NAV];
  if (tab) list.splice(Math.min(tab.position, list.length), 0, { to: '/construction', label: tab.label, icon: HardHat });
  const item = 'flex min-h-[46px] items-center gap-3 rounded-lg px-3 text-[17px] font-medium';
  return (
    <div className="fixed inset-0 z-50 bg-navy-950/55 xl:hidden" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Menu" className="h-full w-[min(340px,88vw)] overflow-y-auto bg-white p-4 text-ink" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><Logo /><button aria-label="Close menu" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-lg bg-brand-50 text-navy-900"><X className="h-5 w-5" /></button></div>
        <nav aria-label="Main">
          {list.map(({ to, label, icon: I }) => <NavLink key={to} to={to} end={to === '/'} onClick={onClose} className={({ isActive }) => cx(item, isActive ? 'bg-navy-900 text-white' : 'hover:bg-slate-50 [&>svg]:text-brand-600')}><I className="h-5 w-5 shrink-0" />{label}</NavLink>)}
        </nav>
        <div className="my-3 border-t pt-3">
          {user ? <Link to="/dashboard" onClick={onClose} className={cx(item, 'text-brand-700')}><User className="h-5 w-5" />My account</Link>
            : <div className="grid grid-cols-2 gap-2"><Link to="/login" onClick={onClose} className="btn btn-line">Log in</Link><Link to="/register" onClick={onClose} className="btn">Register</Link></div>}
        </div>
        {categories.length > 0 && <><h3 className="mt-4 mb-1 px-3 font-semibold text-muted">Categories</h3>{categories.map((c) => { const I = categoryIcon(c.id); return <Link key={c.id} to={`/shop?category=${c.id}`} onClick={onClose} className={cx(item, 'hover:bg-slate-50')}><I className="h-5 w-5 shrink-0 text-brand-600" />{c.name}</Link>; })}</>}
      </div>
    </div>
  );
}

function Header({ onMenu }: { onMenu?: () => void }) {
  const { user } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState<MenuId | null>(null);
  const bar = useRef<HTMLElement>(null);
  const cart = useApi<{ items: { quantity: number }[] }>(user ? '/cart' : null);
  const cats = useApi<Category[]>('/categories');
  const loc = useLocation();
  useEffect(() => { if (user) cart.reload(); setDrawer(false); setMenu(null); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onCart = () => cart.reload();
    window.addEventListener('ph:cart', onCart);
    return () => window.removeEventListener('ph:cart', onCart);
  }, [cart.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!menu && !drawer) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); setDrawer(false); bar.current?.querySelector<HTMLElement>(`[aria-controls="menu-${menu}"]`)?.focus(); } };
    const out = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) setMenu(null); };
    window.addEventListener('keydown', key);
    document.addEventListener('mousedown', out);
    return () => { window.removeEventListener('keydown', key); document.removeEventListener('mousedown', out); };
  }, [menu, drawer]);
  const count = cart.data?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const tab = useConstructionTab();
  const categories = (cats.data ?? []).filter((c) => !c.parentId && c.active !== false && c.vertical !== 'CONSTRUCTION').slice(0, 18);
  const opener = (id: MenuId, label: string) => <button key={id} type="button" className="act" aria-expanded={menu === id} aria-controls={`menu-${id}`} onClick={() => setMenu(menu === id ? null : id)}>{label}<ChevronDown className={cx('h-4 w-4 opacity-75 transition-transform', menu === id && 'rotate-180')} /></button>;
  const nav = [opener('shop', 'Shop'), opener('quotes', 'Get quotes')];
  // The admin sets the tab's place among all menu entries: before Shop, after the shop entries, or last.
  if (tab) nav.splice(tab.position <= 1 ? 0 : tab.position < 4 ? 1 : 2, 0, <NavLink key="construction" to="/construction" className="act">{tab.label}</NavLink>);
  return (
    <header ref={bar} className="site-top">
      <div className="wrap flex h-16 items-center gap-0.5 md:h-[72px] sm:gap-1.5">
        <button aria-label="Open menu" onClick={onMenu ?? (() => setDrawer(true))} className={cx('act -ml-2.5', onMenu ? 'lg:hidden' : 'xl:hidden')}><Menu className="h-6 w-6" /></button>
        <Logo light />
        <nav className="ml-2 hidden items-center xl:flex" aria-label="Main">{nav}</nav>
        <SearchBox className="mx-2 ml-auto hidden max-w-[520px] min-w-0 flex-1 md:block" />
        <nav className="ml-auto flex items-center gap-0.5 md:ml-0" aria-label="Account">
          <Link to="/procurement/new" className="btn btn-red mr-1 hidden whitespace-nowrap lg:inline-flex">Post a requirement</Link>
          {user && <Link to="/account/wishlist" aria-label="Wishlist" className="act hidden sm:inline-flex"><Heart className="h-[23px] w-[23px]" /></Link>}
          <Link to="/cart" aria-label={`Cart, ${count} items`} className="act">
            <ShoppingCart className="h-[23px] w-[23px]" />
            {count > 0 && <span className="count">{count}</span>}
          </Link>
          {user ? (<><NotificationBell /><HeaderSwitch /><AccountMenu /></>) : (
            <>
              <Link to="/login" className="act">Log in</Link>
              <Link to="/register" className="act hidden sm:inline-flex">Register</Link>
            </>
          )}
        </nav>
      </div>
      <div className="px-4 pb-3.5 md:hidden"><SearchBox /></div>
      {menu && <div className="hidden xl:block"><MegaMenu id={menu} categories={categories} onClose={() => setMenu(null)} /></div>}
      {drawer && <Drawer categories={categories} tab={tab} onClose={() => setDrawer(false)} />}
    </header>
  );
}
function DataModeBanner() {
  const { config } = useAuth();
  // Shown only on development / demo installs, never on a real production server.
  if (!config || config.dataMode === 'firebase' || !config.demoLogin) return null;
  return <div className="bg-amber-100 px-4 py-1 text-center text-xs text-amber-900">Demo mode: records labelled <b>Sample data</b> are demonstration records, and the demo accounts share a published password. Do not use real customer details here.</div>;
}

const FOOTER: [string, [string, string][]][] = [
  ['Shop', [['/shop', 'All products'], ['/categories', 'Categories'], ['/bulk-deals', 'Bulk deals'], ['/shop?onSale=1', 'Offers'], ['/account/orders', 'Track an order']]],
  ['Procurement', [['/procurement/new', 'Post a requirement'], ['/bulk-procurement', 'Open requirements'], ['/suppliers', 'Find suppliers'], ['/account/sell', 'Become a seller']]],
  ['Company', [['/about', 'About us'], ['/how-it-works', 'How it works'], ['/help', 'Help & support'], ['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/returns', 'Returns & refunds']]],
];

export function PublicLayout() {
  const { config } = useAuth();
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-screen flex-col">
      <DataModeBanner />
      <Header />
      <main className="flex-1"><Outlet /></main>
      <CampaignHost />
      {!isQuiet(pathname) && <PromoSlot placement="FOOTER" className="wrap mt-12" />}
      <footer className={cx('on-dark bg-navy-950 text-foot', pathname !== '/' && 'mt-16')}>
        <div className="wrap grid gap-8 pt-12 pb-8 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
          <div><Logo light /><p className="mt-2 max-w-[36ch]">{config?.tagline}</p>{config?.support?.email && <p className="mt-3">Support: <a href={`mailto:${config.support.email}`} className="hover:text-white hover:underline">{config.support.email}</a>{config.support.phone && <><br />{config.support.phone}</>}</p>}</div>
          {FOOTER.map(([title, links]) => <div key={title}><h2 className="mb-1.5 text-lg font-semibold text-white">{title}</h2><ul>{links.map(([to, label]) => <li key={to}><Link to={to} className="inline-block py-1.5 hover:text-white hover:underline">{label}</Link></li>)}</ul></div>)}
        </div>
        <div className="wrap pb-6"><p className="border-t border-white/15 pt-4 text-sm">© {new Date().getFullYear()} {config?.platformName ?? 'Byapari'}. All rights reserved. Prices in NPR.</p></div>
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
    <aside className="flex h-full w-[272px] flex-col border-r bg-white">
      <div className="border-b p-3">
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
          <div key={n.to + n.label}>{n.group && <p className="px-3 pt-4 pb-1 text-sm font-semibold text-muted">{n.group}</p>}<NavLink to={n.to} end={n.end} className={({ isActive }) => cx('flex min-h-[42px] items-center gap-3 rounded-[9px] px-3 py-1.5 leading-tight font-medium transition [&>svg]:shrink-0', isActive ? 'bg-navy-900 text-white' : 'text-ink hover:bg-brand-50 [&>svg]:text-brand-600')}>
            {n.icon}{n.label}
          </NavLink></div>
        ))}
      </nav>
      <div className="border-t p-3 text-sm text-slate-500">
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
        <div className="sticky top-[var(--bar)] hidden h-[calc(100dvh-var(--bar))] lg:block">{sidebar}</div>
        {open && (
          <div className="fixed inset-0 z-40 flex bg-navy-950/55 lg:hidden" onClick={() => setOpen(false)}>
            <div onClick={(e) => e.stopPropagation()} className="relative h-full">{sidebar}<button aria-label="Close menu" className="absolute top-3 -right-10 rounded bg-white p-1.5" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button></div>
          </div>
        )}
        <main className="min-w-0 flex-1 px-4 pt-6 pb-16 sm:px-6 lg:px-8 xl:px-10">
          <DashboardSwitcher current={current?.id} className="mb-4 max-w-sm lg:hidden" />
          {side === 'seller' && account?.application.status === 'SUSPENDED' && <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Selling is suspended{account.application.reason ? `: ${account.application.reason}` : ''}. You can finish existing orders and see your records, but not sell, quote or advertise. <Link to="/support/new" className="font-semibold underline">Contact support</Link></div>}
          {blocked ? <Empty title={`${blocked.label} is switched off`}>This section is not available right now.</Empty> : <Outlet />}
        </main>
      </div>
    </div>
  );
}
