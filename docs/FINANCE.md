# Marketplace finance: invoices, commission, delivery & COD, settlements (v0.0.2)

How money is tracked for shopping orders. Reverse bidding / procurement money (purchase orders and vendor invoices) is separate and unchanged.

Code: `shared/finance.ts` (types and pure calculations), `server/src/lib/finance.ts` (engine), `server/src/lib/ledger.ts` (ledger writer), `server/src/routes/finance.ts` (API), `server/src/lib/pdf.ts` (invoice and statement PDFs). Tests: `server/test/finance.test.ts`.

> **Accountant review needed.** The accounting model below is a reasonable marketplace design, but it has not been reviewed by a Nepali chartered accountant. Before real trading, have one confirm the invoice wording ("Invoice" vs "Tax Invoice", who is the seller of record), VAT treatment of commission and delivery charges, and the account mapping.

## 1. Orders and the customer invoice

- One checkout can contain several sellers. Each seller gets its own order (`ORD-YYYY-NNNNN`); the orders share a `checkoutId`.
- **One customer invoice per checkout** (`CI-YYYY-NNNNN`, collection `customerInvoices`), with a section per seller (name, PAN/VAT, address) and its lines: product, SKU, quantity, unit price, subtotal, product discount, coupon discount, VAT %, VAT, amount; then delivery charge, COD charge and grand total, payment method and status, order status.
- Issued automatically when **every** non-cancelled order in the checkout reaches the configured stage (`invoice.stage`: `CONFIRMED` (default) or `DELIVERED`). Its numbers never change afterwards; payment and order status on the PDF are shown as of the download time.
- **The invoice never shows commission, seller earnings or platform margin.**
- Title, legal name, address, PAN/VAT, phone, email, logo and footer: Finance → Commission → *Finance and invoice settings*.
- Customer: own invoices only. Finance and admins: any. Sellers do not get the combined customer invoice (they still have the per-order summary PDF).

## 2. Commission

- Rules (`commissionRules`) are **append-only and versioned**: platform default (percentage), per vendor, or per product (authorised override); percentage or fixed NPR per item; each has `effectiveFrom`.
- Most specific wins: **product > vendor > platform**, using the latest rule already in effect when the order is placed.
- A new rate applies to **future orders only**. Back-dating is refused; a rule already in effect cannot be deleted (a scheduled one can be withdrawn). Changing *Commission %* in Admin → Settings adds a new platform rule.
- At checkout every line stores an immutable **commission snapshot** (rule id, source, type, rate, base, amount, seller earning, coupon funding). Later rate changes never touch existing orders.

**Formula.** Commission = commission base × rate / 100 (or fixed × quantity). Seller earning = line total − commission − deductions.

**Commission base** (`finance.commissionBase`):

| Setting | Base |
|---|---|
| `NET_EXCL_TAX` (default) | price × qty − product discount − coupon share, **excluding VAT** |
| `NET_INCL_TAX` | the same, including VAT |
| `GROSS_EXCL_TAX` | price × qty before discounts, excluding VAT |

Delivery and COD charges are **never** in the base.

**Coupons** (`finance.couponFundedBy`): `PLATFORM` (default): the seller is paid as if there were no coupon; the platform bears it (`COUPON_EXPENSE`). `VENDOR`: the seller bears it.

Earlier orders (before this module) are backfilled at start-up with their stored commission as the historical rate and coupons treated as seller-funded (as they effectively were).

## 3. Ledger (audit trail of money)

Collection `ledgerEntries`: double-entry, append-only. Each entry has a unique id derived from its business key (e.g. `commission:{orderId}`, `refund:{refundId}`, `stl-paid:{settlementId}`), so the same event can never be booked twice. Every entry's postings sum to zero. Corrections are new entries; nothing is edited or deleted.

Accounts (debit positive, credit negative):

| Account | Meaning |
|---|---|
| `CASH` | Money actually in the platform's account |
| `CUSTOMER_DEPOSITS` | Customer money received for orders not yet delivered |
| `COD_RECEIVABLE` | COD cash held by a delivery partner (per partner) |
| `VENDOR_PAYABLE` | What the platform owes each seller (credit) or the seller owes (debit) |
| `VENDOR_PAYOUT_PENDING` | Approved settlements not yet paid |
| `PARTNER_PAYABLE` | Owed to delivery partners |
| `COMMISSION_REVENUE`, `DELIVERY_REVENUE`, `COD_CHARGE_REVENUE` | Platform revenue |
| `DELIVERY_EXPENSE`, `COUPON_EXPENSE`, `ADJUSTMENTS`, `ROUNDING` | Platform costs |

Events: order created, payment received, COD collected, COD remitted, order delivered (revenue), commission earned, delivery fee charged, refund issued, payout approved / reversed / completed, partner payment, manual adjustment.

**Revenue is recognised at delivery.** Prepaid money waits in `CUSTOMER_DEPOSITS` until then; a refund before delivery simply returns it.

## 4. Delivery and COD

Each order has a delivery record (`deliveries`, same id as the order). Who delivers is chosen **per order**:

- **Seller-managed** (default): the seller keeps the customer's delivery charge and COD cash. Because the seller holds the cash, the commission is owed by the seller and deducted in settlement.
- **Platform-managed**: finance assigns a delivery partner (Finance → Delivery & COD). The platform keeps the customer's delivery and COD charges and pays the partner. Once assigned, the seller cannot switch it back.

