// Marketplace finance (finance team and admins): dashboard, commission rates, settlements, delivery & COD, ledger.
// Every action is checked again by the server; these pages only collect input and show results.
import { useState } from 'react';
import { Download } from 'lucide-react';
import { api, download, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, dateTime, label, money } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import {
  Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, NumberInput, PageHeader, Pagination, Select, Stat, StatusBadge, Tabs, Textarea, useConfirm, useToast,
} from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { SETTLEMENT_FLOW, type CommissionRule, type Delivery, type DeliveryPartner, type FinanceSettings, type InvoiceSettings, type LedgerEntry, type Settlement, type SettlementStatus } from '@shared/finance';
import type { Paginated, Vendor } from '@shared/types';

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

function useVendors() {
  return useApi<{ items: Pick<Vendor, 'id' | 'businessName'>[] }>('/finance/vendors');
}

interface FilterState { from: string; to: string; vendorId: string; paymentMethod: string; managedBy: string }
function Filters({ f, setF, vendors }: { f: FilterState; setF: (f: FilterState) => void; vendors: Pick<Vendor, 'id' | 'businessName'>[] }) {
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <Field label="From"><Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
      <Field label="To"><Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      <Field label="Vendor"><Select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">All vendors</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.businessName}</option>)}</Select></Field>
      <Field label="Payment"><Select value={f.paymentMethod} onChange={(e) => setF({ ...f, paymentMethod: e.target.value })}><option value="">All methods</option>{['COD', 'BANK_TRANSFER', 'ESEWA', 'KHALTI'].map((m) => <option key={m} value={m}>{label(m)}</option>)}</Select></Field>
      <Field label="Delivery by"><Select value={f.managedBy} onChange={(e) => setF({ ...f, managedBy: e.target.value })}><option value="">Seller or platform</option><option value="SELLER">Seller</option><option value="PLATFORM">Platform partner</option></Select></Field>
    </div>
  );
}

function ExportButtons({ type, query }: { type: string; query: string }) {
  const [err, setErr] = useState<string | null>(null);
  const get = (format: string) => download(`/finance/reports/${type}${query}${query ? '&' : '?'}format=${format}`, `${type}-${today()}.${format}`).catch((e) => setErr((e as Error).message));
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {['csv', 'xlsx', 'pdf'].map((f) => <Button key={f} size="sm" variant="secondary" onClick={() => get(f)}><Download className="h-3.5 w-3.5" />{f.toUpperCase()}</Button>)}
      {err && <span className="text-xs text-rose-600">{err}</span>}
    </span>
  );
}

