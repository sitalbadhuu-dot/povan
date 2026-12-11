// Construction landing page, vendor directory and the four-step "Post a Requirement" form.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BadgeCheck, Building2, CheckCircle2, ClipboardList, HardHat, MessageSquare, Search, Star, Truck, UserCheck } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { DISTRICTS, PROVINCES } from '@shared/nepal';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Notice, NumberInput, Select, Spinner, Textarea, cx } from '../../components/ui';
import { LocationFields, type LocationValue } from '../../components/nepal';
import { FileUploads, type VendorPublic } from './common';
import {
  CONTACT_METHODS, CONTACT_METHOD_LABELS, NEED_CATEGORIES, NEED_LABELS, NEED_TYPES, SERVICE_GROUPS, SERVICE_GROUP_LABELS, UNITS,
  type ConstructionCategoryCard, type ContactMethod, type NeedType,
} from '@shared/constructionMarket';

interface Home {
  banner: { enabled: boolean; heading: string; description: string; buttonLabel: string; buttonLink: string; secondaryLabel: string; secondaryLink: string; desktopImageUrl?: string; mobileImageUrl?: string };
  categories: (ConstructionCategoryCard & { imageUrl?: string })[];
  featured: VendorPublic[];
  postingAvailable: boolean;
  quotingAvailable: boolean;
}

const ICONS = [Truck, HardHat, UserCheck];

/** Internal links use the router; https links open normally. */
function CtaLink({ to, className, children }: { to: string; className: string; children: React.ReactNode }) {
  return /^https:\/\//i.test(to) ? <a href={to} className={className} rel="noopener noreferrer">{children}</a> : <Link to={to} className={className}>{children}</Link>;
}

