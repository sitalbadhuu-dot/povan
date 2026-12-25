// Admin → Advertisement & Campaign Manager: list, create, edit, schedule, preview, enable/disable and delete popup campaigns.
// Every action is checked again on the server (permission campaign:manage).
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Eye, ImagePlus, Megaphone, Plus } from 'lucide-react';
import { api, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, dateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Notice, NumberInput, PageHeader, Select, StatusBadge, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { CampaignPopup } from '../../components/campaignPopup';
import { CAMPAIGN_IMAGE_MAX_BYTES, CAMPAIGN_IMAGE_TYPES, DURATION_PRESETS, MAX_DELAY, MAX_DURATION, MIN_DURATION, isSafeCampaignLink } from '@shared/campaigns';
import type { Campaign, CampaignClickTarget, CampaignDevice, CampaignFrequency, CampaignStatus } from '@shared/types';

type Row = Campaign & { status: CampaignStatus; imageUrl: string };

const FREQUENCY_LABEL: Record<CampaignFrequency, string> = {
  EVERY_VISIT: 'Every visit',
  ONCE_PER_SESSION: 'Once per browser session',
  ONCE_PER_DAY: 'Once per day',
  ONCE_PER_VISITOR: 'Once per visitor (ever)',
};
const DEVICE_LABEL: Record<CampaignDevice, string> = { ALL: 'Desktop and mobile', DESKTOP: 'Desktop and tablet only', MOBILE: 'Mobile only' };
const durationText = (s: number | null) => (s == null ? 'Until closed' : `${s} s`);

export function AdminCampaigns() {
  const list = useApi<Row[]>('/admin/campaigns');
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const act = useAction();
  const [preview, setPreview] = useState<Row | null>(null);

  const run = async (fn: () => Promise<unknown>, done: string) => { if (await act.run(fn)) { toast(done); list.reload(); } };
  const remove = async (c: Row) => {
    if (!(await confirm({ title: 'Delete campaign?', body: <>“{c.name}” will be removed permanently and will stop showing to visitors. This cannot be undone. The banner image stays in storage.</>, confirmLabel: 'Delete campaign', danger: true }))) return;
    await run(() => api.delete(`/admin/campaigns/${c.id}`), 'Campaign deleted');
  };
  const live = (list.data ?? []).filter((c) => c.status === 'ACTIVE');

  return (
    <div>
      <PageHeader title="Advertisement & Campaign Manager" subtitle="Popup campaigns shown to visitors on the storefront. One popup at most per page load: the live campaign with the highest priority that fits the visitor's device and frequency." actions={<Link to="/admin/campaigns/new"><Button><Plus className="h-4 w-4" />New campaign</Button></Link>} />
      <ErrorBox message={act.error} />
      {live.length > 1 && <div className="mb-4"><Notice tone="amber">{live.length} campaigns are live. Visitors see the one with the highest priority first; use “Run only this” to keep a single campaign running.</Notice></div>}
      {list.loading && !list.data ? <Skeleton as="tableCard" /> : list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : !list.data?.length ? (
        <Card><Empty title="No campaigns yet" icon={<Megaphone className="h-6 w-6" />}>Create a campaign to show a promotional popup to visitors.</Empty></Card>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr><th className="p-3">Banner</th><th className="p-3">Campaign</th><th className="p-3">Destination</th><th className="p-3">Duration</th><th className="p-3">Start</th><th className="p-3">End</th><th className="p-3">Status</th><th className="p-3">Created</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.data.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="p-3"><img src={c.imageUrl} alt="" className="h-12 w-20 rounded border border-slate-200 bg-slate-100 object-contain" /></td>
                  <td className="p-3"><p className="font-semibold text-navy-900">{c.name}</p><p className="text-xs text-slate-500">Priority {c.priority} · {FREQUENCY_LABEL[c.frequency]} · {DEVICE_LABEL[c.devices]}</p></td>
                  <td className="max-w-[14rem] p-3"><a href={c.linkUrl} target="_blank" rel="noopener noreferrer" className="break-all text-brand-700 hover:underline">{c.linkUrl}</a></td>
                  <td className="p-3 whitespace-nowrap">{durationText(c.durationSeconds)}{c.delaySeconds ? <p className="text-xs text-slate-500">after {c.delaySeconds} s</p> : null}</td>
                  <td className="p-3 whitespace-nowrap">{c.startAt ? dateTime(c.startAt) : '—'}</td>
                  <td className="p-3 whitespace-nowrap">{c.endAt ? dateTime(c.endAt) : '—'}</td>
                  <td className="p-3"><StatusBadge status={c.status} /></td>
                  <td className="p-3 whitespace-nowrap">{date(c.createdAt)}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setPreview(c)}><Eye className="h-3 w-3" />Preview</Button>
                      <Link to={`/admin/campaigns/${c.id}`}><Button size="sm" variant="secondary">Edit</Button></Link>
                      <Button size="sm" variant="secondary" busy={act.busy} onClick={() => run(() => api.post(`/admin/campaigns/${c.id}/enabled`, { enabled: !c.enabled }), c.enabled ? 'Campaign disabled' : 'Campaign enabled')}>{c.enabled ? 'Disable' : 'Enable'}</Button>
                      {c.status !== 'EXPIRED' && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => run(() => api.post(`/admin/campaigns/${c.id}/activate-only`), 'Only this campaign is enabled now')}>Run only this</Button>}
                      <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => remove(c)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {preview && <CampaignPopup preview campaign={preview} onClose={() => setPreview(null)} />}
      {dialog}
    </div>
  );
}

type DurationChoice = '5' | '10' | '15' | '20' | 'CUSTOM' | 'MANUAL';
const blank = {
  name: '', description: '', imageFileId: '', imageUrl: '', linkUrl: '', openInNewTab: false, clickTarget: 'IMAGE_AND_BUTTON' as CampaignClickTarget, ctaText: 'Shop Now',
  enabled: true, durationChoice: '10' as DurationChoice, customSeconds: 30, frequency: 'ONCE_PER_SESSION' as CampaignFrequency, showImmediately: true, delaySeconds: 3,
  startAt: '', endAt: '', devices: 'ALL' as CampaignDevice, priority: 10,
};

export function CampaignForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const existing = useApi<Row>(id ? `/admin/campaigns/${id}` : null);
  const nav = useNavigate();
  const toast = useToast();
  const act = useAction();
  const upload = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState(blank);
  const [preview, setPreview] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const fe = act.fieldErrors;

  useEffect(() => {
    const c = existing.data;
    if (!c) return;
    const preset = c.durationSeconds != null && (DURATION_PRESETS as readonly number[]).includes(c.durationSeconds);
    setF({
      name: c.name, description: c.description ?? '', imageFileId: c.imageFileId, imageUrl: c.imageUrl, linkUrl: c.linkUrl, openInNewTab: c.openInNewTab, clickTarget: c.clickTarget, ctaText: c.ctaText ?? '',
      enabled: c.enabled, durationChoice: c.durationSeconds == null ? 'MANUAL' : preset ? (String(c.durationSeconds) as DurationChoice) : 'CUSTOM', customSeconds: c.durationSeconds ?? 30,
      frequency: c.frequency, showImmediately: !c.delaySeconds, delaySeconds: c.delaySeconds || 3, startAt: c.startAt ?? '', endAt: c.endAt ?? '', devices: c.devices, priority: c.priority,
    });
  }, [existing.data]);

  const durationSeconds = f.durationChoice === 'MANUAL' ? null : f.durationChoice === 'CUSTOM' ? f.customSeconds : Number(f.durationChoice);
  const linkProblem = f.linkUrl.trim() && !isSafeCampaignLink(f.linkUrl) ? 'Use an https:// address or an internal path starting with /' : undefined;

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    if (!CAMPAIGN_IMAGE_TYPES.includes(file.type)) { upload.setError('Choose a PNG, JPEG or WEBP image.'); return; }
    if (file.size > CAMPAIGN_IMAGE_MAX_BYTES) { upload.setError(`The image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${CAMPAIGN_IMAGE_MAX_BYTES / 1024 / 1024} MB.`); return; }
    const up = await upload.run(() => uploadFile(file, 'PUBLIC'));
    if (up) setF((x) => ({ ...x, imageFileId: up.id, imageUrl: `/api/files/${up.id}` }));
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    const body = {
      name: f.name, description: f.description, imageFileId: f.imageFileId, linkUrl: f.linkUrl, openInNewTab: f.openInNewTab, clickTarget: f.clickTarget, ctaText: f.ctaText,
      enabled: f.enabled, durationSeconds, frequency: f.frequency, delaySeconds: f.showImmediately ? 0 : f.delaySeconds, startAt: f.startAt, endAt: f.endAt, devices: f.devices, priority: f.priority,
    };
    const r = await act.run(() => (editing ? api.put<Row>(`/admin/campaigns/${id}`, body) : api.post<Row>('/admin/campaigns', body)));
    if (r) { toast(editing ? 'Campaign updated' : 'Campaign created'); nav('/admin/campaigns'); }
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (editing && existing.loading) return <Skeleton as="formPage" />;
  if (editing && existing.error) return <ErrorBox message={existing.error} />;
  const canPreview = Boolean(f.imageUrl && f.name.trim());

  return (
    <div className="max-w-4xl">
      <PageHeader title={editing ? 'Edit campaign' : 'New campaign'} subtitle="Shown as a popup on storefront pages (not on checkout, payment or sign-in pages)." back="/admin/campaigns" />
      <ErrorBox message={act.error} />
      <div className="mt-4 space-y-6">
        <Card title="Banner and content">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <p className="mb-1 text-sm font-medium text-slate-700">Banner image</p>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex h-28 w-48 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
                  {f.imageUrl ? <img src={f.imageUrl} alt="Banner preview" className="max-h-full max-w-full object-contain" /> : <ImagePlus className="h-8 w-8 text-slate-300" />}
                </div>
                <div className="space-y-1 text-sm">
                  <input ref={fileRef} type="file" accept={CAMPAIGN_IMAGE_TYPES.join(',')} className="hidden" onChange={(e) => pickImage(e.target.files?.[0])} />
                  <Button variant="secondary" busy={upload.busy} onClick={() => fileRef.current?.click()}>{f.imageFileId ? 'Replace image' : 'Upload image'}</Button>
                  <p className="text-xs text-slate-500">PNG, JPEG or WEBP, up to {CAMPAIGN_IMAGE_MAX_BYTES / 1024 / 1024} MB. Shown whole, without cropping; a wide banner (about 16:9 or 2:1) works best.</p>
                  <ErrorBox message={upload.error ?? (fe.imageFileId?.[0] ?? null)} />
                </div>
              </div>
            </div>
            <Field label="Campaign title" error={fe.name} className="md:col-span-2"><Input value={f.name} maxLength={120} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Dashain mega sale" /></Field>
            <Field label="Short description (optional)" error={fe.description} className="md:col-span-2"><Textarea rows={2} maxLength={300} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="e.g. Up to 30% off laptops and printers until Sunday." /></Field>
          </div>
        </Card>

        <Card title="Link and button">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Destination link" error={fe.linkUrl ?? linkProblem} hint="An internal page such as /shop?onSale=1, or a full https:// address." className="md:col-span-2"><Input value={f.linkUrl} maxLength={500} onChange={(e) => set('linkUrl', e.target.value)} placeholder="/shop?onSale=1" /></Field>
            <Field label="What opens the link" error={fe.clickTarget}>
              <Select value={f.clickTarget} onChange={(e) => set('clickTarget', e.target.value as CampaignClickTarget)}>
                <option value="IMAGE_AND_BUTTON">Banner image and button</option><option value="IMAGE">Banner image only</option><option value="BUTTON">Button only</option>
              </Select>
            </Field>
            <Field label="Button text" error={fe.ctaText} hint={f.clickTarget === 'IMAGE' ? 'No button is shown when only the image opens the link.' : 'Leave empty for no button.'}><Input value={f.ctaText} maxLength={40} disabled={f.clickTarget === 'IMAGE'} onChange={(e) => set('ctaText', e.target.value)} placeholder="Shop Now" /></Field>
            <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={f.openInNewTab} onChange={(e) => set('openInNewTab', e.target.checked)} />Open the link in a new tab</label>
          </div>
        </Card>

        <Card title="Display settings">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="How long it stays open" error={fe.durationSeconds}>
              <Select value={f.durationChoice} onChange={(e) => set('durationChoice', e.target.value as DurationChoice)}>
                {DURATION_PRESETS.map((s) => <option key={s} value={String(s)}>{s} seconds</option>)}
                <option value="CUSTOM">Custom…</option><option value="MANUAL">Until the visitor closes it</option>
              </Select>
            </Field>
            {f.durationChoice === 'CUSTOM'
              ? <Field label={`Custom duration (${MIN_DURATION}–${MAX_DURATION} seconds)`} error={fe.durationSeconds}><NumberInput value={f.customSeconds} onValueChange={(n) => set('customSeconds', n)} /></Field>
              : <p className="self-end pb-2 text-xs text-slate-500">{f.durationChoice === 'MANUAL' ? 'The popup never closes by itself.' : 'The popup closes itself after this time; visitors can close it earlier.'}</p>}
            <Field label="How often a visitor sees it" error={fe.frequency}>
              <Select value={f.frequency} onChange={(e) => set('frequency', e.target.value as CampaignFrequency)}>
                {(Object.keys(FREQUENCY_LABEL) as CampaignFrequency[]).map((k) => <option key={k} value={k}>{FREQUENCY_LABEL[k]}</option>)}
              </Select>
            </Field>
            <Field label="Devices" error={fe.devices}>
              <Select value={f.devices} onChange={(e) => set('devices', e.target.value as CampaignDevice)}>
                {(Object.keys(DEVICE_LABEL) as CampaignDevice[]).map((k) => <option key={k} value={k}>{DEVICE_LABEL[k]}</option>)}
              </Select>
            </Field>
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">When it appears</p>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="when" checked={f.showImmediately} onChange={() => set('showImmediately', true)} />As soon as the page loads</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="when" checked={!f.showImmediately} onChange={() => set('showImmediately', false)} />After a delay</label>
            </div>
            {!f.showImmediately ? <Field label={`Delay (1–${MAX_DELAY} seconds)`} error={fe.delaySeconds}><NumberInput value={f.delaySeconds} onValueChange={(n) => set('delaySeconds', n)} /></Field> : <div />}
            <Field label="Start (optional)" error={fe.startAt} hint="Leave empty to start straight away."><Input type="datetime-local" value={toLocalInput(f.startAt)} onChange={(e) => set('startAt', fromLocalInput(e.target.value))} /></Field>
            <Field label="End (optional)" error={fe.endAt} hint="Leave empty to run until disabled."><Input type="datetime-local" value={toLocalInput(f.endAt)} onChange={(e) => set('endAt', fromLocalInput(e.target.value))} /></Field>
            <Field label="Priority (1–100)" error={fe.priority} hint="When several campaigns are live, the highest priority is shown."><NumberInput value={f.priority} onValueChange={(n) => set('priority', n)} /></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => set('enabled', e.target.checked)} />Enabled (shows when inside its schedule)</label>
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {!canPreview && <span className="text-xs text-slate-500">Add a title and banner to preview.</span>}
          <Button variant="secondary" disabled={!canPreview} onClick={() => setPreview(true)}><Eye className="h-4 w-4" />Preview</Button>
          <Link to="/admin/campaigns"><Button variant="ghost">Cancel</Button></Link>
          <Button busy={act.busy} disabled={upload.busy} onClick={save}>{editing ? 'Save changes' : 'Create campaign'}</Button>
        </div>
        {f.enabled && f.startAt && Date.parse(f.startAt) > Date.now() && <p className="text-right text-xs text-slate-500"><Badge color="blue">Scheduled</Badge> Starts {dateTime(f.startAt)}.</p>}
      </div>
      {preview && canPreview && (
        <CampaignPopup preview onClose={() => setPreview(false)} campaign={{ name: f.name, description: f.description || undefined, imageUrl: f.imageUrl, linkUrl: f.linkUrl || '/', openInNewTab: f.openInNewTab, clickTarget: f.clickTarget, ctaText: f.clickTarget === 'IMAGE' ? undefined : f.ctaText || undefined, durationSeconds }} />
      )}
    </div>
  );
}