// ───────────────────────── Dashboard ─────────────────────────
interface Overview {
  sales: { orders: number; cancelledOrders: number; gmv: number; customerOrderValue: number };
  netEligibleSales: number; deliveredSales: number;
  revenue: { commission: number; delivery: number; codCharges: number; total: number };
  expenses: { delivery: number; coupons: number; adjustments: number; rounding: number; codCollectionFees: number; total: number };
  platformNet: number; refunds: number;
  cash: { collected: number; vendorPayouts: number; partnerPayments: number };
  balances: { cash: number; customerDeposits: number; vendorPayable: number; vendorPayoutPending: number; pendingCodRemittance: number; partnerPayable: number };
  settlements: { outstandingCount: number; outstandingAmount: number; paidCount: number };
  byVendor: { vendorId: string; vendorName: string; sales: number; commission: number; refunds: number; codHeld: number; adjustments: number; payable: number; payoutPending: number }[];
}
export function FinanceOverview() {
  const [f, setF] = useState<FilterState>({ from: monthStart(), to: today(), vendorId: '', paymentMethod: '', managedBy: '' });
  const query = qs({ ...f });
  const { data, loading, error, reload } = useApi<Overview>(`/finance/overview${query}`);
  const vendors = useVendors();
  return (
    <div>
      <PageHeader title="Marketplace finance" subtitle="Sales, platform revenue, cash and what is owed are shown separately. Revenue is counted on delivery; COD counts as cash only once the courier remits it." actions={<ExportButtons type="ledger" query={query} />} />
      <Card><Filters f={f} setF={setF} vendors={vendors.data?.items ?? []} /></Card>
      <ErrorBox message={error} onRetry={reload} />
      {loading || !data ? <Skeleton as="stats" /> : (
        <div className="mt-5 space-y-6">
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-600">Sales (orders placed in the period)</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Gross merchandise value" value={money(data.sales.gmv)} hint={`${data.sales.orders} orders · ${data.sales.cancelledOrders} cancelled`} />
              <Stat label="Customer order value" value={money(data.sales.customerOrderValue)} hint="Incl. VAT, delivery and COD charges" />
              <Stat label="Delivered seller sales" value={money(data.deliveredSales)} hint="Recognised on delivery" />
              <Stat label="Net eligible sales" value={money(data.netEligibleSales)} hint="Delivered sales less returns" />
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-600">Platform revenue and expenses</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Commission revenue" value={money(data.revenue.commission)} />
              <Stat label="Delivery revenue vs cost" value={`${money(data.revenue.delivery)} / ${money(data.expenses.delivery)}`} hint={`Profit ${money(data.revenue.delivery - data.expenses.delivery)} · COD fees ${money(data.expenses.codCollectionFees)}`} />
              <Stat label="COD charges collected" value={money(data.revenue.codCharges)} />
              <Stat label="Platform net" value={money(data.platformNet)} hint={`Coupons ${money(data.expenses.coupons)} · adjustments ${money(data.expenses.adjustments)}`} />
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-600">Cash and liabilities</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Cash collected (period)" value={money(data.cash.collected)} hint={`Refunds ${money(data.refunds)} · payouts ${money(data.cash.vendorPayouts)}`} />
              <Stat label="Vendor payable (now)" value={money(data.balances.vendorPayable)} hint={`Approved, awaiting payment ${money(data.balances.vendorPayoutPending)}`} />
              <Stat label="Pending COD remittance" value={money(data.balances.pendingCodRemittance)} hint="Held by delivery partners" />
              <Stat label="Outstanding settlements" value={money(data.settlements.outstandingAmount)} hint={`${data.settlements.outstandingCount} open · ${data.settlements.paidCount} paid`} />
            </div>
            <p className="mt-2 text-xs text-slate-500">Customer deposits held: {money(data.balances.customerDeposits)} · owed to delivery partners: {money(data.balances.partnerPayable)} · cash per ledger: {money(data.balances.cash)}</p>
          </section>
          <Card title="By vendor (period)">
            {!data.byVendor.length ? <Empty title="No vendor activity" /> : (
              <div className="overflow-x-auto"><table className="table-base">
                <thead><tr><th>Vendor</th><th className="text-right">Sales</th><th className="text-right">Commission</th><th className="text-right">Refunds</th><th className="text-right">COD kept</th><th className="text-right">Adjustments</th><th className="text-right">Payable now</th><th className="text-right">Approved</th></tr></thead>
                <tbody>{data.byVendor.map((v) => <tr key={v.vendorId}><td className="font-medium">{v.vendorName}</td><td className="text-right">{money(v.sales)}</td><td className="text-right">{money(v.commission)}</td><td className="text-right">{money(v.refunds)}</td><td className="text-right">{money(v.codHeld)}</td><td className="text-right">{money(v.adjustments)}</td><td className="text-right font-semibold">{money(v.payable)}</td><td className="text-right">{money(v.payoutPending)}</td></tr>)}</tbody>
              </table></div>
            )}
          </Card>
          <Card title="Reports">
            <div className="space-y-2 text-sm">
              {[['commission', 'Commission per order line'], ['settlements', 'Settlements'], ['deliveries', 'Delivery profit and loss'], ['cod', 'COD reconciliation'], ['ledger', 'Full ledger (debit / credit)']].map(([t, l]) => <div key={t} className="flex flex-wrap items-center justify-between gap-2"><span>{l}</span><ExportButtons type={t} query={query} /></div>)}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Commission ─────────────────────────
type RuleRow = CommissionRule & { vendorName?: string; productName?: string; status: 'SCHEDULED' | 'IN_EFFECT' };
interface CommissionData { settings: FinanceSettings; platform: CommissionRule | null; vendors: { vendorId: string; vendorName: string; rule: CommissionRule | null; source: string }[]; rules: RuleRow[] }
const BASE_TEXT: Record<FinanceSettings['commissionBase'], string> = { NET_EXCL_TAX: 'the price after discounts, excluding VAT', NET_INCL_TAX: 'the price after discounts, including VAT', GROSS_EXCL_TAX: 'the price before discounts, excluding VAT' };
const rateText = (r: Pick<CommissionRule, 'type' | 'value'>) => (r.type === 'PERCENT' ? `${r.value}%` : `${money(r.value)} per item`);

export function CommissionPage() {
  const { can } = useAuth();
  const manage = can('commission:manage');
  const { data, loading, error, reload } = useApi<CommissionData>('/finance/commission');
  const settingsApi = useApi<{ finance: FinanceSettings; invoice: InvoiceSettings }>(manage ? '/admin/settings' : null);
  const vendors = useVendors();
  const [form, setForm] = useState({ scope: 'VENDOR', vendorId: '', productId: '', type: 'PERCENT', value: 5, effectiveFrom: '', note: '' });
  const products = useApi<Paginated<{ id: string; name: string; sku: string }>>(form.scope === 'PRODUCT' && form.vendorId ? `/products${qs({ vendor: form.vendorId, pageSize: 200 })}` : null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const save = async () => {
    const body = { ...form, effectiveFrom: form.effectiveFrom ? new Date(form.effectiveFrom).toISOString() : undefined, note: form.note || undefined };
    const ok = await act.run(() => api.post('/finance/commission/rules', body));
    if (ok) { toast('Commission rate saved. It applies to orders placed from its start date.'); reload(); }
  };
  return (
    <div>
      <PageHeader title="Commission" subtitle="Each order line keeps the rate it was placed with. A new rate applies to future orders only and older rates stay in the history." />
      <ErrorBox message={error ?? act.error} onRetry={reload} />
      {loading || !data ? <Skeleton as="form" /> : (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card title="Rates in effect now">
              <p className="mb-3 text-sm">Platform default: <strong>{data.platform ? rateText(data.platform) : 'not set'}</strong>. Commission = eligible sales × rate. The base is <strong>{BASE_TEXT[data.settings.commissionBase]}</strong>; delivery and COD charges are never included.</p>
              <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Vendor</th><th>Rate</th><th>Source</th></tr></thead>
                <tbody>{data.vendors.map((v) => <tr key={v.vendorId}><td>{v.vendorName}</td><td className="font-semibold">{v.rule ? rateText(v.rule) : '—'}</td><td><Badge color={v.source === 'VENDOR' ? 'blue' : 'gray'}>{label(v.source)}</Badge></td></tr>)}</tbody></table></div>
            </Card>
            <Card title="Rate history">
              {!data.rules.length ? <Empty title="No rates yet" /> : (
                <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Applies to</th><th>Rate</th><th>From</th><th>Status</th><th>Note</th><th /></tr></thead>
                  <tbody>{data.rules.map((r) => (
                    <tr key={r.id}>
                      <td>{r.scope === 'PLATFORM' ? 'Platform default' : r.scope === 'VENDOR' ? r.vendorName : `${r.productName ?? r.productId} (${r.vendorName ?? ''})`}</td>
                      <td className="font-semibold">{rateText(r)}</td><td className="text-xs">{dateTime(r.effectiveFrom)}</td>
                      <td><Badge color={r.status === 'SCHEDULED' ? 'amber' : 'green'}>{label(r.status)}</Badge></td><td className="text-xs">{r.note}</td>
                      <td>{manage && r.status === 'SCHEDULED' && <Button size="sm" variant="secondary" onClick={async () => { if (await confirm({ title: 'Withdraw this scheduled rate?', body: 'It has not started yet, so no order uses it.' })) { await act.run(() => api.delete(`/finance/commission/rules/${r.id}`)); reload(); } }}>Withdraw</Button>}</td>
                    </tr>
                  ))}</tbody></table></div>
              )}
            </Card>
          </div>
          <div className="space-y-5">
            {manage ? (
              <Card title="Set a rate">
                <div className="space-y-3">
                  <Field label="Applies to"><Select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value, type: e.target.value === 'PLATFORM' ? 'PERCENT' : form.type })}><option value="PLATFORM">Platform default</option><option value="VENDOR">One vendor</option><option value="PRODUCT">One product (authorised override)</option></Select></Field>
                  {form.scope !== 'PLATFORM' && <Field label="Vendor"><Select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value, productId: '' })}><option value="">Choose…</option>{vendors.data?.items.map((v) => <option key={v.id} value={v.id}>{v.businessName}</option>)}</Select></Field>}
                  {form.scope === 'PRODUCT' && <Field label="Product"><Select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}><option value="">Choose…</option>{products.data?.items.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</Select></Field>}
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Type"><Select value={form.type} disabled={form.scope === 'PLATFORM'} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="PERCENT">Percentage</option><option value="FIXED_PER_ITEM">Fixed per item</option></Select></Field>
                    <Field label={form.type === 'PERCENT' ? 'Rate (%)' : 'NPR per item'}><NumberInput decimals={2} value={form.value} onValueChange={(v) => setForm({ ...form, value: v })} /></Field>
                  </div>
                  <Field label="Starts" hint="Leave empty to start now. Past dates are not allowed."><Input type="datetime-local" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} /></Field>
                  <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. Agreement of 1 Dec" /></Field>
                  <Button busy={act.busy} onClick={save}>Save rate</Button>
                </div>
              </Card>
            ) : <Notice>Only an administrator can change commission rates.</Notice>}
            {manage && settingsApi.data && <FinanceSettingsCard initial={settingsApi.data} onSaved={reload} />}
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
}

function FinanceSettingsCard({ initial, onSaved }: { initial: { finance: FinanceSettings; invoice: InvoiceSettings }; onSaved: () => void }) {
  const [fs, setFs] = useState(initial.finance);
  const [inv, setInv] = useState(initial.invoice);
  const act = useAction();
  const toast = useToast();
  return (
    <Card title="Finance and invoice settings">
      <div className="space-y-3">
        <Field label="Commission base"><Select value={fs.commissionBase} onChange={(e) => setFs({ ...fs, commissionBase: e.target.value as FinanceSettings['commissionBase'] })}><option value="NET_EXCL_TAX">Price after discounts, excluding VAT</option><option value="NET_INCL_TAX">Price after discounts, including VAT</option><option value="GROSS_EXCL_TAX">Price before discounts, excluding VAT</option></Select></Field>
        <Field label="Coupons are paid by"><Select value={fs.couponFundedBy} onChange={(e) => setFs({ ...fs, couponFundedBy: e.target.value as FinanceSettings['couponFundedBy'] })}><option value="PLATFORM">The platform (seller is not charged)</option><option value="VENDOR">The seller</option></Select></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fs.refundCommissionOnReturn} onChange={(e) => setFs({ ...fs, refundCommissionOnReturn: e.target.checked })} />Give commission back to the seller on returned items</label>
        <div className="grid grid-cols-2 gap-3">
          <Field label="COD charge to customer (NPR)"><NumberInput decimals={2} value={fs.codCharge} onValueChange={(v) => setFs({ ...fs, codCharge: v })} /></Field>
          <Field label="Minimum payout (NPR)"><NumberInput value={fs.minimumPayout} onValueChange={(v) => setFs({ ...fs, minimumPayout: v })} /></Field>
          <Field label="Settlement schedule"><Select value={fs.settlementSchedule} onChange={(e) => setFs({ ...fs, settlementSchedule: e.target.value as FinanceSettings['settlementSchedule'] })}><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option><option value="MANUAL">Manual only</option></Select></Field>
          <Field label="Week starts on"><Select value={fs.weekStartsOn} onChange={(e) => setFs({ ...fs, weekStartsOn: Number(e.target.value) })}>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</Select></Field>
        </div>
        <hr className="border-slate-100" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Invoice title"><Input value={inv.title} onChange={(e) => setInv({ ...inv, title: e.target.value })} /></Field>
          <Field label="Issue invoice when"><Select value={inv.stage} onChange={(e) => setInv({ ...inv, stage: e.target.value as InvoiceSettings['stage'] })}><option value="CONFIRMED">Every seller confirmed</option><option value="DELIVERED">Everything delivered</option></Select></Field>
        </div>
        <Field label="Legal name"><Input value={inv.legalName} onChange={(e) => setInv({ ...inv, legalName: e.target.value })} /></Field>
        <Field label="Address"><Input value={inv.address} onChange={(e) => setInv({ ...inv, address: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="PAN / VAT"><Input value={inv.panVat} onChange={(e) => setInv({ ...inv, panVat: e.target.value })} /></Field>
          <Field label="Phone"><Input value={inv.phone} onChange={(e) => setInv({ ...inv, phone: e.target.value })} /></Field>
        </div>
        <Field label="Email"><Input value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
        <Field label="Logo" hint="PNG or JPEG, uploaded as a public file">
          <input type="file" accept="image/png,image/jpeg" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const { uploadFile } = await import('../../lib/api'); const up = await act.run(() => uploadFile(file, 'PUBLIC')); if (up) setInv({ ...inv, logoFileId: up.id }); }} />
          {inv.logoFileId && <span className="ml-2 text-xs text-emerald-700">Logo set <button className="underline" onClick={() => setInv({ ...inv, logoFileId: '' })}>remove</button></span>}
        </Field>
        <Field label="Footer"><Textarea rows={2} value={inv.footer} onChange={(e) => setInv({ ...inv, footer: e.target.value })} /></Field>
        <ErrorBox message={act.error} />
        <Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.put('/finance/settings', { finance: fs, invoice: { ...inv, logoFileId: inv.logoFileId ?? '' } })); if (ok) { toast('Settings saved'); onSaved(); } }}>Save settings</Button>
      </div>
    </Card>
  );
}

