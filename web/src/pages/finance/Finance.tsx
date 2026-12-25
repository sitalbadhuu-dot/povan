import { useState } from 'react';
import { api, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, dateTime, label, money } from '../../lib/format';
import { Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, StatusBadge, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Invoice, Paginated, Payment, Refund } from '@shared/types';

type InvRow = Invoice & { canPay: boolean; vendorName?: string };

export function Invoices({ vendorView }: { vendorView?: boolean }) {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<InvRow>>(`/invoices${qs({ page })}`);
  const [pay, setPay] = useState<{ inv: InvRow; amount: number; reference: string } | null>(null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const outstanding = data?.items.reduce((s, i) => s + (i.status !== 'REJECTED' ? i.amount - i.paidAmount : 0), 0) ?? 0;
  return (
    <div>
      <PageHeader title={vendorView ? 'Invoices & payments' : 'Vendor invoices'} subtitle={`Outstanding on this page: ${money(outstanding)}`} />
      <Card>
        <ErrorBox message={error ?? act.error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No invoices yet">{vendorView ? 'Submit invoices from a delivered purchase order.' : 'Vendors submit invoices after goods are received.'}</Empty> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Invoice</th>{!vendorView && <th>Vendor</th>}<th className="text-right">Amount</th><th className="text-right">Paid</th><th className="text-right">Outstanding</th><th>Due</th><th>Status</th><th /></tr></thead>
              <tbody>{data.items.map((i) => (
                <tr key={i.id}>
                  <td className="font-semibold">{i.invoiceNumber}<p className="text-xs font-normal text-slate-500">{dateTime(i.createdAt)}</p></td>
                  {!vendorView && <td>{i.vendorName}</td>}
                  <td className="text-right">{money(i.amount)}</td><td className="text-right">{money(i.paidAmount)}</td><td className="text-right font-semibold">{money(i.amount - i.paidAmount)}</td>
                  <td className={Date.parse(i.dueDate) < Date.now() && i.status !== 'PAID' ? 'text-rose-600' : ''}>{date(i.dueDate)}</td>
                  <td><StatusBadge status={i.status} /></td>
                  <td className="space-x-1 whitespace-nowrap">
                    {i.canPay && i.status === 'SUBMITTED' && <><Button size="sm" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/invoices/${i.id}/decide`, { approve: true })); if (ok) { toast('Invoice approved'); reload(); } }}>Approve</Button><Button size="sm" variant="secondary" onClick={async () => { const reason = await confirm({ title: 'Reject invoice?', body: 'The vendor will be notified.', reason: true, danger: true }); if (reason) { await act.run(() => api.post(`/invoices/${i.id}/decide`, { approve: false, reason })); reload(); } }}>Reject</Button></>}
                    {i.canPay && i.status === 'APPROVED' && <Button size="sm" variant="accent" onClick={() => setPay({ inv: i, amount: i.amount - i.paidAmount, reference: '' })}>Record payment</Button>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
      <Modal open={Boolean(pay)} onClose={() => setPay(null)} title={`Record payment — ${pay?.inv.invoiceNumber}`} footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/invoices/${pay!.inv.id}/payments`, { amount: pay!.amount, reference: pay!.reference, method: 'BANK_TRANSFER' })); if (ok) { toast('Payment recorded'); setPay(null); reload(); } }}>Record payment</Button>}>
        {pay && <div className="space-y-3"><Field label="Amount"><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: Number(e.target.value) })} /></Field><Field label="Bank / transaction reference" hint="References are unique: the same payment cannot be recorded twice."><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field><ErrorBox message={act.error} /></div>}
      </Modal>
      {dialog}
    </div>
  );
}

export function Payments() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useApi<Paginated<Payment>>(`/payments${qs({ page, status })}`);
  const act = useAction();
  const toast = useToast();
  const [confirmPay, setConfirmPay] = useState<{ p: Payment; reference: string } | null>(null);
  return (
    <div>
      <PageHeader title="Payments" subtitle="Payment status is tracked separately from order and procurement status. Online gateways stay disabled until configured." />
      <Card>
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Filter by status"><option value="">All</option>{['PENDING', 'PAID', 'REFUNDED', 'FAILED'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No payments" /> : (
          <div className="overflow-x-auto">
            <table className="table-base"><thead><tr><th>Ref</th><th>Type</th><th>Method</th><th className="text-right">Amount</th><th>Gateway / bank ref</th><th>Date</th><th>Status</th><th /></tr></thead>
              <tbody>{data.items.map((p) => <tr key={p.id}><td className="font-semibold">{p.ref}</td><td>{label(p.kind)}</td><td>{label(p.method)}</td><td className="text-right">{money(p.amount)}</td><td className="text-xs">{p.gatewayRef ?? '—'}</td><td className="text-xs">{dateTime(p.createdAt)}</td><td><StatusBadge status={p.status} /></td><td>{p.status === 'PENDING' && p.method === 'BANK_TRANSFER' && <Button size="sm" onClick={() => setConfirmPay({ p, reference: '' })}>Confirm receipt</Button>}</td></tr>)}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
      <Modal open={Boolean(confirmPay)} onClose={() => setConfirmPay(null)} title="Confirm bank transfer received" footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/payments/${confirmPay!.p.id}/confirm`, { reference: confirmPay!.reference })); if (ok) { toast('Payment confirmed'); setConfirmPay(null); reload(); } }}>Confirm</Button>}>
        {confirmPay && <div className="space-y-3"><p className="text-sm">{confirmPay.p.ref} · {money(confirmPay.p.amount)}</p><Field label="Bank statement reference"><Input value={confirmPay.reference} onChange={(e) => setConfirmPay({ ...confirmPay, reference: e.target.value })} /></Field><ErrorBox message={act.error} /></div>}
      </Modal>
    </div>
  );
}

export function Refunds() {
  const { data, loading, error, reload } = useApi<Refund[]>('/refunds');
  const act = useAction();
  const toast = useToast();
  const decide = async (r: Refund, decision: string) => { const ok = await act.run(() => api.post(`/refunds/${r.id}/decide`, { decision })); if (ok) { toast(`Refund ${label(decision).toLowerCase()}`); reload(); } };
  return (
    <div>
      <PageHeader title="Returns & refunds" />
      <Card>
        <ErrorBox message={error ?? act.error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.length ? <Empty title="No refund requests" /> : (
          <table className="table-base"><thead><tr><th>Requested</th><th>Order</th><th className="text-right">Amount</th><th>Reason</th><th>Status</th><th /></tr></thead>
            <tbody>{data.map((r) => <tr key={r.id}><td className="text-xs">{dateTime(r.createdAt)}</td><td className="text-xs">{r.orderId}</td><td className="text-right">{money(r.amount)}</td><td className="text-sm">{r.reason}</td><td><StatusBadge status={r.status} /></td><td className="space-x-1">{r.status === 'REQUESTED' && <><Button size="sm" onClick={() => decide(r, 'APPROVED')}>Approve</Button><Button size="sm" variant="secondary" onClick={() => decide(r, 'REJECTED')}>Reject</Button></>}{r.status === 'APPROVED' && <Button size="sm" variant="accent" onClick={() => decide(r, 'PAID')}>Mark refunded</Button>}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
