import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, Download, FileText, Lock, Paperclip, Trophy } from 'lucide-react';
import { api, download } from '../../lib/api';
import { useAction, useApi, useNow } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { countdown, date, dateTime, fromLocalInput, label, money, toLocalInput } from '../../lib/format';
import { Badge, Button, Card, cx, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, PageHeader, Select, StatusBadge, Tabs, Textarea, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Approval, Bid, BidRevision, Clarification, Evaluation, EvaluationScore, Requirement, RequirementAmendment, RequirementInvitation, RequirementQuestion, ScoredBid } from '@shared/types';

interface Detail { requirement: Requirement; invitations: (RequirementInvitation & { vendorName?: string })[]; questions: Omit<RequirementQuestion, 'vendorId'>[]; amendments: RequirementAmendment[]; approvals: Approval[]; bidCount: number }
type Tab = 'overview' | 'bids' | 'invitations' | 'questions' | 'amendments' | 'approvals';

const FLOW = ['Drafted', 'Approved', 'Open for bids', 'Closed', 'Evaluating', 'Awarded'];
const FLOW_AT: Record<string, number> = { DRAFT: 0, REJECTED: 0, PENDING_APPROVAL: 1, APPROVED: 1, PUBLISHED: 2, OPEN_FOR_BIDDING: 2, CLOSING_SOON: 2, REOPENED: 2, CLOSED: 3, EXPIRED: 3, UNDER_EVALUATION: 4, NEGOTIATION: 4, AWARD_PENDING_APPROVAL: 4, AWARDED: 5, COMPLETED: 5 };
/** Where the requirement is on its way from draft to award. */
function Flow({ status }: { status: string }) {
  const at = FLOW_AT[status];
  if (at === undefined) return null;
  return <ol aria-label="Progress" className="mt-2 mb-6 grid grid-cols-3 gap-1.5 md:grid-cols-6">{FLOW.map((t, i) => <li key={t} aria-current={i === at ? 'step' : undefined} className={cx('border-t-[5px] pt-2 text-sm', i < at ? 'border-brand-200 text-ink' : i === at ? 'border-navy-900 font-bold text-navy-900' : 'text-muted')}>{t}</li>)}</ol>;
}

const CRITERIA = [['price', 'Price', 'bg-navy-900 text-white'], ['technical', 'Specification', 'bg-brand-600 text-white'], ['warranty', 'Warranty', 'bg-brand-300 text-navy-950'], ['delivery', 'Delivery', 'bg-[#dc8a3a] text-[#2b1600]'], ['experience', 'Experience', 'bg-[#8a97a6] text-[#101a26]']] as const;
/** Weighted points of each quotation, best first, so the reason for a ranking can be seen at a glance. */
function ScoreBars({ rows, weights }: { rows: { id: string; name: string; offer: string; total: number; result: ScoredBid }[]; weights: ScoredBid['scores'] }) {
  if (!rows.length) return null;
  return (
    <Card title={`${rows.length} ${rows.length === 1 ? 'quotation' : 'quotations'}, best score first`}>
      <p className="mb-2 flex flex-wrap gap-x-[18px] gap-y-1 text-sm">{CRITERIA.map(([k, t, c]) => <span key={k} className="flex items-center gap-1.5"><span aria-hidden className={cx('h-3 w-3 rounded-[3px]', c)} />{t} {weights[k]}</span>)}</p>
      <ul>{rows.map((x) => (
        <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-t py-4">
          <div className="min-w-0"><b className="block font-head text-[21px] leading-tight text-navy-900">{x.name}</b><span className="text-muted">{x.offer}, <span className="num font-semibold text-navy-900">{money(x.total)}</span></span></div>
          <p className="num text-right text-[34px] leading-none font-bold text-navy-900">{x.result.weightedTotal.toFixed(1)}<small className="block font-sans text-sm leading-snug font-normal text-muted">of 100</small></p>
          <div className="num col-span-2 mt-2.5 flex h-[26px] gap-0.5 overflow-hidden rounded-md bg-line text-center text-sm leading-[27px] font-semibold">{CRITERIA.map(([k, t, c]) => <span key={k} title={`${t}: ${x.result.scores[k]} of ${weights[k]}`} aria-label={`${t}: ${x.result.scores[k]} of ${weights[k]}`} role="img" className={cx('overflow-hidden', c)} style={{ width: `${x.result.scores[k]}%` }}>{x.result.scores[k] >= 5 && Math.round(x.result.scores[k])}</span>)}</div>
        </li>))}</ul>
    </Card>
  );
}

