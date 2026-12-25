# Byapari: system architecture

Version 0.0.1 (initial development release). This document describes the code as it is in this repository; anything planned is labelled as such.

## 1. Project overview

Byapari is a Nepal-focused marketplace with two separate ways to buy:

1. **Shopping (e-commerce).** Customers browse products from verified sellers, add them to a cart, check out with a Nepal address, pay and track the order.
2. **Procurement (reverse bidding).** A buyer (an individual or an organization) posts a requirement. Matched vendors submit sealed quotations. The buyer evaluates and compares them, awards one vendor, and the platform issues a purchase order. The PO then runs through goods receipt, invoicing and payment.

The two flows share users, vendors, the catalog of categories, notifications and the admin console. They do **not** share carts, orders or payments: a procurement award never goes through the shopping checkout.

The interface is English only. Amounts are NPR with Indian digit grouping (NPR 1,20,000). Addresses use province, district, municipality / rural municipality and ward.

## 2. Business objectives

- Give Nepali shoppers a trustworthy marketplace: verified sellers, approved listings and server-verified payments.
- Give businesses, schools, hospitals, NGOs and government offices a transparent way to buy in bulk: sealed bids, weighted evaluation, approvals, POs and an audit trail.
- Give sellers and suppliers one account to sell retail and to quote for bulk requirements.

## 3. Platform capabilities (implemented)

| Area | Capabilities |
|---|---|
| Shopping | Categories (18 top-level), search with suggestions, filters, product pages with gallery, variants, bulk price tiers and minimum order quantity, Q&A, reviews from verified buyers, wishlist, compare, cart, coupons, checkout, 10-status order flow with tracking, returns and refunds |
| Procurement | RFQ, sealed bid, reverse auction, RFP and direct methods; multi-line requirements; vendor matching and invitations; clarifications; amendments; sealed and versioned quotations; weighted technical and commercial evaluation; shortlisting; negotiation rounds; multi-level award approval; PO, goods receipt (GRN), invoice and payment; vendor rating |
| Vendors | Registration, document upload, verification workflow, seller staff, product catalog management, order fulfilment, opportunities and bids |
| Organizations | Registration, verification, departments and budgets, staff with procurement roles |
| Admin | Users and roles, vendor and organization verification, listing approval, categories, brands and coupons, all orders, support tickets and disputes, settings (fees, banners, policies, VAT, payment methods), reports (CSV, Excel, PDF), audit log |
| Payments | Cash on delivery and bank transfer work. eSewa and Khalti adapters are implemented but **disabled until merchant credentials are configured**. Fonepay and cards are **not implemented**. |
| Notifications | In-app notifications work. Email goes through an outbox and is sent only when SMTP is configured. SMS and push are not implemented. |

## 4. Technology stack

| Layer | Technology (versions from `package.json`) |
|---|---|
| Web client | React 18, TypeScript 5, Vite 6, Tailwind CSS 4, React Router 6, lucide-react icons, Firebase JS SDK 11 (Authentication only, used when Firebase is configured) |
| API server | Node.js 22.12 or newer, Express 4, TypeScript run with `tsx`, zod validation, helmet, cors, express-rate-limit, multer, bcryptjs, jsonwebtoken, pdfkit (PDFs), exceljs (Excel), nodemailer (SMTP) |
| Shared code | `shared/`: domain types, zod schemas, roles and permissions, price and score calculations, Nepal location data. Imported by both sides; the server is authoritative. |
| Database | **PostgreSQL** behind the `PostgresStore` adapter (default). `DATA_MODE=local`: a single JSON file (`data/db.json`). **Firebase mode:** Cloud Firestore through the Firebase Admin SDK (`FirestoreStore`). The mode is chosen at start-up. |
| File storage | Local mode: `data/uploads/`. Firebase mode: Cloud Storage bucket (`uploads/` prefix). |
| Auth | Local mode: email and password (bcrypt) with signed JWTs. Firebase mode: Firebase Authentication ID tokens verified on the server. |
| Tests | Vitest and supertest (server). |
| Hosting (prepared, not yet deployed) | `firebase.json` for Firebase Hosting with a Cloud Run rewrite; or any Node host running `npm start`. See `DEPLOYMENT_GUIDE.md`. |