// ───────────────────────── Settlements ─────────────────────────
interface PreviewRow { vendorId: string; vendorName: string; available: number; pending: number; readyLines: number; waiting: { order?: string; memo: string; amount: number; reason: string }[]; schedule: string; minimumPayout: number; hold: boolean; payoutAccountVerified: boolean }
type SettlementRow = Omit<Settlement, 'lines'> & { lineCount: number };

export function SettlementsPage() {
  const { can } = useAuth();
  const payout = can('finance:payout');
  const [tab, setTab] = useState<'list' | 'balances'>('list');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi<Paginated<SettlementRow>>(`/finance/settlements${qs({ status, page })}`);
  const preview = useApi<PreviewRow[]>(tab === 'balances' ? '/finance/settlements/preview' : null);
  const [open, setOpen] = useState<string | null>(null);
  const [profileFor, setProfileFor] = useState<PreviewRow | null>(null);
  const act = useAction();
  const toast = useToast();
  return (
    <div>
      <PageHeader title="Vendor settlements" subtitle="Statements are created weekly or monthly (or manually) for review. Creating, approving or downloading a statement never moves money: a payout is recorded only after it is made and verified."
        actions={payout && <Button variant="secondary" busy={act.busy} onClick={async () => { const r = await act.run(() => api.post<{ created: string[]; skipped: string[] }>('/finance/settlements/run')); if (r) { toast(r.created.length ? `Created ${r.created.join(', ')}` : 'No new statements for the last period'); list.reload(); } }}>Run schedule now</Button>} />
      <Tabs tabs={[{ id: 'list', label: 'Settlements' }, { id: 'balances', label: 'Vendor balances' }]} value={tab} onChange={setTab} />
      <ErrorBox message={act.error} />
      {tab === 'list' ? (
        <Card>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Filter by status"><option value="">All statuses</option>{Object.keys(SETTLEMENT_FLOW).map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
          <ErrorBox message={list.error} onRetry={list.reload} />
          {list.loading ? <Skeleton as="table" /> : !list.data?.items.length ? <Empty title="No settlements yet">They appear here once a period ends with eligible sales.</Empty> : (
            <div className="overflow-x-auto"><table className="table-base">
              <thead><tr><th>Reference</th><th>Vendor</th><th>Period</th><th className="text-right">Sales</th><th className="text-right">Commission</th><th className="text-right">Net</th><th>Status</th><th /></tr></thead>
              <tbody>{list.data.items.map((s) => <tr key={s.id}><td className="font-semibold">{s.ref}<p className="text-xs font-normal text-slate-500">{label(s.kind)} · {s.lineCount} lines</p></td><td>{s.vendorName}</td><td className="text-xs">{s.periodStart ? `${date(s.periodStart)} – ` : 'Up to '}{date(s.periodEnd)}</td><td className="text-right">{money(s.totals.eligibleSales)}</td><td className="text-right">{money(s.totals.commission)}</td><td className="text-right font-semibold">{money(s.totals.net)}</td><td><StatusBadge status={s.status} /></td><td><Button size="sm" variant="secondary" onClick={() => setOpen(s.id)}>Open</Button></td></tr>)}</tbody>
            </table><Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} /></div>
          )}
        </Card>
      ) : (
        <Card>
          <ErrorBox message={preview.error} onRetry={preview.reload} />
          {preview.loading ? <Skeleton as="lines" /> : !preview.data?.length ? <Empty title="No unsettled vendor balances" /> : (
            <div className="space-y-4">{preview.data.map((v) => (
              <div key={v.vendorId} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="font-semibold">{v.vendorName}</p><p className="text-xs text-slate-500">{label(v.schedule)} · minimum {money(v.minimumPayout)} · payout account {v.payoutAccountVerified ? 'verified' : 'not verified'}{v.hold ? ' · ON HOLD' : ''}</p></div>
                  <div className="text-right text-sm"><p>Available: <strong>{money(v.available)}</strong> ({v.readyLines} lines)</p><p className="text-slate-500">Waiting: {money(v.pending)}</p></div>
                </div>
                {v.waiting.length > 0 && <ul className="mt-2 space-y-0.5 text-xs text-slate-500">{v.waiting.slice(0, 5).map((w, i) => <li key={i}>{w.order ?? '—'} · {money(w.amount)} · {w.reason}</li>)}</ul>}
                {payout && <div className="mt-3 flex gap-2">
                  <Button size="sm" disabled={!v.readyLines} busy={act.busy} onClick={async () => { const s = await act.run(() => api.post<Settlement>('/finance/settlements', { vendorId: v.vendorId })); if (s) { toast(`Draft ${s.ref} created`); preview.reload(); list.reload(); } }}>Create settlement now</Button>
                  <Button size="sm" variant="secondary" onClick={() => setProfileFor(v)}>Payout settings</Button>
                </div>}
              </div>
            ))}</div>
          )}
        </Card>
      )}
      {open && <SettlementModal id={open} canAct={payout} onClose={() => setOpen(null)} onChanged={() => list.reload()} />}
      {profileFor && <VendorProfileModal vendorId={profileFor.vendorId} name={profileFor.vendorName} onClose={() => { setProfileFor(null); preview.reload(); }} />}
    </div>
  );
}

