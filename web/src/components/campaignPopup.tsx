// Advertisement / campaign popup: the visitor-facing dialog and the host that decides whether to show one.
// Which campaign, how often and on which device are decided by the pure rules in shared/campaigns.ts.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { api } from '../lib/api';
import { autoCloseMs, isInternalLink, pickCampaign, recordShown, type DeviceKind, type KeyStore } from '@shared/campaigns';
import type { PublicCampaign } from '@shared/types';

export type PopupContent = Pick<PublicCampaign, 'name' | 'description' | 'imageUrl' | 'linkUrl' | 'openInNewTab' | 'clickTarget' | 'ctaText' | 'durationSeconds'>;

const ANIMATION_MS = 220;

/**
 * The popup itself. Closes on the X, Escape, a click on the overlay, after its duration (unless it is manual-close),
 * or when the visitor follows the link. In `preview` mode links always open in a new tab so the admin keeps their form.
 */
export function CampaignPopup({ campaign, onClose, preview = false }: { campaign: PopupContent; onClose: () => void; preview?: boolean }) {
  const nav = useNavigate();
  const [shown, setShown] = useState(false);
  const closing = useRef(false);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const ms = autoCloseMs(campaign);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    setShown(false);
    window.setTimeout(onClose, ANIMATION_MS);
  };

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    closeBtn.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    const timer = ms == null ? undefined : window.setTimeout(close, ms);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); if (timer) window.clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const follow = (e: MouseEvent) => {
    e.preventDefault();
    const url = campaign.linkUrl.trim();
    if (preview || campaign.openInNewTab) window.open(url, '_blank', 'noopener,noreferrer');
    else if (isInternalLink(url)) nav(url);
    else window.location.assign(url);
    close();
  };
  const imageLinks = campaign.clickTarget !== 'BUTTON';
  const showButton = Boolean(campaign.ctaText) && campaign.clickTarget !== 'IMAGE';
  const linkProps = { href: campaign.linkUrl, onClick: follow, ...(campaign.openInNewTab || preview ? { target: '_blank', rel: 'noopener noreferrer' } : {}) };
  const image = <img src={campaign.imageUrl} alt={campaign.name} className="mx-auto block h-auto max-h-[42vh] w-auto max-w-full object-contain sm:max-h-[55vh]" />;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-6" role="presentation">
      <div aria-hidden className={`absolute inset-0 bg-slate-950/50 transition-opacity duration-200 motion-reduce:transition-none ${shown ? 'opacity-100' : 'opacity-0'}`} onClick={close} />
      <div
        role="dialog" aria-modal="true" aria-labelledby="campaign-title"
        className={`relative flex max-h-[85vh] w-full max-w-[min(92vw,34rem)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl transition duration-200 ease-out motion-reduce:transition-none ${shown ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2 scale-95 opacity-0'}`}
      >
        <button ref={closeBtn} type="button" onClick={close} aria-label="Close advertisement" className="absolute top-2 right-2 z-10 rounded-full bg-white/90 p-1.5 text-slate-700 shadow ring-1 ring-slate-200 hover:bg-white hover:text-navy-900 focus-visible:outline-2 focus-visible:outline-brand-600">
          <X className="h-5 w-5" />
        </button>
        <div className="shrink-0 bg-slate-100">
          {imageLinks ? <a {...linkProps} aria-label={`${campaign.name}: open offer`} className="block">{image}</a> : image}
        </div>
        <div className="overflow-y-auto px-5 pt-4 pb-5 text-center">
          <h2 id="campaign-title" className="text-lg font-bold text-navy-900 sm:text-xl">{campaign.name}</h2>
          {campaign.description && <p className="mt-1 text-sm text-slate-600">{campaign.description}</p>}
          {showButton && <a {...linkProps} className="mt-4 inline-flex items-center justify-center rounded-lg bg-accent-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-accent-700">{campaign.ctaText}</a>}
        </div>
        {ms != null && (
          <div className="h-1 w-full bg-slate-100" aria-hidden>
            <div className="h-full bg-brand-600 ease-linear" style={{ width: shown ? '0%' : '100%', transitionProperty: 'width', transitionDuration: shown ? `${ms}ms` : '0ms' }} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Pages where an advertisement would get in the way of a task. */
const QUIET_PATHS = [/^\/checkout/, /^\/payment\//, /^\/login/, /^\/register/, /^\/forgot-password/, /^\/reset-password/, /^\/verify-email/];
export const isQuiet = (path: string) => QUIET_PATHS.some((re) => re.test(path));

function safeStore(get: () => Storage): KeyStore {
  // Private browsing or blocked storage must never break the page: fall back to "nothing remembered".
  return {
    getItem: (k) => { try { return get().getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { get().setItem(k, v); } catch { /* ignore */ } },
  };
}

/** One decision per page load, also across React StrictMode's double effects in development. */
let decided = false;

/** Mounted once in the storefront layout. Fetches live campaigns, picks at most one, waits for its delay, preloads the banner, then shows it. */
export function CampaignHost() {
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;
  const mounted = useRef(true);
  const [campaign, setCampaign] = useState<PublicCampaign | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (decided || isQuiet(pathname)) return;
    decided = true;
    (async () => {
      const list = await api.get<PublicCampaign[]>('/campaigns/active').catch(() => []);
      const device: DeviceKind = window.matchMedia('(max-width: 767px)').matches ? 'MOBILE' : 'DESKTOP';
      const store = { local: safeStore(() => window.localStorage), session: safeStore(() => window.sessionStorage) };
      const pick = pickCampaign(list, device, store, Date.now());
      if (!pick) return;
      await new Promise((r) => window.setTimeout(r, pick.delaySeconds * 1000));
      // Show only a banner that actually loads; a broken image is never shown.
      const ok = await new Promise<boolean>((resolve) => { const img = new Image(); img.onload = () => resolve(true); img.onerror = () => resolve(false); img.src = pick.imageUrl; });
      if (!ok || !mounted.current || isQuiet(path.current)) return;
      recordShown(pick, store, Date.now());
      setCampaign(pick);
    })();
  }, [pathname]);

  return campaign ? <CampaignPopup campaign={campaign} onClose={() => setCampaign(null)} /> : null;
}
