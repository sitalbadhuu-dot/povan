# Construction Marketplace: Phase 1 architecture analysis and implementation plan

Status: **proposal, awaiting the owner's approval**. No code has been changed for this module yet.
Based on commit `7d39169` (v0.01, 81/81 tests passing).

---

## 1. What already exists and can be reused

Byapari already has most of the engines the construction marketplace needs. The plan is to **add a construction "vertical" on top of them**, not to build a second application.

| Construction need | Existing piece | Reuse decision |
|---|---|---|
| Accounts, sign-in, sessions, lockout | `server/src/auth/auth.ts`, `routes/auth.ts` | Reuse unchanged. |
| Vendors, verification, documents, staff | `routes/vendors.ts`, `Vendor`, `VendorDocument`, seller staff | Reuse. Every construction business (supplier, engineer, firm, contractor, labour team) **is a Vendor**, with an extra *construction profile*. |
| Material listings, catalog, cart, checkout | `routes/catalog.ts`, `routes/shop.ts` | Reuse. Construction materials are ordinary products in construction categories. |
| Requirements, sealed bids, revisions, evaluation, approvals, audit | `routes/requirements.ts`, `bids.ts`, `evaluation.ts`, `procurementAccess.ts` | Reuse the engine, with a `vertical: 'CONSTRUCTION'` flag and extra construction fields. All the fairness rules (server-clock deadlines, sealed bids, admins cannot alter bids) carry over for free. |
| Buyer anonymity towards vendors | `vendorView()` already strips owner, organization, invitations | Reuse and close the gaps listed in section 3. |
| Files: upload, sniffing, private scopes | `routes/files.ts`, `StoredFile.scope` | Reuse; add a `PROJECT` scope. |
| Ledger, commission snapshots, settlements, payout approval, verified payout references | `lib/finance.ts`, `lib/ledger.ts`, `shared/finance.ts`, `routes/finance.ts` | Reuse the ledger and settlement workflow; add a **separate construction commission rule set** and a `stream` field so construction money never mixes with shop commission settings. |
| PDFs and exports | `lib/pdf.ts`, `lib/exporter.ts` | Reuse; add construction document layouts. |
| Banners with schedule, device, priority | `routes/campaigns.ts`, `shared/campaigns.ts` | Reuse the scheduling and validation rules for construction hero slides. |
| Notifications, email outbox, audit log | `lib/services.ts` | Reuse unchanged. |
| Tickets and disputes | `routes/tickets.ts` | Reuse; link tickets to construction projects. |
| Permissions | `shared/roles.ts` + `requirePerm` | Extend with a few permissions (section 4). |

### Gaps that must be built

1. **Feature flags.** None exist today; everything is always on.
2. **Construction profiles.** The Vendor model has no professional, team, qualification or contractor data.
3. **Category activation and vertical.** `Category` has no `active` flag and no `vertical`.
4. **A contact-reveal workflow.** Today an award immediately creates a PO that shows `buyerName`; construction needs mutual confirmation and an agreement first.
5. **Project management.** There are no projects, milestones, progress reports, change orders, inspections or defects.
6. **Agreements.** There are no templates, versions or acceptance records.
7. **Landing-page content management.** There are no sections, ordering, draft/preview or publish.
8. **Construction quotation breakdown.** Today's `Bid` has prices, warranty, delivery and proposals, but no material/labour/equipment split, milestone schedule or exclusions.

---

## 2. Target architecture

```
                 ┌─────────────────────── web (React) ────────────────────────┐
                 │  /construction (landing, CMS-driven)                        │
                 │  /construction/requirements/new  /hire  /contractors        │
                 │  /construction/projects/:id   (customer, vendor, team)      │
                 │  /vendor/construction/*  (profile, team, quotes, projects)  │
                 │  /admin/construction/*   (features, CMS, verification,      │
                 │                           commission, agreements, dashboard)│
                 │  useFeatures() ← GET /api/features  (nav only, never auth)  │
                 └───────────────────────────────┬────────────────────────────┘
                                                 │ /api/construction/…
┌────────────────────────────────── server ─────▼──────────────────────────────┐
│ requireFeature('construction.bidding') → requirePerm → parse → transaction   │
│                                                                              │
│ routes/construction/                                                         │
│   features.ts      flags, dependencies, schedule, kill switch, audit         │
│   cms.ts           banners, sections, draft → preview → publish             │
│   profiles.ts      construction profiles, team members, qualifications       │
│   requirements.ts  construction fields over the existing requirement engine  │
│   quotes.ts        construction quotation breakdown over existing bids       │
│   engagement.ts    select → vendor confirms → agreement → reveal → project   │
│   projects.ts      milestones, reports, photos, inspections, change orders,  │
│                    defects, deliveries, team builder, completion             │
│   billing.ts       construction invoices, payments, commission snapshots     │
│   agreements.ts    templates, versions, acceptances, PDFs                    │
│   admin.ts         construction dashboard, reports, exports                  │
│                                                                              │
│ lib/features.ts  lib/constructionFinance.ts  lib/agreements.ts  (+ pdf.ts)   │
│ shared/construction.ts  shared/features.ts  (types, zod, pure maths)         │
└───────────────────────────── existing store (47 → ~70 collections) ──────────┘
```

