import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { dateTime, fromLocalInput, money, toLocalInput } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Notice, Select, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { CouponStatus, CouponView } from '@shared/coupons';

const STATUS: Record<CouponStatus, { text: string; color: 'green' | 'blue' | 'amber' | 'gray' | 'red' }> = {
  ACTIVE: { text: 'Active', color: 'green' }, SCHEDULED: { text: 'Scheduled', color: 'blue' }, EXPIRED: { text: 'Expired', color: 'red' },
  USED_UP: { text: 'Limit reached', color: 'amber' }, DISABLED: { text: 'Disabled', color: 'gray' }, ARCHIVED: { text: 'Archived', color: 'gray' },
};

/** Form values are text so an optional number can be left empty. */
interface Draft { id?: string; code: string; type: 'PERCENT' | 'FIXED'; value: string; minSubtotal: string; maxDiscount: string; usageLimit: string; perUserLimit: string; startsAt: string; expiresAt: string; active: boolean; orders: number }
const EMPTY: Draft = { code: '', type: 'PERCENT', value: '10', minSubtotal: '0', maxDiscount: '', usageLimit: '', perUserLimit: '', startsAt: '', expiresAt: '', active: true, orders: 0 };
const text = (n?: number | null) => (n === null || n === undefined ? '' : String(n));
const toDraft = (c: CouponView): Draft => ({
  id: c.id, code: c.code, type: c.type, value: text(c.value), minSubtotal: text(c.minSubtotal), maxDiscount: text(c.maxDiscount), usageLimit: text(c.usageLimit), perUserLimit: text(c.perUserLimit),
  startsAt: c.startsAt ?? '', expiresAt: c.expiresAt ?? '', active: c.active, orders: c.usage.orders,
});
const num = (s: string) => (s.trim() === '' ? null : Number(s));
const toBody = (d: Draft) => ({
  code: d.code, type: d.type, value: num(d.value), minSubtotal: num(d.minSubtotal) ?? 0, maxDiscount: d.type === 'PERCENT' ? num(d.maxDiscount) : null,
  usageLimit: num(d.usageLimit), perUserLimit: num(d.perUserLimit), startsAt: d.startsAt || null, expiresAt: d.expiresAt || null, active: d.active,
});

