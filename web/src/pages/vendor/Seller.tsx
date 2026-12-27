// Seller dashboard pages. Figures come from the seller's own records; demand figures come from aggregated shopper activity.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Briefcase, CheckCircle2, Download, Gavel, Handshake, Lightbulb, Package, Pencil, ShoppingBag, Star, Truck, Wallet } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, label, money, toLocalInput, fromLocalInput } from '../../lib/format';
import { DayBars, num, RankBars } from '../../components/charts';
import { OfferList } from '../../components/bulk';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, NumberInput, PageHeader, Pagination, Select, Stat, StatusBadge, Tabs, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { AccountBanner } from '../account/Account';
import { OrdersTable } from '../account/Orders';
import { dealLive } from '@shared/bulk';
import { DEMAND_DAYS, MIN_DEMAND, type SellerCategories, type SellerRecSection } from '@shared/accounts';
import type { Paginated, Product, Vendor } from '@shared/types';

// ── Overview ─────────────────────────────────────────────
interface Overview {
  business: { name: string; status: string; reason?: string; slug: string };
  stats: { totalSales: number; pendingOrders: number; completedOrders: number; activeProducts: number; lowStockProducts: number; pendingBids: number; acceptedBids: number; availableBalance?: number; pendingSettlements?: number };
  recentOrders: { id: string; orderNumber: string; createdAt: string; total: number; status: string; items: number }[];
}
const ic = 'h-5 w-5';
const go = (to: string, text: string) => <Link to={to} className="text-brand-700">{text}</Link>;
export function SellerOverview() {
  const { account } = useAuth();
  const { data, loading, error, reload } = useApi<Overview>('/me/seller/overview');
  const tips = useApi<SellerRecs>(account?.recommendations.seller ? '/me/recommendations/seller' : null);
  if (loading && !data) return <Skeleton as="statsPage" />;
  if (error || !data) return <ErrorBox message={error ?? 'Could not load'} onRetry={reload} />;
  const s = data.stats;
  const top = (tips.data?.sections ?? []).flatMap((x) => x.tips.slice(0, 1)).slice(0, 4);
  return (
    <div>
      <PageHeader title={data.business.name} subtitle={<span className="flex items-center gap-2">Seller dashboard <StatusBadge status={data.business.status} /></span>} actions={<><Link to={`/store/${data.business.slug}`}><Button variant="secondary">View store</Button></Link><Link to="/vendor/products/new"><Button variant="accent">Add product</Button></Link></>} />
      <AccountBanner />
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Total sales" value={money(s.totalSales)} icon={<ShoppingBag className={ic} />} hint="Without cancelled orders" />
        <Stat label="Pending orders" value={s.pendingOrders} icon={<Truck className={ic} />} hint={go('/vendor/fulfilment', 'Fulfil')} />
        <Stat label="Completed orders" value={s.completedOrders} icon={<CheckCircle2 className={ic} />} />
        <Stat label="Active products" value={s.activeProducts} icon={<Package className={ic} />} hint={go('/vendor/products', 'My products')} />
        <Stat label="Low-stock products" value={s.lowStockProducts} icon={<AlertTriangle className={ic} />} hint={go('/vendor/inventory?stock=low', 'Restock')} />
        <Stat label="Pending bids" value={s.pendingBids} icon={<Handshake className={ic} />} hint={go('/vendor/bulk-bids', 'Answer')} />
        <Stat label="Accepted bids" value={s.acceptedBids} icon={<Gavel className={ic} />} />
        {s.availableBalance !== undefined && <Stat label="Available balance" value={money(s.availableBalance)} icon={<Wallet className={ic} />} hint={go('/vendor/finance', 'Payouts')} />}
        {s.pendingSettlements !== undefined && <Stat label="Pending settlements" value={money(s.pendingSettlements)} icon={<Briefcase className={ic} />} />}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Recent orders" actions={<Link to="/vendor/orders" className="text-xs font-semibold text-brand-700">View all</Link>}>
          {data.recentOrders.length ? <ul className="divide-y text-sm">{data.recentOrders.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><b>{o.orderNumber}</b> · {date(o.createdAt)}</span><span className="flex items-center gap-2">{money(o.total)}<StatusBadge status={o.status} /></span></li>)}</ul> : <Empty title="No orders yet" />}
        </Card>
        {account?.recommendations.seller && <Card title="Suggestions" actions={<Link to="/vendor/recommendations" className="text-xs font-semibold text-brand-700">View all</Link>}>
          {tips.loading && !tips.data ? <Skeleton as="lines" n={4} /> : top.length ? <ul className="divide-y text-sm">{top.map((t) => <li key={t.id} className="py-2"><Link to={t.link} className="font-semibold text-navy-900 hover:text-brand-700">{t.title}</Link><p className="text-slate-600">{t.detail}</p></li>)}</ul> : <Empty title="No suggestions right now" />}
        </Card>}
      </div>
    </div>
  );
}