## 5. Architecture overview

```mermaid
flowchart LR
  subgraph Browser
    SPA["React SPA (web/)<br/>Vite build, React Router"]
  end
  subgraph Server["Node API (server/)"]
    MW["Express middleware<br/>helmet · cors · rate limit · JSON 1 MB · authenticate"]
    R["Route modules<br/>auth · catalog · shop · vendors · orgs · files<br/>requirements · bids · evaluation · fulfilment · tickets · admin"]
    L["Services<br/>notify · audit · settings · payments · mailer · pdf · migrate"]
    S["Store interface<br/>get · list · set · update · delete · transaction"]
    W["Background timers<br/>deadline sweeper 60 s · outbox worker 30 s"]
  end
  subgraph Data
    J[("PostgreSQL<br/>one JSONB table per collection")]
    F[("Cloud Firestore")]
    U[("Uploads: data/uploads<br/>or Cloud Storage")]
  end
  subgraph External["External services (need credentials)"]
    E["eSewa ePay v2"]
    K["Khalti KPI v2"]
    M["SMTP server"]
    FA["Firebase Auth"]
  end
  SPA -- "HTTPS /api/* (Bearer token)" --> MW --> R --> L --> S
  W --> S
  S --> J
  S --> F
  R --> U
  L -- "server-to-server verify" --> E
  L -- "initiate + lookup" --> K
  L --> M
  SPA -. "sign-in (Firebase mode)" .-> FA
  MW -. "verifyIdToken" .-> FA
```

In development, Vite serves the SPA on port 5173 and proxies `/api` to the API on port 4000. In production, `npm start` runs the API, which also serves the built SPA from `web/dist` when that folder exists. Alternatively, Firebase Hosting serves the SPA and rewrites `/api/**` to a Cloud Run service.

### Frontend and backend interaction

```mermaid
sequenceDiagram
  participant B as Browser (React)
  participant A as API (Express)
  participant D as Store
  B->>A: GET /api/auth/config (public settings, auth mode)
  B->>A: POST /api/auth/login {email, password}
  A->>D: find user by email, bcrypt compare
  A-->>B: {token, user}
  Note over B: token kept in localStorage ("ph_token")
  B->>A: GET /api/orders (Authorization: Bearer token)
  A->>A: authenticate → load user → check permission / ownership
  A->>D: query
  A-->>B: JSON (paginated {items,total,page,pageSize})
  Note over A,B: Errors are JSON {error, details?} with 400/401/403/404/409/422/429/500
```

## 6. Frontend architecture

- **Entry:** `web/src/main.tsx` → `App.tsx` (routes). Providers: `AuthProvider` (`lib/auth.tsx`: user, permissions, public config) and a toast provider.
- **Layouts:** `PublicLayout` (header with search and suggestions, main menu, cart, wishlist, notifications, footer) and `DashboardLayout` (role-specific side navigation) in `components/layout.tsx`.
- **Route groups:**
  - public: `/`, `/shop`, `/product/:slug`, `/store/:slug`, `/categories`, `/bulk-procurement`, `/suppliers`, `/how-it-works`, `/about`, `/help`, `/terms`, `/privacy`, `/returns`, plus the sign-in pages
  - customer: `/cart`, `/checkout`, `/payment/*`, `/account/*`, `/support/*`, `/notifications`, `/reports`, `/purchase-orders/:id`
  - procurement: `/procurement/*`
  - vendor: `/vendor/*`
  - finance: `/finance/*`
  - organization: `/org`
  - admin: `/admin/*`, `/admin/support/*`
- **Route guards:**
  - `RequireAuth` sends signed-out users to `/login?next=…`; the `next` value is restricted to same-site paths.
  - Dashboard routes also check a permission from `shared/roles.ts`.
  - These guards only decide what to show; the API enforces every rule again.
