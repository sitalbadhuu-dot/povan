# Byapari developer guide

For developers joining the project. Software release **v4** (4.0.0, the version after v0.0.5) (development, alpha). It is **not production-ready**: see [What is not finished](#what-is-not-finished).

Byapari is a Nepal marketplace with four parts that share one account system:

- **Shop:** multi-vendor e-commerce with listed prices, cart, checkout, orders, returns and reviews.
- **Procurement (reverse bidding):** buyers post requirements, verified sellers send quotations, buyers evaluate and award.
- **Bulk deals:** sellers publish bulk listings, buyers make offers and counter-offers, then order through the normal checkout.
- **Construction marketplace:** materials, contractors and projects.

One login can buy and sell. A buyer applies to sell, an admin verifies the business, and a **Buyer | Seller** switch then opens either dashboard.

## 1. Get it running

You need **Node.js 22.12 or newer** and Git. VS Code is recommended; see [VSCODE_GUIDE.md](VSCODE_GUIDE.md).

```powershell
git clone https://github.com/sitalbadhuu-dot/povan.git byapari
cd byapari
npm install
```

The database is PostgreSQL in Docker, so start Docker Desktop. Create `.env` once, in Git Bash:

```bash
sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080
```

```powershell
npm run db:up
```

```powershell
npm run dev
```

- Website: http://localhost:5173 (Vite, hot reload)
- API: http://localhost:4000 (Express, restarts on change). Health: `/api/health`
- On first start the local database is filled with **demo data**. The sign-in page shows one-click demo buttons for each role (customer, seller, admin and others).
- Email is not sent locally: after registering, the verification link is shown on screen.

### Demo accounts

The sign-in page has one-click buttons for 8 of these accounts. Type in the others. Every demo account uses the same password, the `DEMO_PASSWORD` constant in `server/src/seed/seed.ts`. They exist only in demo data, never in a real database.

| Email | Role | Use it to test |
|---|---|---|
| `superadmin@byapari.test` | Super Admin | Everything, including staff roles and platform settings |
| `admin@byapari.test` | Admin | Seller verification, product approval, ads, coupons, homepage |
| `customer@byapari.test` | Customer | Shopping, cart, orders, returns, reviews, applying to sell |
| `orgadmin@byapari.test` | Organization admin (and customer) | Managing the organization and its members |
| `procurement@byapari.test` | Procurement officer | Posting requirements, comparing quotations, awarding |
| `approver@byapari.test` | Approving authority | Approving requirements and awards |
| `approver2@byapari.test` | Approving authority | A second approver |
| `evaluator@byapari.test` | Evaluation committee | Scoring quotations |
| `finance@byapari.test` | Finance officer (organization) | The organization's purchase orders and payments |
| `platformfinance@byapari.test` | Finance officer (platform) | Platform commission, payouts and ledger |
| `support@byapari.test` | Support staff | Support tickets |
| `vendor_technova@byapari.test` | Seller, verified | TechNova Solutions: products, quotations, bulk deals |
| `vendor_himalayan@byapari.test` | Seller, verified | Himalayan IT Traders |
| `vendor_digitalbazaar@byapari.test` | Seller, verified | Digital Bazaar Nepal |
| `vendor_everest@byapari.test` | Seller, verified | Everest Office Supplies (furniture, stationery) |
| `vendor_netlink@byapari.test` | Seller, verified | NetLink Systems (networking) |
| `vendor_annapurna@byapari.test` | Seller, **waiting for verification** | Annapurna Electronics: test the admin's verify and reject steps |

All seller accounts can also buy, using the **Buyer | Seller** switch in the top bar.

Demo accounts work only in local mode. If `server/.env` has Firebase values, set `DATA_MODE=postgres` and `AUTH_MODE=local` there to use them, or set both to `firebase` to use Firebase, then restart.

No `.env` file is needed for local work. To change settings, copy `.env.example` to `server\.env`. Never commit `.env` files.

## 2. Commands

| Command | What it does |
|---|---|
| `npm run dev` | Website and API together, with reload |
| `npm test` | All automated tests (Vitest + Supertest, 173 tests, in memory; set `TEST_DATABASE_URL` to a database with "test" in its name to run them on PostgreSQL) |
| `npm run typecheck` | TypeScript check of server and website |
| `npm run build` | Typecheck the server and build the website into `web/dist` |
| `npm start` | Run the API, which also serves `web/dist` (used in production) |
| `npm run db:up` | Start PostgreSQL in Docker |
| `npm run seed` | **Resets** the development database to demo data. Your local changes are lost |
| `npm run init-catalog` | Load the 18 standard categories into a real database (safe to repeat) |
| `npm run create-admin` | Create or promote the first Super Admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` |

Before every push: `npm run typecheck` and `npm test` must pass. GitHub CI runs install, typecheck, test and build on Node 22 and 24.

## 3. How the code is organised

npm workspaces: `server`, `web`, plus a shared folder imported by both.

```
server/            Express API in TypeScript (run with tsx, no compile step)
  src/app.ts       Middleware, security headers, rate limits, mounts all routers
  src/index.ts     Start-up: database, demo seeding, background timers
  src/config.ts    All environment variables, read in one place
  src/auth/        Sign-in, tokens, roles and capability checks
  src/db/          Store interface + PostgresStore + LocalStore (JSON file) + FirestoreStore
  src/routes/      One file per area: shop, vendors, requirements, bids, bulk, admin, ...
  src/lib/         Business logic: payments, finance ledger, coupons, recommendations, mail, PDF
  src/scripts/     create-admin, init-catalog
  src/seed/        Demo data (development and tests only)
  test/            Vitest tests; helpers.ts gives a fresh demo database per test file
web/               React 18 + Vite 6 + Tailwind 4
  src/App.tsx      All page routes
  src/pages/       Pages by area: public, account, vendor, admin, procurement, org, finance, construction
  src/components/  Shared UI: layout (header, menus, dashboard switch), forms, charts
  src/lib/api.ts   Calls to the API
shared/            Types, zod schemas, roles, price and fee calculations used by both sides
docs/              Documentation (this folder)
```

[FILE_STRUCTURE.md](FILE_STRUCTURE.md) describes every file and where to change things.

### Data

- **PostgreSQL** (default): `npm run dev` uses the database `byapari_dev`; the Docker site uses `byapari`. Uploads are in `data/uploads/`. `data/` and `.env` are never committed. See [DOCKER_GUIDE.md](DOCKER_GUIDE.md).
- **JSON file** (`DATA_MODE=local`): everything in `data/db.json`, for a quick trial without a database.
- **Firebase mode**: switched on when `FIREBASE_PROJECT_ID` and a service-account key are set. Data goes to Firestore, files to Cloud Storage, sign-in to Firebase Authentication. Browsers never talk to Firestore directly: the rules deny all client access and only the server (Admin SDK) reads and writes.
- Routes use only the `db()` store interface (`server/src/db/store.ts`), so code works in every mode. Do not import Firestore in a route.

Collections and fields: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Endpoints: [API_DOCUMENTATION.md](API_DOCUMENTATION.md). Diagrams and workflows: [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

## 4. Rules the code must keep

These are product decisions. Please do not change them without the owner's agreement.

1. **Permissions are checked on the server.** Hiding a button is never enough; every route checks the user's role, capability and ownership.
2. **The server calculates money.** Prices, totals, fees, commission and coupons are worked out on the server. Prices sent by the browser are ignored.
3. **Never trust browser payment success.** An order is paid only after the server verifies it with eSewa or Khalti. Never simulate a successful payment.
4. **Shop and reverse bidding stay separate.** A shop order never becomes a tender; a tender never creates a shop order.
5. **Admins cannot change bids.** They can only see and moderate.
6. **One account per person.** Becoming a seller adds a capability to the same user; it never creates a second account, and buyer features stay.
7. **Only verified businesses sell or bid.** Never mark a business verified in code or seed data for real environments.
8. **Turning a capability off never deletes history** (orders, products, quotations, financial records).
9. **No made-up data in production:** no fake demand statistics, no demo data, no mock payments.
10. **The interface is English-only and Nepal-friendly:** NPR prices, Nepal phone numbers, provinces and districts, VAT rules.
11. **Do not mark eSewa, Khalti, SMTP or Firebase as working** until they have been configured and tested with real accounts.

## 5. Making a change

1. Pull `main` and create a branch: `git checkout -b feature/short-name`.
2. Change the code. Put shared types and validation in `shared/` so server and website agree.
3. **Add or update tests** in `server/test/` for every business rule. Use `freshDb()` and `login('<demo-user>')` from `test/helpers.ts`.
4. Run `npm run typecheck` and `npm test`.
5. Add a line to `docs/CHANGELOG.md` under "Unreleased".
6. Push the branch and open a pull request using the template. Do not push straight to `main`.

[CONTRIBUTING.md](../CONTRIBUTING.md) has the commit and review conventions.

### Adding an API endpoint

1. Add the route to the right file in `server/src/routes/` (or a new file mounted in `app.ts`).
2. Validate input with a zod schema from `shared/schemas.ts`.
3. Use `requireAuth` and `requirePerm(...)` from `server/src/auth/auth.ts`, plus ownership checks.
4. Read and write only through `db()`.
5. Record important actions (approvals, money, role changes) with `audit(...)` from `server/src/lib/services.ts`.
6. Add a test, then document the endpoint in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

### Adding a page

1. Create it in the right folder of `web/src/pages/`.
2. Add the route in `web/src/App.tsx`, and a menu link in `web/src/components/layout.tsx` if needed.
3. Call the API through `web/src/lib/api.ts`. Show server error messages to the user.

## 6. Security

- Never commit secrets: `.env`, service-account JSON, keys. `.gitignore` already blocks the usual names; check `git status` before committing.
- Never put real keys or passwords in `.env.example`, docs, tests or seed data.
- Demo accounts share a password that is in the code. Production refuses demo data unless `ALLOW_DEMO_DATA_IN_PRODUCTION` is set, which is only for public test sites.
- Report vulnerabilities privately as described in [SECURITY.md](../SECURITY.md). Known limits: [docs/SECURITY.md](SECURITY.md).

## 7. Deployment

| Guide | When |
|---|---|
| [FREE_TEST_GUIDE.md](FREE_TEST_GUIDE.md) | A free test site: Render free plan with demo data, or your computer with a Cloudflare tunnel |
| [CLOUD_GUIDE.md](CLOUD_GUIDE.md) | The real site: Firebase (database, files, sign-in) + Render, and keeping it secure |
| [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) | Reference: VPS, Cloud Run, payments, production checklist, backups |

Run **one server instance only**: background jobs (bid deadlines, payment checks, email outbox) and rate limits run inside the server process.

## 8. What is not finished

- **Firebase mode** is written. The server has started and read data against a real Firebase test project, but registration, sign-in, uploads and the rules deployment have not been tested there.
- **eSewa and Khalti** are implemented with server-side verification but have not been tested with merchant accounts. Fonepay and cards are not implemented.
- **Email (SMTP)** has not been tested with a real provider.
- Sign-in token is stored in `localStorage` (planned: httpOnly cookies). No MFA for staff. No virus scanning of uploads.
- No independent security review. Terms, privacy and returns texts are placeholders until legal review.
- Open minor issue: bid-line validation messages appear under "Product offered" instead of the field at fault.

Full detail: [TESTING_REPORT.md](TESTING_REPORT.md), [docs/SECURITY.md](SECURITY.md) and the Roadmap in the [README](../README.md).

## 9. Who decides

The project owner approves releases, tags, pushes to `main`, and any change to the rules in section 4. Ask before adding a new external service, database or paid dependency.
