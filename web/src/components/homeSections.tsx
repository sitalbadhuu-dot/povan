// Renders the homepage from the layout an admin published. The section builder uses the same component for its preview.
import { useContext, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, FileCheck2, FileText, Lock, MapPin, Pause, Play, Scale, Star, TrendingUp, Truck, Users } from 'lucide-react';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth';
import { money } from '../lib/format';
import { finalPrice, ProductCard, recentlyViewedIds, Stars } from './product';
import { categoryIcon } from './categoryIcons';
import { CompanyLogo, CompanyStrip, Creative, Items, PreviewContext, PromoGroup, SmartLink, SponsoredTag, SponsoredProducts, SupplierCard, Tracked, TrackedHero, TrackedSupplier, useRotation } from './promo';
import { Badge, cx } from './ui';
import { isDark, type HomeView, type PublicBanner, type PublicPromo, type PublicSection, type PublicSupplier, type Template } from '@shared/promotions';
import type { CardProduct } from '@shared/types';
import { nameOf } from '../i18n/lang';

type P = CardProduct;

const QUOTE_STEPS = [
  [FileCheck2, 'Post your requirement', 'Items, quantity, specifications, delivery and deadline.'], [Users, 'Matched suppliers quote', 'Verified suppliers in your category and area are invited.'],
  [Lock, 'Quotations stay sealed', 'Suppliers never see each other’s prices.'], [Scale, 'Compare and award', 'Shortlist, negotiate, then issue a purchase order.'],
] as const;