function SettlementModal({ id, canAct, onClose, onChanged }: { id: string; canAct: boolean; onClose: () => void; onChanged: () => void }) {
  const { data: s, loading, error, reload } = useApi<Settlement>(`/finance/settlements/${id}`);
  const [form, setForm] = useState({ note: '', method: 'BANK_TRANSFER', reference: '', verified: false });
  const act = useAction();
  const toast = useToast();
  const move = async (to: SettlementStatus) => {
    const ok = await act.run(() => api.post(`/finance/settlements/${id}/status`, { status: to, note: form.note || undefined, method: form.method, reference: form.reference || undefined, verified: form.verified }));
    if (ok) { toast(`Settlement ${label(to).toLowerCase()}`); setForm({ note: '', method: form.method, reference: '', verified: false }); reload(); onChanged(); }
  };
  const next = s ? SETTLEMENT_FLOW[s.status] : [];
  return (
    <Modal open onClose={onClose} wide title={s ? `Settlement ${s.ref}` : 'Settlement'}>
      <ErrorBox message={error} onRetry={reload} />
      {loading || !s ? <Skeleton as="lines" n={8} /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">{s.vendorName}</p><p className="text-xs text-slate-500">{label(s.kind)} · {s.periodStart ? `${date(s.periodStart)} – ` : 'up to '}{date(s.periodEnd)}</p></div><StatusBadge status={s.status} /></div>
          {s.holdReason && s.status === 'ON_HOLD' && <Notice tone="amber">On hold: {s.holdReason}</Notice>}
          <KeyValue items={[
            ['Previous balance carried over', money(s.totals.previousBalance)], ['Eligible sales', money(s.totals.eligibleSales)], ['Commission', `− ${money(s.totals.commission)}`],
            ['Refunds', `− ${money(s.totals.refunds)}`], ['COD kept by seller', `− ${money(s.totals.codHeldByVendor)}`], ['Deductions', `− ${money(s.totals.deductions)}`], ['Adjustments', money(s.totals.adjustments)],
            [<strong key="n">Net payable</strong>, <strong key="v">{money(s.totals.net)}</strong>],
            ['Payout account', s.payoutAccount ? `${label(s.payoutAccount.method)} · ${s.payoutAccount.account}` : 'Not set'],
            ...(s.payout?.reference ? [['Payment reference', `${s.payout.reference}${s.payout.paidAt ? ` · paid ${dateTime(s.payout.paidAt)}` : ''}`] as [string, string]] : []),
          ]} />
          <div className="max-h-64 overflow-auto"><table className="table-base text-xs"><thead><tr><th>Date</th><th>Order</th><th>Description</th><th>Rate</th><th className="text-right">Amount</th></tr></thead>
            <tbody>{s.lines.map((l) => <tr key={l.entryId}><td>{date(l.occurredAt)}</td><td>{l.orderNumber ?? '—'}</td><td>{l.carriedOver && <Badge color="gray">carried over</Badge>} {l.description}</td><td>{l.kind === 'COMMISSION' ? l.commissionRate : ''}</td><td className="text-right">{money(l.amount)}</td></tr>)}</tbody></table></div>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => download(`/finance/settlements/${s.id}/statement.pdf`, `statement-${s.ref}.pdf`)}><Download className="h-3.5 w-3.5" />Statement PDF</Button></div>
          <details className="text-xs text-slate-500"><summary>History</summary><ul className="mt-1 space-y-0.5">{s.history.map((h, i) => <li key={i}>{dateTime(h.at)} · {label(h.status)}{h.note ? ` · ${h.note}` : ''}</li>)}</ul></details>
          {canAct && next.length > 0 && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-3">
              <Field label="Note / reason" hint="Required to hold, reject or undo a payout attempt"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
              {(next.includes('PROCESSING') || next.includes('PAID')) && <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Payout method"><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}><option value="BANK_TRANSFER">Bank transfer</option><option value="ESEWA">eSewa (manual transfer)</option><option value="KHALTI">Khalti (manual transfer)</option><option value="OTHER">Other</option></Select></Field>
                <Field label="Transaction reference"><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="From the bank / wallet statement" /></Field>
              </div>}
              {next.includes('PAID') && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={form.verified} onChange={(e) => setForm({ ...form, verified: e.target.checked })} />I checked this payout in the bank or wallet statement. The payout is made outside this system; this only records it.</label>}
              <ErrorBox message={act.error} />
              <div className="flex flex-wrap gap-2">{next.map((to) => <Button key={to} size="sm" variant={to === 'REJECTED' || to === 'ON_HOLD' ? 'secondary' : to === 'PAID' ? 'accent' : 'primary'} busy={act.busy} onClick={() => move(to)}>{to === 'PAID' ? 'Record as paid' : to === 'APPROVED' && s.status === 'PROCESSING' ? 'Payout failed: back to approved' : label(to)}</Button>)}</div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

interface ProfileDoc { schedule: string | null; minimumPayout: number | null; hold: boolean; holdReason?: string; payoutMethod?: string; payoutAccount?: string; payoutAccountVerified: boolean }
function VendorProfileModal({ vendorId, name, onClose }: { vendorId: string; name: string; onClose: () => void }) {
  const { data, loading, error } = useApi<ProfileDoc>(`/finance/vendors/${vendorId}/profile`);
  const [f, setF] = useState<ProfileDoc | null>(null);
  const cur = f ?? data;
  const act = useAction();
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title={`Payout settings — ${name}`} footer={cur && <Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.put(`/finance/vendors/${vendorId}/profile`, { schedule: cur.schedule, minimumPayout: cur.minimumPayout, hold: cur.hold, holdReason: cur.holdReason || undefined, verifyPayoutAccount: f?.payoutAccountVerified && !data?.payoutAccountVerified })); if (ok) { toast('Saved'); onClose(); } }}>Save</Button>}>
      <ErrorBox message={error ?? act.error} />
      {loading || !cur ? <Skeleton as="lines" n={6} /> : (
        <div className="space-y-3">
          <Field label="Schedule"><Select value={cur.schedule ?? ''} onChange={(e) => setF({ ...cur, schedule: e.target.value || null })}><option value="">Platform default</option><option value="WEEKLY">Weekly</option><option value="MONTHLY">Monthly</option><option value="MANUAL">Manual only</option></Select></Field>
          <Field label="Minimum payout (empty = platform default)"><Input type="number" min={0} value={cur.minimumPayout ?? ''} onChange={(e) => setF({ ...cur, minimumPayout: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cur.hold} onChange={(e) => setF({ ...cur, hold: e.target.checked })} />Hold all payouts</label>
          {cur.hold && <Field label="Hold reason"><Input value={cur.holdReason ?? ''} onChange={(e) => setF({ ...cur, holdReason: e.target.value })} /></Field>}
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p>Payout account: {cur.payoutAccount ? `${label(cur.payoutMethod ?? '')} · ${cur.payoutAccount}` : 'not entered by the vendor yet'}</p>
            {cur.payoutAccount && (data?.payoutAccountVerified ? <p className="text-emerald-700">Verified</p> : <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={Boolean(f?.payoutAccountVerified)} onChange={(e) => setF({ ...cur, payoutAccountVerified: e.target.checked })} />I confirmed this account belongs to the vendor</label>)}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ───────────────────────── Delivery and COD ─────────────────────────
type DeliveryRow = Delivery & { orderStatus: string; address: string; total: number; totalCharges: number; profit: number; codOutstanding: number };
type PartnerRow = DeliveryPartner & { codOutstanding: number; payable: number };

export function DeliveryCodPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'deliveries' | 'partners' | 'remit'>('deliveries');
  const [page, setPage] = useState(1);
  const [codOnly, setCodOnly] = useState(false);
  const deliveries = useApi<Paginated<DeliveryRow>>(`/finance/deliveries${qs({ page, codOutstanding: codOnly ? 1 : undefined })}`);
  const partners = useApi<PartnerRow[]>('/finance/partners');
  const [edit, setEdit] = useState<DeliveryRow | null>(null);
  return (
    <div>
      <PageHeader title="Delivery & COD" subtitle="What the customer paid for delivery, what the courier charges, and cash on delivery collected and remitted, per order." />
      <Tabs tabs={[{ id: 'deliveries', label: 'Deliveries' }, { id: 'partners', label: 'Partners & rates' }, { id: 'remit', label: 'COD remittances' }]} value={tab} onChange={setTab} />
      {tab === 'deliveries' && (
        <Card>
          <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={codOnly} onChange={(e) => { setCodOnly(e.target.checked); setPage(1); }} />Only COD not yet remitted</label>
          <ErrorBox message={deliveries.error} onRetry={deliveries.reload} />
          {deliveries.loading ? <Skeleton as="table" /> : !deliveries.data?.items.length ? <Empty title="No deliveries" /> : (
            <div className="overflow-x-auto"><table className="table-base">
              <thead><tr><th>Order</th><th>By</th><th>Partner / tracking</th><th>Status</th><th className="text-right">Customer paid</th><th className="text-right">Courier cost</th><th className="text-right">Profit</th><th className="text-right">COD collected / remitted</th><th /></tr></thead>
              <tbody>{deliveries.data.items.map((d) => <tr key={d.id}>
                <td className="font-semibold">{d.orderNumber}<p className="text-xs font-normal text-slate-500">{d.address} · {label(d.paymentMethod)}</p></td>
                <td>{label(d.managedBy)}</td><td className="text-xs">{d.partnerName ?? '—'}<br />{d.trackingNumber}</td><td><StatusBadge status={d.status} /></td>
                <td className="text-right">{money(d.customerCharge + d.codCharge)}</td><td className="text-right">{money(d.totalCharges)}</td><td className={`text-right ${d.profit < 0 ? 'text-rose-600' : ''}`}>{money(d.profit)}</td>
                <td className="text-right text-xs">{d.paymentMethod === 'COD' ? <>{money(d.codCollected)} / {money(d.codRemitted)}{d.codOutstanding > 0 && d.managedBy === 'PLATFORM' && <p className="text-amber-700">{money(d.codOutstanding)} due</p>}</> : '—'}</td>
                <td><Button size="sm" variant="secondary" onClick={() => setEdit(d)}>Manage</Button></td>
              </tr>)}</tbody>
            </table><Pagination page={deliveries.data.page} pageSize={deliveries.data.pageSize} total={deliveries.data.total} onPage={setPage} /></div>
          )}
        </Card>
      )}
      {tab === 'partners' && <PartnersTab partners={partners.data ?? []} reload={partners.reload} canPay={can('finance:payout')} />}
      {tab === 'remit' && <RemittanceTab partners={partners.data ?? []} onDone={() => { partners.reload(); deliveries.reload(); }} />}
      {edit && <DeliveryModal d={edit} partners={partners.data ?? []} onClose={() => { setEdit(null); deliveries.reload(); }} />}
    </div>
  );
}

function DeliveryModal({ d, partners, onClose }: { d: DeliveryRow; partners: PartnerRow[]; onClose: () => void }) {
  const [f, setF] = useState({ managedBy: d.managedBy, partnerId: d.partnerId ?? '', trackingNumber: d.trackingNumber ?? '', partnerCharge: d.charges.partnerCharge, pickupFee: d.charges.pickupFee, reason: '' });
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const ended = ['DELIVERED', 'RETURNED', 'FAILED', 'CANCELLED'].includes(d.status);
  return (
    <Modal open onClose={onClose} title={`Delivery — ${d.orderNumber}`} footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.put(`/finance/deliveries/${d.orderId}`, { ...f, partnerId: f.partnerId || undefined, reason: f.reason || undefined })); if (ok) { toast('Delivery updated'); onClose(); } }}>Save</Button>}>
      <div className="space-y-3">
        <Field label="Delivered by"><Select value={f.managedBy} disabled={d.status === 'DELIVERED'} onChange={(e) => setF({ ...f, managedBy: e.target.value as Delivery['managedBy'] })}><option value="SELLER">The seller (seller keeps delivery charge and COD cash)</option><option value="PLATFORM">A platform delivery partner</option></Select></Field>
        {f.managedBy === 'PLATFORM' && <>
          <Field label="Partner"><Select value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })}><option value="">Choose…</option>{partners.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Courier charge (NPR)" hint="Filled from the partner's rates when empty"><NumberInput decimals={2} value={f.partnerCharge} onValueChange={(v) => setF({ ...f, partnerCharge: v })} /></Field>
            <Field label="Pickup fee (NPR)"><NumberInput decimals={2} value={f.pickupFee} onValueChange={(v) => setF({ ...f, pickupFee: v })} /></Field>
          </div>
          <Field label="Tracking number"><Input value={f.trackingNumber} onChange={(e) => setF({ ...f, trackingNumber: e.target.value })} /></Field>
          {ended && <Field label="Reason for changing booked charges"><Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>}
        </>}
        <p className="text-xs text-slate-500">Other fees so far: COD collection {money(d.charges.codCollectionFee)} · return {money(d.charges.returnFee)} · failed delivery {money(d.charges.failedDeliveryFee)}.</p>
        <ErrorBox message={act.error} />
        {['SHIPPED', 'PICKED_UP', 'IN_TRANSIT', 'ASSIGNED'].includes(d.status) && ['SHIPPED', 'OUT_FOR_DELIVERY'].includes(d.orderStatus) && (
          <Button variant="danger" size="sm" onClick={async () => { const note = await confirm({ title: 'Mark delivery as failed?', body: 'The order is cancelled, stock returns, partner failure and return fees are booked, and a paid order gets a refund request.', reason: true, danger: true }); if (note) { const ok = await act.run(() => api.post(`/finance/deliveries/${d.orderId}/failed`, { note })); if (ok) { toast('Marked as failed delivery'); onClose(); } } }}>Delivery failed…</Button>
        )}
      </div>
      {dialog}
    </Modal>
  );
}

