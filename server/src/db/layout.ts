// Turns the table descriptions in tables.ts into what the store needs: the SQL that creates the tables, the SELECT that reads
// a record together with its lists, and the conversion between a record and its rows.
import { round2 } from '../../../shared/calc';
import { Column, Derived, Group, Rows, snake, type TableDef } from './columns';
import { COLLECTIONS, type Collection } from './store';
import { TABLES } from './tables';

type Doc = Record<string, unknown>;
interface Col { name: string; path: string; c: Column<unknown> }
type Part =
  | { kind: 'column'; key: string; col: Col; at: number }
  | { kind: 'group'; key: string; nullable: boolean; parts: Part[] }
  | { kind: 'rows'; key: string; list: List; at: number }
  | { kind: 'derived'; key: string };
/** One table: its own columns and the tables that hold its lists. */
interface Sheet { name: string; key: string[]; parts: Part[]; cols: Col[]; lists: List[]; size: number; groups: { name: string; required: string[] }[] }
interface List extends Sheet { parentKey: string[]; parent: string; style: Rows<unknown>['style']; nullable: boolean; flag?: { name: string; at: number } }
export interface Layout extends Sheet { collection: Collection; def: TableDef; byPath: Map<string, Col>; listByPath: Map<string, List> }

const q = (name: string) => `"${name}"`;
const singular = (name: string) => name.replace(/ies$/, 'y').replace(/s$/, '');

function sheet(name: string, key: string[], fields: TableDef['fields'], at0: number, childKey: string[]): Sheet {
  const s: Sheet = { name, key, parts: [], cols: [], lists: [], size: at0, groups: [] };
  const walk = (of: TableDef['fields'], prefix: string, path: string, parts: Part[], inNullable: boolean) => {
    for (const [k, f] of Object.entries(of)) {
      if (f instanceof Column) {
        const col: Col = { name: prefix + (f.name ?? snake(k)), path: path + k, c: inNullable && !f.nullable ? f.opt() : f };
        s.cols.push(col);
        parts.push({ kind: 'column', key: k, col, at: s.size++ });
      } else if (f instanceof Group) {
        const part: Part = { kind: 'group', key: k, nullable: f.nullable, parts: [] };
        parts.push(part);
        if (f.nullable) s.groups.push({ name: prefix + snake(k), required: Object.entries(f.fields).filter(([, x]) => x instanceof Column && !x.nullable).map(([n, x]) => `${prefix + snake(k)}_${(x as Column<unknown>).name ?? snake(n)}`) });
        walk(f.fields, `${prefix + snake(k)}_`, `${path + k}.`, part.parts, inNullable || f.nullable);
      } else if (f instanceof Rows) {
        const list: List = {
          ...sheet(f.table, [...childKey, 'position'], f.fields, 0, [...childKey, `${singular(f.table).split('_').at(-1)}_position`]),
          parent: name, parentKey: key, style: f.style, nullable: f.nullable, flag: f.flag ? { name: f.flag, at: 0 } : undefined,
        };
        s.lists.push(list);
        parts.push({ kind: 'rows', key: k, list, at: s.size++ });
        if (list.flag) list.flag.at = s.size++;
      } else if (f instanceof Derived) parts.push({ kind: 'derived', key: k });
      else throw new Error(`${name}.${path + k} has no column`);
    }
  };
  walk(fields, '', '', s.parts, false);
  return s;
}

export const LAYOUTS = Object.fromEntries(COLLECTIONS.map((c) => {
  const def = TABLES[c];
  const s = sheet(def.name, ['id'], def.fields, 1, [def.key ?? `${singular(def.name)}_id`]);
  const listByPath = new Map<string, List>();
  const find = (parts: Part[], path: string) => { for (const p of parts) { if (p.kind === 'rows') listByPath.set(path + p.key, p.list); if (p.kind === 'group') find(p.parts, `${path + p.key}.`); } };
  find(s.parts, '');
  return [c, { ...s, collection: c, def, byPath: new Map(s.cols.map((x) => [x.path, x])), listByPath } satisfies Layout];
})) as unknown as Record<Collection, Layout>;

// ───────────────────────── Creating the tables ─────────────────────────
const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;
const short = (name: string) => { if (name.length > 63) throw new Error(`${name} is longer than PostgreSQL allows; shorten the table or column name`); return q(name); };

