// The seller's private finance area: earnings, commission, balances, settlements and statements. Own records only.
import { useState } from 'react';
import { Download } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, label, money } from '../../lib/format';
import { Button, Card, Empty, ErrorBox, Field, Input, Notice, PageHeader, Pagination, Select, Stat, StatusBadge, Tabs, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Paginated } from '@shared/types';
import type { SettlementTotals } from '@shared/finance';

interface Dashboard {
  totalSales: number; orders: number; deliveredSales: number; cancelledOrders: number; returnedOrders: number;
  commissionRate: string; productOverrides: number; totalCommission: number; refundDeductions: number; codHeld: number; adjustments: number;
  pendingEarnings: number; availableBalance: number; inSettlement: number; amountPaid: number;
  schedule: string; nextPayoutDate: string | null; minimumPayout: number; hold: boolean; holdReason?: string;
  payout: { method?: string; account?: string; verified: boolean };
  waiting: { order?: string; memo: string; amount: number; reason: string }[];
  settlements: { id: string; ref: string; kind: string; periodStart?: string; periodEnd: string; status: string; net: number; totals: SettlementTotals; paidAt?: string; reference?: string }[];
}
interface OrderRow { id: string; orderNumber: string; createdAt: string; status: string; paymentMethod: string; sales: number; commission: number; rate: string; earning: number | null }

