import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, LifeBuoy, PackageCheck, Truck } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, label, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, PageHeader, Pagination, Select, StatusBadge, Tabs, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { ORDER_STATUSES, type Order, type Paginated, type Payment } from '@shared/types';
import { formatAddress } from '@shared/nepal';

/** `only` fixes the status filter (fulfilment stages). */
export function OrdersTable({ scope, only }: { scope: 'mine' | 'vendor' | 'all'; only?: string }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useApi<Paginated<Order>>(`/orders${qs({ scope, page, status: only ?? status, paymentStatus, from, to, q, pageSize: 15 })}`);
  const base = scope === 'mine' ? '/account/orders' : null;
  return (
    <Card>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search order number" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-xs" aria-label="Search orders" />
        {!only && <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="max-w-[180px]" aria-label="Filter by status"><option value="">All statuses</option>{ORDER_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>}
        {scope !== 'mine' && <>
          <Select value={paymentStatus} onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }} className="max-w-[170px]" aria-label="Filter by payment"><option value="">Any payment</option>{['PENDING', 'PAID', 'FAILED', 'REFUNDED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="max-w-[160px]" aria-label="From date" />
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="max-w-[160px]" aria-label="To date" />
        </>}
      </div>
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No orders found" /> : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Order</th><th>Date</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th>{scope !== 'mine' && <th>Actions</th>}</tr></thead>
            <tbody>
              {data.items.map((o) => (
                <tr key={o.id}>
                  <td className="font-semibold text-navy-900">{base ? <Link to={`${base}/${o.id}`} className="hover:text-brand-700">{o.orderNumber}</Link> : o.orderNumber}</td>
                  <td>{date(o.createdAt)}</td>
                  <td className="max-w-xs truncate">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</td>
                  <td>{money(o.total)}</td>
                  <td><span className="text-xs">{label(o.paymentMethod)}</span> <StatusBadge status={o.paymentStatus} /></td>
                  <td><StatusBadge status={o.status} />{o.shipment?.trackingNumber && <div className="mt-0.5 text-xs text-slate-500">{o.shipment.courier}: {o.shipment.trackingNumber}</div>}</td>
                  {scope !== 'mine' && <td><VendorOrderActions order={o} onDone={reload} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </div>
      )}
    </Card>
  );
}

const NEXT: Record<string, { status: string; label: string }[]> = {
  PENDING: [{ status: 'CONFIRMED', label: 'Confirm' }, { status: 'CANCELLED', label: 'Cancel' }],
  CONFIRMED: [{ status: 'PROCESSING', label: 'Start processing' }, { status: 'CANCELLED', label: 'Cancel' }],
  PROCESSING: [{ status: 'PACKED', label: 'Mark packed' }, { status: 'CANCELLED', label: 'Cancel' }],
  PACKED: [{ status: 'SHIPPED', label: 'Ship' }],
  SHIPPED: [{ status: 'OUT_FOR_DELIVERY', label: 'Out for delivery' }, { status: 'DELIVERED', label: 'Mark delivered' }],
  OUT_FOR_DELIVERY: [{ status: 'DELIVERED', label: 'Mark delivered' }],
  RETURN_REQUESTED: [{ status: 'RETURNED', label: 'Accept return' }],
};

/** Courier and tracking details. Byapari does not integrate couriers: the seller enters what the courier gave them. */
function ShipmentModal({ order, status, onClose, onDone }: { order: Order; status?: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ courier: order.shipment?.courier ?? '', trackingNumber: order.shipment?.trackingNumber ?? '', trackingUrl: order.shipment?.trackingUrl ?? '', estimatedDelivery: order.shipment?.estimatedDelivery ?? '' });
  const act = useAction();
  const toast = useToast();
  const save = async () => {
    const shipment = { managedBy: 'SELLER' as const, ...f, trackingUrl: f.trackingUrl || undefined, estimatedDelivery: f.estimatedDelivery || undefined };
    const ok = await act.run(() => status ? api.patch(`/orders/${order.id}/status`, { status, shipment }) : api.patch(`/orders/${order.id}/shipment`, shipment));
    if (ok) { toast(status ? 'Order shipped. The customer was notified.' : 'Tracking updated'); onDone(); onClose(); }
  };
  return (
    <Modal open onClose={onClose} title={status ? `Ship ${order.orderNumber}` : `Tracking for ${order.orderNumber}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button busy={act.busy} disabled={!f.courier.trim()} onClick={save}>{status ? 'Mark shipped' : 'Save'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Courier or delivery method" error={act.fieldErrors.courier} className="sm:col-span-2"><Input value={f.courier} onChange={(e) => setF({ ...f, courier: e.target.value })} placeholder="e.g. Own delivery van, courier company name" /></Field>
        <Field label="Tracking number (optional)"><Input value={f.trackingNumber} onChange={(e) => setF({ ...f, trackingNumber: e.target.value })} /></Field>
        <Field label="Estimated delivery (optional)"><Input type="date" value={f.estimatedDelivery} onChange={(e) => setF({ ...f, estimatedDelivery: e.target.value })} /></Field>
        <Field label="Tracking link (optional)" error={act.fieldErrors.trackingUrl} className="sm:col-span-2"><Input value={f.trackingUrl} onChange={(e) => setF({ ...f, trackingUrl: e.target.value })} placeholder="https://…" /></Field>
      </div>
      <ErrorBox message={act.error} />
    </Modal>
  );
}

function VendorOrderActions({ order, onDone }: { order: Order; onDone: () => void }) {
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [ship, setShip] = useState<null | { status?: string }>(null);
  return (
    <div className="flex flex-wrap gap-1">
      {NEXT[order.status]?.map((n) => (
        <Button key={n.status} size="sm" variant={n.status === 'CANCELLED' ? 'secondary' : 'primary'} busy={act.busy} onClick={async () => {
          if (n.status === 'SHIPPED') return setShip({ status: 'SHIPPED' });
          const note = await confirm({ title: `${n.label}: ${order.orderNumber}?`, body: 'The customer will be notified.', reason: n.status === 'CANCELLED', danger: n.status === 'CANCELLED' });
          if (!note) return;
          const ok = await act.run(() => api.patch(`/orders/${order.id}/status`, { status: n.status, note: note === 'ok' ? undefined : note }));
          if (ok) { toast(`Order ${label(n.status).toLowerCase()}`); onDone(); } else if (act.error) toast(act.error, 'error');
        }}>{n.label}</Button>
      ))}
      {['SHIPPED', 'OUT_FOR_DELIVERY', 'PACKED'].includes(order.status) && <Button size="sm" variant="ghost" onClick={() => setShip({})}><Truck className="h-3.5 w-3.5" />Tracking</Button>}
      {ship && <ShipmentModal order={order} status={ship.status} onClose={() => setShip(null)} onDone={onDone} />}
      {dialog}
    </div>
  );
}

type Txn = { type: 'SHOPPING' | 'PROCUREMENT'; id: string; number: string; date: string; counterparty: string; total: number; status: string; paymentStatus?: string; link: string };

/** One history for marketplace orders and procurement purchase orders, filterable by type. */
export function OrdersList() {
  const [type, setType] = useState<'ALL' | 'SHOPPING' | 'PROCUREMENT'>('ALL');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<Txn>>(`/my/transactions${qs({ type, page, pageSize: 20 })}`);
  return (
    <div>
      <PageHeader title="My orders" subtitle="Marketplace orders and procurement purchase orders in one place." />
      <Tabs value={type} onChange={(t) => { setType(t); setPage(1); }} tabs={[{ id: 'ALL', label: 'All' }, { id: 'SHOPPING', label: 'Shopping orders' }, { id: 'PROCUREMENT', label: 'Procurement orders' }]} />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="tableCard" /> : !data?.items.length ? <Empty title="Nothing here yet"><Link to="/shop" className="text-brand-700">Shop products</Link> or <Link to="/procurement/new" className="text-brand-700">post a requirement</Link>.</Empty> : (
        <Card>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Type</th><th>Number</th><th>Date</th><th>Seller / vendor</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>{data.items.map((t) => (
                <tr key={t.type + t.id}>
                  <td><Badge color={t.type === 'SHOPPING' ? 'blue' : 'navy'}>{t.type === 'SHOPPING' ? 'Shopping' : 'Procurement'}</Badge></td>
                  <td className="font-semibold"><Link to={t.link} className="text-navy-900 hover:text-brand-700">{t.number}</Link></td>
                  <td>{date(t.date)}</td>
                  <td>{t.counterparty}</td>
                  <td>{money(t.total)}</td>
                  <td><StatusBadge status={t.status} />{t.paymentStatus && <span className="ml-1"><StatusBadge status={t.paymentStatus} /></span>}</td>
                </tr>
              ))}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}

const STEPS = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export function OrderDetail() {
  const { id } = useParams();
  const { data, loading, error, reload } = useApi<{ order: Order; payments: Payment[]; returnWindowDays: number; canReturn: boolean; paymentInstructions: string | null }>(`/orders/${id}`);
  const { user } = useAuth();
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  if (loading) return <Skeleton as="detail" />;
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />;
  const o = data.order;
  const mine = o.userId === user?.id;
  const reached = new Set(o.history.map((h) => h.status));
  const idx = STEPS.indexOf(o.status);
  const change = async (status: string, title: string, needReason: boolean, body = 'This cannot be undone.') => {
    const note = await confirm({ title, body, reason: needReason, danger: status === 'CANCELLED' });
    if (!note) return;
    const ok = await act.run(() => api.patch(`/orders/${o.id}/status`, { status, note: note === 'ok' ? undefined : note }));
    if (ok) { toast('Order updated'); reload(); }
  };
  return (
    <div>
      <PageHeader title={`Order ${o.orderNumber}`} subtitle={`Placed ${dateTime(o.createdAt)}`} back="/account/orders" actions={<>
        {mine && <Button variant="secondary" onClick={() => act.run(() => download(`/orders/${o.id}/customer-invoice.pdf`, `invoice-${o.orderNumber}.pdf`))}><Download className="h-4 w-4" />Invoice</Button>}
        <Button variant="ghost" onClick={() => act.run(() => download(`/orders/${o.id}/invoice.pdf`, `order-${o.orderNumber}.pdf`))}><Download className="h-4 w-4" />Order summary</Button>
        {mine && ['PENDING', 'CONFIRMED'].includes(o.status) && <Button variant="danger" onClick={() => change('CANCELLED', 'Cancel this order?', false)}>Cancel order</Button>}
        {mine && ['SHIPPED', 'OUT_FOR_DELIVERY'].includes(o.status) && <Button onClick={async () => { if (await confirm({ title: 'Confirm you received this order?', body: 'Only confirm once the parcel is in your hands.' })) { const ok = await act.run(() => api.post(`/orders/${o.id}/confirm-delivery`)); if (ok) { toast('Thanks for confirming'); reload(); } } }}><PackageCheck className="h-4 w-4" />I received it</Button>}
        {mine && o.status === 'DELIVERED' && data.canReturn && <Button variant="secondary" onClick={() => change('RETURN_REQUESTED', 'Request a return?', true, `Returns are accepted within ${data.returnWindowDays} days of delivery. Tell the seller what is wrong.`)}>Request return</Button>}
        {mine && <Link to={`/support/new?kind=ORDER&id=${o.id}`}><Button variant="ghost"><LifeBuoy className="h-4 w-4" />Get help</Button></Link>}
      </>} />
      <ErrorBox message={act.error} />
      {data.paymentInstructions && <div className="mb-6"><Notice><span className="whitespace-pre-line">{data.paymentInstructions}</span></Notice></div>}
      {idx >= 0 && (
        <div className="card mb-6 overflow-x-auto p-5">
          <ol className="flex min-w-[560px] items-start justify-between gap-2">
            {STEPS.map((s, i) => {
              const done = i <= idx || reached.has(s as Order['status']);
              return (
                <li key={s} className="flex flex-1 flex-col items-center text-center text-xs">
                  <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold ${done ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500'}`}>{i + 1}</span>
                  <span className={`mt-1 ${done ? 'font-semibold text-navy-900' : 'text-slate-500'}`}>{label(s)}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {['CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'REFUNDED'].includes(o.status) && <div className="mb-6"><Notice tone="amber">This order is <b>{label(o.status).toLowerCase()}</b>.</Notice></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card title="Items">
          <div className="overflow-x-auto">
            <table className="table-base"><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Discount</th><th>VAT</th><th>Total</th></tr></thead>
              <tbody>{o.items.map((i) => <tr key={i.productId}><td>{i.name}<div className="text-xs text-slate-500">{i.sku}</div></td><td>{i.quantity}</td><td>{money(i.unitPrice)}</td><td>{money(i.discount)}</td><td>{money(i.tax)}</td><td className="font-semibold">{money(i.lineTotal)}</td></tr>)}</tbody>
            </table>
          </div>
          <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
            {[['Subtotal', o.subtotal], ['Discount', -o.discount], ['VAT', o.tax], ['Delivery', o.shipping]].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd>{money(v as number)}</dd></div>)}
            <div className="flex justify-between border-t pt-1 font-bold text-navy-900"><dt>Total</dt><dd>{money(o.total)}</dd></div>
          </dl>
        </Card>
        <div className="space-y-6">
          <Card title="Delivery & payment">
            <KeyValue items={[
              ['Order', <StatusBadge key="s" status={o.status} />],
              ['Payment', <span key="p">{label(o.paymentMethod)} <StatusBadge status={o.paymentStatus} /></span>],
              ['Delivery', label(o.deliveryMethod)],
              ['Ship to', <span key="a">{o.address.fullName}, {formatAddress(o.address)}<br /><span className="text-xs text-slate-500">{o.address.phone}</span></span>],
              ...(o.address.instructions ? [['Instructions', o.address.instructions] as [string, string]] : []),
            ]} />
          </Card>
          <Card title="Tracking">
            {o.shipment?.courier ? (
              <KeyValue items={[
                ['Courier', o.shipment.courier],
                ['Tracking no.', o.shipment.trackingNumber ?? '—'],
                ['Estimated delivery', o.shipment.estimatedDelivery ? date(o.shipment.estimatedDelivery) : '—'],
                ['Link', o.shipment.trackingUrl ? <a key="l" href={o.shipment.trackingUrl} target="_blank" rel="noreferrer noopener" className="text-brand-700 underline">Track on courier site</a> : '—'],
              ]} />
            ) : <p className="text-sm text-slate-500">The seller will add courier and tracking details when the order ships.</p>}
            {o.deliveryConfirmedAt && <p className="mt-3 text-xs text-emerald-700">You confirmed receipt on {dateTime(o.deliveryConfirmedAt)}.</p>}
          </Card>
          <Card title="Timeline"><ol className="space-y-2 text-sm">{o.history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span><StatusBadge status={h.status} />{h.note && <span className="ml-2 text-slate-500">{h.note}</span>}</span><span className="text-xs whitespace-nowrap text-slate-500">{dateTime(h.at)}</span></li>)}</ol></Card>
        </div>
      </div>
      {dialog}
    </div>
  );
}