- **Data access:**
  - `lib/api.ts` wraps `fetch` and adds the bearer token.
  - `lib/hooks.ts` provides `useApi` (loading, error and reload) and `useAction` (busy state, field errors).
  - There is no client-side cache library.
- **UI kit:** `components/ui.tsx` provides Button, Card, Field, Input, Select, Modal, Tabs, Badge, StatusBadge, Notice, Empty, Spinner, ErrorBox, Pagination, Stat and confirm dialogs. Domain components are `product.tsx`, `nepal.tsx` (location picker) and `fees.tsx` (fee notices).
- **Styling:** Tailwind CSS 4 with theme tokens in `index.css`: navy `#173B65`, blue `#2878B5`, red `#DC4545`, background `#F5F7FA`.
- **Formatting:** `lib/format.ts` provides `money()` (NPR, `en-IN` grouping), dates and labels.

## 7. Backend architecture

- **Start-up (`server/src/index.ts`):**
  1. Initialise the store.
  2. Optionally seed demo data. This only happens outside production, or when explicitly allowed.
  3. Run the idempotent migration (`lib/migrate.ts`).
  4. Create the Express app.
  5. Start two timers: the deadline sweeper (every 60 s) and the email outbox worker (every 30 s).
- **App (`server/src/app.ts`):**
  - Middleware runs in this order: helmet (CSP in production), CORS (restricted to `APP_URL` in production), JSON body limited to 1 MB, a rate limit on `/api` (600 requests per minute per IP), and `authenticate`.
  - Then come the twelve route modules and the error handler. When `web/dist` exists, the app also serves the SPA.
- **Routes:**
  - Each module is an Express `Router`.
  - Guards are `requireAuth` and `requirePerm(...permissions)`. Ownership and organization checks happen inside handlers, e.g. `procurementAccess.ts` and `loadOrderFor` in `shop.ts`.
  - Inputs are validated with zod schemas from `shared/schemas.ts`.
- **Services (`server/src/lib`):**
  - `core.ts`: HTTP errors, async handler, clock, ids, gap-free reference numbers, pagination
  - `services.ts`: settings with defaults, `notify` (in-app plus outbox), `audit`, role lookups
  - `payments.ts`: gateway adapters
  - `mailer.ts`: SMTP outbox worker
  - `pdf.ts`: invoice, PO, comparative statement and report PDFs
  - `migrate.ts`: data upgrades
  - `firebaseAdmin.ts`: Admin SDK initialisation
- **Store (`server/src/db`):**
  - The `Store` interface (`store.ts`) has three implementations: `PostgresStore` (default), `LocalStore` (JSON file; in-memory with debounced writes and a process lock) and `FirestoreStore` (Admin SDK).
  - Transactions buffer writes and commit them together.
- **Scripts:**
  - `seed/run.ts` loads demo data (refused in production).
  - `scripts/create-admin.ts` creates the first Super Admin.
  - `scripts/init-catalog.ts` loads the 18 standard categories without demo data.

## 8. Database architecture

The database is document-oriented, with one collection per entity type and 37 collections in all (`COLLECTIONS` in `server/src/db/store.ts`). Relationships are by id fields, such as `vendorId`, `requirementId` and `purchaseOrderId`; nothing enforces foreign keys at the database level, so the API maintains integrity. Full field lists, relationships, indexes and rules are in `DATABASE_SCHEMA.md`.

