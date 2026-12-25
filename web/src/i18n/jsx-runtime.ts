// React's element maker with one extra step: text inside real page elements (not components) is shown in the chosen language.
// Our components therefore always receive the English text, so comparisons and saved values are never affected.
import * as React from 'react/jsx-runtime';
import type { ElementType, Key, ReactNode } from 'react';
import { lang, tr } from './lang';

type Props = Record<string, unknown>;
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
/** Links come from a package that does not use this file, so their text is handled here like that of a page element. */
const LINK = Symbol.for('react.forward_ref');
const onPage = (type: unknown) => typeof type === 'string' || type === React.Fragment || (type as { $$typeof?: symbol } | null)?.$$typeof === LINK;
const plain = (c: unknown): c is string | number => typeof c === 'string' || typeof c === 'number';

function text(children: unknown): unknown {
  if (typeof children === 'string') return tr(children);
  if (!Array.isArray(children)) return children;
  const out: unknown[] = [];
  let run: (string | number)[] = [];
  const flush = () => {
    if (run.length > 1) {
      // "Show all ", 18, " categories" is one sentence, so it is looked up as one.
      const whole = run.join(''), hit = tr(whole);
      out.push(hit !== whole ? hit : run.map((x) => (typeof x === 'string' ? tr(x) : x)).join(''));
    } else if (run.length) out.push(typeof run[0] === 'string' ? tr(run[0]) : run[0]);
    run = [];
  };
  for (const c of children) {
    if (plain(c)) run.push(c);
    else if (c === null || c === undefined || typeof c === 'boolean') out.push(c);
    else { flush(); out.push(c); }
  }
  flush();
  return out;
}

export function inLanguage(type: ElementType | string, props: Props): Props {
  if (lang === 'en' || !onPage(type)) return props;
  if (props.translate === 'no') return props;
  let next = props;
  if (props.children !== undefined && type !== 'textarea' && type !== 'style') {
    // An option without a value is saved as its text, so the English text is kept as the value.
    if (type === 'option' && props.value === undefined) next = { ...next, value: Array.isArray(props.children) ? props.children.join('') : props.children };
    next = { ...next, children: text(props.children) };
  }
  for (const a of ATTRS) if (typeof props[a] === 'string') next = { ...next, [a]: tr(props[a] as string) };
  return next;
}

export const Fragment = React.Fragment;
export const jsx = (type: ElementType, props: Props, key?: Key): ReactNode => React.jsx(type, inLanguage(type, props), key);
export const jsxs = (type: ElementType, props: Props, key?: Key): ReactNode => {
  const p = inLanguage(type, props);
  return Array.isArray(p.children) ? React.jsxs(type, p, key) : React.jsx(type, p, key);
};