// ── Catalog ──────────────────────────────────────────────
type Row = Product & { vendorName?: string };
/** The seller's own products with search and paging, shared by the inventory, discount and bulk pages. */
function useMyProducts(extra: Record<string, string> = {}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const r = useApi<Paginated<Row>>(`/products${qs({ mine: 1, q, page, pageSize: 20, sort: 'name', ...extra })}`);
  const search = <Input placeholder="Search products" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Search products" />;
  const pager = r.data && <Pagination page={r.data.page} pageSize={r.data.pageSize} total={r.data.total} onPage={setPage} />;
  return { ...r, search, pager, setPage };
}

export function Inventory() {
  const { can } = useAuth();
  const [stock, setStock] = useState<'' | 'low' | 'out'>(() => (new URLSearchParams(window.location.search).get('stock') === 'low' ? 'low' : ''));
  const list = useMyProducts({ stock, sort: 'stock' });
  const me = useApi<{ vendor: Vendor | null }>('/vendors/me');
  const lowAt = me.data?.vendor?.lowStockAt ?? 5;
  const act = useAction();
  const toast = useToast();
  return (
    <div>
      <PageHeader title="Inventory management" subtitle={<>Low stock means {lowAt} or fewer. Change it in <Link to="/vendor/settings" className="text-brand-700">Seller settings</Link>.</>} />
      <Tabs value={stock} onChange={(s) => { setStock(s); list.setPage(1); }} tabs={[{ id: '', label: 'All products' }, { id: 'low', label: 'Low stock' }, { id: 'out', label: 'Out of stock' }]} />
      <Card>
        {list.search}
        <ErrorBox message={list.error ?? act.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Skeleton as="table" /> : !list.data?.items.length ? <Empty title="No products in this list" /> : (
          <div className="overflow-x-auto"><table className="table-base min-w-[560px]"><thead><tr><th>Product</th><th>SKU</th><th>Stock</th><th>Sold</th><th>Status</th></tr></thead>
            <tbody>{list.data.items.map((p) => <tr key={p.id}>
              <td className="font-medium text-navy-900">{p.name}</td><td className="text-xs">{p.sku}</td>
              <td><span className="flex items-center gap-2"><Input key={p.stock} type="number" min={0} defaultValue={p.stock} disabled={!can('product:manage_own')} className="w-24" aria-label={`Stock for ${p.name}`} onBlur={async (e) => { const n = Number(e.target.value); if (n === p.stock || e.target.value === '') return; if (await act.run(() => api.patch(`/products/${p.id}/stock`, { stock: n }))) { toast('Stock updated'); list.reload(); } }} />{p.unit}{p.stock <= 0 ? <Badge color="red">Out</Badge> : p.stock <= lowAt && <Badge color="amber">Low</Badge>}</span></td>
              <td>{p.soldCount}</td><td><StatusBadge status={p.status} /></td></tr>)}</tbody></table>{list.pager}</div>
        )}
      </Card>
    </div>
  );
}