/** The SQL for every table, link and index. New migrations are written by comparing the database with this. */
export function schemaSql() {
  const tables: string[] = [], links: string[] = [], indexes: string[] = [];
  const link = (table: string, column: string, to: string, more = ' DEFERRABLE INITIALLY DEFERRED') => links.push(`ALTER TABLE ${q(table)} ADD CONSTRAINT ${short(`${table}_${column}_fkey`)} FOREIGN KEY (${q(column)}) REFERENCES ${q(to)} (id)${more};`);
  const add = (s: Sheet, head: string[], tail: string[]) => {
    const lines = [...head];
    for (const { name, c } of s.cols) {
      lines.push(`${q(name)} ${c.sql}${c.nullable ? '' : ' NOT NULL'}`);
      if (c.choices) tail.push(`CONSTRAINT ${short(`${s.name}_${name}_check`)} CHECK (${c.sql === 'text[]' ? `${q(name)} <@ ARRAY[${c.choices.map(lit).join(', ')}]::text[]` : `${q(name)} IN (${c.choices.map(lit).join(', ')})`})`);
      if (c.min !== undefined) tail.push(`CONSTRAINT ${short(`${s.name}_${name}_check`)} CHECK (${q(name)} >= ${c.min})`);
      if (c.isUnique) tail.push(`CONSTRAINT ${short(`${s.name}_${name}_key`)} UNIQUE (${q(name)})`);
      if (c.references) link(s.name, name, TABLES[c.references.table].name, `${c.references.cascade ? ' ON DELETE CASCADE' : ''} DEFERRABLE INITIALLY DEFERRED`);
      if (c.isIndexed && !c.isUnique) indexes.push(`CREATE INDEX ${short(`${s.name}_${name}_idx`)} ON ${q(s.name)} ${c.sql === 'text[]' ? 'USING gin ' : ''}(${q(name)});`);
    }
    for (const l of s.lists) if (l.flag) lines.push(`${q(l.flag.name)} boolean NOT NULL`);
    for (const g of s.groups) if (g.required.length > 1) tail.push(`CONSTRAINT ${short(`${s.name}_${g.name}_complete`)} CHECK (num_nonnulls(${g.required.map(q).join(', ')}) IN (0, ${g.required.length}))`);
    return lines;
  };
  const create = (name: string, lines: string[]) => tables.push(`CREATE TABLE ${q(name)} (\n  ${lines.join(',\n  ')}\n);`);
  const child = (l: List) => {
    const tail = [`PRIMARY KEY (${l.key.map(q).join(', ')})`, `CONSTRAINT ${short(`${l.name}_parent_fkey`)} FOREIGN KEY (${l.key.slice(0, -1).map(q).join(', ')}) REFERENCES ${q(l.parent)} (${l.parentKey.map(q).join(', ')}) ON DELETE CASCADE`];
    const lines = add(l, l.key.map((k) => `${q(k)} ${k.endsWith('position') ? 'integer' : 'text'} NOT NULL`), tail);
    create(l.name, [...lines, ...tail]);
    l.lists.forEach(child);
  };
  for (const c of COLLECTIONS) {
    const l = LAYOUTS[c], tail: string[] = ['PRIMARY KEY (id)'];
    const lines = add(l, ['id text NOT NULL', 'seq bigint GENERATED ALWAYS AS IDENTITY'], tail);
    for (const [k, x] of Object.entries(l.def.links ?? {})) {
      const name = snake(k);
      lines.push(`${q(name)} text GENERATED ALWAYS AS (CASE WHEN ${x.when} THEN ${q(l.byPath.get(x.from)!.name)} END) STORED`);
      link(l.name, name, TABLES[x.to].name);
      indexes.push(`CREATE INDEX ${short(`${l.name}_${name}_idx`)} ON ${q(l.name)} (${q(name)});`);
    }
    if (l.def.idRef) link(l.name, 'id', TABLES[l.def.idRef].name);
    for (const u of l.def.unique ?? []) { const names = u.map((p) => l.byPath.get(p)!.name); tail.push(`CONSTRAINT ${short(`${l.name}_${names.join('_')}_key`)} UNIQUE (${names.map(q).join(', ')})`); }
    tail.push(...(l.def.constraints ?? []));
    create(l.name, [...lines, ...tail]);
    l.lists.forEach(child);
  }
  return [...tables, ...links, ...indexes].join('\n\n');
}

