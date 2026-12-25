import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { GitCompare, Heart, Loader2, Plus, Star } from 'lucide-react';
import type { Product, PublicUser } from '@shared/types';
import { money } from '../lib/format';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { categoryIcon } from './categoryIcons';
import { cx, Badge, SampleTag, useToast } from './ui';

/** Drawings for the demonstration products, which have no photos. Real products show their own photo or a category icon. */
const SAMPLE_ART: Record<string, string> = {
  p_dl5440i5: 'laptop-latitude', p_lne14g5: 'laptop-thinkpad', p_dlopt7010: 'desktop', p_hppb440g10: 'laptop-probook', p_cnmf264dw: 'printer-mfp', p_hpm404dn: 'printer-laser', p_asvb15oled: 'laptop-vivobook', p_apmbam3: 'laptop-macbook',
  p_lnips3: 'laptop-ideapad', p_tpsg1024d: 'switch', p_tpeap225: 'access-point', p_gjmesh01: 'chair', p_gjdesk160: 'desk', p_dla480: 'paper', p_dlstpl: 'stapler', p_dlp2423h: 'monitor',
};
const TINTS = ['tint-lap', 'tint-furn', 'tint-net', 'tint-print', 'tint-paper'];
const TINT: Record<string, string> = { c_laptops: 'tint-lap', c_electronics: 'tint-lap', c_network: 'tint-net', c_printers: 'tint-print', c_furniture: 'tint-furn', c_stationery: 'tint-paper' };
const tintFor = (key: string) => TINT[key] ?? TINTS[key.split('').reduce((s, c) => s + c.charCodeAt(0), 0) % TINTS.length];

export function ProductImage({ product, className, large }: { product: Pick<Product, 'id' | 'images' | 'categoryId' | 'name' | 'manufacturer'>; className?: string; large?: boolean }) {
  if (product.images?.[0]) return <img src={product.images[0]} alt={product.name} className={cx('object-cover', className)} loading="lazy" />;
  const art = SAMPLE_ART[product.id];
  if (art) return <span className={cx('block overflow-hidden', tintFor(product.categoryId || 'c_laptops'), className)}><img src={`/img/products/${art}.svg`} alt={product.name} loading="lazy" className="h-full w-full object-contain p-[9%]" /></span>;
  const Icon = categoryIcon(product.categoryId);
  return (
    <div className={cx('relative flex flex-col items-center justify-center', tintFor(product.categoryId), className)} role="img" aria-label={product.name}>
      <Icon className={cx('text-navy-900/70', large ? 'h-24 w-24' : 'h-1/3 max-h-14 w-1/3 max-w-14')} strokeWidth={1.25} />
      {product.manufacturer && <span className={cx('mt-2 font-head font-semibold text-navy-900/65', large ? 'text-lg' : 'text-sm')}>{product.manufacturer}</span>}
    </div>
  );
}

export function Stars({ value, count }: { value: number; count?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-sm whitespace-nowrap">
      <Star className="h-3.5 w-3.5 fill-[#e9a23b] text-[#e9a23b]" aria-hidden />
      <span>{value.toFixed(1)}{count !== undefined && ` (${count})`}</span>
    </span>
  );
}

export const finalPrice = (p: Pick<Product, 'price' | 'discountPercent'>) => Math.round(p.price * (1 - p.discountPercent / 100) * 100) / 100;

/**
 * Remembers viewed products. Signed in: with the account, so it works on every device and can be cleared or switched off
 * under Personalization. Signed out: in this browser only.
 */
export function trackRecentlyViewed(id: string, signedIn: boolean) {
  if (signedIn) { api.post('/me/activity', { type: 'VIEW', productId: id }).catch(() => undefined); return; }
  const ids: string[] = JSON.parse(localStorage.getItem('by_recent') ?? '[]');
  localStorage.setItem('by_recent', JSON.stringify([id, ...ids.filter((x) => x !== id)].slice(0, 12)));
}
export const recentlyViewedIds = (): string[] => JSON.parse(localStorage.getItem('by_recent') ?? '[]');

export function addToCompare(id: string) {
  const ids: string[] = JSON.parse(localStorage.getItem('ph_compare') ?? '[]');
  const next = [id, ...ids.filter((x) => x !== id)].slice(0, 4);
  localStorage.setItem('ph_compare', JSON.stringify(next));
  return next;
}

