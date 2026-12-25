import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi, useSwapping } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { addToCompare, ProductCard } from '../../components/product';
import { PromoSlot } from '../../components/promo';
import { Button, cx, Empty, ErrorBox, Input, Pagination, Select, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Brand, Category, Paginated, Product } from '@shared/types';

export default function Shop() {
  const [sp, setSp] = useSearchParams();
  const { user } = useAuth();
  const toast = useToast();
  const [showFilters, setShowFilters] = useState(false);
  const params = Object.fromEntries(sp.entries());
  const list = useApi<Paginated<Product & { vendorName?: string }>>(`/products${qs({ pageSize: 12, ...params })}`, { remember: true });
  const swapping = useSwapping() && list.refreshing;
  const cats = useApi<Category[]>('/categories', { remember: true });
  const brands = useApi<Brand[]>('/brands', { remember: true });
  // On wide screens the filters stay in view while the list scrolls, so a new choice starts the list from the top again.
  // On phones they sit above the list, where that would pull the page away from the filter being used.
  const show = (n: URLSearchParams, top = window.matchMedia('(min-width: 1024px)').matches) => { setSp(n); if (top) window.scrollTo({ top: 0 }); };
  const set = (k: string, v: string) => { if (v === (sp.get(k) ?? '')) return; const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page') n.delete('page'); show(n, k === 'page' || undefined); };
  const shownCats = cats.data?.filter((c) => c.active !== false);
  const currentCat = cats.data?.find((c) => c.id === params.category);
  // Searches of signed-in shoppers feed their own recommendations. The server ignores them when personalization is off.
  const term = (params.q ?? '').trim();
  useEffect(() => { if (user && term.length >= 2 && term.length <= 80) api.post('/me/activity', { type: 'SEARCH', q: term }).catch(() => undefined); }, [user?.id, term]); // eslint-disable-line react-hooks/exhaustive-deps

  // The list shows the main categories, and the sub-categories of the one that is open.
  const openTop = currentCat?.parentId ?? currentCat?.id;
  const catItem = (on: boolean) => cx('flex min-h-9 w-full items-center text-left', on ? 'font-semibold text-navy-900' : 'hover:text-brand-700');

  const filters = (
    <div className="divide-y [&>*]:py-4 [&>*:first-child]:pt-0">
      <div>
        <h2 className="mb-1 text-lg font-semibold text-navy-900">Category</h2>
        <ul>
          <li><button aria-pressed={!params.category} className={catItem(!params.category)} onClick={() => set('category', '')}>All categories</button></li>
          {cats.loading && Array.from({ length: 16 }, (_, i) => <li key={i} className="flex min-h-9 items-center"><span className={cx('bone h-4', i % 3 ? 'w-3/5' : 'w-2/5')} /></li>)}
          {shownCats?.filter((c) => !c.parentId).map((c) => (
            <li key={c.id}><button aria-pressed={params.category === c.id} className={catItem(openTop === c.id)} onClick={() => set('category', c.id)}>{c.name}</button>
              {openTop === c.id && <ul className="mb-1 border-l-2 border-brand-200 pl-3">{shownCats.filter((x) => x.parentId === c.id).map((x) => <li key={x.id}><button aria-pressed={params.category === x.id} className={catItem(params.category === x.id)} onClick={() => set('category', x.id)}>{x.name}</button></li>)}</ul>}
            </li>))}
        </ul>
      </div>
      <div>
        <h2 className="mb-2 text-lg font-semibold text-navy-900">Brand</h2>
        <Select value={params.brand ?? ''} onChange={(e) => set('brand', e.target.value)} aria-label="Brand"><option value="">Any brand</option>{brands.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
      </div>
      <div>
        <h2 className="mb-2 text-lg font-semibold text-navy-900">Price (NPR)</h2>
        <div className="flex gap-2"><Input type="number" min={0} placeholder="Min" defaultValue={params.minPrice} onBlur={(e) => set('minPrice', e.target.value)} aria-label="Minimum price" /><Input type="number" min={0} placeholder="Max" defaultValue={params.maxPrice} onBlur={(e) => set('maxPrice', e.target.value)} aria-label="Maximum price" /></div>
      </div>
      <div>
        <h2 className="mb-2 text-lg font-semibold text-navy-900">Rating</h2>
        <Select value={params.minRating ?? ''} onChange={(e) => set('minRating', e.target.value)} aria-label="Minimum rating"><option value="">Any rating</option><option value="4">4★ & up</option><option value="4.5">4.5★ & up</option></Select>
      </div>
      <div>
        <h2 className="mb-2 text-lg font-semibold text-navy-900">Discount</h2>
        <Select value={params.minDiscount ?? ''} onChange={(e) => set('minDiscount', e.target.value)} aria-label="Minimum discount"><option value="">Any</option><option value="10">10% off or more</option><option value="20">20% off or more</option><option value="30">30% off or more</option></Select>
      </div>
      <div>
        {([['inStock', 'In stock only'], ['onSale', 'On sale'], ['bulk', 'Bulk pricing available'], ['featured', 'Featured']] as const).map(([k, l]) => <label key={k} className="flex min-h-9 items-center gap-2.5"><input type="checkbox" checked={params[k] === '1'} onChange={(e) => set(k, e.target.checked ? '1' : '')} />{l}</label>)}
      </div>
      <div><Button variant="secondary" className="w-full" onClick={() => show(new URLSearchParams())}>Clear filters</Button></div>
    </div>
  );

  return (
    <div className="wrap pt-5 pb-16">
      <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap gap-2 text-sm text-muted"><Link to="/" className="hover:text-brand-700 hover:underline">Home</Link><span>/</span>{currentCat ? <><Link to="/shop" className="hover:text-brand-700 hover:underline">All products</Link><span>/</span><span>{currentCat.name}</span></> : <span>All products</span>}</nav>
      <PromoSlot placement="SHOP_BANNER" className="mb-6" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(30px,3.4vw,44px)] font-bold text-navy-900">{params.q ? `Results for “${params.q}”` : currentCat?.name ?? (params.onSale === '1' ? 'Offers & discounts' : params.bulk === '1' ? 'Bulk-priced products' : 'All products')}</h1>
          <p className="mt-1 text-muted">{list.data ? `${list.data.total} products` : '\u00a0'}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" className="lg:hidden" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal className="h-4 w-4" />Filters</Button>
          <Select value={params.sort ?? 'trending'} onChange={(e) => set('sort', e.target.value)} aria-label="Sort by" className="w-48">
            <option value="trending">Trending</option><option value="popular">Most popular</option><option value="newest">Newest</option><option value="discount">Biggest discount</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Top rated</option><option value="name">Name A–Z</option>
          </Select>
        </div>
      </div>
      <div className="grid gap-x-11 gap-y-5 lg:grid-cols-[236px_minmax(0,1fr)]">
        <aside aria-label="Filters" className={cx('side-scroll', !showFilters && 'max-lg:hidden')}>{filters}</aside>
        <div>
          <ErrorBox message={list.error} onRetry={list.reload} />
          {params.category && <PromoSlot key={params.category} placement="SHOP_CATEGORY" category={params.category} className="mb-6" />}
          {/* Sponsored products keep their own labelled row above the results; they never change the order of the list itself. */}
          {!params.q && (params.page ?? '1') === '1' && <PromoSlot key={`list-${params.category ?? ''}`} placement="LISTING" category={params.category} title="Sponsored products" className="mb-8 rounded-2xl bg-slate-50 p-5" />}
          {list.loading ? <Skeleton as="products" n={9} /> : list.data?.items.length ? (
            <>
              <div aria-busy={list.refreshing} className={cx('grid grid-cols-2 gap-x-[22px] gap-y-[34px] transition-opacity md:grid-cols-3', swapping && 'opacity-50 delay-150')}>
                {list.data.items.map((p) => <ProductCard key={p.id} p={p} onCompare={() => { addToCompare(p.id); toast('Added to comparison'); }} />)}
              </div>
              <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => set('page', String(p))} />
            </>
          ) : <Empty title="No products match your filters">Try removing a filter — or post a purchase requirement and let vendors come to you.</Empty>}
          <div className="on-dark mt-11 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-2xl bg-navy-900 px-[clamp(18px,3vw,34px)] py-6 text-soft"><div><h2 className="text-2xl font-bold text-white">Need a larger quantity?</h2><p className="mt-1 max-w-[52ch]">Post one requirement and let verified suppliers send you sealed quotations.</p></div><Link to="/procurement/new" className="btn btn-red">Post a requirement</Link></div>
        </div>
      </div>
    </div>
  );
}
