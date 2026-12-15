// Renders the homepage from the layout an admin published. The section builder uses the same component for its preview.
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronLeft, ChevronRight, Clock, FileCheck2, Gavel, Lock, Scale, ShieldCheck, Truck } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { ProductCard, recentlyViewedIds } from './product';
import { CompanyStrip, Creative, Items, PromoGroup, SmartLink, SponsoredProducts, SupplierCard, TrackedHero, TrackedSupplier, useRotation } from './promo';
import { cx } from './ui';
import { DEFAULT_DESIGN, isDark, type HomeView, type PublicBanner, type PublicPromo, type PublicSection, type Template } from '@shared/promotions';
import type { Paginated, Product } from '@shared/types';

type P = Product & { vendorName?: string };

const PostButton = () => <Link to="/procurement/new" className="relative z-10 inline-flex items-center gap-2 rounded-lg border border-current px-6 py-3 text-sm font-bold hover:bg-white/10"><Gavel className="h-4 w-4" />Post a requirement</Link>;

function ProcurementSteps() {
  return (
    <div className="hidden rounded-2xl border border-current/10 bg-white/5 p-6 lg:block">
      <p className="text-xs font-semibold tracking-wider uppercase opacity-70">Bulk procurement in 4 steps</p>
      <ol className="mt-4 space-y-4">
        {([[FileCheck2, 'Post your requirement', 'Items, quantity, specifications, delivery and deadline.'], [BadgeCheck, 'Matched suppliers quote', 'Verified suppliers in your category and area are invited.'], [Lock, 'Sealed quotations', 'Suppliers never see each other’s prices.'], [Scale, 'Compare and award', 'Shortlist, negotiate, award and issue a purchase order.']] as const).map(([I, t, d]) => (
          <li key={t} className="flex gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10"><I className="h-5 w-5" /></span><div><p className="font-semibold">{t}</p><p className="text-sm opacity-70">{d}</p></div></li>
        ))}
      </ol>
    </div>
  );
}

/** A banner without a picture keeps the procurement guide beside its text; with one, the picture takes the space. */
export function HeroBannerView({ b }: { b: PublicBanner }) {
  const creative = <Creative heading="h1" size="hero" title={b.title} text={b.subtitle} imageUrl={b.imageUrl} mobileImageUrl={b.mobileImageUrl} linkUrl={b.linkUrl} design={b.design} extra={<PostButton />} />;
  if (b.imageUrl || b.mobileImageUrl) return creative;
  return <div style={{ backgroundColor: b.design.background }} className={isDark(b.design.background) ? 'text-white' : 'text-navy-900'}><div className="mx-auto grid max-w-[1400px] items-center gap-6 lg:grid-cols-[1.3fr_1fr] lg:pr-4">{creative}<ProcurementSteps /></div></div>;
}

