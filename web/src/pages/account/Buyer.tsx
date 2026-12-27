// Buyer dashboard pages. Everything shown comes from the account's own records and live listings.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Download, FileText, Handshake, Heart, MapPin, MessageSquare, ShoppingBag, Star, Store, Truck } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, label, money } from '../../lib/format';
import { ProductCard } from '../../components/product';
import { OfferList } from '../../components/bulk';
import { sellLabel } from '../../components/layout';
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Notice, NumberInput, PageHeader, Pagination, Select, Stat, StatusBadge, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { APPLICATION_LABELS, type ApplicationStatus, type BuyerRecSection, type UserPreferences } from '@shared/accounts';
import { PROVINCES, districtsOf } from '@shared/nepal';
import type { Category, Order, Paginated, Product } from '@shared/types';
import VendorProfile from '../vendor/Profile';
import { AccountBanner } from './Account';

// ── Overview ─────────────────────────────────────────────
interface Overview {
  stats: { totalOrders: number; pendingOrders: number; completedOrders: number; activeBids: number; savedProducts: number; pendingQuotations: number };
  recentOrders: { id: string; orderNumber: string; createdAt: string; total: number; status: string; items: number }[];
  toDo: { text: string; link: string }[];
}
export function BuyerOverview() {
  const { user, account } = useAuth();
  const { data, loading, error, reload } = useApi<Overview>('/me/buyer/overview');
  const s = data?.stats;
  return (
    <div>
      <PageHeader title={`Welcome, ${user?.name.split(' ')[0]}`} subtitle="Your buyer dashboard" actions={<>
        {account && !account.seller.open && <Link to="/account/sell"><Button variant="secondary"><Store className="h-4 w-4" />{sellLabel(account)}</Button></Link>}
        <Link to="/procurement/new"><Button variant="red">Post a purchase requirement</Button></Link>
      </>} />
      <AccountBanner />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="stats" /> : s && <>
        <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Total orders" value={s.totalOrders} icon={<ShoppingBag className="h-5 w-5" />} />
          <Stat label="Pending orders" value={s.pendingOrders} icon={<Truck className="h-5 w-5" />} hint={<Link to="/account/tracking" className="text-brand-700">Track</Link>} />
          <Stat label="Completed orders" value={s.completedOrders} icon={<CheckCircle2 className="h-5 w-5" />} />
          <Stat label="Active bids" value={s.activeBids} icon={<Handshake className="h-5 w-5" />} hint={<Link to="/account/bulk-bids" className="text-brand-700">Bulk bids</Link>} />
          <Stat label="Saved products" value={s.savedProducts} icon={<Heart className="h-5 w-5" />} hint={<Link to="/account/wishlist" className="text-brand-700">Wishlist</Link>} />
          <Stat label="Pending quotations" value={s.pendingQuotations} icon={<FileText className="h-5 w-5" />} hint={<Link to="/account/quotations" className="text-brand-700">Compare</Link>} />
        </div>
        {data.toDo.length > 0 && <ul aria-label="Waiting for you" className="on-dark mt-6 rounded-2xl bg-navy-900 px-[clamp(18px,2.6vw,30px)] py-2 text-soft">{data.toDo.map((t) => <li key={t.text} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/15 py-4 first:border-0"><Clock className="h-6 w-6 shrink-0 text-brand-200" /><b className="min-w-0 flex-1 text-lg leading-snug text-white">{t.text}</b><Link to={t.link} aria-label={`Open: ${t.text}`} className="btn btn-glass">Open</Link></li>)}</ul>}
        <Card title="Recent orders" className="mt-6" actions={<Link to="/account/orders" className="text-xs font-semibold text-brand-700">View all</Link>}>
          {data.recentOrders.length ? <ul className="divide-y text-sm">{data.recentOrders.map((o) => <li key={o.id}><Link to={`/account/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 hover:text-brand-700"><span><b>{o.orderNumber}</b> · {date(o.createdAt)} · {o.items} item{o.items === 1 ? '' : 's'}</span><span className="flex items-center gap-2">{money(o.total)}<StatusBadge status={o.status} /></span></Link></li>)}</ul>
            : <Empty title="No orders yet"><Link to="/shop" className="text-brand-700">Start shopping</Link></Empty>}
        </Card>
      </>}
      {account?.recommendations.buyer && <div className="mt-8"><Recommendations limit={4} only={['recentlyViewed', 'fromPurchases', 'similar', 'trending', 'bulkDeals']} max={3} /></div>}
    </div>
  );
}

// ── Recommendations ──────────────────────────────────────
interface Recs { enabled: boolean; personal: boolean; sections: BuyerRecSection[] }
function Recommendations({ limit, only, max }: { limit: number; only: string[]; max?: number }) {
  const { data, loading, error, reload } = useApi<Recs>(`/me/recommendations/buyer?limit=${limit}`);
  if (loading && !data) return <Skeleton as="products" n={4} className="md:grid-cols-3 xl:grid-cols-4" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data?.enabled) return <Empty title="Recommendations are switched off">You can still browse the shop and bulk deals.</Empty>;
  const sections = data.sections.filter((s) => only.includes(s.key)).slice(0, max);
  if (!sections.length) return max ? null : <Empty title="Nothing to recommend yet">View products, save favourites or choose categories under <Link to="/account/personalization" className="font-semibold text-brand-700">Personalization</Link>.</Empty>;
  return <div className="space-y-8">{sections.map((s) => <RecSection key={s.key} s={s} />)}</div>;
}
function RecSection({ s }: { s: BuyerRecSection }) {
  return (
    <section aria-label={s.title}>
      <div className="mb-3"><h2 className="text-[26px] font-bold text-navy-900">{s.title}</h2><p className="text-sm text-slate-500">{s.reason}</p></div>
      {s.products && <div className="grid grid-cols-2 gap-x-[22px] gap-y-[34px] md:grid-cols-3 xl:grid-cols-4">{s.products.map((p) => <ProductCard key={p.id} p={p} />)}</div>}
      {s.vendors && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{s.vendors.map((v) => (
        <Link key={v.id} to={`/store/${v.slug}`} className="card p-4 text-sm hover:border-brand-500">
          <p className="font-semibold text-navy-900">{v.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">{v.district && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{v.district}</span>}<span className="flex items-center gap-1"><Star className="h-3.5 w-3.5" />{v.ratingCount ? `${v.rating.toFixed(1)} (${v.ratingCount})` : 'No ratings yet'}</span></p>
          <p className="mt-2 text-slate-600">{v.why}</p>
        </Link>))}</div>}
      {s.categories && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{s.categories.map((c) => (
        <Link key={c.id} to={`/shop?category=${c.id}`} className="card overflow-hidden text-sm hover:border-brand-500">{c.imageUrl && <img src={c.imageUrl} alt="" loading="lazy" className="h-20 w-full object-cover" />}<div className="p-3"><p className="font-semibold text-navy-900">{c.name}</p><p className="text-xs text-slate-500">{c.why}</p></div></Link>))}</div>}
    </section>
  );
}
const personalize = <Link to="/account/personalization"><Button variant="secondary">Personalization</Button></Link>;
export function RecommendedProducts() {
  return <div><PageHeader title="Recommended products" subtitle="Based on your activity and live listings. Each group says why it is shown." actions={personalize} /><Recommendations limit={8} only={['recentlyViewed', 'fromPurchases', 'similar', 'trending', 'bulkDeals', 'offers', 'constructionMaterials', 'categories']} /></div>;
}
export function RecommendedVendors() {
  return <div><PageHeader title="Recommended vendors" subtitle="Approved sellers only. Turn on location under Personalization to see vendors near you." actions={personalize} /><Recommendations limit={9} only={['vendors', 'nearbyVendors', 'constructionServices']} /></div>;
}

export function RecentlyViewed() {
  const { data, loading, error, reload } = useApi<(Product & { viewedAt: string })[]>('/me/history');
  const { confirm, dialog } = useConfirm();
  const act = useAction();
  const clear = async () => {
    if (!(await confirm({ title: 'Clear your history?', body: 'Viewed products and searches are deleted.', danger: true, confirmLabel: 'Clear' }))) return;
    await act.run(() => api.delete('/me/history'));
    localStorage.removeItem('by_recent');
    reload();
  };
  return (
    <div>
      <PageHeader title="Recently viewed" subtitle="Saved with your account. Sellers and other users cannot see it." actions={<>{personalize}{Boolean(data?.length) && <Button variant="secondary" busy={act.busy} onClick={clear}>Clear</Button>}</>} />
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading && !data ? <Skeleton as="products" n={8} className="md:grid-cols-3 xl:grid-cols-4" /> : !data?.length ? <Empty title="Nothing viewed yet"><Link to="/shop" className="text-brand-700">Browse products</Link></Empty>
        : <div className="grid grid-cols-2 gap-x-[22px] gap-y-[34px] md:grid-cols-3 xl:grid-cols-4">{data.map((p) => <ProductCard key={p.id} p={p} />)}</div>}
      {dialog}
    </div>
  );
}

// ── Orders ───────────────────────────────────────────────
const STEPS = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];
export function TrackOrders() {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<Order>>(`/orders${qs({ status: STEPS.slice(0, 6).join(','), page, pageSize: 10 })}`);
  return (
    <div>
      <PageHeader title="Track orders" subtitle="Orders that are not delivered yet. Sellers enter the courier details." />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="rows" /> : !data?.items.length ? <Empty title="No orders on the way"><Link to="/account/orders" className="text-brand-700">See all orders</Link></Empty> : (
        <div className="space-y-4">{data.items.map((o) => {
          const at = STEPS.indexOf(o.status);
          const ship = o.shipment;
          return (
            <Card key={o.id}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><Link to={`/account/orders/${o.id}`} className="font-semibold text-navy-900 hover:text-brand-700">{o.orderNumber}</Link><StatusBadge status={o.status} /></div>
              <p className="mt-1 truncate text-sm text-slate-600">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</p>
              <div className="mt-3 flex gap-1" role="img" aria-label={`Step ${at + 1} of ${STEPS.length}: ${label(o.status)}`}>{STEPS.map((s, i) => <span key={s} className={cx('h-1.5 flex-1 rounded-full', i <= at ? 'bg-brand-600' : 'bg-slate-200')} />)}</div>
              <p className="mt-2 text-xs text-slate-500">
                {ship?.courier ? `${ship.courier}${ship.trackingNumber ? ` · ${ship.trackingNumber}` : ''}${ship.estimatedDelivery ? ` · expected ${date(ship.estimatedDelivery)}` : ''}` : 'No courier details yet'}
                {ship?.trackingUrl && /^https?:\/\//i.test(ship.trackingUrl) && <> · <a href={ship.trackingUrl} target="_blank" rel="noreferrer noopener" className="font-semibold text-brand-700">Courier page</a></>} · updated {dateTime(o.updatedAt)}
              </p>
            </Card>
          );
        })}<Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></div>
      )}
    </div>
  );
}

export function MyBulkBids() {
  return <div><PageHeader title="My bulk bids" subtitle="Offers you made on bulk deals. An agreed price is ordered through the normal cart and checkout." actions={<Link to="/bulk-deals"><Button variant="secondary">Browse bulk deals</Button></Link>} /><OfferList side="buyer" /></div>;
}

// ── Quotations, messages, returns, invoices ──────────────
interface QuoteRow { id: string; requirementId: string; ref: string; title: string; vendorName: string; total: number; validUntil: string; completionTime: string; status: string }
export function MyQuotations() {
  const { data, loading, error, reload } = useApi<QuoteRow[]>('/me/quotations');
  return (
    <div>
      <PageHeader title="My quotations" subtitle="Construction quotations you received. Quotations for purchase requirements are on each requirement." actions={<Link to="/procurement/requirements"><Button variant="secondary">Purchase requirements</Button></Link>} />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="tableCard" /> : !data?.length ? <Empty title="No quotations yet"><Link to="/construction/post" className="text-brand-700">Post a construction requirement</Link></Empty> : (
        <Card><div className="overflow-x-auto"><table className="table-base min-w-[640px]"><thead><tr><th>Requirement</th><th>Vendor</th><th className="text-right">Total</th><th>Completion</th><th>Valid until</th><th>Status</th></tr></thead>
          <tbody>{data.map((x) => <tr key={x.id}><td><Link to={`/account/construction/${x.requirementId}`} className="font-semibold text-navy-900 hover:text-brand-700">{x.ref}</Link><p className="text-xs text-slate-500">{x.title}</p></td><td>{x.vendorName}</td><td className="text-right font-semibold">{money(x.total)}</td><td>{x.completionTime}</td><td>{date(x.validUntil)}</td><td><StatusBadge status={x.status} /></td></tr>)}</tbody></table></div></Card>
      )}
    </div>
  );
}

interface Thread { id: string; kind: string; title: string; preview: string; at: string; waiting: boolean; link: string }
export function Messages({ side }: { side: 'buyer' | 'seller' }) {
  const { data, loading, error, reload } = useApi<Thread[]>(`/me/messages?side=${side}`);
  return (
    <div>
      <PageHeader title="Messages" subtitle="Product questions, bulk bids, construction messages and support in one list. Open a conversation to reply." />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="listCard" /> : !data?.length ? <Empty title="No messages yet" icon={<MessageSquare className="h-6 w-6" />} /> : (
        <div className="card divide-y">{data.map((t) => (
          <Link key={t.kind + t.id} to={t.link} className="flex items-start justify-between gap-3 p-4 text-sm hover:bg-slate-50">
            <span className="min-w-0"><span className="flex flex-wrap items-center gap-2"><Badge color="gray">{t.kind}</Badge>{t.waiting && <Badge color="amber">Needs a reply</Badge>}</span><span className="mt-1 block font-semibold text-navy-900">{t.title}</span><span className="block truncate text-slate-600">{t.preview}</span></span>
            <span className="shrink-0 text-xs text-slate-500">{date(t.at)}</span>
          </Link>))}</div>
      )}
    </div>
  );
}

interface RefundRow { id: string; orderId: string; orderNumber?: string; amount: number; reason: string; status: string; reference?: string; createdAt: string }
export function Returns() {
  const refunds = useApi<RefundRow[]>('/me/refunds');
  const orders = useApi<Paginated<Order>>('/orders?status=RETURN_REQUESTED,RETURNED,REFUNDED&pageSize=50');
  return (
    <div className="space-y-6">
      <PageHeader title="Returns & refunds" subtitle="To return something, open the delivered order and choose Request return." actions={<Link to="/account/orders"><Button variant="secondary">My orders</Button></Link>} />
      <ErrorBox message={refunds.error ?? orders.error} onRetry={() => { refunds.reload(); orders.reload(); }} />
      <Card title="Returns">{orders.loading && !orders.data ? <Skeleton as="lines" n={3} /> : !orders.data?.items.length ? <Empty title="No returns" /> : <ul className="divide-y text-sm">{orders.data.items.map((o) => <li key={o.id}><Link to={`/account/orders/${o.id}`} className="flex flex-wrap justify-between gap-2 py-2 hover:text-brand-700"><span><b>{o.orderNumber}</b> · {date(o.createdAt)}</span><span className="flex items-center gap-2">{money(o.total)}<StatusBadge status={o.status} /></span></Link></li>)}</ul>}</Card>
      <Card title="Refunds">{refunds.loading && !refunds.data ? <Skeleton as="table" n={3} /> : !refunds.data?.length ? <Empty title="No refunds" /> : <div className="overflow-x-auto"><table className="table-base min-w-[560px]"><thead><tr><th>Order</th><th>Date</th><th>Reason</th><th className="text-right">Amount</th><th>Status</th></tr></thead><tbody>{refunds.data.map((r) => <tr key={r.id}><td><Link to={`/account/orders/${r.orderId}`} className="font-semibold hover:text-brand-700">{r.orderNumber ?? 'Order'}</Link></td><td>{date(r.createdAt)}</td><td>{r.reason}</td><td className="text-right">{money(r.amount)}</td><td><StatusBadge status={r.status} />{r.reference && <p className="text-xs text-slate-500">Ref {r.reference}</p>}</td></tr>)}</tbody></table></div>}</Card>
    </div>
  );
}

interface InvoiceRow { id: string; invoiceNumber: string; title: string; issuedAt: string; total: number; orderId: string; orders: string[] }
export function MyInvoices() {
  const { data, loading, error, reload } = useApi<InvoiceRow[]>('/me/invoices');
  const act = useAction();
  return (
    <div>
      <PageHeader title="Invoices & payments" subtitle="Invoices for your shopping orders. Payment status is on each order." />
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading && !data ? <Skeleton as="tableCard" /> : !data?.length ? <Empty title="No invoices yet">You can create an invoice from any of <Link to="/account/orders" className="text-brand-700">your orders</Link>.</Empty> : (
        <Card><div className="overflow-x-auto"><table className="table-base min-w-[560px]"><thead><tr><th>Number</th><th>Type</th><th>Date</th><th>Orders</th><th className="text-right">Total</th><th /></tr></thead><tbody>{data.map((i) => <tr key={i.id}><td className="font-semibold">{i.invoiceNumber}</td><td>{i.title}</td><td>{date(i.issuedAt)}</td><td className="text-xs">{i.orders.join(', ')}</td><td className="text-right">{money(i.total)}</td><td><Button size="sm" variant="secondary" onClick={() => act.run(() => download(`/orders/${i.orderId}/customer-invoice.pdf`, `${i.invoiceNumber}.pdf`))}><Download className="h-3.5 w-3.5" />PDF</Button></td></tr>)}</tbody></table></div></Card>
      )}
    </div>
  );
}

// ── Personalization ──────────────────────────────────────
type Prefs = UserPreferences & { homeDistrict: string | null; views: number; searches: string[] };
type ListKey = 'favouriteCategoryIds' | 'hiddenCategoryIds';
export function Personalization() {
  const { data, loading, error, reload } = useApi<Prefs>('/me/preferences');
  const cats = useApi<Category[]>('/categories');
  const [f, setF] = useState<Prefs | null>(null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if ((loading && !data) || !f) return <Skeleton as="formPage" />;
  const tops = (cats.data ?? []).filter((c) => !c.parentId && c.active !== false);
  const toggle = (k: ListKey, id: string) => {
    const other: ListKey = k === 'favouriteCategoryIds' ? 'hiddenCategoryIds' : 'favouriteCategoryIds';
    setF({ ...f, [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id], [other]: f[other].filter((x) => x !== id) });
  };
  const chips = (k: ListKey) => (
    <div className="flex flex-wrap gap-2">{tops.map((c) => <button type="button" key={c.id} aria-pressed={f[k].includes(c.id)} onClick={() => toggle(k, c.id)} className={cx('rounded-full border px-3 py-1 text-xs', f[k].includes(c.id) ? 'border-brand-600 bg-brand-50 font-semibold text-brand-700' : 'border-slate-300 text-slate-600')}>{c.name}</button>)}</div>
  );
  const save = async () => {
    if (data?.personalization && !f.personalization && !(await confirm({ title: 'Turn personalization off?', body: 'Your viewing and search history is deleted and no new history is kept.', confirmLabel: 'Turn off' }))) return;
    const { personalization, useLocation, district, favouriteCategoryIds, hiddenCategoryIds, priceMin, priceMax } = f;
    const ok = await act.run(() => api.put('/me/preferences', { personalization, useLocation, district: district || undefined, favouriteCategoryIds, hiddenCategoryIds, priceMin: priceMin || null, priceMax: priceMax || null }));
    if (ok) { toast('Preferences saved'); if (!personalization) localStorage.removeItem('by_recent'); reload(); }
  };
  const clear = async () => {
    if (!(await confirm({ title: 'Clear your history?', body: 'Viewed products and searches are deleted.', danger: true, confirmLabel: 'Clear history' }))) return;
    if (await act.run(() => api.delete('/me/history'))) { localStorage.removeItem('by_recent'); toast('History cleared'); reload(); }
  };
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Personalization" subtitle="Decide what recommendations may use. Your history is never shown to sellers or other users." />
      <Card title="Recommendations">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={f.personalization} onChange={(e) => setF({ ...f, personalization: e.target.checked })} /><span><b className="text-navy-900">Personal recommendations</b><br />Uses products you viewed, what you searched for, your orders and your wishlist. When off, you see general suggestions only and no history is kept.</span></label>
        <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={f.useLocation} onChange={(e) => setF({ ...f, useLocation: e.target.checked })} /><span><b className="text-navy-900">Show vendors near me</b><br />Uses a district only. Your device location is not read.</span></label>
        {f.useLocation && <div className="mt-3 max-w-xs pl-7"><Field label="District"><Select value={f.district ?? ''} onChange={(e) => setF({ ...f, district: e.target.value })}><option value="">{f.homeDistrict ? `From my address (${f.homeDistrict})` : 'Choose a district'}</option>{PROVINCES.map((p) => <optgroup key={p} label={p}>{districtsOf(p).map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>)}</Select></Field></div>}
      </Card>
      <Card title="Favourite categories"><p className="mb-3 text-sm text-slate-600">Shown first in your recommendations.</p>{chips('favouriteCategoryIds')}</Card>
      <Card title="Do not recommend"><p className="mb-3 text-sm text-slate-600">You can still find these in the shop.</p>{chips('hiddenCategoryIds')}</Card>
      <Card title="Price range (NPR, optional)">
        <div className="grid max-w-md grid-cols-2 gap-3"><Field label="From" hint="0 = no minimum"><NumberInput value={f.priceMin ?? 0} onValueChange={(priceMin) => setF({ ...f, priceMin })} /></Field><Field label="To" hint="0 = no maximum" error={act.fieldErrors.priceMax}><NumberInput value={f.priceMax ?? 0} onValueChange={(priceMax) => setF({ ...f, priceMax })} /></Field></div>
      </Card>
      <ErrorBox message={act.error} />
      <Button busy={act.busy} onClick={save}>Save preferences</Button>
      <Card title="My history">
        <p className="text-sm text-slate-600">{f.views} viewed product{f.views === 1 ? '' : 's'}{f.searches.length ? ` · searches: ${f.searches.slice(0, 10).join(', ')}` : ' · no searches'}</p>
        <Button className="mt-3" variant="secondary" disabled={!f.views && !f.searches.length} onClick={clear}>Clear history</Button>
      </Card>
      {dialog}
    </div>
  );
}

// ── Become a seller ──────────────────────────────────────
const PATH: ApplicationStatus[] = ['NOT_APPLIED', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'];
const PATH_TEXT = ['Apply', 'Submitted', 'Review', 'Approved'];
const HELP: Record<ApplicationStatus, string> = {
  NOT_APPLIED: 'Fill in your business details, save, upload your documents, then press Submit for verification.',
  SUBMITTED: 'Your application was sent. Our team checks it and you get a notification.',
  UNDER_REVIEW: 'Our team is checking your details and documents.',
  ADDITIONAL_DOCUMENTS_REQUIRED: 'We need more documents before we can decide. Upload them below and submit again.',
  APPROVED: 'You can sell. Your buyer dashboard, orders and wishlist stay as they were.',
  REJECTED: 'Your application was not approved. Correct the details below and submit again.',
  SUSPENDED: 'Selling is suspended. You can still buy, and finish open orders in the seller dashboard.',
};
export function BecomeSeller() {
  const { user, account, accountReady, reloadAccount } = useAuth();
  if (!accountReady) return <Skeleton as="page" />;
  if (user?.status === 'PENDING') return <div className="max-w-5xl"><PageHeader title="Become a seller" subtitle="Sell with the account you already have. No second account or login." /><AccountBanner /></div>;
  if (!account) return <ErrorBox message="Your account details could not be loaded." onRetry={reloadAccount} />;
  const { status, reason } = account.application;
  const at = status === 'ADDITIONAL_DOCUMENTS_REQUIRED' || status === 'REJECTED' ? 2 : PATH.indexOf(status);
  const color = status === 'APPROVED' ? 'green' : status === 'REJECTED' || status === 'SUSPENDED' ? 'red' : status === 'NOT_APPLIED' ? 'gray' : 'amber';
  return (
    <div className="max-w-5xl">
      <PageHeader title={status === 'NOT_APPLIED' ? 'Become a seller' : 'Seller application'} subtitle="Sell with the account you already have. No second account or login." actions={account.seller.open && <Link to="/vendor"><Button><Store className="h-4 w-4" />Open seller dashboard</Button></Link>} />
      <Card>
        <div className="flex items-center gap-2 text-sm">Status <Badge color={color}>{APPLICATION_LABELS[status]}</Badge></div>
        {status !== 'SUSPENDED' && <ol className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">{PATH.map((p, i) => <li key={p}><span className={cx('mb-1 block h-1.5 rounded-full', i <= at ? 'bg-brand-600' : 'bg-slate-200')} /><span className={i <= at ? 'font-semibold text-navy-900' : 'text-slate-500'}>{PATH_TEXT[i]}</span></li>)}</ol>}
        <p className="mt-4 text-sm text-slate-600">{HELP[status]}</p>
        {reason && ['ADDITIONAL_DOCUMENTS_REQUIRED', 'REJECTED', 'SUSPENDED'].includes(status) && <div className="mt-3"><Notice tone="amber">Message from our team: {reason}</Notice></div>}
      </Card>
      {!account.seller.open && <div className="mt-6"><VendorProfile view="application" /></div>}
    </div>
  );
}
