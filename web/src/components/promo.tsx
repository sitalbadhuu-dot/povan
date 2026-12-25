// Sponsored advertisements and homepage banners as visitors see them. The same components render the admin and seller
// previews (inside <PreviewContext.Provider value>), where nothing is counted and nothing is clickable.
import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, ChevronLeft, ChevronRight, MapPin, Star } from 'lucide-react';
import { api, qs } from '../lib/api';
import { useApi } from '../lib/hooks';
import { money, newKey } from '../lib/format';
import { finalPrice, ProductImage } from './product';
import { Badge, cx } from './ui';
import { isDark, isInternalLink, type Design, type Placement, type PublicPromo, type PublicSupplier, type Template } from '@shared/promotions';
import { nameOf } from '../i18n/lang';

export const PreviewContext = createContext(false);

// ── Counting views and clicks ───────────────────────────
// The server is the judge of what counts (once per visitor, advertisement, placement and day). This only avoids needless calls.
type Event = { id: string; placement: Placement; kind: 'IMPRESSION' | 'CLICK' };
const sent = new Set<string>();
let queue: Event[] = [];
let timer: number | undefined;
let memoryVisitor = '';
function visitorId() {
  try {
    const saved = localStorage.getItem('by_visitor');
    if (saved) return saved;
    const id = newKey();
    localStorage.setItem('by_visitor', id);
    return id;
  } catch {
    return (memoryVisitor ||= Math.random().toString(36).slice(2) + Date.now().toString(36));
  }
}
function flush() {
  window.clearTimeout(timer); timer = undefined;
  const events = queue.slice(0, 30);
  queue = queue.slice(30);
  if (!events.length) return;
  // Advertising must never get in a shopper's way: a failed count is dropped silently.
  api.post('/promotions/track', { visitor: visitorId(), events }).catch(() => undefined);
  if (queue.length) flush();
}
function record(e: Event) {
  const key = `${e.kind}|${e.id}|${e.placement}`;
  if (sent.has(key)) return;
  sent.add(key);
  queue.push(e);
  if (e.kind === 'CLICK') flush();
  else timer ??= window.setTimeout(flush, 800);
}

