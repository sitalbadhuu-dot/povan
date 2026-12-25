import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { download } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { Button, Card, Empty, ErrorBox, PageHeader, Select, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';

const REPORTS: { id: string; label: string; who: 'admin' | 'any' | 'vendor' }[] = [
  { id: 'procurement', label: 'Procurement register (requirements, bids, awards, savings)', who: 'any' },
  { id: 'invoices', label: 'Invoices & outstanding balances', who: 'any' },
  { id: 'inventory', label: 'Products & inventory', who: 'vendor' },
  { id: 'orders', label: 'Sales & orders', who: 'admin' },
  { id: 'vendors', label: 'Vendor performance', who: 'admin' },
];

export default function Reports() {
  const { user, can } = useAuth();
  const admin = can('user:manage') || can('finance:manage');
  const available = REPORTS.filter((r) => r.who === 'any' || (r.who === 'admin' && admin) || (r.who === 'vendor' && (admin || user?.vendorId)));
  const [type, setType] = useState(available[0]?.id ?? 'procurement');
  const { data, loading, error, reload } = useApi<Record<string, unknown>[]>(`/reports/${type}`);
  const toast = useToast();
  const cols = Object.keys(data?.[0] ?? {});
  const dl = (fmt: 'csv' | 'xlsx') => download(`/reports/${type}?format=${fmt}`, `${type}-report.${fmt}`).catch((e) => toast(e.message, 'error'));
  return (
    <div>
      <PageHeader title="Reports" subtitle="Data is scoped to what your role may see. Exports are recorded in the audit log." actions={<>
        <Button variant="secondary" onClick={() => dl('csv')}><Download className="h-4 w-4" />CSV</Button>
        <Button variant="secondary" onClick={() => dl('xlsx')}><FileSpreadsheet className="h-4 w-4" />Excel</Button>
      </>} />
      <Select value={type} onChange={(e) => setType(e.target.value)} className="mb-4 max-w-md" aria-label="Report type">{available.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</Select>
      <Card>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.length ? <Empty title="No data for this report yet" /> : (
          <div className="overflow-x-auto">
            <table className="table-base"><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{data.slice(0, 200).map((row, i) => <tr key={i}>{cols.map((c) => <td key={c} className="text-xs whitespace-nowrap">{typeof row[c] === 'number' ? (row[c] as number).toLocaleString('en-IN') : String(row[c] ?? '—')}</td>)}</tr>)}</tbody>
            </table>
            {data.length > 200 && <p className="pt-2 text-xs text-slate-500">Showing first 200 rows. Export for the full report.</p>}
          </div>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Comparative statements (PDF) are on each requirement's evaluation tab; purchase order PDFs on each PO.</p>
    </div>
  );
}
