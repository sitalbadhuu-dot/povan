import { Link } from 'react-router-dom';
import { Armchair, Cpu, Laptop, Network, PenLine, Printer, Package, Star, Heart, GitCompare } from 'lucide-react';
import type { Product } from '@shared/types';
import { money } from '../lib/format';
import { api } from '../lib/api';
import { cx, Badge, SampleTag } from './ui';

const ICONS: Record<string, typeof Laptop> = { c_laptops: Laptop, c_electronics: Cpu, c_network: Network, c_printers: Printer, c_furniture: Armchair, c_stationery: PenLine };
const GRADS = ['from-sky-100 to-indigo-100', 'from-teal-100 to-cyan-100', 'from-slate-100 to-blue-100', 'from-emerald-50 to-teal-100', 'from-indigo-50 to-sky-100'];

export function ProductImage({ product, className, large }: { product: Pick<Product, 'id' | 'images' | 'categoryId' | 'name' | 'manufacturer'>; className?: string; large?: boolean }) {
  if (product.images?.[0]) return <img src={product.images[0]} alt={product.name} className={cx('object-cover', className)} loading="lazy" />;
  const Icon = ICONS[product.categoryId] ?? Package;
  const g = GRADS[product.id.split('').reduce((s, c) => s + c.charCodeAt(0), 0) % GRADS.length];
  return (
    <div className={cx('relative flex flex-col items-center justify-center bg-gradient-to-br', g, className)} role="img" aria-label={product.name}>
      <Icon className={cx('text-navy-800/70', large ? 'h-24 w-24' : 'h-12 w-12')} strokeWidth={1.25} />
      {product.manufacturer && <span className={cx('mt-2 font-semibold tracking-widest text-navy-800/50 uppercase', large ? 'text-sm' : 'text-[10px]')}>{product.manufacturer}</span>}
    </div>
  );
}

export function Stars({ value, count }: { value: number; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500">
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
      <span className="font-semibold text-slate-700">{value.toFixed(1)}</span>
      {count !== undefined && <span>({count})</span>}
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

export function ProductCard({ p, onWish, wished, onCompare }: { p: Product & { vendorName?: string }; onWish?: () => void; wished?: boolean; onCompare?: () => void }) {
  return (
    <div className="group card relative flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md">
      <Link to={`/product/${p.slug}`} className="block">
        <ProductImage product={p} className="aspect-[4/3] w-full" />
      </Link>
      <div className="absolute top-2 left-2 flex gap-1">
        {p.discountPercent > 0 && <Badge color="red">-{p.discountPercent}%</Badge>}
        {p.stock === 0 && <Badge color="gray">Out of stock</Badge>}
        {(p.bulkDeal?.active || Boolean(p.priceTiers?.length)) && <Badge color="blue">{p.bulkDeal?.active ? 'Bulk deal' : 'Bulk price'}</Badge>}
      </div>
      <div className="absolute top-2 right-2 flex flex-col gap-1 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
        {onWish && <button aria-label="Toggle wishlist" onClick={onWish} className="rounded-full bg-white/90 p-1.5 shadow"><Heart className={cx('h-4 w-4', wished ? 'fill-rose-500 text-rose-500' : 'text-slate-500')} /></button>}
        {onCompare && <button aria-label="Add to compare" onClick={onCompare} className="rounded-full bg-white/90 p-1.5 shadow"><GitCompare className="h-4 w-4 text-slate-500" /></button>}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p className="truncate text-[11px] font-medium text-slate-500">{p.vendorName}</p>
        <Link to={`/product/${p.slug}`} className="line-clamp-2 text-sm font-semibold text-navy-900 hover:text-brand-700">{p.name}</Link>
        <Stars value={p.rating} count={p.ratingCount} />
        <div className="mt-auto flex items-baseline gap-2 pt-1">
          <span className="font-bold text-navy-900">{money(finalPrice(p))}</span>
          {p.discountPercent > 0 && <span className="text-xs text-slate-400 line-through">{money(p.price)}</span>}
        </div>
        {(p.minOrderQty ?? 1) > 1 && <p className="text-[11px] text-slate-500">Min. order {p.minOrderQty}</p>}
        {p.sample && <div><SampleTag show /></div>}
      </div>
    </div>
  );
}
