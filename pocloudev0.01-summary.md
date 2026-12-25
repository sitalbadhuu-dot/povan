# pocloudev0.01: project handover summary

**Purpose:** everything a new Claude conversation (or a new developer, on a new PC or another account) needs to continue this project without the old chat history. Read this first, then `README.md` and `docs/`.

**Last updated:** 20 December 2026 · **Version:** 4.0.0, tag `v4` (development / alpha: unified accounts, easier seller onboarding, deployment and developer guides) · **GitHub:** https://github.com/sitalbadhuu-dot/povan (branch `main`, tags `v0.0.1` to `v0.0.5`, then `v4`; v0.0.4 and v0.0.5 are pre-releases)

---

## 1. What the project is

**Byapari** is a Nepal-focused web platform with two separate halves that must stay separate:

1. **Shopping marketplace** (B2C/B2B): catalog, search, cart, checkout split per vendor, orders, returns, reviews. Payments: Cash on Delivery, Bank Transfer, eSewa, Khalti.
2. **Reverse bidding / procurement**: buyers (individuals or organizations) post requirements; verified vendors bid. Five methods (RFQ incl. multi-line, sealed bid, open bid, reverse auction, negotiation), weighted evaluation, organization approvals, award → purchase order → goods receipt (GRN) → invoice → payment.

Plus: vendor verification and seller staff, organizations (departments, budgets, members), admin, platform finance, support tickets, reports (CSV/Excel/PDF), audit log, notifications, Nepal localization (NPR, 13% VAT per item, provinces/districts, phone validation). English-only UI.

The folder is called `po vendoero` (original working name). The brand is **Byapari**.

## 2. History of the work (in order)

1. Built the platform from a "master development prompt" (marketplace + procurement).
2. Rebranded everything to **Byapari** and audited against a "Nepal marketplace + procurement" prompt.
3. "Final master prompt" for **v0.0.1**: audit, completion, code quality, security audit, architecture review, full `docs/`, README, GitHub prep (CI, templates, CONTRIBUTING, SECURITY), deployment guide, testing, release classification.
   - Bugs found and fixed in that pass: requirement attachments not downloadable by invited vendors/colleagues; bank-transfer instructions pointed to an account never shown (new admin setting **Bank transfer details**); demo-login panel and dev banner would show in production (now `demoLogin` flag); wrong VAT wording at checkout; payment method shown as raw code; COD orders not marked PAID on delivery; open redirect via `?next=`; malformed JSON returned 500; Firestore index file referenced non-existent fields.
