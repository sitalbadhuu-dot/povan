// Payment gateway adapters.
//
// Live without external credentials:
//   COD: collected at delivery.
//   BANK_TRANSFER: confirmed manually by finance against the bank statement.
// Implemented, but switched off until credentials are configured:
//   ESEWA: eSewa ePay v2. Builds an HMAC-SHA256 signed form; on return it checks the response
//          signature AND confirms with eSewa's transaction status API, server to server.
//   KHALTI: Khalti KPI v2. Initiates server-side; on return it confirms with the lookup API.
// Not implemented (needs a merchant agreement and the provider's integration kit):
//   FONEPAY, CARD.
//
// A payment is never marked PAID because the browser says so. Only the verify* functions,
// which call the gateway from the server, can do that. Check endpoint URLs and field names
// against the provider's current official documentation, and run sandbox test
// transactions before enabling a gateway in production.
import crypto from 'node:crypto';
import type { PaymentMethodCode } from '../../../shared/types';
import { config } from '../config';
import { HttpError } from './core';

const env = (k: string) => process.env[k]?.trim() || undefined;
const isLive = (prefix: string) => env(`${prefix}_ENV`) === 'production';

export function gatewayConfigured(method: PaymentMethodCode): boolean {
  switch (method) {
    case 'COD':
    case 'BANK_TRANSFER':
      return true;
    case 'ESEWA':
      return Boolean(env('ESEWA_PRODUCT_CODE') && env('ESEWA_SECRET_KEY'));
    case 'KHALTI':
      return Boolean(env('KHALTI_SECRET_KEY'));
    default:
      return false; // FONEPAY, CARD: adapters not implemented
  }
}

export interface PaymentInitResult {
  method: PaymentMethodCode;
  status: 'PENDING';
  instructions: string;
  /** Redirect the browser here (Khalti). */
  redirectUrl?: string;
  /** Auto-submit this form (eSewa). */
  form?: { action: string; fields: Record<string, string> };
  /** Gateway-side identifier to store on the payment (e.g. Khalti pidx). */
  gatewayRef?: string;
}

export interface PaymentContext {
  paymentRef: string; // unique, used as transaction_uuid / purchase_order_id
  amount: number; // NPR
  description: string;
  customer?: { name: string; email: string; phone?: string };
}

/** Sites the browser may post the payment form to. eSewa redirects between its own hosts after the post. */
export function esewaFormOrigins() {
  return ['https://*.esewa.com.np', ...(env('ESEWA_FORM_URL') ? [new URL(env('ESEWA_FORM_URL')!).origin] : [])];
}

// ── eSewa ePay v2 ────────────────────────────────────────
const esewa = {
  formUrl: () => env('ESEWA_FORM_URL') ?? (isLive('ESEWA') ? 'https://epay.esewa.com.np/api/epay/main/v2/form' : 'https://rc-epay.esewa.com.np/api/epay/main/v2/form'),
  statusUrl: () => env('ESEWA_STATUS_URL') ?? (isLive('ESEWA') ? 'https://epay.esewa.com.np/api/epay/transaction/status/' : 'https://rc.esewa.com.np/api/epay/transaction/status/'),
  sign(message: string) {
    return crypto.createHmac('sha256', env('ESEWA_SECRET_KEY')!).update(message).digest('base64');
  },
};

export function esewaSignedFields(ctx: PaymentContext): Record<string, string> {
  const total = ctx.amount.toFixed(2);
  const productCode = env('ESEWA_PRODUCT_CODE')!;
  const signed = 'total_amount,transaction_uuid,product_code';
  const message = `total_amount=${total},transaction_uuid=${ctx.paymentRef},product_code=${productCode}`;
  return {
    amount: total, tax_amount: '0', product_service_charge: '0', product_delivery_charge: '0', total_amount: total,
    transaction_uuid: ctx.paymentRef, product_code: productCode,
    success_url: `${config.appUrl}/payment/esewa/success`, failure_url: `${config.appUrl}/payment/esewa/failure`,
    signed_field_names: signed, signature: esewa.sign(message),
  };
}