const round = 'grid h-9 w-9 place-items-center rounded-full bg-white text-navy-900 shadow-sm transition hover:bg-brand-50';

/** Product tile used across the shop. Saving and quick add work for the signed-in shopper; others are asked to sign in. */
export function ProductCard({ p, onWish, wished, onCompare }: { p: Product & { vendorName?: string }; onWish?: () => void; wished?: boolean; onCompare?: () => void }) {
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const signIn = () => nav(`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`);
  const saved = wished ?? Boolean(user?.wishlist.includes(p.id));
  const wish = onWish ?? (async () => {
    if (!user) return signIn();
    try { setUser((await api.post<{ user: PublicUser }>(`/auth/me/wishlist/${p.id}`)).user); } catch (e) { toast((e as Error).message, 'error'); }
  });
  const add = async () => {
    if (!user) return signIn();
    setBusy(true);
    try {
      // The cart stores a total per product, so add to what is already there.
      const cart = await api.get<{ items: { productId: string; variantId?: string; bulkOfferId?: string; quantity: number }[] }>('/cart');
      const have = cart.items.find((i) => i.productId === p.id && !i.variantId && !i.bulkOfferId)?.quantity ?? 0;
      await api.put('/cart/items', { productId: p.id, quantity: Math.max(have + 1, p.minOrderQty ?? 1) });
      toast('Added to cart');
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const price = finalPrice(p);
  const tier = p.priceTiers?.[0];
  return (
    <article className="group relative flex h-full flex-col">
      <Link to={`/product/${p.slug}`} tabIndex={-1} aria-hidden className="block overflow-hidden rounded-[14px]">
        <ProductImage product={p} className="aspect-[4/3.2] w-full transition duration-300 group-hover:scale-[1.03]" />
      </Link>
      <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-4.5rem)] flex-wrap gap-1">
        {p.discountPercent > 0 && <span className="rounded-[7px] bg-accent-600 px-2.5 pt-0.5 font-head text-[15px] font-semibold text-on-accent">{p.discountPercent}% off</span>}
        {p.stock === 0 && <Badge color="gray">Out of stock</Badge>}
        {p.bulkDeal?.active && <Badge color="navy">Bulk deal</Badge>}
      </div>
      <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
        <button type="button" aria-label={saved ? `Remove ${p.name} from wishlist` : `Save ${p.name}`} aria-pressed={saved} onClick={wish} className={cx(round, saved && '!bg-accent-600 !text-on-accent')}><Heart className="h-[18px] w-[18px]" /></button>
        {onCompare && <button type="button" aria-label={`Compare ${p.name}`} title="Compare" onClick={onCompare} className={round}><GitCompare className="h-[18px] w-[18px]" /></button>}
      </div>
      <h3 className="mt-3 !font-sans text-base leading-snug font-semibold tracking-normal text-navy-900 sm:text-[17px]"><Link to={`/product/${p.slug}`} className="line-clamp-2 hover:text-brand-700">{p.name}</Link></h3>
      <p className="mt-0.5 flex items-center justify-between gap-2 text-sm text-muted"><span className="truncate">{p.vendorName}</span><span className="hidden text-ink sm:inline"><Stars value={p.rating} count={p.ratingCount} /></span></p>
      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
        <div className="min-w-0">
          <p className="num text-[19px] leading-tight font-bold text-navy-900 sm:text-[22px]">{money(price)}{p.discountPercent > 0 && <s className="block text-base font-medium whitespace-nowrap text-muted sm:ml-1.5 sm:inline">{money(p.price)}</s>}</p>
          {tier && <p className="text-sm font-medium text-brand-700">{money(tier.unitPrice)} each from {tier.minQty}</p>}
          {(p.minOrderQty ?? 1) > 1 && <p className="text-sm text-muted">Min. order {p.minOrderQty}</p>}
        </div>
        <button type="button" aria-label={`Add ${p.name} to cart`} title={p.stock === 0 ? 'Out of stock' : 'Add to cart'} disabled={busy || p.stock === 0} onClick={add} className="grid h-11 w-11 shrink-0 place-items-center rounded-[11px] bg-brand-50 text-navy-900 transition group-hover:bg-navy-900 group-hover:text-white disabled:cursor-not-allowed disabled:opacity-40">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}</button>
      </div>
      {p.sample && <div className="mt-1.5"><SampleTag show /></div>}
    </article>
  );
}
