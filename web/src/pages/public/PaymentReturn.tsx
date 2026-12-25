// Return pages for eSewa and Khalti. They only forward the gateway's response to the server,
// which verifies it with the gateway before marking anything paid.
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { Button, Spinner } from '../../components/ui';

type Result = { ok: boolean; pending?: boolean; reason?: string; orderIds?: string[] };

function Outcome({ result, error }: { result: Result | null; error: string | null }) {
  if (!result && !error) return <Spinner label="Confirming your payment with the gateway…" />;
  const ok = result?.ok;
  const pending = result?.pending;
  const Icon = ok ? CheckCircle2 : pending ? Clock : XCircle;
  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center">
      <Icon className={`mx-auto h-14 w-14 ${ok ? 'text-success' : pending ? 'text-warning' : 'text-rose-700'}`} />
      <h1 className="mt-4 text-[clamp(30px,3.4vw,44px)] font-bold text-navy-900">{ok ? 'Payment confirmed' : pending ? 'Payment is being processed' : 'Payment not completed'}</h1>
      <p className="mt-2 text-slate-600">{ok ? 'Thank you. Your order is paid and the seller has been notified.' : pending ? 'The gateway has not confirmed the payment yet. Check your order in a few minutes.' : (error ?? result?.reason ?? 'The payment was cancelled or could not be verified. If money left your account, contact support with your order number.')}</p>
      <div className="mt-6 flex justify-center gap-2">
        {result?.orderIds?.length === 1 ? <Link to={`/account/orders/${result.orderIds[0]}`}><Button>View order</Button></Link> : <Link to="/account/orders"><Button>My orders</Button></Link>}
        {!ok && <Link to="/cart"><Button variant="secondary">Back to cart</Button></Link>}
      </div>
    </div>
  );
}

export function EsewaReturn({ failed }: { failed?: boolean }) {
  const [params] = useSearchParams();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const data = params.get('data');
    if (failed || !data) { setResult({ ok: false, reason: 'The payment was cancelled at eSewa.' }); return; }
    api.post<Result>('/payments/esewa/verify', { data }).then(setResult).catch((e) => setError((e as Error).message));
  }, [failed, params]);
  return <Outcome result={result} error={error} />;
}

export function KhaltiReturn() {
  const [params] = useSearchParams();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const pidx = params.get('pidx');
    if (!pidx || params.get('status') === 'User canceled') { setResult({ ok: false, reason: 'The payment was cancelled at Khalti.' }); return; }
    api.post<Result>('/payments/khalti/verify', { pidx }).then(setResult).catch((e) => setError((e as Error).message));
  }, [params]);
  return <Outcome result={result} error={error} />;
}
