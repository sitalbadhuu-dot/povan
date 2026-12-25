// Small dependency-free charts. One measure per chart, always with its figures readable as text.
import { useState } from 'react';
import { Card } from './ui';

export const num = (n: number) => n.toLocaleString('en-IN');
const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function DayBars({ title, data, fmt = num }: { title: string; data: { day: string; value: number }[]; fmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(0, ...data.map((d) => d.value));
  const at = hover === null ? null : data[hover];
  if (!data.length) return null;
  return (
    <Card title={title} actions={<span className="text-xs text-slate-600">{at ? <><b className="text-navy-900">{fmt(at.value)}</b> on {dayLabel(at.day)}</> : `Highest day: ${fmt(top)}`}</span>}>
      <div className="flex h-36 items-stretch gap-0.5 border-b border-slate-300" onMouseLeave={() => setHover(null)} role="img" aria-label={`${title}. ${data.filter((d) => d.value).map((d) => `${dayLabel(d.day)}: ${fmt(d.value)}`).join(', ') || 'No data'}`}>
        {data.map((d, i) => <div key={d.day} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} className="flex min-w-0 flex-1 items-end justify-center"><div className="w-full max-w-6 rounded-t" style={{ height: `${(d.value / Math.max(1, top)) * 100}%`, minHeight: d.value ? 3 : 0, backgroundColor: hover === i ? 'var(--main)' : 'var(--sup-600)' }} /></div>)}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-600"><span>{dayLabel(data[0].day)}</span><span>{dayLabel(data[data.length - 1].day)}</span></div>
    </Card>
  );
}

/** Ranked horizontal bars with the value written beside each one. */
export function RankBars({ rows, fmt = num }: { rows: { name: string; value: number }[]; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3 text-sm">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="flex justify-between gap-3"><span className="truncate text-slate-700">{r.name}</span><span className="shrink-0 font-semibold text-navy-900">{fmt(r.value)}</span></div>
          <div className="mt-1 h-2 rounded-r bg-slate-100"><div className="h-2 rounded-r" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 3 : 0, backgroundColor: 'var(--sup-600)' }} /></div>
        </li>
      ))}
    </ul>
  );
}
