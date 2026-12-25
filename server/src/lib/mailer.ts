// Outbound delivery for the notification outbox.
// Email goes out over SMTP (nodemailer) only when SMTP_* variables are set. A message is marked SENT only
// after the SMTP server accepts it, and FAILED (with the error) otherwise. Without SMTP it stays QUEUED.
// SMS has a provider interface but no provider is connected, so SMS messages stay QUEUED.
import nodemailer, { type Transporter } from 'nodemailer';
import { db } from '../db';
import { nowIso } from './core';
import { getSettings } from './services';
import { renderEmail, type EmailContent } from './emailTemplate';
import { config } from '../config';
import type { User } from '../../../shared/types';

interface OutboxItem {
  id: string; userId?: string; to?: string; channel: 'EMAIL' | 'SMS' | 'PUSH'; subject: string; body: string; link?: string;
  button?: EmailContent['button']; note?: string; sendBefore?: string;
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
    requireTLS: Boolean(process.env.SMTP_USER), // the password never travels unencrypted
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

const MAX_ATTEMPTS = 5;
/** Old news is not sent: connecting an email service must not release everything that piled up before it. */
const MAX_AGE = 24 * 3600_000;
/** Addresses that can never receive mail, such as the demo accounts. Bounces would harm the sender's reputation. */
const UNREACHABLE = /[@.](test|example|invalid|localhost)$|[@.]example\.(com|net|org)$/i;
/** SendGrid would otherwise send people, and their private links, through its own tracking address. */
const NO_TRACKING = { 'X-SMTPAPI': JSON.stringify({ filters: { clicktrack: { settings: { enable: 0 } }, opentrack: { settings: { enable: 0 } } } }) };

let running: Promise<unknown> | null = null;
/** Sends what is waiting. One run at a time, so nothing goes out twice; a message added meanwhile gets its own run. */
export async function drainOutbox(limit = 25) {
  while (running) await running.catch(() => undefined);
  const run = drain(limit);
  running = run;
  try { return await run; } finally { running = null; }
}

async function drain(limit: number) {
  const smtp = getTransport();
  const settings = await getSettings();
  const queued = (await db().list<OutboxItem>('outbox')).filter((o) => o.status === 'QUEUED' && (o.attempts ?? 0) < MAX_ATTEMPTS)
    // Password and verification links are being waited for, so they go before notices.
    .sort((a, b) => Number(Boolean(b.button)) - Number(Boolean(a.button)) || a.createdAt.localeCompare(b.createdAt)).slice(0, limit);
  let sent = 0;
  for (const o of queued) {
    if (o.channel === 'EMAIL') {
      if (!smtp) continue; // stays QUEUED until a provider is configured
      if (!settings.notifications.email && o.userId) { await db().update('outbox', o.id, { status: 'SKIPPED', error: 'Email notifications are turned off in settings', updatedAt: nowIso() }); continue; }
      const to = o.to ?? (o.userId ? (await db().get<User>('users', o.userId))?.email : undefined);
      if (!to) { await db().update('outbox', o.id, { status: 'FAILED', error: 'No recipient address', updatedAt: nowIso() }); continue; }
      const late = Date.now() > (o.sendBefore ? Date.parse(o.sendBefore) : Date.parse(o.createdAt) + MAX_AGE);
      if (late || UNREACHABLE.test(to)) { await db().update('outbox', o.id, { status: 'SKIPPED', button: null, error: late ? 'Too old to send' : 'This address cannot receive email', updatedAt: nowIso() }); continue; }
      try {
        const { text, html } = renderEmail(
          { heading: o.subject, body: o.body, note: o.note, button: o.button ?? (o.link ? { label: 'Open', url: `${config.appUrl}${o.link}` } : null) },
          { name: settings.platformName, url: config.appUrl, support: UNREACHABLE.test(settings.support.email) ? undefined : settings.support.email },
        );
        const info = await smtp.sendMail({ from: process.env.MAIL_FROM, to, subject: `${o.subject} | ${settings.platformName}`, text, html, headers: /sendgrid/i.test(process.env.SMTP_HOST!) ? NO_TRACKING : undefined });
        // The private link is not kept once it is on its way.
        await db().update('outbox', o.id, { status: 'SENT', button: null, providerId: info.messageId, attempts: (o.attempts ?? 0) + 1, updatedAt: nowIso() });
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