**Rules that stay unchanged:**
- The server is the only authority.
- Money is computed on the server only.
- Shop and procurement stay separate; construction is a vertical of procurement plus the catalog.
- Admins cannot alter bids.
- The UI is English only.
- Existing endpoints keep their behaviour.

### Feature flags (Part 15)

- **`shared/features.ts`** is the single catalogue. Each feature has a key, a label, its parent and dependencies, whether it is critical (financial or contractual), and default roles.
  - Example keys: `construction`, `construction.materials`, `construction.materialBidding`, `construction.contractors`, `construction.contactReveal`, …
  - The catalogue also holds the pure function `effectiveState(flags, now, user)`, which accounts for dependencies, activation/deactivation dates, visibility mode, roles and the global kill switch.
- **`featureFlags` collection.** One document per key: enabled, visibility, roles, `activateAt`, `deactivateAt`, config, `updatedBy`. The defaults are seeded by migration with **everything off**, so the live shop is unchanged until an admin turns a feature on.
- **`requireFeature(key, mode)` middleware.**
  - `mode: 'write'` blocks new submissions when the feature is off (409 "This feature is currently unavailable").
  - `mode: 'read'` keeps history readable by its owners and admins.
  - Existing records are never deleted.
- **Changing a flag:**
  - The change returns the dependents it affects, plus a count of active projects, open bids and unpaid balances.
  - Critical features need `confirm: true` and a reason.
  - Every change is written to the audit log with before and after values.
- **Kill switch.** `construction.emergencyStop` overrides every construction flag and never touches shop or procurement routes.
- **Who may change flags.** A new permission, `feature:manage`. Super Admin always has it. Super Admin can grant it to chosen admins in a setting (`featureManagers`).
- **`GET /api/features`** returns the effective state for the current visitor. The web uses it only to show or hide navigation; the backend check stays authoritative.

---

## 3. Anonymous bidding and contact reveal (Part 6)

### Already enforced at the API

- `vendorView()` does not return `ownerUserId`, `organizationId`, department or invitation lists.
- The public board shows the buyer only as a *type* (individual or organization).

### Gaps to close for construction requirements

| Gap | Fix |
|---|---|
| `deliveryLocation` is free text and may hold an exact address. | Split it into an `approximateLocation` that vendors see (province, district, municipality, optional ward) and a `privateSite` (exact address, landmark, GPS, site contact), stored separately and returned only after the reveal. |
| A PO created at award carries `buyerName`. | Construction awards do not create a PO; they create an **engagement**. The PO, invoice and project documents are generated only after the reveal. |
| Clarification questions and answers, amendment notes and attachments could contain identity in free text. | Show customers a warning on the form. Optionally run a simple server-side check for phone numbers and emails in text fields, which blocks submission with a message. Drawings and BOQs cannot be scanned, so customers are warned. |
| Notifications and emails to vendors. | Audit every `notify()` in the construction routes so the vendor-facing text never contains customer identity (covered by a test). |
| Vendor contact details reach the customer too early. | Customers see the business profile (name, verified badge, portfolio, rating) but not the vendor's phone or email until the reveal, which is symmetric. |

### Engagement state machine (new `engagements` collection, append-only history)

```
SELECTED_BY_CUSTOMER → VENDOR_CONFIRMED (price and availability, may decline → back to evaluation)
→ AGREEMENT_ISSUED → CUSTOMER_ACCEPTED + VENDOR_ACCEPTED (either order)
→ CONTACTS_REVEALED (automatic when both accepted) → PROJECT_ACTIVE
```

