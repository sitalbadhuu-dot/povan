import { useParams } from 'react-router-dom';
import { BadgeCheck, MapPin } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { LoadError } from '../../components/errors';
import { ProductCard, Stars } from '../../components/product';
import { Badge, Empty } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Product } from '@shared/types';

interface StoreData { vendor: { businessName: string; description?: string; serviceAreas: string[]; brands: string[]; rating: number; ratingCount: number; yearsInBusiness: number; completedContracts: number; sample?: boolean }; products: Product[] }

export default function StorePage() {
  const { slug } = useParams();
  const { data, loading, error, reload } = useApi<StoreData>(`/stores/${slug}`);
  if (loading) return <Skeleton as="store" />;
  if (error || !data) return <LoadError message={error} onRetry={reload} />;
  const v = data.vendor;
  return (
    <div>
      <section className="on-dark bg-navy-900 text-white">
        <div className="wrap py-10">
          <div className="flex flex-wrap items-center gap-2"><Badge color="green"><BadgeCheck className="h-3 w-3" />Verified vendor</Badge></div>
          <h1 className="mt-2 text-[clamp(30px,3.4vw,44px)] font-bold">{v.businessName}</h1>
          <p className="mt-2 max-w-2xl text-soft">{v.description}</p>
          <div className="mt-4 flex flex-wrap gap-6 text-sm text-soft">
            <span className="text-white"><Stars value={v.rating} count={v.ratingCount} /></span>
            <span>{v.yearsInBusiness} years in business</span><span>{v.completedContracts} contracts completed</span>
            <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{v.serviceAreas.join(', ')}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1">{v.brands.map((b) => <Badge key={b} color="teal">{b}</Badge>)}</div>
        </div>
      </section>
      <div className="wrap py-8">
        {data.products.length ? <div className="grid grid-cols-2 gap-x-[22px] gap-y-[34px] md:grid-cols-3 lg:grid-cols-4">{data.products.map((p) => <ProductCard key={p.id} p={p} />)}</div> : <Empty title="No products listed yet" />}
      </div>
    </div>
  );
}
