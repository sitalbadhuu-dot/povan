import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { addToCompare, ProductCard } from '../../components/product';
import { PromoSlot } from '../../components/promo';
import { Button, Empty, ErrorBox, Input, Pagination, Select, Spinner, useToast } from '../../components/ui';
import type { Brand, Category, Paginated, Product, PublicUser } from '@shared/types';

export default function Shop() {
  const [sp, setSp] = useSearchParams();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [showFilters, setShowFilters] = useState(false);
  const params = Object.fromEntries(sp.entries());
  const list = useApi<Paginated<Product & { vendorName?: string }>>(`/products${qs({ pageSize: 12, ...params })}`);
  const cats = useApi<Category[]>('/categories');
  const brands = useApi<Brand[]>('/brands');
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page') n.delete('page'); setSp(n); };
  const shownCats = cats.data?.filter((c) => c.active !== false);
  const currentCat = cats.data?.find((c) => c.id === params.category);
  // Searches of signed-in shoppers feed their own recommendations. The server ignores them when personalization is off.
  const term = (params.q ?? '').trim();
  useEffect(() => { if (user && term.length >= 2 && term.length <= 80) api.post('/me/activity', { type: 'SEARCH', q: term }).catch(() => undefined); }, [user?.id, term]); // eslint-disable-line react-hooks/exhaustive-deps

  const wish = async (id: string) => {
    if (!user) return nav('/login?next=/shop');
    const r = await api.post<{ user: PublicUser }>(`/auth/me/wishlist/${id}`);
    setUser(r.user);
  };

  const filters = (
    <div className="space-y-5">
      <div>
        <p className="label">Category</p>
        <ul className="space-y-1 text-sm">
          <li><button className={!params.category ? 'font-semibold text-brand-700' : 'text-slate-600 hover:text-navy-900'} onClick={() => set('category', '')}>All categories</button></li>
          {shownCats?.map((c) => <li key={c.id} className={c.parentId ? 'pl-3' : ''}><button className={params.category === c.id ? 'font-semibold text-brand-700' : 'text-slate-600 hover:text-navy-900'} onClick={() => set('category', c.id)}>{c.name}</button></li>)}
        </ul>
      </div>
      <div>
        <p className="label">Brand</p>
        <Select value={params.brand ?? ''} onChange={(e) => set('brand', e.target.value)} aria-label="Brand"><option value="">Any brand</option>{brands.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
      </div>
      <div>
        <p className="label">Price (NPR)</p>
        <div className="flex gap-2"><Input type="number" min={0} placeholder="Min" defaultValue={params.minPrice} onBlur={(e) => set('minPrice', e.target.value)} aria-label="Minimum price" /><Input type="number" min={0} placeholder="Max" defaultValue={params.maxPrice} onBlur={(e) => set('maxPrice', e.target.value)} aria-label="Maximum price" /></div>
      </div>
      <div>
        <p className="label">Rating</p>
        <Select value={params.minRating ?? ''} onChange={(e) => set('minRating', e.target.value)} aria-label="Minimum rating"><option value="">Any rating</option><option value="4">4★ & up</option><option value="4.5">4.5★ & up</option></Select>
      </div>
      <div>
        <p className="label">Discount</p>
        <Select value={params.minDiscount ?? ''} onChange={(e) => set('minDiscount', e.target.value)} aria-label="Minimum discount"><option value="">Any</option><option value="10">10% off or more</option><option value="20">20% off or more</option><option value="30">30% off or more</option></Select>
      </div>
      <div className="space-y-2">
        {([['inStock', 'In stock only'], ['onSale', 'On sale'], ['bulk', 'Bulk pricing available'], ['featured', 'Featured']] as const).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={params[k] === '1'} onChange={(e) => set(k, e.target.checked ? '1' : '')} />{l}</label>)}
      </div>
      <Button variant="secondary" size="sm" onClick={() => setSp(new URLSearchParams())}>Clear filters</Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-8">
      <PromoSlot placement="SHOP_BANNER" className="mb-6" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy-900">{params.q ? `Results for “${params.q}”` : currentCat?.name ?? (params.onSale === '1' ? 'Offers & discounts' : params.bulk === '1' ? 'Bulk-priced products' : 'All products')}</h1>
          <p className="text-sm text-slate-500">{list.data ? `${list.data.total} products` : ' '}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal className="h-4 w-4" />Filters</Button>
          <Select value={params.sort ?? 'trending'} onChange={(e) => set('sort', e.target.value)} aria-label="Sort by" className="w-48">
            <option value="trending">Trending</option><option value="popular">Most popular</option><option value="newest">Newest</option><option value="discount">Biggest discount</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Top rated</option><option value="name">Name A–Z</option>
          </Select>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <aside className={`${showFilters ? 'block' : 'hidden'} card h-fit p-4 lg:block`}>{filters}</aside>
        <div>
          <ErrorBox message={list.error} onRetry={list.reload} />
          {params.category && <PromoSlot key={params.category} placement="SHOP_CATEGORY" category={params.category} className="mb-6" />}
          {/* Sponsored products keep their own labelled row above the results; they never change the order of the list itself. */}
          {!params.q && (params.page ?? '1') === '1' && <PromoSlot key={`list-${params.category ?? ''}`} placement="LISTING" category={params.category} title="Sponsored products" className="mb-6 rounded-xl border border-amber-200 bg-white p-4" />}
          {list.loading ? <Spinner /> : list.data?.items.length ? (
            <>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
                {list.data.items.map((p) => <ProductCard key={p.id} p={p} wished={user?.wishlist.includes(p.id)} onWish={() => wish(p.id)} onCompare={() => { addToCompare(p.id); toast('Added to comparison'); }} />)}
              </div>
              <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => set('page', String(p))} />
            </>
          ) : <Empty title="No products match your filters">Try removing a filter — or post a purchase requirement and let vendors come to you.</Empty>}
        </div>
      </div>
    </div>
  );
}