export default function RequirementDetail() {
  const { id } = useParams();
  const { data, loading, error, reload } = useApi<Detail>(`/requirements/${id}`);
  const { user, can } = useAuth();
  const [tab, setTab] = useState<Tab>('overview');
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [reopen, setReopen] = useState<{ bidDeadline: string; bidOpeningAt: string; reason: string } | null>(null);
  const now = useNow(1000);

  if (loading && !data) return <Skeleton as="detail" />;
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />;
  const r = data.requirement;
  const manage = r.ownerUserId === user?.id || (r.organizationId === user?.organizationId && (user?.roles.includes('PROCUREMENT_OFFICER') || user?.roles.includes('ORGANIZATION_ADMIN')));
  const isOpen = ['PUBLISHED', 'OPEN_FOR_BIDDING', 'CLOSING_SOON', 'REOPENED'].includes(r.status);
  const doAction = async (fn: () => Promise<unknown>, msg: string) => { const ok = await act.run(fn); if (ok !== undefined) { toast(msg); reload(); } };

  return (
    <div>
      <PageHeader
        back="/procurement/requirements"
        title={<span className="flex flex-wrap items-center gap-2">{r.title}<StatusBadge status={r.status} /></span>}
        subtitle={<>{r.reference} · {label(r.method)} · {r.items?.length ? `${r.items.length} items` : `${r.quantity} ${r.unit}`} · {r.requestingDepartment ?? 'Personal purchase'}</>}
        actions={manage && <>
          {['DRAFT', 'REJECTED'].includes(r.status) && <Link to={`/procurement/requirements/${r.id}/edit`}><Button variant="secondary">Edit</Button></Link>}
          {r.status === 'DRAFT' && <Button busy={act.busy} onClick={() => doAction(() => api.post(`/requirements/${r.id}/submit`), r.organizationId ? 'Submitted for approval' : 'Ready to publish')}>{r.organizationId ? 'Submit for approval' : 'Submit'}</Button>}
          {r.status === 'APPROVED' && can('requirement:publish') && <Button variant="accent" busy={act.busy} onClick={async () => { if (await confirm({ title: 'Publish requirement?', body: 'Matched vendors will be invited and notified. After publication, changes require a recorded amendment.' })) doAction(() => api.post(`/requirements/${r.id}/publish`), 'Published — vendors invited'); }}>Publish</Button>}
          {isOpen && <Link to={`/procurement/requirements/${r.id}/edit`}><Button variant="secondary">Amend</Button></Link>}
          {isOpen && ['RFQ', 'DIRECT'].includes(r.method) && <Button variant="secondary" onClick={async () => { const reason = await confirm({ title: 'Close bidding now?', body: 'Submitted quotations are locked and opened immediately. Suppliers who have not quoted can no longer submit.', reason: true, confirmLabel: 'Close bidding' }); if (reason) doAction(() => api.post(`/requirements/${r.id}/close`, { reason }), 'Bidding closed'); }}>Close bidding</Button>}
          {['CLOSED', 'UNDER_EVALUATION'].includes(r.status) && <Button variant="secondary" onClick={() => setReopen({ bidDeadline: new Date(Date.now() + 3 * 864e5).toISOString(), bidOpeningAt: new Date(Date.now() + 3 * 864e5 + 36e5).toISOString(), reason: '' })}>Reopen</Button>}
          {!['AWARDED', 'CANCELLED'].includes(r.status) && <Button variant="danger" onClick={async () => { const reason = await confirm({ title: 'Cancel requirement?', body: 'Bidding vendors will be notified. This cannot be undone.', reason: true, danger: true, confirmLabel: 'Cancel requirement' }); if (reason) doAction(() => api.post(`/requirements/${r.id}/cancel`, { reason }), 'Requirement cancelled'); }}>Cancel</Button>}
        </>}
      />
      <Flow status={r.status} />
      <ErrorBox message={act.error} />
      {r.status === 'PENDING_APPROVAL' && <Notice tone="amber">Waiting for an approving authority to approve publication.</Notice>}
      {r.status === 'AWARD_PENDING_APPROVAL' && <Notice tone="amber">Award recommendation is waiting for approval.</Notice>}
      {r.status === 'NEGOTIATION' && r.negotiation && !r.negotiation.closed && <Notice tone="amber">Negotiation round {r.negotiation.round} is open until {dateTime(r.negotiation.deadline)}. Shortlisted suppliers can submit one improved offer.</Notice>}
      {r.status === 'COMPLETED' && <Notice tone="green">Completed: the purchase order was delivered and confirmed.</Notice>}
      {r.status === 'EXPIRED' && <Notice tone="amber">Bidding closed without any quotations. You can reopen it with a new deadline.</Notice>}
      {r.status === 'AWARDED' && r.purchaseOrderId && <Notice tone="green">Awarded. <Link className="font-semibold underline" to={`/purchase-orders/${r.purchaseOrderId}`}>Open purchase order</Link></Notice>}

      <div className="my-5 grid gap-3 sm:grid-cols-4">
        <div className="card p-4"><p className="text-xs text-slate-500">Bids received</p><p className="text-2xl font-bold text-navy-900">{data.bidCount}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Vendors invited</p><p className="text-2xl font-bold text-navy-900">{data.invitations.length}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Bid deadline</p><p className="text-lg font-bold text-navy-900">{isOpen ? countdown(r.bidDeadline, now) : dateTime(r.bidDeadline)}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500">Estimated budget</p><p className="text-lg font-bold text-navy-900">{money(r.estimatedBudget)}</p></div>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview' }, { id: 'bids', label: `Bids & evaluation (${data.bidCount})` }, { id: 'invitations', label: `Invitations (${data.invitations.length})` },
        { id: 'questions', label: `Clarifications (${data.questions.length})` }, { id: 'amendments', label: `Amendments (${data.amendments.length})` }, { id: 'approvals', label: 'Approvals & history' },
      ]} />

      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Card title="Description"><p className="text-sm whitespace-pre-line text-slate-700">{r.description}</p></Card>
            {Boolean(r.items?.length) && <Card title="Items"><table className="table-base"><thead><tr><th>Item</th><th>Quantity</th><th>Specifications</th><th className="text-right">Est. unit price</th></tr></thead><tbody>{r.items!.map((i) => <tr key={i.id}><td className="font-medium">{i.name}{i.preferredBrand && <div className="text-xs text-slate-500">Preferred: {i.preferredBrand}</div>}</td><td>{i.quantity} {i.unit}</td><td>{i.specifications}</td><td className="text-right">{money(i.estimatedUnitPrice)}</td></tr>)}</tbody></table></Card>}
            {r.specifications.length > 0 && <Card title="Technical specifications"><table className="table-base"><tbody>{r.specifications.map((s) => <tr key={s.key}><th translate="no" className="w-1/3 !bg-white !text-slate-500">{s.key}</th><td translate="no">{s.value}</td></tr>)}</tbody></table></Card>}
            {(r.preferredBrand || r.minimumSpecifications) && <Card title="Brand & minimum specifications"><KeyValue items={[['Preferred brand', r.preferredBrand ? `${r.preferredBrand}${r.alternativeBrandsAllowed ? ' (alternatives accepted)' : ' only'}` : 'Any'], ['Minimum specifications', r.minimumSpecifications ?? '—']]} /></Card>}
            {r.specialConditions && <Card title="Special conditions"><p className="text-sm whitespace-pre-line text-slate-700">{r.specialConditions}</p></Card>}
          </div>
          <div className="space-y-6">
            <Card title="Key details"><KeyValue items={[
              ['Delivery location', r.deliveryLocation], ['Delivery deadline', date(r.deliveryDeadline)], ['Bid opening', dateTime(r.bidOpeningAt)], ['Budget type', label(r.budgetType)],
              ['Visibility', label(r.visibility)], ['Verified vendors only', r.verifiedOnly ? 'Yes' : 'No'], ['Warranty', r.warrantyRequirement], ['Required documents', r.requiredDocuments.join(', ') || 'None'],
              ...(r.auction ? [['Auction window', `${dateTime(r.auction.startAt)} → ${dateTime(r.auction.endAt)}`], ['Min decrement', money(r.auction.minDecrement)]] as [string, string][] : []),
              ...(r.directReason ? [['Direct procurement reason', r.directReason]] as [string, string][] : []),
            ]} /></Card>
            <Card title="Evaluation weights"><ul className="space-y-1 text-sm">{Object.entries(r.weights).map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize text-slate-600">{k}</span><b>{v}%</b></li>)}</ul></Card>
            {r.attachments.length > 0 && <Card title="Attachments"><ul className="space-y-1 text-sm">{r.attachments.map((a) => <li key={a.fileId}><button className="inline-flex items-center gap-1 text-brand-700 hover:underline" onClick={() => download(`/files/${a.fileId}`, a.fileName)}><Paperclip className="h-3 w-3" />{a.fileName}</button></li>)}</ul></Card>}
          </div>
        </div>
      )}

      {tab === 'bids' && <BidsPanel requirement={r} manage={Boolean(manage)} onChange={reload} />}

      {tab === 'invitations' && (
        <Card>{data.invitations.length ? (
          <table className="table-base"><thead><tr><th>Vendor</th><th>Matched by</th><th>Invited</th><th>Response</th></tr></thead>
            <tbody>{data.invitations.map((i) => <tr key={i.id}><td className="font-medium">{i.vendorName}</td><td><Badge color="teal">{label(i.reason)}</Badge></td><td>{dateTime(i.createdAt)}</td><td><StatusBadge status={i.status} /></td></tr>)}</tbody>
          </table>) : <Empty title="No invitations yet">Vendors are matched and invited when the requirement is published.</Empty>}
        </Card>
      )}

      {tab === 'questions' && <Questions requirement={r} questions={data.questions} manage={Boolean(manage)} onChange={reload} />}

      {tab === 'amendments' && (
        <div className="space-y-3">{data.amendments.length ? data.amendments.map((a) => (
          <Card key={a.id} title={`Amendment ${a.number} · ${dateTime(a.createdAt)}`}>
            <p className="text-sm text-slate-700">{a.summary}</p>
            <ul className="mt-2 space-y-1 text-xs text-slate-500">{a.changes.map((c) => <li key={c.field}><b className="text-slate-700">{c.field}</b>: {JSON.stringify(c.from)} → {JSON.stringify(c.to)}</li>)}</ul>
          </Card>
        )) : <Card><Empty title="No amendments" /></Card>}</div>
      )}

      {tab === 'approvals' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Approvals">{data.approvals.length ? <ul className="space-y-3 text-sm">{data.approvals.map((a) => <li key={a.id} className="flex justify-between gap-2 border-b pb-2"><span><b>{label(a.subject)}</b> · level {a.level}<br /><span className="text-xs text-slate-500">{a.comment}</span></span><span className="text-right"><StatusBadge status={a.status} /><br /><span className="text-xs text-slate-500">{dateTime(a.decidedAt ?? a.createdAt)}</span></span></li>)}</ul> : <Empty title="No approvals recorded" />}</Card>
          <Card title="Status history"><ol className="space-y-2 text-sm">{r.statusHistory.map((h, i) => <li key={i} className="flex justify-between gap-2"><span><StatusBadge status={h.status} />{h.note && <span className="ml-2 text-xs text-slate-500">{h.note}</span>}</span><span className="text-xs text-slate-500">{dateTime(h.at)}</span></li>)}</ol></Card>
        </div>
      )}

      <Modal open={Boolean(reopen)} onClose={() => setReopen(null)} title="Reopen bidding" footer={<><Button variant="secondary" onClick={() => setReopen(null)}>Cancel</Button><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/reopen`, reopen)); if (ok) { setReopen(null); toast('Requirement reopened'); reload(); } }}>Reopen</Button></>}>
        {reopen && <div className="space-y-3">
          <Field label="New bid deadline"><Input type="datetime-local" value={toLocalInput(reopen.bidDeadline)} onChange={(e) => setReopen({ ...reopen, bidDeadline: fromLocalInput(e.target.value) })} /></Field>
          <Field label="New bid opening"><Input type="datetime-local" value={toLocalInput(reopen.bidOpeningAt)} onChange={(e) => setReopen({ ...reopen, bidOpeningAt: fromLocalInput(e.target.value) })} /></Field>
          <Field label="Reason"><Textarea value={reopen.reason} onChange={(e) => setReopen({ ...reopen, reason: e.target.value })} /></Field>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>
      {dialog}
    </div>
  );
}

function Questions({ requirement, questions, manage, onChange }: { requirement: Requirement; questions: Omit<RequirementQuestion, 'vendorId'>[]; manage: boolean; onChange: () => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const act = useAction();
  if (!questions.length) return <Card><Empty title="No clarification requests">Vendors can ask questions while bidding is open. Answers are shared with all participating vendors without naming who asked.</Empty></Card>;
  return (
    <div className="space-y-3">
      <ErrorBox message={act.error} />
      {questions.map((q) => (
        <Card key={q.id}>
          <p className="text-xs text-slate-500">Vendor question · {dateTime(q.createdAt)}</p>
          <p className="mt-1 font-medium text-navy-900">{q.question}</p>
          {q.answer ? <div className="mt-3 rounded-lg bg-brand-50 p-3 text-sm"><p className="text-xs font-semibold text-brand-700">Published answer · {dateTime(q.answeredAt)}</p><p className="mt-1 text-slate-700">{q.answer}</p></div> : manage && (
            <div className="mt-3 flex gap-2"><Textarea rows={2} value={answers[q.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} placeholder="Answer (visible to all participating vendors)" /><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${requirement.id}/questions/${q.id}/answer`, { answer: answers[q.id] })); if (ok) onChange(); }}>Publish</Button></div>
          )}
        </Card>
      ))}
    </div>
  );
}

