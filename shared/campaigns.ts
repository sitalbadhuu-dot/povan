// Advertisement / campaign popup rules shared by the API (validation, status) and the storefront (who sees what, when).
// Pure functions only, so the server test suite can check every duration, frequency and device rule.
import { z } from 'zod';
import { CAMPAIGN_CLICK_TARGETS, CAMPAIGN_DEVICES, CAMPAIGN_FREQUENCIES, type Campaign, type CampaignStatus, type PublicCampaign } from './types';

export const DURATION_PRESETS = [5, 10, 15, 20] as const;
export const MIN_DURATION = 3;
export const MAX_DURATION = 300;
export const MAX_DELAY = 120;
/** Banner images: PNG, JPEG or WEBP up to this size. */
export const CAMPAIGN_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const CAMPAIGN_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Allowed destinations: an internal path ("/shop?onSale=1") or an absolute http(s) URL. Nothing else (no javascript:, data:, //host). */
export function isSafeCampaignLink(v: string) {
  const s = v.trim();
  if (/^\/(?![/\\])/.test(s)) return !/[\s<>"]/.test(s);
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}
export const isInternalLink = (v: string) => /^\/(?![/\\])/.test(v.trim());

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
const optionalDate = z.union([isoDate, z.literal('')]).optional().transform((v) => v || undefined);

export const campaignSchema = z.object({
  name: z.string().trim().min(2, 'Enter a campaign title').max(120),
  description: z.string().trim().max(300).optional().transform((v) => v || undefined),
  imageFileId: z.string().trim().min(1, 'Upload a banner image').max(60),
  linkUrl: z.string().trim().min(1, 'Enter a destination link').max(500).refine(isSafeCampaignLink, 'Use an https:// address or an internal path starting with /'),
  openInNewTab: z.boolean().default(false),
  clickTarget: z.enum(CAMPAIGN_CLICK_TARGETS).default('IMAGE_AND_BUTTON'),
  ctaText: z.string().trim().max(40).optional().transform((v) => v || undefined),
  enabled: z.boolean().default(false),
  durationSeconds: z.union([z.null(), z.coerce.number().int().min(MIN_DURATION, `At least ${MIN_DURATION} seconds`).max(MAX_DURATION, `At most ${MAX_DURATION} seconds`)]),
  frequency: z.enum(CAMPAIGN_FREQUENCIES),
  delaySeconds: z.coerce.number().int().min(0).max(MAX_DELAY, `At most ${MAX_DELAY} seconds`).default(0),
  startAt: optionalDate,
  endAt: optionalDate,
  devices: z.enum(CAMPAIGN_DEVICES).default('ALL'),
  priority: z.coerce.number().int().min(1).max(100).default(10),
}).superRefine((c, ctx) => {
  if (c.startAt && c.endAt && Date.parse(c.endAt) <= Date.parse(c.startAt)) ctx.addIssue({ code: 'custom', path: ['endAt'], message: 'The end must be after the start' });
  if (c.clickTarget === 'BUTTON' && !c.ctaText) ctx.addIssue({ code: 'custom', path: ['ctaText'], message: 'Add button text, or let the image open the link' });
});
export type CampaignInput = z.infer<typeof campaignSchema>;

export function campaignStatus(c: Pick<Campaign, 'enabled' | 'startAt' | 'endAt'>, nowMs: number): CampaignStatus {
  if (c.endAt && Date.parse(c.endAt) <= nowMs) return 'EXPIRED';
  if (!c.enabled) return 'INACTIVE';
  if (c.startAt && Date.parse(c.startAt) > nowMs) return 'SCHEDULED';
  return 'ACTIVE';
}

/** Milliseconds before the popup closes itself, or null when it waits for the visitor. */
export const autoCloseMs = (c: Pick<Campaign, 'durationSeconds'>) => (c.durationSeconds == null ? null : c.durationSeconds * 1000);

export type DeviceKind = 'DESKTOP' | 'MOBILE';
export const deviceMatches = (c: Pick<Campaign, 'devices'>, d: DeviceKind) => c.devices === 'ALL' || c.devices === d;

/** Minimal storage interface (window.localStorage / sessionStorage in the browser, a Map in tests). */
export interface KeyStore { getItem(k: string): string | null; setItem(k: string, v: string): void }
const key = (id: string) => `byapari.campaign.${id}`;
const localDay = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** May this visitor see the campaign again under its frequency rule? ("Every visit" = every time the site is opened or reloaded.) */
export function frequencyAllows(c: Pick<PublicCampaign, 'id' | 'frequency'>, store: { local: KeyStore; session: KeyStore }, nowMs: number) {
  switch (c.frequency) {
    case 'EVERY_VISIT': return true;
    case 'ONCE_PER_SESSION': return !store.session.getItem(key(c.id));
    case 'ONCE_PER_DAY': return store.local.getItem(`${key(c.id)}.day`) !== localDay(nowMs);
    case 'ONCE_PER_VISITOR': return !store.local.getItem(`${key(c.id)}.seen`);
  }
}

/** Records that the popup was shown, so the frequency rule holds on the next page load. */
export function recordShown(c: Pick<PublicCampaign, 'id' | 'frequency'>, store: { local: KeyStore; session: KeyStore }, nowMs: number) {
  if (c.frequency === 'ONCE_PER_SESSION') store.session.setItem(key(c.id), '1');
  if (c.frequency === 'ONCE_PER_DAY') store.local.setItem(`${key(c.id)}.day`, localDay(nowMs));
  if (c.frequency === 'ONCE_PER_VISITOR') store.local.setItem(`${key(c.id)}.seen`, '1');
}

/** The one campaign to show on this page load: highest priority (then most recently updated) that fits the device and frequency. */
export function pickCampaign(list: PublicCampaign[], device: DeviceKind, store: { local: KeyStore; session: KeyStore }, nowMs: number) {
  return [...list]
    .sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt))
    .find((c) => deviceMatches(c, device) && frequencyAllows(c, store, nowMs)) ?? null;
}
