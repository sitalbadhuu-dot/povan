// Admin → Marketplace Feature Management: switch construction marketplace modules and features on
// or off, set visibility, roles, dates and settings, see dependencies, and use the emergency stop.
// The page asks the server what a change would affect before saving; the server enforces it again.
import { useMemo, useState } from 'react';
import { AlertTriangle, History, Power, Settings2, ShieldAlert, ToggleLeft, ToggleRight } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { dateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, PageHeader, Select, Stat, Tabs, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import {
  AUDIENCE_LABELS, FEATURE_AUDIENCES, FEATURE_VISIBILITIES, VISIBILITY_LABELS,
  type FeatureAudience, type FeatureBlock, type FeatureDef, type FeatureFlag, type FeatureStatus, type FeatureVisibility,
} from '@shared/features';
import type { AuditLog } from '@shared/types';

export interface Row extends FeatureDef { requires: string[]; dependents: string[]; flag: FeatureFlag; stored: boolean; status: FeatureStatus }
export interface Overview { canManage: boolean; emergency: { active: boolean; flag: FeatureFlag }; features: Row[] }
interface Preview {
  critical: boolean; turningOff: boolean; needsConfirmation: boolean; needsReason: boolean;
  dependentsAffected: { key: string; label: string }[]; waitingFor: { key: string; label: string }[]; impact: { label: string; count: number }[];
}
type Draft = { enabled: boolean; visibility: FeatureVisibility; roles: FeatureAudience[]; activateAt: string; deactivateAt: string; config: { k: string; v: string }[] };

const BLOCK_TEXT: Record<FeatureBlock, string> = {
  DISABLED: 'Off', SCHEDULED: 'Scheduled', EXPIRED: 'Ended', DEPENDENCY: 'Waiting', EMERGENCY: 'Emergency stop', UNAVAILABLE: 'Unavailable',
};

function StatusPill({ row, labelOf }: { row: Row; labelOf: (k: string) => string }) {
  const s = row.status;
  if (s.active) return <Badge color="green">Active</Badge>;
  const text = BLOCK_TEXT[s.block ?? 'DISABLED'];
  const color = s.block === 'EMERGENCY' ? 'red' : s.block === 'DEPENDENCY' || s.block === 'SCHEDULED' ? 'amber' : 'gray';
  return <span className="inline-flex flex-col gap-0.5"><Badge color={color}>{text}</Badge>{s.block === 'DEPENDENCY' && s.blockedBy && <span className="text-xs text-slate-500">needs {labelOf(s.blockedBy)}</span>}</span>;
}

export const toDraft = (f: FeatureFlag): Draft => ({
  enabled: f.enabled, visibility: f.visibility, roles: f.roles, activateAt: toLocalInput(f.activateAt ?? undefined), deactivateAt: toLocalInput(f.deactivateAt ?? undefined),
  config: Object.entries(f.config ?? {}).map(([k, v]) => ({ k, v: String(v) })),
});
const configValue = (v: string): string | number | boolean => (v === 'true' ? true : v === 'false' ? false : v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v);
export const toBody = (d: Draft) => ({
  enabled: d.enabled, visibility: d.visibility, roles: d.roles,
  activateAt: d.activateAt ? fromLocalInput(d.activateAt) : null, deactivateAt: d.deactivateAt ? fromLocalInput(d.deactivateAt) : null,
  config: Object.fromEntries(d.config.filter((c) => c.k.trim()).map((c) => [c.k.trim(), configValue(c.v)])),
});

/** Preview → warn → save, shared with the Construction Management quick switches. */
export function useFeatureSave(onSaved: () => void, confirm: ReturnType<typeof useConfirm>['confirm'], act: ReturnType<typeof useAction>) {
  const toast = useToast();
  const save = async (row: { key: string; label: string }, body: ReturnType<typeof toBody>) => {
    const p = await act.run(() => api.post<Preview>(`/admin/features/${row.key}/preview`, body));
    if (!p) return false;
    let extra: { confirm?: boolean; reason?: string } = {};
    if (p.needsConfirmation) {
      const reason = await confirm({
        title: `Switch off “${row.label}”?`,
        danger: true,
        reason: p.needsReason,
        confirmLabel: 'Confirm change',
        body: (
          <div className="space-y-3">
            {p.critical && <Notice tone="amber">This is a financial or contractual feature. Give a reason; it is saved in the audit log.</Notice>}
            {p.dependentsAffected.length > 0 && <div><p className="font-semibold text-navy-900">These features will stop working too:</p><ul className="mt-1 list-disc pl-5">{p.dependentsAffected.map((d) => <li key={d.key}>{d.label}</li>)}</ul><p className="mt-1 text-xs">Their own switches stay as they are and they resume when this feature is switched back on.</p></div>}
            {p.impact.length > 0 && <div><p className="font-semibold text-navy-900">Live records:</p><ul className="mt-1 list-disc pl-5">{p.impact.map((i) => <li key={i.label}>{i.label}: {i.count}</li>)}</ul></div>}
            <p>No records are deleted. New submissions stop; admins can still view history.</p>
          </div>
        ),
      });
      if (!reason) return false;
      extra = { confirm: true, ...(p.needsReason ? { reason } : {}) };
    }
    const done = await act.run(() => api.put<{ preview: Preview }>(`/admin/features/${row.key}`, { ...body, ...extra }));
    if (!done) return false;
    if (done.preview.waitingFor.length) toast(`Saved. “${row.label}” stays inactive until ${done.preview.waitingFor.map((w) => w.label).join(', ')} ${done.preview.waitingFor.length > 1 ? 'are' : 'is'} switched on.`);
    else toast('Feature settings saved');
    onSaved();
    return true;
  };

  return { save };
}

export function AdminFeatures() {
  const { user } = useAuth();
  const data = useApi<Overview>('/admin/features');
  const [tab, setTab] = useState<'MODULE' | 'FEATURE' | 'HISTORY' | 'MANAGERS'>('MODULE');
  const [editing, setEditing] = useState<Row | null>(null);
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const act = useAction();
  const labels = useMemo(() => new Map((data.data?.features ?? []).map((f) => [f.key, f.label])), [data.data]);
  const labelOf = (k: string) => labels.get(k) ?? k;
  const isSuper = Boolean(user?.roles.includes('SUPER_ADMIN'));

  const { save } = useFeatureSave(data.reload, confirm, act);

  const toggle = (row: Row) => save(row, toBody({ ...toDraft(row.flag), enabled: !row.flag.enabled }));

  const emergency = async (active: boolean) => {
    const reason = await confirm(active
      ? { title: 'Activate the emergency stop?', danger: true, reason: true, confirmLabel: 'Stop construction marketplace', body: <>Every construction marketplace feature stops at once. Nothing is deleted, the ordinary shop and procurement keep working, and each feature returns to its previous setting when you resume.</> }
      : { title: 'Resume the construction marketplace?', confirmLabel: 'Resume', body: <>Features return to their saved settings.</> });
    if (!reason) return;
    if (await act.run(() => api.post('/admin/features/emergency', active ? { active, confirm: true, reason } : { active }))) { toast(active ? 'Emergency stop activated' : 'Construction marketplace resumed'); data.reload(); }
  };

  const switchAll = async (enabled: boolean) => {
    const impact = enabled ? [] : await act.run(() => api.get<Preview['impact']>('/admin/features/all/impact'));
    if (!impact) return;
    const reason = await confirm(enabled
      ? { title: 'Switch all features on?', confirmLabel: 'Switch all on', body: <>Every module and feature is switched on. Who can see each one and its dates stay as they are.</> }
      : { title: 'Switch all features off?', danger: true, reason: true, confirmLabel: 'Switch all off', body: (
        <div className="space-y-3">
          <p>Every module and feature is switched off. Nothing is deleted, and the ordinary shop and procurement keep working.</p>
          {impact.length > 0 && <div><p className="font-semibold text-navy-900">Live records:</p><ul className="mt-1 list-disc pl-5">{impact.map((i) => <li key={i.label}>{i.label}: {i.count}</li>)}</ul></div>}
          <p>To pause everything and get the same switches back later, use the emergency stop instead.</p>
        </div>
      ) });
    if (!reason) return;
    const r = await act.run(() => api.post<{ active: number; total: number }>('/admin/features/all', enabled ? { enabled } : { enabled, confirm: true, reason }));
    if (r) toast(!enabled ? 'All features switched off' : r.active === r.total ? 'All features switched on' : `Switched on. ${r.total - r.active} stay inactive because of their own settings.`);
    data.reload();
  };

  if (data.loading && !data.data) return <Skeleton as="page" />;
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />;
  const d = data.data;
  const rows = d.features.filter((f) => f.group === tab);
  const activeCount = d.features.filter((f) => f.status.active).length;
  const onCount = d.features.filter((f) => f.flag.enabled).length;
  const root = d.features.find((f) => f.key === 'construction')!;

  return (
    <div>
      <PageHeader title="Marketplace Feature Management" subtitle="Switch construction marketplace modules and features on or off. Settings are stored on the server and every change is audit-logged. The ordinary shop and procurement are not affected." />
      {dialog}
      <ErrorBox message={act.error} />
      {!d.canManage && <div className="mb-4"><Notice tone="amber">You can view these settings. Only a Super Admin, or an admin a Super Admin has made a feature manager, can change them.</Notice></div>}

      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <Stat label="Construction Marketplace" value={root.status.active ? 'Active' : 'Off'} hint={root.status.active ? 'Visible according to its settings' : 'Hidden everywhere'} icon={<Power className="h-5 w-5" />} />
        <Stat label="Active features" value={`${activeCount} / ${d.features.length}`} />
        <Card className={d.emergency.active ? 'border-red-300 bg-red-50' : ''}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-900"><ShieldAlert className="h-4 w-4 text-red-600" />Emergency stop</p>
              <p className="mt-1 text-xs text-slate-600">{d.emergency.active ? `Active since ${dateTime(d.emergency.flag.updatedAt)}${d.emergency.flag.reason ? `: ${d.emergency.flag.reason}` : ''}` : 'Not active'}</p>
            </div>
            {d.canManage && (d.emergency.active
              ? <Button size="sm" onClick={() => emergency(false)} busy={act.busy}>Resume</Button>
              : <Button size="sm" variant="danger" onClick={() => emergency(true)} busy={act.busy}>Stop all</Button>)}
          </div>
        </Card>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'MODULE', label: 'Main modules' },
        { id: 'FEATURE', label: 'Individual features' },
        { id: 'HISTORY', label: <span className="inline-flex items-center gap-1"><History className="h-4 w-4" />Change history</span> },
        ...(isSuper ? [{ id: 'MANAGERS' as const, label: 'Feature managers' }] : []),
      ]} />

      {(tab === 'MODULE' || tab === 'FEATURE') && d.canManage && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">Switch every main module and individual feature together.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={act.busy || onCount === d.features.length} onClick={() => switchAll(true)}><ToggleRight className="h-4 w-4" />Switch all on</Button>
            <Button size="sm" variant="secondary" disabled={act.busy || !onCount} onClick={() => switchAll(false)}><ToggleLeft className="h-4 w-4" />Switch all off</Button>
          </div>
        </div>
      )}
      {(tab === 'MODULE' || tab === 'FEATURE') && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr><th className="p-3">Feature</th><th className="p-3">Status</th><th className="p-3">Visibility</th><th className="p-3">Roles</th><th className="p-3">Schedule</th><th className="p-3">Depends on</th><th className="p-3 text-right">Switch</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.key} className="align-top">
                  <td className="max-w-[18rem] p-3">
                    <p className="font-semibold text-navy-900">{row.label}{row.critical && <Badge color="amber" className="ml-2">Critical</Badge>}</p>
                    <p className="text-xs text-slate-500">{row.description}</p>
                  </td>
                  <td className="p-3"><StatusPill row={row} labelOf={labelOf} /></td>
                  <td className="p-3 text-xs">{VISIBILITY_LABELS[row.flag.visibility]}</td>
                  <td className="p-3 text-xs">{row.flag.roles.length ? row.flag.roles.map((r) => AUDIENCE_LABELS[r]).join(', ') : 'All allowed by visibility'}</td>
                  <td className="p-3 text-xs whitespace-nowrap">{row.flag.activateAt ? <>From {dateTime(row.flag.activateAt)}<br /></> : null}{row.flag.deactivateAt ? <>Until {dateTime(row.flag.deactivateAt)}</> : null}{!row.flag.activateAt && !row.flag.deactivateAt && '—'}</td>
                  <td className="max-w-[12rem] p-3 text-xs text-slate-600">{row.requires.length ? row.requires.map(labelOf).join(', ') : '—'}{row.dependents.length > 0 && <p className="mt-1 text-slate-400">Used by {row.dependents.length} feature{row.dependents.length > 1 ? 's' : ''}</p>}</td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(row)} aria-label={`Configure ${row.label}`}><Settings2 className="h-4 w-4" />Configure</Button>
                      <button type="button" disabled={!d.canManage || act.busy} onClick={() => toggle(row)} aria-label={`${row.flag.enabled ? 'Switch off' : 'Switch on'} ${row.label}`} aria-pressed={row.flag.enabled} className="text-slate-400 disabled:cursor-not-allowed disabled:opacity-50">
                        {row.flag.enabled ? <ToggleRight className="h-8 w-8 text-emerald-600" /> : <ToggleLeft className="h-8 w-8" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'HISTORY' && <FeatureHistory labelOf={labelOf} />}
      {tab === 'MANAGERS' && isSuper && <FeatureManagers />}

      {editing && <FeatureEditor row={editing} canManage={d.canManage} labelOf={labelOf} busy={act.busy} onClose={() => setEditing(null)} onSave={async (body) => { if (await save(editing, body)) setEditing(null); }} />}
    </div>
  );
}