// ── Bids, comparative statement and evaluation workspace ──
type BidsView = { sealed: true; opensAt: string; count: number; auctionBoard: { label: string; total: number }[] | null } | { sealed: false; count: number; bids: Bid[] };
interface EvalRow { bid: Bid; vendor: { id: string; businessName: string; status: string; rating: number; yearsInBusiness: number; completedContracts: number } | null; result: ScoredBid | null }
interface EvalView { weights: Requirement['weights']; rows: EvalRow[]; scores: (EvaluationScore & { evaluatorName?: string })[]; myScores: EvaluationScore[]; evaluation: Evaluation | null; canScore: boolean; canRecommend: boolean }

/** What suppliers sent so far, in the words of the procurement method. */
const arrived = (method: Requirement['method'], n: number) => {
  const s = n === 1 ? '' : 's';
  if (method === 'SEALED_BID') return `${n} sealed ${n === 1 ? 'bid' : 'bids'} received`;
  if (method === 'RFP') return `${n} proposal${s} received`;
  return method === 'REVERSE_AUCTION' ? `${n} bid${s} received` : `${n} quotation${s} received`;
};

function BidsPanel({ requirement: r, manage, onChange }: { requirement: Requirement; manage: boolean; onChange: () => void }) {
  const bids = useApi<BidsView>(`/requirements/${r.id}/bids`);
  const opened = bids.data && !bids.data.sealed;
  const ev = useApi<EvalView>(opened && bids.data!.count > 0 ? `/requirements/${r.id}/evaluation` : null);
  const now = useNow(1000);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [scoring, setScoring] = useState<EvalRow | null>(null);
  const [score, setScore] = useState({ technicalPass: true, technicalScore: 80, experienceScore: 70, comment: '' });
  const [recommend, setRecommend] = useState<{ bidId: string; note: string } | null>(null);
  const [revisions, setRevisions] = useState<BidRevision[] | null>(null);
  const [clarify, setClarify] = useState<{ bidId: string; vendor: string; message: string } | null>(null);
  const [nego, setNego] = useState<{ deadline: string; note: string } | null>(null);
  const clar = useApi<Clarification[]>(opened && bids.data!.count > 0 ? `/requirements/${r.id}/clarifications` : null);

  if (bids.loading) return <Skeleton as="tableCard" />;
  if (bids.error) return <ErrorBox message={bids.error} />;
  const b = bids.data!;
  if (b.sealed) return (
    <Card>
      <div className="flex flex-col items-center py-8 text-center">
        {r.method === 'SEALED_BID' ? <Lock className="h-10 w-10 text-navy-800" /> : <FileText className="h-10 w-10 text-navy-800" />}
        <p className="mt-3 text-lg font-semibold text-navy-900">{arrived(r.method, b.count)}</p>
        <p className="mt-1 max-w-md text-sm text-slate-500">{r.method === 'SEALED_BID' ? <>Bid contents stay confidential until the opening time. Opens in</> : <>You can read and compare them after bidding closes. Opens in</>} <b>{countdown(b.opensAt, now)}</b> ({dateTime(b.opensAt)}).</p>
      </div>
      {b.auctionBoard && (
        <div className="mx-auto max-w-md">
          <p className="mb-2 text-center text-xs font-semibold text-slate-500">Live reverse auction (anonymised)</p>
          <table className="table-base"><thead><tr><th>Rank</th><th>Bidder</th><th className="text-right">Current total</th></tr></thead><tbody>{b.auctionBoard.map((x, i) => <tr key={x.label}><td>{i + 1}</td><td>{x.label}</td><td className="text-right font-semibold">{money(x.total)}</td></tr>)}</tbody></table>
        </div>
      )}
    </Card>
  );
  if (!b.count) return <Card><Empty title="No bids were received" /></Card>;
  if (ev.loading || !ev.data) return ev.error ? <ErrorBox message={ev.error} /> : <Skeleton as="tableCard" />;
  const e = ev.data;
  const rows = [...e.rows].sort((a, z) => (a.result?.rank ?? 99) - (z.result?.rank ?? 99));
  const lowest = Math.min(...rows.filter((x) => x.bid.status !== 'DISQUALIFIED').map((x) => x.bid.pricing.total));
  const locked = ['AWARDED', 'AWARD_PENDING_APPROVAL', 'CANCELLED', 'COMPLETED'].includes(r.status);
  const shortlisted = rows.filter((x) => x.bid.status === 'SHORTLISTED');
  const negoOpen = r.status === 'NEGOTIATION' && r.negotiation && !r.negotiation.closed;
  const bidAction = async (bidId: string, action: 'shortlist' | 'unshortlist' | 'reject', vendor?: string) => {
    let body = {};
    if (action === 'reject') { const reason = await confirm({ title: `Reject ${vendor}'s quotation?`, body: 'The supplier is notified with your reason. The quotation itself is kept unchanged on record.', reason: true, danger: true, confirmLabel: 'Reject' }); if (!reason) return; body = { reason }; }
    const ok = await act.run(() => api.post(`/requirements/${r.id}/bids/${bidId}/${action}`, body));
    if (ok) { toast(action === 'shortlist' ? 'Shortlisted' : action === 'reject' ? 'Quotation rejected' : 'Removed from shortlist'); ev.reload(); onChange(); }
  };

  return (
    <div className="space-y-6">
      <ScoreBars weights={e.weights} rows={rows.flatMap((x) => (x.result?.technicalPass && x.bid.status !== 'DISQUALIFIED' ? [{ id: x.bid.id, name: x.vendor?.businessName ?? 'Supplier', offer: (x.bid.lines?.length ?? 0) > 1 ? `${x.bid.lines!.length} lines` : `${x.bid.line.brand} ${x.bid.line.model}`, total: x.bid.pricing.total, result: x.result }] : []))} />
      <Card title="Comparative statement" actions={<>
        <Button size="sm" variant="secondary" onClick={() => download(`/requirements/${r.id}/comparative.pdf`, `comparative-${r.reference}.pdf`)}><Download className="h-3.5 w-3.5" />PDF</Button>
      </>}>
        <p className="mb-3 text-xs text-slate-500">Weights — price {e.weights.price}% · technical {e.weights.technical}% · warranty {e.weights.warranty}% · delivery {e.weights.delivery}% · experience {e.weights.experience}%. Technical scores use the average of submitted committee scores (or declared compliance until scored).</p>
        <div className="overflow-x-auto">
          <table className="table-base min-w-[1100px]">
            <thead><tr><th>Rank</th><th>Vendor</th><th>Quoted product</th><th>Compliance</th><th>Qty</th><th className="text-right">Unit price</th><th className="text-right">Discount</th><th className="text-right">Tax</th><th className="text-right">Delivery + other</th><th className="text-right">Landed total</th><th>Warranty</th><th>Lead time</th><th>Payment</th><th>Rating</th><th>Docs</th><th className="text-right">Score</th><th /></tr></thead>
            <tbody>
              {rows.map((x) => {
                const p = x.bid.pricing;
                const recommended = e.evaluation?.recommendedBidId === x.bid.id;
                return (
                  <tr key={x.bid.id} className={recommended ? 'bg-emerald-50/60' : x.bid.status === 'DISQUALIFIED' ? 'opacity-60' : ''}>
                    <td className="font-bold">{x.result?.rank === 1 && x.result.technicalPass ? <Trophy className="h-4 w-4 text-amber-500" /> : x.result?.rank}</td>
                    <td><p className="font-semibold text-navy-900">{x.vendor?.businessName}</p><p className="text-xs text-slate-500">{x.bid.quotationRef} · v{x.bid.version}</p><StatusBadge status={x.vendor?.status ?? 'UNKNOWN'} /></td>
                    <td>{(x.bid.lines?.length ?? 0) > 1 ? <><b>{x.bid.lines!.length} lines</b><ul className="max-w-[220px] text-xs text-slate-500">{x.bid.lines!.map((l) => <li key={l.itemId}>{l.quantity} × {l.brand} {l.model} @ {money(l.unitPrice)}</li>)}</ul></> : <>{x.bid.line.brand} {x.bid.line.model}<p className="max-w-[200px] text-xs text-slate-500">{x.bid.line.specifications}</p></>}{x.bid.status === 'SHORTLISTED' && <div><Badge color="teal">Shortlisted</Badge></div>}{x.bid.status === 'REJECTED' && <p className="text-xs text-rose-600">Rejected: {x.bid.rejectionReason}</p>}{x.bid.negotiationRound && <p className="text-xs text-brand-700">Negotiated offer (round {x.bid.negotiationRound})</p>}</td>
                    <td><Badge color={x.bid.line.compliance === 'FULL' ? 'green' : x.bid.line.compliance === 'PARTIAL' ? 'amber' : 'red'}>{label(x.bid.line.compliance)}</Badge>{x.bid.status === 'DISQUALIFIED' && <p className="mt-1 text-xs text-rose-600">Disqualified: {x.bid.disqualificationReason}</p>}</td>
                    <td>{(x.bid.lines?.length ?? 0) > 1 ? x.bid.lines!.reduce((s, l) => s + l.quantity, 0) : x.bid.line.quantity}</td>
                    <td className="text-right">{(x.bid.lines?.length ?? 0) > 1 ? '—' : money(x.bid.line.unitPrice)}</td>
                    <td className="text-right">{money(p.discount)}</td>
                    <td className="text-right">{money(p.tax)}</td>
                    <td className="text-right">{money(p.shipping + p.additionalCosts)}</td>
                    <td className="text-right font-bold text-navy-900">{money(p.total)}{p.total === lowest && <div><Badge color="blue">Lowest</Badge></div>}</td>
                    <td>{x.bid.warrantyMonths} mo</td>
                    <td>{x.bid.deliveryDays} days</td>
                    <td className="text-xs">{x.bid.paymentTerms}</td>
                    <td>{x.vendor?.rating.toFixed(1)}<p className="text-xs text-slate-500">{x.vendor?.yearsInBusiness}y · {x.vendor?.completedContracts} jobs</p></td>
                    <td>{x.bid.documents.length ? x.bid.documents.map((d) => <button key={d.fileId} title={d.type} className="block text-xs text-brand-700 hover:underline" onClick={() => download(`/files/${d.fileId}`, d.fileName)}><FileText className="mr-1 inline h-3 w-3" />{d.type}</button>) : <span className="text-xs text-slate-400">None</span>}</td>
                    <td className="text-right font-bold">{x.result?.technicalPass ? x.result.weightedTotal.toFixed(2) : <span className="text-rose-600">Fail</span>}</td>
                    <td className="space-y-1 whitespace-nowrap">
                      {recommended && <Badge color="green"><Award className="h-3 w-3" />Recommended</Badge>}
                      {!locked && e.canScore && x.bid.status !== 'DISQUALIFIED' && <Button size="sm" variant="secondary" onClick={() => { const mine = e.myScores.find((s) => s.bidId === x.bid.id); setScore(mine ? { technicalPass: mine.technicalPass, technicalScore: mine.technicalScore, experienceScore: mine.experienceScore, comment: mine.comment } : { technicalPass: x.bid.line.compliance !== 'NON_COMPLIANT', technicalScore: 80, experienceScore: 70, comment: '' }); setScoring(x); }}>{e.myScores.find((s) => s.bidId === x.bid.id)?.submitted ? 'View score' : 'Score'}</Button>}
                      {manage && !locked && ['LOCKED', 'SUBMITTED'].includes(x.bid.status) && <Button size="sm" variant="secondary" onClick={() => bidAction(x.bid.id, 'shortlist')}>Shortlist</Button>}
                      {manage && !locked && x.bid.status === 'SHORTLISTED' && !negoOpen && <Button size="sm" variant="ghost" onClick={() => bidAction(x.bid.id, 'unshortlist')}>Unshortlist</Button>}
                      {manage && !locked && ['LOCKED', 'SUBMITTED', 'SHORTLISTED'].includes(x.bid.status) && <Button size="sm" variant="ghost" onClick={() => setClarify({ bidId: x.bid.id, vendor: x.vendor?.businessName ?? 'supplier', message: '' })}>Ask</Button>}
                      {manage && !locked && ['LOCKED', 'SUBMITTED', 'SHORTLISTED'].includes(x.bid.status) && <Button size="sm" variant="ghost" className="text-rose-700" onClick={() => bidAction(x.bid.id, 'reject', x.vendor?.businessName)}>Reject</Button>}
                      <Button size="sm" variant="ghost" onClick={async () => setRevisions(await api.get<BidRevision[]>(`/bids/${x.bid.id}/revisions`))}>History</Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {manage && !locked && e.canRecommend && (
          <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
            <Button variant="red" onClick={() => setRecommend({ bidId: rows.find((x) => x.result?.technicalPass)?.bid.id ?? '', note: '' })}><Award className="h-4 w-4" />Recommend award</Button>
            <Select className="max-w-xs" value="" aria-label="Disqualify a bid" onChange={async (ev2) => { const bidId = ev2.target.value; if (!bidId) return; const reason = await confirm({ title: 'Disqualify bid?', body: 'The original bid is preserved; the reason is recorded in the audit log.', reason: true, danger: true, confirmLabel: 'Disqualify' }); if (reason) { const ok = await act.run(() => api.post(`/requirements/${r.id}/bids/${bidId}/disqualify`, { reason })); if (ok) { toast('Bid disqualified'); ev.reload(); } } }}>
              <option value="">Disqualify a bid…</option>{rows.filter((x) => x.bid.status !== 'DISQUALIFIED').map((x) => <option key={x.bid.id} value={x.bid.id}>{x.vendor?.businessName}</option>)}
            </Select>
          </div>
        )}
        <ErrorBox message={act.error} />
      </Card>

      {manage && !locked && r.method !== 'REVERSE_AUCTION' && (shortlisted.length > 0 || negoOpen) && (
        <Card title="Negotiation">
          {negoOpen ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">Round {r.negotiation!.round} open until <b>{dateTime(r.negotiation!.deadline)}</b>. {shortlisted.filter((x) => x.bid.negotiationRound === r.negotiation!.round).length} of {shortlisted.length} shortlisted supplier(s) have responded.</p>
              <Button variant="secondary" busy={act.busy} onClick={async () => { if (await confirm({ title: 'Close this negotiation round?', body: 'Suppliers who have not responded keep their earlier offer.' })) { const ok = await act.run(() => api.post(`/requirements/${r.id}/negotiation/close`)); if (ok) { toast('Negotiation closed'); ev.reload(); onChange(); } } }}>Close round</Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">{shortlisted.length} supplier(s) shortlisted. Invite them to submit one improved final offer before a deadline. Prices can only go down; original quotations stay on record.</p>
              <Button onClick={() => setNego({ deadline: new Date(Date.now() + 2 * 864e5).toISOString(), note: '' })}>Open negotiation round</Button>
            </div>
          )}
        </Card>
      )}

      {Boolean(clar.data?.length) && (
        <Card title={`Clarifications with suppliers (${clar.data!.length})`}>
          <ul className="space-y-3 text-sm">{clar.data!.map((c) => (
            <li key={c.id} className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs text-slate-500">To {rows.find((x) => x.bid.id === c.bidId)?.vendor?.businessName} · {dateTime(c.createdAt)}</p>
              <p className="font-medium text-navy-900">{c.message}</p>
              {c.response ? <p className="mt-2 rounded bg-brand-50 p-2"><b className="text-brand-700">Response:</b> {c.response}</p> : <p className="mt-1 text-xs text-slate-500">Awaiting response</p>}
            </li>
          ))}</ul>
        </Card>
      )}

      <Modal open={Boolean(clarify)} onClose={() => setClarify(null)} title={`Ask ${clarify?.vendor ?? ''} for clarification`} footer={<><Button variant="secondary" onClick={() => setClarify(null)}>Cancel</Button><Button busy={act.busy} disabled={(clarify?.message.trim().length ?? 0) < 5} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/bids/${clarify!.bidId}/clarifications`, { message: clarify!.message })); if (ok) { toast('Clarification sent'); setClarify(null); clar.reload(); } }}>Send</Button></>}>
        {clarify && <><Textarea value={clarify.message} onChange={(x) => setClarify({ ...clarify, message: x.target.value })} placeholder="e.g. Please confirm the warranty is onsite and covers parts and labour." /><p className="mt-2 text-xs text-slate-500">Only this supplier sees the question. Their quotation cannot be changed through a clarification.</p><ErrorBox message={act.error} /></>}
      </Modal>

      <Modal open={Boolean(nego)} onClose={() => setNego(null)} title="Open a negotiation round" footer={<><Button variant="secondary" onClick={() => setNego(null)}>Cancel</Button><Button busy={act.busy} disabled={(nego?.note.trim().length ?? 0) < 5} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/negotiation`, nego)); if (ok) { toast('Negotiation opened. Shortlisted suppliers were notified.'); setNego(null); ev.reload(); onChange(); } }}>Open round</Button></>}>
        {nego && <div className="space-y-3">
          <Field label="Suppliers must reply by"><Input type="datetime-local" value={toLocalInput(nego.deadline)} onChange={(x) => setNego({ ...nego, deadline: fromLocalInput(x.target.value) })} /></Field>
          <Field label="Message to shortlisted suppliers"><Textarea value={nego.note} onChange={(x) => setNego({ ...nego, note: x.target.value })} placeholder="e.g. Please submit your best and final price, including delivery to our office." /></Field>
          <p className="text-xs text-slate-500">All shortlisted suppliers get the same message and deadline.</p>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>

      {e.evaluation?.recommendationNote && <Card title="Award recommendation"><p className="text-sm text-slate-700">{e.evaluation.recommendationNote}</p><p className="mt-2"><StatusBadge status={e.evaluation.status} /></p></Card>}

      <Card title={`Evaluator scores (${e.scores.filter((s) => s.submitted).length} submitted)`}>
        {e.scores.length ? (
          <table className="table-base"><thead><tr><th>Evaluator</th><th>Vendor</th><th>Technical</th><th>Tech. score</th><th>Experience</th><th>Comment</th><th>Status</th></tr></thead>
            <tbody>{e.scores.map((s) => <tr key={s.id}><td>{s.evaluatorName}</td><td>{e.rows.find((x) => x.bid.id === s.bidId)?.vendor?.businessName}</td><td>{s.technicalPass ? <Badge color="green">Pass</Badge> : <Badge color="red">Fail</Badge>}</td><td>{s.technicalScore}</td><td>{s.experienceScore}</td><td className="text-xs">{s.comment}</td><td>{s.submitted ? <Badge color="green">Submitted</Badge> : <Badge>Draft</Badge>}</td></tr>)}</tbody>
          </table>) : <Empty title="No scores yet">Evaluation committee members score each bid. Submitted scores cannot be changed.</Empty>}
      </Card>

      <Modal open={Boolean(scoring)} onClose={() => setScoring(null)} title={`Score: ${scoring?.vendor?.businessName ?? ''}`} footer={(() => {
        const submitted = e.myScores.find((s) => s.bidId === scoring?.bid.id)?.submitted;
        const save = async (submit: boolean) => { const ok = await act.run(() => api.put(`/requirements/${r.id}/evaluation/scores/${scoring!.bid.id}`, { ...score, submit })); if (ok) { toast(submit ? 'Score submitted' : 'Draft saved'); setScoring(null); ev.reload(); } };
        return submitted ? <Button onClick={() => setScoring(null)}>Close</Button> : <><Button variant="secondary" busy={act.busy} onClick={() => save(false)}>Save draft</Button><Button busy={act.busy} onClick={async () => { if (await confirm({ title: 'Submit score?', body: 'Submitted evaluations cannot be modified.' })) save(true); }}>Submit</Button></>;
      })()}>
        {scoring && <div className="space-y-3">
          <p className="text-sm text-slate-600">{scoring.bid.line.productOffered} · {scoring.bid.line.model}</p>
          <p className="rounded bg-slate-50 p-2 text-xs text-slate-600">{scoring.bid.technicalProposal ?? 'No technical proposal provided.'}</p>
          <Field label="Technical compliance"><Select value={score.technicalPass ? 'pass' : 'fail'} onChange={(x) => setScore({ ...score, technicalPass: x.target.value === 'pass' })}><option value="pass">Pass — meets mandatory requirements</option><option value="fail">Fail — does not meet mandatory requirements</option></Select></Field>
          <Field label="Technical score (0–100)"><Input type="number" min={0} max={100} value={score.technicalScore} onChange={(x) => setScore({ ...score, technicalScore: Number(x.target.value) })} /></Field>
          <Field label="Vendor experience score (0–100)"><Input type="number" min={0} max={100} value={score.experienceScore} onChange={(x) => setScore({ ...score, experienceScore: Number(x.target.value) })} /></Field>
          <Field label="Comments"><Textarea value={score.comment} onChange={(x) => setScore({ ...score, comment: x.target.value })} /></Field>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>

      <Modal open={Boolean(recommend)} onClose={() => setRecommend(null)} title="Recommend award" footer={<><Button variant="secondary" onClick={() => setRecommend(null)}>Cancel</Button><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/recommend`, recommend)); if (ok) { toast('Recommendation sent for approval'); setRecommend(null); ev.reload(); onChange(); } }}>Send for approval</Button></>}>
        {recommend && <div className="space-y-3">
          <Field label="Recommended bid"><Select value={recommend.bidId} onChange={(x) => setRecommend({ ...recommend, bidId: x.target.value })}>{rows.filter((x) => x.result?.technicalPass).map((x) => <option key={x.bid.id} value={x.bid.id}>#{x.result?.rank} {x.vendor?.businessName} — {money(x.bid.pricing.total)} (score {x.result?.weightedTotal})</option>)}</Select></Field>
          <Field label="Justification" error={act.fieldErrors.note}><Textarea value={recommend.note} onChange={(x) => setRecommend({ ...recommend, note: x.target.value })} placeholder="Why this offer gives the best value" /></Field>
          <Notice>An approving authority must approve before the purchase order is generated.</Notice>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>

      <Modal open={Boolean(revisions)} onClose={() => setRevisions(null)} title="Bid submission history" wide>
        <table className="table-base"><thead><tr><th>Version</th><th>Action</th><th>Time</th><th className="text-right">Unit price</th><th className="text-right">Total</th><th>Warranty</th><th>Lead</th></tr></thead>
          <tbody>{revisions?.map((v) => <tr key={v.id}><td>v{v.version}</td><td>{label(v.action)}</td><td>{dateTime(v.createdAt)}</td><td className="text-right">{money(v.snapshot.line.unitPrice)}</td><td className="text-right">{money(v.snapshot.pricing.total)}</td><td>{v.snapshot.warrantyMonths} mo</td><td>{v.snapshot.deliveryDays} d</td></tr>)}</tbody>
        </table>
      </Modal>
      {dialog}
    </div>
  );
}
