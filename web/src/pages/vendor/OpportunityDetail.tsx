import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Clock, Gavel, Lock, Paperclip, TrendingDown, Upload } from 'lucide-react';
import { api, download, uploadFile } from '../../lib/api';
import { useAction, useApi, useNow } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { countdown, date, dateTime, label, money } from '../../lib/format';
import { calcBidPricing, calcBidPricingLines } from '@shared/calc';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Notice, PageHeader, SampleTag, Select, Spinner, StatusBadge, Tabs, Textarea, useConfirm, useToast } from '../../components/ui';
import { FeeNotice } from '../../components/fees';
import { VerifyBanner } from '../account/Account';
import type { Bid, BidLine, BidRevision, Clarification, Requirement, RequirementAmendment, RequirementItem } from '@shared/types';

type VReq = Pick<Requirement, 'id' | 'reference' | 'title' | 'description' | 'specifications' | 'quantity' | 'unit' | 'deliveryLocation' | 'deliveryDeadline' | 'bidOpeningAt' | 'bidDeadline' | 'warrantyRequirement' | 'requiredDocuments' | 'specialConditions' | 'attachments' | 'method' | 'allowBidEdits' | 'allowWithdrawal' | 'auction' | 'weights' | 'status' | 'budgetType' | 'sample' | 'preferredBrand' | 'alternativeBrandsAllowed' | 'minimumSpecifications'> & { items?: (Omit<RequirementItem, 'estimatedUnitPrice'> & { estimatedUnitPrice?: number | null })[]; negotiation?: { round: number; deadline: string; note: string } | null; estimatedBudget: number | null; estimatedUnitPrice: number | null; categoryName?: string };
interface OppDetail { requirement: VReq; eligible: boolean; ineligibleReason?: string; invitation: { status: string } | null; questions: { id: string; question: string; answer?: string; answeredAt?: string; createdAt: string; mine: boolean }[]; amendments: RequirementAmendment[]; serverTime: string }
interface MyBid { bid: Bid | null; revisions: BidRevision[]; auction: { lowestTotal: number | null; myRank: number | null; participants: number } | null; clarifications?: Clarification[]; negotiation?: { round: number; deadline: string; note: string } | null; serverTime: string }

type LineForm = Omit<BidLine, 'manufacturer'> & { manufacturer: string };
const blankLine = (itemId: string, qty: number): LineForm => ({ itemId, productOffered: '', brand: '', manufacturer: '', model: '', specifications: '', compliance: 'FULL', quantity: qty, availableStock: qty, unitPrice: 0 });

function ClarificationReply({ c, onDone }: { c: Clarification; onDone: () => void }) {
  const [text, setText] = useState('');
  const act = useAction();
  return (
    <div className="mt-2 flex gap-2">
      <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your response to the buyer" />
      <Button busy={act.busy} disabled={text.trim().length < 2} onClick={async () => { const ok = await act.run(() => api.post(`/clarifications/${c.id}/respond`, { response: text })); if (ok) onDone(); }}>Send</Button>
    </div>
  );
}

