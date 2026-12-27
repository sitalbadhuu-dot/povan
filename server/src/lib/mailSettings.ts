// Which email service is used. What a super admin saves in System settings wins; otherwise the SMTP_* variables count.
// The key is stored encrypted and is never sent back to a browser, written to the audit log or printed.
import crypto from 'node:crypto';
import { config } from '../config';
import { db } from '../db';
import type { EmailServiceView } from '../../../shared/types';
import type { EmailServiceInput } from '../../../shared/schemas';
import { badRequest, nowIso } from './core';

export const EMAIL_DOC = 'email';
export interface StoredEmail { id: string; service: 'SENDGRID' | 'SMTP'; host: string; port: number; user: string; secret?: string; hint?: string; fromEmail: string; fromName: string; updatedAt: string; updatedBy: string }
export interface MailConfig { host: string; port: number; user?: string; pass?: string; from: string | { name: string; address: string } }

// The encryption key comes from JWT_SECRET, which lives outside the database: a copy of the database alone does not reveal the email key.
const cryptKey = () => Buffer.from(crypto.hkdfSync('sha256', config.jwtSecret!, 'byapari', 'email-service', 32));
function seal(text: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cryptKey(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), body].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}
/** Null when it cannot be read, which happens after JWT_SECRET was changed. */
function open(sealed: string): string | null {
  try {
    const [, iv, tag, body] = sealed.split('.').map((x) => Buffer.from(x, 'base64url'));
    const d = crypto.createDecipheriv('aes-256-gcm', cryptKey(), iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    return Buffer.concat([d.update(body), d.final()]).toString('utf8');
  } catch { return null; }
}

/** Port 2525 because many hosting companies, Akamai included, block 587. SendGrid offers the same encryption on both. */
const SENDGRID = { host: 'smtp.sendgrid.net', port: 2525, user: 'apikey' };

const stored = () => db().get<StoredEmail>('emailSettings', EMAIL_DOC);
const fromServer = (): MailConfig | null => (process.env.SMTP_HOST && process.env.MAIL_FROM
  ? { host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), user: process.env.SMTP_USER || undefined, pass: process.env.SMTP_PASS, from: process.env.MAIL_FROM } : null);

/** A key that is already in the server's own settings can be used without typing it again. */
const serverKey = () => (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS
  ? { host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), user: process.env.SMTP_USER, secret: seal(process.env.SMTP_PASS), hint: hintOf(process.env.SMTP_PASS) } : null);
/** The last letters of a long key help to tell keys apart. A short password gets none. */
const hintOf = (key: string) => (key.length >= 20 ? key.slice(-4) : undefined);

/** The email service to use now, or null when there is none. */
export async function mailConfig(): Promise<MailConfig | null> {
  const s = await stored();
  if (!s) return fromServer();
  const pass = s.secret ? open(s.secret) : undefined;
  if (pass === null) return null;
  const { host, port, user } = s.service === 'SENDGRID' ? SENDGRID : s;
  return { host, port, user: user || undefined, pass, from: { name: s.fromName, address: s.fromEmail } };
}
export const emailConnected = async () => Boolean(await mailConfig());

export async function emailView(): Promise<EmailServiceView> {
  const s = await stored();
  if (!s) {
    const k = serverKey(), other = k && !/sendgrid/i.test(k.host);
    return { source: fromServer() ? 'SERVER' : 'NONE', service: other ? 'SMTP' : 'SENDGRID', host: other ? k.host : '', port: other ? k.port : 587, user: other ? k.user : '', fromEmail: '', fromName: '', keySaved: Boolean(k), keyUnreadable: false, keyHint: k?.hint };
  }
  return {
    source: 'SAVED', service: s.service, host: s.host, port: s.port, user: s.user, fromEmail: s.fromEmail, fromName: s.fromName,
    keySaved: Boolean(s.secret), keyUnreadable: Boolean(s.secret) && open(s.secret!) === null, keyHint: s.hint, updatedAt: s.updatedAt,
  };
}

export async function saveEmail(input: EmailServiceInput, by: string) {
  const cur = (await stored()) ?? serverKey();
  const to = input.service === 'SENDGRID' ? SENDGRID : { host: input.host.toLowerCase(), port: input.port, user: input.user };
  let secret = cur?.secret, hint = cur?.hint;
  if (input.key) {
    secret = seal(input.key);
    hint = hintOf(input.key);
  } else if (cur?.secret && (cur.host !== to.host || cur.user !== to.user || (cur.port !== to.port && to !== SENDGRID))) {
    // A saved key is only ever sent to the server it was entered for.
    throw badRequest('Enter the key or password again: the email service has changed.');
  } else if (secret && open(secret) === null) throw badRequest('The saved key can no longer be read. Enter it again.');
  if (to.user && !secret) throw badRequest(input.service === 'SENDGRID' ? 'Enter the SendGrid API key.' : 'Enter the password.');
  await db().set('emailSettings', { id: EMAIL_DOC, service: input.service, ...to, ...(to.user ? { secret, hint } : {}), fromEmail: input.fromEmail, fromName: input.fromName, updatedAt: nowIso(), updatedBy: by } satisfies StoredEmail);
  return { keyChanged: Boolean(input.key) };
}
export const removeEmail = () => db().delete('emailSettings', EMAIL_DOC);