/** A real photo behind the text, darkened in the theme colour so the text stays readable. */
function PhotoSlide({ src, children }: { src: string; children: ReactNode }) {
  return <div className="hero-photo"><img src={src} alt="" /><div className="wrap hero-text min-[1101px]:grid min-[1101px]:grid-cols-[1.1fr_1fr] min-[1101px]:items-center min-[1101px]:gap-12">{children}</div></div>;
}
/** The first slide: the shop, with the products selling best right now. */
function ShopSlide() {
  const { data, loading } = useApi<P[]>('/home/products', { remember: true });
  const top = data ?? [];
  return (
    <PhotoSlide src="/img/hero-store.webp">
      <div>
        <h1>Shop from verified sellers across Nepal</h1>
        <p className="hero-lead">Laptops, furniture, supplies and more, delivered to your home or office.</p>
        <div className="flex flex-wrap gap-3"><Link to="/shop" className="btn btn-red btn-big">Shop products</Link><Link to="/bulk-deals" className="btn btn-glass btn-big">See bulk deals</Link></div>
      </div>
      {(loading || top.length === 3) && (
        <div className="mt-9 max-md:hidden min-[1101px]:mt-0">
          <p className="mb-3 flex w-fit items-center gap-2 rounded-full bg-navy-950/75 px-3.5 py-1.5 font-semibold"><TrendingUp className="h-5 w-5" />Trending now</p>
          <ul className="hero-top">{loading ? [0, 1, 2].map((i) => <li key={i} className="bone bone-dark !rounded-[14px]" />) : top.map((p) => <li key={p.id}><Link to={`/product/${p.slug}`}><img src={p.images[0]} alt="" /><span><b className="line-clamp-2">{nameOf(p)}</b><span className="num">{money(finalPrice(p))}</span></span></Link></li>)}</ul>
        </div>
      )}
      {top.length === 3 && (
        <div className="mt-10 min-w-0 md:hidden">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium opacity-90"><TrendingUp className="h-4 w-4" />Trending now</p>
          <ul className="hero-trend">{top.map((p) => <li key={p.id}><Link to={`/product/${p.slug}`}><img src={p.images[0]} alt="" /><span className="min-w-0"><span className="block truncate font-medium">{nameOf(p)}</span><span className="num block opacity-85">{money(finalPrice(p))}</span></span></Link></li>)}</ul>
        </div>
      )}
    </PhotoSlide>
  );
}
/** Five stars, filled as far as the rating goes. */
function StarRow({ value }: { value: number }) {
  const five = (cls: string) => [0, 1, 2, 3, 4].map((i) => <Star key={i} className={cx('h-4 w-4 shrink-0', cls)} />);
  return <span className="relative inline-flex" aria-hidden><span className="flex">{five('fill-slate-200 text-slate-200')}</span><span className="absolute inset-y-0 left-0 flex overflow-hidden" style={{ width: `${value * 20}%` }}>{five('fill-[#e9a23b] text-[#e9a23b]')}</span></span>;
}
/** The second slide: suppliers who are ready to quote for bulk orders. */
function RequirementSlide() {
  const { data, loading } = useApi<PublicSupplier[]>('/home/suppliers', { remember: true });
  const list = data ?? [];
  return (
    <PhotoSlide src="/img/hero-requirement.webp">
      <div>
        <h1>Buying in bulk? Let suppliers compete</h1>
        <p className="hero-lead">Post one requirement. Verified suppliers send sealed quotations, and you choose the best one.</p>
        <div className="flex flex-wrap gap-3"><Link to="/procurement/new" className="btn btn-red btn-big">Post a requirement</Link><Link to="/how-it-works" className="btn btn-glass btn-big">How it works</Link></div>
      </div>
      {(loading || list.length > 1) && (
        <div className="mt-9 w-full max-w-[520px] min-w-0 self-center min-[1101px]:mt-0 min-[1101px]:justify-self-end">
          <p className="mb-3 flex w-fit items-center gap-2 rounded-full bg-navy-950/75 px-3.5 py-1.5 font-semibold"><BadgeCheck className="h-5 w-5" />Verified suppliers, ready for your bulk order</p>
          <ul className="space-y-2.5">
            {loading ? [0, 1, 2, 3].map((i) => <li key={i} className="bone bone-dark h-[76px] !rounded-[14px] max-md:last:hidden" />) : list.map((v) => (
              <li key={v.id} className="max-md:nth-4:hidden">
                <Link to={`/store/${v.slug}`} className="flex min-h-[76px] items-center gap-3.5 rounded-[14px] bg-white px-4 py-3 text-ink shadow-xl transition hover:-translate-y-0.5">
                  <CompanyLogo src={v.logoUrl} name={v.name} className="h-12 w-12" />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="flex items-center gap-1.5"><b className="truncate text-[17px] font-semibold text-navy-900">{v.name}</b><BadgeCheck className="h-[18px] w-[18px] shrink-0 fill-brand-600 text-white" aria-label="Verified" /></span>
                    <span className="block truncate text-sm text-muted">{[v.category, v.location.split(',')[0]].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 text-right leading-snug">
                    <span className="flex items-center justify-end gap-1.5"><span className="max-sm:hidden"><StarRow value={v.rating} /></span><Star className="h-4 w-4 fill-[#e9a23b] text-[#e9a23b] sm:hidden" aria-hidden /><b className="num font-bold text-navy-900">{v.rating.toFixed(1)}</b></span>
                    <span className="block text-sm text-muted">{v.reviews} reviews</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </PhotoSlide>
  );
}

/** A banner from Banner Management, exactly as configured. */
export const HeroBannerView = ({ b }: { b: PublicBanner }) => <Creative heading="h1" size="hero" title={b.title} text={b.subtitle} imageUrl={b.imageUrl} mobileImageUrl={b.mobileImageUrl} linkUrl={b.linkUrl} design={b.design} />;

export const SLIDE_MS = 5000;
/** Slideshow: Shop, Post a requirement, then admin banners and hero advertisements. Five seconds each, round and round. */
function Hero({ banners, promos }: { banners: PublicBanner[]; promos: PublicPromo[] }) {
  const preview = useContext(PreviewContext);
  const slides: { id: string; name: string; node: ReactNode }[] = [
    { id: 'shop', name: 'Shop', node: <ShopSlide /> }, { id: 'requirement', name: 'Post a requirement', node: <RequirementSlide /> },
    ...banners.map((b) => ({ id: b.id, name: b.title, node: <HeroBannerView b={b} /> })), ...promos.map((p) => ({ id: p.id, name: p.title || p.advertiserName, node: <TrackedHero p={p} /> })),
  ];
  const { i, setI, stopped, setStopped, hold } = useRotation(slides.length, SLIDE_MS);
  const btn = 'grid h-9 w-9 place-items-center rounded-full hover:bg-white/20';
  return (
    <section aria-label="Highlights" aria-roledescription="carousel" className="hero" {...hold}>
      {/* Every slide keeps its place, so the page does not jump when the picture changes. A hidden advertisement is not counted as seen. */}
      {slides.map((s, k) => <div key={s.id} className="hero-slide" data-on={k === i} aria-hidden={k !== i} role="group" aria-roledescription="slide" aria-label={`${k + 1} of ${slides.length}: ${s.name}`}><PreviewContext.Provider value={preview || k !== i}>{s.node}</PreviewContext.Provider></div>)}
      <div className="on-dark absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center min-[1101px]:left-[max(clamp(16px,3vw,32px),calc((100%-1320px)/2+32px))] min-[1101px]:translate-x-0 gap-1 rounded-full bg-navy-950/70 px-1.5 py-1 text-white">
        <button type="button" aria-label="Previous slide" onClick={() => setI(i + slides.length - 1)} className={btn}><ChevronLeft className="h-5 w-5" /></button>
        {slides.map((s, k) => <button type="button" key={s.id} aria-label={`Slide ${k + 1}: ${s.name}`} aria-current={k === i} onClick={() => setI(k)} className="grid h-9 min-w-6 place-items-center"><span className={cx('block h-2.5 rounded-full transition-all', k === i ? 'w-7 bg-white' : 'w-2.5 bg-white/55')} /></button>)}
        <button type="button" aria-label="Next slide" onClick={() => setI(i + 1)} className={btn}><ChevronRight className="h-5 w-5" /></button>
        <button type="button" aria-label={stopped ? 'Play slideshow' : 'Pause slideshow'} onClick={() => setStopped(!stopped)} className={btn}>{stopped ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
      </div>
    </section>
  );
}

/** Four short promises; phones show three in one small line. */
function TrustStrip() {
  return (
    <div className="md:border-b md:bg-white">
      <ul className="wrap flex flex-wrap justify-center gap-x-3 gap-y-1 pt-4 text-xs text-muted md:hidden">
        {([[BadgeCheck, 'Verified sellers'], [Truck, 'All of Nepal'], [Lock, 'Sealed quotes']] as const).map(([I, t]) => <li key={t} className="flex items-center gap-1.5"><I className="h-4 w-4 shrink-0" aria-hidden />{t}</li>)}
      </ul>
      <ul className="wrap flex flex-wrap justify-between gap-x-7 gap-y-2 py-[18px] font-medium max-md:hidden">
        {([[BadgeCheck, 'Verified sellers and suppliers'], [Truck, 'Delivery across Nepal'], [Lock, 'Quotes stay sealed until opening'], [FileText, 'Every action recorded']] as const).map(([I, t]) => <li key={t} className="flex items-center gap-2.5"><I className="h-5 w-5 shrink-0 text-brand-600" />{t}</li>)}
      </ul>
    </div>
  );
}

const EXAMPLE_QUOTES = [['Supplier A', '12,20,400', 86, '36-month warranty, 10-day delivery.', 'Best overall'], ['Supplier B', '11,43,800', 81, '24-month warranty, 14-day delivery.', ''], ['Supplier C', '11,69,550', 78, '24-month warranty, 21-day delivery.', ''], ['Supplier D', '8,92,700', 76, '12-month warranty, only partly meets the specification.', 'Lowest price']] as const;
/** The bulk buying block: how it works beside an example comparison. */
function ProcurementBand({ s }: { s: PublicSection }) {
  return (
    <div className="grid items-center gap-[clamp(32px,5vw,80px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div>
        <h2 className="text-[clamp(28px,3vw,38px)] font-bold text-white">{s.title}</h2>
        {s.subtitle && <p className="mt-3 max-w-[52ch]">{s.subtitle}</p>}
        <ol className="steps mt-7 mb-2">{QUOTE_STEPS.map(([I, t, d]) => <li key={t}><I aria-hidden /><b className="block text-lg leading-snug text-white">{t}</b>{d}</li>)}</ol>
        <div className="flex flex-wrap gap-3"><Link to="/procurement/new" className="btn btn-red btn-big">Post a requirement</Link><Link to="/bulk-procurement" className="btn btn-glass btn-big text-white">See open requirements</Link></div>
      </div>
      <div className="sheet">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-2xl font-bold text-navy-900">10 office laptops for an IT lab</h3><Badge color="amber">Example</Badge></div>
        <p className="mt-1 text-muted">Scored on price, specification, warranty, delivery and experience</p>
        <ul className="mt-4">{EXAMPLE_QUOTES.map(([n, price, score, why, tag], k) => (
          <li key={n} className="border-t py-3">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="flex items-center gap-2"><b className="text-navy-900">{n}</b>{tag && <Badge color={k === 0 ? 'green' : 'amber'}>{tag}</Badge>}</span><span className="num text-[19px] font-semibold text-navy-900">NPR {price}</span></p>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-[5px] bg-line"><div className={cx('h-full rounded-[5px]', k === 0 ? 'bg-success' : 'bg-brand-200')} style={{ width: `${score}%` }} /></div>
            <p className="mt-1 text-sm text-muted">Scores {score} of 100. {why}</p>
          </li>))}</ul>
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
        <div className={cx('mb-[22px] flex flex-wrap items-end justify-between gap-x-6 gap-y-1', band && isDark(s.background) ? 'text-white' : 'text-navy-900')}>
          <div className={cx('min-w-0 flex-1', TEXT[s.textAlign])}>{s.title && <h2 className="text-[clamp(26px,2.6vw,34px)] font-bold break-words">{s.title}</h2>}{s.subtitle && <p className="mt-1.5 max-w-[60ch] opacity-80">{s.subtitle}</p>}</div>
          {s.linkLabel && s.linkUrl && <SmartLink to={s.linkUrl} className={cx('more', band && isDark(s.background) && '!text-white underline')}>{s.linkLabel}<ArrowRight className="h-4 w-4" /></SmartLink>}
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
  const { data } = useApi<P[]>(!user && ids.length ? `/home/products?ids=${ids.join(',')}` : null);
  const items = user ? mine.data?.slice(0, s.limit) : data;
  return items?.length ? <Products s={s} items={items} /> : null;
}

function CustomContent({ s }: { s: PublicSection }) {
  const dark = s.background && isDark(s.background);
  const text = (
    <div className={cx('flex flex-col justify-center gap-3 p-6 sm:p-10', TEXT[s.textAlign])}>
      {s.title && <h2 className="text-2xl font-bold break-words">{s.title}</h2>}
      {s.subtitle && <p className="whitespace-pre-line opacity-90">{s.subtitle}</p>}
      {s.linkLabel && s.linkUrl && <div><SmartLink to={s.linkUrl} className="btn btn-red">{s.linkLabel}</SmartLink></div>}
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

const CAT_COLS: Record<number, string> = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4', 5: 'sm:grid-cols-2 lg:grid-cols-5', 6: 'sm:grid-cols-2 lg:grid-cols-6' };
/** One category per row on phones, where the first ones are shown and the rest open on request. */
function Categories({ s }: { s: PublicSection }) {
  const FIRST = 6;
  const [all, setAll] = useState(false);
  const list = s.categories!;
  return (
    <Frame s={s}>
      <ul className={cx('cats grid gap-x-10', CAT_COLS[cols(s)])}>
        {list.map((c, i) => { const I = categoryIcon(c.id); return <li key={c.id} className={!all && i >= FIRST ? 'max-sm:hidden' : undefined}><Link to={`/shop?category=${c.id}`}><I className="h-6 w-6 shrink-0 text-brand-600" />{c.name}</Link></li>; })}
      </ul>
      {!all && list.length > FIRST && <button type="button" className="btn btn-line mt-4 w-full sm:hidden" onClick={() => setAll(true)}>Show all {list.length} categories</button>}
    </Frame>
  );
}

/** Suppliers as a plain list, used when the section has one column. */
function SupplierRows({ s }: { s: PublicSection }) {
  const rows = [...s.promos!.map((p) => ({ v: p.supplier!, p })), ...s.suppliers!.map((v) => ({ v, p: undefined }))];
  return (
    <ul className="border-t-2 border-navy-900">{rows.map(({ v, p }) => {
      const row = (
        <SmartLink to={p?.linkUrl ?? `/store/${v.slug}`} sponsored={Boolean(p)} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-0.5 border-b py-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.6fr)_minmax(0,1fr)_110px_24px]">
          <span className="flex flex-wrap items-center gap-2"><b className="font-head text-xl leading-tight font-semibold text-navy-900 group-hover:text-brand-700">{v.name}</b>{v.verified && <Badge color="green"><BadgeCheck className="h-3.5 w-3.5" />Verified</Badge>}{p && <SponsoredTag label={p.label} />}</span>
          <span className="col-start-1 line-clamp-1 text-muted lg:col-start-auto">{v.category || p?.description || v.description}</span>
          <span className="col-start-1 flex items-center gap-1.5 text-muted lg:col-start-auto">{v.location && <><MapPin className="h-4 w-4 shrink-0" />{v.location}</>}</span>
          <span className="col-start-2 row-start-1 lg:col-start-auto lg:row-start-auto">{v.rating > 0 && <Stars value={v.rating} />}</span>
          <ArrowRight className="hidden h-5 w-5 text-brand-600 lg:block" />
        </SmartLink>
      );
      return <li key={p?.id ?? v.id}>{p ? <Tracked promo={p} placement="HOME_SUPPLIERS">{row}</Tracked> : row}</li>;
    })}</ul>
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
    case 'FEATURED_SUPPLIERS': return cols(s) === 1 ? <Frame s={s}><SupplierRows s={s} /></Frame> : <Frame s={s}><Items columns={cols(s)} wide>{[...s.promos!.map((p) => <TrackedSupplier key={p.id} p={p} />), ...s.suppliers!.map((v) => <SupplierCard key={v.id} v={v} />)]}</Items></Frame>;
    case 'CATEGORY_GRID': return <Categories s={s} />;
    case 'BRANDS': return <Frame s={s}><div className="flex flex-wrap gap-2">{s.brands!.map((b) => <Link key={b.id} to={`/shop?brand=${b.id}`} className="rounded-lg bg-brand-50 px-4 py-2.5 font-medium text-navy-900 hover:bg-brand-100">{b.name}</Link>)}</div></Frame>;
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
  const side = view.sidebar.length > 0;
  // Full-width sections at the top stay edge to edge; the sidebar starts below them.
  const lead = sections.findIndex((s) => !isFullBleed(s));
  const top = lead < 0 ? sections : sections.slice(0, lead);
  const rest = lead < 0 ? [] : sections.slice(lead);
  const full = (s: PublicSection) => (s.type === 'HERO_BANNERS' ? <Hero key={s.id} banners={view.banners} promos={view.heroPromos} /> : <TrustStrip key={s.id} />);
  const pad = 'py-[clamp(28px,3.2vw,46px)]';
  // Beside a sidebar every section stays inside its column; without one, each section fills the page width.
  const inside = (key: string, node: ReactNode) => <div key={key} className={cx(pad, !side && 'wrap')}>{node}</div>;
  const blocks: ReactNode[] = [];
  for (let i = 0; i < rest.length; i++) {
    const s = rest[i], next = rest[i + 1];
    if (isFullBleed(s)) blocks.push(side ? <div key={s.id} className="overflow-hidden rounded-2xl">{full(s)}</div> : full(s));
    else if (s.type === 'PROCUREMENT_CTA') blocks.push(<section key={s.id} className={cx('on-dark my-[clamp(20px,2.4vw,34px)] bg-navy-900 py-[clamp(44px,5vw,76px)] text-soft', side && 'rounded-2xl')}><div className={side ? 'px-6 sm:px-10' : 'wrap'}><ProcurementBand s={s} /></div></section>);
    else if (s.width === 'HALF' && next?.width === 'HALF' && !isFullBleed(next) && next.type !== 'PROCUREMENT_CTA') { blocks.push(inside(s.id, <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2"><Section s={s} /><Section s={next} /></div>)); i++; } else blocks.push(inside(s.id, <Section s={s} />));
  }
  return (
    <div>
      {top.map(full)}
      {side
        ? <div className="wrap grid gap-10 py-4 xl:grid-cols-[minmax(0,1fr)_280px]"><div className="min-w-0">{blocks}</div><aside aria-label="Sponsored" className="self-start py-8 xl:sticky xl:top-24"><PromoGroup items={view.sidebar} placement="HOME_SIDEBAR" template="SIDEBAR" /></aside></div>
        : <div className="py-[clamp(10px,1.6vw,26px)]">{blocks}</div>}
    </div>
  );
}
