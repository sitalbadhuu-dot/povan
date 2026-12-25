// Product photos: the gallery shoppers see, and the picker sellers use to add and order them.
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type TouchEvent } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Maximize2, X } from 'lucide-react';
import type { Product } from '@shared/types';
import { uploadFile } from '../lib/api';
import { ProductImage } from './product';
import { cx, useToast } from './ui';
import { nameOf } from '../i18n/lang';

export const MAX_PHOTOS = 10;
const round = 'grid h-11 w-11 place-items-center rounded-full bg-white text-navy-900 shadow-md transition hover:bg-brand-50';

/** Arrows, thumbnails, swipe, arrow keys, zoom under the mouse and a full-screen view. */
export function Gallery({ p }: { p: Product }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const full = useRef<HTMLDialogElement>(null);
  const startX = useRef<number | null>(null);
  const n = p.images.length;
  if (!n) return <ProductImage product={p} className="aspect-[5/4] w-full rounded-2xl" large />;

  const go = (to: number) => { setZoom(null); setI((to + n) % n); };
  const keys = (e: KeyboardEvent) => { if (n > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); go(i + (e.key === 'ArrowLeft' ? -1 : 1)); } };
  const swipe = {
    onTouchStart: (e: TouchEvent) => { startX.current = e.touches.length === 1 ? e.touches[0].clientX : null; },
    onTouchEnd: (e: TouchEvent) => { const dx = e.changedTouches[0].clientX - (startX.current ?? e.changedTouches[0].clientX); if (n > 1 && Math.abs(dx) > 45) go(i + (dx > 0 ? -1 : 1)); startX.current = null; },
  };
  const follow = (e: MouseEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); };
  const arrows = n > 1 && (
    <>
      <button type="button" aria-label="Previous photo" onClick={() => go(i - 1)} className={cx(round, 'absolute top-1/2 left-3 -translate-y-1/2')}><ChevronLeft className="h-5 w-5" /></button>
      <button type="button" aria-label="Next photo" onClick={() => go(i + 1)} className={cx(round, 'absolute top-1/2 right-3 -translate-y-1/2')}><ChevronRight className="h-5 w-5" /></button>
    </>
  );
  const count = n > 1 && <span aria-live="polite" className="num absolute bottom-3 left-3 rounded-full bg-navy-950/70 px-3 py-1 text-sm font-medium text-white">{i + 1} / {n}</span>;
  return (
    <div role="group" aria-label={`Photos of ${nameOf(p)}`} onKeyDown={keys}>
      <div className="relative" {...swipe}>
        <button type="button" aria-label="Open photo full screen" onClick={() => full.current?.showModal()} onMouseMove={follow} onMouseLeave={() => setZoom(null)} className="block w-full cursor-zoom-in overflow-hidden rounded-2xl bg-white">
          <img src={p.images[i]} alt={`${nameOf(p)}, photo ${i + 1} of ${n}`} className="aspect-[5/4] w-full object-contain" style={zoom ? { transform: 'scale(1.8)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} />
        </button>
        {arrows}{count}
        <span aria-hidden className="pointer-events-none absolute right-3 bottom-3 grid h-9 w-9 place-items-center rounded-full bg-navy-950/70 text-white"><Maximize2 className="h-4 w-4" /></span>
      </div>
      {n > 1 && (
        <div className="mt-3 flex gap-2.5 overflow-x-auto p-0.5">
          {p.images.map((src, k) => <button type="button" key={src} onClick={() => go(k)} aria-label={`Show photo ${k + 1}`} aria-current={k === i} className={cx('h-[68px] w-[85px] shrink-0 overflow-hidden rounded-[10px] ring-2 transition', k === i ? 'ring-brand-600' : 'opacity-75 ring-transparent hover:opacity-100')}><img src={src} alt="" loading="lazy" className="h-full w-full object-cover" /></button>)}
        </div>
      )}
      {/* A native dialog keeps the focus inside and closes with Esc. */}
      <dialog ref={full} aria-label={`${nameOf(p)}, full screen photo`} className="m-0 h-full max-h-none w-full max-w-none bg-navy-950/95 p-0 backdrop:bg-navy-950/60">
        <div className="relative grid h-full place-items-center" {...swipe}>
          <img src={p.images[i]} alt={`${nameOf(p)}, photo ${i + 1} of ${n}`} className="max-h-dvh max-w-full object-contain p-2 sm:p-14" />
          {arrows}{count}
          <button type="button" aria-label="Close full screen" onClick={() => full.current?.close()} className={cx(round, 'absolute top-3 right-3')}><X className="h-5 w-5" /></button>
        </div>
      </dialog>
    </div>
  );
}

/** Add several photos at once, put them in order and remove them. The first one is the main photo. */
export function PhotoPicker({ images, onChange, onBusy }: { images: string[]; onChange: (update: (now: string[]) => string[]) => void; onBusy: (busy: boolean) => void }) {
  const toast = useToast();
  const [left, setLeft] = useState(0);
  // Photos that finish after the form was closed must not land in the next product that is opened.
  const open = useRef(true);
  useEffect(() => { open.current = true; return () => { open.current = false; onBusy(false); }; }, []);
  const add = async (files: File[]) => {
    const free = MAX_PHOTOS - images.length;
    if (files.length > free) toast(`A product can have ${MAX_PHOTOS} photos. Only the first ${free} will be added.`, 'error');
    const list = files.slice(0, free);
    onBusy(true);
    for (const [k, file] of list.entries()) {
      if (!open.current) return;
      setLeft(list.length - k);
      // One bad file must not lose the others.
      try { const up = await uploadFile(file, 'PUBLIC'); if (open.current) onChange((now) => [...now, `/api/files/${up.id}`]); } catch (e) { toast(`${file.name}: ${(e as Error).message}`, 'error'); }
    }
    setLeft(0);
    if (open.current) onBusy(false);
  };
  const move = (from: number, to: number) => onChange((now) => { const next = [...now]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
  const small = 'grid h-8 w-8 place-items-center rounded-full bg-white text-navy-900 shadow-sm hover:bg-brand-50 disabled:opacity-40';
  return (
    <div>
      <span className="label">Photos ({images.length} of {MAX_PHOTOS})</span>
      <p className="mb-2 text-sm text-muted">Show the product from a few sides. The first photo is the one shoppers see in the list.</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {images.map((src, k) => (
          <li key={src} className={cx('relative aspect-[5/4] overflow-hidden rounded-xl border bg-white', k === 0 && 'ring-2 ring-brand-600')}>
            <img src={src} alt={`Photo ${k + 1}`} className="h-full w-full object-cover" />
            {k === 0 && <span className="absolute top-1.5 left-1.5 rounded-[7px] bg-brand-600 px-2 py-0.5 text-[13px] font-semibold text-white">Main photo</span>}
            <button type="button" aria-label={`Remove photo ${k + 1}`} title="Remove" className={cx(small, 'absolute top-1.5 right-1.5')} onClick={() => onChange((now) => now.filter((x) => x !== src))}><X className="h-4 w-4" /></button>
            {images.length > 1 && <span className="absolute right-1.5 bottom-1.5 flex gap-1.5">
              <button type="button" aria-label={`Move photo ${k + 1} earlier`} title="Move earlier" disabled={k === 0} className={small} onClick={() => move(k, k - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" aria-label={`Move photo ${k + 1} later`} title="Move later" disabled={k === images.length - 1} className={small} onClick={() => move(k, k + 1)}><ChevronRight className="h-4 w-4" /></button>
            </span>}
          </li>
        ))}
        {images.length < MAX_PHOTOS && (
          <li><label className={cx('flex aspect-[5/4] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 text-center text-sm font-medium text-muted focus-within:border-brand-600', left ? 'cursor-wait' : 'cursor-pointer hover:border-brand-600 hover:text-brand-700')}>
            {left ? <Loader2 className="h-6 w-6 animate-spin" /> : <ImagePlus className="h-6 w-6" />}{left ? `Uploading, ${left} left` : 'Add photos'}
            <input type="file" multiple disabled={left > 0} accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void add(files); }} />
          </label></li>
        )}
      </ul>
    </div>
  );
}