export function Discounts() {
  const { can } = useAuth();
  const list = useMyProducts();
  const act = useAction();
  const toast = useToast();
  return (
    <div>
      <PageHeader title="Discounts" subtitle="A discount shows on the product at once and applies to every order. Platform coupons are managed by administrators." />
      <Card>
        {list.search}
        <ErrorBox message={list.error ?? act.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Skeleton as="table" /> : !list.data?.items.length ? <Empty title="No products yet" /> : (
          <div className="overflow-x-auto"><table className="table-base min-w-[560px]"><thead><tr><th>Product</th><th className="text-right">Price</th><th>Discount %</th><th className="text-right">Customer pays (excl. VAT)</th></tr></thead>
            <tbody>{list.data.items.map((p) => <tr key={p.id}><td className="font-medium text-navy-900">{p.name}</td><td className="text-right">{money(p.price)}</td>
              <td><Input key={p.discountPercent} type="number" min={0} max={90} defaultValue={p.discountPercent} disabled={!can('product:manage_own')} className="w-24" aria-label={`Discount for ${p.name}`} onBlur={async (e) => { const n = Number(e.target.value); if (n === p.discountPercent || e.target.value === '') return; if (await act.run(() => api.patch(`/products/${p.id}/discount`, { discountPercent: n }))) { toast('Discount saved'); list.reload(); } }} /></td>
              <td className="text-right font-semibold">{money(Math.round(p.price * (100 - p.discountPercent)) / 100)}</td></tr>)}</tbody></table>{list.pager}</div>
        )}
      </Card>
    </div>
  );
}

// ── Wholesale ────────────────────────────────────────────
export function BulkListings() {
  const { can } = useAuth();
  const list = useMyProducts();
  const [edit, setEdit] = useState<Row | null>(null);
  const [f, setF] = useState({ active: true, minQty: 10, unitPrice: 0, negotiable: true, note: '', endsAt: '' });
  const act = useAction();
  const toast = useToast();
  const allowed = can('bulk:sell');
  const start = (p: Row) => {
    const d = p.bulkDeal;
    setF(d ? { active: d.active, minQty: d.minQty, unitPrice: d.unitPrice, negotiable: d.negotiable, note: d.note ?? '', endsAt: toLocalInput(d.endsAt ?? undefined) } : { active: true, minQty: Math.max(10, p.minOrderQty ?? 1), unitPrice: p.price, negotiable: true, note: '', endsAt: '' });
    act.setError(null); setEdit(p);
  };
  const body = () => ({ ...f, note: f.note || undefined, endsAt: f.endsAt ? fromLocalInput(f.endsAt) : null });
  return (
    <div>
      <PageHeader title="Bulk listings" subtitle="Offer a wholesale price from a minimum quantity. Buyers accept it or make an offer." />
      {!allowed && <div className="mb-4"><Notice tone="amber">Wholesale selling is not available for your account right now. Existing offers stay under Bulk Bids Received.</Notice></div>}
      <Card>
        {list.search}
        <ErrorBox message={list.error} onRetry={list.reload} />
        {list.loading && !list.data ? <Skeleton as="table" /> : !list.data?.items.length ? <Empty title="No products yet"><Link to="/vendor/products/new" className="text-brand-700">Add a product</Link> first.</Empty> : (
          <div className="overflow-x-auto"><table className="table-base min-w-[640px]"><thead><tr><th>Product</th><th>Stock</th><th className="text-right">Normal price</th><th>Bulk listing</th><th /></tr></thead>
            <tbody>{list.data.items.map((p) => { const live = dealLive(p.bulkDeal, Date.now()); return <tr key={p.id}><td className="font-medium text-navy-900">{p.name}</td><td>{p.stock} {p.unit}</td><td className="text-right">{money(p.price)}</td>
              <td>{live ? <><Badge color="green">Live</Badge><p className="text-xs text-slate-600">From {p.bulkDeal!.minQty} at {money(p.bulkDeal!.unitPrice)}{p.bulkDeal!.negotiable ? ', negotiable' : ''}</p></> : p.bulkDeal ? <Badge>{p.bulkDeal.active ? 'Ended' : 'Off'}</Badge> : <span className="text-xs text-slate-500">{p.variants.length ? 'Not available for products with options' : 'None'}</span>}</td>
              <td className="text-right">{allowed && !p.variants.length && <Button size="sm" variant="secondary" onClick={() => start(p)}><Pencil className="h-3.5 w-3.5" />{p.bulkDeal ? 'Edit' : 'Create'}</Button>}</td></tr>; })}</tbody></table>{list.pager}</div>
        )}
      </Card>
      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={`Bulk listing: ${edit?.name ?? ''}`} footer={<Button busy={act.busy} onClick={async () => { if (await act.run(() => api.put(`/products/${edit!.id}/bulk-deal`, body()))) { toast('Bulk listing saved'); setEdit(null); list.reload(); } }}>Save</Button>}>
        {edit && <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Published</label>
          <Field label={`Minimum quantity (${edit.unit})`} hint={`${edit.stock} in stock`} error={act.fieldErrors.minQty}><NumberInput value={f.minQty} onValueChange={(minQty) => setF({ ...f, minQty })} /></Field>
          <Field label="Price each (NPR, excl. VAT)" hint={`Normal price ${money(edit.price)}`} error={act.fieldErrors.unitPrice}><NumberInput decimals={2} value={f.unitPrice} onValueChange={(unitPrice) => setF({ ...f, unitPrice })} /></Field>
          <Field label="Ends (optional)" error={act.fieldErrors.endsAt}><Input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.negotiable} onChange={(e) => setF({ ...f, negotiable: e.target.checked })} />Buyers may offer a lower price</label>
          <Field label="Note for buyers (optional)" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <div className="sm:col-span-2"><ErrorBox message={act.error} /></div>
        </div>}
      </Modal>
    </div>
  );
}
export function BulkBidsReceived() {
  return <div><PageHeader title="Bulk bids received" subtitle="Accept, reject or make a counter-offer. Open offers lapse after 7 days." /><OfferList side="seller" /></div>;
}
export function BidNegotiations() {
  return <div><PageHeader title="Bid negotiations" subtitle="Open offers where you or the buyer already made a counter-offer." /><OfferList side="seller" negotiating /></div>;
}

