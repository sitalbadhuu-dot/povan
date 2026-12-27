// How a record is laid out in PostgreSQL. tables.ts describes every table with these building blocks:
//   text() int() money() dec() bool() time() day() oneOf([...]) texts()   one column
//   ref('users')                                                          a column with a foreign key
//   group({...})      an object inside the record: its fields become columns with the object's name in front
//   rows('t', {...})  a list of objects: a table of its own, one row each, in order
//   ids('t', ...)     a list of links to other records: a table of its own with foreign keys
//   keyed('t', ...)   an object with fixed keys: a table of its own, one row per key
//   json()            only for data that has no fixed shape
// TypeScript compares them with the record's type: a field without a column, a missing choice in oneOf() or a column that
// cannot be empty for an optional field does not compile.
import type { Collection } from './store';

type Sql = 'text' | 'integer' | 'bigint' | 'numeric' | 'numeric(18,2)' | 'boolean' | 'timestamptz' | 'date' | 'text[]' | 'jsonb';
/** What an empty column becomes when it is read: nothing, null, or the '' some forms use for "not set". */
type Empty = 'missing' | 'null' | 'blank';

/** V is what the field must be able to hold. */
export interface Field<V> { readonly holds?: (v: V) => void }
/** Every field of T, each with a column that can hold all of its values. `id` is always there. */
export type Fields<T> = { [K in keyof T as K extends 'id' ? never : K]-?: Field<T[K]> };

export class Column<V> implements Field<V> {
  declare readonly holds?: (v: V) => void;
  nullable = false;
  empty: Empty = 'missing';
  name?: string;
  isUnique = false;
  isIndexed = false;
  references?: { table: Collection; cascade: boolean };
  choices?: readonly string[];
  min?: number;
  constructor(readonly sql: Sql) {}
  private with<W = V>(p: Partial<Column<unknown>>) { return Object.assign(Object.create(Column.prototype), this, p) as Column<W>; }
  /** May be missing. */
  opt() { return this.with<V | undefined>({ nullable: true }); }
  /** May be missing or null, and is read as null. */
  orNull() { return this.with<V | null | undefined>({ nullable: true, empty: 'null' }); }
  /** '' means "not set": saved as NULL and read as ''. */
  orBlank() { return this.with<V | ''>({ nullable: true, empty: 'blank' }); }
  as(name: string) { return this.with({ name }); }
  index() { return this.with({ isIndexed: true }); }
  unique() { return this.with({ isUnique: true }); }
  atLeast(min: number) { return this.with({ min }); }
  linked(table: Collection, cascade: boolean) { return this.with<V>({ references: { table, cascade }, isIndexed: true }); }
  limited(choices: readonly string[]) { return this.with<V>({ choices }); }
}
export const text = () => new Column<string>('text');
export const int = () => new Column<number>('integer');
export const big = () => new Column<number>('bigint');
/** Rupees and paisa. */
export const money = () => new Column<number>('numeric(18,2)');
/** Exact, with any number of decimals: quantities, percentages, weights, scores. */
export const dec = () => new Column<number>('numeric');
export const bool = () => new Column<boolean>('boolean');
/** A moment, written as an ISO-8601 string in the code. */
export const time = () => new Column<string>('timestamptz');
/** A calendar day without a time, such as 2026-12-26. */
export const day = () => new Column<string>('date');
export const oneOf = <const C extends readonly string[]>(choices: C) => new Column<C[number]>('text').limited(choices);
/** A short list of plain words. Links to other records use ids(). */
export const texts = () => new Column<string[]>('text[]');
export const someOf = <const C extends readonly string[]>(choices: C) => new Column<C[number][]>('text[]').limited(choices);
export const json = <V>() => new Column<V>('jsonb');
/** A link to a record in another table. `cascade`: this row goes when that record is deleted. */
export const ref = (table: Collection, cascade = false) => new Column<string>('text').linked(table, cascade);
/** Who did something: an account id, or a word such as "system". Kept as history, so it is not a foreign key. */
export const actor = () => new Column<string>('text');

type AnyFields = Record<string, Field<never>>;
export class Group<V> implements Field<V> {
  declare readonly holds?: (v: V) => void;
  constructor(readonly fields: AnyFields, readonly nullable = false) {}
  opt() { return new Group<V | null | undefined>(this.fields, true); }
}
export const group = <T>(fields: RowFields<T>) => new Group<T>(fields as AnyFields);

export class Rows<V> implements Field<V> {
  declare readonly holds?: (v: V) => void;
  constructor(readonly table: string, readonly fields: AnyFields, readonly style: 'objects' | 'values' | 'keyed', readonly nullable = false, readonly flag?: string) {}
  /** May be missing. An empty list is then read as missing too, unless `flag` names a column that remembers the difference. */
  opt(flag?: string) { return new Rows<V | undefined>(this.table, this.fields, this.style, true, flag); }
}
export const rows = <T>(table: string, fields: RowFields<T>) => new Rows<T[]>(table, fields as AnyFields, 'objects');
/** Like Fields, for objects inside a record: an id of their own is an ordinary column. */
export type RowFields<T> = { [K in keyof T]-?: Field<T[K]> };
export const ids = (table: string, column: string, to: Collection) => new Rows<string[]>(table, { [column]: ref(to) } as AnyFields, 'values');
export const values = (table: string, column: string) => new Rows<string[]>(table, { [column]: text() } as AnyFields, 'values');
export const keyed = <K extends string, T>(table: string, column: string, keys: readonly K[], fields: Fields<T>) =>
  new Rows<{ [P in K]?: T | null }>(table, { [column]: oneOf(keys), ...fields } as AnyFields, 'keyed');

/** Worked out from other fields when read (see `load`), so there is nothing to store. */
export class Derived<V> implements Field<V> { declare readonly holds?: (v: V) => void }
export const derived = <V>() => new Derived<V>();

export interface TableOptions {
  /** Name of the column that child tables use to point here. Default: the table's name in singular plus _id. */
  key?: string;
  /** The record has the same id as the record it belongs to. */
  idRef?: Collection;
  /** Several columns that must be unique together. */
  unique?: string[][];
  /**
   * For a link whose kind is in another field (a payment can be for an order or an invoice): a column the database fills
   * in itself when `when` is true, with a foreign key.
   */
  links?: Record<string, { from: string; when: string; to: Collection }>;
  /** Anything else, as SQL. */
  constraints?: string[];
  /** Changes a record just before it is saved and just after it is read. */
  save?: (doc: Record<string, any>) => void;
  load?: (doc: Record<string, any>) => void;
}
export interface TableDef extends TableOptions { name: string; fields: AnyFields }
export const table = <T>(name: string, fields: Fields<T>, options: TableOptions = {}): TableDef => ({ name, fields: fields as AnyFields, ...options });

export const snake = (s: string) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