4. Git installed; repository initialised; first commit `2226e14` "Byapari v0.0.1 - initial development release" + annotated tag `v0.0.1`; pushed to GitHub.
5. Added `.gitattributes` (LF line endings).
6. Backup zip created in `C:\Users\lenovo\Documents\Byapari-backups\`.
7. VS Code setup: `.vscode/extensions.json` (recommended extensions), `.vscode/settings.json`, `docs/VSCODE_GUIDE.md`; commit `e6b159d`, pushed.
8. This summary file and `CLAUDE.md` added (commit `f02e300`, pushed).
9. `docs/FILE_STRUCTURE.md`: guide to every folder and file and "where do I change…?" (commit `95d4cb0`).
10. `docs/RELEASE_PLAN_v0.0.2.md` written. **v0.0.2 work started (10 Dec):** abandoned eSewa/Khalti payment sweep (`server/src/lib/orderPayments.ts`, Admin → Settings → Online payment time limit), per-account sign-in lockout (5 wrong passwords → 15-minute pause), stock-release fix for orders with several lines of one product. 48 tests pass. Version number still 0.0.1 until release. Next: compiled server build, safe dependency upgrades, code splitting.
11. **Feature request (10 Dec), done, not yet committed:** (a) **Advertisement & Campaign Manager**: `campaigns` collection, `campaign:manage` permission (Admin, Super Admin), `server/src/routes/campaigns.ts`, rules in `shared/campaigns.ts`, admin page `web/src/pages/admin/Campaigns.tsx`, popup `web/src/components/campaignPopup.tsx` mounted in the public layout. (b) **Post Requirement number fields** fixed ("01235" bug) with the new `NumberInput` in `ui.tsx`. 56 tests pass; every duration, frequency, device, link mode, upload and the budget field were also checked in a browser against a scratch database.

12. **Campaign task committed** locally as `7d38320` (not pushed).
13. **Finance task (10 Dec), done, not yet committed:** "Advanced e-commerce invoice, commission & vendor settlement system". Owner's choices: delivery per order by seller *or* platform partner; one customer invoice per checkout; money payable after the return window. Built: `shared/finance.ts`, `server/src/lib/finance.ts`, `lib/ledger.ts`, `lib/exporter.ts`, `routes/finance.ts`, invoice and statement PDFs, finance pages (`web/src/pages/finance/Marketplace.tsx`), vendor page (`web/src/pages/vendor/Finance.tsx`), 9 new collections, 3 new permissions, start-up backfill of earlier orders. Fixed a duplicate order-number bug in multi-seller checkouts. 67 tests pass; pages and PDFs checked in a browser on scratch data. Rules in `docs/FINANCE.md`.

14. **Campaign and finance commits pushed** to GitHub (`7d38320`, `beff2f3`).
15. **Strict QA pass for v0.01 (10 Dec), done, not yet committed.**
    - **Reports:** 7 QA documents in the repository root (`QA_*.md`, `SECURITY_TEST_REPORT.md`, `REGRESSION_TEST_REPORT.md`).
    - **Defects:** 13 found. 12 are fixed, including 4 P1 (variant oversell, approval after cancellation, disqualifying the awarded bid, admins reading sealed bid documents). QA-012 (P3) is open.
    - **New tests:** `server/test/qa.test.ts` (14 tests).
    - **Browser:** UI checkout and UI quotation checked, plus a 71-page crawl at 375 px.
    - **Decision:** APPROVED WITH DOCUMENTED LIMITATIONS.
    - **Owner's work in the same working tree:** during QA the owner was upgrading dependencies (zod 4, vitest 5, react-router 7, firebase-admin 14) and added lazy routes. The final runs include those changes.

16. **Printable documents (11 Dec)** in `docs/print/`, each with its HTML source:
    - `Byapari-Technical-Documentation.pdf` (24 A4 pages);
    - `Construction-Marketplace-Handbook.pdf` (BYP-CM-HB-001 v1.0, 19 pages).
17. **Construction Marketplace started (11 Dec)**, committed in `2db76d0`.
    - **Plan:** `docs/construction/PHASE1_ARCHITECTURE_AND_PLAN.md` has 13 phases. The owner approved the recommended defaults:
      - construction businesses are Vendors with a construction profile, not new global roles;
      - construction bidding reuses the procurement engine;
      - project money is recorded and commission invoiced first; escrow-style collection waits for legal advice;
      - agreements use click-to-accept with a typed name and a text hash;
      - council registration numbers are checked manually.
    - **Phases 2–3 done:**
      - data model types (`shared/construction.ts`) and 22 new collections;
      - feature catalogue and rules (`shared/features.ts`), server guard and API (`server/src/lib/features.ts`, `server/src/routes/features.ts`);
      - admin screen `/admin/features`;
      - 13 tests;
      - docs in `docs/construction/SCHEMA.md`.
    - **Next:** Phase 4 (construction landing page and admin landing-page builder).
18. **Simplified construction marketplace (11 Dec)**, committed in `a327f09`; released as **v0.0.2 "construction features"** (annotated tag `v0.0.2`). Done on the owner's "simplify and improve" prompt.
    - **Flow:** customers post a requirement in 4 easy steps; approved construction vendors quote; the customer accepts one; the vendor confirms; then both sides receive each other's contact details.
    - **Decision:** it uses its own light collections (`constructionRequirements`, `constructionPrivate`, `constructionQuotes`, `constructionMessages`, `constructionAwards`), not the organisation procurement engine. Procurement needs a buyer organisation and approval chains, which ordinary customers do not have.
    - **Code:**
      - server: `shared/constructionMarket.ts`, `server/src/lib/constructionMarket.ts`, `server/src/routes/construction.ts`;
      - web: `web/src/pages/construction/*` (Public, Customer, Vendor, Admin, common);
      - tests: 8 in `server/test/construction.test.ts`.
    - **Settings:** the banner and tab section is in System settings; the full editor is in Admin → Construction management.
    - **Feature switches:** only a Super Admin or a feature manager can change them (Phase 3 rule). Ordinary Admins see them read-only.
    - **Checked in a browser on scratch data:** post → vendor list → quotation → accept → confirm → contacts shown; banner upload and publish; tab on desktop and mobile.
19. **Coupon management fixed (12 Dec).** Root cause: edit and delete had never been built (no API routes, no buttons). Added edit, enable/disable, delete (unused only), archive/restore, maximum discount, usage limits and dates, unique codes, and a checkout stop when a coupon became invalid. Code: `shared/coupons.ts`, `server/src/lib/coupons.ts`, `server/src/routes/coupons.ts`, `web/src/pages/admin/Coupons.tsx`; 12 tests. Checked in a browser on scratch data.

20. **Homepage management and advertising (12 Dec).** Section builder with draft/publish, banner records, advertisements for 12 placements, seller submissions with admin approval, analytics and settings.
    - **Code:** `shared/promotions.ts`, `server/src/lib/promotions.ts`, `server/src/routes/promotions.ts`, `web/src/components/{promo,homeSections,promoForms}.tsx`, `web/src/pages/admin/{Homepage,Promotions}.tsx`, `web/src/pages/vendor/Advertising.tsx`; 23 tests.
    - **Names say "promotions", not "ads"**, because ad blockers hide addresses containing "ads".
    - Live and expired are computed from dates, so no job is needed. The old settings banners are copied once and kept.
    - **No online payment for advertising**: the optional payment rule only lets finance staff record money received.
    - The old popup manager is separate and is now labelled "Popup campaigns".

21. **v0.0.3 (12 Dec): cloud preparation.** `docs/CLOUD_GUIDE.md` (Render + Firebase, or Render with a disk). A production rehearsal in a clean folder found and fixed: security headers blocking Firebase sign-in and eSewa, duplicate first Firebase profile, wrong reset/verify routes in Firebase mode, demo data loading into Firestore, and the build command missing `tsx`. **Node 22.12+ is required**: Node 20 silently skips the Firestore packages, which is why CI failed from run 7 on.

22. **One account, buyer and seller dashboards (14 Dec, not committed yet).** One login with capabilities worked out from existing approvals; Buyer/Seller switch; seller application; both dashboards; bulk deals with offers through the normal checkout; separate buyer and seller recommendations; Account & Role Management. Code: `shared/accounts.ts`, `shared/bulk.ts`, `server/src/lib/accounts.ts`, `lib/recommend.ts`, `routes/account.ts`, `routes/bulk.ts`, `routes/adminAccounts.ts`, `web/src/pages/account/Buyer.tsx`, `pages/vendor/Seller.tsx`, `pages/admin/Accounts.tsx`; 18 tests.
    - **Decision:** capabilities are not stored as a second list. They come from the vendor status and construction profile, plus `user.suspendedCapabilities`.
    - Bulk deals are separate from reverse bidding. Offers last 7 days; meeting the published price is an immediate agreement.
    - Demand figures need at least 3 shopper-days and hold no user ids.
    - A suspended seller keeps the dashboard to finish orders, but cannot publish.
    - Start-up migration gives older seller accounts the buyer role.

- **15 Dec 2026, after v0.0.4:** seller onboarding fixes. The owner could not see the new features because an old v0.0.3 copy (Desktop\bypari v.3) was still serving ports 4000 and 5173. New applications stayed drafts because submitting needs a verified email and SMTP is not configured locally; the application page now has a 4-step checklist with a verification link, Vendor verification opens on "Waiting for decision", and a Buyer | Seller switch was added to the top bar. A new test proves a new account can be approved, list a product and submit a quotation. 160/160 tests pass. Not committed at the time of writing.
- **16 Dec 2026:** guides only, no code changes. Deployment and security guide (`docs/CLOUD_GUIDE.md` Part 8), free test-site guide (`docs/FREE_TEST_GUIDE.md`: Render free plan with demo data, or a Cloudflare tunnel; Render free blocks SMTP and Firebase Spark has no file storage), and `docs/DEVELOPER_GUIDE.md` with the demo account list. README and root SECURITY.md updated to v0.0.4. Clean developer package and a full private backup were zipped to `Documents\Byapari-backups`.
- **16 Dec 2026:** tagged and released v0.0.5 (pre-release) on commit `15c359f`; then set `package.json` versions to 0.0.5 so `/api/health` reports it.
- **20 Dec 2026:** version named **v4** (4.0.0) at the owner's request; still alpha, no application code changes since 0.0.5. A Firebase test project was connected through `server/.env`: start-up and Firestore reads work; registration, sign-in, uploads and rules deployment are not tested. Localhost is set to `DATA_MODE=local` / `AUTH_MODE=local` for the demo accounts.
- **25 Dec 2026:** moved to **PostgreSQL and Docker** at the owner's request, to deploy on EC2 later. Files stay on the server's disk for now (an S3/R2 change was started and reverted at the owner's request). Two databases in one container: `byapari` (Docker site, clean) and `byapari_dev` (`npm run dev`, imported from `data/db.json`, which was left unchanged). The owner's Super Admin comes from the git-ignored `.env`. Guide: `docs/DOCKER_GUIDE.md`.

## 3. Current status (honest)

| Area | Status |
|---|---|
| Typecheck | Passes |
| Automated tests | 173 on PostgreSQL; in memory the 6 PostgreSQL-only ones are skipped |
| PostgreSQL and Docker | Working on the owner's PC with Docker Desktop: sign-in, upload, restart, backup and restore checked. **Not yet run on EC2, with a real domain, or on RDS** |
| One account, buyer/seller dashboards, bulk deals, recommendations, Account & Role Management | Complete; tested automatically and in a browser on scratch data (desktop and phone). Not run on Firestore. Email sign-in only; no live chat |
| Construction Marketplace | Simple requirement → quotation → selection → confirmation → contact-reveal flow complete and tested (automatically and in a browser on scratch data), with admin banner/tab/category settings and Construction management. All construction features are **off by default**: a Super Admin switches them on. Not built yet: project management after award, construction invoices/commission/settlements, legal agreement templates, reviews for construction work |
| Marketplace finance (invoice, commission, ledger, delivery/COD, settlements, dashboards) | Complete and tested automatically and in a browser on scratch data. **Needs an accountant's review** of invoice wording, VAT on commission/delivery and the account mapping before real trading. Payouts are recorded manually; no automated bank/eSewa/Khalti transfer |
| Production build | Passes (routes code-split; main chunk 367 kB) |
| Homepage builder, banners, advertising | Complete; tested automatically and in a browser on scratch data. No online payment for advertising; not run on Firestore |
| Campaign popups (admin manager + storefront popup) | Complete; tested automatically and in a browser |
| Shopping, COD, bank transfer, vendors, procurement, orgs, admin, finance, reports | Complete and tested |
| eSewa, Khalti | Code written, **never tested against the real services**: BLOCKED until merchant/sandbox keys are added |
| Email (SMTP) | Code written; BLOCKED: emails stay QUEUED in the outbox |
| Firebase / Firestore mode | Code written; BLOCKED: never run against a real Firebase project |
| GitHub Actions CI | Runs 7 to 11 failed on Node 20 (see item 21); moved to Node 22 and 24 in v0.0.3 |
| `npm audit` | 27 advisories (2 critical in test tooling only); fixes need major upgrades, not done |
| Production readiness | **No.** Alpha. Fine for local testing and a staging server |

Not built: Fonepay, card payments, guest checkout, split award across vendors, two-envelope RFP, courier/SMS integration, fee billing, MFA. Policies (terms/privacy/returns) are placeholders needing legal review.

## 4. Tech stack and layout

- **npm workspaces**: `server/` (Express 4 + TypeScript run by `tsx`), `web/` (React 18, Vite 6, Tailwind 4, React Router 6), `shared/` (types, zod schemas, roles/permissions, price maths, Nepal data) used by both.
- **Storage**: one `Store` interface (`server/src/db/store.ts`) with `PostgresStore` (default), `LocalStore` (JSON file, `DATA_MODE=local`) and `FirestoreStore`. 84 collections; see `docs/DATABASE_SCHEMA.md`.
- **Auth**: local mode = bcrypt + HS256 JWT with `tokenVersion` revocation; Firebase mode = `verifyIdToken`. 12 roles in `shared/roles.ts`. Ownership violations return 404.
- **Payments**: never trust the browser. eSewa verified by HMAC + status API; Khalti by lookup API. Return URLs `APP_URL/payment/esewa/success|failure`, `APP_URL/payment/khalti/return`. No webhooks.
- **Background jobs** (in-process): deadline sweeper every 60 s, email outbox every 30 s.
- `tsx` runs the server in production too, so it is a normal dependency.

| Path | Contents |
|---|---|
| `server/src/routes/` | API: admin, auth, bids, catalog, evaluation, files, fulfilment, orgs, procurementAccess, requirements, shop, tickets, vendors |
| `server/src/lib/` | payments, mailer, pdf, services (settings), migrate, core helpers |
| `server/src/seed/` | demo data (`npm run seed`) |
| `server/src/scripts/` | `create-admin`, `init-catalog` (production setup) |
| `web/src/pages/` | account, admin, auth, finance, org, procurement, public, shared, vendor |
| `docs/` | SYSTEM_ARCHITECTURE (7 Mermaid diagrams), DATABASE_SCHEMA, API_DOCUMENTATION (152 endpoints), USER_GUIDE, DEPLOYMENT_GUIDE, SECURITY, TESTING_REPORT, CHANGELOG, VSCODE_GUIDE, FILE_STRUCTURE (every file explained) |

## 5. Commands

```powershell
npm install          # first time (or after unzipping a backup)
sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080   # once, in Git Bash
npm run db:up        # PostgreSQL in Docker
npm run seed         # reset the development database to demo data
npm run dev          # API on http://localhost:4000 + web on http://localhost:5173
npm test             # 173 tests
npm run typecheck
npm run build
```

Production setup: Docker Compose, see `docs/DOCKER_GUIDE.md`. The server refuses weak secrets and refuses `seed` in production.

Configuration: `.env` in the project folder, made by `deploy/make-env.sh`. A `server/.env` is read first and wins (an older one may still say `DATA_MODE=local`).

Demo accounts (local dev only) are created by `npm run seed` and shown on the login page's demo panel. Example: `customer@byapari.test`. The demo password is in `server/src/seed/seed.ts`; never publish it for a public site.

## 6. Starting on a new PC from the backup zip

1. Install **Node.js** (22.12 or newer), **Git**, and **VS Code**.
2. Unzip; open the `po vendoero` folder in VS Code; install the recommended extensions.
3. `npm install` (the zip has no `node_modules`).
4. The zip includes `data/db.json` (local demo database, with a test order and placeholder bank details). Run `npm run seed` for a clean one.
5. `npm run dev` → http://localhost:5173.
6. Git: the zip includes `.git`, so history and the remote are kept. Set identity (`git config --global user.name/user.email`) and run `git pull` first, since GitHub may be newer than the zip. Alternatively clone fresh: `git clone https://github.com/sitalbadhuu-dot/povan.git` and copy `data/` from the zip if you want the local data.
7. The first `git push` opens a GitHub browser sign-in (Git Credential Manager). The user must complete it; Claude cannot.

## 7. Rules the owner set (keep following them)

- Do **not** push to GitHub, publish a release, or overwrite the remote without explicit permission in chat.
- Never commit `.env` files, keys, or `data/` (the JSON store holds password hashes and personal data). `.gitignore` covers these.
- Never put real API keys or passwords in `.env.example`; never publish default admin passwords.
- Do not invent a license (none chosen yet), CI commands that don't exist, tables/APIs/technologies that don't exist, or courier integrations.
- Do not mark a payment integration complete unless configured **and** tested. Never trust browser payment success.
- Admins cannot manipulate bids. Keep shopping and reverse bidding separate.
- Never claim tests passed if not run; never call it production-ready while important parts are untested; never claim it is "completely secure".
- Do not delete production or user data. Keep the UI English-only and Nepal-friendly.

## 8. Machine notes (original Windows PC)

- Windows 11, PowerShell 5.1, Node v26.14.0, npm 11.21.3, Git 2.56, VS Code 1.149.
- Project path: `C:\Users\lenovo\Documents\po vendoero`. Backups: `C:\Users\lenovo\Documents\Byapari-backups\`.
- `.claude/launch.json` holds the dev-server config Claude's preview uses (`npm run dev`, port 5173).

## 9. Suggested next steps

**The detailed plan for the next version is in [`docs/RELEASE_PLAN_v0.0.2.md`](docs/RELEASE_PLAN_v0.0.2.md).** CI status 10 Dec 2026: all 4 runs passed.

1. Check the first GitHub Actions run (repository → **Actions**) and fix anything that fails.
2. Optionally publish a GitHub **pre-release** from tag `v0.0.1` using `docs/CHANGELOG.md`.
3. Get eSewa (sandbox code `EPAYTEST`) and Khalti sandbox keys; test the full payment flow; then update TESTING_REPORT.
4. Configure SMTP and test verification/reset emails.
5. Staging deploy (DEPLOYMENT_GUIDE option A: one Node server with a persistent disk).
6. Dependency major upgrades (see `docs/SECURITY.md`), code-split the web bundle.
7. Security hardening: move the session token out of `localStorage`, add MFA (lockout and abandoned-payment clean-up done in 0.0.2 work).
8. Legal review of the policies; choose a license.
