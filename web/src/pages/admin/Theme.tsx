// Site theme (super admin only). Choosing a theme shows it on this screen first; saving shows it to every visitor.
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction } from '../../lib/hooks';
import { showTheme, useAuth } from '../../lib/auth';
import { Badge, Button, cx, Empty, ErrorBox, PageHeader, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { THEME_IDS, THEMES, type ThemeId } from '@shared/theme';

export default function SiteTheme() {
  const { user, config, setTheme } = useAuth();
  const [pick, setPick] = useState<ThemeId | null>(null);
  const act = useAction();
  const toast = useToast();
  const live = config?.theme;
  // Leaving without saving puts the live theme back.
  useEffect(() => { if (live) showTheme(pick ?? live); return () => { if (live) showTheme(live); }; }, [pick, live]);
  if (!user?.roles.includes('SUPER_ADMIN')) return <Empty title="Only a super admin can change the site theme" />;
  if (!live) return <Skeleton as="page" />;
  const chosen = pick ?? live;
  const save = async () => {
    const r = await act.run(() => api.put<{ theme: ThemeId }>('/admin/theme', { theme: chosen }));
    if (r) { setTheme(r.theme); setPick(null); toast(`${THEMES[r.theme].label} is now the theme for everyone`); }
  };
  return (
    <div className="max-w-5xl">
      <PageHeader title="Site theme" subtitle="One theme for the whole site. Pick one to see it on this screen, then save it for everyone." />
      <fieldset className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <legend className="sr-only">Theme</legend>
        {THEME_IDS.map((id) => {
          const t = THEMES[id];
          return (
            <label key={id} className={cx('card block overflow-hidden has-focus-visible:outline-3 has-focus-visible:outline-brand-600', chosen === id && '!border-navy-900 ring-2 ring-navy-900')}>
              <input type="radio" name="theme" className="sr-only" checked={chosen === id} onChange={() => setPick(id)} />
              <span className="block h-36 bg-size-[auto_100%] bg-position-[57%_100%]" style={{ backgroundImage: `url(/img/hero-${id}.svg)` }} />
              <span className="flex items-start gap-3 p-4">
                <span aria-hidden className="mt-0.5 h-8 w-8 shrink-0 rounded-full ring-1 ring-black/15 ring-inset" style={{ background: `linear-gradient(135deg, ${t.main} 0 58%, ${t.accent} 58%)` }} />
                <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b className="font-head text-xl leading-tight text-navy-900">{t.label}</b>{live === id ? <Badge color="green">Live now</Badge> : chosen === id ? <Badge color="amber">Preview</Badge> : null}</span><span className="text-sm text-muted">{t.hint}</span></span>
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="mt-6 space-y-3">
        <ErrorBox message={act.error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="red" size="lg" busy={act.busy} disabled={chosen === live} onClick={save}><CheckCircle2 className="h-5 w-5" />Use {THEMES[chosen].label} for everyone</Button>
          {chosen !== live && <Button variant="secondary" size="lg" onClick={() => setPick(null)}>Cancel</Button>}
        </div>
        <p className="text-sm text-muted">Visitors see a new theme when they next open or return to the site. Each change is written to the audit log.</p>
      </div>
    </div>
  );
}