export default function VendorFinance() {
  const { data, loading, error, reload } = useApi<Dashboard>('/vendor/finance');
  const [tab, setTab] = useState<'settlements' | 'orders' | 'waiting'>('settlements');
  const [page, setPage] = useState(1);
  const orders = useApi<Paginated<OrderRow>>(tab === 'orders' ? `/vendor/finance/orders${qs({ page })}` : null);
  const [acct, setAcct] = useState({ method: 'BANK_TRANSFER', account: '' });
  const act = useAction();
  const toast = useToast();
  if (loading) return <Skeleton as="statsPage" />;
  if (error || !data) return <ErrorBox message={error ?? 'Could not load'} onRetry={reload} />;
  return (
    <div>
      <PageHeader title="Earnings & payouts" subtitle="Your sales, the platform commission, and what will be paid to you. Sales become payable once delivered, the return window has closed and any COD cash has reached the platform." />
      {data.hold && <Notice tone="amber">Payouts to you are on hold: {data.holdReason}. Contact support if you have questions.</Notice>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total sales" value={money(data.totalSales)} hint={`${data.orders} orders · ${data.cancelledOrders} cancelled · ${data.returnedOrders} returned`} />
        <Stat label="Delivered sales" value={money(data.deliveredSales)} />
        <Stat label="Commission" value={money(data.totalCommission)} hint={`Your rate: ${data.commissionRate}${data.productOverrides ? ` (+${data.productOverrides} product rates)` : ''}`} />
        <Stat label="Refund deductions" value={money(data.refundDeductions)} hint={data.adjustments ? `Adjustments ${money(data.adjustments)}` : undefined} />
        <Stat label="Pending earnings" value={money(data.pendingEarnings)} hint="Not yet eligible" />
        <Stat label="Available balance" value={money(data.availableBalance)} hint={`Minimum payout ${money(data.minimumPayout)}`} />
        <Stat label="In settlement" value={money(data.inSettlement)} hint="Statements under review / approved" />
        <Stat label="Paid to you" value={money(data.amountPaid)} hint={data.nextPayoutDate ? `Next statement: ${date(data.nextPayoutDate)} (${label(data.schedule)})` : 'Settled on request'} />
      </div>
      {data.codHeld > 0 && <p className="mt-2 text-xs text-slate-500">You delivered and kept {money(data.codHeld)} of cash-on-delivery money; the commission on those orders is deducted in your settlements.</p>}

      <Card className="mt-5" title="Payout account">
        <p className="text-sm">{data.payout.account ? <>{label(data.payout.method ?? '')} · {data.payout.account} · {data.payout.verified ? <span className="text-emerald-700">verified by finance</span> : <span className="text-amber-700">waiting for verification</span>}</> : 'No payout account yet. Add one to receive payouts.'}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Method"><Select value={acct.method} onChange={(e) => setAcct({ ...acct, method: e.target.value })}><option value="BANK_TRANSFER">Bank account</option><option value="ESEWA">eSewa ID</option><option value="KHALTI">Khalti ID</option></Select></Field>
          <Field label="Account details" hint="Bank name, account name and number, or wallet ID" className="sm:col-span-2"><Input value={acct.account} onChange={(e) => setAcct({ ...acct, account: e.target.value })} /></Field>
        </div>
        <ErrorBox message={act.error} />
        <Button size="sm" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.put('/vendor/finance/payout-account', acct)); if (ok) { toast('Saved. Finance will verify it before the next payout.'); setAcct({ ...acct, account: '' }); reload(); } }}>Save payout account</Button>
        <p className="mt-2 text-xs text-slate-500">Changing the account needs a new verification by finance before any payout.</p>
      </Card>

      <div className="mt-6"><Tabs tabs={[{ id: 'settlements', label: 'Settlements & statements' }, { id: 'orders', label: 'Orders & commission' }, { id: 'waiting', label: `Waiting (${data.waiting.length})` }]} value={tab} onChange={setTab} /></div>
      {tab === 'settlements' && <Card>
        {!data.settlements.length ? <Empty title="No settlements yet">Statements are created after each {data.schedule === 'MONTHLY' ? 'month' : 'week'} with eligible sales.</Empty> : (
          <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Reference</th><th>Period</th><th className="text-right">Sales</th><th className="text-right">Commission</th><th className="text-right">Refunds</th><th className="text-right">Net</th><th>Status</th><th /></tr></thead>
            <tbody>{data.settlements.map((s) => <tr key={s.id}><td className="font-semibold">{s.ref}{s.reference && <p className="text-xs font-normal text-slate-500">Paid {date(s.paidAt)} · ref {s.reference}</p>}</td><td className="text-xs">{s.periodStart ? `${date(s.periodStart)} – ` : 'Up to '}{date(s.periodEnd)}</td><td className="text-right">{money(s.totals.eligibleSales)}</td><td className="text-right">{money(s.totals.commission)}</td><td className="text-right">{money(s.totals.refunds)}</td><td className="text-right font-semibold">{money(s.net)}</td><td><StatusBadge status={s.status} /></td>
              <td><Button size="sm" variant="secondary" onClick={() => download(`/finance/settlements/${s.id}/statement.pdf`, `statement-${s.ref}.pdf`).catch((e) => act.setError((e as Error).message))}><Download className="h-3.5 w-3.5" />PDF</Button></td></tr>)}</tbody></table></div>
        )}
      </Card>}
      {tab === 'orders' && <Card actions={<span className="space-x-1">{['csv', 'xlsx'].map((f) => <Button key={f} size="sm" variant="secondary" onClick={() => download(`/vendor/finance/orders?format=${f}`, `my-commission.${f}`)}><Download className="h-3.5 w-3.5" />{f.toUpperCase()}</Button>)}</span>}>
        <ErrorBox message={orders.error} onRetry={orders.reload} />
        {orders.loading ? <Skeleton as="table" /> : !orders.data?.items.length ? <Empty title="No orders yet" /> : (
          <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Order</th><th>Status</th><th className="text-right">Sales</th><th>Rate</th><th className="text-right">Commission</th><th className="text-right">Your earning</th></tr></thead>
            <tbody>{orders.data.items.map((o) => <tr key={o.id}><td className="font-semibold">{o.orderNumber}<p className="text-xs font-normal text-slate-500">{date(o.createdAt)} · {label(o.paymentMethod)}</p></td><td><StatusBadge status={o.status} /></td><td className="text-right">{money(o.sales)}</td><td className="text-xs">{o.rate}</td><td className="text-right">{money(o.commission)}</td><td className="text-right">{o.earning != null ? money(o.earning) : '—'}</td></tr>)}</tbody></table>
            <Pagination page={orders.data.page} pageSize={orders.data.pageSize} total={orders.data.total} onPage={setPage} /></div>
        )}
      </Card>}
      {tab === 'waiting' && <Card>
        {!data.waiting.length ? <Empty title="Nothing waiting" /> : <table className="table-base text-sm"><thead><tr><th>Order</th><th>Item</th><th className="text-right">Amount</th><th>Why it is waiting</th></tr></thead><tbody>{data.waiting.map((w, i) => <tr key={i}><td>{w.order ?? '—'}</td><td className="text-xs">{w.memo}</td><td className="text-right">{money(w.amount)}</td><td className="text-xs">{w.reason}</td></tr>)}</tbody></table>}
      </Card>}
    </div>
  );
}
