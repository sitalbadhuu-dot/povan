// Admin → Homepage Management: overview, Banner Management and the Homepage Section Builder, plus the framed preview page.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronDown, Eye, ImagePlus, LayoutList, Megaphone, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { dateTime, fromLocalInput, toLocalInput } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Notice, NumberInput, PageHeader, Select, Stat, StatusBadge, Textarea, cx, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { HeroBannerView, HomeSections } from '../../components/homeSections';
import { PreviewContext, PreviewFrame } from '../../components/promo';
import { ColorInput, DesignEditor, ImagePick, LinkInput, OptionSelect, PREVIEW_KEY, PreviewDialog, PromoPreview, RecordPicker, type PreviewPayload } from '../../components/promoForms';
import {
  ALIGNS, CONTENT_LAYOUTS, DEFAULT_DESIGN, HERO_PRODUCTS, HERO_VENDORS, newSection, PRODUCT_LAYOUTS, SECTION_INFO, SECTION_TYPES, TEMPLATE_LABELS, TEMPLATES,
  type BannerInput, type BannerStatus, type HeroBanner, type HomeLayout, type HomeSection, type HomeView, type PromotionView, type PublicBanner, type SectionType,
} from '@shared/promotions';
import type { Category } from '@shared/types';

type BannerRow = HeroBanner & { status: BannerStatus };
interface LayoutData { draft: HomeLayout; published: HomeLayout; changed: boolean }