```mermaid
erDiagram
  USERS ||--o{ ORDERS : places
  USERS ||--o| VENDORS : owns
  USERS }o--o| ORGANIZATIONS : "member of"
  ORGANIZATIONS ||--o{ ORGANIZATIONMEMBERS : has
  VENDORS ||--o{ PRODUCTS : lists
  VENDORS ||--o{ VENDORDOCUMENTS : uploads
  CATEGORIES ||--o{ PRODUCTS : classifies
  PRODUCTS ||--o{ REVIEWS : has
  PRODUCTS ||--o{ PRODUCTQUESTIONS : has
  ORDERS ||--o{ PAYMENTS : "paid by"
  ORDERS ||--o{ REFUNDS : may_have
  USERS ||--o{ REQUIREMENTS : posts
  ORGANIZATIONS ||--o{ REQUIREMENTS : owns
  REQUIREMENTS ||--o{ REQUIREMENTINVITATIONS : invites
  REQUIREMENTS ||--o{ BIDS : receives
  VENDORS ||--o{ BIDS : submits
  BIDS ||--o{ BIDREVISIONS : versions
  BIDS ||--o{ CLARIFICATIONS : about
  REQUIREMENTS ||--o| EVALUATIONS : has
  BIDS ||--o{ EVALUATIONSCORES : scored_by
  REQUIREMENTS ||--o{ APPROVALS : needs
  REQUIREMENTS ||--o| PURCHASEORDERS : results_in
  PURCHASEORDERS ||--o{ GOODSRECEIPTS : received_by
  PURCHASEORDERS ||--o{ INVOICES : billed_by
  INVOICES ||--o{ PAYMENTS : "paid by"
  USERS ||--o{ TICKETS : raises
  USERS ||--o{ NOTIFICATIONS : receives
```

## 9. Authentication architecture

```mermaid
flowchart TD
  A[Request with Authorization: Bearer token] --> B{AUTH_MODE}
  B -- local --> C["jwt.verify (HS256, issuer byapari)"]
  C --> D[Load user by id]
  D --> E{tokenVersion matches?}
  E -- no --> X[Treated as signed out]
  E -- yes --> G[req.user = user]
  B -- firebase --> H[Firebase Admin verifyIdToken, revocation checked]
  H --> I{Profile exists for uid?}
  I -- no --> J[Create profile with CUSTOMER role only]
  I -- yes --> G
  J --> G
  G --> K{Route guard}
  K -- requireAuth --> L{status SUSPENDED?}
  L -- yes --> M[403]
  L -- no --> N[Handler]
  K -- "requirePerm(p)" --> O{role grants p?}
  O -- no --> M
  O -- yes --> N
  N --> P[Ownership / organization / sealed-bid checks in handler]
```

- **Local auth:**
  - Passwords are hashed with bcrypt (cost 10; 12 for `create-admin`).
  - The JWT is signed with `JWT_SECRET` (HS256, default lifetime 12 h).
  - Changing a role, suspending an account, resetting a password or choosing "log out everywhere" bumps `tokenVersion`, which revokes existing tokens.
  - Email verification and password reset tokens are stored only as SHA-256 hashes, are single-use and expire.
  - Auth routes are rate-limited (30 requests per 15 minutes).
- **Firebase auth:**
  - The browser signs in with the Firebase SDK and sends the ID token.
  - The first sign-in creates a Customer profile. Only admins grant other roles.
- In production with local auth, the server refuses to start if `JWT_SECRET` is missing, shorter than 32 characters, or still the `.env.example` placeholder.

## 10. Authorization and roles

Roles and permissions are defined once in `shared/roles.ts`. A user can hold several roles.

| Role (label) | Purpose | Key permissions |
|---|---|---|
| Guest (signed out) | Browse shop, categories, public requirements, supplier directory | none |
| Customer | Shop; act as an **individual buyer** in procurement | shop:buy, requirement:create/publish, bid:open, evaluation:score, award:recommend/approve, po:manage, grn:record, vendor:register, org:create |
| Organization Admin | Manage the organization, departments, budgets and staff; buy | buyer permissions + org:manage, report:view |
| Procurement Staff (`PROCUREMENT_OFFICER`) | Create and run requirements for the organization | requirement:create/publish, bid:open, award:recommend, po:manage, grn:record |
| Approving Authority | Approve requirement publication and awards | requirement:approve, award:approve |
| Evaluation Committee | Score bids | evaluation:score, bid:open |
| Finance Officer | Invoices, payments, refunds | finance:manage, report:view |
| Delivery Staff | Update delivery status | delivery:update |
| Vendor | Sell and bid | vendor:register/bid, product:manage_own, order:fulfil_own, po:acknowledge, invoice:submit, delivery:update |
| Seller Staff (`VENDOR_STAFF`) | Added by a vendor owner; works on that vendor's listings, orders and bids | vendor:bid, product:manage_own, order:fulfil_own, delivery:update |
| Support Staff | Tickets, complaints and disputes; read orders | ticket:handle, order:view_any, report:view |
| Admin | Run the platform | everything except settings:manage |
| Super Admin | Everything, including platform settings | all |

