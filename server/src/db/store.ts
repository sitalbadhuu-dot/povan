// Storage abstraction. PostgreSQL is the database; an in-memory/JSON store serves quick unit tests, and Firestore is optional.
// The fields of each record are defined in shared/types.ts.

export const COLLECTIONS = [
  'users', 'organizations', 'organizationMembers', 'vendors', 'vendorDocuments', 'categories', 'brands',
  'products', 'reviews', 'carts', 'coupons', 'orders', 'payments', 'refunds', 'requirements',
  'requirementInvitations', 'requirementQuestions', 'requirementAmendments', 'bids', 'bidRevisions',
  'evaluations', 'evaluationScores', 'approvals', 'purchaseOrders', 'goodsReceipts', 'invoices',
  'notifications', 'outbox', 'auditLogs', 'settings', 'files', 'counters', 'idempotency', 'authTokens',
  'productQuestions', 'clarifications', 'tickets', 'campaigns',
  'commissionRules', 'ledgerEntries', 'deliveries', 'deliveryPartners', 'deliveryRates', 'codRemittances', 'settlements', 'vendorFinance', 'customerInvoices',
  // Construction marketplace (Phase 2+): feature control, profiles, engagements, projects, billing, agreements, landing-page content.
  'featureFlags', 'constructionProfiles', 'teamMembers', 'qualifications', 'portfolioProjects', 'privateSites', 'engagements',
  'constructionProjects', 'projectMembers', 'milestones', 'progressReports', 'siteInspections', 'materialDeliveries', 'changeOrders', 'defectReports',
  'constructionInvoices', 'constructionPayments', 'constructionCommissionRules', 'agreementTemplates', 'agreementAcceptances', 'cmsBanners', 'cmsSections',
  // Simple construction requirement-and-quotation marketplace.
  'constructionRequirements', 'constructionPrivate', 'constructionQuotes', 'constructionMessages', 'constructionAwards',
  // Homepage management and sponsored advertisements.
  'homeBanners', 'homeLayouts', 'promotions', 'promoPlacements', 'promoStats', 'promoSeen',
  // Unified accounts: dashboard choice and interests, recent activity, anonymous demand counters, bulk price negotiation.
  'userPreferences', 'userActivity', 'demandStats', 'bulkOffers',
  // Failed requests and jobs, one record per problem and day.
  'errorLogs',
] as const;
export type Collection = (typeof COLLECTIONS)[number];

export type WhereOp = '==' | '!=' | 'in' | 'array-contains' | '>=' | '<=' | '>' | '<';
export type Where = [field: string, op: WhereOp, value: unknown];

export interface ListOptions {
  where?: Where[];
  orderBy?: [field: string, dir: 'asc' | 'desc'];
  limit?: number;
}

export interface Tx {
  get<T>(col: Collection, id: string): Promise<T | null>;
  list<T>(col: Collection, opts?: ListOptions): Promise<T[]>;
  set<T extends { id: string }>(col: Collection, doc: T): void;
  update(col: Collection, id: string, patch: Record<string, unknown>): void;
  delete(col: Collection, id: string): void;
}

export interface Store {
  readonly kind: 'postgres' | 'local' | 'firebase';
  get<T>(col: Collection, id: string): Promise<T | null>;
  list<T>(col: Collection, opts?: ListOptions): Promise<T[]>;
  set<T extends { id: string }>(col: Collection, doc: T): Promise<T>;
  update<T>(col: Collection, id: string, patch: Partial<T> | Record<string, unknown>): Promise<T>;
  delete(col: Collection, id: string): Promise<void>;
  /** Reads then writes atomically. Writes are buffered and committed together at the end. */
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R>;
  count(col: Collection): Promise<number>;
  /** Fails when the database cannot be reached. Used by the health check. */
  ping?(): Promise<void>;
}

export function matches(doc: Record<string, unknown>, where: Where[] = []): boolean {
  return where.every(([field, op, value]) => {
    const v = field.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], doc);
    switch (op) {
      case '==': return v === value;
      case '!=': return v !== value;
      case 'in': return Array.isArray(value) && value.includes(v);
      case 'array-contains': return Array.isArray(v) && v.includes(value);
      case '>=': return (v as never) >= (value as never);
      case '<=': return (v as never) <= (value as never);
      case '>': return (v as never) > (value as never);
      case '<': return (v as never) < (value as never);
    }
  });
}

export function applyListOptions<T>(docs: T[], opts: ListOptions = {}): T[] {
  let out = docs.filter((d) => matches(d as Record<string, unknown>, opts.where));
  if (opts.orderBy) {
    const [f, dir] = opts.orderBy;
    out = out.sort((a, b) => {
      const av = (a as Record<string, never>)[f];
      const bv = (b as Record<string, never>)[f];
      return (av < bv ? -1 : av > bv ? 1 : 0) * (dir === 'asc' ? 1 : -1);
    });
  }
  if (opts.limit) out = out.slice(0, opts.limit);
  return out;
}
