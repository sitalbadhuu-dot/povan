// Collects the texts the pages can show, in the same form as web/src/i18n looks them up: {0} stands for a changing part.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { label } from '../../web/src/lib/format';

const root = path.resolve(import.meta.dirname, '../..');
const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${dir}/${f.name}`] : []));
const ATTRS = new Set(['placeholder', 'title', 'label', 'hint', 'alt', 'aria-label', 'text', 'subtitle', 'message', 'confirmLabel', 'description', 'heading', 'empty', 'note', 'caption', 'action', 'cta', 'sub']);
const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();
const fixed = (s: string) => s.replace(/\{\d\}/g, '');
/** The text between tags as React sees it: line breaks and the spaces around them are dropped. */
const jsxText = (s: string) => { const l = s.split('\n'); return l.map((x, i) => { let y = x.replace(/\t/g, ' '); if (i > 0) y = y.trimStart(); if (i < l.length - 1) y = y.trimEnd(); return y; }).filter(Boolean).join(' '); };
const isSentence = (s: string) => /^[A-Z“"0-9{(][^=;<>]*$/.test(s) && /[a-z]{2}/.test(fixed(s)) && !/^[A-Z][a-z]+[A-Z]|https?:|\bvar\(|_|^\{\d\}[^ ]*$/.test(s) && (/ /.test(s) || /^[A-Z][a-z]+[.!?…]?$/.test(s));
const isStyle = (s: string) => /(^|\s)(sm|md|lg|xl|hover|flex|grid|text-|bg-|border|rounded|px-|py-|mt-|mb-|h-\d|w-\d)/.test(s) && !/[.?!]$/.test(s) && /-\d|-\[|:/.test(s);

export function pageTexts(dirs = ['web/src', 'shared']): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of dirs.flatMap(files)) {
    if (/i18n|shared\/(theme|nepalPlaces)/.test(file)) continue;
    const add = (raw: string) => { const s = squeeze(raw); if (/^\((prefers|min|max)-|^Bearer |^NPR \{0\}$/.test(s)) return; if (/[A-Za-z]{2}/.test(fixed(s)) && !found.has(s)) found.set(s, file); };
    const template = (n: ts.TemplateExpression) => n.head.text + n.templateSpans.map((x, i) => `{${i}}${x.literal.text}`).join('');
    const hasJsx = (n: ts.Node): boolean => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) || Boolean(ts.forEachChild(n, (c) => hasJsx(c) || undefined));
    const children = (list: readonly ts.JsxChild[]) => {
      let run = '', n = 0;
      const flush = () => { if (n < 10) add(run); run = ''; n = 0; };
      for (const c of list) {
        if (ts.isJsxText(c)) run += jsxText(c.text);
        else if (ts.isJsxExpression(c)) {
          if (!c.expression) continue;
          if (ts.isStringLiteral(c.expression)) run += c.expression.text;
          else if (hasJsx(c.expression)) flush();
          else run += `{${n++}}`;
        } else flush();
      }
      flush();
    };
    const visit = (n: ts.Node): void => {
      if (ts.isJsxElement(n) || ts.isJsxFragment(n)) children(n.children);
      if (ts.isImportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n)) return;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
        const p = n.parent;
        if (ts.isJsxAttribute(p)) { if (ATTRS.has(p.name.getText())) add(n.text); }
        else if (/^[A-Z]{3,}(_[A-Z]+)*$/.test(n.text) && file.startsWith('shared/')) add(label(n.text));
        else if (isSentence(squeeze(n.text)) && !isStyle(n.text)) add(n.text);
      } else if (ts.isTemplateExpression(n) && n.templateSpans.length < 10) {
        const s = squeeze(template(n));
        if (/[A-Za-z]{3}/.test(fixed(s)) && / /.test(s) && !isStyle(s) && /^[A-Z{(“]/.test(s) && !/^\{0\} \{1\}$|=|https?:|calc|\/\{|px|_/.test(s)) add(s);
      }
      ts.forEachChild(n, visit);
    };
    visit(ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  }
  return found;
}
