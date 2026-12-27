// Cross-cutting services: audit trail, notifications (in-app + outbound adapters), settings.
import type { Request } from 'express';
import { db, type Tx } from '../db';
import { newId, nowIso, stamp } from './core';
import { drainOutbox } from './mailer';
import { emailConnected } from './mailSettings';
import type { AuditLog, Notification, PlatformSettings, User } from '../../../shared/types';

export async function audit(req: Request | null, action: string, entity: string, entityId: string, details?: Record<string, unknown>, tx?: Tx) {
  const log: AuditLog = stamp({
    id: newId('al_'), actorId: req?.user?.id ?? 'system', actorEmail: req?.user?.email, action, entity, entityId,
    organizationId: req?.user?.organizationId, details, ip: req?.ip,
  });
  if (tx) tx.set('auditLogs', log);
  else await db().set('auditLogs', log);
}

export interface NotifyInput {
  event: string;
  title: string;
  body: string;
  link?: string;
  email?: boolean;
  sms?: boolean;
}

/**
 * Creates in-app notifications and queues outbound email/SMS/push in the `outbox` collection.
 * No outbound provider is connected yet: a worker (or the dev console) drains the outbox.
 * Callers must keep confidential bid figures out of title/body.
 */
export async function notify(userIds: string[], n: NotifyInput, tx?: Tx) {
  const unique = [...new Set(userIds.filter(Boolean))];
  for (const userId of unique) {
    const doc: Notification = stamp({ id: newId('n_'), userId, event: n.event, title: n.title, body: n.body, link: n.link, read: false, channels: ['IN_APP' as const, ...(n.email ? (['EMAIL'] as const) : [])] });
    if (tx) tx.set('notifications', doc);
    else await db().set('notifications', doc);
    if (n.email || n.sms) {
      const out = { id: newId('ob_'), userId, channel: n.email ? 'EMAIL' : 'SMS', event: n.event, subject: n.title, body: n.body, link: n.link, status: 'QUEUED', createdAt: nowIso(), updatedAt: nowIso() };
      if (tx) tx.set('outbox', out);
      else await db().set('outbox', out);
    }
  }
}

export interface SystemEmail { subject: string; body: string; button?: { label: string; url: string }; note?: string; /** Not worth sending after this many minutes. */ minutes?: number }
/** Sends an account email (verification, password reset) at once. Without an email service it waits in the outbox and is printed to the server log. */
export async function sendSystemEmail(to: string, { minutes, ...mail }: SystemEmail) {
  const t = Date.now();
  await db().set('outbox', { id: newId('ob_'), to, channel: 'EMAIL', ...mail, ...(minutes ? { sendBefore: new Date(t + minutes * 60_000).toISOString() } : {}), status: 'QUEUED', createdAt: nowIso(), updatedAt: nowIso() });
  // Not awaited: the answer must not take longer for an address that has an account.
  if (await emailConnected()) drainOutbox().catch((e) => console.error('outbox drain failed', e));
  else if (!process.env.VITEST) console.log(`\n[email not sent: no email service] to=${to}\n  ${mail.subject}\n  ${mail.body}\n  ${mail.button?.url ?? ''}\n`);
}

export async function usersWithRole(role: string, organizationId?: string) {
  const users = await db().list<User>('users', { where: [['roles', 'array-contains', role]] });
  return users.filter((u) => !organizationId || u.organizationId === organizationId);
}