function PartnersTab({ partners, reload, canPay }: { partners: PartnerRow[]; reload: () => void; canPay: boolean }) {
  const blank = { name: '', active: true, phone: '', email: '', codFeePercent: 1, codFeeMin: 0, pickupFee: 0, returnFee: 0, failedDeliveryFee: 0 };
  const [p, setP] = useState<typeof blank & { id?: string }>(blank);
  const rates = useApi<{ id: string; partnerId: string; province?: string; district?: string; minWeightKg: number; maxWeightKg?: number; minOrderValue: number; maxOrderValue?: number; charge: number }[]>('/finance/delivery-rates');
  const [rate, setRate] = useState({ partnerId: '', province: '', district: '', minWeightKg: 0, maxWeightKg: '', minOrderValue: 0, maxOrderValue: '', charge: 0 });
  const [pay, setPay] = useState<{ partner: PartnerRow; amount: number; reference: string } | null>(null);
  const act = useAction();
  const toast = useToast();
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Card title="Partners">
          {!partners.length ? <Empty title="No delivery partners yet" /> : (
            <table className="table-base"><thead><tr><th>Partner</th><th>COD fee</th><th>Fees</th><th className="text-right">COD held</th><th className="text-right">We owe</th><th /></tr></thead>
              <tbody>{partners.map((x) => <tr key={x.id}><td className="font-medium">{x.name}{!x.active && <Badge color="gray" className="ml-1">inactive</Badge>}</td><td className="text-xs">{x.codFeePercent}% (min {money(x.codFeeMin)})</td><td className="text-xs">Pickup {money(x.pickupFee)} · return {money(x.returnFee)} · failed {money(x.failedDeliveryFee)}</td><td className="text-right">{money(x.codOutstanding)}</td><td className="text-right">{money(x.payable)}</td>
                <td className="space-x-1 whitespace-nowrap"><Button size="sm" variant="secondary" onClick={() => setP({ ...blank, ...x, phone: x.phone ?? '', email: x.email ?? '' })}>Edit</Button>{canPay && x.payable > 0 && <Button size="sm" onClick={() => setPay({ partner: x, amount: x.payable, reference: '' })}>Record payment</Button>}</td></tr>)}</tbody></table>
          )}
        </Card>
        <Card title="Courier rates" actions={<span className="text-xs text-slate-500">The most specific matching rate is used (district, then province, then any)</span>}>
          {!rates.data?.length ? <Empty title="No rates yet" /> : (
            <table className="table-base text-sm"><thead><tr><th>Partner</th><th>Area</th><th>Weight (kg)</th><th>Order value</th><th className="text-right">Charge</th><th /></tr></thead>
              <tbody>{rates.data.map((r) => <tr key={r.id}><td>{partners.find((x) => x.id === r.partnerId)?.name}</td><td>{r.district ?? r.province ?? 'Anywhere'}</td><td>{r.minWeightKg}–{r.maxWeightKg ?? '∞'}</td><td>{money(r.minOrderValue)}–{r.maxOrderValue != null ? money(r.maxOrderValue) : '∞'}</td><td className="text-right">{money(r.charge)}</td><td><Button size="sm" variant="secondary" onClick={async () => { await act.run(() => api.delete(`/finance/delivery-rates/${r.id}`)); rates.reload(); }}>Remove</Button></td></tr>)}</tbody></table>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-4">
            <Select value={rate.partnerId} onChange={(e) => setRate({ ...rate, partnerId: e.target.value })} aria-label="Partner"><option value="">Partner…</option>{partners.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Input placeholder="Province (optional)" value={rate.province} onChange={(e) => setRate({ ...rate, province: e.target.value })} />
            <Input placeholder="District (optional)" value={rate.district} onChange={(e) => setRate({ ...rate, district: e.target.value })} />
            <Input type="number" placeholder="Charge NPR" value={rate.charge || ''} onChange={(e) => setRate({ ...rate, charge: Number(e.target.value) })} />
            <Input type="number" placeholder="Min kg" value={rate.minWeightKg || ''} onChange={(e) => setRate({ ...rate, minWeightKg: Number(e.target.value) })} />
            <Input type="number" placeholder="Max kg" value={rate.maxWeightKg} onChange={(e) => setRate({ ...rate, maxWeightKg: e.target.value })} />
            <Input type="number" placeholder="Min order NPR" value={rate.minOrderValue || ''} onChange={(e) => setRate({ ...rate, minOrderValue: Number(e.target.value) })} />
            <Input type="number" placeholder="Max order NPR" value={rate.maxOrderValue} onChange={(e) => setRate({ ...rate, maxOrderValue: e.target.value })} />
          </div>
          <Button size="sm" className="mt-2" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post('/finance/delivery-rates', { ...rate, maxWeightKg: rate.maxWeightKg === '' ? null : Number(rate.maxWeightKg), maxOrderValue: rate.maxOrderValue === '' ? null : Number(rate.maxOrderValue) })); if (ok) { toast('Rate added'); rates.reload(); } }}>Add rate</Button>
        </Card>
      </div>
      <Card title={p.id ? `Edit ${p.name}` : 'Add a partner'}>
        <div className="space-y-3">
          <Field label="Name"><Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone"><Input value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
            <Field label="Email"><Input value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} /></Field>
            <Field label="COD fee (%)"><NumberInput decimals={2} value={p.codFeePercent} onValueChange={(v) => setP({ ...p, codFeePercent: v })} /></Field>
            <Field label="COD fee minimum"><NumberInput value={p.codFeeMin} onValueChange={(v) => setP({ ...p, codFeeMin: v })} /></Field>
            <Field label="Pickup fee"><NumberInput value={p.pickupFee} onValueChange={(v) => setP({ ...p, pickupFee: v })} /></Field>
            <Field label="Return fee"><NumberInput value={p.returnFee} onValueChange={(v) => setP({ ...p, returnFee: v })} /></Field>
            <Field label="Failed delivery fee"><NumberInput value={p.failedDeliveryFee} onValueChange={(v) => setP({ ...p, failedDeliveryFee: v })} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} />Active</label>
          <ErrorBox message={act.error} />
          <div className="flex gap-2">
            <Button busy={act.busy} onClick={async () => { const { id, ...body } = p; const ok = await act.run(() => (id ? api.put(`/finance/partners/${id}`, body) : api.post('/finance/partners', body))); if (ok) { toast('Partner saved'); setP(blank); reload(); } }}>Save partner</Button>
            {p.id && <Button variant="secondary" onClick={() => setP(blank)}>Cancel</Button>}
          </div>
        </div>
      </Card>
      <Modal open={Boolean(pay)} onClose={() => setPay(null)} title={`Payment to ${pay?.partner.name}`} footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/finance/partners/${pay!.partner.id}/payments`, { amount: pay!.amount, reference: pay!.reference })); if (ok) { toast('Payment recorded'); setPay(null); reload(); } }}>Record payment</Button>}>
        {pay && <div className="space-y-3"><Field label="Amount"><NumberInput decimals={2} value={pay.amount} onValueChange={(v) => setPay({ ...pay, amount: v })} /></Field><Field label="Bank reference"><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field><ErrorBox message={act.error} /></div>}
      </Modal>
    </div>
  );
}

function RemittanceTab({ partners, onDone }: { partners: PartnerRow[]; onDone: () => void }) {
  const [partnerId, setPartnerId] = useState('');
  const due = useApi<Paginated<DeliveryRow>>(partnerId ? '/finance/deliveries?codOutstanding=1&pageSize=200' : null);
  const history = useApi<Paginated<{ id: string; ref: string; partnerName: string; reference: string; receivedAt: string; lines: { orderNumber: string; amount: number }[]; deductions: number; netReceived: number }>>('/finance/cod-remittances');
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [f, setF] = useState({ reference: '', deductions: 0, netReceived: 0, note: '' });
  const act = useAction();
  const toast = useToast();
  const rows = (due.data?.items ?? []).filter((d) => d.partnerId === partnerId);
  const gross = Object.values(picked).reduce((s, v) => s + v, 0);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Record COD received from a partner">
        <Notice>Record only cash that actually arrived in the platform's account. Order amounts minus the partner's deductions must equal the amount received.</Notice>
        <div className="mt-3 space-y-3">
          <Field label="Partner"><Select value={partnerId} onChange={(e) => { setPartnerId(e.target.value); setPicked({}); }}><option value="">Choose…</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({money(p.codOutstanding)} held)</option>)}</Select></Field>
          {partnerId && (rows.length ? <table className="table-base text-sm"><tbody>{rows.map((d) => <tr key={d.id}><td><label className="flex items-center gap-2"><input type="checkbox" checked={d.orderId in picked} onChange={(e) => { const n = { ...picked }; if (e.target.checked) n[d.orderId] = d.codOutstanding; else delete n[d.orderId]; setPicked(n); }} />{d.orderNumber}</label></td><td className="text-right">{money(d.codOutstanding)}</td></tr>)}</tbody></table> : <p className="text-sm text-slate-500">Nothing outstanding for this partner.</p>)}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Partner's reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
            <Field label="Deductions by partner"><NumberInput decimals={2} value={f.deductions} onValueChange={(v) => setF({ ...f, deductions: v })} /></Field>
          </div>
          <Field label="Amount received" hint={`Orders ${money(gross)} − deductions ${money(f.deductions)} = ${money(gross - f.deductions)}`}><NumberInput decimals={2} value={f.netReceived} onValueChange={(v) => setF({ ...f, netReceived: v })} /></Field>
          <ErrorBox message={act.error} />
          <Button busy={act.busy} disabled={!Object.keys(picked).length} onClick={async () => { const ok = await act.run(() => api.post('/finance/cod-remittances', { partnerId, reference: f.reference, deductions: f.deductions, netReceived: f.netReceived, note: f.note || undefined, lines: Object.entries(picked).map(([orderId, amount]) => ({ orderId, amount })) })); if (ok) { toast('Remittance recorded'); setPicked({}); setF({ reference: '', deductions: 0, netReceived: 0, note: '' }); due.reload(); history.reload(); onDone(); } }}>Record remittance</Button>
        </div>
      </Card>
      <Card title="Remittance history">
        {!history.data?.items.length ? <Empty title="No remittances yet" /> : <table className="table-base text-sm"><thead><tr><th>Ref</th><th>Partner</th><th>Orders</th><th className="text-right">Received</th></tr></thead><tbody>{history.data.items.map((r) => <tr key={r.id}><td className="font-semibold">{r.ref}<p className="text-xs font-normal text-slate-500">{r.reference} · {date(r.receivedAt)}</p></td><td>{r.partnerName}</td><td className="text-xs">{r.lines.map((l) => l.orderNumber).join(', ')}</td><td className="text-right">{money(r.netReceived)}{r.deductions > 0 && <p className="text-xs text-slate-500">after {money(r.deductions)} deductions</p>}</td></tr>)}</tbody></table>}
      </Card>
    </div>
  );
}

// ───────────────────────── Ledger ─────────────────────────
export function LedgerPage() {
  const [f, setF] = useState<FilterState>({ from: monthStart(), to: today(), vendorId: '', paymentMethod: '', managedBy: '' });
  const [event, setEvent] = useState('');
  const [page, setPage] = useState(1);
  const query = qs({ ...f });
  const { data, loading, error, reload } = useApi<Paginated<LedgerEntry>>(`/finance/ledger${qs({ ...f, event, page })}`);
  const vendors = useVendors();
  const [adj, setAdj] = useState(false);
  return (
    <div>
      <PageHeader title="Financial ledger" subtitle="Every money event, double-entry and append-only: corrections are new entries, nothing is edited or deleted." actions={<><ExportButtons type="ledger" query={query} /><Button size="sm" onClick={() => setAdj(true)}>Vendor adjustment</Button></>} />
      <Card>
        <Filters f={f} setF={(x) => { setF(x); setPage(1); }} vendors={vendors.data?.items ?? []} />
        <Select value={event} onChange={(e) => { setEvent(e.target.value); setPage(1); }} className="mb-4 max-w-xs" aria-label="Event"><option value="">All events</option>{['ORDER_CREATED', 'PAYMENT_RECEIVED', 'COD_COLLECTED', 'COD_REMITTED', 'ORDER_DELIVERED', 'COMMISSION_EARNED', 'DELIVERY_FEE_CHARGED', 'REFUND_ISSUED', 'VENDOR_PAYOUT_APPROVED', 'VENDOR_PAYOUT_REVERSED', 'VENDOR_PAYOUT_COMPLETED', 'PARTNER_PAYMENT', 'MANUAL_ADJUSTMENT'].map((e) => <option key={e} value={e}>{label(e)}</option>)}</Select>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No entries" /> : (
          <div className="overflow-x-auto"><table className="table-base text-sm">
            <thead><tr><th>When</th><th>Event</th><th>Description</th><th>Postings (debit + / credit −)</th></tr></thead>
            <tbody>{data.items.map((e) => <tr key={e.id}><td className="text-xs whitespace-nowrap">{dateTime(e.occurredAt)}</td><td><Badge color="gray">{label(e.event)}</Badge></td><td className="text-xs">{e.memo}</td>
              <td className="text-xs">{e.postings.filter((p) => p.amount !== 0).map((p, i) => <div key={i} className="flex justify-between gap-4"><span>{label(p.account)}</span><span className={p.amount < 0 ? 'text-slate-500' : ''}>{money(p.amount)}</span></div>)}</td></tr>)}</tbody>
          </table><Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></div>
        )}
      </Card>
      {adj && <AdjustmentModal vendors={vendors.data?.items ?? []} onClose={() => { setAdj(false); reload(); }} />}
    </div>
  );
}

function AdjustmentModal({ vendors, onClose }: { vendors: Pick<Vendor, 'id' | 'businessName'>[]; onClose: () => void }) {
  const [f, setF] = useState({ vendorId: '', kind: 'DEDUCTION', amount: 0, reason: '' });
  const act = useAction();
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title="Vendor adjustment" footer={<Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post('/finance/adjustments', f)); if (ok) { toast('Adjustment booked; it appears in the vendor\'s next settlement'); onClose(); } }}>Book adjustment</Button>}>
      <div className="space-y-3">
        <Field label="Vendor"><Select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">Choose…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.businessName}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="DEDUCTION">Deduction (vendor owes)</option><option value="CREDIT">Credit (we owe the vendor)</option></Select></Field>
          <Field label="Amount (NPR)"><NumberInput decimals={2} value={f.amount} onValueChange={(v) => setF({ ...f, amount: v })} /></Field>
        </div>
        <Field label="Reason (shown to the vendor)"><Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <ErrorBox message={act.error} />
      </div>
    </Modal>
  );
}