// ── Orders and customers ─────────────────────────────────
const STAGES = [{ id: 'PENDING', label: 'To confirm' }, { id: 'CONFIRMED,PROCESSING', label: 'To prepare' }, { id: 'PACKED', label: 'To ship' }, { id: 'SHIPPED,OUT_FOR_DELIVERY', label: 'On the way' }, { id: 'RETURN_REQUESTED', label: 'Returns' }];
export function Fulfilment() {
  const [stage, setStage] = useState(STAGES[0].id);
  return (
    <div>
      <PageHeader title="Order fulfilment" subtitle="Work through orders one step at a time. The customer is notified at each step." />
      <Tabs value={stage} onChange={setStage} tabs={STAGES} />
      <OrdersTable key={stage} scope="vendor" only={stage} />
    </div>
  );
}

interface Reviews { average: number; count: number; spread: { stars: number; count: number }[]; items: { id: string; rating: number; comment: string; userName: string; createdAt: string; productName: string; productSlug: string }[] }
export function CustomerReviews() {
  const { data, loading, error, reload } = useApi<Reviews>('/me/seller/reviews');
  return (
    <div>
      <PageHeader title="Customer reviews" subtitle="Reviews from customers who received your products." />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="rows" /> : !data?.count ? <Empty title="No reviews yet" icon={<Star className="h-6 w-6" />} /> : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <Card title="Rating"><p className="mb-4 text-3xl font-bold text-navy-900">{data.average.toFixed(1)}<span className="ml-2 text-sm font-normal text-slate-500">from {data.count} review{data.count === 1 ? '' : 's'}</span></p><RankBars rows={data.spread.map((s) => ({ name: `${s.stars} star${s.stars === 1 ? '' : 's'}`, value: s.count }))} /></Card>
          <div className="space-y-3">{data.items.map((r) => <div key={r.id} className="card p-4 text-sm"><div className="flex items-center justify-between gap-2"><Link to={`/product/${r.productSlug}`} className="font-semibold text-navy-900 hover:text-brand-700">{r.productName}</Link><span className="text-xs text-slate-500">{date(r.createdAt)}</span></div><p className="mt-1 text-amber-500" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}<span className="text-slate-300">{'★'.repeat(5 - r.rating)}</span></p><p className="mt-1 text-slate-700">{r.comment}</p><p className="mt-1 text-xs text-slate-500">{r.userName}</p></div>)}</div>
        </div>
      )}
    </div>
  );
}