/** A view counts when at least half of the advertisement has been on screen for one second. */
export function Tracked({ promo, placement, className, children }: { promo: PublicPromo; placement: Placement; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const preview = useContext(PreviewContext);
  useEffect(() => {
    const el = ref.current;
    if (!el || preview || !('IntersectionObserver' in window)) return;
    let seen: number | undefined;
    const io = new IntersectionObserver(([x]) => {
      window.clearTimeout(seen);
      if (x.isIntersecting) seen = window.setTimeout(() => { record({ id: promo.id, placement, kind: 'IMPRESSION' }); io.disconnect(); }, 1000);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { window.clearTimeout(seen); io.disconnect(); };
  }, [promo.id, placement, preview]);
  const click = (e: { target: EventTarget }) => { if (!preview && (e.target as HTMLElement).closest('a')) record({ id: promo.id, placement, kind: 'CLICK' }); };
  return <div ref={ref} className={className} onClickCapture={click} onAuxClickCapture={click}>{children}</div>;
}

// ── Building blocks ─────────────────────────────────────
export function SponsoredTag({ label = 'Sponsored', className }: { label?: string; className?: string }) {
  return <span className={cx('inline-flex items-center rounded-[7px] bg-[#fdf0d8] px-2 py-0.5 text-[13px] leading-normal font-semibold text-[#7d5200]', className)}>{label}</span>;
}
export function SmartLink({ to, sponsored, className, children, label }: { to: string; sponsored?: boolean; className?: string; children: ReactNode; label?: string }) {
  if (isInternalLink(to)) return <Link to={to} className={className} aria-label={label}>{children}</Link>;
  return <a href={to} target="_blank" rel={cx('noopener noreferrer', sponsored && 'sponsored nofollow')} className={className} aria-label={label}>{children}</a>;
}

const FOCAL = { CENTER: 'object-center', TOP: 'object-top', BOTTOM: 'object-bottom', LEFT: 'object-left', RIGHT: 'object-right' };
const ALIGN = { LEFT: 'items-start text-left', CENTER: 'items-center text-center', RIGHT: 'items-end text-right' };
const BUTTON = { RED: 'btn-red', BLUE: '!bg-brand-600 hover:!bg-brand-700', LIGHT: '!bg-white !text-navy-900 hover:!bg-brand-50', OUTLINE: 'btn-glass' };
type Size = 'hero' | 'half' | 'card' | 'sidebar' | 'strip';
const SIZE: Record<Size, { box: string; title: string; pad: string }> = {
  hero: { box: 'min-h-[320px] lg:min-h-[420px]', title: 'text-4xl sm:text-5xl lg:text-6xl', pad: 'wrap pt-12 pb-24' },
  half: { box: 'min-h-56', title: 'text-xl sm:text-2xl', pad: 'p-5 sm:p-7' },
  card: { box: 'min-h-52', title: 'text-lg', pad: 'p-5' },
  sidebar: { box: 'min-h-64', title: 'text-lg', pad: 'p-5' },
  strip: { box: 'min-h-36', title: 'text-xl sm:text-2xl', pad: 'p-5 sm:px-8' },
};

export interface CreativeProps { title: string; text?: string; imageUrl?: string; mobileImageUrl?: string; linkUrl?: string; design: Design; size: Size; logoUrl?: string; byline?: string; sponsoredLabel?: string; className?: string; heading?: 'h1' | 'h2' | 'h3'; extra?: ReactNode }
/** One banner or advertisement: image, colours, alignment and button exactly as configured. */
export function Creative({ title, text, imageUrl, mobileImageUrl, linkUrl, design, size, logoUrl, byline, sponsoredLabel, className, heading: H = 'h3', extra }: CreativeProps) {
  const s = SIZE[size];
  const photo = imageUrl || mobileImageUrl;
  const side = Boolean(photo) && (design.imagePosition === 'LEFT' || design.imagePosition === 'RIGHT') && size !== 'sidebar';
  const top = Boolean(photo) && (design.imagePosition === 'TOP' || (!side && design.imagePosition !== 'BACKGROUND'));
  const picture = photo && (
    <picture>
      {mobileImageUrl && <source media="(max-width: 767px)" srcSet={mobileImageUrl} />}
      <img src={photo} alt="" loading={size === 'hero' ? 'eager' : 'lazy'} className={cx('absolute inset-0 h-full w-full object-cover', FOCAL[design.focal])} />
    </picture>
  );
  const body = (
    <div className={cx('relative flex h-full flex-col justify-center gap-3', s.pad, ALIGN[design.textAlign])}>
      {(sponsoredLabel || byline || logoUrl) && (
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          {logoUrl && <img src={logoUrl} alt="" className="h-8 w-8 rounded bg-white object-contain p-0.5" />}
          {sponsoredLabel && <SponsoredTag label={sponsoredLabel} />}
          {byline && <span className="opacity-90">{byline}</span>}
        </div>
      )}
      <H className={cx('leading-tight font-bold break-words', s.title, size === 'hero' && 'max-w-3xl')}>{title}</H>
      {text && <p className={cx('opacity-90', size === 'hero' ? 'max-w-xl text-[19px]' : 'max-w-2xl text-sm')}>{text}</p>}
      {((design.buttonText && linkUrl) || extra) && (
        <div className="mt-1 flex flex-wrap gap-3">
          {design.buttonText && linkUrl && <SmartLink to={linkUrl} sponsored={Boolean(sponsoredLabel)} className={cx('btn relative z-10', size === 'hero' && 'btn-big', BUTTON[design.buttonStyle])}>{design.buttonText}</SmartLink>}
          {extra}
        </div>
      )}
    </div>
  );
  return (
    <div className={cx('relative overflow-hidden', isDark(design.background) ? 'text-white' : 'text-navy-900', s.box, size === 'hero' ? 'h-full' : 'rounded-2xl', className)} style={{ backgroundColor: design.background }}>
      {!side && !top && picture && <><div className="absolute inset-0">{picture}</div><div aria-hidden className="absolute inset-0" style={{ background: `linear-gradient(${design.textAlign === 'RIGHT' ? '270deg' : '90deg'}, ${design.background}E6, ${design.background}${design.textAlign === 'CENTER' ? 'B3' : '4D'})` }} /></>}
      {side ? (
        <div className={cx('grid h-full md:grid-cols-2', s.box)}>
          <div className={cx('relative h-48 md:h-auto', size === 'strip' && 'h-32', design.imagePosition === 'RIGHT' && 'md:order-2')}>{picture}</div>{body}
        </div>
      ) : top ? <><div className={cx('relative', size === 'hero' ? 'h-56 lg:h-72' : 'h-36')}>{picture}</div>{body}</> : <div className={cx('grid h-full', s.box)}>{body}</div>}
      {/* Without a button the whole banner is the link. */}
      {linkUrl && !design.buttonText && <SmartLink to={linkUrl} sponsored={Boolean(sponsoredLabel)} label={title} className="absolute inset-0"><span className="sr-only">{title}</span></SmartLink>}
    </div>
  );
}

export const PromoCreative = ({ p, size, className }: { p: PublicPromo; size: Size; className?: string }) => (
  <Creative title={p.title} text={p.description} imageUrl={p.imageUrl} mobileImageUrl={p.mobileImageUrl} linkUrl={p.linkUrl} design={p.design} size={size} logoUrl={p.logoUrl} byline={p.advertiserName} sponsoredLabel={p.label} className={cx('h-full', className)} />
);

export function SponsoredProductCard({ p }: { p: PublicPromo }) {
  const x = p.product!;
  return (
    <div className="relative flex h-full flex-col">
      <Link to={p.linkUrl} className="block">{p.imageUrl ? <img src={p.imageUrl} alt={nameOf(x)} loading="lazy" className="aspect-[4/3.2] w-full rounded-[14px] object-cover" /> : <ProductImage product={x} className="aspect-[4/3.2] w-full rounded-[14px]" />}</Link>
      <SponsoredTag label={p.label} className="absolute top-3 left-3" />
      <div className="flex flex-1 flex-col gap-0.5 pt-3">
        <p className="order-2 truncate text-sm text-muted">Sold by {x.vendorName}</p>
        <Link to={p.linkUrl} className="line-clamp-2 text-[17px] leading-snug font-semibold text-navy-900 hover:text-brand-700">{nameOf(x)}</Link>
        <p className="order-3 mt-auto flex flex-wrap items-baseline gap-x-2 pt-2"><span className="num text-[22px] font-bold text-navy-900">{money(finalPrice(x))}</span>{x.discountPercent > 0 && <span className="num text-base text-muted line-through">{money(x.price)}</span>}</p>
        <Link to={p.linkUrl} className="btn btn-line btn-sm order-4 mt-2">View product</Link>
      </div>
    </div>
  );
}

export const CompanyLogo = ({ src, name, className }: { src: string; name: string; className: string }) => src
  ? <img src={src} alt={`${name} logo`} loading="lazy" className={cx('shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-1', className)} />
  : <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-lg bg-navy-900 text-lg font-bold text-white', className)}>{name.slice(0, 1).toUpperCase()}</span>;

/** A seller chosen by Byapari, or a sponsored one when `promo` is given. "Verified" appears only for verified Byapari sellers. */
export function SupplierCard({ v, promo }: { v: PublicSupplier; promo?: PublicPromo }) {
  const to = promo?.linkUrl ?? `/store/${v.slug}`;
  return (
    <div className={cx('card flex h-full flex-col gap-3 p-4', promo && '!bg-slate-50')}>
      <div className="flex items-start gap-3">
        <CompanyLogo src={promo?.logoUrl || v.logoUrl} name={v.name} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <p className="font-head text-xl leading-tight font-semibold break-words text-navy-900">{v.name}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-600">
            {v.location && <span className="flex items-center gap-0.5"><MapPin className="h-3 w-3" />{v.location}</span>}
            {v.rating > 0 && <span className="flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{v.rating.toFixed(1)}</span>}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {promo && <SponsoredTag label={promo.label} />}
        {v.verified && <Badge color="green"><BadgeCheck className="h-3 w-3" />Verified</Badge>}
        {v.category && <Badge>{v.category}</Badge>}
      </div>
      <p className="line-clamp-3 text-sm text-slate-600">{promo?.description || v.description}</p>
      <SmartLink to={to} sponsored={Boolean(promo)} className="btn btn-line btn-sm mt-auto">{v.slug ? 'Visit store' : promo?.design.buttonText || 'Visit company'}</SmartLink>
    </div>
  );
}

/** Logo strip for sponsored companies. */
export function CompanyStrip({ items, placement }: { items: PublicPromo[]; placement: Placement }) {
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {items.map((p) => (
        <Tracked key={p.id} promo={p} placement={placement} className="w-[calc(50%-0.375rem)] sm:w-44">
          <SmartLink to={p.linkUrl} sponsored className="card flex h-full flex-col items-center gap-2 p-4 text-center hover:border-brand-500 hover:shadow-md">
            <CompanyLogo src={p.logoUrl} name={p.advertiserName} className="h-14 w-24" />
            <span className="text-sm font-semibold break-words text-navy-900">{p.advertiserName}</span>
            <SponsoredTag label={p.label} />
          </SmartLink>
        </Tracked>
      ))}
    </div>
  );
}

// ── Layouts ─────────────────────────────────────────────
const COLS: Record<number, string> = { 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-3 lg:grid-cols-4', 5: 'md:grid-cols-3 lg:grid-cols-5', 6: 'md:grid-cols-3 lg:grid-cols-6' };
const WIDE_COLS: Record<number, string> = { 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 lg:grid-cols-3', 4: 'md:grid-cols-2 lg:grid-cols-4', 5: 'md:grid-cols-2 lg:grid-cols-5', 6: 'md:grid-cols-2 lg:grid-cols-6' };
/** One row to swipe on phones. On wider screens a grid, or a row with arrows when the admin chose that. `wide` is for items that need most of a phone's width. */
export function Items({ columns, carousel, wide, children }: { columns: number; carousel?: boolean; wide?: boolean; children: ReactNode[] }) {
  if (carousel) return <Row columns={columns} wide={wide}>{children}</Row>;
  return <div className={cx('phone-row md:auto-cols-auto', wide ? 'auto-cols-[80%] md:gap-5' : 'auto-cols-[62%] sm:auto-cols-[42%] md:gap-x-[22px] md:gap-y-[34px]', (wide ? WIDE_COLS : COLS)[columns])}>{children}</div>;
}

/** One row that slides left and right: with a finger on phones, with the arrows elsewhere. An arrow disappears at its end of the row. */
function Row({ columns, wide, children }: { columns: number; wide?: boolean; children: ReactNode[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const look = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 8, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
  }, []);
  useEffect(() => {
    look();
    const size = new ResizeObserver(look);
    size.observe(ref.current!);
    return () => size.disconnect();
  }, [look, children.length]);
  const move = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.9, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const arrow = 'absolute top-[38%] z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white text-navy-900 shadow-lg ring-1 ring-slate-200 transition hover:bg-navy-900 hover:text-white max-md:hidden';
  return (
    <div className="relative">
      <div ref={ref} onScroll={look} style={{ '--col': `calc((100% - ${(columns - 1) * 22}px) / ${columns})` } as React.CSSProperties} className={cx('slide-row md:auto-cols-[31%] lg:auto-cols-[var(--col)]', wide ? 'auto-cols-[80%]' : 'auto-cols-[62%] sm:auto-cols-[42%]')}>{children}</div>
      {more.left && <button type="button" aria-label="Previous" onClick={() => move(-1)} className={cx(arrow, '-left-4')}><ChevronLeft className="h-5 w-5" /></button>}
      {more.right && <button type="button" aria-label="Next" onClick={() => move(1)} className={cx(arrow, '-right-4')}><ChevronRight className="h-5 w-5" /></button>}
    </div>
  );
}

const LAYOUT: Record<Template, { grid: string; size: Size }> = {
  HERO_FULL: { grid: 'grid-cols-1', size: 'hero' }, HALF_CARDS: { grid: 'md:grid-cols-2', size: 'half' }, THREE_COLUMN: { grid: 'sm:grid-cols-2 lg:grid-cols-3', size: 'card' },
  SIDEBAR: { grid: 'grid-cols-1', size: 'sidebar' }, CATEGORY_BANNER: { grid: 'grid-cols-1', size: 'strip' },
};
export function PromoGroup({ items, placement, template }: { items: PublicPromo[]; placement: Placement; template: Template }) {
  const l = LAYOUT[template];
  const banners = items.filter((p) => p.type === 'BANNER'), products = items.filter((p) => p.product), companies = items.filter((p) => p.type === 'COMPANY');
  return (
    <div className="space-y-4">
      {banners.length > 0 && <div className={cx('grid gap-4', banners.length === 1 ? 'grid-cols-1' : banners.length === 2 && template === 'THREE_COLUMN' ? 'sm:grid-cols-2' : l.grid)}>{banners.map((p) => <Tracked key={p.id} promo={p} placement={placement}><PromoCreative p={p} size={l.size} className={l.size === 'hero' ? 'rounded-2xl' : undefined} /></Tracked>)}</div>}
      {products.length > 0 && <SponsoredProducts items={products} placement={placement} columns={4} />}
      {companies.length > 0 && <CompanyStrip items={companies} placement={placement} />}
    </div>
  );
}
export const SponsoredProducts = ({ items, placement, columns, carousel }: { items: PublicPromo[]; placement: Placement; columns: number; carousel?: boolean }) => (
  <Items columns={columns} carousel={carousel}>{items.map((p) => <Tracked key={p.id} promo={p} placement={placement}><SponsoredProductCard p={p} /></Tracked>)}</Items>
);
export const TrackedSupplier = ({ p }: { p: PublicPromo }) => <Tracked promo={p} placement="HOME_SUPPLIERS"><SupplierCard v={p.supplier!} promo={p} /></Tracked>;
export const TrackedHero = ({ p }: { p: PublicPromo }) => <Tracked promo={p} placement="HOME_HERO"><PromoCreative p={p} size="hero" /></Tracked>;

/** Live advertisements for one place on the site. Renders nothing at all when there are none or they cannot be loaded. */
export function PromoSlot({ placement, category, product, className, title }: { placement: Placement; category?: string; product?: string; className?: string; title?: string }) {
  const { data } = useApi<{ template: Template; items: PublicPromo[] }>(`/promotions/live${qs({ placement, category, product })}`, { remember: true });
  if (!data?.items.length) return null;
  return <section aria-label={title ?? 'Sponsored'} className={className}>{title && <h2 className="mb-3 text-sm font-semibold text-slate-600">{title}</h2>}<PromoGroup items={data.items} placement={placement} template={data.template} /></section>;
}

/** Used by previews to rotate nothing and count nothing. */
export function PreviewFrame({ children }: { children: ReactNode }) {
  return <PreviewContext.Provider value><div className="pointer-events-none overflow-hidden rounded-lg border border-slate-200 bg-canvas" aria-label="Preview">{children}</div></PreviewContext.Provider>;
}

/**
 * Slide timer for the hero. Every slide gets the full time, also after a click. It waits while someone moves through the slideshow with
 * the keyboard, can be paused, and does not start by itself for visitors who prefer reduced motion.
 */
export function useRotation(count: number, ms: number) {
  const [i, setI] = useState(0);
  const [stopped, setStopped] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (count < 2 || stopped || held) return;
    const t = setTimeout(() => setI((x) => x + 1), ms);
    return () => clearTimeout(t);
  }, [i, count, stopped, held, ms]);
  const hold = { onFocus: (e: { target: EventTarget }) => setHeld((e.target as HTMLElement).matches(':focus-visible')), onBlur: () => setHeld(false) };
  return { i: count ? ((i % count) + count) % count : 0, setI, stopped, setStopped, hold };
}