Permissions are necessary but not sufficient. Handlers also check ownership (vendors touch only their own products, orders, bids and POs), organization isolation (one organization never sees another's records), sealed-bid rules and deadlines.

## 11. API structure

- Base path `/api`, JSON in and out, except file upload (multipart) and file, PDF, CSV and Excel downloads.
- Lists are paginated with `?page=&pageSize=` and return `{items, total, page, pageSize}`.
- Errors are `{error: string, details?: object}`. Validation errors return 422 with zod's `flatten()` output.
- There are 151 endpoints across 12 modules. Every endpoint is listed in `API_DOCUMENTATION.md`.
- `GET /api/health` returns `{ok, version, dataMode, authMode}`.

## 12. File storage architecture

- **Upload:** `POST /api/files` (multipart, one file, up to `MAX_UPLOAD_MB`, default 10 MB).
  - Allowed types are PDF, PNG, JPEG, WEBP, XLSX and DOCX. The declared type must match the file's magic bytes.
  - File names are sanitized.
- **Storage:** local disk `data/uploads/<userId>/<fileId>`, or Cloud Storage `uploads/<userId>/<fileId>`. The bucket rules deny all direct access.
- **Download:** `GET /api/files/:id` checks the file's scope, which is one of:
  - `PUBLIC`: product images
  - `PRIVATE`: owner and admins
  - `VENDOR`: that vendor's users
  - `REQUIREMENT`: buyers, plus invited or eligible vendors
  - `BID`: that vendor, and the buyer only after the bids are opened

  Downloads are sent with `X-Content-Type-Options: nosniff`.

## 13. Payment architecture

```mermaid
sequenceDiagram
  participant C as Customer browser
  participant A as API
  participant G as Gateway (eSewa / Khalti)
  C->>A: POST /api/orders/checkout {addressId, deliveryMethod, paymentMethod, idempotencyKey}
  A->>A: re-price cart on server (tiers, MOQ, coupon, VAT, shipping), split per vendor, reserve stock
  A->>A: create orders (PENDING) + payment record (PENDING)
  alt COD
    A-->>C: orders + "pay cash on delivery"
    Note over A: payment → PAID when the order is marked DELIVERED (seller) or receipt is confirmed (customer)
  else Bank transfer
    A-->>C: orders + transfer instructions
    Note over A: finance confirms via POST /api/payments/:id/confirm
  else eSewa (only if ESEWA_* configured)
    A-->>C: signed form (HMAC-SHA256 over total_amount, transaction_uuid, product_code)
    C->>G: auto-submit form, pay
    G-->>C: redirect /payment/esewa/success?data=…
    C->>A: POST /api/payments/esewa/verify {data}
    A->>A: check signature, transaction id, amount
    A->>G: GET transaction status API (server to server)
    G-->>A: COMPLETE?
    A-->>C: ok → payment + orders PAID
  else Khalti (only if KHALTI_SECRET_KEY configured)
    A->>G: POST epayment/initiate (server)
    A-->>C: redirectUrl
    C->>G: pay
    G-->>C: redirect /payment/khalti/return?pidx=…
    C->>A: POST /api/payments/khalti/verify {pidx}
    A->>G: POST epayment/lookup (server)
    A-->>C: ok if Completed and amount matches
  end
```

- The browser never marks anything as paid.
- A payment's `configured` flag comes from server environment variables only. Methods that are not configured cannot be enabled in settings and are rejected at checkout.
- Fonepay and card payments return HTTP 503 (not implemented).
- Procurement payments are handled separately: finance records payments against vendor invoices, with unique bank references.

## 14. Notification architecture

- `notify(userIds, {event, title, body, link, email?, sms?})` writes an in-app `notifications` document per user. When email is requested and email is enabled in settings, it also queues an `outbox` message.
- **Outbox worker** (`lib/mailer.ts`, every 30 s):
  - When `SMTP_HOST` and `MAIL_FROM` are set, it sends queued email with nodemailer and marks it `SENT` only after the SMTP server accepts it.
  - Failed sends are retried, and a message becomes `FAILED` after 5 attempts. If email is disabled in settings, messages are marked `SKIPPED`.
  - Without SMTP, messages stay `QUEUED`. Admin → Notifications shows the queue and the SMTP status.
- SMS is queued as an intent only; no SMS provider is integrated. Push notifications (FCM) are not implemented.

## 15. Workflows

### Normal e-commerce order

```mermaid
stateDiagram-v2
  [*] --> PENDING: checkout (server re-prices, reserves stock)
  PENDING --> CONFIRMED: seller
  PENDING --> CANCELLED: customer or seller (stock restored)
  CONFIRMED --> PROCESSING: seller
  CONFIRMED --> CANCELLED
  PROCESSING --> PACKED: seller
  PROCESSING --> CANCELLED
  PACKED --> SHIPPED: seller (courier required, tracking optional)
  SHIPPED --> OUT_FOR_DELIVERY: seller / delivery staff
  SHIPPED --> DELIVERED: seller, or customer confirms receipt
  OUT_FOR_DELIVERY --> DELIVERED
  DELIVERED --> RETURN_REQUESTED: customer, within return window, with reason (creates refund request)
  RETURN_REQUESTED --> RETURNED: seller
  RETURNED --> REFUNDED: finance pays the refund
  DELIVERED --> [*]
```

New listings are created as `PENDING_REVIEW` and only become visible after an admin approves them, unless approval is switched off in settings.

### Reverse bidding procurement

```mermaid
flowchart TD
  A[Buyer drafts requirement: items, specs, delivery, deadline, weights] --> B{Organization?}
  B -- yes --> C[Submit for approval: budget check] --> D{Approving authority}
  D -- reject --> A
  D -- approve --> E
  B -- no --> E[Publish]
  E --> F[Vendor matching: category, service area, verification → invitations]
  F --> G[Vendors ask questions, submit sealed, versioned quotations]
  G --> H{Deadline reached or closed early}
  H --> I[Bids locked; opened to buyer]
  I --> J[Technical and commercial evaluation: committee scores, weighted ranking]
  J --> K[Shortlist / reject / clarification]
  K --> L{Negotiation round?}
  L -- yes --> M[Shortlisted vendors may only lower their price] --> J
  L -- no --> N[Recommend award with justification]
  N --> O{Approval: level 1, level 2 above NPR 1,000,000, separation of duties}
  O -- approved --> P[Award: winner AWARDED, others NOT_SELECTED]
  P --> Q[Purchase order: issue → vendor acknowledges → dispatch]
  Q --> R[Goods receipt notes: accepted + rejected = received]
  R --> S[Buyer confirms or approves exception → COMPLETED; buyer rates vendor]
  S --> T[Vendor invoice ≤ accepted value → finance approves → payment]
```

### Vendor workflow

```mermaid
flowchart LR
  R[Register account] --> P[Create business profile] --> D[Upload documents] --> S[Submit]
  S --> V{Admin review}
  V -- documents requested --> D
  V -- rejected --> P
  V -- verified --> OK[Verified vendor]
  OK --> L[List products → admin approval → live]
  OK --> O[Fulfil orders: confirm, pack, ship with courier]
  OK --> B[Browse opportunities → quote → negotiate → PO → invoice]
  OK --> T[Add seller staff]
```

### Admin workflow

```mermaid
flowchart LR
  Q[Dashboard queues] --> V[Verify vendors and organizations]
  Q --> P[Approve or reject listings]
  Q --> T[Handle tickets and disputes]
  Q --> F[Confirm bank-transfer payments]
  S[Settings] --> S1[Fees, VAT, return window, banners, policies, payment methods]
  U[Users] --> U1[Roles, suspend / reactivate]
  R[Reports] --> R1[CSV, Excel, PDF]
  A[Audit log: read-only]
```

Admins cannot edit quotations, scores or award decisions, and cannot create reviews. No API exists for any of these.

## 16. Security architecture (summary)

See `SECURITY.md` for detail. In brief:

- The server is authoritative for prices, totals, payment status, deadlines and permissions.
- Firestore and Storage rules deny all direct client access.
- Inputs are validated with zod. Uploads are type-sniffed.
- Rate limits apply. helmet sets the HTTP headers.
- The audit log is append-only.
- Secrets are read only from server environment variables, and `/api/auth/config` exposes only public values.

## 17. Scalability considerations

- **One app process:** the timers and uploaded files belong to one container, and some lists are still filtered in memory. Move those before running several app containers against the same PostgreSQL.
- **Firestore mode** scales storage. However, many list endpoints still load a collection (or a coarse filtered subset) and then filter and paginate in memory, which needs to become indexed queries with cursor pagination as data grows.
- **Background timers** run inside the API process. With several instances, each one runs the sweeper and outbox worker. The operations are idempotent, but the work is duplicated, so a scheduled job is better at scale.
- **Uploads** are buffered in memory up to the size limit.

## 18. Performance considerations

- The web bundle is about 548 kB minified (148 kB gzipped) as a single chunk. Splitting the code by route is the main improvement available.
- There is no server-side caching. Reports and dashboards compute on request.
- Product images are served through the API, which checks access. A CDN for public images is a future improvement.

## 19. External integrations

| Integration | State |
|---|---|
| Firebase Auth, Firestore, Storage | Adapter implemented; **not yet run against a live project** |
| eSewa ePay v2 | Implemented; **BLOCKED: merchant credentials and sandbox testing required** |
| Khalti KPI v2 | Implemented; **BLOCKED: secret key and sandbox testing required** |
| Fonepay, card gateway | **Not implemented** |
| SMTP email | Implemented; **BLOCKED: SMTP account required** |
| SMS, push (FCM) | Not implemented |
| Courier APIs | Not implemented (tracking entered manually) |

## 20. Known limitations

- Guest checkout is not supported: guests can browse, but must sign in to buy.
- Procurement awards go to one vendor for the whole requirement; partial award per line is not supported.
- RFP is not a true two-envelope process.
- Platform fees are displayed and written into PO terms but not billed.
- Abandoned online payments (since 0.0.2) are resolved by a sweep every 5 minutes (`server/src/lib/orderPayments.ts`): after the time limit in Settings (default 30 minutes) the server asks eSewa/Khalti; it cancels and releases stock only when the gateway confirms the payment was not made. While the gateway is unreachable or pending, stock stays reserved (finance is told after a day). This logic has been tested only against simulated gateway replies.
- Vendor notifications go to the vendor owner, not to seller staff.
- Sessions use a bearer token in `localStorage`. httpOnly cookies would be stronger.
- Dependency advisories are open; see `SECURITY.md`.

## 21. Future architectural improvements

1. Compile the server to JavaScript for production instead of running TypeScript through `tsx`.
2. Indexed, cursor-paginated Firestore queries; move timers to Cloud Scheduler or a job queue.
3. httpOnly cookie sessions with CSRF protection.
4. Route-based code splitting; a CDN for public images.
5. Upgrade React Router to v7 and zod to v4 (both are major versions) to close the open advisories.
6. Error monitoring (for example Sentry) and structured logging.
7. Fonepay, cards, SMS and courier integrations once merchant agreements exist.