interface CQuote { id: string; requirementId: string; ref: string; title: string; district: string; total: number; validUntil: string; status: string; createdAt: string }
export function ConstructionQuotations() {
  const { data, loading, error, reload } = useApi<CQuote[]>('/me/seller/construction-quotes');
  return (
    <div>
      <PageHeader title="Construction quotations" subtitle="Quotations you sent on construction requirements." actions={<Link to="/vendor/construction"><Button variant="secondary">Find requirements</Button></Link>} />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="tableCard" /> : !data?.length ? <Empty title="No quotations sent yet" /> : (
        <Card><div className="overflow-x-auto"><table className="table-base min-w-[620px]"><thead><tr><th>Requirement</th><th>District</th><th>Sent</th><th className="text-right">Total</th><th>Valid until</th><th>Status</th></tr></thead><tbody>{data.map((x) => <tr key={x.id}><td><Link to={`/vendor/construction/${x.requirementId}`} className="font-semibold text-navy-900 hover:text-brand-700">{x.ref}</Link><p className="text-xs text-slate-500">{x.title}</p></td><td>{x.district}</td><td>{date(x.createdAt)}</td><td className="text-right font-semibold">{money(x.total)}</td><td>{date(x.validUntil)}</td><td><StatusBadge status={x.status} /></td></tr>)}</tbody></table></div></Card>
      )}
    </div>
  );
}

