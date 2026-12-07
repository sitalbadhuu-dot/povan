// Outbound delivery for the notification outbox.
// Email goes out over SMTP (nodemailer) only when SMTP_* variables are set. A message is marked SENT only
// after the SMTP server accepts it, and FAILED (with the error) otherwise. Without SMTP it stays QUEUED.
// SMS has a provider interface but no provider is connected, so SMS messages stay QUEUED.
import nodemailer, { type Transporter } from 'nodemailer';
import { db } from '../db';
import { nowIso } from './core';
import { getSettings } from './services';
import { config } from '../config';
import type { User } from '../../../shared/types';

interface OutboxItem {
  id: string; userId?: string; to?: string; channel: 'EMAIL' | 'SMS' | 'PUSH'; subject: string; body: string; link?: string;
  status: 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED'; attempts?: number; error?: string; providerId?: string; createdAt: string; updatedAt: string;
}

export function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM);
}

/** SMS providers (e.g. Sparrow SMS, Aakash SMS) plug in here. None is configured in this build. */
export interface SmsProvider { send(to: string, text: string): Promise<{ id: string }> }
export const smsProvider: SmsProvider | null = null;

let transporter: Transporter | null = null;
function getTransport() {
  if (!smtpConfigured()) return null;
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

const MAX_ATTEMPTS = 5;

export async function drainOutbox(limit = 25) {
  const smtp = getTransport();
  const settings = await getSettings();
  const queued = (await db().list<OutboxItem>('outbox')).filter((o) => o.status === 'QUEUED' && (o.attempts ?? 0) < MAX_ATTEMPTS).slice(0, limit);
  let sent = 0;
  for (const o of queued) {
    if (o.channel === 'EMAIL') {
      if (!smtp) continue; // stays QUEUED until a provider is configured
      if (!settings.notifications.email && o.userId) { await db().update('outbox', o.id, { status: 'SKIPPED', error: 'Email notifications are turned off in settings', updatedAt: nowIso() }); continue; }
      const to = o.to ?? (o.userId ? (await db().get<User>('users', o.userId))?.email : undefined);
      if (!to) { await db().update('outbox', o.id, { status: 'FAILED', error: 'No recipient address', updatedAt: nowIso() }); continue; }
      try {
        const link = o.link ? `\n\nOpen: ${config.appUrl}${o.link}` : '';
        const info = await smtp.sendMail({ from: process.env.MAIL_FROM, to, subject: `${o.subject} | ${settings.platformName}`, text: `${o.body}${link}` });
        await db().update('outbox', o.id, { status: 'SENT', providerId: info.messageId, attempts: (o.attempts ?? 0) + 1, updatedAt: nowIso() });
        sent++;
      } catch (e) {
        const attempts = (o.attempts ?? 0) + 1;
        await db().update('outbox', o.id, { status: attempts >= MAX_ATTEMPTS ? 'FAILED' : 'QUEUED', attempts, error: (e as Error).message.slice(0, 300), updatedAt: nowIso() });
      }
    } else if (o.channel === 'SMS' && smsProvider && settings.notifications.sms) {
      // Reached only once a provider is wired in.
      const user = o.userId ? await db().get<User>('users', o.userId) : undefined;
      if (!user?.phone) continue;
      try {
        const r = await smsProvider.send(user.phone, `${o.subject}: ${o.body}`.slice(0, 300));
        await db().update('outbox', o.id, { status: 'SENT', providerId: r.id, attempts: (o.attempts ?? 0) + 1, updatedAt: nowIso() });
      } catch (e) {
        await db().update('outbox', o.id, { status: 'FAILED', error: (e as Error).message.slice(0, 300), attempts: (o.attempts ?? 0) + 1, updatedAt: nowIso() });
      }
    }
  }
  return { sent, considered: queued.length, smtp: Boolean(smtp) };
}