- Contact details are served only by `GET /api/construction/engagements/:id/contacts`. It checks the state on the server and is audit-logged on every read.
- **Tests will prove** that no earlier endpoint (opportunity, quote, notification, PDF, file download) leaks the customer's name, phone, email or exact address.

---

## 4. Data model (Phase 2 detail, summary here)

The new collections are added to `db/store.ts` `COLLECTIONS`. The store is document-based (local JSON file or Firestore), so:
- "foreign keys" are id fields validated in the route transaction;
- "indexes" are Firestore composite indexes, plus in-memory filters for the local store.

| Group | Collections |
|---|---|
| Control | `featureFlags` (feature changes are logged in `auditLogs`) |
| CMS | `cmsBanners`, `cmsSections` (both with draft and published versions) |
| Profiles | `constructionProfiles` (one per vendor: kind, disciplines, capacity, equipment, coverage, fees), `teamMembers`, `qualifications` (degree, licence, NEC registration number, certificate file, verification status), `portfolioProjects` |
| Requirements | Existing `requirements` with `vertical` and a `construction` sub-object (land area, building area, floors, project type, stage, labour, materials, duration, site inspection, BOQ file), plus `privateSites` |
| Quotes | Existing `bids` with a `construction` sub-object (scope, cost breakdown, milestone schedule, payment schedule, exclusions, conditions); existing `bidRevisions` keep the history |
| Engagement | `engagements` |
| Projects | `constructionProjects`, `projectMembers` (team builder, key-role approval), `milestones`, `progressReports` (photos, work reports), `siteInspections`, `materialDeliveries`, `changeOrders`, `defectReports` |
| Billing | `constructionInvoices` (quotation, material, labour, project, milestone, additional-work, commission invoice), `constructionPayments`, `constructionCommissionRules`, `commissionSnapshots` |
| Agreements | `agreementTemplates` (versioned; a published version is immutable), `agreementAcceptances` (append-only: user, party role, template version, SHA-256 of the exact rendered text, time, IP, user agent) |
| Existing, extended | `categories` (+ `active`, `vertical`, `image`), `settlements` and `ledgerEntries` (+ `stream: 'SHOP' \| 'CONSTRUCTION'`), `vendors` (unchanged; the profile links by `vendorId`) |

**Integrity rules:**
- Financial records and acceptances are never overwritten. Corrections are new adjustment entries.
- Commission snapshots are frozen on each invoice line.
- Material already included in a contractor's project billing is flagged `includedInProject` and excluded from the material-bidding commission unless the agreement says otherwise (Part 10).

### Roles (Part 15 C)

I recommend **not adding nine new global roles**. Construction businesses keep the existing `VENDOR` / `VENDOR_STAFF` roles. The *construction profile kind* (MATERIAL_SUPPLIER, PROFESSIONAL, ENGINEERING_COMPANY, ARCHITECT, GENERAL_CONTRACTOR, CONSTRUCTION_COMPANY, SUBCONTRACTOR, LABOUR_TEAM) acts as the **audience** for feature role controls. This:
- keeps `roles.ts` and every existing permission check unchanged;
- lets one business hold several kinds (for example, a contractor that also supplies materials).

New permissions: `feature:manage`, `construction:admin`, `construction:verify`, `cms:manage`, `agreement:manage`.

---

## 5. Affected files

### New files

- **Shared:** `shared/features.ts`, `shared/construction.ts`, `shared/agreements.ts`.
- **Server libraries:** `server/src/lib/features.ts` (middleware and state), `server/src/lib/constructionFinance.ts`, `server/src/lib/agreements.ts`.
- **Server routes:** `server/src/routes/construction/*.ts` (10 files, listed in section 2).
- **Tests:** `server/test/construction-*.test.ts` (features, privacy, bidding, projects, finance, agreements, CMS).
- **Web pages:** `web/src/pages/construction/*`, `web/src/pages/vendor/construction/*`, `web/src/pages/admin/construction/*`.
- **Web library:** `web/src/lib/features.tsx`.
- **Docs:** `docs/construction/*.md` (schema, user guide, finance rules, test report).

### Existing files that change (additive only)