// ───────────────────────── Reading ─────────────────────────
function listSql(l: List, parentAlias: string, parentKey: string[], depth: number): string {
  const a = `l${depth}`;
  const on = l.key.slice(0, -1).map((k, i) => `${a}.${q(k)} = ${parentAlias}.${q(parentKey[i])}`).join(' AND ');
  return `(SELECT json_agg(json_build_array(${columnsSql(l, a, depth)}) ORDER BY ${a}.position) FROM ${q(l.name)} ${a} WHERE ${on})`;
}
/** The values of one row, in the order `decode` expects. */
function columnsSql(s: Sheet, alias: string, depth: number) {
  const out: string[] = [];
  const walk = (parts: Part[]) => {
    for (const p of parts) {
      if (p.kind === 'column') out.push(`${alias}.${q(p.col.name)}`);
      else if (p.kind === 'group') walk(p.parts);
      else if (p.kind === 'rows') { out.push(listSql(p.list, alias, s.key, depth + 1)); if (p.list.flag) out.push(`${alias}.${q(p.list.flag.name)}`); }
    }
  };
  walk(s.parts);
  return out.join(', ');
}
const selects = new Map<Collection, string>();
export const selectSql = (c: Collection) => {
  if (!selects.has(c)) selects.set(c, `SELECT t.id, ${columnsSql(LAYOUTS[c], 't', 0)} FROM ${q(LAYOUTS[c].name)} t`);
  return selects.get(c)!;
};

const isoTime = (v: unknown) => (v instanceof Date ? v : new Date(v as string)).toISOString();
function decodeParts(parts: Part[], row: unknown[]): { doc: Doc; any: boolean } {
  const doc: Doc = {};
  let any = false;
  for (const p of parts) {
    if (p.kind === 'column') {
      const v = row[p.at], { sql, empty } = p.col.c;
      if (v === null || v === undefined) { if (empty !== 'missing') doc[p.key] = empty === 'null' ? null : ''; continue; }
      any = true;
      doc[p.key] = sql === 'timestamptz' ? isoTime(v) : v;
    } else if (p.kind === 'group') {
      const g = decodeParts(p.parts, row);
      if (g.any || !p.nullable) doc[p.key] = g.doc;
      any ||= g.any;
    } else if (p.kind === 'rows') {
      const { list } = p, items = (row[p.at] as unknown[][] | null) ?? [];
      if (!items.length && list.nullable && !(list.flag && row[list.flag.at])) continue;
      any ||= items.length > 0;
      doc[p.key] = decodeList(list, items);
    }
  }
  return { doc, any };
}
function decodeList(l: List, items: unknown[][]) {
  if (l.style === 'values') return items.map((r) => r[0]);
  const docs = items.map((r) => decodeParts(l.parts, r).doc);
  if (l.style === 'objects') return docs;
  const key = l.parts[0].key;
  return Object.fromEntries(docs.map(({ [key]: k, ...rest }) => [k, rest]));
}
export function decode(c: Collection, row: unknown[]) {
  const l = LAYOUTS[c], doc: Doc = { id: row[0], ...decodeParts(l.parts, row).doc };
  l.def.load?.(doc);
  return doc;
}

// ───────────────────────── Writing ─────────────────────────
/** PostgreSQL refuses NUL characters and broken emoji halves, so they are cleaned instead of failing the request. */
const clean = (s: string) => (s.replaceAll('\0', '') as string & { toWellFormed(): string }).toWellFormed();
export const toJson = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'string' ? clean(x) : x));

