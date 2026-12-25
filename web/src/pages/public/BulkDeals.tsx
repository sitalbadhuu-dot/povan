// Public list of live bulk deals from approved sellers.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { qs } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { money } from '../../lib/format';
import { ProductImage } from '../../components/product';
import { Badge, Empty, ErrorBox, Input, PageHeader, Pagination, Select } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Category, Paginated, Product } from '@shared/types';
import { nameOf } from '../../i18n/lang';

export default function BulkDeals() {
  const [f, setF] = useState({ q: '', category: '' });
  const [page, setPage] = useState(1);
  const cats = useApi<Category[]>('/categories');
  const { data, loading, error, reload } = useApi<Paginated<Product & { vendorName: string }> & { enabled: boolean }>(`/bulk-deals${qs({ ...f, page, pageSize: 12 })}`);
  const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setPage(1); };
  return (
    <div className="wrap py-8">
      <PageHeader title="Bulk deals" subtitle="Wholesale prices from approved sellers. Take the price or make an offer. To let sellers compete for your own list, post a requirement instead." />
      {data?.enabled === false ? <Empty title="Bulk deals are not available right now"><Link to="/shop" className="text-brand-700">Browse the shop</Link></Empty> : <>
        <div className="mb-6 flex flex-wrap gap-3">
          <Input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search bulk deals" aria-label="Search bulk deals" className="max-w-xs" />
          <Select value={f.category} onChange={(e) => set({ category: e.target.value })} aria-label="Category" className="max-w-[220px]"><option value="">All categories</option>{cats.data?.filter((c) => !c.parentId && c.active !== false).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        </div>
        <ErrorBox message={error} onRetry={reload} />
        {loading && !data ? <Skeleton as="products" n={8} className="md:grid-cols-3 lg:grid-cols-4" /> : !data?.items.length ? <Empty title="No bulk deals right now">Need a large quantity? <Link to="/procurement/new" className="font-semibold text-brand-700">Post a purchase requirement</Link>.</Empty> : (
          <div className="grid grid-cols-2 gap-x-[22px] gap-y-[34px] md:grid-cols-3 xl:grid-cols-4">{data.items.map((p) => (
            <Link key={p.id} to={`/product/${p.slug}`} className="group flex flex-col">
              <ProductImage product={p} className="aspect-[4/3.2] w-full rounded-[14px]" />
              <div className="flex flex-1 flex-col gap-0.5 pt-3 text-sm">
                <p className="line-clamp-2 text-[17px] leading-snug font-semibold text-navy-900 group-hover:text-brand-700">{nameOf(p)}</p>
                <p className="text-xs text-slate-500">{p.vendorName}</p>
                <p className="num mt-auto pt-2 text-[22px] font-bold text-navy-900">{money(p.bulkDeal!.unitPrice)} <span className="font-sans text-sm font-normal text-slate-500">per {p.unit}</span></p>
                <p className="text-xs text-slate-600">From {p.bulkDeal!.minQty} {p.unit}{p.bulkDeal!.unitPrice < p.price ? ` · normally ${money(p.price)}` : ''}</p>
                {p.bulkDeal!.negotiable && <span><Badge color="blue">Open to offers</Badge></span>}
              </div>
            </Link>))}</div>
        )}
        {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </>}
    </div>
  );
}