// ── Insights ─────────────────────────────────────────────
interface Analytics {
  days: number; sales: number; orders: number; average: number; units: number; cancelled: number;
  series: { day: string; sales: number; orders: number }[]; categories: { name: string; total: number }[];
  products: { id: string; name: string; sku: string; status: string; stock: number; unit: string; units: number; sales: number; views: number | null; rating: number; ratingCount: number }[];
}
function useAnalytics() {
  const [days, setDays] = useState(30);
  const r = useApi<Analytics>(`/me/seller/analytics?days=${days}`);
  return { ...r, picker: <Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</Select> };
}
export function SalesAnalytics() {
  const { data: a, error, reload, picker } = useAnalytics();
  return (
    <div>
      <PageHeader title="Sales analytics" subtitle="From your own orders. Cancelled orders are left out of sales." actions={picker} />
      <ErrorBox message={error} onRetry={reload} />
      {!a ? !error && <Skeleton as="stats" /> : <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
          <Stat label="Sales" value={money(a.sales)} /><Stat label="Orders" value={num(a.orders)} /><Stat label="Average order" value={money(a.average)} /><Stat label="Units sold" value={num(a.units)} /><Stat label="Cancelled orders" value={num(a.cancelled)} />
        </div>
        <div className="grid gap-6 lg:grid-cols-2"><DayBars title="Sales per day" fmt={money} data={a.series.map((d) => ({ day: d.day, value: d.sales }))} /><DayBars title="Orders per day" data={a.series.map((d) => ({ day: d.day, value: d.orders }))} /></div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Sales by category">{a.categories.length ? <RankBars fmt={money} rows={a.categories.slice(0, 8).map((c) => ({ name: c.name, value: c.total }))} /> : <Empty title="No sales in this period" />}</Card>
          <Card title="Best-selling products">{a.products.some((p) => p.sales) ? <RankBars fmt={money} rows={a.products.filter((p) => p.sales).slice(0, 8).map((p) => ({ name: p.name, value: p.sales }))} /> : <Empty title="No sales in this period" />}</Card>
        </div>
      </div>}
    </div>
  );
}
export function ProductPerformance() {
  const { data: a, error, reload, picker } = useAnalytics();
  return (
    <div>
      <PageHeader title="Product performance" subtitle={`Views count signed-in shoppers once per day and are shown from ${MIN_DEMAND} upwards, so nobody can be identified.`} actions={picker} />
      <ErrorBox message={error} onRetry={reload} />
      {!a ? !error && <Skeleton as="tableCard" /> : !a.products.length ? <Empty title="No products yet" /> : (
        <Card><div className="overflow-x-auto"><table className="table-base min-w-[720px]"><thead><tr><th>Product</th><th className="text-right">Views</th><th className="text-right">Units sold</th><th className="text-right">Sales</th><th className="text-right">Stock</th><th>Rating</th><th>Status</th></tr></thead>
          <tbody>{a.products.map((p) => <tr key={p.id}><td className="font-medium text-navy-900">{p.name}<p className="text-xs font-normal text-slate-500">{p.sku}</p></td><td className="text-right">{p.views ?? <span className="text-slate-500" title={`Fewer than ${MIN_DEMAND}`}>–</span>}</td><td className="text-right">{num(p.units)}</td><td className="text-right">{money(p.sales)}</td><td className="text-right">{p.stock} {p.unit}</td><td>{p.ratingCount ? `${p.rating.toFixed(1)} (${p.ratingCount})` : '–'}</td><td><StatusBadge status={p.status} /></td></tr>)}</tbody></table></div></Card>
      )}
    </div>
  );
}

