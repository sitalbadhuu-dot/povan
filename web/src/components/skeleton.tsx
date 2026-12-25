// Placeholders in the shape of what is loading, so a page keeps its place instead of blinking and jumping.
import { Suspense, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { CatchCrash } from './errors';
import { cx } from './ui';

const Bone = ({ className, dark }: { className?: string; dark?: boolean }) => <div className={cx('bone', dark && 'bone-dark', className)} />;
const times = (n: number, make: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => make(i));
/** Text lines of uneven width, the last one short. */
const Lines = ({ n = 3 }: { n?: number }) => <div className="space-y-2.5">{times(n, (i) => <Bone key={i} className={cx('h-4', i === n - 1 ? 'w-3/5' : i % 2 ? 'w-11/12' : 'w-full')} />)}</div>;
const Title = () => <div className="mb-6"><Bone className="h-9 w-64 max-w-[70%]" /><Bone className="mt-3 h-4 w-96 max-w-[90%]" /></div>;

const Table = ({ rows }: { rows: number }) => (
  <div>
    <div className="flex gap-6 border-b-2 px-3 py-3">{times(4, (i) => <Bone key={i} className={cx('h-3.5 flex-1', i > 1 && 'max-sm:hidden')} />)}</div>
    {times(rows, (r) => <div key={r} className="flex items-center gap-6 border-b px-3 py-4 last:border-b-0">{times(4, (i) => <div key={i} className={cx('flex-1', i > 1 && 'max-sm:hidden')}><Bone className={cx('h-4', ['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'][(i + r) % 4])} /></div>)}</div>)}
  </div>
);
const List = ({ rows }: { rows: number }) => <div className="divide-y">{times(rows, (r) => <div key={r} className="flex items-center gap-4 py-3.5"><Bone className="h-11 w-11 shrink-0 !rounded-xl" /><div className="flex-1 space-y-2"><Bone className={cx('h-4', r % 2 ? 'w-2/5' : 'w-3/5')} /><Bone className="h-3.5 w-4/5" /></div><Bone className="h-6 w-16 shrink-0" /></div>)}</div>;
const Rows = ({ rows }: { rows: number }) => <div className="space-y-4">{times(rows, (r) => <div key={r} className="card p-5"><div className="mb-4 flex justify-between gap-6"><Bone className="h-5 w-2/5" /><Bone className="h-6 w-20" /></div><Lines n={2} /></div>)}</div>;
const Cards = ({ rows }: { rows: number }) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{times(rows, (i) => <div key={i} className="card p-5"><Bone className="mb-4 h-6 w-3/5" /><Lines /><Bone className="mt-5 h-9 w-28" /></div>)}</div>;
const Stats = () => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{times(4, (i) => <div key={i} className="card flex items-start gap-3 p-4"><Bone className="h-9 w-9 shrink-0" /><div className="flex-1 space-y-2.5"><Bone className="h-3.5 w-3/5" /><Bone className="h-6 w-4/5" /></div></div>)}</div>;
const Form = () => <div className="card p-5"><Bone className="mb-6 h-7 w-48" /><div className="grid gap-5 md:grid-cols-2">{times(6, (i) => <div key={i}><Bone className="mb-2 h-3.5 w-24" /><Bone className="h-[46px]" /></div>)}</div><Bone className="mt-6 h-[46px] w-36" /></div>;
const TableCard = ({ rows }: { rows: number }) => <div className="card p-5"><Table rows={rows} /></div>;
const Product = () => <div><Bone className="aspect-[4/3.2] !rounded-[14px]" /><Bone className="mt-3.5 h-5 w-11/12" /><Bone className="mt-2 h-4 w-1/2" /><Bone className="mt-3 h-6 w-2/5" /></div>;
const Products = ({ rows, className }: { rows: number; className?: string }) => <div className={cx('grid grid-cols-2 gap-x-[22px] gap-y-[34px]', className ?? 'md:grid-cols-3')}>{times(rows, (i) => <Product key={i} />)}</div>;

const SHAPES = {
  // Parts of a page
  table: (n = 6) => <Table rows={n} />,
  tableCard: (n = 6) => <TableCard rows={n} />,
  list: (n = 4) => <List rows={n} />,
  listCard: (n = 5) => <div className="card px-5 py-2"><List rows={n} /></div>,
  rows: (n = 3) => <Rows rows={n} />,
  cards: (n = 6) => <Cards rows={n} />,
  lines: (n = 5) => <Lines n={n} />,
  products: (n = 6, className?: string) => <Products rows={n} className={className} />,
  stats: () => <div className="space-y-6"><Stats /><TableCard rows={4} /></div>,
  form: () => <Form />,
  // Whole pages, heading included
  page: () => <><Title /><TableCard rows={6} /></>,
  statsPage: () => <><Title /><div className="space-y-6"><Stats /><TableCard rows={4} /></div></>,
  formPage: () => <><Title /><div className="max-w-5xl space-y-6"><Form /><Form /></div></>,
  detail: () => <><Title /><div className="grid gap-6 lg:grid-cols-[1fr_340px]"><div className="space-y-6"><TableCard rows={3} /><div className="card p-5"><Lines n={4} /></div></div><div className="card h-fit p-5"><Bone className="mb-5 h-6 w-1/2" /><Lines n={6} /></div></div></>,
  shop: () => <div className="wrap pt-5 pb-16"><Bone className="mb-5 h-4 w-40" /><div className="mb-6 flex items-end justify-between gap-4"><div><Bone className="h-11 w-72 max-w-[55vw]" /><Bone className="mt-2.5 h-4 w-24" /></div><Bone className="h-[46px] w-32 sm:w-48" /></div><div className="grid gap-x-11 lg:grid-cols-[236px_minmax(0,1fr)]"><div className="hidden space-y-4 lg:block"><Bone className="h-6 w-28" />{times(9, (i) => <Bone key={i} className={cx('h-4', i % 3 ? 'w-3/4' : 'w-1/2')} />)}</div><Products rows={9} /></div></div>,
  product: () => <div className="wrap py-8"><Bone className="mb-5 h-4 w-72 max-w-full" /><div className="grid gap-8 lg:grid-cols-2"><div><Bone className="aspect-[5/4] !rounded-2xl" /><div className="mt-3 flex gap-2">{times(3, (i) => <Bone key={i} className="h-[68px] w-[85px]" />)}</div></div><div><Bone className="h-6 w-28" /><Bone className="mt-3 h-11 w-11/12" /><Bone className="mt-4 h-4 w-32" /><Bone className="mt-6 h-10 w-48" /><div className="mt-7"><Lines n={4} /></div><div className="mt-7 flex gap-3"><Bone className="h-[54px] w-24" /><Bone className="h-[54px] w-36" /><Bone className="h-[54px] w-32 max-sm:hidden" /></div></div></div></div>,
  store: () => <><div className="bg-navy-900 text-white"><div className="wrap py-10"><Bone dark className="h-6 w-32" /><Bone dark className="mt-3 h-11 w-80 max-w-full" /><Bone dark className="mt-4 h-4 w-[520px] max-w-full" /><Bone dark className="mt-5 h-4 w-72 max-w-full" /></div></div><div className="wrap py-8"><Products rows={8} className="md:grid-cols-3 lg:grid-cols-4" /></div></>,
  home: () => <><div className="hero"><div className="wrap hero-text min-w-0 min-[1101px]:grid min-[1101px]:grid-cols-[1.1fr_1fr] min-[1101px]:items-center min-[1101px]:gap-12"><div><Bone dark className="h-[clamp(36px,4.4vw,60px)] w-11/12" /><Bone dark className="mt-3 h-[clamp(36px,4.4vw,60px)] w-3/4" /><Bone dark className="mt-6 h-5 w-96 max-w-full" /><Bone dark className="mt-2.5 h-5 w-72 max-w-full" /><div className="mt-7 flex gap-3"><Bone dark className="h-[54px] w-40" /><Bone dark className="h-[54px] w-40" /></div></div><div className="mt-9 max-md:hidden min-[1101px]:mt-0"><Bone dark className="mb-3 h-9 w-40 !rounded-full" /><ul className="hero-top">{times(3, (i) => <li key={i} className="bone bone-dark !rounded-[14px]" />)}</ul></div></div></div><div className="wrap flex md:hidden justify-center gap-9 pt-4">{times(3, (i) => <Bone key={i} className="h-4 w-24" />)}</div><div className="wrap flex max-md:hidden justify-between gap-8 py-5">{times(4, (i) => <Bone key={i} className={cx('h-4 w-48', i > 1 && 'max-md:hidden')} />)}</div><div className="wrap py-10"><Bone className="mb-6 h-8 w-64" /><Products rows={8} className="md:grid-cols-3 lg:grid-cols-4" /></div></>,
} satisfies Record<string, (n?: number, className?: string) => ReactNode>;

// One skeleton often hands over to the next (page code, then its data). Only the first one of such a row fades in.
let onScreen = 0, lastGone = -Infinity;

/** What is loading, drawn as grey shapes. `n` is the number of rows or cards. */
export function Skeleton({ as = 'table', n, className }: { as?: keyof typeof SHAPES; n?: number; className?: string }) {
  const shape: (n?: number, className?: string) => ReactNode = SHAPES[as];
  const [start] = useState(() => ({ follows: onScreen > 0 || performance.now() - lastGone < 300, style: { '--shine': `${-Math.round(performance.now() % 1600)}ms` } as CSSProperties }));
  useLayoutEffect(() => { onScreen++; return () => { onScreen--; lastGone = performance.now(); }; }, []);
  return <div role="status" className={start.follows ? undefined : 'skeleton'} style={start.style}><span className="sr-only">Loading…</span><div aria-hidden>{shape(n, className)}</div></div>;
}

const BOARDS = /^\/(account|admin|finance|notifications|org|procurement|purchase-orders|reports|support|vendor)(\/|$)/;

/** The best guess for a page whose code is still on its way. */
export function PageSkeleton() {
  const { pathname } = useLocation();
  if (pathname === '/') return <Skeleton as="home" />;
  if (pathname === '/shop') return <Skeleton as="shop" />;
  if (pathname.startsWith('/product/')) return <Skeleton as="product" />;
  if (pathname.startsWith('/store/')) return <Skeleton as="store" />;
  if (BOARDS.test(pathname)) return <Skeleton as="page" />;
  return <div className="wrap py-8"><Skeleton as="page" /></div>;
}

/** The page inside a layout. The header and menu stay while it loads; the key shows the new page's skeleton at once. */
export function PageOutlet() {
  const { pathname } = useLocation();
  return <CatchCrash key={pathname} panel={BOARDS.test(pathname)}><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></CatchCrash>;
}

const OPEN_TO_ALL = /^\/(|wishlist|how-it-works|about|help|terms|privacy|returns)$/;

/** The whole window, until it is known who is visiting. Without a saved sign-in, most pages turn into the sign-in page. */
export function FrameSkeleton() {
  const { pathname } = useLocation();
  if (!localStorage.getItem('ph_token') && !OPEN_TO_ALL.test(pathname)) return <div className="door"><div className="hero-scene" aria-hidden /></div>;
  return (
    <div className="min-h-screen">
      <div className="site-top"><div className="wrap flex h-16 items-center gap-4 md:h-[72px]"><div className="bone bone-dark h-9 w-36" /><div className="bone bone-dark mx-auto hidden h-[46px] w-full max-w-[520px] md:block" /><div className="bone bone-dark ml-auto h-9 w-28 md:ml-0" /></div><div className="px-4 pb-3.5 md:hidden"><div className="bone bone-dark h-[46px]" /></div></div>
      {BOARDS.test(pathname)
        ? <div className="mx-auto flex w-full max-w-[1400px]"><div className="hidden h-[calc(100dvh-var(--bar))] w-[272px] shrink-0 space-y-5 border-r p-5 lg:block"><Bone className="h-11" />{times(9, (i) => <Bone key={i} className={cx('h-5', i % 2 ? 'w-3/5' : 'w-4/5')} />)}</div><div className="min-w-0 flex-1 px-4 pt-6 sm:px-6 lg:px-8 xl:px-10"><PageSkeleton /></div></div>
        : <PageSkeleton />}
    </div>
  );
}