export const DEFAULT_SETTINGS: PlatformSettings = {
  platformName: 'Byapari',
  tagline: "Nepal's marketplace to shop online and source in bulk through competitive quotations",
  currency: 'NPR',
  commissionPercent: 5,
  defaultWeights: { price: 40, technical: 30, warranty: 15, delivery: 10, experience: 5 },
  shipping: { standard: 150, express: 400, freeOver: 10000 },
  paymentMethods: {
    COD: { enabled: true, configured: true, label: 'Cash on Delivery' },
    BANK_TRANSFER: { enabled: true, configured: true, label: 'Bank Transfer (manual verification)' },
    ESEWA: { enabled: false, configured: false, label: 'eSewa' },
    KHALTI: { enabled: false, configured: false, label: 'Khalti' },
    FONEPAY: { enabled: false, configured: false, label: 'Fonepay' },
    CARD: { enabled: false, configured: false, label: 'Debit / Credit Card' },
  },
  awardApprovalThreshold: 0,
  closingSoonHours: 48,
  vatPercent: 13,
  productApprovalRequired: true,
  fees: { listingFee: 0, procurementServiceFeePercent: 0, awardFeePercent: 0.5, sellerSubscriptionMonthly: 0, vendorSubscriptionMonthly: 0 },
  notifications: { email: true, sms: false },
  support: { email: 'support@byapari.example', phone: '+977-1-5900000', hours: 'Sunday–Friday, 10:00–18:00 NPT' },
  banners: [
    { id: 'bn1', title: 'Office upgrade season', subtitle: 'Laptops, printers and networking from verified Nepali sellers, delivered across Kathmandu Valley.', ctaLabel: 'Shop electronics', ctaLink: '/shop?category=c_electronics', tone: 'navy' },
    { id: 'bn2', title: 'Buying in bulk? Let sellers compete.', subtitle: 'Post one requirement and receive sealed quotations from verified suppliers.', ctaLabel: 'Post a requirement', ctaLink: '/procurement/new', tone: 'red' },
  ],
  policies: {
    terms: 'These terms govern use of the Byapari marketplace. By creating an account you agree to provide accurate information, to use the platform lawfully, and to honour orders and quotations you submit. Sellers are responsible for the accuracy of their listings and quotations. Byapari may suspend accounts that breach these terms. Replace this text with terms reviewed by your legal adviser before launch.',
    privacy: 'Byapari collects the information needed to operate the marketplace: account details, delivery addresses, order and procurement records, and uploaded business documents. While personalization is on, it also keeps the products you viewed and searched for, to make suggestions; you can clear this history or turn it off in your account. Quotations are visible only to the buyer and authorised staff. We do not sell personal data. Replace this text with a privacy policy reviewed by your legal adviser before launch.',
    returns: 'Delivered products can be returned within the return window shown on the order if they are damaged, defective or not as described. Request a return from My Orders; refunds are issued to the original payment method or by bank transfer after the seller confirms the return. Replace this text with your final return and refund policy before launch.',
  },
  returnWindowDays: 7,
  bankTransferDetails: '',
  onlinePaymentExpiryMinutes: 30,
  finance: { commissionBase: 'NET_EXCL_TAX', couponFundedBy: 'PLATFORM', refundCommissionOnReturn: true, codCharge: 0, settlementSchedule: 'WEEKLY', weekStartsOn: 1, minimumPayout: 1000 },
  invoice: { title: 'Invoice', stage: 'CONFIRMED', legalName: 'Byapari', address: '', panVat: '', phone: '', email: '', footer: 'Thank you for shopping on Byapari. Goods are sold by the sellers named above.' },
};

export async function getSettings(): Promise<PlatformSettings> {
  const s = await db().get<PlatformSettings & { id: string }>('platformSettings', 'platform');
  const { id: _id, ...rest } = s ?? ({} as PlatformSettings & { id: string });
  const merged: PlatformSettings = {
    ...DEFAULT_SETTINGS, ...rest,
    fees: { ...DEFAULT_SETTINGS.fees, ...(rest.fees ?? {}) },
    notifications: { ...DEFAULT_SETTINGS.notifications, ...(rest.notifications ?? {}) },
    support: { ...DEFAULT_SETTINGS.support, ...(rest.support ?? {}) },
    policies: { ...DEFAULT_SETTINGS.policies, ...(rest.policies ?? {}) },
    paymentMethods: { ...DEFAULT_SETTINGS.paymentMethods, ...(rest.paymentMethods ?? {}) },
    finance: { ...DEFAULT_SETTINGS.finance, ...(rest.finance ?? {}) },
    invoice: { ...DEFAULT_SETTINGS.invoice, ...(rest.invoice ?? {}) },
  };
  // "configured" always reflects the server environment, never stored data.
  const { gatewayConfigured } = await import('./payments');
  for (const k of Object.keys(merged.paymentMethods) as (keyof PlatformSettings['paymentMethods'])[]) {
    const configured = gatewayConfigured(k);
    merged.paymentMethods[k] = { ...DEFAULT_SETTINGS.paymentMethods[k], enabled: merged.paymentMethods[k].enabled && configured, configured };
  }
  return merged;
}