export function ConstructionHome() {
  const { data, error, loading, reload } = useApi<Home>('/construction/home');
  if (loading && !data) return <div className="py-20"><Spinner /></div>;
  if (error || !data) return <div className="mx-auto max-w-3xl px-4 py-16">{error ? <Empty title="Construction marketplace unavailable">{error}</Empty> : <ErrorBox message="Could not load" onRetry={reload} />}</div>;
  const b = data.banner;
  return (
    <div>
      {b.enabled && (
        <section className="relative overflow-hidden bg-navy-900 text-white">
          {(b.desktopImageUrl || b.mobileImageUrl) && (
            <picture>
              {b.mobileImageUrl && <source media="(max-width: 767px)" srcSet={b.mobileImageUrl} />}
              <img src={b.desktopImageUrl ?? b.mobileImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            </picture>
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-navy-950/90 via-navy-900/70 to-navy-900/30" />
          <div className="relative mx-auto max-w-[1400px] px-4 py-14 sm:py-20 lg:py-28">
            <div className="max-w-2xl">
              <h1 className="text-3xl leading-tight font-black sm:text-4xl lg:text-5xl">{b.heading}</h1>
              {b.description && <p className="mt-4 text-base text-slate-200 sm:text-lg">{b.description}</p>}
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <CtaLink to={b.buttonLink} className="rounded-lg bg-accent-600 px-6 py-3 text-center font-bold text-white shadow-lg hover:bg-accent-700">{b.buttonLabel}</CtaLink>
                {b.secondaryLabel && b.secondaryLink && <CtaLink to={b.secondaryLink} className="rounded-lg border border-white/40 px-6 py-3 text-center font-semibold text-white hover:bg-white/10">{b.secondaryLabel}</CtaLink>}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="mx-auto max-w-[1400px] px-4 py-12">
        <h2 className="text-2xl font-bold text-navy-900">What do you need?</h2>
        <p className="mt-1 text-slate-600">Choose a category, describe your need, and verified vendors send you quotations.</p>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {data.categories.map((c, i) => {
            const Icon = ICONS[i % ICONS.length];
            return (
              <Link key={c.id} to={`/construction/post?need=${c.needType}`} className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                {c.imageUrl ? <img src={c.imageUrl} alt="" className="aspect-[16/9] w-full object-cover" /> : <div className="grid aspect-[16/9] place-items-center bg-gradient-to-br from-brand-50 to-slate-100"><Icon className="h-14 w-14 text-brand-700" /></div>}
                <div className="p-5">
                  <h3 className="text-lg font-bold text-navy-900">{c.name}</h3>
                  <p className="mt-1 text-sm text-slate-600">{c.description}</p>
                  <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 group-hover:gap-2">Get quotations <ArrowRight className="h-4 w-4" /></span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="bg-slate-50">
        <div className="mx-auto max-w-[1400px] px-4 py-12">
          <h2 className="text-2xl font-bold text-navy-900">How it works</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [ClipboardList, 'Post your requirement', 'Tell us what you need in a simple form. It takes about 2 minutes.'],
              [MessageSquare, 'Receive quotations', 'Verified suppliers, contractors and engineers send prices. Your phone number stays private.'],
              [Star, 'Compare and choose', 'Compare prices, time and ratings. Ask questions before you decide.'],
              [CheckCircle2, 'Confirm and start', 'When the vendor confirms, you both receive each other’s contact details.'],
            ].map(([Icon, t, d], i) => {
              const I = Icon as typeof ClipboardList;
              return (
                <li key={i} className="rounded-xl bg-white p-5 shadow-sm">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-navy-900 text-white"><I className="h-5 w-5" /></span>
                  <p className="mt-3 font-semibold text-navy-900">{i + 1}. {t as string}</p>
                  <p className="mt-1 text-sm text-slate-600">{d as string}</p>
                </li>
              );
            })}
          </ol>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/construction/post" className="rounded-lg bg-accent-600 px-5 py-2.5 font-semibold text-white hover:bg-accent-700">Post a Requirement</Link>
            <Link to="/vendor/construction" className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 font-semibold text-navy-900 hover:bg-slate-100">I am a construction vendor</Link>
          </div>
        </div>
      </section>

      {data.featured.length > 0 && (
        <section className="mx-auto max-w-[1400px] px-4 py-12">
          <div className="flex items-end justify-between"><h2 className="text-2xl font-bold text-navy-900">Featured construction vendors</h2><Link to="/construction/vendors" className="text-sm font-semibold text-brand-700">See all</Link></div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{data.featured.map((v) => <VendorCard key={v.id} v={v} />)}</div>
        </section>
      )}
    </div>
  );
}

function VendorCard({ v }: { v: VendorPublic & { serviceDistricts?: string[]; featured?: boolean } }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Building2 className="h-5 w-5" /></span>
        <div className="min-w-0">
          <Link to={`/store/${v.slug}`} className="font-semibold text-navy-900 hover:underline">{v.businessName}</Link>
          <div className="mt-1 flex flex-wrap gap-1">{v.verified && <Badge color="green"><BadgeCheck className="h-3 w-3" />Verified</Badge>}{v.featured && <Badge color="amber">Featured</Badge>}</div>
        </div>
      </div>
      {v.headline && <p className="mt-3 text-sm text-slate-600">{v.headline}</p>}
      <p className="mt-2 text-xs text-slate-500">{v.services.map((s) => SERVICE_GROUP_LABELS[s as keyof typeof SERVICE_GROUP_LABELS] ?? s).join(' · ')}</p>
      <p className="mt-2 flex items-center gap-1 text-xs text-slate-500"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />{v.ratingCount ? `${v.rating.toFixed(1)} (${v.ratingCount} reviews)` : 'No reviews yet'} · {v.experienceYears} yrs experience</p>
      {v.serviceDistricts && <p className="mt-1 truncate text-xs text-slate-500">Serves: {v.serviceDistricts.join(', ')}</p>}
    </div>
  );
}

export function ConstructionVendors() {
  const [service, setService] = useState('');
  const [district, setDistrict] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const url = `/construction/vendors?service=${service}&district=${encodeURIComponent(district)}&q=${encodeURIComponent(query)}`;
  const { data, error, loading, reload } = useApi<(VendorPublic & { serviceDistricts: string[]; featured: boolean })[]>(url);
  return (
    <div className="mx-auto max-w-[1400px] px-4 py-8">
      <Link to="/construction" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy-900"><ArrowLeft className="h-4 w-4" />Construction</Link>
      <h1 className="mt-2 text-2xl font-bold text-navy-900">Construction vendors</h1>
      <p className="text-slate-600">Suppliers, contractors, engineers and professionals approved by our team.</p>
      <form className="mt-5 grid gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); setQuery(q); }}>
        <Select aria-label="Service" value={service} onChange={(e) => setService(e.target.value)}><option value="">All services</option>{SERVICE_GROUPS.map((s) => <option key={s} value={s}>{SERVICE_GROUP_LABELS[s]}</option>)}</Select>
        <Select aria-label="District" value={district} onChange={(e) => setDistrict(e.target.value)}><option value="">All districts</option>{PROVINCES.map((p) => <optgroup key={p} label={p}>{DISTRICTS[p].map((d) => <option key={d}>{d}</option>)}</optgroup>)}</Select>
        <Input aria-label="Search vendors" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" />
        <Button><Search className="h-4 w-4" />Search</Button>
      </form>
      <div className="mt-6">
        {error ? <ErrorBox message={error} onRetry={reload} /> : loading && !data ? <Spinner /> : !data?.length ? <Empty title="No vendors found">Try another service or district — or post your requirement and let vendors come to you.</Empty> : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.map((v) => <VendorCard key={v.id} v={v} />)}</div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── Post a requirement ─────────────────────────

interface Form {
  needType: NeedType | '';
  title: string; category: string; description: string; quantity: number | ''; unit: string; budget: number | ''; requiredDate: string;
  location: LocationValue; siteAddress: string; needsDelivery: boolean; deliveryAddress: string;
  files: { id: string; fileName: string }[];
  contactName: string; phone: string; email: string; preferredContact: ContactMethod;
}
const DRAFT_KEY = 'construction-requirement-draft';
const STEPS = ['What do you need?', 'Describe it', 'Your contact', 'Review & submit'];

export function PostRequirement() {
  const { user, ready } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get('edit');
  const home = useApi<Home>('/construction/home');
  const existing = useApi<{ requirement: Record<string, unknown> & { attachments: { id: string }[] }; private: Record<string, string> }>(editId && user ? `/construction/requirements/${editId}` : null);
  const initialNeed = (NEED_TYPES as readonly string[]).includes(params.get('need') ?? '') ? (params.get('need') as NeedType) : '';
  const [step, setStep] = useState(initialNeed || (!editId && sessionStorage.getItem(DRAFT_KEY)) ? 1 : 0);
  const [f, setF] = useState<Form>(() => {
    // A draft survives signing in midway (kept only in this browser tab, never sent anywhere).
    if (!editId) { try { const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Form | null; if (d && (!initialNeed || d.needType === initialNeed)) return d; } catch { /* ignore */ } }
    return {
    needType: initialNeed, title: '', category: '', description: '', quantity: '', unit: '', budget: '', requiredDate: '',
    location: { province: '', district: '', municipality: '', ward: '' }, siteAddress: '', needsDelivery: initialNeed === 'MATERIALS', deliveryAddress: '',
    files: [], contactName: '', phone: '', email: '', preferredContact: 'PHONE',
    };
  });
  useEffect(() => { if (!editId) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(f)); }, [f, editId]);
  const [done, setDone] = useState<{ id: string; ref: string } | null>(null);
  const act = useAction();
  const e = act.fieldErrors;

  // Pre-fill contact details for signed-in customers.
  useEffect(() => {
    if (user && !editId) setF((x) => ({ ...x, contactName: x.contactName || user.name, phone: x.phone || user.phone || '', email: x.email || user.email }));
  }, [user, editId]);
  useEffect(() => {
    const d = existing.data;
    if (!d) return;
    const r = d.requirement as never as Record<string, never>;
    setF({
      needType: r.needType, title: r.title, category: r.category, description: r.description, quantity: r.quantity ?? '', unit: r.unit ?? '', budget: r.budget ?? '',
      requiredDate: (r.requiredDate as string | undefined)?.slice(0, 10) ?? '', location: { ...(r.location as LocationValue), ward: (r.location as LocationValue).ward ?? '' },
      siteAddress: d.private.siteAddress ?? '', needsDelivery: r.needsDelivery, deliveryAddress: d.private.deliveryAddress ?? '',
      files: d.requirement.attachments.map((a, i) => ({ id: a.id, fileName: `File ${i + 1}` })),
      contactName: d.private.contactName, phone: d.private.phone, email: d.private.email ?? '', preferredContact: d.private.preferredContact as ContactMethod,
    });
    setStep(1);
  }, [existing.data]);

  const cats = useMemo(() => (f.needType ? NEED_CATEGORIES[f.needType] : []), [f.needType]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  if (!ready || (home.loading && !home.data)) return <div className="py-20"><Spinner /></div>;
  if (home.error) return <div className="mx-auto max-w-3xl px-4 py-16"><Empty title="Construction marketplace unavailable">{home.error}</Empty></div>;
  if (home.data && !home.data.postingAvailable) return <div className="mx-auto max-w-3xl px-4 py-16"><Empty title="Posting is paused">Posting new construction requirements is temporarily unavailable. Please try again later.</Empty></div>;

  if (done) return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600" />
      <h1 className="mt-4 text-2xl font-bold text-navy-900">{editId ? 'Requirement updated' : 'Requirement submitted'}</h1>
      <p className="mt-3 text-slate-600">Your construction requirement has been submitted successfully. Relevant verified vendors will be able to review your requirement and send quotations.</p>
      <p className="mt-4 rounded-lg bg-slate-100 px-4 py-3 text-sm">Requirement ID: <b className="font-mono">{done.ref}</b></p>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Link to={`/account/construction/${done.id}`} className="rounded-lg bg-navy-900 px-5 py-2.5 font-semibold text-white">View my requirement</Link>
        <Link to="/construction" className="rounded-lg border border-slate-300 px-5 py-2.5 font-semibold text-navy-900">Back to Construction</Link>
      </div>
    </div>
  );

  const validStep = (s: number) => {
    if (s === 0) return Boolean(f.needType);
    if (s === 1) return f.title.trim().length >= 5 && f.category.trim().length >= 2 && f.description.trim().length >= 10 && Boolean(f.location.province && f.location.district && f.location.municipality.trim().length >= 2) && (f.quantity === '' || Boolean(f.unit)) && (!f.needsDelivery || f.deliveryAddress.trim().length > 0);
    if (s === 2) return f.contactName.trim().length >= 2 && f.phone.trim().length >= 9 && (f.preferredContact !== 'EMAIL' || Boolean(f.email));
    return true;
  };

  const submit = async () => {
    const body = {
      needType: f.needType, title: f.title, category: f.category, description: f.description, quantity: f.quantity === '' ? undefined : f.quantity, unit: f.quantity === '' ? undefined : f.unit,
      budget: f.budget === '' ? undefined : f.budget, requiredDate: f.requiredDate || undefined, location: { ...f.location, ward: f.location.ward === '' ? undefined : f.location.ward },
      siteAddress: f.siteAddress, needsDelivery: f.needsDelivery, deliveryAddress: f.deliveryAddress, attachmentFileIds: f.files.map((x) => x.id),
      contactName: f.contactName, phone: f.phone, email: f.email, preferredContact: f.preferredContact,
    };
    const res = await act.run(() => (editId ? api.put<{ ok: true }>(`/construction/requirements/${editId}`, body).then(() => ({ id: editId, ref: String(existing.data?.requirement.ref ?? '') })) : api.post<{ id: string; ref: string }>('/construction/requirements', body)));
    if (res) { sessionStorage.removeItem(DRAFT_KEY); setDone(res); }
    else if (Object.keys(act.fieldErrors).length) {
      // Jump back to the step with the first error.
      const keys = Object.keys(act.fieldErrors);
      setStep(keys.some((k) => ['contactName', 'phone', 'email', 'preferredContact'].includes(k)) && !keys.some((k) => !['contactName', 'phone', 'email', 'preferredContact'].includes(k)) ? 2 : 1);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/construction" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-navy-900"><ArrowLeft className="h-4 w-4" />Construction</Link>
      <h1 className="mt-2 text-2xl font-bold text-navy-900">{editId ? 'Edit your requirement' : 'Post a construction requirement'}</h1>
      <p className="text-slate-600">Free. Your phone number and exact address stay private until you choose a vendor.</p>

      <ol className="mt-6 grid grid-cols-4 gap-2" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={cx('rounded-lg border px-2 py-2 text-center text-xs font-semibold sm:text-sm', i === step ? 'border-navy-900 bg-navy-900 text-white' : i < step ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 text-slate-500')} aria-current={i === step ? 'step' : undefined}>
            <span className="hidden sm:inline">{i + 1}. </span>{s}
          </li>
        ))}
      </ol>

      {!user && (
        <Notice tone="amber"><span>Please <Link className="font-semibold underline" to={`/login?next=${encodeURIComponent(`/construction/post${f.needType ? `?need=${f.needType}` : ''}`)}`}>sign in</Link> or <Link className="font-semibold underline" to="/register">create a free account</Link> to submit. You need an account to receive and compare quotations.</span></Notice>
      )}

      <Card className="mt-4">
        {step === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {NEED_TYPES.map((n) => (
              <button key={n} type="button" onClick={() => { setF((x) => ({ ...x, needType: n, category: '', needsDelivery: n === 'MATERIALS' })); setStep(1); }}
                className={cx('rounded-xl border p-4 text-left transition hover:border-navy-900 hover:bg-slate-50', f.needType === n ? 'border-navy-900 ring-2 ring-navy-900' : 'border-slate-200')}>
                <p className="font-semibold text-navy-900">{NEED_LABELS[n].label}</p>
                <p className="mt-0.5 text-sm text-slate-500">{NEED_LABELS[n].hint}</p>
              </button>
            ))}
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <p className="text-sm text-slate-500 sm:col-span-2">You chose: <b className="text-navy-900">{f.needType && NEED_LABELS[f.needType].label}</b> · <button type="button" className="text-brand-700 underline" onClick={() => setStep(0)}>change</button></p>
            <Field label="Requirement title" error={e.title} className="sm:col-span-2" hint="A short summary, e.g. “300 bags of cement for house”">
              <Input value={f.title} onChange={(ev) => set('title', ev.target.value)} maxLength={120} />
            </Field>
            <Field label="Category" error={e.category}>
              <Input list="cr-cats" value={f.category} onChange={(ev) => set('category', ev.target.value)} placeholder={cats[0] ?? 'Category'} />
              <datalist id="cr-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field label="Required date or start date (optional)" error={e.requiredDate}><Input type="date" value={f.requiredDate} min={new Date().toISOString().slice(0, 10)} onChange={(ev) => set('requiredDate', ev.target.value)} /></Field>
            <Field label="Description" error={e.description} className="sm:col-span-2" hint="What do you need? Size, quality, brand or anything that helps vendors quote. Do not write your phone number here.">
              <Textarea value={f.description} onChange={(ev) => set('description', ev.target.value)} rows={5} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity (optional)" error={e.quantity}><NumberInput value={f.quantity === '' ? 0 : f.quantity} emptyValue={0} onValueChange={(v) => set('quantity', v || '')} decimals={2} /></Field>
              <Field label="Unit" error={e.unit}><Select value={f.unit} onChange={(ev) => set('unit', ev.target.value)}><option value="">Choose</option>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
            </div>
            <Field label="Estimated budget in NPR (optional)" error={e.budget}><NumberInput value={f.budget === '' ? 0 : f.budget} onValueChange={(v) => set('budget', v || '')} /></Field>
            <div className="sm:col-span-2"><p className="label">Project location</p><p className="text-xs text-slate-500">Vendors see only the municipality and ward until you choose one.</p></div>
            <LocationFields value={f.location} onChange={(v) => set('location', v)} errors={{ province: e['location.province'] ?? e.location, district: e['location.district'], municipality: e['location.municipality'], ward: e['location.ward'] }} />
            <Field label="Exact site address (optional, kept private)" error={e.siteAddress} className="sm:col-span-2"><Input value={f.siteAddress} onChange={(ev) => set('siteAddress', ev.target.value)} placeholder="Tole, street, house number or landmark" /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.needsDelivery} onChange={(ev) => set('needsDelivery', ev.target.checked)} />Materials need to be delivered</label>
            {f.needsDelivery && <Field label="Delivery location (kept private)" error={e.deliveryAddress} className="sm:col-span-2"><Input value={f.deliveryAddress} onChange={(ev) => set('deliveryAddress', ev.target.value)} placeholder="Where should materials be delivered?" /></Field>}
            <Field label="Photos, drawings, plans or BOQ (optional)" className="sm:col-span-2" hint="PNG, JPEG, PDF, XLSX or DOCX, up to 10 files. Shown only to vendors who can quote.">
              <FileUploads value={f.files} onChange={(v) => set('files', v)} />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Notice>These details are <b>not shown to vendors</b>. They are shared only with the vendor you select, after that vendor confirms.</Notice>
            <span className="hidden sm:block" />
            <Field label="Your name" error={e.contactName}><Input value={f.contactName} onChange={(ev) => set('contactName', ev.target.value)} autoComplete="name" /></Field>
            <Field label="Phone number" error={e.phone}><Input value={f.phone} onChange={(ev) => set('phone', ev.target.value)} inputMode="tel" autoComplete="tel" placeholder="98XXXXXXXX" /></Field>
            <Field label="Email (optional)" error={e.email}><Input type="email" value={f.email} onChange={(ev) => set('email', ev.target.value)} autoComplete="email" /></Field>
            <Field label="Preferred contact method" error={e.preferredContact}><Select value={f.preferredContact} onChange={(ev) => set('preferredContact', ev.target.value as ContactMethod)}>{CONTACT_METHODS.map((m) => <option key={m} value={m}>{CONTACT_METHOD_LABELS[m]}</option>)}</Select></Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="text-xs text-slate-500">Need</dt><dd>{f.needType && NEED_LABELS[f.needType].label}</dd></div>
              <div><dt className="text-xs text-slate-500">Title</dt><dd className="font-semibold">{f.title}</dd></div>
              <div><dt className="text-xs text-slate-500">Category</dt><dd>{f.category}</dd></div>
              <div><dt className="text-xs text-slate-500">Quantity</dt><dd>{f.quantity === '' ? '—' : `${f.quantity} ${f.unit}`}</dd></div>
              <div><dt className="text-xs text-slate-500">Budget</dt><dd>{f.budget === '' ? 'Not given' : `NPR ${f.budget.toLocaleString()}`}</dd></div>
              <div><dt className="text-xs text-slate-500">Required by</dt><dd>{f.requiredDate || 'Flexible'}</dd></div>
              <div><dt className="text-xs text-slate-500">Location shown to vendors</dt><dd>{[f.location.ward ? `Ward ${f.location.ward}` : '', f.location.municipality, f.location.district].filter(Boolean).join(', ')}</dd></div>
              <div><dt className="text-xs text-slate-500">Attachments</dt><dd>{f.files.length || 'None'}</dd></div>
              <div><dt className="text-xs text-slate-500">Contact (private)</dt><dd>{f.contactName} · {f.phone} · {CONTACT_METHOD_LABELS[f.preferredContact]}</dd></div>
            </dl>
            <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3">{f.description}</p>
          </div>
        )}

        {act.error && <div className="mt-4"><ErrorBox message={act.error} /></div>}
        <div className="mt-6 flex justify-between gap-3 border-t pt-4">
          {step > 0 ? <Button variant="secondary" onClick={() => setStep(step - 1)}><ArrowLeft className="h-4 w-4" />Back</Button> : <span />}
          {step < 3 && step > 0 && <Button disabled={!validStep(step)} onClick={() => setStep(step + 1)}>Next<ArrowRight className="h-4 w-4" /></Button>}
          {step === 3 && (user ? <Button busy={act.busy} onClick={submit}>{editId ? 'Save changes' : 'Submit requirement'}</Button> : <Button onClick={() => nav(`/login?next=${encodeURIComponent('/construction/post')}`)}>Sign in to submit</Button>)}
        </div>
      </Card>
    </div>
  );
}