// ── Overview ────────────────────────────────────────────
export function HomepageOverview() {
  const banners = useApi<BannerRow[]>('/admin/home-banners');
  const layout = useApi<LayoutData>('/admin/home-layout');
  const ads = useApi<(PromotionView & { hidden: string[] })[]>('/admin/promotions');
  if (banners.loading || layout.loading || ads.loading) return <Skeleton as="statsPage" />;
  const error = banners.error ?? layout.error ?? ads.error;
  if (error) return <ErrorBox message={error} />;
  const live = layout.data!.published.sections;
  const open = ads.data!.filter((a) => !a.archivedAt);
  const tile = 'card flex items-start gap-3 p-5 hover:border-brand-500';
  return (
    <div>
      <PageHeader title="Homepage Management" subtitle="What visitors see on the homepage right now." actions={<Link to="/" target="_blank"><Button variant="secondary"><Eye className="h-4 w-4" />Open homepage</Button></Link>} />
      {layout.data!.changed && <div className="mb-4"><Notice tone="amber">The section builder has a saved draft that is not published. <Link to="/admin/homepage/sections" className="font-semibold underline">Review it</Link></Notice></div>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Sections shown" value={`${live.filter((s) => s.enabled).length} of ${live.length}`} />
        <Stat label="Banners live" value={banners.data!.filter((b) => b.status === 'ACTIVE').length} hint={`${banners.data!.filter((b) => b.status === 'SCHEDULED').length} scheduled`} />
        <Stat label="Advertisements live" value={open.filter((a) => a.status === 'ACTIVE').length} />
        <Stat label="Waiting for approval" value={open.filter((a) => a.status === 'PENDING').length} />
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <Link to="/admin/homepage/banners" className={tile}><ImagePlus className="h-5 w-5 shrink-0 text-brand-700" /><span><b className="text-navy-900">Banner Management</b><span className="block text-sm text-slate-600">Hero pictures, text, buttons, order and schedule.</span></span></Link>
        <Link to="/admin/homepage/sections" className={tile}><LayoutList className="h-5 w-5 shrink-0 text-brand-700" /><span><b className="text-navy-900">Homepage Section Builder</b><span className="block text-sm text-slate-600">Add, reorder, hide and design homepage sections.</span></span></Link>
        <Link to="/admin/promotions" className={tile}><Megaphone className="h-5 w-5 shrink-0 text-brand-700" /><span><b className="text-navy-900">Advertisement Management</b><span className="block text-sm text-slate-600">Sponsored companies, products and image advertisements.</span></span></Link>
      </div>
      <Card title="Live order" className="mt-6"><ol className="list-decimal space-y-1 pl-5 text-sm">{live.map((s) => <li key={s.id} className={s.enabled ? '' : 'text-slate-500'}>{s.title || SECTION_INFO[s.type].label} <span className="text-xs text-slate-500">({SECTION_INFO[s.type].label}{s.enabled ? '' : ', hidden'})</span></li>)}</ol></Card>
    </div>
  );
}

// ── Banners ─────────────────────────────────────────────
const emptyBanner: BannerInput = { title: '', subtitle: '', desktopImageFileId: '', mobileImageFileId: '', enabled: false, startAt: '', endAt: '', linkUrl: '/shop', design: { ...DEFAULT_DESIGN, buttonText: 'Shop now' } };
const toPublic = (b: BannerInput): PublicBanner => ({ id: 'preview', title: b.title || 'Banner title', subtitle: b.subtitle, imageUrl: b.desktopImageFileId && `/api/files/${b.desktopImageFileId}`, mobileImageUrl: b.mobileImageFileId && `/api/files/${b.mobileImageFileId}`, linkUrl: b.linkUrl, design: b.design });
const pickInput = ({ title, subtitle, desktopImageFileId, mobileImageFileId, enabled, startAt, endAt, linkUrl, design }: BannerInput): BannerInput => ({ title, subtitle, desktopImageFileId, mobileImageFileId, enabled, startAt, endAt, linkUrl, design });

export function BannerManagement() {
  const list = useApi<BannerRow[]>('/admin/home-banners');
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  const [edit, setEdit] = useState<{ id?: string; value: BannerInput } | null>(null);
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const rows = list.data ?? [];
  const run = async (fn: () => Promise<unknown>, done: string) => { const ok = await act.run(async () => { await fn(); return true; }); if (ok) { toast(done); list.reload(); } return ok; };
  const move = (i: number, d: number) => { const ids = rows.map((b) => b.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; run(() => api.put('/admin/home-banners/order', { ids }), 'Order saved'); };

  if (edit) {
    const b = edit.value;
    // Merge into the latest state: an upload can finish after other fields were changed.
    const set = (p: Partial<BannerInput>) => setEdit((e) => e && { ...e, value: { ...e.value, ...p } });
    const save = async (enabled: boolean) => { if (await run(() => (edit.id ? api.put(`/admin/home-banners/${edit.id}`, { ...b, enabled }) : api.post('/admin/home-banners', { ...b, enabled })), enabled ? 'Banner saved and enabled' : 'Banner saved, not shown')) setEdit(null); };
    return (
      <div className="max-w-5xl">
        <PageHeader title={edit.id ? 'Edit banner' : 'New banner'} actions={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button variant="secondary" onClick={() => setPreview({ kind: 'banner', banner: toPublic(b) })}><Eye className="h-4 w-4" />Full preview</Button></>} />
        <div className="space-y-6">
          <PreviewFrame><HeroBannerView b={toPublic(b)} /></PreviewFrame>
          <Card title="Text and destination"><div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" error={act.fieldErrors.title}><Input value={b.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Field>
            <LinkInput label="Destination" value={b.linkUrl} onChange={(linkUrl) => set({ linkUrl })} error={act.fieldErrors.linkUrl} />
            <Field label="Subtitle" className="sm:col-span-2"><Input value={b.subtitle} maxLength={240} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
          </div></Card>
          <Card title="Images and design">
            <div className="mb-4 grid gap-4 sm:grid-cols-2"><ImagePick label="Desktop image" value={b.desktopImageFileId} onChange={(desktopImageFileId) => set({ desktopImageFileId })} hint="About 1920 × 700 px" /><ImagePick label="Phone image" value={b.mobileImageFileId} onChange={(mobileImageFileId) => set({ mobileImageFileId })} hint="About 800 × 900 px. Empty = the desktop image" /></div>
            <DesignEditor value={b.design} onChange={(design) => set({ design })} />
          </Card>
          <Card title="Schedule"><div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start (empty = now)"><Input type="datetime-local" value={toLocalInput(b.startAt)} onChange={(e) => set({ startAt: fromLocalInput(e.target.value) })} /></Field>
            <Field label="End (empty = no end)" error={act.fieldErrors.endAt}><Input type="datetime-local" value={toLocalInput(b.endAt)} onChange={(e) => set({ endAt: fromLocalInput(e.target.value) })} /></Field>
          </div></Card>
          <ErrorBox message={act.error} />
          <div className="flex gap-2"><Button busy={act.busy} onClick={() => save(true)}>{b.startAt && Date.parse(b.startAt) > Date.now() ? 'Save and schedule' : 'Save and publish'}</Button><Button variant="secondary" busy={act.busy} onClick={() => save(false)}>Save without showing</Button></div>
        </div>
        <PreviewDialog payload={preview} onClose={() => setPreview(null)} />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Banner Management" subtitle="The homepage slideshow opens with Shop, then Post a requirement. Banners you add here follow in this order, five seconds each." actions={<Button onClick={() => { act.setError(null); setEdit({ value: emptyBanner }); }}><Plus className="h-4 w-4" />New banner</Button>} />
      <ErrorBox message={act.error ?? list.error} />
      {list.loading && !list.data ? <Skeleton as="rows" /> : !rows.length ? <Card><Empty title="No banners">The homepage shows its default headline until you add one.</Empty></Card> : (
        <ul className="space-y-3">{rows.map((b, i) => (
          <li key={b.id} className="card flex flex-wrap items-center gap-4 p-3">
            <div className="flex flex-col"><button aria-label={`Move ${b.title} up`} disabled={i === 0 || act.busy} onClick={() => move(i, -1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button aria-label={`Move ${b.title} down`} disabled={i === rows.length - 1 || act.busy} onClick={() => move(i, 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button></div>
            <div className="h-16 w-32 shrink-0 overflow-hidden rounded-lg" style={{ backgroundColor: b.design.background }}>{(b.desktopImageFileId || b.mobileImageFileId) && <img src={`/api/files/${b.desktopImageFileId || b.mobileImageFileId}`} alt="" className="h-full w-full object-cover" />}</div>
            <div className="min-w-48 flex-1"><p className="font-semibold text-navy-900">{b.title}</p><p className="text-xs text-slate-600">{b.startAt || b.endAt ? `${b.startAt ? dateTime(b.startAt) : 'Now'} – ${b.endAt ? dateTime(b.endAt) : 'no end'}` : 'Always'}</p></div>
            <StatusBadge status={b.status} />
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={() => setPreview({ kind: 'banner', banner: toPublic(b) })}>Preview</Button>
              <Button size="sm" variant="secondary" onClick={() => { act.setError(null); setEdit({ id: b.id, value: pickInput(b) }); }}>Edit</Button>
              <Button size="sm" variant="secondary" busy={act.busy} onClick={() => run(() => api.put(`/admin/home-banners/${b.id}`, { ...pickInput(b), enabled: !b.enabled }), b.enabled ? 'Banner disabled' : 'Banner enabled')}>{b.enabled ? 'Disable' : 'Enable'}</Button>
              <Button size="sm" variant="ghost" className="text-rose-700" onClick={async () => { if (await confirm({ title: 'Delete banner?', body: `“${b.title}” will be deleted. This cannot be undone.`, confirmLabel: 'Delete banner', danger: true })) run(() => api.delete(`/admin/home-banners/${b.id}`), 'Banner deleted'); }}>Delete</Button>
            </div>
          </li>
        ))}</ul>
      )}
      <PreviewDialog payload={preview} onClose={() => setPreview(null)} />
      {dialog}
    </div>
  );
}

// ── Section builder ─────────────────────────────────────
const uid = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const PLAIN: SectionType[] = ['HERO_BANNERS', 'TRUST_STRIP'];

/** One of the two lists beside the hero text: shown or not, and which records it holds. */
function HeroList({ title, note, on, onToggle, children }: { title: string; note: string; on: boolean; onToggle: (on: boolean) => void; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-1" checked={on} onChange={(e) => onToggle(e.target.checked)} /><span><b className="block text-navy-900">{title}</b><span className="text-sm text-slate-600">{note}</span></span></label>
      {on && <div className="mt-4">{children}</div>}
    </div>
  );
}

function SectionEditor({ s, onChange, cats }: { s: HomeSection; onChange: (p: Partial<HomeSection> | ((s: HomeSection) => Partial<HomeSection>)) => void; cats: Category[] }) {
  const has = (o: (typeof SECTION_INFO)[SectionType]['options'][number]) => SECTION_INFO[s.type].options.includes(o);
  const styled = !PLAIN.includes(s.type) && s.type !== 'PROCUREMENT_CTA';
  const setCard = (i: number, p: Partial<HomeSection['cards'][number]>) => onChange((cur) => ({ cards: cur.cards.map((c) => (c.id === s.cards[i].id ? { ...c, ...p } : c)) }));
  const moveCard = (i: number, d: number) => { const a = [...s.cards]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange({ cards: a }); };
  if (s.type === 'HERO_BANNERS') return (
    <div className="space-y-6">
      <p className="text-sm text-slate-600">{SECTION_INFO[s.type].hint} <Link to="/admin/homepage/banners" className="font-semibold text-brand-700">Manage banners</Link></p>
      <HeroList title="Trending products" note="Shown on the Shop slide." on={!s.hideProducts} onToggle={(on) => onChange({ hideProducts: !on })}>
        <RecordPicker kind="products" max={HERO_PRODUCTS} label={`Choose up to ${HERO_PRODUCTS} products. Empty places show the best selling ones.`} value={s.productIds} onChange={(productIds) => onChange({ productIds })} />
      </HeroList>
      <HeroList title="Verified suppliers" note="Shown on the Post a requirement slide." on={!s.hideVendors} onToggle={(on) => onChange({ hideVendors: !on })}>
        <RecordPicker kind="suppliers" max={HERO_VENDORS} label={`Choose up to ${HERO_VENDORS} suppliers. Empty places show the highest rated ones.`} value={s.vendorIds} onChange={(vendorIds) => onChange({ vendorIds })} />
      </HeroList>
    </div>
  );
  if (PLAIN.includes(s.type)) return <p className="text-sm text-slate-600">{SECTION_INFO[s.type].hint}</p>;
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">{SECTION_INFO[s.type].hint}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title"><Input value={s.title} maxLength={120} onChange={(e) => onChange({ title: e.target.value })} /></Field>
        {s.type === 'CUSTOM_CONTENT' ? <Field label="Text" className="sm:row-span-2"><Textarea rows={5} maxLength={600} value={s.subtitle} onChange={(e) => onChange({ subtitle: e.target.value })} /></Field> : <Field label="Subtitle"><Input value={s.subtitle} maxLength={600} onChange={(e) => onChange({ subtitle: e.target.value })} /></Field>}
      </div>
      {styled && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {has('columns') && <Field label="Columns on desktop"><Select value={s.columns} onChange={(e) => onChange({ columns: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</Select></Field>}
          {has('limit') && !(s.productIds.length || s.vendorIds.length) && <Field label="How many to show (1–24)"><NumberInput value={s.limit} onValueChange={(limit) => onChange({ limit })} /></Field>}
          {has('layout') && (s.type === 'CUSTOM_CONTENT' ? <OptionSelect label="Layout" value={s.layout as (typeof CONTENT_LAYOUTS)[number]} options={CONTENT_LAYOUTS} onChange={(layout) => onChange({ layout })} names={{ TEXT: 'Text only', IMAGE_LEFT: 'Image left', IMAGE_RIGHT: 'Image right' }} /> : <OptionSelect label="Layout" value={s.layout as (typeof PRODUCT_LAYOUTS)[number]} options={PRODUCT_LAYOUTS} onChange={(layout) => onChange({ layout })} names={{ CAROUSEL: 'Sliding row' }} />)}
          {has('template') && <Field label="Template"><Select value={s.template} onChange={(e) => onChange({ template: e.target.value as HomeSection['template'] })}><option value="">As in Advertising Settings</option>{TEMPLATES.map((t) => <option key={t} value={t}>{TEMPLATE_LABELS[t]}</option>)}</Select></Field>}
          <OptionSelect label="Width" value={s.width} options={['FULL', 'HALF'] as const} onChange={(width) => onChange({ width })} names={{ FULL: 'Full width', HALF: 'Half (beside the next half section)' }} />
          <OptionSelect label="Text alignment" value={s.textAlign} options={ALIGNS} onChange={(textAlign) => onChange({ textAlign })} />
          <ColorInput label="Background colour" optional value={s.background} onChange={(background) => onChange({ background })} />
          {has('category') && <Field label="Category"><Select value={s.categoryId} onChange={(e) => onChange({ categoryId: e.target.value })}><option value="">{s.type === 'ELECTRONICS' || s.type === 'CONSTRUCTION_MATERIALS' ? 'Default for this section' : 'All categories'}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.parentId ? '– ' : ''}{c.name}</option>)}</Select></Field>}
        </div>
      )}
      {styled && <div className="max-w-xs"><ImagePick label="Section image" value={s.imageFileId} onChange={(imageFileId) => onChange({ imageFileId })} hint={s.type === 'CUSTOM_CONTENT' ? 'Shown with the Image left / right layouts' : 'Shown above the title'} /></div>}
      {has('link') && <div className="grid gap-4 sm:grid-cols-2"><Field label={s.type === 'CUSTOM_CONTENT' ? 'Button text' : 'Link text'}><Input value={s.linkLabel} maxLength={40} onChange={(e) => onChange({ linkLabel: e.target.value })} /></Field><LinkInput label="Link destination" value={s.linkUrl} onChange={(linkUrl) => onChange({ linkUrl })} /></div>}
      {has('products') && <RecordPicker kind="products" label="Choose products (empty = automatic)" value={s.productIds} onChange={(productIds) => onChange({ productIds })} />}
      {has('vendors') && <RecordPicker kind="suppliers" label="Choose suppliers (empty = highest rated verified sellers)" value={s.vendorIds} onChange={(vendorIds) => onChange({ vendorIds })} />}
      {has('cards') && (
        <div>
          <span className="label">Cards</span>
          <div className="space-y-3">{s.cards.map((c, i) => (
            <div key={c.id} className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between"><b className="text-sm">Card {i + 1}</b><span className="flex"><button type="button" aria-label="Move card up" disabled={i === 0} onClick={() => moveCard(i, -1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label="Move card down" disabled={i === s.cards.length - 1} onClick={() => moveCard(i, 1)} className="rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button><button type="button" aria-label="Remove card" onClick={() => onChange({ cards: s.cards.filter((_, k) => k !== i) })} className="rounded p-1 hover:bg-slate-100"><Trash2 className="h-4 w-4" /></button></span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Title"><Input value={c.title} maxLength={80} onChange={(e) => setCard(i, { title: e.target.value })} /></Field>
                <Field label="Text"><Input value={c.text} maxLength={240} onChange={(e) => setCard(i, { text: e.target.value })} /></Field>
                <LinkInput label="Destination" value={c.linkUrl} onChange={(linkUrl) => setCard(i, { linkUrl })} />
                <Field label="Button text"><Input value={c.buttonText} maxLength={40} onChange={(e) => setCard(i, { buttonText: e.target.value })} /></Field>
                <ImagePick label="Image" value={c.imageFileId} onChange={(imageFileId) => setCard(i, { imageFileId })} />
                <ColorInput label="Background colour" optional value={c.background} onChange={(background) => setCard(i, { background })} />
              </div>
            </div>
          ))}</div>
          {s.cards.length < 12 && <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => onChange({ cards: [...s.cards, { id: uid(), title: 'New card', text: '', imageFileId: '', linkUrl: '', buttonText: '', background: '' }] })}><Plus className="h-3.5 w-3.5" />Add card</Button>}
        </div>
      )}
    </div>
  );
}

export function SectionBuilder() {
  const { data, error, loading, setData, reload } = useApi<LayoutData>('/admin/home-layout');
  const cats = useApi<Category[]>('/categories');
  const [sections, setSections] = useState<HomeSection[]>([]);
  const [openId, setOpenId] = useState('');
  const [addType, setAddType] = useState<SectionType>('PROMO_CARDS');
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  useEffect(() => { if (data) setSections(data.draft.sections); }, [data]);
  const dirty = useMemo(() => Boolean(data) && JSON.stringify(sections) !== JSON.stringify(data!.draft.sections), [data, sections]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (loading && !data) return <Skeleton as="page" />;
  if (!data) return <ErrorBox message={error} onRetry={reload} />;

  const set = (id: string, p: Partial<HomeSection> | ((s: HomeSection) => Partial<HomeSection>)) => setSections((all) => all.map((s) => (s.id === id ? { ...s, ...(typeof p === 'function' ? p(s) : p) } : s)));
  const move = (i: number, d: number) => { const a = [...sections]; [a[i], a[i + d]] = [a[i + d], a[i]]; setSections(a); };
  const taken = (t: SectionType) => SECTION_INFO[t].options.includes('single') && sections.some((s) => s.type === t);
  const add = (type: SectionType) => { const s = newSection(type, uid()); setSections([...sections, s]); setOpenId(s.id); };
  const save = () => act.run(async () => {
    const draft = await api.put<HomeLayout>('/admin/home-layout', { version: data.draft.version, sections });
    setData({ ...data, draft, changed: JSON.stringify(draft.sections) !== JSON.stringify(data.published.sections) });
    return draft;
  });
  const publish = async () => {
    if (!(await confirm({ title: 'Publish the homepage?', body: 'Visitors will see this layout immediately.', confirmLabel: 'Publish' }))) return;
    await act.run(async () => {
      const draft = dirty || !data.draft.version ? await api.put<HomeLayout>('/admin/home-layout', { version: data.draft.version, sections }) : data.draft;
      setData({ ...data, draft });
      const published = await api.post<HomeLayout>('/admin/home-layout/publish', { version: draft.version });
      setData({ draft, published, changed: false });
      toast('Homepage published');
    });
  };
  const reset = async () => {
    if (!(await confirm({ title: 'Load the standard layout?', body: 'The standard sections replace the list below. Nothing changes for visitors until you publish.', confirmLabel: 'Load standard layout' }))) return;
    const d = await act.run(() => api.get<{ sections: HomeSection[] }>('/admin/home-layout/default'));
    if (d) setSections(d.sections);
  };
  const addable = SECTION_TYPES.filter((t) => !taken(t));
  const choice = addable.includes(addType) ? addType : addable[0];
  return (
    <div className="max-w-4xl">
      <PageHeader title="Homepage Section Builder" subtitle="Changes stay in a draft until you publish them." actions={<>
        <Button variant="secondary" onClick={() => setPreview({ kind: 'home', sections })}><Eye className="h-4 w-4" />Preview</Button>
        <Button variant="secondary" busy={act.busy} disabled={!dirty} onClick={async () => { if (await save()) toast('Draft saved'); }}>Save draft</Button>
        <Button busy={act.busy} disabled={!dirty && !data.changed} onClick={publish}>Publish</Button>
      </>} />
      <div className="mb-4 space-y-2">
        <ErrorBox message={act.error} />
        {dirty ? <Notice tone="amber">You have unsaved changes.</Notice> : data.changed ? <Notice>This draft is saved but not published.</Notice> : <Notice tone="green">The published homepage matches this list{data.published.updatedAt && ` (published ${dateTime(data.published.updatedAt)})`}.</Notice>}
      </div>
      <ol className="space-y-2">{sections.map((s, i) => {
        const open = openId === s.id, name = s.title || SECTION_INFO[s.type].label;
        return (
          <li key={s.id} className={cx('card', !s.enabled && 'opacity-70')}>
            <div className="flex flex-wrap items-center gap-2 p-3">
              <div className="flex"><button type="button" aria-label={`Move ${name} up`} title="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label={`Move ${name} down`} title="Move down" disabled={i === sections.length - 1} onClick={() => move(i, 1)} className="rounded p-1.5 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button></div>
              <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? '' : s.id)} className="flex min-w-40 flex-1 items-center gap-2 text-left"><ChevronDown className={cx('h-4 w-4 shrink-0 transition', open && 'rotate-180')} /><span className="min-w-0"><span className="block truncate font-semibold text-navy-900">{name}</span><span className="text-xs text-slate-600">{SECTION_INFO[s.type].label}{s.width === 'HALF' && ' · half width'}</span></span></button>
              {!s.enabled && <Badge>Hidden</Badge>}
              <Button size="sm" variant="secondary" aria-label={`${s.enabled ? 'Disable' : 'Enable'} ${name}`} onClick={() => set(s.id, { enabled: !s.enabled })}>{s.enabled ? 'Disable' : 'Enable'}</Button>
              <Button size="sm" variant="ghost" className="text-rose-700" aria-label={`Remove ${name}`} onClick={() => setSections(sections.filter((x) => x.id !== s.id))}>Remove</Button>
            </div>
            {open && <div className="border-t border-slate-100 p-4"><SectionEditor s={s} onChange={(p) => set(s.id, p)} cats={cats.data ?? []} /></div>}
          </li>
        );
      })}</ol>
      {!sections.length && <Card><Empty title="No sections">Add a section below.</Empty></Card>}
      <div className="card mt-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="Add a section" className="min-w-56 flex-1" hint={SECTION_INFO[choice].hint}><Select value={choice} onChange={(e) => setAddType(e.target.value as SectionType)}>{addable.map((t) => <option key={t} value={t}>{SECTION_INFO[t].label}</option>)}</Select></Field>
        <Button onClick={() => add(choice)} disabled={sections.length >= 40}><Plus className="h-4 w-4" />Add section</Button>
      </div>
      <div className="mt-4 flex gap-2"><Button size="sm" variant="ghost" onClick={reset}>Load standard layout</Button>{dirty && <Button size="sm" variant="ghost" onClick={() => setSections(data.draft.sections)}>Discard unsaved changes</Button>}{act.error && <Button size="sm" variant="ghost" onClick={reload}>Reload from server</Button>}</div>
      <PreviewDialog payload={preview} onClose={() => setPreview(null)} />
      {dialog}
    </div>
  );
}

// ── The page inside the preview frame ───────────────────
export function PreviewPage() {
  const [payload] = useState<PreviewPayload | null>(() => { try { return JSON.parse(sessionStorage.getItem(PREVIEW_KEY) ?? 'null'); } catch { return null; } });
  const [view, setView] = useState<HomeView | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { if (payload?.kind === 'home') api.post<HomeView>('/admin/home-layout/preview', { sections: payload.sections }).then(setView, (e: Error) => setError(e.message)); }, [payload]);
  if (!payload) return <Empty title="Nothing to preview">Open a preview from the admin or seller pages.</Empty>;
  if (error) return <div className="p-6"><ErrorBox message={error} /></div>;
  return (
    <PreviewContext.Provider value>
      <div onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) e.preventDefault(); }}>
        {payload.kind === 'home' ? (view ? <HomeSections view={view} /> : <Skeleton as="home" />) : payload.kind === 'banner' ? <HeroBannerView b={payload.banner} /> : <div className="p-4"><PromoPreview p={payload.promo} placement={payload.placement} template={payload.template} /></div>}
      </div>
    </PreviewContext.Provider>
  );
}