function NegotiationPanel({ r, bid, n, onDone }: { r: { id: string; items?: { id: string; name: string; quantity: number; unit: string }[] }; bid: Bid; n: { round: number; deadline: string; note: string }; onDone: () => void }) {
  const lines = bid.lines?.length ? bid.lines : [{ ...bid.line, itemId: bid.line.itemId ?? 'item1' }];
  const [prices, setPrices] = useState<Record<string, number>>(Object.fromEntries(lines.map((l) => [l.itemId ?? 'item1', l.unitPrice])));
  const [discount, setDiscount] = useState(bid.pricing.discount);
  const [note, setNote] = useState('');
  const act = useAction();
  const toast = useToast();
  const preview = calcBidPricingLines(lines.map((l) => ({ ...l, unitPrice: prices[l.itemId ?? 'item1'] ?? l.unitPrice })), { discount, taxPercent: bid.pricing.taxPercent, shipping: bid.pricing.shipping, additionalCosts: bid.pricing.additionalCosts });
  const done = bid.negotiationRound === n.round;
  return (
    <Card className="my-5 border-warning" title={`Negotiation round ${n.round} · reply by ${dateTime(n.deadline)}`}>
      <p className="mb-3 rounded bg-amber-50 p-2 text-sm text-amber-900"><b>Buyer:</b> {n.note}</p>
      {done ? <Notice tone="green">You submitted your offer for this round. The buyer will review it.</Notice> : (
        <>
          <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Item</th><th>Qty</th><th>Current unit price</th><th>New unit price</th></tr></thead><tbody>
            {lines.map((l) => { const id = l.itemId ?? 'item1'; const item = r.items?.find((i) => i.id === id); return <tr key={id}><td>{item?.name ?? l.productOffered}</td><td>{l.quantity}</td><td>{money(l.unitPrice)}</td><td><Input type="number" min={0} max={l.unitPrice} value={prices[id]} onChange={(e) => setPrices({ ...prices, [id]: Number(e.target.value) })} className="w-32" /></td></tr>; })}
          </tbody></table></div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Discount (amount)"><Input type="number" min={0} value={discount} onChange={(e) => setDiscount(Number(e.target.value))} /></Field>
            <Field label="Note to buyer (optional)" className="sm:col-span-2"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
          <p className="mt-2 text-sm">Current total {money(bid.pricing.total)} → new total <b>{money(preview.total)}</b></p>
          <ErrorBox message={act.error} />
          <Button className="mt-3" variant="accent" busy={act.busy} disabled={preview.total > bid.pricing.total} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/my-bid/negotiated-offer`, { unitPrices: prices, discount, note: note || undefined })); if (ok) { toast('Negotiated offer submitted'); onDone(); } }}>Submit final offer</Button>
          <p className="mt-2 text-xs text-slate-500">One offer per round. Prices can only go down. Your original quotation stays on record.</p>
        </>
      )}
    </Card>
  );
}

const emptyForm = (qty: number) => ({
  line: { productOffered: '', brand: '', manufacturer: '', model: '', specifications: '', compliance: 'FULL' as 'FULL' | 'PARTIAL' | 'NON_COMPLIANT', quantity: qty, availableStock: qty, unitPrice: 0 },
  discount: 0, taxPercent: 13, shipping: 0, additionalCosts: 0, warrantyMonths: 12, deliveryDays: 14, paymentTerms: '30 days after acceptance', validityDays: 60,
  technicalProposal: '', financialProposal: '', remarks: '', documents: [] as { fileId: string; fileName: string; type: string }[],
});

export default function OpportunityDetail() {
  const { id } = useParams();
  const opp = useApi<OppDetail>(`/opportunities/${id}`);
  const mine = useApi<MyBid>(`/requirements/${id}/my-bid`);
  const { user } = useAuth();
  const [tab, setTab] = useState<'details' | 'bid' | 'questions' | 'history'>('details');
  const [form, setForm] = useState(emptyForm(1));
  const [lines, setLines] = useState<LineForm[]>([]);
  const [docType, setDocType] = useState('');
  const [question, setQuestion] = useState('');
  const [newPrice, setNewPrice] = useState(0);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const now = useNow(1000);
  const skew = useMemo(() => (opp.data ? Date.parse(opp.data.serverTime) - Date.now() : 0), [opp.data]);

  useEffect(() => {
    const b = mine.data?.bid;
    const items = opp.data?.requirement.items ?? [];
    if (items.length > 1) setLines(items.map((it) => { const l = b?.lines?.find((x) => x.itemId === it.id); return l ? { ...l, manufacturer: l.manufacturer ?? '' } : blankLine(it.id, it.quantity); }));
    if (b) setForm({ line: { ...b.line, manufacturer: b.line.manufacturer ?? '' }, discount: b.pricing.discount, taxPercent: b.pricing.taxPercent, shipping: b.pricing.shipping, additionalCosts: b.pricing.additionalCosts, warrantyMonths: b.warrantyMonths, deliveryDays: b.deliveryDays, paymentTerms: b.paymentTerms, validityDays: b.validityDays, technicalProposal: b.technicalProposal ?? '', financialProposal: b.financialProposal ?? '', remarks: b.remarks ?? '', documents: b.documents });
    else if (opp.data) setForm(emptyForm(opp.data.requirement.quantity));
    if (b) setNewPrice(Math.max(0, b.line.unitPrice - 1));
  }, [mine.data, opp.data]);

  const multi = (opp.data?.requirement.items?.length ?? 0) > 1;
  const pricing = useMemo(() => multi
    ? calcBidPricingLines(lines, { discount: form.discount, taxPercent: form.taxPercent, shipping: form.shipping, additionalCosts: form.additionalCosts })
    : calcBidPricing({ quantity: form.line.quantity, unitPrice: form.line.unitPrice, discount: form.discount, taxPercent: form.taxPercent, shipping: form.shipping, additionalCosts: form.additionalCosts }), [form, lines, multi]);
  const setL = (i: number, patch: Partial<LineForm>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  if (opp.loading) return <Spinner />;
  if (opp.error || !opp.data) return <ErrorBox message={opp.error} />;
  const { requirement: r, eligible, ineligibleReason, invitation } = opp.data;
  const bid = mine.data?.bid ?? null;
  const serverNow = now + skew;
  const open = ['OPEN_FOR_BIDDING', 'CLOSING_SOON', 'PUBLISHED', 'REOPENED'].includes(r.status) && serverNow < Date.parse(r.bidDeadline);
  const editable = open && eligible && (!bid || bid.status === 'DRAFT' || bid.status === 'WITHDRAWN' || (bid.status === 'SUBMITTED' && r.allowBidEdits && !(r.method === 'REVERSE_AUCTION' && r.auction && serverNow >= Date.parse(r.auction.startAt))));
  const auctionLive = r.method === 'REVERSE_AUCTION' && r.auction && serverNow >= Date.parse(r.auction.startAt) && serverNow < Date.parse(r.auction.endAt);
  const setLine = (k: keyof typeof form.line, v: string | number) => setForm({ ...form, line: { ...form.line, [k]: v } });
  const num = (k: 'discount' | 'taxPercent' | 'shipping' | 'additionalCosts' | 'warrantyMonths' | 'deliveryDays' | 'validityDays') => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: Number(e.target.value) });
  const fe = act.fieldErrors;
  const reloadAll = () => { mine.reload(); opp.reload(); };

  const saveBid = async (submit: boolean) => {
    if (submit && !(await confirm({ title: bid?.status === 'SUBMITTED' ? 'Submit revised quotation?' : 'Submit quotation?', body: <>Final quotation <b>{money(pricing.total)}</b>. Each submission is timestamped and versioned. {r.allowBidEdits ? 'You can revise until the deadline.' : 'This requirement does not allow revisions.'}</> }))) return;
    const body = multi ? { ...form, line: undefined, lines, submit } : { ...form, submit };
    const ok = await act.run(() => api.put(`/requirements/${r.id}/my-bid`, body));
    if (ok) { toast(submit ? 'Quotation submitted' : 'Draft saved'); reloadAll(); }
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <PageHeader back="/vendor/opportunities" title={<span className="flex flex-wrap items-center gap-2">{r.title}<StatusBadge status={r.status} /><SampleTag show={r.sample} /></span>} subtitle={<>{r.reference} · {r.categoryName} · {label(r.method)}</>} />
      <VerifyBanner />
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <div className="card p-4"><p className="text-xs text-slate-500 uppercase">Closes in</p><p className="flex items-center gap-1 text-lg font-bold text-navy-900"><Clock className="h-4 w-4" />{countdown(r.bidDeadline, serverNow)}</p><p className="text-xs text-slate-500">{dateTime(r.bidDeadline)} (server time)</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500 uppercase">Quantity</p><p className="text-lg font-bold text-navy-900">{multi ? `${r.items!.length} items` : `${r.quantity} ${r.unit}`}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500 uppercase">Budget</p><p className="text-lg font-bold text-navy-900">{r.estimatedBudget ? money(r.estimatedBudget) : 'Not disclosed'}</p></div>
        <div className="card p-4"><p className="text-xs text-slate-500 uppercase">Your bid</p><p className="text-lg font-bold text-navy-900">{bid ? <span className="flex items-center gap-2">{money(bid.pricing.total)} <StatusBadge status={bid.status} /></span> : 'Not started'}</p>{bid && <p className="text-xs text-slate-500">v{bid.version} · {bid.quotationRef}</p>}</div>
      </div>
      {!eligible && <Notice tone="amber">{ineligibleReason}</Notice>}
      {invitation?.status === 'SENT' && open && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-100 bg-brand-50 p-4">
          <p className="text-sm text-navy-900">You were invited to quote for this requirement. Will you participate?</p>
          <div className="flex gap-2"><Button size="sm" variant="accent" onClick={async () => { await act.run(() => api.post(`/opportunities/${r.id}/respond`, { accept: true })); reloadAll(); }}>Accept</Button><Button size="sm" variant="secondary" onClick={async () => { if (await confirm({ title: 'Decline invitation?', body: 'You will not be able to bid on this requirement.', danger: true })) { await act.run(() => api.post(`/opportunities/${r.id}/respond`, { accept: false })); reloadAll(); } }}>Decline</Button></div>
        </div>
      )}
      {bid?.status === 'AWARDED' && <Notice tone="green">Congratulations — your quotation was awarded. Check Purchase orders.</Notice>}
      {bid?.status === 'NOT_SELECTED' && <Notice>Another offer was selected for this requirement. Thank you for participating.</Notice>}
      {bid?.status === 'SHORTLISTED' && !mine.data?.negotiation && <Notice tone="green">Your quotation is shortlisted. The buyer may ask for clarification or open a negotiation round.</Notice>}
      {bid?.status === 'REJECTED' && <Notice tone="amber">The buyer did not accept this quotation.{bid.rejectionReason && <> Reason: {bid.rejectionReason}</>}</Notice>}
      {bid && mine.data?.negotiation && <NegotiationPanel r={r} bid={bid} n={mine.data.negotiation} onDone={reloadAll} />}
      {Boolean(mine.data?.clarifications?.length) && (
        <Card className="my-5" title="Clarification requests from the buyer">
          <div className="space-y-3">{mine.data!.clarifications!.map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-200 p-3 text-sm">
              <p className="text-xs text-slate-500">{dateTime(c.createdAt)}</p>
              <p className="font-medium text-navy-900">{c.message}</p>
              {c.response ? <p className="mt-2 rounded bg-brand-50 p-2"><b className="text-brand-700">Your response:</b> {c.response}</p> : <ClarificationReply c={c} onDone={mine.reload} />}
            </div>
          ))}</div>
        </Card>
      )}
      <ErrorBox message={act.error} />

      {auctionLive && bid?.status === 'SUBMITTED' && mine.data?.auction && (
        <Card className="my-5 border-brand-500" title={<span className="flex items-center gap-2"><Gavel className="h-4 w-4 text-brand-600" />Live reverse auction · ends in {countdown(r.auction!.endAt, serverNow)}</span>}>
          <div className="grid gap-4 sm:grid-cols-4">
            <div><p className="text-xs text-slate-500 uppercase">Your rank</p><p className="text-3xl font-extrabold text-navy-900">#{mine.data.auction.myRank} <span className="text-sm font-normal text-slate-500">of {mine.data.auction.participants}</span></p></div>
            <div><p className="text-xs text-slate-500 uppercase">Current best total</p><p className="text-xl font-bold text-navy-900">{money(mine.data.auction.lowestTotal)}</p></div>
            <div><p className="text-xs text-slate-500 uppercase">Your total</p><p className="text-xl font-bold text-navy-900">{money(bid.pricing.total)}</p><p className="text-xs text-slate-500">Min decrement {money(r.auction!.minDecrement)}</p></div>
            <div className="flex items-end gap-2">
              <Field label="New unit price"><Input type="number" value={newPrice} onChange={(e) => setNewPrice(Number(e.target.value))} /></Field>
              <Button variant="accent" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/my-bid/decrement`, { unitPrice: newPrice })); if (ok) { toast('New offer placed'); mine.reload(); } }}><TrendingDown className="h-4 w-4" />Bid</Button>
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">Competitor identities and individual prices are never shown. Every offer is recorded in the audit log.</p>
        </Card>
      )}

      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'details', label: 'Requirement' }, { id: 'bid', label: bid ? 'My quotation' : 'Submit quotation' }, { id: 'questions', label: `Clarifications (${opp.data.questions.length})` }, { id: 'history', label: `History & amendments` }]} />

      {tab === 'details' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Card title="Description"><p className="text-sm whitespace-pre-line text-slate-700">{r.description}</p></Card>
            {multi && <Card title="Items requested"><table className="table-base"><thead><tr><th>Item</th><th>Quantity</th><th>Specifications</th><th>Est. unit price</th></tr></thead><tbody>{r.items!.map((i) => <tr key={i.id}><td className="font-medium">{i.name}{i.preferredBrand && <div className="text-xs text-slate-500">Preferred: {i.preferredBrand}</div>}</td><td>{i.quantity} {i.unit}</td><td>{i.specifications}</td><td>{i.estimatedUnitPrice ? money(i.estimatedUnitPrice) : '—'}</td></tr>)}</tbody></table></Card>}
            {r.specifications.length > 0 && <Card title="Technical specifications"><table className="table-base"><tbody>{r.specifications.map((s) => <tr key={s.key}><th className="w-1/3 !bg-white !normal-case !text-slate-500">{s.key}</th><td>{s.value}</td></tr>)}</tbody></table></Card>}
            {(r.preferredBrand || r.minimumSpecifications) && <Card title="Brand & minimum specifications"><KeyValue items={[['Preferred brand', r.preferredBrand ? `${r.preferredBrand}${r.alternativeBrandsAllowed ? ' (equivalent alternatives accepted)' : ' only'}` : 'Any'], ['Minimum specifications', r.minimumSpecifications ?? '—']]} /></Card>}
            {r.specialConditions && <Card title="Special conditions"><p className="text-sm text-slate-700">{r.specialConditions}</p></Card>}
          </div>
          <div className="space-y-6">
            <Card title="Terms"><KeyValue items={[['Delivery to', r.deliveryLocation], ['Deliver by', date(r.deliveryDeadline)], ['Bid opening', dateTime(r.bidOpeningAt)], ['Warranty', r.warrantyRequirement], ['Revisions allowed', r.allowBidEdits ? 'Yes' : 'No'], ['Withdrawal allowed', r.allowWithdrawal ? 'Yes' : 'No'], ['Required documents', r.requiredDocuments.join(', ') || 'None'], ...(r.auction ? [['Auction', `${dateTime(r.auction.startAt)} → ${dateTime(r.auction.endAt)}`]] as [string, string][] : [])]} /></Card>
            <Card title="How bids are evaluated"><ul className="space-y-1 text-sm">{Object.entries(r.weights).map(([k, v]) => <li key={k} className="flex justify-between"><span className="capitalize">{k}</span><b>{v}%</b></li>)}</ul><p className="mt-2 text-xs text-slate-500">The lowest price does not automatically win.</p></Card>
            {r.attachments.length > 0 && <Card title="Attachments"><ul className="space-y-1 text-sm">{r.attachments.map((a) => <li key={a.fileId}><button className="inline-flex items-center gap-1 text-brand-700 hover:underline" onClick={() => download(`/files/${a.fileId}`, a.fileName)}><Paperclip className="h-3 w-3" />{a.fileName}</button></li>)}</ul></Card>}
          </div>
        </div>
      )}

      {tab === 'bid' && (
        !eligible && !bid ? <Card><Empty title="You can't bid on this requirement">{ineligibleReason}</Empty></Card> : (
          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              {!editable && <Notice tone="amber"><Lock className="mr-1 inline h-4 w-4" />{!open ? 'Bidding is closed — your bid is locked.' : bid?.status === 'SUBMITTED' && !r.allowBidEdits ? 'This requirement does not allow revisions.' : auctionLive ? 'The auction is live — use the auction panel to lower your price.' : 'This bid cannot be edited.'}</Notice>}
              {multi && (
                <Card title="Price each item">
                  <fieldset disabled={!editable} className="space-y-3">
                    {lines.map((l, i) => { const it = r.items![i]; return (
                      <div key={l.itemId} className="rounded-lg border border-slate-200 p-3">
                        <p className="mb-2 text-sm font-semibold text-navy-900">{i + 1}. {it?.name} <span className="font-normal text-slate-500">· {it?.quantity} {it?.unit}</span></p>
                        <div className="grid gap-2 md:grid-cols-6">
                          <Field label="Product offered" className="md:col-span-2"><Input value={l.productOffered} onChange={(e) => setL(i, { productOffered: e.target.value })} /></Field>
                          <Field label="Brand"><Input value={l.brand} onChange={(e) => setL(i, { brand: e.target.value })} /></Field>
                          <Field label="Model"><Input value={l.model} onChange={(e) => setL(i, { model: e.target.value })} /></Field>
                          <Field label="Quantity"><Input type="number" min={it?.quantity} value={l.quantity} onChange={(e) => setL(i, { quantity: Number(e.target.value) })} /></Field>
                          <Field label="Unit price"><Input type="number" min={0} value={l.unitPrice} onChange={(e) => setL(i, { unitPrice: Number(e.target.value) })} /></Field>
                          <Field label="Compliance" className="md:col-span-2"><Select value={l.compliance} onChange={(e) => setL(i, { compliance: e.target.value as LineForm['compliance'] })}><option value="FULL">Fully compliant</option><option value="PARTIAL">Partially compliant</option><option value="NON_COMPLIANT">Not compliant</option></Select></Field>
                          <Field label="Available stock"><Input type="number" min={0} value={l.availableStock} onChange={(e) => setL(i, { availableStock: Number(e.target.value) })} /></Field>
                          <Field label="Offered specifications" className="md:col-span-3"><Input value={l.specifications} onChange={(e) => setL(i, { specifications: e.target.value })} /></Field>
                        </div>
                        <p className="mt-1 text-right text-xs text-slate-500">Line total {money(l.quantity * l.unitPrice)}</p>
                      </div>
                    ); })}
                  </fieldset>
                </Card>
              )}
              {!multi && <Card title="Offered product">
                <fieldset disabled={!editable} className="grid gap-4 md:grid-cols-2">
                  <Field label="Product offered" error={fe.line}><Input value={form.line.productOffered} onChange={(e) => setLine('productOffered', e.target.value)} /></Field>
                  <Field label="Brand"><Input value={form.line.brand} onChange={(e) => setLine('brand', e.target.value)} /></Field>
                  <Field label="Manufacturer"><Input value={form.line.manufacturer} onChange={(e) => setLine('manufacturer', e.target.value)} /></Field>
                  <Field label="Model"><Input value={form.line.model} onChange={(e) => setLine('model', e.target.value)} /></Field>
                  <Field label="Offered specifications" className="md:col-span-2"><Textarea value={form.line.specifications} onChange={(e) => setLine('specifications', e.target.value)} /></Field>
                  <Field label="Compliance with specifications"><Select value={form.line.compliance} onChange={(e) => setLine('compliance', e.target.value)}><option value="FULL">Fully compliant</option><option value="PARTIAL">Partially compliant</option><option value="NON_COMPLIANT">Not compliant</option></Select></Field>
                  <Field label="Available stock"><Input type="number" min={0} value={form.line.availableStock} onChange={(e) => setLine('availableStock', Number(e.target.value))} /></Field>
                </fieldset>
              </Card>}
              <Card title="Pricing">
                <fieldset disabled={!editable} className="grid gap-4 md:grid-cols-3">
                  {!multi && <>
                  <Field label="Quantity" hint={`Required: ${r.quantity} ${r.unit}`}><Input type="number" min={r.quantity} value={form.line.quantity} onChange={(e) => setLine('quantity', Number(e.target.value))} /></Field>
                  <Field label="Unit price (NPR)"><Input type="number" min={0} value={form.line.unitPrice} onChange={(e) => setLine('unitPrice', Number(e.target.value))} /></Field>
                  </>}
                  <Field label="Discount (amount)"><Input type="number" min={0} value={form.discount} onChange={num('discount')} /></Field>
                  <Field label="VAT %"><Input type="number" min={0} value={form.taxPercent} onChange={num('taxPercent')} /></Field>
                  <Field label="Shipping"><Input type="number" min={0} value={form.shipping} onChange={num('shipping')} /></Field>
                  <Field label="Additional costs"><Input type="number" min={0} value={form.additionalCosts} onChange={num('additionalCosts')} /></Field>
                </fieldset>
              </Card>
              <Card title="Commercial terms & proposals">
                <fieldset disabled={!editable} className="grid gap-4 md:grid-cols-3">
                  <Field label="Warranty (months)"><Input type="number" min={0} value={form.warrantyMonths} onChange={num('warrantyMonths')} /></Field>
                  <Field label="Delivery period (days)"><Input type="number" min={1} value={form.deliveryDays} onChange={num('deliveryDays')} /></Field>
                  <Field label="Quotation validity (days)"><Input type="number" min={1} value={form.validityDays} onChange={num('validityDays')} /></Field>
                  <Field label="Payment terms" className="md:col-span-3"><Input value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} /></Field>
                  <Field label="Technical proposal" className="md:col-span-3"><Textarea value={form.technicalProposal} onChange={(e) => setForm({ ...form, technicalProposal: e.target.value })} /></Field>
                  {r.method === 'RFP' && <Field label="Financial proposal" className="md:col-span-3"><Textarea value={form.financialProposal} onChange={(e) => setForm({ ...form, financialProposal: e.target.value })} /></Field>}
                  <Field label="Remarks" className="md:col-span-3"><Textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
                </fieldset>
              </Card>
              <Card title="Supporting documents">
                {r.requiredDocuments.length > 0 && <p className="mb-2 text-xs text-slate-500">Required: {r.requiredDocuments.map((d) => <Badge key={d} color={form.documents.some((x) => x.type === d) ? 'green' : 'amber'} className="mr-1">{d}</Badge>)}</p>}
                <ul className="mb-3 space-y-1 text-sm">{form.documents.map((d) => <li key={d.fileId} className="flex items-center gap-2"><Paperclip className="h-3 w-3" /><b>{d.type}</b> · {d.fileName}{editable && <button className="text-xs text-rose-600" onClick={() => setForm({ ...form, documents: form.documents.filter((x) => x.fileId !== d.fileId) })}>remove</button>}</li>)}</ul>
                {editable && <div className="flex flex-wrap items-end gap-2">
                  <Field label="Document type"><Select value={docType} onChange={(e) => setDocType(e.target.value)}><option value="">Choose…</option>{[...r.requiredDocuments, 'Product brochure', 'Technical datasheet', 'Other'].map((d) => <option key={d}>{d}</option>)}</Select></Field>
                  <label className={`inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium ${docType ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed opacity-50'}`}><Upload className="h-4 w-4" />Upload
                    <input type="file" className="sr-only" disabled={!docType} accept=".pdf,.png,.jpg,.jpeg,.xlsx,.docx" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const up = await act.run(() => uploadFile(file)); if (up) setForm({ ...form, documents: [...form.documents, { fileId: up.id, fileName: up.fileName, type: docType }] }); e.target.value = ''; }} />
                  </label>
                </div>}
              </Card>
            </div>
            <div>
              <div className="sticky top-20 space-y-4">
                <Card title="Quotation summary">
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between"><dt className="text-slate-500">{multi ? `Items total (${lines.length} lines)` : <>Line total ({form.line.quantity} × {money(form.line.unitPrice)})</>}</dt><dd>{money(pricing.lineTotal)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">Discount</dt><dd>−{money(pricing.discount)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">VAT ({form.taxPercent}%)</dt><dd>{money(pricing.tax)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">Shipping</dt><dd>{money(pricing.shipping)}</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-500">Additional</dt><dd>{money(pricing.additionalCosts)}</dd></div>
                    <div className="flex justify-between border-t pt-2 text-base font-bold text-navy-900"><dt>Final quotation</dt><dd>{money(pricing.total)}</dd></div>
                  </dl>
                  <p className="mt-2 text-xs text-slate-500">Preview only — the server recalculates and validates every figure.</p>
                  {editable && <div className="mt-4 space-y-2">
                    <FeeNotice kind="bid" amount={pricing.total} />
                    {bid?.status !== 'SUBMITTED' && <Button className="w-full" variant="secondary" busy={act.busy} onClick={() => saveBid(false)}>Save draft</Button>}
                    <Button className="w-full" variant="accent" busy={act.busy} disabled={!user?.emailVerified} onClick={() => saveBid(true)}>{bid?.status === 'SUBMITTED' ? 'Submit revision' : 'Submit quotation'}</Button>
                  </div>}
                  {open && bid && ['SUBMITTED', 'DRAFT'].includes(bid.status) && r.allowWithdrawal && !auctionLive && <Button className="mt-2 w-full" variant="ghost" onClick={async () => { if (await confirm({ title: 'Withdraw your bid?', body: 'Your bid will not be considered. You can submit again before the deadline.', danger: true, confirmLabel: 'Withdraw' })) { const ok = await act.run(() => api.post(`/requirements/${r.id}/my-bid/withdraw`)); if (ok) { toast('Bid withdrawn'); reloadAll(); } } }}>Withdraw bid</Button>}
                </Card>
                <Notice><Lock className="mr-1 inline h-3.5 w-3.5" />Your quotation is sealed. The buyer can open it only after {dateTime(r.bidOpeningAt)}; other vendors never see it.</Notice>
              </div>
            </div>
          </div>
        )
      )}

      {tab === 'questions' && (
        <div className="space-y-4">
          {open && eligible && <Card title="Ask a clarification"><div className="flex gap-2"><Textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Your identity is not shown to other vendors." /><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/requirements/${r.id}/questions`, { question })); if (ok) { setQuestion(''); toast('Question sent'); opp.reload(); } }}>Send</Button></div></Card>}
          {opp.data.questions.length ? opp.data.questions.map((q) => <Card key={q.id}><p className="text-xs text-slate-500">{q.mine ? 'Your question' : 'Question'} · {dateTime(q.createdAt)}</p><p className="font-medium text-navy-900">{q.question}</p>{q.answer ? <p className="mt-2 rounded bg-brand-50 p-2 text-sm"><b className="text-brand-700">Answer:</b> {q.answer}</p> : <p className="mt-2 text-xs text-slate-500">Awaiting buyer response</p>}</Card>) : <Card><Empty title="No clarifications yet" /></Card>}
        </div>
      )}

      {tab === 'history' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="My submission history">{mine.data?.revisions.length ? <table className="table-base"><thead><tr><th>Version</th><th>Action</th><th>Time</th><th className="text-right">Total</th></tr></thead><tbody>{mine.data.revisions.map((v) => <tr key={v.id}><td>v{v.version}</td><td>{label(v.action)}</td><td className="text-xs">{dateTime(v.createdAt)}</td><td className="text-right">{money(v.snapshot.pricing.total)}</td></tr>)}</tbody></table> : <Empty title="No submissions yet" />}</Card>
          <Card title="Amendments">{opp.data.amendments.length ? <ul className="space-y-3 text-sm">{opp.data.amendments.map((a) => <li key={a.id}><b>Amendment {a.number}</b> · {dateTime(a.createdAt)}<p className="text-slate-600">{a.summary}</p></li>)}</ul> : <Empty title="No amendments" />}</Card>
        </div>
      )}
      {dialog}
    </div>
  );
}