function Hero({ banners, promos }: { banners: PublicBanner[]; promos: PublicPromo[] }) {
  const { config } = useAuth();
  const list = banners.length ? banners : [{ id: 'default', title: 'Shop online, or let suppliers compete for your bulk order.', subtitle: config?.tagline ?? '', imageUrl: '', mobileImageUrl: '', linkUrl: '/shop', design: { ...DEFAULT_DESIGN, buttonText: 'Shop now' } }];
  const slides = [...list.map((b) => ({ id: b.id, node: <HeroBannerView b={b} /> })), ...promos.map((p) => ({ id: p.id, node: <TrackedHero p={p} /> }))];
  const { i, setI, hover } = useRotation(slides.length);
  const btn = 'rounded-full bg-black/40 p-1.5 text-white hover:bg-black/60';
  return (
    <section aria-label="Highlights" className="relative" {...hover}>
      <div key={slides[i].id}>{slides[i].node}</div>
      {slides.length > 1 && (
        <div className="absolute inset-x-0 bottom-3 z-10 flex items-center justify-center gap-2">
          <button type="button" aria-label="Previous banner" onClick={() => setI(i + slides.length - 1)} className={btn}><ChevronLeft className="h-4 w-4" /></button>
          {slides.map((s, k) => <button type="button" key={s.id} aria-label={`Banner ${k + 1}`} aria-current={k === i} onClick={() => setI(k)} className={cx('h-2.5 rounded-full ring-1 ring-black/30 transition-all', k === i ? 'w-7 bg-white' : 'w-2.5 bg-white/60')} />)}
          <button type="button" aria-label="Next banner" onClick={() => setI(i + 1)} className={btn}><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
    </section>
  );
}

function TrustStrip() {
  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto grid max-w-[1400px] grid-cols-2 gap-4 px-4 py-5 text-sm md:grid-cols-4">
        {([[ShieldCheck, 'Verified sellers and suppliers'], [Truck, 'Delivery across Nepal'], [Clock, 'Deadlines enforced by the server'], [FileCheck2, 'Every action audited']] as const).map(([I, t]) => <div key={t} className="flex items-center gap-2 text-slate-600"><I className="h-5 w-5 shrink-0 text-brand-600" />{t}</div>)}
      </div>
    </div>
  );
}

const TEXT = { LEFT: 'text-left', CENTER: 'text-center', RIGHT: 'text-right' };
/** Title, subtitle, header picture and "view all" link shared by every section. */
function Frame({ s, children }: { s: PublicSection; children: ReactNode }) {
  const band = Boolean(s.background);
  return (
    <section className={cx('min-w-0', band && 'rounded-2xl p-5 sm:p-8')} style={band ? { backgroundColor: s.background } : undefined}>
      {s.imageUrl && <img src={s.imageUrl} alt="" loading="lazy" className="mb-5 h-32 w-full rounded-xl object-cover sm:h-48" />}
      {(s.title || s.subtitle || s.linkLabel) && (
        <div className={cx('mb-4 flex items-end justify-between gap-4', band && isDark(s.background) ? 'text-white' : 'text-navy-900')}>
          <div className={cx('min-w-0 flex-1', TEXT[s.textAlign])}>{s.title && <h2 className="text-xl font-bold break-words">{s.title}</h2>}{s.subtitle && <p className="mt-1 text-sm opacity-80">{s.subtitle}</p>}</div>
          {s.linkLabel && s.linkUrl && <SmartLink to={s.linkUrl} className={cx('shrink-0 text-sm font-semibold', band && isDark(s.background) ? 'underline' : 'text-brand-700')}>{s.linkLabel} →</SmartLink>}
        </div>
      )}
      {children}
    </section>
  );
}

const cols = (s: PublicSection) => (s.width === 'HALF' ? Math.min(2, s.columns) : s.columns);
function Products({ s, items }: { s: PublicSection; items: P[] }) {
  return <Frame s={s}><Items columns={cols(s)} carousel={s.layout === 'CAROUSEL'}>{items.map((p) => <ProductCard key={p.id} p={p} />)}</Items></Frame>;
}
function RecentlyViewed({ s }: { s: PublicSection }) {
  const { user } = useAuth();
  const ids = recentlyViewedIds().slice(0, s.limit);
  const mine = useApi<P[]>(user ? '/me/history' : null);
  const { data } = useApi<Paginated<P>>(!user && ids.length ? `/products?ids=${ids.join(',')}&pageSize=${s.limit}` : null);
  const items = user ? mine.data?.slice(0, s.limit) : data?.items;
  return items?.length ? <Products s={s} items={items} /> : null;
}

function CustomContent({ s }: { s: PublicSection }) {
  const dark = s.background && isDark(s.background);
  const text = (
    <div className={cx('flex flex-col justify-center gap-3 p-6 sm:p-10', TEXT[s.textAlign])}>
      {s.title && <h2 className="text-2xl font-bold break-words">{s.title}</h2>}
      {s.subtitle && <p className="whitespace-pre-line opacity-90">{s.subtitle}</p>}
      {s.linkLabel && s.linkUrl && <div><SmartLink to={s.linkUrl} className="inline-block rounded-lg bg-accent-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-accent-700">{s.linkLabel}</SmartLink></div>}
    </div>
  );
  return (
    <section className={cx('overflow-hidden rounded-2xl', dark ? 'text-white' : 'text-navy-900', !s.background && 'border border-slate-200 bg-white')} style={s.background ? { backgroundColor: s.background } : undefined}>
      {s.imageUrl && s.layout !== 'TEXT' ? <div className="grid md:grid-cols-2"><img src={s.imageUrl} alt="" loading="lazy" className={cx('h-56 w-full object-cover md:h-full', s.layout === 'IMAGE_RIGHT' && 'md:order-2')} />{text}</div> : text}
      {s.cards.length > 0 && <div className="px-6 pb-6 sm:px-10 sm:pb-10"><Cards s={s} /></div>}
    </section>
  );
}
function Cards({ s }: { s: PublicSection }) {
  return (
    <Items columns={cols(s)} carousel={s.layout === 'CAROUSEL'} wide>
      {s.cards.map((c) => (
        <div key={c.id} className={cx('flex h-full flex-col overflow-hidden rounded-xl border border-slate-200', c.background ? (isDark(c.background) ? 'text-white' : 'text-navy-900') : 'bg-white text-navy-900')} style={c.background ? { backgroundColor: c.background } : undefined}>
          {s.cardImages[c.id] && <img src={s.cardImages[c.id]} alt="" loading="lazy" className="h-40 w-full object-cover" />}
          <div className="flex flex-1 flex-col gap-2 p-4">
            <h3 className="font-bold break-words">{c.title}</h3>
            {c.text && <p className="text-sm opacity-85">{c.text}</p>}
            {c.linkUrl && <SmartLink to={c.linkUrl} className="mt-auto pt-1 text-sm font-semibold underline">{c.buttonText || 'Learn more'}</SmartLink>}
          </div>
        </div>
      ))}
    </Items>
  );
}

function Section({ s }: { s: PublicSection }) {
  switch (s.type) {
    case 'RECENTLY_VIEWED': return <RecentlyViewed s={s} />;
    case 'CUSTOM_CONTENT': return <CustomContent s={s} />;
    case 'PROMO_CARDS': return <Frame s={s}><Cards s={s} /></Frame>;
    case 'SPONSORED_COMPANIES': return <Frame s={s}><CompanyStrip items={s.promos!} placement="HOME_COMPANIES" /></Frame>;
    case 'SPONSORED_PRODUCTS': return <Frame s={s}><SponsoredProducts items={s.promos!} placement="HOME_PRODUCTS" columns={cols(s)} carousel={s.layout === 'CAROUSEL'} /></Frame>;
    case 'AD_BANNERS': return <Frame s={s}><PromoGroup items={s.promos!} placement="HOME_PROMO" template={s.template as Template} /></Frame>;
    case 'FEATURED_SUPPLIERS': return <Frame s={s}><Items columns={cols(s)} wide>{[...s.promos!.map((p) => <TrackedSupplier key={p.id} p={p} />), ...s.suppliers!.map((v) => <SupplierCard key={v.id} v={v} />)]}</Items></Frame>;
    case 'CATEGORY_GRID': return (
      <Frame s={s}><Items columns={cols(s)}>{s.categories!.map((c) => (
        <Link key={c.id} to={`/shop?category=${c.id}`} className="card flex flex-col items-center gap-2 p-4 text-center text-sm font-semibold text-navy-900 transition hover:border-brand-500 hover:shadow-md"><span className="grid h-10 w-10 place-items-center rounded-full bg-brand-50 text-brand-700">{c.name.slice(0, 1)}</span>{c.name}</Link>
      ))}</Items></Frame>
    );
    case 'BRANDS': return <Frame s={s}><div className="flex flex-wrap gap-2">{s.brands!.map((b) => <Link key={b.id} to={`/shop?brand=${b.id}`} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:border-brand-500">{b.name}</Link>)}</div></Frame>;
    case 'PROCUREMENT_CTA': return (
      <section className="overflow-hidden rounded-2xl bg-navy-900 p-8 text-white md:p-12">
        <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
          <div><p className="text-xs font-semibold tracking-wider text-slate-300 uppercase">Bulk procurement</p><h2 className="mt-1 text-2xl font-bold">{s.title}</h2><p className="mt-2 max-w-2xl text-slate-300">{s.subtitle}</p></div>
          <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
            <Link to="/procurement/new" className="rounded-lg bg-accent-600 px-6 py-3 text-center text-sm font-bold uppercase shadow hover:bg-accent-700">Post a requirement</Link>
            <Link to="/bulk-procurement" className="rounded-lg border border-white/30 px-6 py-3 text-center text-sm font-semibold hover:bg-white/10">See open requirements</Link>
          </div>
        </div>
      </section>
    );
    default: return <Products s={s} items={s.products ?? []} />;
  }
}

/** Sections with nothing to show are left out, so an empty heading never appears. */
function hasContent(s: PublicSection, signedIn: boolean) {
  switch (s.type) {
    case 'SPONSORED_COMPANIES': case 'SPONSORED_PRODUCTS': case 'AD_BANNERS': return Boolean(s.promos?.length);
    case 'FEATURED_SUPPLIERS': return Boolean(s.promos?.length || s.suppliers?.length);
    case 'CATEGORY_GRID': return Boolean(s.categories?.length);
    case 'BRANDS': return Boolean(s.brands?.length);
    case 'PROMO_CARDS': return s.cards.length > 0;
    case 'CUSTOM_CONTENT': return Boolean(s.title || s.subtitle || s.cards.length || s.imageUrl);
    case 'RECENTLY_VIEWED': return signedIn || recentlyViewedIds().length > 0;
    case 'PROCUREMENT_CTA': case 'HERO_BANNERS': case 'TRUST_STRIP': return true;
    default: return Boolean(s.products?.length);
  }
}
const isFullBleed = (s: PublicSection) => s.type === 'HERO_BANNERS' || s.type === 'TRUST_STRIP';

export function HomeSections({ view }: { view: HomeView }) {
  const { user } = useAuth();
  const sections = view.sections.filter((s) => hasContent(s, Boolean(user)));
  // Full-width sections at the top stay edge to edge; the sidebar starts below them.
  const lead = sections.findIndex((s) => !isFullBleed(s));
  const top = lead < 0 ? sections : sections.slice(0, lead);
  const rest = lead < 0 ? [] : sections.slice(lead);
  const full = (s: PublicSection) => (s.type === 'HERO_BANNERS' ? <Hero key={s.id} banners={view.banners} promos={view.heroPromos} /> : <TrustStrip key={s.id} />);
  const blocks: ReactNode[] = [];
  for (let i = 0; i < rest.length; i++) {
    const s = rest[i], next = rest[i + 1];
    if (isFullBleed(s)) blocks.push(<div key={s.id} className="overflow-hidden rounded-2xl">{full(s)}</div>);
    else if (s.width === 'HALF' && next?.width === 'HALF' && !isFullBleed(next)) { blocks.push(<div key={s.id} className="grid gap-10 lg:grid-cols-2"><Section s={s} /><Section s={next} /></div>); i++; } else blocks.push(<Section key={s.id} s={s} />);
  }
  const side = view.sidebar.length > 0;
  return (
    <div>
      {top.map(full)}
      <div className={cx('mx-auto max-w-[1400px] px-4 py-12', side && 'grid gap-10 xl:grid-cols-[minmax(0,1fr)_280px]')}>
        <div className="min-w-0 space-y-14">{blocks}</div>
        {side && <aside aria-label="Sponsored" className="self-start xl:sticky xl:top-32"><PromoGroup items={view.sidebar} placement="HOME_SIDEBAR" template="SIDEBAR" /></aside>}
      </div>
    </div>
  );
}