/** Verifies an eSewa return: the base64 `data` signature, then the status API. */
export async function verifyEsewa(data: string, expected: { paymentRef: string; amount: number }) {
  let decoded: Record<string, string>;
  try { decoded = JSON.parse(Buffer.from(data, 'base64').toString('utf8')); } catch { return { ok: false as const, reason: 'Malformed response' }; }
  const fields = String(decoded.signed_field_names ?? '').split(',').filter(Boolean);
  if (!fields.length || !decoded.signature) return { ok: false as const, reason: 'Unsigned response' };
  const message = fields.map((f) => `${f}=${decoded[f]}`).join(',');
  if (!safeEqual(esewa.sign(message), decoded.signature)) return { ok: false as const, reason: 'Signature mismatch' };
  if (decoded.transaction_uuid !== expected.paymentRef) return { ok: false as const, reason: 'Transaction mismatch' };
  const amount = Number(String(decoded.total_amount).replace(/,/g, ''));
  if (Math.abs(amount - expected.amount) > 0.01) return { ok: false as const, reason: 'Amount mismatch' };
  // Never rely on the redirect alone: confirm with eSewa.
  const res = await fetch(esewaStatusUrl(expected.paymentRef, expected.amount), { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return { ok: false as const, reason: `Status check failed (${res.status})` };
  const status = (await res.json()) as { status?: string; ref_id?: string };
  if (status.status !== 'COMPLETE') return { ok: false as const, reason: `eSewa status ${status.status ?? 'unknown'}`, pending: status.status === 'PENDING' };
  return { ok: true as const, gatewayRef: status.ref_id ?? decoded.transaction_code };
}

function esewaStatusUrl(paymentRef: string, amount: number) {
  return `${esewa.statusUrl()}?product_code=${encodeURIComponent(env('ESEWA_PRODUCT_CODE')!)}&total_amount=${amount.toFixed(2)}&transaction_uuid=${encodeURIComponent(paymentRef)}`;
}

// ── Khalti KPI v2 ────────────────────────────────────────
const khaltiBase = () => env('KHALTI_BASE_URL') ?? (isLive('KHALTI') ? 'https://khalti.com/api/v2' : 'https://dev.khalti.com/api/v2');
async function khaltiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${khaltiBase()}${path}`, {
    method: 'POST', headers: { Authorization: `Key ${env('KHALTI_SECRET_KEY')}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { detail?: string };
  if (!res.ok) throw new HttpError(502, `Khalti error: ${json.detail ?? res.status}`);
  return json;
}

export async function verifyKhalti(pidx: string, expected: { amount: number }) {
  const r = await khaltiPost<{ status: string; total_amount: number; transaction_id?: string }>('/epayment/lookup/', { pidx });
  if (r.status !== 'Completed') return { ok: false as const, reason: `Khalti status ${r.status}`, pending: r.status === 'Pending' || r.status === 'Initiated' };
  if (r.total_amount !== Math.round(expected.amount * 100)) return { ok: false as const, reason: 'Amount mismatch' };
  return { ok: true as const, gatewayRef: r.transaction_id ?? pidx };
}

// ── Server-side status check (used by the abandoned-payment sweep) ──
/**
 * COMPLETE: the gateway says the money was paid (amount checked).
 * PENDING: the payment may still complete; wait.
 * NOT_PAID: the gateway says it was never paid, cancelled, expired or refunded; safe to release the order.
 * UNKNOWN: the gateway could not be asked or gave an unexpected answer; wait and retry, never cancel on this.
 */
export type GatewayStatus =
  | { state: 'COMPLETE'; gatewayRef?: string }
  | { state: 'PENDING' | 'NOT_PAID' | 'UNKNOWN'; reason: string };

export async function gatewayStatus(p: { method: PaymentMethodCode; ref: string; amount: number; gatewayRef?: string }): Promise<GatewayStatus> {
  if (!gatewayConfigured(p.method)) return { state: 'UNKNOWN', reason: `${p.method} is not configured` };
  try {
    if (p.method === 'ESEWA') {
      const res = await fetch(esewaStatusUrl(p.ref, p.amount), { signal: AbortSignal.timeout(15000) });
      if (!res.ok) return { state: 'UNKNOWN', reason: `eSewa status check failed (${res.status})` };
      const s = (await res.json()) as { status?: string; ref_id?: string };
      if (s.status === 'COMPLETE') return { state: 'COMPLETE', gatewayRef: s.ref_id };
      if (s.status === 'PENDING' || s.status === 'AMBIGUOUS') return { state: 'PENDING', reason: `eSewa status ${s.status}` };
      if (['NOT_FOUND', 'CANCELED', 'FULL_REFUND', 'PARTIAL_REFUND'].includes(String(s.status))) return { state: 'NOT_PAID', reason: `eSewa status ${s.status}` };
      return { state: 'UNKNOWN', reason: `eSewa status ${s.status ?? 'missing'}` };
    }
    if (p.method === 'KHALTI') {
      // No pidx means the payment was never started at Khalti.
      if (!p.gatewayRef) return { state: 'NOT_PAID', reason: 'Khalti payment was never initiated' };
      const s = await khaltiPost<{ status?: string; total_amount?: number; transaction_id?: string }>('/epayment/lookup/', { pidx: p.gatewayRef });
      if (s.status === 'Completed') {
        if (s.total_amount !== Math.round(p.amount * 100)) return { state: 'UNKNOWN', reason: 'Khalti amount mismatch' };
        return { state: 'COMPLETE', gatewayRef: s.transaction_id ?? p.gatewayRef };
      }
      if (s.status === 'Pending' || s.status === 'Initiated') return { state: 'PENDING', reason: `Khalti status ${s.status}` };
      if (['Expired', 'User canceled', 'Refunded', 'Partially Refunded'].includes(String(s.status))) return { state: 'NOT_PAID', reason: `Khalti status ${s.status}` };
      return { state: 'UNKNOWN', reason: `Khalti status ${s.status ?? 'missing'}` };
    }
    return { state: 'UNKNOWN', reason: `${p.method} has no status check` };
  } catch (e) {
    return { state: 'UNKNOWN', reason: e instanceof Error ? e.message : 'Status check failed' };
  }
}

// ── Entry point ──────────────────────────────────────────
export async function initiatePayment(method: PaymentMethodCode, ctx?: PaymentContext): Promise<PaymentInitResult> {
  if (!gatewayConfigured(method)) throw new HttpError(503, `${method} is not connected. Set its credentials in the server environment (see .env.example).`);
  switch (method) {
    case 'COD':
      return { method, status: 'PENDING', instructions: 'Pay in cash when your order is delivered.' };
    case 'BANK_TRANSFER':
      return { method, status: 'PENDING', instructions: 'Transfer the total by bank transfer and quote your order number. Our finance team will confirm receipt.' };
    case 'ESEWA':
      return { method, status: 'PENDING', instructions: 'You will be redirected to eSewa to complete payment.', form: { action: esewa.formUrl(), fields: esewaSignedFields(ctx!) } };
    case 'KHALTI': {
      const r = await khaltiPost<{ pidx: string; payment_url: string }>('/epayment/initiate/', {
        return_url: `${config.appUrl}/payment/khalti/return`, website_url: config.appUrl, amount: Math.round(ctx!.amount * 100),
        purchase_order_id: ctx!.paymentRef, purchase_order_name: ctx!.description.slice(0, 100),
        customer_info: ctx!.customer ? { name: ctx!.customer.name, email: ctx!.customer.email, phone: ctx!.customer.phone } : undefined,
      });
      return { method, status: 'PENDING', instructions: 'You will be redirected to Khalti to complete payment.', redirectUrl: r.payment_url, gatewayRef: r.pidx };
    }
    default:
      throw new HttpError(503, `${method} payments are not implemented yet.`);
  }
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Constant-time HMAC-SHA256 (base64) check, for gateways that sign callbacks. */
export function verifyHmac(message: string, signature: string, secret: string) {
  return safeEqual(crypto.createHmac('sha256', secret).update(message).digest('base64'), signature);
}