Tracked per order: customer delivery charge, COD charge, partner charge, COD collection fee, pickup / return / failed-delivery / additional fees, partner, tracking number, status, COD expected / collected / remitted, delivery profit or loss.

Partner charges come from **delivery rates** (partner, district or province, weight range, order value range; the most specific match wins) and the partner's fee settings; finance can override them. Charges are booked when the delivery ends; later corrections book only the difference and need a reason.

**COD reconciliation.** Expected COD is never cash. When the partner hands over money, finance records a **remittance** (partner reference, orders, deductions, amount received; order amounts − deductions must equal the amount received; a reference can be used once per partner). Only then does it move to `CASH`. Until it is remitted, the seller's money from that order is not settleable.

**Failed delivery** (Finance → Delivery & COD → Manage → *Delivery failed*): order cancelled, stock returned, failure and return fees booked, and a paid order gets a refund request.

## 5. Refunds, returns, partial deliveries

- Refunds list the lines/quantities and charges refunded. The server prevents refunding more than was bought.
- Finance can raise a partial refund for any order (damaged item, missing item = partial delivery, goodwill). Order payment status becomes `PARTIALLY_REFUNDED` until everything is refunded.
- After delivery the seller bears refunded items; commission on them is returned to the seller if `finance.refundCommissionOnReturn` (default on); a platform coupon subsidy is reversed.
- Cancelling a paid order before delivery creates a full refund request automatically.

## 6. Settlement eligibility

A seller's ledger line can be settled only when its order is: **delivered and the return window has closed** (Admin → Settings → *Return window*, default 7 days), **no return or refund in progress, no open dispute ticket** on the order, and for platform COD the **courier has remitted the cash**. Cancelled / returned / refunded orders are eligible immediately (to net out what was already booked). Adjustments without an order are always eligible.

## 7. Settlements and payouts

- Schedule per platform (`finance.settlementSchedule`: weekly (default), monthly or manual) with per-vendor overrides, plus minimum payout and holds (Finance → Vendor settlements → Vendor balances → Payout settings). Periods use Nepal time; weeks start on the configured day.
- The server checks every hour and creates a statement for the **last completed period** (`STL-YYYY-NNNNN`) per vendor, once. Below the minimum: nothing created; the balance **carries forward** and appears as "carried over" lines next time. Finance can also create a settlement manually at any time (shown as a draft).
- Net = eligible sales − commission − refunds − COD kept by seller − deductions + adjustments (+ previous balance carried over). It can be negative when the seller owes the platform.
- Each ledger line belongs to one settlement only (claim records in `idempotency`), so the same sale can never be paid twice. Rejecting a settlement releases its lines.
- Statuses: Draft → Pending review → Approved → Processing → Paid; On hold and Rejected (reasons required).
- **Approval** requires the vendor's payout account (bank, eSewa or Khalti ID), entered by the vendor and **verified by finance**; a changed account must be verified again. A vendor cannot act on their own settlement.
- **Paid** is recorded only with the payout method, the bank/wallet transaction reference and a tick confirming it was checked in the statement. A transaction reference can be used for one payout only, and a settlement can be paid once.
- **Nothing is transferred by this system.** eSewa / Khalti / bank payouts are made outside it and then recorded. Generating or downloading a statement never moves money.

## 8. Dashboards and reports

- **Finance → Marketplace finance:** GMV, customer order value, delivered and net eligible sales, commission / delivery / COD-charge revenue vs delivery cost, coupons and adjustments, platform net, cash collected, refunds, payouts, vendor payable, approved-unpaid payouts, pending COD remittances, partner payable, outstanding settlements, per-vendor table. Filters: dates, vendor, payment method, who delivered. Sales, cash, revenue and liabilities are shown separately.
- Reports (CSV / Excel / PDF): commission per line, settlements, delivery profit and loss, COD reconciliation, full ledger. Every export is audited.
- **Vendor → Earnings & payouts** (own data only): total and delivered sales, cancelled / returned orders, commission rate and total, refund deductions, pending earnings, available balance, amount in settlement and paid, next statement date, payout account, settlements with statement PDFs, orders with commission (CSV / Excel), and why money is waiting.

## 9. Permissions (enforced by the server)

| Permission | Who | Allows |
|---|---|---|
| `finance:manage` | Finance officer, Admin, Super Admin | Finance pages, reports, deliveries, partners, remittances, refunds, any customer invoice |
| `finance:payout` | Finance officer, Admin, Super Admin | Create / approve / pay settlements, adjustments, payout settings, partner payments |
| `commission:manage` | Admin, Super Admin | Commission rules, finance and invoice settings |
| `vendor:finance_own` | Vendor | Own finance dashboard, settlements, statements, payout account |
| (owner) | Customer | Own customer invoices only |

## 10. Settings reference (`settings.finance`, `settings.invoice`)

`commissionBase`, `couponFundedBy`, `refundCommissionOnReturn` (true), `codCharge` (NPR per seller order paid by COD, default 0), `settlementSchedule`, `weekStartsOn` (1 = Monday), `minimumPayout` (1000); `invoice.title`, `stage`, `legalName`, `address`, `panVat`, `phone`, `email`, `logoFileId`, `footer`.
