# Byapari

**Version 4.0.0 (v4):** development (alpha) release. Not production-ready; see [Roadmap](#roadmap).

Byapari is a Nepal-focused platform that combines two separate ways of buying:

1. **A multi-vendor e-commerce marketplace.** Customers buy listed products from verified sellers at listed prices.
2. **Reverse-bidding procurement.** Individuals and organizations post what they need, verified vendors compete with quotations, and the buyer evaluates them, awards one, and manages the purchase order through to payment.

The two stay separate: a shop order never becomes a tender, and a tender never creates a shop order. The interface is in English; prices are in NPR; and addresses, phone numbers and VAT follow Nepal conventions.

---

## Key features

### E-commerce
- Catalog with 18 standard categories and their subcategories, brands, variants, specifications, bulk price tiers and minimum order quantities.
- Search with suggestions, filters, sorting, comparison, a wishlist, recently viewed products and seller storefronts.
- Cart and checkout: totals computed on the server, coupons, one order per seller, idempotent submits, and stock reservation.
- Order tracking from Pending to Delivered, cancellation, returns within a configurable window, refunds, and PDF invoices.
- Reviews after delivery; product questions and answers.
- Payments:
  - Cash on Delivery and bank transfer work.
  - eSewa and Khalti are implemented with server-side verification but need merchant keys.
  - Fonepay and cards are not implemented.

### One account for buying and selling
- A buyer applies to sell with the same login; after approval a Buyer / Seller switch opens either dashboard without signing out.
- Bulk deals with offers and counter-offers, ordered through the normal checkout.
- Separate buyer and seller recommendations from real activity, with reasons, and controls to clear or switch off history.
- Admins can suspend a single capability, switch modules off by role, and choose dashboard sections.

### Procurement (reverse bidding)
- Five methods: RFQ, sealed bid, reverse auction, RFP and direct. Requirements can have several line items, attachments, required documents and a confidential budget.
- Vendor matching and invitations, anonymous Q&A, recorded amendments, early close and reopening.
- Quotations that are sealed until opening, locked at the deadline, and keep their full revision history; live reverse auctions.
- Weighted evaluation, committee scoring, shortlisting, clarifications, negotiation rounds, and a comparative statement PDF.
- Multi-level approvals with separation of duties. Purchase orders, goods receipts, vendor invoices and payments, and vendor rating.
- Organizations with departments, budgets, member roles and document verification.

### Administration
- 12 server-enforced roles, including Seller Staff managed by each vendor owner.
- Vendor and organization verification, catalog and coupon management, product moderation, user and role management, and broadcasts.
- Homepage section builder, scheduled banners, and labelled sponsored advertisements in 12 placements with seller submissions, admin approval and view/click analytics (no online payment for advertising).
- Platform settings: commission, shipping, VAT, fees, payment methods, bank transfer details, policies, return window and approval thresholds.
- Finance (payments, refunds), support tickets and disputes, the audit log, and reports exportable as CSV, Excel or PDF.

## Technology stack

| Layer | Technology |
|---|---|
| Web (`web/`) | React 18, TypeScript, Vite 6, Tailwind CSS 4, React Router 6, lucide-react |
| API (`server/`) | Node.js 22.12+, Express 4, TypeScript (run with `tsx`), zod, bcryptjs, jsonwebtoken, helmet, express-rate-limit, multer, pdfkit, exceljs, nodemailer, firebase-admin |
| Shared (`shared/`) | Domain types, zod schemas, roles and permissions, pricing and scoring maths, Nepal locations. Used by both sides; the server is authoritative |
| Data | PostgreSQL 17 (one JSONB table per collection). Optional: Cloud Firestore, or a JSON file for a quick trial |
| Deployment | Docker Compose: Caddy (HTTPS), app, PostgreSQL. See [DOCKER_GUIDE](docs/DOCKER_GUIDE.md) |
| Auth | Local (bcrypt + JWT) or Firebase Authentication |
| Tests | Vitest + Supertest |

## Project structure

```
.
├── server/                 Express API
│   ├── src/
│   │   ├── auth/           authentication and permission middleware
│   │   ├── db/             Store interface, PostgresStore, LocalStore (JSON), FirestoreStore
│   │   ├── lib/            core helpers, payments, mailer, PDFs, services, migrations
│   │   ├── routes/         HTTP endpoints by module (152 endpoints in total)
│   │   ├── scripts/        create-admin, init-catalog, import-json
│   │   ├── seed/           demo data (development only)
│   │   ├── config.ts       environment configuration
│   │   └── index.ts        start-up, background timers
│   └── test/               API and unit tests
├── web/                    React single-page app (src/pages, src/components, src/lib)
├── shared/                 code shared by web and server
├── docs/                   architecture, schema, API, user, deployment, security, testing, changelog
├── .github/                CI workflow, issue and pull-request templates
├── firebase.json, firestore.rules, firestore.indexes.json, storage.rules
└── .env.example            environment template (no real values)
```

## Prerequisites

- **Node.js 22.12 or newer** with npm.
- **Git**, to clone the repository or publish it.
- Optionally, a Firebase project (Firestore mode), eSewa or Khalti merchant accounts, and an SMTP account.

## Installation

```powershell
git clone https://github.com/<you>/byapari.git
```

```powershell
cd byapari
```

```powershell
npm install
```

## Environment variables

With Docker Desktop running, create `.env` with random passwords (in Git Bash), then start PostgreSQL:

```bash
sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080
```

```powershell
npm run db:up
```

The server reads `server/.env` first and then the `.env` in the project folder. For any public server, set at least `NODE_ENV=production`, `APP_URL` and a `JWT_SECRET` of 32 or more random characters. Every variable is explained in [`.env.example`](.env.example) and in [DEPLOYMENT_GUIDE §3](docs/DEPLOYMENT_GUIDE.md#3-environment-variables). **Never commit `.env` files or service-account keys.**

## Local development

```powershell
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:4000/api (the Vite dev server proxies `/api` to it)
- Health check: http://localhost:4000/api/health

On the first start with an empty store, demo data is loaded automatically (development only). The login page then shows one-click **demo sign-in** buttons for each role. Demo accounts use `@byapari.test` addresses and a shared demo password defined in `server/src/seed/seed.ts`. They exist only in local demo data, and every demo record is labelled **Sample data**.

## Database setup

| Command | What it does | Where to use it |
|---|---|---|
| `npm run db:up` | Starts PostgreSQL in Docker | Your own computer |
| `npm run import-json` | Copies an older `data/db.json` into an empty database | Moving from the JSON store |
| `npm run seed` | **Wipes** the development database (`byapari_dev`) and loads demo data | Development and demo machines only. Refused in production |
| `npm run init-catalog` | Adds the 18 standard categories; never overwrites or deletes | Any environment, including production |
| `npm run create-admin` | Creates the first Super Admin, or promotes an existing account, from `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Real deployments |

The Super Admin in `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` and the standard categories are created on first start. Uploads are kept in `data/uploads/` (git-ignored), or in a Docker volume. To run everything in Docker, see [DOCKER_GUIDE.md](docs/DOCKER_GUIDE.md). For Firestore, see [DEPLOYMENT_GUIDE §6.2](docs/DEPLOYMENT_GUIDE.md#62-option-b-firebase--cloud-run-production-target-not-yet-verified-live). The full schema is in [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md).

## Build

```powershell
npm run build
```

This typechecks the server and builds the web app into `web/dist`. `npm start` then runs the API and, because `web/dist` exists, serves the website from the same origin.

## Testing

```powershell
npm run typecheck
```

```powershell
npm test
```

`npm test` runs about 160 Vitest tests: unit tests, plus API integration tests covering authentication, permissions, checkout, payments, procurement end to end, organizations, tickets and seller staff. There is no lint script yet. Results are in [TESTING_REPORT.md](docs/TESTING_REPORT.md).

## Deployment

Follow the step-by-step [CLOUD_GUIDE.md](docs/CLOUD_GUIDE.md); [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) is the reference. In short:

1. Set the environment variables.
2. Run `npm ci --include=dev` and `npm run build`.
3. Run `npm run init-catalog` and `npm run create-admin`.
4. Start the server with `npm start` behind HTTPS.

The quickest tested setup is a **single Node service with a persistent disk**. Firebase mode (Firestore, Storage, Authentication) is the long-term target, but has not been run against a real Firebase project yet.

## Default roles

| Role | Typical use |
|---|---|
| Super Admin | Everything, including platform settings and granting Super Admin |
| Admin | Users, verification, catalog, moderation, reports (not settings) |
| Customer | Shop, and post personal requirements |
| Organization Admin | Manage the organization, departments, members; procurement |
| Procurement Staff | Create and publish requirements, evaluate, issue POs, record receipts |
| Approving Authority | Approve publication and awards |
| Evaluation Committee | Score quotations |
| Vendor | Sell products, bid, fulfil orders and POs, invoice |
| Seller Staff | Help a vendor with listings, orders and quotations (no business profile, staff, PO acknowledgement or invoicing) |
| Finance Officer | Payments, refunds, invoices |
| Delivery Staff | Update deliveries |
| Support Staff | Tickets, complaints and disputes |

No administrator password ships with Byapari. The first Super Admin is created with `npm run create-admin`, using a password you choose.

## Payment integration

| Method | Status |
|---|---|
| Cash on Delivery | Working |
| Bank transfer | Working (account details set in Admin → Settings; finance confirms) |
| eSewa ePay v2 | Implemented; **external configuration required** (merchant keys); not tested against eSewa |
| Khalti KPI v2 | Implemented; **external configuration required** (secret key); not tested against Khalti |
| Fonepay, cards | Not implemented |

Online payments are marked paid only after the server verifies them with the gateway. See [DEPLOYMENT_GUIDE §8](docs/DEPLOYMENT_GUIDE.md#8-payment-gateways).

## Security

Implemented controls:
- server-enforced role permissions and ownership checks
- bcrypt password hashing; HS256 JWTs with revocation
- zod input validation; rate limits; helmet; CORS limited in production
- server-side payment verification; file type checks by magic bytes
- an append-only audit log

Byapari has **not** had an independent security review. The known limitations and dependency advisories are listed in [docs/SECURITY.md](docs/SECURITY.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Documentation

| Document | Contents |
|---|---|
| [DEVELOPER_GUIDE.md](docs/DEVELOPER_GUIDE.md) | Start here if you are a developer: setup, structure, rules, workflow |
| [CLOUD_GUIDE.md](docs/CLOUD_GUIDE.md) | Put the real site online with Firebase and Render, and keep it secure |
| [FREE_TEST_GUIDE.md](docs/FREE_TEST_GUIDE.md) | Free test site for testers |
| [SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | Architecture, components, workflows, Mermaid diagrams |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Collections, fields, relationships, ER diagram, rules |
| [API_DOCUMENTATION.md](docs/API_DOCUMENTATION.md) | All 152 endpoints |
| [USER_GUIDE.md](docs/USER_GUIDE.md) | How each type of user works with Byapari |
| [FILE_STRUCTURE.md](docs/FILE_STRUCTURE.md) | What every folder and file does, and where to change things |
| [VSCODE_GUIDE.md](docs/VSCODE_GUIDE.md) | Setting up and working on the project in VS Code (beginner) |
| [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) | GitHub, environment, hosting, domain, payments, production checklist |
| [SECURITY.md](docs/SECURITY.md) | Controls, limitations, dependency advisories |
| [TESTING_REPORT.md](docs/TESTING_REPORT.md) | What was tested, results, what is blocked |
| [CHANGELOG.md](docs/CHANGELOG.md) | Release history |

## Roadmap

**Completed (0.0.1)**
- Marketplace, procurement, organizations, administration, finance, support, reports
- Nepal localization
- Local and Firestore storage adapters
- Production bootstrap scripts
- Security hardening
- Documentation and CI

**In progress / needs external setup**
- eSewa and Khalti sandbox verification, then live keys
- SMTP email delivery
- A Firestore staging run
- Legal review of the terms, privacy and returns policies

**Planned**
- httpOnly cookie sessions and MFA for staff roles
- Dependency major upgrades (React Router 7, zod 4, Vitest 4+, Firebase SDKs)
- Awarding different lines to different vendors; two-envelope RFP
- Courier integration; SMS notifications; guest checkout
- Code splitting and a compiled server build
- Nepali-language interface

## Version history

| Version | Date | Notes |
|---|---|---|
| 0.0.1 | December 2026 | Initial development release. See [CHANGELOG](docs/CHANGELOG.md) |

## License

**No license has been chosen yet.** Until one is added, all rights are reserved by the project owner, and the code may not be reused without permission.

## Contribution

See [CONTRIBUTING.md](CONTRIBUTING.md). In short: branch from `main`; keep `npm run typecheck`, `npm test` and `npm run build` passing; add tests for new rules; never commit secrets; and open a pull request using the template.
