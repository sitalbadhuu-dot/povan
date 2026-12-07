import { useParams } from 'react-router-dom';
import { BadgeCheck, MapPin } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { ProductCard, Stars } from '../../components/product';
import { Badge, Empty, ErrorBox, SampleTag, Spinner } from '../../components/ui';
import type { Product } from '@shared/types';

interface StoreData { vendor: { businessName: string; description?: string; serviceAreas: string[]; brands: string[]; rating: number; ratingCount: number; yearsInBusiness: number; completedContracts: number; sample?: boolean }; products: Product[] }

export default function StorePage() {
  const { slug } = useParams();
  const { data, loading, error } = useApi<StoreData>(`/stores/${slug}`);
  if (loading) return <Spinner />;
  if (error || !data) return <div className="mx-auto max-w-3xl p-8"><ErrorBox message={error ?? 'Store not found'} /></div>;
  const v = data.vendor;
  return (
    <div>
      <section className="bg-gradient-to-r from-navy-900 to-navy-700 text-white">
        <div className="mx-auto max-w-[1400px] px-4 py-10">
          <div className="flex flex-wrap items-center gap-2"><Badge color="green"><BadgeCheck className="h-3 w-3" />Verified vendor</Badge><SampleTag show={v.sample} /></div>
          <h1 className="mt-2 text-3xl font-bold">{v.businessName}</h1>
          <p className="mt-2 max-w-2xl text-slate-300">{v.description}</p>
          <div className="mt-4 flex flex-wrap gap-6 text-sm text-slate-300">
            <span className="text-white"><Stars value={v.rating} count={v.ratingCount} /></span>
            <span>{v.yearsInBusiness} years in business</span><span>{v.completedContracts} contracts completed</span>
            <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{v.serviceAreas.join(', ')}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1">{v.brands.map((b) => <Badge key={b} color="teal">{b}</Badge>)}</div>
        </div>
      </section>
      <div className="mx-auto max-w-[1400px] px-4 py-8">
        {data.products.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{data.products.map((p) => <ProductCard key={p.id} p={p} />)}</div> : <Empty title="No products listed yet" />}
      </div>
    </div>
  );
}
