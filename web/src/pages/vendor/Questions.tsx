import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { dateTime } from '../../lib/format';
import { Badge, Button, Empty, ErrorBox, PageHeader, Textarea, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { ProductQuestion } from '@shared/types';

type Q = ProductQuestion & { productName?: string; productSlug?: string };

function AnswerBox({ q, onDone }: { q: Q; onDone: () => void }) {
  const [answer, setAnswer] = useState(q.answer ?? '');
  const act = useAction();
  const toast = useToast();
  return (
    <div className="mt-3">
      <Textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer is shown publicly on the product page" />
      <ErrorBox message={act.error} />
      <Button size="sm" className="mt-2" busy={act.busy} disabled={answer.trim().length < 2} onClick={async () => { const ok = await act.run(() => api.post(`/products/questions/${q.id}/answer`, { answer })); if (ok) { toast('Answer published'); onDone(); } }}>{q.answer ? 'Update answer' : 'Publish answer'}</Button>
    </div>
  );
}

export default function VendorQuestions() {
  const { data, loading, error, reload } = useApi<Q[]>('/vendor/questions');
  return (
    <div>
      <PageHeader title="Customer questions" subtitle="Questions shoppers asked on your product pages. Unanswered questions are listed first." />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="rows" /> : !data?.length ? <Empty title="No questions yet" /> : (
        <div className="space-y-3">{data.map((q) => (
          <div key={q.id} className="card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link to={`/product/${q.productSlug}`} className="font-semibold text-navy-900 hover:text-brand-700">{q.productName}</Link>
              {q.answer ? <Badge color="green">Answered</Badge> : <Badge color="amber">Needs answer</Badge>}
            </div>
            <p className="mt-2 text-slate-700">“{q.question}”</p>
            <p className="text-xs text-slate-400">{q.userName} · {dateTime(q.createdAt)}</p>
            <AnswerBox q={q} onDone={reload} />
          </div>
        ))}</div>
      )}
    </div>
  );
}