function FeatureEditor({ row, canManage, labelOf, busy, onClose, onSave }: { row: Row; canManage: boolean; labelOf: (k: string) => string; busy: boolean; onClose: () => void; onSave: (b: ReturnType<typeof toBody>) => void }) {
  const [d, setD] = useState<Draft>(() => toDraft(row.flag));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggleRole = (r: FeatureAudience) => set('roles', d.roles.includes(r) ? d.roles.filter((x) => x !== r) : [...d.roles, r]);
  const ro = !canManage;
  return (
    <Modal open onClose={onClose} title={row.label} wide footer={<>
      <Button variant="secondary" onClick={onClose}>{ro ? 'Close' : 'Cancel'}</Button>
      {!ro && <Button busy={busy} onClick={() => onSave(toBody(d))}>Save</Button>}
    </>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">{row.description}</p>
        {row.requires.length > 0 && <Notice>Works only while these are active: {row.requires.map(labelOf).join(', ')}.</Notice>}
        {row.dependents.length > 0 && <p className="text-xs text-slate-500">Switching it off also stops: {row.dependents.map(labelOf).join(', ')}.</p>}
        <label className="flex items-center gap-2 font-medium text-navy-900">
          <input type="checkbox" checked={d.enabled} disabled={ro} onChange={(e) => set('enabled', e.target.checked)} className="h-4 w-4" />Enabled
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Visibility" className="sm:col-span-1">
            <Select value={d.visibility} disabled={ro} onChange={(e) => set('visibility', e.target.value as FeatureVisibility)}>
              {FEATURE_VISIBILITIES.map((v) => <option key={v} value={v}>{VISIBILITY_LABELS[v]}</option>)}
            </Select>
          </Field>
          <Field label="Activation date (optional)"><Input type="datetime-local" value={d.activateAt} disabled={ro} onChange={(e) => set('activateAt', e.target.value)} /></Field>
          <Field label="Deactivation date (optional)"><Input type="datetime-local" value={d.deactivateAt} disabled={ro} onChange={(e) => set('deactivateAt', e.target.value)} /></Field>
        </div>
        <Field label="Roles allowed" hint={d.visibility === 'SELECTED_ROLES' ? 'Choose at least one role.' : 'Leave all unticked to allow everyone the visibility setting admits. Admins always have access.'}>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {FEATURE_AUDIENCES.map((r) => (
              <label key={r} className="flex items-center gap-2 text-slate-700"><input type="checkbox" checked={d.roles.includes(r)} disabled={ro} onChange={() => toggleRole(r)} className="h-4 w-4" />{AUDIENCE_LABELS[r]}</label>
            ))}
          </div>
        </Field>
        <Field label="Configuration" hint="Optional settings for this module (name and value). Numbers and true/false are stored as such.">
          <div className="space-y-2">
            {d.config.map((c, i) => (
              <div key={i} className="flex gap-2">
                <Input placeholder="settingName" value={c.k} disabled={ro} onChange={(e) => set('config', d.config.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
                <Input placeholder="value" value={c.v} disabled={ro} onChange={(e) => set('config', d.config.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
                {!ro && <Button variant="secondary" onClick={() => set('config', d.config.filter((_, j) => j !== i))}>Remove</Button>}
              </div>
            ))}
            {!ro && <Button variant="secondary" size="sm" onClick={() => set('config', [...d.config, { k: '', v: '' }])}>Add setting</Button>}
          </div>
        </Field>
        {row.flag.updatedAt && <p className="text-xs text-slate-500">Last changed {dateTime(row.flag.updatedAt)}{row.flag.reason ? ` · Reason: ${row.flag.reason}` : ''}</p>}
      </div>
    </Modal>
  );
}

const ACTION_TEXT: Record<string, string> = {
  'feature.enable': 'Switched on', 'feature.disable': 'Switched off', 'feature.update': 'Settings changed',
  'feature.enable_all': 'All switched on', 'feature.disable_all': 'All switched off',
  'feature.emergency_stop': 'Emergency stop activated', 'feature.emergency_resume': 'Emergency stop lifted', 'feature.managers_update': 'Feature managers changed',
};

function FeatureHistory({ labelOf }: { labelOf: (k: string) => string }) {
  const logs = useApi<AuditLog[]>('/admin/features/history');
  if (logs.loading && !logs.data) return <Skeleton as="tableCard" />;
  if (logs.error) return <ErrorBox message={logs.error} onRetry={logs.reload} />;
  if (!logs.data?.length) return <Card><Empty title="No changes yet" icon={<History className="h-6 w-6" />}>Every change to a feature switch will be listed here.</Empty></Card>;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500"><tr><th className="p-3">When</th><th className="p-3">Feature</th><th className="p-3">Change</th><th className="p-3">By</th><th className="p-3">Details</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {logs.data.map((l) => {
            const det = (l.details ?? {}) as { reason?: string; dependentsAffected?: string[] };
            return (
              <tr key={l.id} className="align-top">
                <td className="p-3 whitespace-nowrap">{dateTime(l.createdAt)}</td>
                <td className="p-3">{l.entityId === 'featureManagers' ? 'Feature managers' : l.entityId === 'all' ? 'All features' : labelOf(l.entityId)}</td>
                <td className="p-3">{ACTION_TEXT[l.action] ?? l.action}</td>
                <td className="p-3">{l.actorEmail ?? l.actorId}</td>
                <td className="p-3 text-xs text-slate-600">{det.reason && <p>Reason: {det.reason}</p>}{det.dependentsAffected?.length ? <p className="flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5 text-amber-600" />Also stopped: {det.dependentsAffected.map(labelOf).join(', ')}</p> : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FeatureManagers() {
  const data = useApi<{ managerIds: string[]; admins: { id: string; name: string; email: string }[] }>('/admin/features/managers');
  const [picked, setPicked] = useState<string[] | null>(null);
  const act = useAction();
  const toast = useToast();
  if (data.loading && !data.data) return <Skeleton as="form" />;
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />;
  const ids = picked ?? data.data.managerIds;
  return (
    <Card title="Feature managers" actions={<Button busy={act.busy} onClick={async () => { if (await act.run(() => api.put('/admin/features/managers', { userIds: ids }))) { toast('Feature managers saved'); setPicked(null); data.reload(); } }}>Save</Button>}>
      <ErrorBox message={act.error} />
      <p className="mb-3 text-sm text-slate-600">Super Admins can always change feature settings. Tick the Admin users who may change them too.</p>
      {!data.data.admins.length ? <p className="text-sm text-slate-500">There are no Admin users yet.</p> : (
        <div className="space-y-2">
          {data.data.admins.map((a) => (
            <label key={a.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={ids.includes(a.id)} onChange={() => setPicked(ids.includes(a.id) ? ids.filter((x) => x !== a.id) : [...ids, a.id])} />
              <span className="font-medium text-navy-900">{a.name}</span><span className="text-slate-500">{a.email}</span>
            </label>
          ))}
        </div>
      )}
    </Card>
  );
}

