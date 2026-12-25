import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { money } from '../../lib/format';
import { finalPrice, ProductImage, Stars } from '../../components/product';
import { Empty, PageHeader } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Paginated, Product } from '@shared/types';

export default function Compare() {
  const [ids, setIds] = useState<string[]>(() => JSON.parse(localStorage.getItem('ph_compare') ?? '[]'));
  const { data, loading } = useApi<Paginated<Product & { vendorName?: string }>>(ids.length ? `/products?ids=${ids.join(',')}&pageSize=4` : null);
  const remove = (id: string) => { const n = ids.filter((x) => x !== id); localStorage.setItem('ph_compare', JSON.stringify(n)); setIds(n); };
  const items = ids.map((id) => data?.items.find((p) => p.id === id)).filter(Boolean) as (Product & { vendorName?: string })[];
  const specKeys = [...new Set(items.flatMap((p) => p.specifications.map((s) => s.key)))];
  return (
    <div className="wrap py-8">
      <PageHeader title="Compare products" subtitle="Add up to 4 products from the shop to compare them side by side." />
      {!ids.length ? <Empty title="Nothing to compare yet"><Link to="/shop" className="font-semibold text-brand-700">Browse products</Link> and use the compare button.</Empty> : loading ? <Skeleton as="tableCard" /> : (
        <div className="card overflow-x-auto">
          <table className="table-base min-w-[700px]">
            <thead><tr><th className="w-40">Product</th>{items.map((p) => <th key={p.id} className="!normal-case"><div className="relative"><button aria-label="Remove" onClick={() => remove(p.id)} className="absolute top-0 right-0 rounded p-1 hover:bg-slate-200"><X className="h-3 w-3" /></button><ProductImage product={p} className="mb-2 h-28 w-full rounded-lg" /><Link to={`/product/${p.slug}`} className="text-sm font-semibold text-navy-900">{p.name}</Link></div></th>)}</tr></thead>
            <tbody>
              <tr><td className="font-medium text-slate-500">Price</td>{items.map((p) => <td key={p.id} className="font-bold text-navy-900">{money(finalPrice(p))}</td>)}</tr>
              <tr><td className="font-medium text-slate-500">Rating</td>{items.map((p) => <td key={p.id}><Stars value={p.rating} count={p.ratingCount} /></td>)}</tr>
              <tr><td className="font-medium text-slate-500">Vendor</td>{items.map((p) => <td key={p.id}>{p.vendorName}</td>)}</tr>
              <tr><td className="font-medium text-slate-500">Warranty</td>{items.map((p) => <td key={p.id}>{p.warranty}</td>)}</tr>
              <tr><td className="font-medium text-slate-500">Stock</td>{items.map((p) => <td key={p.id}>{p.stock}</td>)}</tr>
              {specKeys.map((k) => <tr key={k}><td translate="no" className="font-medium text-slate-500">{k}</td>{items.map((p) => <td key={p.id} translate="no">{p.specifications.find((s) => s.key === k)?.value ?? '—'}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
