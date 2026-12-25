import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, Star, Truck } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, label, money } from '../../lib/format';
import { Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, PageHeader, Pagination, Select, StatusBadge, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { PO_STATUSES, type GoodsReceipt, type Invoice, type Paginated, type PurchaseOrder } from '@shared/types';

export function PurchaseOrdersList({ scope }: { scope: 'auto' | 'vendor' | 'buyer' }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useApi<Paginated<PurchaseOrder>>(`/purchase-orders${qs({ scope, page, status })}`);
  return (
    <div>
      <PageHeader title="Purchase orders" subtitle="Issued on award approval. Track acknowledgement, dispatch, goods receipt and invoicing." />
      <Card>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Filter by status"><option value="">All statuses</option>{PO_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No purchase orders yet">Purchase orders are generated automatically when an award is approved.</Empty> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>PO number</th><th>Requirement</th><th>Buyer</th><th>Vendor</th><th className="text-right">Total</th><th>Deliver by</th><th>Status</th></tr></thead>
              <tbody>{data.items.map((po) => (
                <tr key={po.id}><td className="font-semibold"><Link to={`/purchase-orders/${po.id}`} className="text-navy-900 hover:text-brand-700">{po.poNumber}</Link></td><td>{po.requirementRef}</td><td>{po.buyerName}</td><td>{po.vendorName}</td><td className="text-right">{money(po.total)}</td><td>{date(po.deliveryDeadline)}</td><td><StatusBadge status={po.status} /></td></tr>
              ))}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
    </div>
  );
}

function RateVendor({ po, canRate, onDone }: { po: PurchaseOrder; canRate: boolean; onDone: () => void }) {
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const act = useAction();
  const toast = useToast();
  const r = po.vendorRating;
  return (
    <Card title="Vendor rating">
      {r ? <div className="text-sm"><p className="flex items-center gap-1">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-4 w-4 ${n <= r.score ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />)}<span className="ml-1 font-semibold">{r.score}/5</span></p>{r.comment && <p className="mt-2 text-slate-600">“{r.comment}”</p>}<p className="mt-1 text-xs text-slate-500">Rated {dateTime(r.at)}</p></div> : canRate && <div className="space-y-3">
        <p className="text-sm text-slate-600">How did {po.vendorName} perform on quality, delivery and communication? Your rating is added to their public score. It can only be given once.</p>
        <div className="flex gap-1" role="radiogroup" aria-label="Score">{[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={score === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setScore(n)}><Star className={`h-6 w-6 ${n <= score ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} /></button>)}</div>
        <Textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional comment" maxLength={1000} />
        <ErrorBox message={act.error} />
        <Button size="sm" busy={act.busy} disabled={!score} onClick={async () => { const ok = await act.run(() => api.post(`/purchase-orders/${po.id}/rate`, { score, comment: comment || undefined })); if (ok) { toast('Thanks — rating saved'); onDone(); } }}>Submit rating</Button>
      </div>}
    </Card>
  );
}

interface PODetail { purchaseOrder: PurchaseOrder; receipts: GoodsReceipt[]; invoices: Invoice[]; access: { buyer: boolean; manage: boolean; vendor: boolean; finance: boolean } }

export function PurchaseOrderDetail() {
  const { id } = useParams();
  const { data, loading, error, reload } = useApi<PODetail>(`/purchase-orders/${id}`);
  const { can } = useAuth();
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [grn, setGrn] = useState<{ lines: { index: number; receivedQty: number; acceptedQty: number; rejectedQty: number }[]; inspectionNote: string; confirm: boolean } | null>(null);
  const [dispatch, setDispatch] = useState<{ carrier: string; trackingRef: string; expectedAt: string } | null>(null);
  const [invoice, setInvoice] = useState<{ amount: number; dueDate: string } | null>(null);
  if (loading && !data) return <Skeleton as="detail" />;
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />;
  const { purchaseOrder: po, receipts, invoices, access } = data;
  const run = async (fn: () => Promise<unknown>, msg: string) => { const ok = await act.run(fn); if (ok !== undefined) { toast(msg); reload(); return true; } return false; };
  const remainingAccepted = po.items.map((i) => i.quantity - i.receivedQty);

  return (
    <div>
      <PageHeader back={access.vendor ? '/vendor/purchase-orders' : '/procurement/purchase-orders'} title={<span className="flex items-center gap-2">Purchase order {po.poNumber}<StatusBadge status={po.status} /></span>} subtitle={<>Requirement <Link className="text-brand-700" to={access.buyer ? `/procurement/requirements/${po.requirementId}` : `/vendor/opportunities/${po.requirementId}`}>{po.requirementRef}</Link> · created {dateTime(po.createdAt)}</>}
        actions={<>
          <Button variant="secondary" onClick={() => download(`/purchase-orders/${po.id}/pdf`, `${po.poNumber}.pdf`)}><Download className="h-4 w-4" />PDF</Button>
          {access.manage && po.status === 'APPROVED' && <Button variant="accent" busy={act.busy} onClick={async () => { if (await confirm({ title: 'Issue this purchase order?', body: 'The vendor will be notified and asked to acknowledge.' })) run(() => api.post(`/purchase-orders/${po.id}/issue`), 'Purchase order issued'); }}>Issue PO</Button>}
          {access.vendor && po.status === 'ISSUED' && <Button variant="accent" busy={act.busy} onClick={() => run(() => api.post(`/purchase-orders/${po.id}/acknowledge`), 'Acknowledged')}>Acknowledge PO</Button>}
          {access.vendor && ['ACKNOWLEDGED', 'PARTIALLY_DELIVERED'].includes(po.status) && <Button onClick={() => setDispatch({ carrier: '', trackingRef: '', expectedAt: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) })}><Truck className="h-4 w-4" />Update dispatch</Button>}
          {access.manage && ['ISSUED', 'ACKNOWLEDGED', 'PARTIALLY_DELIVERED'].includes(po.status) && <Button onClick={() => setGrn({ lines: po.items.map((_, i) => ({ index: i, receivedQty: remainingAccepted[i], acceptedQty: remainingAccepted[i], rejectedQty: 0 })), inspectionNote: '', confirm: false })}>Record goods receipt</Button>}
          {access.manage && po.status === 'DELIVERED' && <Button variant="accent" busy={act.busy} onClick={async () => { if (await confirm({ title: 'Confirm receipt and complete?', body: 'Confirms all goods were received and accepted. This completes the procurement.' })) run(() => api.post(`/purchase-orders/${po.id}/confirm`), 'Procurement completed'); }}>Confirm receipt</Button>}
          {access.buyer && can('award:approve') && ['DELIVERED', 'PARTIALLY_DELIVERED'].includes(po.status) && <Button variant="secondary" onClick={async () => { const reason = await confirm({ title: 'Complete with an approved exception?', body: 'Use when the delivery is accepted short or with deviations. The reason is recorded.', reason: true }); if (reason) run(() => api.post(`/purchase-orders/${po.id}/exception`, { reason }), 'Completed with exception'); }}>Approve exception</Button>}
          {access.vendor && ['PARTIALLY_DELIVERED', 'DELIVERED', 'COMPLETED'].includes(po.status) && can('invoice:submit') && <Button variant="secondary" onClick={() => setInvoice({ amount: po.total - invoices.filter((i) => i.status !== 'REJECTED').reduce((s, i) => s + i.amount, 0), dueDate: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) })}>Submit invoice</Button>}
          {access.manage && ['APPROVED', 'ISSUED', 'ACKNOWLEDGED'].includes(po.status) && <Button variant="danger" onClick={async () => { const reason = await confirm({ title: 'Cancel purchase order?', body: 'The vendor will be notified.', reason: true, danger: true }); if (reason) run(() => api.post(`/purchase-orders/${po.id}/cancel`, { reason }), 'Purchase order cancelled'); }}>Cancel</Button>}
        </>} />
      <ErrorBox message={act.error} />
      {po.status === 'DELIVERED' && access.manage && <Notice tone="amber">All goods accepted. Confirm receipt to complete the procurement — it is not marked complete until you confirm.</Notice>}
      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card title="Items">
            <table className="table-base"><thead><tr><th>Description</th><th>Brand / model</th><th>Ordered</th><th>Accepted</th><th>Rejected</th><th className="text-right">Unit price</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{po.items.map((i, idx) => <tr key={idx}><td>{i.description}</td><td>{i.brand} {i.model}</td><td>{i.quantity} {i.unit}</td><td className="font-semibold text-emerald-700">{i.receivedQty}</td><td className="text-rose-600">{i.rejectedQty}</td><td className="text-right">{money(i.unitPrice)}</td><td className="text-right">{money(i.unitPrice * i.quantity)}</td></tr>)}</tbody>
            </table>
            <dl className="mt-4 ml-auto max-w-xs space-y-1 text-sm">
              {[['Subtotal', po.subtotal], ['Discount', -po.discount], ['Tax', po.tax], ['Delivery', po.shipping], ['Other charges', po.additionalCosts]].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd>{money(v as number)}</dd></div>)}
              <div className="flex justify-between border-t pt-1 font-bold text-navy-900"><dt>Total</dt><dd>{money(po.total)}</dd></div>
            </dl>
          </Card>
          <Card title={`Goods receipt notes (${receipts.length})`}>
            {receipts.length ? <table className="table-base"><thead><tr><th>GRN</th><th>Date</th><th>Received</th><th>Accepted</th><th>Rejected</th><th>Inspection</th></tr></thead>
              <tbody>{receipts.map((g) => <tr key={g.id}><td className="font-semibold">{g.grnNumber}</td><td>{dateTime(g.createdAt)}</td><td>{g.lines.reduce((s, l) => s + l.receivedQty, 0)}</td><td>{g.lines.reduce((s, l) => s + l.acceptedQty, 0)}</td><td>{g.lines.reduce((s, l) => s + l.rejectedQty, 0)}</td><td className="text-xs">{g.inspectionNote}</td></tr>)}</tbody></table> : <Empty title="No goods received yet" />}
          </Card>
          <Card title={`Invoices (${invoices.length})`}>
            {invoices.length ? <table className="table-base"><thead><tr><th>Invoice</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th>Due</th><th>Status</th></tr></thead>
              <tbody>{invoices.map((i) => <tr key={i.id}><td className="font-semibold">{i.invoiceNumber}</td><td className="text-right">{money(i.amount)}</td><td className="text-right">{money(i.paidAmount)}</td><td>{date(i.dueDate)}</td><td><StatusBadge status={i.status} /></td></tr>)}</tbody></table> : <Empty title="No invoices yet" />}
          </Card>
        </div>
        <div className="space-y-6">
          {po.status === 'COMPLETED' && (po.vendorRating || access.manage) && <RateVendor po={po} canRate={access.manage} onDone={reload} />}
          <Card title="Parties"><KeyValue items={[['Buyer', po.buyerName], ['Vendor', po.vendorName], ['Deliver to', po.deliveryLocation], ['Deliver by', date(po.deliveryDeadline)], ['Payment terms', po.paymentTerms], ['Warranty', po.warranty]]} /></Card>
          {po.dispatch && <Card title="Dispatch"><KeyValue items={[['Carrier', po.dispatch.carrier], ['Tracking ref', po.dispatch.trackingRef], ['Dispatched', dateTime(po.dispatch.dispatchedAt)], ['Expected', date(po.dispatch.expectedAt)]]} /></Card>}
          <Card title="Terms & conditions"><p className="text-sm text-slate-600">{po.terms}</p></Card>
          <Card title="Electronic signatures"><ul className="space-y-2 text-sm">{po.signatures.map((s, i) => <li key={i}><b>{s.role}</b>: {s.name}<p className="text-xs text-slate-500">{dateTime(s.at)}</p></li>)}</ul></Card>
          <Card title="History"><ol className="space-y-2 text-sm">{po.history.map((h, i) => <li key={i} className="flex justify-between gap-2"><span><StatusBadge status={h.status} />{h.note && <span className="ml-1 text-xs text-slate-500">{h.note}</span>}</span><span className="text-xs text-slate-500">{dateTime(h.at)}</span></li>)}</ol></Card>
        </div>
      </div>

      <Modal open={Boolean(grn)} onClose={() => setGrn(null)} title="Goods Receipt Note" wide footer={<><Button variant="secondary" onClick={() => setGrn(null)}>Cancel</Button><Button busy={act.busy} onClick={async () => { if (await run(() => api.post(`/purchase-orders/${po.id}/receipts`, grn), 'Goods receipt recorded')) setGrn(null); }}>Save GRN</Button></>}>
        {grn && <div className="space-y-4">
          <table className="table-base"><thead><tr><th>Item</th><th>Outstanding</th><th>Received now</th><th>Accepted</th><th>Rejected</th></tr></thead>
            <tbody>{grn.lines.map((l, i) => (
              <tr key={i}><td>{po.items[i].description}</td><td>{remainingAccepted[i]}</td>
                {(['receivedQty', 'acceptedQty', 'rejectedQty'] as const).map((k) => <td key={k}><Input type="number" min={0} value={l[k]} onChange={(e) => setGrn({ ...grn, lines: grn.lines.map((x, j) => (j === i ? { ...x, [k]: Number(e.target.value) } : x)) })} className="w-24" aria-label={k} /></td>)}
              </tr>
            ))}</tbody>
          </table>
          <p className="text-xs text-slate-500">Accepted + rejected must equal received. Only accepted quantities count towards delivery.</p>
          <Field label="Quality inspection notes"><Textarea value={grn.inspectionNote} onChange={(e) => setGrn({ ...grn, inspectionNote: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={grn.confirm} onChange={(e) => setGrn({ ...grn, confirm: e.target.checked })} />If this completes the order, confirm receipt and complete the procurement</label>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>
      <Modal open={Boolean(dispatch)} onClose={() => setDispatch(null)} title="Dispatch information" footer={<Button busy={act.busy} onClick={async () => { if (await run(() => api.post(`/purchase-orders/${po.id}/dispatch`, { ...dispatch, expectedAt: new Date(dispatch!.expectedAt).toISOString() }), 'Dispatch updated')) setDispatch(null); }}>Save</Button>}>
        {dispatch && <div className="space-y-3"><Field label="Carrier / delivery staff"><Input value={dispatch.carrier} onChange={(e) => setDispatch({ ...dispatch, carrier: e.target.value })} /></Field><Field label="Tracking reference"><Input value={dispatch.trackingRef} onChange={(e) => setDispatch({ ...dispatch, trackingRef: e.target.value })} /></Field><Field label="Expected delivery"><Input type="date" value={dispatch.expectedAt} onChange={(e) => setDispatch({ ...dispatch, expectedAt: e.target.value })} /></Field><ErrorBox message={act.error} /></div>}
      </Modal>
      <Modal open={Boolean(invoice)} onClose={() => setInvoice(null)} title="Submit invoice" footer={<Button busy={act.busy} onClick={async () => { if (await run(() => api.post(`/purchase-orders/${po.id}/invoices`, { amount: invoice!.amount, dueDate: new Date(invoice!.dueDate).toISOString() }), 'Invoice submitted')) setInvoice(null); }}>Submit</Button>}>
        {invoice && <div className="space-y-3"><Field label="Amount (cannot exceed value of accepted goods)"><Input type="number" value={invoice.amount} onChange={(e) => setInvoice({ ...invoice, amount: Number(e.target.value) })} /></Field><Field label="Due date"><Input type="date" value={invoice.dueDate} onChange={(e) => setInvoice({ ...invoice, dueDate: e.target.value })} /></Field><ErrorBox message={act.error} /></div>}
      </Modal>
      {dialog}
    </div>
  );
}
