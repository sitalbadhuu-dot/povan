// Vendor → Advertising: a seller's own advertisements. Every one is reviewed by an administrator before customers see it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Megaphone, MousePointerClick, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Notice, PageHeader, Stat, StatusBadge, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { emptyPromo, ImagePick, PromoForm, toPayload, type PromoDraft } from '../../components/promoForms';
import { ctr, PLACEMENT_INFO, PROMO_TYPE_LABELS, type PlacementConfig, type PromoSettings, type PromotionView } from '@shared/promotions';

interface Mine { items: PromotionView[]; settings: PromoSettings; placements: PlacementConfig[]; products: { id: string; name: string }[]; vendor: { id: string; businessName: string; description: string; logoFileId: string } }

export default function VendorAdvertising() {
  const { data, error, loading, reload } = useApi<Mine>('/promotions/mine');
  const [edit, setEdit] = useState<{ id?: string; live: boolean; value: PromoDraft } | null>(null);
  const [past, setPast] = useState(false);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  if (loading && !data) return <Skeleton as="page" />;
  if (!data) return <div><PageHeader title="Advertising" /><ErrorBox message={error} onRetry={reload} /><p className="mt-3 text-sm text-slate-600">See your verification status in <Link to="/vendor/profile" className="font-semibold text-brand-700">Business profile</Link>.</p></div>;
  const { settings, vendor } = data;
  const run = async (fn: () => Promise<unknown>, done: string) => { const ok = await act.run(async () => { await fn(); return true; }); if (ok) toast(done); reload(); return ok; };

  if (edit) {
    const save = async (submit: boolean) => {
      const ok = await act.run(async () => {
        const body = toPayload(edit.value);
        const saved = edit.id ? await api.put<PromotionView>(`/promotions/mine/${edit.id}`, body) : await api.post<PromotionView>('/promotions/mine', body);
        // If only submitting fails, the next attempt must update this draft rather than create a second one.
        setEdit({ id: saved.id, live: false, value: saved });
        if (submit) await api.post(`/promotions/mine/${saved.id}/submit`, { updatedAt: saved.updatedAt });
        return true;
      });
      if (ok) { toast(submit ? 'Sent for approval' : 'Draft saved'); setEdit(null); reload(); }
    };
    return (
      <div>
        <PageHeader title={edit.id ? 'Edit advertisement' : 'New advertisement'} actions={<Button variant="secondary" onClick={() => { setEdit(null); reload(); }}>Cancel</Button>} />
        {edit.live && <div className="mb-4"><Notice tone="amber">Saving takes this advertisement off the site until an administrator approves the new version.</Notice></div>}
        <PromoForm mode="SELLER" value={edit.value} onChange={(p) => setEdit((e) => e && { ...e, value: { ...e.value, ...p } })} errors={act.fieldErrors} placements={data.placements} settings={settings} products={data.products} footer={<>
          <ErrorBox message={act.error} />
          <div className="flex flex-wrap gap-2"><Button busy={act.busy} onClick={() => save(true)}>Submit for approval</Button><Button variant="secondary" busy={act.busy} onClick={() => save(false)}>Save draft</Button></div>
        </>} />
      </div>
    );
  }
  const current = data.items.filter((p) => !p.archivedAt && p.status !== 'EXPIRED');
  const history = data.items.filter((p) => p.archivedAt || p.status === 'EXPIRED');
  const total = data.items.reduce((t, p) => ({ impressions: t.impressions + p.stats.impressions, clicks: t.clicks + p.stats.clicks }), { impressions: 0, clicks: 0 });
  const rows = past ? history : current;
  const create = () => { act.setError(null); setEdit({ live: false, value: { ...emptyPromo(data.products.length ? 'PRODUCT' : 'SUPPLIER'), advertiserName: vendor.businessName, vendorId: vendor.id, logoFileId: vendor.logoFileId, description: vendor.description.slice(0, 300) } }); };
  return (
    <div>
      <PageHeader title="Advertising" subtitle="Promote your products or your business. An administrator reviews every advertisement first." actions={<Button disabled={!settings.sellerAdsEnabled} onClick={create}><Plus className="h-4 w-4" />New advertisement</Button>} />
      {!settings.sellerAdsEnabled && <div className="mb-4"><Notice tone="amber">New seller advertisements are switched off at the moment. Your existing ones keep running.</Notice></div>}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Live now" value={data.items.filter((p) => !p.archivedAt && p.status === 'ACTIVE').length} icon={<Megaphone className="h-5 w-5" />} />
        <Stat label="Views" value={total.impressions.toLocaleString('en-IN')} icon={<Eye className="h-5 w-5" />} />
        <Stat label="Clicks" value={total.clicks.toLocaleString('en-IN')} icon={<MousePointerClick className="h-5 w-5" />} />
        <Stat label="Click-through rate" value={`${ctr(total)}%`} hint="Clicks ÷ views" />
      </div>
      <ErrorBox message={act.error} />
      <div className="my-4 flex gap-2"><Button size="sm" variant={past ? 'secondary' : 'primary'} onClick={() => setPast(false)}>Current ({current.length})</Button><Button size="sm" variant={past ? 'primary' : 'secondary'} onClick={() => setPast(true)}>History ({history.length})</Button></div>
      {!rows.length ? <Card><Empty title={past ? 'No past campaigns' : 'No advertisements yet'}>{past ? 'Expired and removed campaigns are kept here with their numbers.' : 'Create one to reach more customers.'}</Empty></Card> : (
        <ul className="space-y-3">{rows.map((p) => {
          const expired = p.status === 'EXPIRED';
          return (
            <li key={p.id} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1"><p className="font-semibold break-words text-navy-900">{p.title}</p><p className="text-sm text-slate-600">{PROMO_TYPE_LABELS[p.type]}{p.subject && `: ${p.subject}`}</p><p className="text-xs text-slate-600">{p.placements.map((x) => PLACEMENT_INFO[x].label).join(', ')}</p><p className="text-xs text-slate-600">{date(p.startAt)} – {date(p.endAt)}</p></div>
                <div className="text-right">{p.archivedAt ? <Badge>Removed</Badge> : <StatusBadge status={p.status} />}<p className="mt-1 text-sm text-slate-700">{p.stats.impressions.toLocaleString('en-IN')} views · {p.stats.clicks.toLocaleString('en-IN')} clicks · {p.stats.ctr}%</p></div>
              </div>
              {p.reviewNote && !p.archivedAt && <div className="mt-3"><Notice tone="amber">Administrator's note: {p.reviewNote}</Notice></div>}
              {p.payment.status === 'UNPAID' && !p.archivedAt && <div className="mt-3"><Notice tone="amber">{money(p.payment.amount)} to pay. {settings.paymentInstructions}</Notice></div>}
              {p.payment.status === 'PAID' && <p className="mt-2 text-xs text-slate-600">Payment of {money(p.payment.amount)} received (reference {p.payment.reference})</p>}
              {!p.archivedAt && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(p.state === 'DRAFT' || p.state === 'REJECTED') && !expired && <Button size="sm" busy={act.busy} onClick={() => run(() => api.post(`/promotions/mine/${p.id}/submit`), 'Sent for approval')}>Submit for approval</Button>}
                  {p.state === 'APPROVED' && !expired && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => run(() => api.post(`/promotions/mine/${p.id}/pause`), 'Advertisement paused')}>Pause</Button>}
                  {p.state === 'PAUSED' && !expired && (p.pausedBy === 'SELLER' ? <Button size="sm" variant="secondary" busy={act.busy} onClick={() => run(() => api.post(`/promotions/mine/${p.id}/resume`), 'Advertisement resumed')}>Resume</Button> : <span className="self-center text-xs text-slate-600">Paused by an administrator</span>)}
                  {settings.sellerAdsEnabled && <Button size="sm" variant="secondary" onClick={() => { act.setError(null); setEdit({ id: p.id, live: p.state === 'APPROVED' || p.state === 'PAUSED', value: p }); }}>Edit{expired && ' and run again'}</Button>}
                  <Button size="sm" variant="ghost" className="text-rose-700" onClick={async () => { if (await confirm({ title: 'Remove this advertisement?', body: `“${p.title}” stops showing at once.`, confirmLabel: 'Remove', danger: true })) run(() => api.delete(`/promotions/mine/${p.id}`), 'Advertisement removed'); }}>Remove</Button>
                </div>
              )}
            </li>
          );
        })}</ul>
      )}
      <Card title="Company logo" className="mt-6 max-w-sm"><ImagePick label="Logo" contain value={vendor.logoFileId} onChange={(fileId) => run(() => api.put('/promotions/mine/logo', { fileId }), fileId ? 'Logo saved' : 'Logo removed')} hint="Shown where your business is featured, and used for new supplier advertisements" /></Card>
      {dialog}
    </div>
  );
}
