# Byapari audit checklist (against the Nepal marketplace + procurement spec)

Audit date: 6 Dec 2026, run before this round of work. The status columns show the state before the work started; the **Done in this pass** column was added afterwards. For final status, see `IMPLEMENTATION_REPORT.md`. The v0.0.1 release status (feature matrix and test results) is in [TESTING_REPORT.md](TESTING_REPORT.md).

## Platform and design
| Item | Before | Done in this pass |
|---|---|---|
| Brand name | Missing: was "ProcureHub" | Renamed to **Byapari** across the UI, PDFs, settings, seed, docs and package names |
| Colour palette (#173B65 / #2878B5 / #DC4545 / #F5F7FA …) | Incomplete: navy/teal theme | Theme tokens replaced with the specified palette |
| English-only UI, NPR currency with Indian grouping (1,20,000) | Working | Kept |
| Main navigation: Home, Shop Products, Categories, Bulk Procurement, Post a Requirement, Find Suppliers, How It Works, About, Help | Incomplete: Shop / For vendors / Post only | Full primary nav, mobile drawer, wishlist icon |
| Info pages: How It Works, About, Help & Support / Contact, Terms, Privacy, Return policy | Missing | Built; policies are editable in admin settings |

## Nepal localization
| Item | Before | Done |
|---|---|---|
| Provinces, districts, municipalities, ward | Missing: free-text city | Shared dataset `shared/nepal.ts`: 7 provinces and 77 districts with municipality lists for major districts, plus a free-text fallback |
| Structured address: province / district / municipality / ward / street / landmark | Missing | Address model and forms updated (checkout, saved addresses) |
| Nepal phone validation | Incomplete: generic regex | `98/97xxxxxxxx` mobiles and landlines, optional +977 |
| Nepal-relevant categories (18) | Incomplete: 6 categories | Seed expanded to the 18 spec categories |

## E-commerce
| Item | Before | Done |
|---|---|---|
| Catalog, search, filters, sorting, pagination | Working | Added discount, on-sale, bulk-pricing and featured filters; "popular" and "biggest discount" sorts; search suggestions (no seller filter; seller stores are browsable from Find Suppliers) |
| Product card (image, brand, NPR, discount, stock, seller, rating, wishlist, add to cart) | Incomplete | Completed |
| Product page: gallery, zoom, variants, reviews, related | Incomplete: no gallery or zoom, no Q&A | Gallery with zoom, **Ask Seller Q&A**, recently viewed |
| Cart, coupon, server-side totals | Working | Kept |
| Checkout with Nepal address and delivery method | Incomplete | Structured address form and fee display |
| Guest checkout | Missing | **Not done**: sign-in is required (deliberate; see report) |
| Order statuses: Pending → Confirmed → Processing → Packed → Shipped → Out for Delivery → Delivered, plus Cancelled / Returned / Refunded | Incomplete: 8 statuses | 10-status flow with tracking number, courier and delivery confirmation |
| Order tracking and timeline | Incomplete | Tracking info and timeline on the order page |
| Product approval by admin | Missing | New and edited listings are **PENDING_REVIEW** until approved; approve/reject UI in admin |
| Wholesale / bulk price tiers and minimum order quantity | Missing | Price tiers and MOQ, enforced on the server |
| Homepage sections (best-selling, new arrivals, offers, brands, sellers, recently viewed, procurement band) | Incomplete | Built; banners editable in admin |
| Unified order history (shopping + procurement) | Missing | "My orders" has a transaction-type filter |

## Payments
| Item | Before | Done |
|---|---|---|
| COD, manual bank transfer | Working | Kept |
| eSewa | Missing: stub | **ePay v2 adapter**: signed form, signature check on return, server-side status API check. Disabled until credentials are set |
| Khalti | Missing: stub | **KPI v2 adapter**: initiate, then server-side lookup. Disabled until a key is set |
| Fonepay, cards | Missing | Still not implemented: needs merchant agreement and documentation |

## Procurement
| Item | Before | Done |
|---|---|---|
| RFQ / sealed bid / reverse auction / RFP / direct, deadlines, sealed access, versions | Working | Kept |
| Multiple line items per requirement | Missing | Requirements take `items[]`; vendors price each line; PO carries every line |
| Subcategory, unit, preferred brand, alternatives allowed, minimum specs | Incomplete | Added |
| Shortlisting, rejecting quotations | Missing | Added (buyer actions, vendor notified) |
| Clarification request to one vendor | Missing: only vendor→buyer Q&A | Added buyer→vendor clarification thread |
| Negotiation (revised offer from shortlisted vendors) | Missing | Buyer opens a negotiation round; shortlisted vendors may submit a revised price until its deadline |
| Award, PO, GRN, invoice, payment | Working | Kept |
| Partial award across vendors per line | Missing | **Not done** (see report) |
| Public "Bulk Procurement" browse page | Missing | Public list of open public requirements |
| Find Suppliers directory | Missing (API only) | Public page with category and location filters |

## Vendors and organizations
| Item | Before | Done |
|---|---|---|
| Vendor registration, documents, verification | Working | Province/district added; admin can **request more documents** |
| Vendor dashboard: won, lost, shortlisted, awarded value | Incomplete | Stats and filters added |
| Organization verification | Missing | Org status (unverified / submitted / verified / rejected) with documents; admin review |
| Buyer account types (hospital, hotel, contractor, municipality …) | Incomplete | Organization types expanded |

## Admin, trust and communication
| Item | Before | Done |
|---|---|---|
| Users, vendors, catalog, orders, reports, audit, settings | Working | Kept |
| Disputes, complaints, support tickets | Missing | `tickets` collection: customer/vendor/buyer raise; support staff and admin respond and resolve |
| Support Staff role | Missing | `SUPPORT_STAFF` role added |
| Settings: taxes, seller/listing/procurement/award fees, banners, policies, email/SMS toggles | Incomplete | Added; fees shown before confirming |
| Email delivery | Incomplete: queued only | SMTP worker (nodemailer): outbox marked SENT only after the provider accepts. SMS provider interface only |
| Report PDF export | Missing (CSV/XLSX only) | PDF export added |
| Seller ratings from buyers | Incomplete | Buyer rates the vendor on PO completion |
| FCM push | Missing | **Not done** |
