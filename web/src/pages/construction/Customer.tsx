// Customer account → My Construction Requirements: list, quotation comparison, questions, select / reject,
// cancel or close, and — after the vendor confirms — the vendor's contact details.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, MessageSquare, Plus, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { date, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Modal, Notice, PageHeader, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { Attachments, ContactCard, Messages, QuoteFigures, QuoteStatus, RequirementStatus, RequirementSummary, place, type QuoteRow, type RequirementView } from './common';
import { NEED_LABELS, type ConstructionAward, type ConstructionRequirementStatus, type NeedType } from '@shared/constructionMarket';

interface Row { id: string; ref: string; title: string; needType: NeedType; category: string; status: ConstructionRequirementStatus; quoteCount: number; createdAt: string; quoteDeadline?: string; location: RequirementView['location'] }

export function MyConstructionRequirements() {
  const { data, error, loading, reload } = useApi<Row[]>('/construction/my-requirements');
  return (
    <div>
      <PageHeader title="My construction requirements" subtitle="Requirements you posted and the quotations you received." actions={<Link to="/construction/post"><Button><Plus className="h-4 w-4" />Post a requirement</Button></Link>} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Skeleton as="rows" /> : !data?.length ? (
        <Empty title="No construction requirements yet">Tell us what you need and verified vendors will send you quotations. <Link className="font-semibold text-brand-700 underline" to="/construction/post">Post a requirement</Link></Empty>
      ) : (
        <div className="grid gap-3">
          {data.map((r) => (
            <Link key={r.id} to={`/account/construction/${r.id}`} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-navy-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-navy-900">{r.title}</p>
                <RequirementStatus status={r.status} />
              </div>
              <p className="mt-1 text-sm text-slate-500"><span className="font-mono">{r.ref}</span> · {NEED_LABELS[r.needType].label} · {place(r.location)} · Posted {date(r.createdAt)}</p>
              <p className="mt-2 text-sm"><b>{r.quoteCount}</b> quotation{r.quoteCount === 1 ? '' : 's'} received</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

interface Detail {
  viewer: 'CUSTOMER' | 'ADMIN';
  requirement: RequirementView & { reports: { reason: string; role: string; at: string; resolved?: boolean }[]; closedReason?: string };
  private: { contactName: string; phone: string; email?: string; preferredContact: string; siteAddress?: string; deliveryAddress?: string } | null;
  quotes: QuoteRow[];
  award: ConstructionAward | null;
  contactAvailable: boolean;
}

export function CustomerRequirementDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<Detail>(`/construction/requirements/${id}`);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [selecting, setSelecting] = useState<QuoteRow | null>(null);
  const [agree, setAgree] = useState(false);
  const [thread, setThread] = useState<QuoteRow | null>(null);
  const [compare, setCompare] = useState(false);

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (loading && !data) return <Skeleton as="detail" />;
  if (!data) return null;
  const r = data.requirement;
  const live = data.quotes.filter((q) => !['WITHDRAWN'].includes(q.status));
  const open = r.status === 'OPEN';
  const lowest = live.filter((q) => q.status === 'SUBMITTED').reduce<number | null>((m, q) => (m === null || q.total < m ? q.total : m), null);
  const admin = data.viewer === 'ADMIN';

  const doAction = async (fn: () => Promise<unknown>, msg: string) => {
    const ok = await act.run(fn);
    if (ok) { toast(msg); reload(); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title={r.title} subtitle={<span className="font-mono">{r.ref}</span>} back={admin ? '/admin/construction' : '/account/construction'} actions={!admin && (
        <div className="flex flex-wrap gap-2">
          {open && r.quoteCount === 0 && <Link to={`/construction/post?edit=${r.id}`}><Button variant="secondary">Edit</Button></Link>}
          {(open || r.status === 'VENDOR_CONFIRMING') && <Button variant="secondary" onClick={async () => { if (await confirm({ title: 'Cancel this requirement?', body: 'Vendors will be told you are no longer accepting quotations. This cannot be undone.', danger: true, confirmLabel: 'Cancel requirement' })) doAction(() => api.post(`/construction/requirements/${r.id}/cancel`), 'Requirement cancelled'); }}>Cancel</Button>}
          {open && <Button variant="secondary" onClick={async () => { if (await confirm({ title: 'Close this requirement?', body: 'Stop receiving quotations without selecting a vendor.', confirmLabel: 'Close requirement' })) doAction(() => api.post(`/construction/requirements/${r.id}/close`), 'Requirement closed'); }}>Close</Button>}
          {r.status === 'AWARDED' && <Button onClick={async () => { if (await confirm({ title: 'Mark as completed?', body: 'Mark this project as completed.', confirmLabel: 'Mark completed' })) doAction(() => api.post(`/construction/requirements/${r.id}/close`), 'Marked as completed'); }}>Mark completed</Button>}
          <Button variant="ghost" onClick={async () => { const reason = await confirm({ title: 'Report a problem', body: 'Tell our team about a problem with this requirement or a vendor. For payment or work disputes you can also open a support ticket.', reason: true, confirmLabel: 'Send report' }); if (reason) doAction(() => api.post(`/construction/requirements/${r.id}/report`, { reason }), 'Report sent to our team'); }}>Report</Button>
        </div>
      )} />
      {act.error && <ErrorBox message={act.error} />}
      {r.status === 'SUSPENDED' && <Notice tone="amber">This requirement was suspended by our team{r.closedReason ? `: ${r.closedReason}` : ''}.</Notice>}
      {r.status === 'VENDOR_CONFIRMING' && <Notice tone="amber">You selected a quotation. We are waiting for the vendor to confirm the price and availability. Contact details will be shared as soon as they confirm.</Notice>}
      {r.status === 'AWARDED' && <Notice tone="green">The vendor confirmed your project. Their contact details are below, and they have received yours.</Notice>}

      {data.contactAvailable && <ContactCard requirementId={r.id} title={admin ? 'Confirmed vendor contact' : 'Your vendor’s contact details'} />}

      <RequirementSummary r={r} extra={data.private && (
        <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
          <p className="text-xs font-semibold text-slate-500">Private – not shown to vendors</p>
          <p className="mt-1">{data.private.contactName} · {data.private.phone}{data.private.email ? ` · ${data.private.email}` : ''}</p>
          {data.private.siteAddress && <p>Site: {data.private.siteAddress}</p>}
          {data.private.deliveryAddress && <p>Delivery: {data.private.deliveryAddress}</p>}
        </div>
      )} />

      <Card title={`Quotations (${live.length})`} actions={live.length > 1 && <Button size="sm" variant="secondary" onClick={() => setCompare(true)}>Compare side by side</Button>}>
        {!live.length ? <Empty title="No quotations yet">Verified vendors who offer this service have been notified. You will get a notification when a quotation arrives.</Empty> : (
          <div className="space-y-4">
            {live.map((q) => (
              <div key={q.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-navy-900">
                      {q.vendor?.businessName ?? 'Vendor'}
                      {q.vendor?.verified && <Badge color="green"><BadgeCheck className="h-3 w-3" />Verified</Badge>}
                      {lowest !== null && q.total === lowest && q.status === 'SUBMITTED' && live.length > 1 && <Badge color="teal">Lowest price</Badge>}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />{q.vendor?.ratingCount ? `${q.vendor.rating.toFixed(1)} (${q.vendor.ratingCount})` : 'No reviews yet'} · {q.vendor?.experienceYears ?? 0} yrs · {q.vendor?.completedContracts ?? 0} completed contracts{q.vendor?.slug && <> · <Link className="text-brand-700 underline" to={`/store/${q.vendor.slug}`}>View profile</Link></>}</p>
                  </div>
                  <QuoteStatus status={q.status} />
                </div>
                <div className="mt-3"><QuoteFigures q={q} /></div>
                {q.fileId && <div className="mt-3"><Attachments files={[{ id: q.fileId, name: 'Quotation PDF' }]} label="Quotation document" /></div>}
                {q.revisions.length > 0 && <p className="mt-2 text-xs text-slate-500">Revised {q.revisions.length} time{q.revisions.length === 1 ? '' : 's'} (previous total {money(q.revisions[q.revisions.length - 1].total)})</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {!admin && open && q.status === 'SUBMITTED' && <Button size="sm" onClick={() => { setAgree(false); setSelecting(q); }}>Accept quotation</Button>}
                  {!admin && open && q.status === 'SUBMITTED' && <Button size="sm" variant="secondary" onClick={async () => { const ok = await confirm({ title: 'Reject this quotation?', body: `${q.vendor?.businessName ?? 'The vendor'} will be told you are not going ahead with it.`, danger: true, confirmLabel: 'Reject' }); if (ok) doAction(() => api.post(`/construction/quotes/${q.id}/reject`), 'Quotation rejected'); }}>Reject</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setThread(q)}><MessageSquare className="h-3.5 w-3.5" />{admin ? 'View messages' : 'Ask a question'}</Button>
                </div>
              </div>
            ))}
            <p className="text-xs text-slate-500">The lowest price is not selected automatically. Compare price, time, terms and ratings, then choose.</p>
          </div>
        )}
      </Card>

      <Modal open={Boolean(selecting)} onClose={() => setSelecting(null)} title="Accept this quotation?" footer={<>
        <Button variant="secondary" onClick={() => setSelecting(null)}>Cancel</Button>
        <Button busy={act.busy} disabled={!agree} onClick={async () => { const ok = await act.run(() => api.post(`/construction/quotes/${selecting!.id}/select`, { confirm: true })); if (ok) { setSelecting(null); toast('Quotation accepted. Waiting for the vendor to confirm.'); reload(); } }}>Accept quotation</Button>
      </>}>
        {selecting && (
          <div className="space-y-3 text-sm">
            <p>You are accepting <b>{selecting.vendor?.businessName}</b>’s quotation of <b>{money(selecting.total)}</b>.</p>
            <QuoteFigures q={selecting} />
            <ol className="list-decimal space-y-1 pl-5 text-slate-600">
              <li>The vendor is asked to confirm the price and availability.</li>
              <li>When they confirm, your contact details and project address are shared with them, and you see theirs.</li>
              <li>Other vendors are told the requirement was awarded.</li>
            </ol>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={agree} onChange={(ev) => setAgree(ev.target.checked)} />I accept this quotation and its terms, and agree to share my contact details with this vendor after they confirm.</label>
            {act.error && <p className="text-rose-600">{act.error}</p>}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(thread)} onClose={() => setThread(null)} title={`Messages with ${thread?.vendor?.businessName ?? 'vendor'}`}>
        {thread && <Messages requirementId={r.id} vendorId={thread.vendorId} canPost={!admin && !['CANCELLED', 'CLOSED', 'SUSPENDED'].includes(r.status)} />}
      </Modal>

      <Modal open={compare} onClose={() => setCompare(false)} title="Compare quotations" wide>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Vendor</th><th>Total</th><th>Price</th><th>Delivery / labour / other</th><th>Time</th><th>Valid until</th><th>Rating</th><th>Status</th></tr></thead>
            <tbody>{[...live].sort((a, b) => a.total - b.total).map((q) => (
              <tr key={q.id}>
                <td className="font-medium">{q.vendor?.businessName}{q.vendor?.verified && <BadgeCheck className="ml-1 inline h-3.5 w-3.5 text-emerald-600" />}</td>
                <td className="font-bold">{money(q.total)}</td>
                <td className="text-xs">{money(q.unitPrice)} × {q.quantity} {q.unit}</td>
                <td className="text-xs">{money(q.deliveryCharge)} / {money(q.labourCharge)} / {money(q.additionalCosts)}</td>
                <td className="text-xs">{q.completionTime}</td>
                <td className="text-xs">{date(q.validUntil)}</td>
                <td className="text-xs">{q.vendor?.ratingCount ? `${q.vendor.rating.toFixed(1)} ★` : '—'}</td>
                <td><QuoteStatus status={q.status} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Modal>
      {dialog}
    </div>
  );
}
