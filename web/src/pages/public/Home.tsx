// The homepage is built by admins in Homepage Section Builder; this page only loads and renders what was published.
import { useApi } from '../../lib/hooks';
import { HomeSections } from '../../components/homeSections';
import { ErrorBox, Spinner } from '../../components/ui';
import type { HomeView } from '@shared/promotions';

export default function Home() {
  const { data, error, reload } = useApi<HomeView>('/home');
  if (error) return <div className="mx-auto max-w-3xl p-8"><ErrorBox message={error} onRetry={reload} /></div>;
  return data ? <HomeSections view={data} /> : <div className="min-h-[60vh]"><Spinner /></div>;
}
