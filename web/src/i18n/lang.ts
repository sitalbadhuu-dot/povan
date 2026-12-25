// The language of the site. The code and everything saved stay in English; text turns into Nepali when it reaches the screen (see jsx-runtime.ts).
export type Lang = 'en' | 'ne';
const KEY = 'by_lang';

export let lang: Lang = 'en';
let exact = new Map<string, string>();
/** Texts with changing parts, such as "Show all {0} categories", grouped by their longest fixed word so that only a few are tried. */
let patterns = new Map<string, { re: RegExp; ne: string; fixed: number }[]>();
let seen = new Map<string, string>();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsOf = (s: string) => s.match(/[A-Za-z]{2,}/g) ?? [];

/** Loads the Nepali texts and switches to them. Called once before the first paint, and by the language buttons. */
export async function setLang(next: Lang) {
  if (next === 'ne' && !exact.size) {
    const all = (await import('./ne.json')).default as Record<string, string>;
    for (const [en, ne] of Object.entries(all)) {
      if (!/\{\d\}/.test(en)) { exact.set(en, ne); continue; }
      const word = wordsOf(en.replace(/\{\d\}/g, ' ')).sort((a, b) => b.length - a.length)[0];
      if (!word) continue;
      const re = new RegExp(`^${en.split(/(\{\d\})/).map((x) => (/^\{\d\}$/.test(x) ? '(.*?)' : escape(x))).join('')}$`, 's');
      patterns.set(word, [...(patterns.get(word) ?? []), { re, ne, fixed: en.replace(/\{\d\}/g, '').length }]);
    }
  }
  lang = next;
  seen = new Map();
  document.documentElement.lang = next;
  try { localStorage.setItem(KEY, next); } catch { /* private window: the choice lasts until the page closes */ }
}
export const savedLang = (): Lang => { try { return localStorage.getItem(KEY) === 'ne' ? 'ne' : 'en'; } catch { return 'en'; } };

/** One text in the chosen language. Text without a translation, such as a person's name, comes back unchanged. */
export function tr(text: string): string {
  if (lang === 'en') return text;
  const known = seen.get(text);
  if (known !== undefined) return known;
  const core = text.replace(/\s+/g, ' ').trim();
  let out = text;
  if (/[A-Za-z]{2}/.test(core) && core.length < 600) {
    const hit = exact.get(core) ?? fill(core);
    if (hit !== undefined) out = text.match(/^\s*/)![0] + hit + text.match(/\s*$/)![0];
    out = out.replace(/\bNPR (?=[\d-])/g, 'रु ');
  }
  if (seen.size > 5000) seen = new Map();
  seen.set(text, out);
  return out;
}
/** English endings and verbs that change with the number ("3 item" + "s") have no place in a Nepali sentence. */
const ENDING = /^(s|es|y|ies|is|are|has|have)$/;
function fill(core: string): string | undefined {
  // Several can fit; the one with the most fixed letters is the closest.
  const fits = [...new Set(wordsOf(core))].flatMap((word) => patterns.get(word) ?? []).filter((p) => p.re.test(core)).sort((a, b) => b.fixed - a.fixed);
  const m = fits[0]?.re.exec(core);
  return m ? fits[0].ne.replace(/\{(\d)\}/g, (_, i) => { const part = m[Number(i) + 1] ?? ''; return ENDING.test(part) ? '' : tr(part); }) : undefined;
}

/** A product's name and description in the chosen language. The seller may leave the Nepali ones empty. */
export const nameOf = (p: { name: string; nameNe?: string }) => (lang === 'ne' && p.nameNe) || p.name;
export const aboutOf = (p: { description: string; descriptionNe?: string }) => (lang === 'ne' && p.descriptionNe) || p.description;