export function CouponManager() {
  const { data, error, loading, reload, setData } = useApi<CouponView[]>('/coupons');
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useAction();
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const fe = save.fieldErrors;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => d && { ...d, [k]: v });

  const open = (d: Draft) => { save.setError(null); setDraft(d); };
  const submit = async () => {
    if (!draft) return;
    const saved = await save.run(() => (draft.id ? api.put<CouponView>(`/coupons/${draft.id}`, toBody(draft)) : api.post<CouponView>('/coupons', toBody(draft))));
    if (!saved) return;
    setDraft(null);
    toast(`Coupon ${saved.code} ${draft.id ? 'saved' : 'created'}`);
    await reload();
  };
  /** Runs a change, then reloads the list whether it worked or not, so the screen always matches the database. */
  const change = async (fn: () => Promise<unknown>, message: string) => {
    const ok = await act.run(async () => { await fn(); return true; });
    if (ok) toast(message);
    await reload();
    return ok;
  };
  const archive = (c: CouponView) => change(() => api.post(`/coupons/${c.id}/archive`), `Coupon ${c.code} archived`);
  const remove = async (c: CouponView) => {
    const used = c.usage.orders > 0;
    const yes = await confirm(used
      ? { title: `Archive ${c.code}?`, confirmLabel: 'Archive coupon', body: `${c.code} was used in ${c.usage.orders} order${c.usage.orders === 1 ? '' : 's'}, so it cannot be deleted. Archiving stops it from being used again and keeps all order and payment records.` }
      : { title: `Delete ${c.code}?`, confirmLabel: 'Delete coupon', danger: true, body: 'This coupon has never been used. It will be permanently deleted. This cannot be undone.' });
    if (!yes) return;
    if (used) { await archive(c); return; }
    if (await change(() => api.delete(`/coupons/${c.id}`), `Coupon ${c.code} deleted`)) setData((list) => list?.filter((x) => x.id !== c.id) ?? null);
  };

  return (
    <Card title="Coupons" className="mt-6" actions={<Button size="sm" onClick={() => open(EMPTY)}><Plus className="h-4 w-4" />New coupon</Button>}>
      <ErrorBox message={act.error ?? error} />
      {loading && !data ? <Skeleton as="table" /> : !data?.length ? (!error && <Empty title="No coupons yet" />) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead><tr className="border-b text-xs text-slate-500"><th className="py-2 pr-3">Code</th><th className="pr-3">Discount</th><th className="pr-3">Rules</th><th className="pr-3">Validity</th><th className="pr-3">Used</th><th className="pr-3">Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody className="divide-y">
              {data.map((c) => (
                <tr key={c.id} className={c.archivedAt ? 'text-slate-500' : ''}>
                  <td className="py-3 pr-3 font-semibold text-navy-900">{c.code}</td>
                  <td className="pr-3">{c.type === 'PERCENT' ? `${c.value}%` : money(c.value)}{c.maxDiscount ? <span className="block text-xs text-slate-500">up to {money(c.maxDiscount)}</span> : null}</td>
                  <td className="pr-3 text-xs">Min order {money(c.minSubtotal)}{c.perUserLimit ? <span className="block">{c.perUserLimit} per customer</span> : null}</td>
                  <td className="pr-3 text-xs">{c.startsAt && <span className="block">From {dateTime(c.startsAt)}</span>}{c.expiresAt ? <span className="block">Until {dateTime(c.expiresAt)}</span> : <span className="block">No expiry</span>}</td>
                  <td className="pr-3">{c.usage.uses}{c.usageLimit ? ` / ${c.usageLimit}` : ''}</td>
                  <td className="pr-3"><Badge color={STATUS[c.status].color}>{STATUS[c.status].text}</Badge></td>
                  <td className="py-2">
                    <div className="flex justify-end gap-1">
                      {c.archivedAt ? <Button size="sm" variant="secondary" disabled={act.busy} onClick={() => change(() => api.post(`/coupons/${c.id}/restore`), `Coupon ${c.code} restored. It is disabled until you enable it.`)}>Restore</Button> : <>
                        <Button size="sm" variant="secondary" disabled={act.busy} onClick={() => change(() => api.patch(`/coupons/${c.id}/status`, { active: !c.active }), `Coupon ${c.code} ${c.active ? 'disabled' : 'enabled'}`)}>{c.active ? 'Disable' : 'Enable'}</Button>
                        <Button size="sm" variant="secondary" aria-label={`Edit ${c.code}`} onClick={() => open(toDraft(c))}><Pencil className="h-4 w-4" />Edit</Button>
                      </>}
                      {!(c.archivedAt && c.usage.orders > 0) && <Button size="sm" variant="ghost" className="text-rose-600" disabled={act.busy} aria-label={`Delete ${c.code}`} onClick={() => remove(c)}><Trash2 className="h-4 w-4" />Delete</Button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? 'Edit coupon' : 'New coupon'} wide footer={<><Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button><Button busy={save.busy} onClick={submit}>{draft?.id ? 'Save changes' : 'Create coupon'}</Button></>}>
        {draft && <div className="space-y-4">
          <ErrorBox message={save.error} />
          {draft.orders > 0 && <Notice>This coupon was used in {draft.orders} order{draft.orders === 1 ? '' : 's'}. Changes apply to new orders only; existing orders keep their original code and discount.</Notice>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Coupon code" error={fe.code}><Input value={draft.code} maxLength={30} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. DASHAIN15" /></Field>
            <Field label="Discount type"><Select value={draft.type} onChange={(e) => set('type', e.target.value as Draft['type'])}><option value="PERCENT">Percentage</option><option value="FIXED">Fixed amount (NPR)</option></Select></Field>
            <Field label={draft.type === 'PERCENT' ? 'Discount (%)' : 'Discount (NPR)'} error={fe.value}><Input type="number" min={0} step="any" value={draft.value} onChange={(e) => set('value', e.target.value)} /></Field>
            {draft.type === 'PERCENT' && <Field label="Maximum discount (NPR, optional)" error={fe.maxDiscount} hint="Leave empty for no maximum."><Input type="number" min={0} step="any" value={draft.maxDiscount} onChange={(e) => set('maxDiscount', e.target.value)} /></Field>}
            <Field label="Minimum order amount (NPR)" error={fe.minSubtotal}><Input type="number" min={0} step="any" value={draft.minSubtotal} onChange={(e) => set('minSubtotal', e.target.value)} /></Field>
            <Field label="Total usage limit (optional)" error={fe.usageLimit} hint="Leave empty for unlimited."><Input type="number" min={1} value={draft.usageLimit} onChange={(e) => set('usageLimit', e.target.value)} /></Field>
            <Field label="Limit per customer (optional)" error={fe.perUserLimit} hint="Leave empty for unlimited."><Input type="number" min={1} value={draft.perUserLimit} onChange={(e) => set('perUserLimit', e.target.value)} /></Field>
            <Field label="Start (optional)" error={fe.startsAt} hint="Leave empty to start straight away."><Input type="datetime-local" value={toLocalInput(draft.startsAt || undefined)} onChange={(e) => set('startsAt', fromLocalInput(e.target.value) ?? '')} /></Field>
            <Field label="Expiry (optional)" error={fe.expiresAt} hint="Leave empty for no expiry."><Input type="datetime-local" value={toLocalInput(draft.expiresAt || undefined)} onChange={(e) => set('expiresAt', fromLocalInput(e.target.value) ?? '')} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={(e) => set('active', e.target.checked)} />Enabled</label>
        </div>}
      </Modal>
      {dialog}
    </Card>
  );
}
