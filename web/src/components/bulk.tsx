// Bulk deals in the web app: the offer box on a product page and the offer list shared by buyers and sellers.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Boxes } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { date, dateTime, label, money } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, NumberInput, Pagination, Tabs, Textarea, useConfirm, useToast } from './ui';
import { Skeleton } from './skeleton';
import { dealLive, OPEN_OFFER, type BulkOffer, type BulkOfferStatus } from '@shared/bulk';
import type { Paginated, Product } from '@shared/types';

export function BulkDealBox({ product: p }: { product: Product }) {
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<BulkOffer | null>(null);
  const deal = p.bulkDeal;
  const [f, setF] = useState({ quantity: deal?.minQty ?? 0, unitPrice: deal?.unitPrice ?? 0, note: '' });
  const act = useAction();
  if (!dealLive(deal, Date.now()) || p.stock <= 0) return null;
  const own = Boolean(user?.vendorId && user.vendorId === p.vendorId);
  const start = () => {
    if (!user) return nav(`/login?next=/product/${p.slug}`);
    setF({ quantity: deal.minQty, unitPrice: deal.unitPrice, note: '' }); setDone(null); act.setError(null); setOpen(true);
  };
  return (
    <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-navy-900"><Boxes className="h-4 w-4 text-brand-700" />Bulk deal: {money(deal.unitPrice)} per {p.unit}</p>
          <p className="text-slate-600">From {deal.minQty} {p.unit}, excluding VAT{deal.negotiable ? ' · open to offers' : ' · fixed price'}{deal.endsAt ? ` · until ${date(deal.endsAt)}` : ''}</p>
          {deal.note && <p className="mt-1 text-slate-600">{deal.note}</p>}
        </div>
        {own ? <Badge color="gray">Your listing</Badge> : (!user || can('bulk:buy')) && <Button size="sm" onClick={start}>{deal.negotiable ? 'Make an offer' : 'Get this deal'}</Button>}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={done ? 'Offer sent' : `Bulk offer: ${p.name}`} footer={done
        ? <><Button variant="secondary" onClick={() => setOpen(false)}>Close</Button><Button onClick={() => nav('/account/bulk-bids')}>Open My Bulk Bids</Button></>
        : <Button busy={act.busy} onClick={async () => { const r = await act.run(() => api.post<BulkOffer>('/bulk/offers', { productId: p.id, quantity: f.quantity, unitPrice: deal.negotiable ? f.unitPrice : deal.unitPrice, note: f.note || undefined })); if (r) setDone(r); }}>Send offer</Button>}>
        {done ? <Notice tone="green">{done.status === 'ACCEPTED' ? `${done.ref} is agreed at ${money(done.unitPrice)} per ${p.unit}. Add it to your cart from My Bulk Bids before ${date(done.expiresAt)}.` : `${done.ref} was sent to the seller. You get a notification when they answer.`}</Notice> : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Quantity (${p.unit})`} hint={`Minimum ${deal.minQty}, ${p.stock} in stock`} error={act.fieldErrors.quantity}><NumberInput value={f.quantity} onValueChange={(quantity) => setF({ ...f, quantity })} /></Field>
            <Field label={`Your price per ${p.unit} (NPR, excl. VAT)`} hint={deal.negotiable ? `At ${money(deal.unitPrice)} or more the deal is agreed at once` : 'Fixed price'} error={act.fieldErrors.unitPrice}><NumberInput decimals={2} disabled={!deal.negotiable} value={f.unitPrice} onValueChange={(unitPrice) => setF({ ...f, unitPrice })} /></Field>
            <Field label="Message (optional)" className="sm:col-span-2"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <p className="text-sm text-slate-600 sm:col-span-2">Total before VAT and delivery: <b className="text-navy-900">{money(f.quantity * f.unitPrice)}</b></p>
            <div className="sm:col-span-2"><ErrorBox message={act.error} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

type OfferView = Omit<BulkOffer, 'buyerUserId'> & { productSlug?: string; image?: string; stock: number; listPrice?: number; dealPrice?: number; vendorName?: string };
const TONE: Record<BulkOfferStatus, 'amber' | 'blue' | 'green' | 'gray' | 'red'> = { PENDING: 'amber', COUNTERED: 'blue', ACCEPTED: 'green', ORDERED: 'green', REJECTED: 'red', WITHDRAWN: 'gray', EXPIRED: 'gray' };
const statusText = (s: BulkOfferStatus, side: 'buyer' | 'seller') =>
  s === 'PENDING' ? (side === 'seller' ? 'Needs your answer' : 'Waiting for the seller') : s === 'COUNTERED' ? (side === 'buyer' ? 'Needs your answer' : 'Waiting for the buyer') : label(s);

/** Offers of one side. `negotiating` limits the list to offers that already had a counter-offer. */
export function OfferList({ side, negotiating }: { side: 'buyer' | 'seller'; negotiating?: boolean }) {
  const [status, setStatus] = useState<string>('OPEN');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<OfferView>>(`/bulk/offers${qs({ side, status: negotiating ? 'NEGOTIATING' : status, page, pageSize: 10 })}`);
  const [counter, setCounter] = useState<OfferView | null>(null);
  const [f, setF] = useState({ quantity: 0, unitPrice: 0, note: '' });
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const nav = useNavigate();
  const reply = async (o: OfferView, action: 'ACCEPT' | 'REJECT' | 'WITHDRAW') => {
    const text = { ACCEPT: ['Accept', `Agree to ${o.quantity} ${o.unit} at ${money(o.unitPrice)} each?`], REJECT: ['Reject', 'The other side is told. This closes the offer.'], WITHDRAW: ['Withdraw', 'This closes the offer. You can make a new one later.'] }[action];
    if (!(await confirm({ title: `${text[0]} ${o.ref}?`, body: text[1], confirmLabel: text[0], danger: action !== 'ACCEPT' }))) return;
    if (await act.run(() => api.post(`/bulk/offers/${o.id}/reply`, { action }))) { toast(`Offer ${action === 'ACCEPT' ? 'accepted' : action === 'REJECT' ? 'rejected' : 'withdrawn'}`); reload(); }
  };
  return (
    <div>
      {!negotiating && <Tabs value={status} onChange={(s) => { setStatus(s); setPage(1); }} tabs={[{ id: 'OPEN', label: 'Open' }, { id: 'ACCEPTED', label: 'Accepted' }, { id: 'ORDERED', label: 'Ordered' }, { id: 'REJECTED', label: 'Rejected' }, { id: 'EXPIRED', label: 'Expired' }, { id: '', label: 'All' }]} />}
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading && !data ? <Skeleton as="rows" /> : !data?.items.length ? (
        <Empty title={negotiating ? 'No negotiations in progress' : 'No offers here'}>{side === 'buyer' ? <>Browse <Link to="/bulk-deals" className="font-semibold text-brand-700">bulk deals</Link> and make an offer.</> : negotiating ? 'Offers move here once you or the buyer makes a counter-offer.' : <>Offers arrive on your <Link to="/vendor/bulk-listings" className="font-semibold text-brand-700">bulk listings</Link>.</>}</Empty>
      ) : (
        <div className="space-y-4">
          {data.items.map((o) => {
            const open = OPEN_OFFER.includes(o.status);
            const myTurn = o.status === (side === 'seller' ? 'PENDING' : 'COUNTERED');
            return (
              <Card key={o.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">{o.ref} · {side === 'buyer' ? o.vendorName ?? 'Seller' : o.buyerName}</p>
                    {o.productSlug ? <Link to={`/product/${o.productSlug}`} className="font-semibold text-navy-900 hover:text-brand-700">{o.productName}</Link> : <p className="font-semibold text-navy-900">{o.productName}</p>}
                    <p className="mt-1 text-sm">{o.quantity} {o.unit} at <b>{money(o.unitPrice)}</b> each · {money(o.quantity * o.unitPrice)} before VAT</p>
                    <p className="text-xs text-slate-500">{o.dealPrice !== undefined ? `Bulk price ${money(o.dealPrice)} · ` : ''}{o.listPrice !== undefined ? `normal price ${money(o.listPrice)} · ` : ''}{o.stock} in stock</p>
                  </div>
                  <div className="text-right"><Badge color={TONE[o.status]}>{statusText(o.status, side)}</Badge>{(open || o.status === 'ACCEPTED') && <p className="mt-1 text-xs text-slate-500">Valid until {dateTime(o.expiresAt)}</p>}</div>
                </div>
                <details className="mt-3 text-sm" open={negotiating}>
                  <summary className="cursor-pointer text-xs font-semibold text-brand-700">History ({o.history.length})</summary>
                  <ol className="mt-2 space-y-1 border-l-2 border-slate-200 pl-3">{o.history.map((h, i) => <li key={i}><b>{h.by === (side === 'buyer' ? 'BUYER' : 'SELLER') ? 'You' : h.by === 'BUYER' ? o.buyerName : o.vendorName ?? 'Seller'}</b> {({ OFFER: 'offered', COUNTER: 'countered with', ACCEPT: 'accepted', REJECT: 'rejected', WITHDRAW: 'withdrew' })[h.action]} {h.quantity} {o.unit} at {money(h.unitPrice)} <span className="text-xs text-slate-500">{dateTime(h.at)}</span>{h.note && <p className="text-slate-600">{h.note}</p>}</li>)}</ol>
                </details>
                <div className="mt-3 flex flex-wrap gap-2">
                  {myTurn && <><Button size="sm" busy={act.busy} onClick={() => reply(o, 'ACCEPT')}>Accept</Button><Button size="sm" variant="secondary" onClick={() => { setF({ quantity: o.quantity, unitPrice: o.unitPrice, note: '' }); act.setError(null); setCounter(o); }}>Counter-offer</Button><Button size="sm" variant="ghost" onClick={() => reply(o, 'REJECT')}>Reject</Button></>}
                  {side === 'buyer' && o.status === 'ACCEPTED' && <Button size="sm" variant="accent" busy={act.busy} onClick={async () => { if (await act.run(() => api.post(`/bulk/offers/${o.id}/cart`))) { window.dispatchEvent(new Event('ph:cart')); nav('/cart'); } }}>Add to cart at this price</Button>}
                  {side === 'buyer' && (o.status === 'PENDING' || o.status === 'ACCEPTED') && <Button size="sm" variant="ghost" onClick={() => reply(o, 'WITHDRAW')}>Withdraw</Button>}
                  {o.status === 'ORDERED' && side === 'buyer' && o.orderId && <Link to={`/account/orders/${o.orderId}`} className="text-sm font-semibold text-brand-700">View order</Link>}
                </div>
              </Card>
            );
          })}
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </div>
      )}
      <Modal open={Boolean(counter)} onClose={() => setCounter(null)} title={`Counter-offer ${counter?.ref ?? ''}`} footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/bulk/offers/${counter!.id}/reply`, { action: 'COUNTER', ...f, note: f.note || undefined })); if (ok) { setCounter(null); toast('Counter-offer sent'); reload(); } }}>Send counter-offer</Button>}>
        {counter && <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Quantity (${counter.unit})`} error={act.fieldErrors.quantity}><NumberInput value={f.quantity} onValueChange={(quantity) => setF({ ...f, quantity })} /></Field>
          <Field label="Price each (NPR, excl. VAT)" error={act.fieldErrors.unitPrice}><NumberInput decimals={2} value={f.unitPrice} onValueChange={(unitPrice) => setF({ ...f, unitPrice })} /></Field>
          <Field label="Message (optional)" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <div className="sm:col-span-2"><ErrorBox message={act.error} /></div>
        </div>}
      </Modal>
      {dialog}
    </div>
  );
}