/** A value as its column stores it. */
export function encodeValue(where: string, c: Column<unknown>, v: unknown): unknown {
  if (v === undefined || v === null) return null;
  const wrong = () => new TypeError(`${where} cannot hold this ${Array.isArray(v) ? 'list' : typeof v}`);
  if (c.sql === 'jsonb') return toJson(v);
  if (c.sql === 'text[]') { if (!Array.isArray(v)) throw wrong(); return v.map((x) => clean(String(x))); }
  if (c.sql === 'boolean') { if (typeof v !== 'boolean') throw wrong(); return v; }
  if (c.sql === 'text' || c.sql === 'timestamptz' || c.sql === 'date') {
    if (typeof v !== 'string') throw wrong();
    // An empty date, link or choice means "not set".
    if (v === '' && (c.sql !== 'text' || c.references || c.choices || c.isUnique || c.empty === 'blank')) return null;
    if (c.sql === 'timestamptz') { const d = new Date(v); if (Number.isNaN(d.getTime())) throw wrong(); return d.toISOString(); }
    return clean(v);
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) throw wrong();
  return c.sql === 'numeric(18,2)' ? round2(v) : v;
}

export interface Write { cols: string[]; values: unknown[]; lists: { list: List; items: Doc[] }[] }
function encodeParts(where: string, parts: Part[], doc: Doc, partial: boolean, out: Write) {
  const known = new Set(parts.map((p) => p.key));
  for (const k of Object.keys(doc)) if (!known.has(k) && doc[k] !== undefined && !(k === 'id' && !where.includes('.'))) throw new Error(`${where} has no column for "${k}". Add it to db/tables.ts and write a migration.`);
  for (const p of parts) {
    if (p.kind === 'derived' || (partial && !(p.key in doc))) continue;
    const v = doc[p.key];
    if (p.kind === 'column') { out.cols.push(p.col.name); out.values.push(encodeValue(`${where}.${p.key}`, p.col.c, v)); }
    else if (p.kind === 'group') encodeParts(`${where}.${p.key}`, p.parts, (v ?? {}) as Doc, false, out);
    else {
      if (p.list.flag) { out.cols.push(p.list.flag.name); out.values.push(v !== undefined && v !== null); }
      out.lists.push({ list: p.list, items: toItems(p.list, v) });
    }
  }
}
function toItems(l: List, v: unknown): Doc[] {
  if (v === undefined || v === null) return [];
  const key = l.parts[0].key;
  if (l.style === 'values') return (v as unknown[]).map((x) => ({ [key]: x }));
  if (l.style === 'keyed') return Object.entries(v as Doc).filter(([, x]) => x).map(([k, x]) => ({ [key]: k, ...(x as Doc) }));
  return v as Doc[];
}
/** `partial`: only the fields that are in the patch. A field set to undefined is emptied. */
export function encode(c: Collection, given: Doc, partial = false): Write {
  const l = LAYOUTS[c], out: Write = { cols: [], values: [], lists: [] }, doc = { ...given };
  l.def.save?.(doc);
  encodeParts(c, l.parts, doc, partial, out);
  return out;
}

export interface Statement { text: string; values: unknown[] }
const MAX_PARAMS = 30_000;
/** Statements that put a record's lists in place. `fresh`: the record is new, so there are no earlier rows to remove. */
export function listStatements(id: string, lists: Write['lists'], fresh: boolean): Statement[] {
  const out: Statement[] = [];
  const insert = (l: List, rows: { key: unknown[]; doc: Doc }[]) => {
    if (!rows.length) return;
    const encoded = rows.map(({ key, doc }, i) => { const w: Write = { cols: [], values: [], lists: [] }; encodeParts(`${l.name}.${i}`, l.parts, doc, false, w); return { key, w }; });
    const cols = [...l.key, ...encoded[0].w.cols], per = Math.max(1, Math.floor(MAX_PARAMS / cols.length));
    for (let i = 0; i < encoded.length; i += per) {
      const values: unknown[] = [];
      const tuples = encoded.slice(i, i + per).map(({ key, w }) => `(${[...key, ...w.values].map((v) => `$${values.push(v)}`).join(', ')})`);
      out.push({ text: `INSERT INTO ${q(l.name)} (${cols.map(q).join(', ')}) VALUES ${tuples.join(', ')}`, values });
    }
    l.lists.forEach((sub, n) => insert(sub, encoded.flatMap(({ key, w }) => w.lists[n].items.map((doc, i) => ({ key: [...key, i], doc })))));
  };
  for (const { list, items } of lists) {
    if (!fresh) out.push({ text: `DELETE FROM ${q(list.name)} WHERE ${q(list.key[0])} = $1`, values: [id] });
    insert(list, items.map((doc, i) => ({ key: [id, i], doc })));
  }
  return out;
}
