# Construction Marketplace: data model and feature management

Phases 2 and 3 of [PHASE1_ARCHITECTURE_AND_PLAN.md](PHASE1_ARCHITECTURE_AND_PLAN.md).

- Types: `shared/construction.ts` (data model) and `shared/features.ts` (feature catalogue and rules).
- Collections: `server/src/db/store.ts`. **69 collections in total: 47 existing + 22 new.**

## 1. Storage conventions

- The store is a document store: a local JSON file (development and single-server hosting) or Cloud Firestore. "Tables" are collections of JSON documents with `id`, `createdAt` and `updatedAt`.
- **References** (the "foreign keys") are id fields such as `vendorId`, `requirementId` and `projectId`. The route that writes a record checks, inside its transaction, that each referenced record exists and belongs to the caller.
- **Indexes:** the local store filters in memory. In Firestore mode, composite indexes go in `firestore.indexes.json` as each phase adds queries.
- **Transactions:** every multi-record change runs in `db().transaction`.
- **Never overwritten:**
  - Financial records, commission snapshots, published agreement versions and agreement acceptances.
  - A correction is a new record: an adjustment, a replacement invoice (`supersedes`) or a new template version.
- **Privacy:** customer identity and the exact site address are kept in their own records (`privateSites`, the customer's user record). Vendor-facing responses are built from allow-listed fields only, as `vendorView()` already does for procurement.

## 2. New collections

| Collection | Record type | Purpose | Written from |
|---|---|---|---|
| `featureFlags` | `FeatureFlag` | One document per feature key. A missing document means the default (off). | Phase 3 (built) |
| `constructionProfiles` | `ConstructionProfile` | Construction side of a vendor: kinds, disciplines, contractor categories, capacity, equipment, coverage, fees, verification. | Phase 6–7 |
| `teamMembers` | `TeamMember` | People under a company account; `key` marks key professionals. | Phase 6 |
| `qualifications` | `Qualification` | Degrees, licences, council registrations, certificates, insurance; admin-reviewed. | Phase 6–7 |
| `portfolioProjects` | `PortfolioProject` | Previous projects with images. | Phase 6–7 |
| `privateSites` | `PrivateSite` | Exact site address, landmark, GPS, site contact. Served only after the contact reveal. | Phase 5, 8 |
| `engagements` | `Engagement` | From selected bid to active project: vendor confirmation, agreement, mutual acceptance, reveal. | Phase 8 |
| `constructionProjects` | `ConstructionProject` | Project dashboard record, stage and status. | Phase 9 |
| `projectMembers` | `ProjectMember` | Team builder and project-level access; key members need customer approval. | Phase 9 |
| `milestones` | `Milestone` | Standard stages and custom milestones with amounts. | Phase 9 |
| `progressReports` | `ProgressReport` | Work reports and progress photos. | Phase 9 |
| `siteInspections` | `SiteInspection` | Inspection requests and records. | Phase 9 |
| `materialDeliveries` | `MaterialDelivery` | Material delivery tracking on a project. | Phase 9 |
| `changeOrders` | `ChangeOrder` | Additional work and its approval. | Phase 9 |
| `defectReports` | `DefectReport` | Defects and their resolution. | Phase 9 |
| `constructionInvoices` | `ConstructionInvoice` | Quotation, material, labour, project, milestone, additional-work and commission invoices. Commission snapshot on each line. | Phase 10 |
| `constructionPayments` | `ConstructionPayment` | Payments counted only once a finance officer confirms them. | Phase 10 |
| `constructionCommissionRules` | `ConstructionCommissionRule` | Separate, versioned, future-only construction commission rules. | Phase 10 |
| `agreementTemplates` | `AgreementTemplate` | Versioned templates per audience; published versions are immutable. | Phase 10 |
| `agreementAcceptances` | `AgreementAcceptance` | Append-only acceptance proof: user, party, typed name, SHA-256 of the exact text, time, IP, device. | Phase 10 |
| `cmsBanners` | `CmsBanner` | Hero slides with desktop/mobile images, dates, order, draft and published state. | Phase 4 |
| `cmsSections` | `CmsSection` | Landing-page sections, order, visibility, featured items, draft and published state. | Phase 4 |

**Not a separate collection:** commission snapshots are stored on each invoice line (`ConstructionInvoiceLine.commission`), as shop commission snapshots are stored on order lines. Commission transaction history comes from those snapshots plus the shared ledger.

## 3. Existing collections extended (additive only)

| Collection | Change | When |
|---|---|---|
| `categories` | Optional `active` (missing = active), `vertical` (`SHOP` / `CONSTRUCTION`, missing = shop) and `imageFileId`. | Types added in Phase 2; used from Phase 5 |
| `requirements` | Optional `vertical: 'CONSTRUCTION'` and a `construction` object (`ConstructionRequirementDetails`). | Phase 5 |
| `bids` | Optional `construction` object (`ConstructionQuoteDetails`). Revisions use the existing `bidRevisions`. | Phase 7 |
| `settlements`, `ledgerEntries` | Optional `stream: 'SHOP' \| 'CONSTRUCTION'` (missing = shop). | Phase 11 |
| `settings` | New document `featureManagers` (`userIds` of admins allowed to change feature switches). | Phase 3 (built) |

Existing records need no migration: every new field is optional, and every missing value means the current behaviour.

## 4. Feature management (Phase 3, built)

### Catalogue

`shared/features.ts` lists the following, each with its dependencies and a "critical" flag for financial and contractual features:

- 1 control (emergency stop);
- the root module "Construction Marketplace";
- 19 further main modules;
- 21 individual features.

Every feature implicitly requires the root.

### Dependency examples

| Feature | Requires |
|---|---|
| Vendor bidding | Customer requirement posting, Anonymous bidding |
| Contact reveal | Vendor bidding, Project contracts (which require Legal agreements and Project management) |
| Vendor settlements | Construction commission, Construction invoicing |
| Project milestone tracking | Construction project management |
| Contractor bidding | Contractor registration, Vendor bidding |
| Project team builder | Engineering professionals, Construction project management |

"Anonymous bidding" protects customer identity. Switching it off **stops construction bidding**; it never makes identities visible.

### Effective state (server-side, `computeStatuses` and `accessFor`)

A feature is active when all of the following hold:
1. It is enabled.
2. It is inside its activation and deactivation dates (server clock).
3. Its visibility is not "Temporarily unavailable".
4. Every dependency is active.
5. The emergency stop is off.

For each user, the server then applies two checks:
- **Visibility:** everyone / signed in / approved vendors / selected roles / hidden from navigation.
- **Roles:** the user must hold an allowed audience. Audiences are Super Admin, Admin, Customer, or a construction business kind from a *verified* construction profile.

The same checks apply to the parent features. Admins always pass the visibility and role checks.

### API

| Method and path | Who | What |
|---|---|---|
| `GET /api/features` | Anyone | Effective state for the current visitor (navigation only). |
| `GET /api/admin/features` | Admins (`user:manage`) | Catalogue, stored settings, status, dependencies, dependents, `canManage`. |
| `POST /api/admin/features/:key/preview` | Admins | What a change would affect: dependents that stop, dependencies still off, live records, whether confirmation and a reason are needed. Saves nothing. |
| `PUT /api/admin/features/:key` | Feature managers | Saves enabled, visibility, roles, dates and config. `409 CONFIRMATION_REQUIRED` until `confirm: true` when dependents or live records are affected or the feature is critical. `422` without a reason (5+ characters) for critical switch-offs. |
| `POST /api/admin/features/emergency` | Feature managers | Emergency stop on (confirm and reason required) or off. |
| `GET /api/admin/features/history` | Admins | Feature changes from the audit log. |
| `GET` / `PUT /api/admin/features/managers` | Super Admin | Which Admin users may change feature switches. |

### Rules enforced

- **Who may change switches:** Super Admins (new permission `feature:manage`, not held by Admin) and admins a Super Admin adds as feature managers. Other admins can view only.
- **Guard:** `requireFeature(key, 'write' | 'read')` protects every construction endpoint (used from Phase 4).
  - `write`: blocked while the feature is off (409, or 401 / 403 for sign-in and role denials) with a plain-English message.
  - `read`: admins may still open history.
- **Switching off:**
  - Dependents are never switched off silently: their own setting is kept, and they show "Waiting – needs X".
  - No record is ever deleted.
- **Audit:** every change is logged with before and after values, the dependents affected, the live-record counts and the reason.
- **Emergency stop:**
  - It overrides every construction feature and keeps their stored settings, so resuming restores them.
  - It never touches shop or procurement routes (covered by a test).

## 5. Tests

`server/test/features.test.ts` has 13 tests covering:
- the catalogue's consistency and the default-off state;
- dependency blocking, dates and the emergency stop;
- visibility and role rules;
- the permission matrix (anonymous, customer, vendor, admin, feature manager, Super Admin);
- input validation;
- persistence and auditing;
- waiting dependencies;
- confirmation and reason for critical switch-offs;
- live-record impact (records kept);
- the server clock;
- the emergency stop, including the shop still working;
- the route guard: write/read modes, sign-in, roles.
