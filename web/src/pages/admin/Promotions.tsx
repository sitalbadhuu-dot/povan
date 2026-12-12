// Admin → Advertisement Management, Sponsored Companies / Products, Campaign Approvals, Advertising Analytics and Settings.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Eye, Megaphone, MousePointerClick, Plus, Timer } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, NumberInput, PageHeader, Select, Spinner, Stat, StatusBadge, Textarea, useConfirm, useToast } from '../../components/ui';
import { emptyPromo, PromoForm, PromoPreview, toPayload, usePromoPreview, type PromoDraft } from '../../components/promoForms';
import { PLACEMENT_INFO, PROMO_LABELS, PROMO_STATUSES, PROMO_TYPE_LABELS, TEMPLATE_LABELS, TEMPLATES, type PlacementConfig, type PromoCounts, type PromoSettings, type PromotionView, type PromoType } from '@shared/promotions';

type Row = PromotionView & { hidden: string[] };
interface Config { settings: PromoSettings; placements: PlacementConfig[] }
const num = (n: number) => n.toLocaleString('en-IN');

// ── Lists ───────────────────────────────────────────────
const VIEWS: Record<'all' | 'companies' | 'products', { title: string; subtitle: string; types: PromoType[]; add: PromoType }> = {
  all: { title: 'Advertisement Management', subtitle: 'Every advertisement from sellers and from Byapari. Each one carries a sponsored label for customers.', types: ['BANNER', 'COMPANY', 'SUPPLIER', 'PRODUCT'], add: 'BANNER' },
  companies: { title: 'Sponsored Companies', subtitle: 'Verified Byapari sellers and outside companies. Outside companies are never shown as verified.', types: ['COMPANY', 'SUPPLIER'], add: 'SUPPLIER' },
  products: { title: 'Sponsored Products', subtitle: 'Individual products promoted on the homepage, in product lists and on product pages.', types: ['PRODUCT'], add: 'PRODUCT' },
};