interface SellerRecs { enabled: boolean; sections: SellerRecSection[]; categories: SellerCategories | null }
export function SellerRecommendations() {
  const { data, loading, error, reload } = useApi<SellerRecs>('/me/recommendations/seller');
  const c = data?.categories;
  const list = (title: string, hint: string, rows: { id: string; name: string; text: string }[]) => rows.length > 0 && <div><p className="text-sm font-semibold text-navy-900">{title}</p><p className="mb-2 text-xs text-slate-500">{hint}</p><ul className="divide-y text-sm">{rows.map((r) => <li key={r.id} className="flex justify-between gap-3 py-1.5"><span>{r.name}</span><span className="text-right text-slate-600">{r.text}</span></li>)}</ul></div>;
  return (
    <div>
      <PageHeader title="Recommendations" subtitle={`Suggestions for your business from platform activity in the last ${DEMAND_DAYS} days. Nothing is estimated: if there is too little data, nothing is shown.`} />
      <ErrorBox message={error} onRetry={reload} />
      {loading && !data ? <Skeleton as="rows" /> : data && !data.enabled ? <Empty title="Recommendations are switched off" /> : data && (!data.sections.length && !c ? <Empty title="No suggestions right now" icon={<Lightbulb className="h-6 w-6" />} /> : (
        <div className="space-y-6">
          {data.sections.map((s) => <Card key={s.key} title={s.title}><ul className="divide-y text-sm">{s.tips.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0 flex-1 basis-64"><b className="text-navy-900">{t.title}</b><span className="block text-slate-600">{t.detail}</span><span className="block text-xs text-slate-500">Based on: {t.basis}</span></span><Link to={t.link}><Button size="sm" variant="secondary">{t.action}</Button></Link></li>)}</ul></Card>)}
          {c && <Card title="Category insights"><div className="grid gap-6 md:grid-cols-2">
            {list('Your categories', 'Where you list products', c.yours.map((x) => ({ ...x, text: `${x.products} product${x.products === 1 ? '' : 's'}` })))}
            {list('In demand', 'Searches and views by signed-in shoppers', c.inDemand.map((x) => ({ ...x, text: `${x.searches} searches, ${x.views} views` })))}
            {list('Open purchase requirements', 'Buyers asking for quotations', c.withRequirements.map((x) => ({ ...x, text: `${x.open} open` })))}
            {list('Worth considering', 'Categories you do not sell in yet', c.suggested.map((x) => ({ ...x, text: x.why })))}
          </div></Card>}
        </div>
      ))}
    </div>
  );
}

// ── Money and settings ───────────────────────────────────
interface CommissionRow { id: string; orderNumber: string; createdAt: string; status: string; paymentMethod: string; sales: number; commission: number; rate: string; earning: number | null }
export function CommissionHistory() {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<CommissionRow>>(`/vendor/finance/orders${qs({ page })}`);
  const act = useAction();
  return (
    <div>
      <PageHeader title="Commission history" subtitle="The platform commission on each order and what you earn." actions={['csv', 'xlsx'].map((f) => <Button key={f} variant="secondary" onClick={() => act.run(() => download(`/vendor/finance/orders?format=${f}`, `my-commission.${f}`))}><Download className="h-4 w-4" />{f.toUpperCase()}</Button>)} />
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading && !data ? <Skeleton as="tableCard" /> : !data?.items.length ? <Empty title="No orders yet" /> : (
        <Card><div className="overflow-x-auto"><table className="table-base min-w-[640px]"><thead><tr><th>Order</th><th>Status</th><th className="text-right">Sales</th><th>Rate</th><th className="text-right">Commission</th><th className="text-right">Your earning</th></tr></thead><tbody>{data.items.map((o) => <tr key={o.id}><td className="font-semibold">{o.orderNumber}<p className="text-xs font-normal text-slate-500">{date(o.createdAt)} · {label(o.paymentMethod)}</p></td><td><StatusBadge status={o.status} /></td><td className="text-right">{money(o.sales)}</td><td className="text-xs">{o.rate}</td><td className="text-right">{money(o.commission)}</td><td className="text-right">{o.earning != null ? money(o.earning) : '—'}</td></tr>)}</tbody></table></div><Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></Card>
      )}
    </div>
  );
}

export function SellerSettings() {
  const { user } = useAuth();
  const me = useApi<{ vendor: Vendor | null }>('/vendors/me');
  const [low, setLow] = useState<number | null>(null);
  const act = useAction();
  const toast = useToast();
  if (me.loading && !me.data) return <Skeleton as="formPage" />;
  const v = me.data?.vendor;
  const value = low ?? v?.lowStockAt ?? 5;
  const row = (to: string, title: string, text: string) => <li><Link to={to} className="block py-3 text-sm hover:text-brand-700"><b className="text-navy-900">{title}</b><span className="block text-slate-600">{text}</span></Link></li>;
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Seller settings" subtitle={v?.businessName} />
      <ErrorBox message={me.error} onRetry={me.reload} />
      <Card title="Stock alerts">
        <div className="flex flex-wrap items-end gap-3"><Field label="Low stock at or below" error={act.fieldErrors.lowStockAt}><NumberInput value={value} onValueChange={setLow} className="w-32" /></Field><Button busy={act.busy} onClick={async () => { if (await act.run(() => api.patch('/vendors/me/settings', { lowStockAt: value }))) toast('Saved'); }}>Save</Button></div>
        <ErrorBox message={act.error} />
      </Card>
      <Card title="Other settings"><ul className="divide-y">
        {row('/vendor/profile', 'Store profile and staff', v?.ownerUserId === user?.id ? 'Address, description, service areas and who can help you sell' : 'Managed by the business owner')}
        {row('/vendor/verification', 'Business verification', 'Documents and status')}
        {row('/vendor/finance', 'Payout account', 'Where your earnings are paid')}
        {row('/account/profile', 'Login and personal details', 'Shared with your buyer dashboard')}
      </ul></Card>
    </div>
  );
}