| File | Change |
|---|---|
| `server/src/db/store.ts` | Add the new collection names. |
| `server/src/app.ts` | Mount `/api/construction` and `/api/features`. |
| `server/src/lib/migrate.ts` | Seed feature flags (all off), construction categories (inactive), and default agreement templates marked "DRAFT – legal review required". |
| `server/src/lib/pdf.ts` | Add construction quotation, invoice, agreement and statement layouts. |
| `server/src/lib/finance.ts`, `shared/finance.ts` | `stream` on settlements and ledger; construction rows in vendor balances. Shop behaviour unchanged (covered by the existing finance tests). |
| `server/src/routes/files.ts` | Add a `PROJECT` scope (project members only). |
| `server/src/routes/requirements.ts`, `bids.ts`, `evaluation.ts` | Accept the optional `vertical` / `construction` objects; construction awards hand over to the engagement instead of creating a PO. The non-construction path is untouched. |
| `server/src/routes/catalog.ts` | Category `active` / `vertical` / `image` fields; inactive categories hidden from shoppers. |
| `shared/types.ts`, `shared/schemas.ts`, `shared/roles.ts` | New types, schemas and permissions. |
| `server/src/seed/seed.ts` | Demo construction data (marked sample). |
| `web/src/App.tsx`, `web/src/components/layout.tsx` | Routes and a "Construction Marketplace" nav item shown only when the feature is visible. |

---

## 6. Implementation plan

Each phase ends with:
- `npm run typecheck`, `npm test` (all 81 existing tests plus the new ones) and `npm run build`;
- browser checks of the affected screens and a smoke check of shop and procurement;
- a CHANGELOG entry and a commit, for which I ask first.

| Phase | Deliverable | Rough size |
|---|---|---|
| 2 | Schema: types, zod schemas, collections, migration (all flags off), `docs/construction/SCHEMA.md` | M |
| 3 | **Feature Management Center:** flags, dependencies, schedule, visibility, roles, kill switch, impact warning, audit, `requireFeature`, `/api/features`, admin screen, tests | L |
| 4 | Landing page and CMS: slides (desktop and mobile images, dates, order), sections (add, reorder, hide), draft → preview → publish, featured vendors and projects, construction categories admin | L |
| 5 | Construction materials (categories, listings) and material bidding with privacy fields | M |
| 6 | Engineering professionals and companies: profiles, team members, qualifications, admin verification and badges, "Hire an Engineer" directory | L |
| 7 | Contractors: registration, profile, dashboard, construction quotation breakdown, revisions | L |
| 8 | Anonymous bidding hardening and the engagement / contact-reveal workflow, with leak tests | M |
| 9 | Team builder and project management: milestones, reports, photos, inspections, deliveries, change orders, defects, completion certificate, project-level access | XL |
| 10 | Agreements (templates, versions, acceptance, PDFs), construction invoices, construction commission engine | XL |
| 11 | Construction settlements via the existing settlement workflow, construction admin dashboard, reports and exports | L |
| 12 | Security pass (IDOR, privacy leaks, uploads, permission matrix), full regression, QA reports | M |
| 13 | Deployment guide update and verification on a staging copy | S |

This is several weeks of work across many sessions. I propose to deliver and verify it **phase by phase**, so that each phase is usable and tested before the next starts.

---

## 7. Decisions needed from the owner

1. **Money flow for projects (most important).** Does the platform **collect customer project payments and later pay contractors** (escrow-like, which in Nepal may need Nepal Rastra Bank / payment-service licensing advice)? Or does the customer pay the contractor directly, with the platform recording payments and **invoicing or deducting its commission**? Settlements (Part 12) only move money in the first model.
   - *Recommendation:* build both as a setting, but launch with "record and invoice commission" until legal advice is in.
2. **Roles.** Use profile kinds under the existing Vendor role (recommended), or add nine new global roles?
3. **Engine reuse.** Build construction bidding on the existing requirement and bid engine (recommended), or as a fully separate module?
4. **Agreements.** Click-to-accept with a typed full name, OTP-free, recording the hash, time, IP and device (recommended for v1)? Certified digital signatures under Nepal's Electronic Transactions Act need a licensed certifying authority and are out of scope for v1. All templates will ship marked **"Draft – requires review by a Nepal legal professional"**.
5. **Professional registration numbers.** Should the engineer form ask for a Nepal Engineering Council registration number (and architects their NEC registration), checked manually by an admin? Automatic verification is not possible without an official API.

---

## 8. What will not be claimed

- Payments will not be described as "working" until the gateways are configured and tested.
- Agreements will not be described as "legally binding"; they need legal review.
- Verification badges will not be automatic; an admin checks the documents.
- No phase will be called production-ready while integrations remain untested.