export function AdminPromotions({ view = 'all' }: { view?: keyof typeof VIEWS }) {
  const v = VIEWS[view];
  const list = useApi<Row[]>('/admin/promotions');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const actions = usePromoActions(list.reload);
  const rows = (list.data ?? []).filter((p) => v.types.includes(p.type) && (status === 'REMOVED' ? p.archivedAt : !p.archivedAt && (!status || p.status === status)) && `${p.title} ${p.advertiserName} ${p.subject ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title={v.title} subtitle={v.subtitle} actions={<Link to={`/admin/promotions/new?type=${v.add}`}><Button><Plus className="h-4 w-4" />New advertisement</Button></Link>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input aria-label="Search" placeholder="Search title or company" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-64" />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-48"><option value="">All statuses</option>{PROMO_STATUSES.map((s) => <option key={s} value={s}>{s === 'APPROVED' ? 'Approved (scheduled)' : s.charAt(0) + s.slice(1).toLowerCase()}</option>)}<option value="REMOVED">Removed</option></Select>
      </div>
      <ErrorBox message={actions.error ?? list.error} />
      {list.loading && !list.data ? <Spinner /> : !rows.length ? <Card><Empty title="No advertisements here" icon={<Megaphone className="h-6 w-6" />}>{q || status ? 'Try another search or status.' : 'Create one, or wait for sellers to submit theirs.'}</Empty></Card> : (
        <div className="card overflow-x-auto"><table className="table-base min-w-[920px]">
          <thead><tr><th>Advertisement</th><th>Placements</th><th>Runs</th><th>Views</th><th>Clicks</th><th>CTR</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td className="max-w-64"><p className="font-semibold break-words text-navy-900">{p.title}</p><p className="text-xs text-slate-600">{p.advertiserName} · {PROMO_TYPE_LABELS[p.type]}</p><p className="text-xs text-slate-500">{p.source === 'SELLER' ? 'From a seller' : 'From Byapari'} · priority {p.priority}</p></td>
              <td className="max-w-52 text-xs">{p.placements.map((x) => PLACEMENT_INFO[x].label).join(', ')}{p.hidden.map((h) => <p key={h} className="mt-1 font-medium text-amber-800">Not showing. {h}</p>)}</td>
              <td className="text-xs whitespace-nowrap">{date(p.startAt)}<br />{date(p.endAt)}</td>
              <td>{num(p.stats.impressions)}</td><td>{num(p.stats.clicks)}</td><td>{p.stats.ctr}%</td>
              <td>{p.archivedAt ? <Badge>Removed</Badge> : <StatusBadge status={p.status} />}{p.payment.status !== 'NOT_REQUIRED' && <p className="mt-1 text-xs text-slate-600">{p.payment.status === 'PAID' ? 'Paid' : `Due ${money(p.payment.amount)}`}</p>}</td>
              <td>{!p.archivedAt && <actions.Buttons p={p} />}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {actions.dialogs}
    </div>
  );
}

/** Buttons for exactly the actions the server will accept in the advertisement's current state. */
function usePromoActions(reload: () => void) {
  const act = useAction();
  const toast = useToast();
  const { can } = useAuth();
  const { confirm, dialog } = useConfirm();
  const [pay, setPay] = useState<Row | null>(null);
  const [ref, setRef] = useState('');
  const run = async (fn: () => Promise<unknown>, done: string) => { const ok = await act.run(async () => { await fn(); return true; }); if (ok) toast(done); reload(); return ok; };
  const post = (p: Row, action: string, done: string, body: object = {}) => run(() => api.post(`/admin/promotions/${p.id}/${action}`, { updatedAt: p.updatedAt, ...body }), done);
  const reject = async (p: Row) => { const note = await confirm({ title: 'Reject this advertisement?', body: `“${p.title}” will not be shown. The advertiser sees your reason.`, reason: true, confirmLabel: 'Reject', danger: true }); if (note) post(p, 'reject', 'Advertisement rejected', { note }); };
  const Buttons = ({ p }: { p: Row }) => {
    const canApprove = p.status !== 'EXPIRED' && (p.state === 'PENDING' || (p.source === 'ADMIN' && (p.state === 'DRAFT' || p.state === 'REJECTED')));
    return (
      <div className="flex flex-wrap justify-end gap-1">
        {p.payment.status === 'UNPAID' && can('finance:manage') && <Button size="sm" variant="secondary" onClick={() => { setRef(''); act.setError(null); setPay(p); }}>Record payment</Button>}
        {canApprove && <Button size="sm" busy={act.busy} onClick={() => post(p, 'approve', 'Advertisement approved')}>Approve</Button>}
        {(p.state === 'PENDING' || p.state === 'APPROVED' || p.state === 'PAUSED') && p.status !== 'EXPIRED' && <Button size="sm" variant="secondary" onClick={() => reject(p)}>Reject</Button>}
        {p.state === 'APPROVED' && p.status !== 'EXPIRED' && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => post(p, 'pause', 'Advertisement paused')}>Pause</Button>}
        {p.state === 'PAUSED' && p.status !== 'EXPIRED' && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => post(p, 'resume', 'Advertisement resumed')}>Resume</Button>}
        <Link to={`/admin/promotions/${p.id}`} className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Edit</Link>
        <Button size="sm" variant="ghost" className="text-accent-700" onClick={async () => { if (await confirm({ title: 'Remove this advertisement?', body: `“${p.title}” stops showing at once. Its history and numbers are kept if it was ever submitted or approved.`, confirmLabel: 'Remove', danger: true })) run(() => api.delete(`/admin/promotions/${p.id}`), 'Advertisement removed'); }}>Remove</Button>
      </div>
    );
  };
  const dialogs = <>{dialog}<Modal open={Boolean(pay)} onClose={() => setPay(null)} title="Record a payment received" footer={<><Button variant="secondary" onClick={() => setPay(null)}>Cancel</Button><Button busy={act.busy} disabled={ref.trim().length < 3} onClick={async () => { if (await post(pay!, 'payment', 'Payment recorded', { reference: ref })) setPay(null); }}>Record payment</Button></>}>
    <div className="space-y-3 text-sm"><p>Confirm that <b>{money(pay?.payment.amount)}</b> from {pay?.advertiserName} has arrived in your account. This only records it: no money is moved.</p><Field label="Bank or receipt reference"><Input value={ref} maxLength={120} onChange={(e) => setRef(e.target.value)} /></Field><ErrorBox message={act.error} /></div>
  </Modal></>;
  return { Buttons, dialogs, error: act.error };
}

// ── Approvals ───────────────────────────────────────────
export function CampaignApprovals() {
  const list = useApi<Row[]>('/admin/promotions');
  const config = useApi<Config>('/admin/promo-settings');
  const actions = usePromoActions(list.reload);
  const rows = (list.data ?? []).filter((p) => p.state === 'PENDING' && !p.archivedAt).sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  return (
    <div>
      <PageHeader title="Campaign Approvals" subtitle="Seller advertisements waiting for a decision, oldest first. Nothing here is visible to customers." />
      <ErrorBox message={actions.error ?? list.error ?? config.error} />
      {(list.loading && !list.data) || !config.data ? <Spinner /> : !rows.length ? <Card><Empty title="Nothing to review">New submissions appear here and in your notifications.</Empty></Card> : <div className="space-y-4">{rows.map((p) => <ApprovalCard key={p.id} p={p} config={config.data!} actions={<actions.Buttons p={p} />} />)}</div>}
      {actions.dialogs}
    </div>
  );
}
function ApprovalCard({ p, config, actions }: { p: Row; config: Config; actions: React.ReactNode }) {
  const preview = usePromoPreview(p, config.settings.label);
  const conf = config.placements.find((x) => x.id === p.placements[0])!;
  return (
    <Card title={p.title} actions={<StatusBadge status={p.status} />}>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>{preview ? <PromoPreview p={preview} placement={conf.id} template={conf.template === 'HERO_FULL' ? 'HALF_CARDS' : conf.template} /> : <p className="text-sm text-slate-600">The product or supplier is no longer available.</p>}</div>
        <div className="space-y-4">
          <KeyValue items={[['Advertiser', p.advertiserName], ['Type', PROMO_TYPE_LABELS[p.type]], ['Placements', p.placements.map((x) => PLACEMENT_INFO[x].label).join(', ')], ['Runs', `${dateTime(p.startAt)} – ${dateTime(p.endAt)}`], ['Destination', <span className="break-all">{p.linkUrl || preview?.linkUrl}</span>], ['Contact', [p.contactName, p.contactPhone, p.contactEmail].filter(Boolean).join(' · ') || '—'], ['Budget', p.budget ? money(p.budget) : '—'], ['Submitted', dateTime(p.submittedAt)]]} />
          {p.reviewNote && <Notice tone="amber">Earlier note: {p.reviewNote}</Notice>}
          {p.payment.status === 'UNPAID' && <Notice tone="amber">{money(p.payment.amount)} is due before this can be approved.</Notice>}
          {actions}
        </div>
      </div>
    </Card>
  );
}

// ── Create / edit ───────────────────────────────────────
export function PromotionEditor() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const act = useAction();
  const config = useApi<Config>('/admin/promo-settings');
  const cur = useApi<PromotionView>(id ? `/admin/promotions/${id}` : null);
  const [d, setD] = useState<PromoDraft | null>(id ? null : emptyPromo((Object.keys(PROMO_TYPE_LABELS) as PromoType[]).find((t) => t === sp.get('type')) ?? 'BANNER'));
  useEffect(() => { if (cur.data) setD(cur.data); }, [cur.data]);
  if (cur.error || config.error) return <ErrorBox message={cur.error ?? config.error} />;
  if (!d || !config.data) return <Spinner />;
  const state = cur.data?.state;
  const approvable = !id || (cur.data!.source === 'ADMIN' && (state === 'DRAFT' || state === 'REJECTED'));
  const save = async (approve: boolean) => {
    const ok = await act.run(async () => {
      const saved = id ? await api.put<PromotionView>(`/admin/promotions/${id}`, { ...toPayload(d), updatedAt: cur.data!.updatedAt }) : await api.post<PromotionView>('/admin/promotions', toPayload(d));
      if (approve) {
        try { await api.post(`/admin/promotions/${saved.id}/approve`, { updatedAt: saved.updatedAt }); } catch (e) { toast(`Saved, but not approved: ${(e as Error).message}`, 'error'); nav(`/admin/promotions/${saved.id}`, { replace: true }); cur.reload(); return null; }
      }
      return saved;
    });
    if (ok) { toast(approve ? 'Advertisement approved' : 'Advertisement saved'); nav('/admin/promotions'); }
  };
  return (
    <div>
      <PageHeader back="/admin/promotions" title={id ? 'Edit advertisement' : 'New advertisement'} subtitle={cur.data && <>Status: <StatusBadge status={cur.data.status} /></>} />
      {(state === 'APPROVED' || state === 'PAUSED') && <div className="mb-4"><Notice tone="amber">This advertisement is already approved. Your changes take effect when you save.</Notice></div>}
      <PromoForm mode="ADMIN" value={d} onChange={(p) => setD((x) => x && { ...x, ...p })} errors={act.fieldErrors} placements={config.data.placements} settings={config.data.settings} footer={<>
        <ErrorBox message={act.error} />
        <div className="flex flex-wrap gap-2">{approvable && <Button busy={act.busy} onClick={() => save(true)}>Save and approve</Button>}<Button variant={approvable ? 'secondary' : 'primary'} busy={act.busy} onClick={() => save(false)}>{approvable ? 'Save as draft' : 'Save changes'}</Button></div>
      </>} />
    </div>
  );
}

// ── Analytics ───────────────────────────────────────────
interface Counts extends PromoCounts { ctr: number }
interface Analytics {
  days: number; totals: Counts & { ads: number; active: number; pending: number; scheduled: number };
  byAd: (Counts & { id: string; title: string; advertiser: string; type: PromoType; status: string; startAt: string; endAt: string })[];
  byPlacement: (Counts & { id: string; label: string; live: number })[]; byAdvertiser: (Counts & { name: string; ads: number })[]; byDay: (Counts & { day: string })[];
}
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
/** One measure per chart: views and clicks have very different sizes, so they never share an axis. */
function DayBars({ title, data }: { title: string; data: { day: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const at = hover === null ? null : data[hover];
  return (
    <Card title={title} actions={<span className="text-xs text-slate-600">{at ? <><b className="text-navy-900">{num(at.value)}</b> on {dayLabel(at.day)}</> : `Highest day: ${num(Math.max(...data.map((d) => d.value)))}`}</span>}>
      <div className="flex h-36 items-stretch gap-0.5 border-b border-slate-300" onMouseLeave={() => setHover(null)} role="img" aria-label={`${title}. ${data.filter((d) => d.value).map((d) => `${dayLabel(d.day)}: ${d.value}`).join(', ') || 'No data'}`}>
        {data.map((d, i) => <div key={d.day} onMouseEnter={() => setHover(i)} className="flex min-w-0 flex-1 items-end justify-center"><div className="w-full max-w-6 rounded-t" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0, backgroundColor: hover === i ? '#173B65' : '#2878B5' }} /></div>)}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-600"><span>{dayLabel(data[0].day)}</span><span>{dayLabel(data[data.length - 1].day)}</span></div>
    </Card>
  );
}
export function PromoAnalytics() {
  const [days, setDays] = useState(30);
  const { data: a, error, reload } = useApi<Analytics>(`/admin/promo-analytics?days=${days}`);
  const cells = (c: Counts) => <><td className="text-right">{num(c.impressions)}</td><td className="text-right">{num(c.clicks)}</td><td className="text-right">{c.ctr}%</td></>;
  const heads = <><th className="text-right">Views</th><th className="text-right">Clicks</th><th className="text-right">CTR</th></>;
  return (
    <div>
      <PageHeader title="Advertising Analytics" subtitle="A view counts once per visitor, advertisement, placement and day (Nepal time), after one second on screen. Staff, advertisers' own visits and known bots are left out." actions={<Select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((n) => <option key={n} value={n}>Last {n} days</option>)}</Select>} />
      <ErrorBox message={error} onRetry={reload} />
      {!a ? !error && <Spinner /> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Stat label="Advertisements" value={num(a.totals.ads)} hint={`${a.totals.scheduled} scheduled`} icon={<Megaphone className="h-5 w-5" />} />
            <Stat label="Active" value={num(a.totals.active)} />
            <Stat label="Pending approval" value={num(a.totals.pending)} icon={<Timer className="h-5 w-5" />} />
            <Stat label="Views" value={num(a.totals.impressions)} hint={`Last ${a.days} days`} icon={<Eye className="h-5 w-5" />} />
            <Stat label="Clicks" value={num(a.totals.clicks)} hint={`Last ${a.days} days`} icon={<MousePointerClick className="h-5 w-5" />} />
            <Stat label="Click-through rate" value={`${a.totals.ctr}%`} hint="Clicks ÷ views" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2"><DayBars title="Views per day" data={a.byDay.map((d) => ({ day: d.day, value: d.impressions }))} /><DayBars title="Clicks per day" data={a.byDay.map((d) => ({ day: d.day, value: d.clicks }))} /></div>
          <Card title="By advertisement">{a.byAd.length ? <div className="overflow-x-auto"><table className="table-base min-w-[720px]"><thead><tr><th>Advertisement</th><th>Starts</th><th>Expires</th><th>Status</th>{heads}</tr></thead><tbody>{a.byAd.map((x) => <tr key={x.id}><td><b className="text-navy-900">{x.title}</b><p className="text-xs text-slate-600">{x.advertiser} · {PROMO_TYPE_LABELS[x.type]}</p></td><td>{date(x.startAt)}</td><td>{date(x.endAt)}</td><td><StatusBadge status={x.status} /></td>{cells(x)}</tr>)}</tbody></table></div> : <Empty title="No advertisements yet" />}</Card>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="By placement"><div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Placement</th><th className="text-right">Live</th>{heads}</tr></thead><tbody>{a.byPlacement.map((x) => <tr key={x.id}><td>{x.label}</td><td className="text-right">{x.live}</td>{cells(x)}</tr>)}</tbody></table></div></Card>
            <Card title="By advertiser">{a.byAdvertiser.length ? <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Advertiser</th><th className="text-right">Ads</th>{heads}</tr></thead><tbody>{a.byAdvertiser.map((x) => <tr key={x.name}><td>{x.name}</td><td className="text-right">{x.ads}</td>{cells(x)}</tr>)}</tbody></table></div> : <Empty title="No advertisers yet" />}</Card>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Settings ────────────────────────────────────────────
export function PromoSettingsPage() {
  const { data, error, reload } = useApi<Config>('/admin/promo-settings');
  const [s, setS] = useState<PromoSettings | null>(null);
  const act = useAction();
  const toast = useToast();
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  if (!data || !s) return error ? <ErrorBox message={error} onRetry={reload} /> : <Spinner />;
  const set = (p: Partial<PromoSettings>) => setS({ ...s, ...p });
  return (
    <div className="max-w-5xl">
      <PageHeader title="Advertising Settings" subtitle="Rules for seller advertising and for each place on the site." />
      <Card title="General">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={s.sellerAdsEnabled} onChange={(e) => set({ sellerAdsEnabled: e.target.checked })} />Sellers can submit advertisements (always reviewed before they are shown)</label>
          <Field label="Longest campaign for sellers (days)" error={act.fieldErrors.maxDays}><NumberInput value={s.maxDays} onValueChange={(maxDays) => set({ maxDays })} /></Field>
          <Field label="Label shown to customers"><Select value={s.label} onChange={(e) => set({ label: e.target.value as PromoSettings['label'] })}>{PROMO_LABELS.map((l) => <option key={l}>{l}</option>)}</Select></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={s.paymentRequired} onChange={(e) => set({ paymentRequired: e.target.checked })} />Seller campaigns must be paid before approval</label>
          {s.paymentRequired && <Field label="How sellers pay" className="sm:col-span-2" error={act.fieldErrors.paymentInstructions} hint="Shown to sellers with the calculated amount"><Textarea rows={3} maxLength={1000} value={s.paymentInstructions} onChange={(e) => set({ paymentInstructions: e.target.value })} /></Field>}
        </div>
        <p className="mt-3 text-xs text-slate-600">Online payment is not connected for advertising. The cost is each placement's daily rate × days (a rate of 0 is free and needs no payment), sellers pay outside the system, and staff record the payment after it arrives.</p>
        <div className="mt-4 space-y-3"><ErrorBox message={act.error} /><Button busy={act.busy} onClick={async () => { if (await act.run(() => api.put('/admin/promo-settings', s))) { toast('Settings saved'); reload(); } }}>Save settings</Button></div>
      </Card>
      <h2 className="mt-8 mb-3 text-lg font-bold text-navy-900">Placements</h2>
      <div className="space-y-3">{data.placements.map((p) => <PlacementRow key={p.id} value={p} rates={s.paymentRequired} />)}</div>
    </div>
  );
}
function PlacementRow({ value, rates }: { value: PlacementConfig; rates: boolean }) {
  const [p, setP] = useState(value);
  const [saved, setSaved] = useState(value);
  const act = useAction();
  const toast = useToast();
  const info = PLACEMENT_INFO[p.id];
  const set = (x: Partial<PlacementConfig>) => setP({ ...p, ...x });
  const { id, ...body } = p;
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-56 flex-1"><p className="font-semibold text-navy-900">{info.label}</p><p className="text-xs text-slate-600">{info.types.map((t) => PROMO_TYPE_LABELS[t]).join(', ')}</p></div>
        <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={p.enabled} onChange={(e) => set({ enabled: e.target.checked })} />On</label>
        <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" checked={p.sellerAllowed} onChange={(e) => set({ sellerAllowed: e.target.checked })} />Open to sellers</label>
        <Field label="Most at once" className="w-28" error={act.fieldErrors.maxAds}><NumberInput value={p.maxAds} onValueChange={(maxAds) => set({ maxAds })} /></Field>
        {info.types.includes('BANNER') && id !== 'HOME_HERO' && id !== 'HOME_SIDEBAR' && <Field label="Template" className="w-52"><Select value={p.template} onChange={(e) => set({ template: e.target.value as PlacementConfig['template'] })}>{TEMPLATES.map((t) => <option key={t} value={t}>{TEMPLATE_LABELS[t]}</option>)}</Select></Field>}
        {rates && <Field label="NPR per day" className="w-28" error={act.fieldErrors.dailyRate}><NumberInput value={p.dailyRate} onValueChange={(dailyRate) => set({ dailyRate })} /></Field>}
        <Button size="sm" variant="secondary" className="mb-1" busy={act.busy} disabled={JSON.stringify(p) === JSON.stringify(saved)} onClick={async () => { if (await act.run(() => api.put(`/admin/promo-placements/${id}`, body))) { setSaved(p); toast(`${info.label} saved`); } }}>Save</Button>
      </div>
      <ErrorBox message={act.error} />
    </div>
  );
}
