# Byapari user guide (v0.0.1)

Byapari has two separate ways to buy:

- **Shop** (normal e-commerce): you pick listed products, pay the listed price, and the seller ships them.
- **Bulk procurement** (reverse bidding): you post what you need, verified vendors send quotations, and you choose one. That choice becomes a purchase order.

The two never mix. A shop order is never turned into a tender, and a tender never creates a shop order.

All prices are in Nepalese Rupees (NPR). Phone numbers use the Nepal format (`98XXXXXXXX`, or a landline such as `01-4480000`). Addresses use province, district, municipality, ward and street or tole.

> **Demo mode.** In a local development install, the login page has one-click demo accounts, and every seeded record is labelled **Sample data**. A real deployment has neither.

---

## 1. Visitors (not signed in)

You can browse without an account:

- **Shop**: search, filter by category, brand, price, rating, discount, stock and bulk pricing, and sort the results.
- **Product page**: specifications, variants, bulk price tiers, reviews from buyers whose order was delivered, and answered questions.
- **Compare**: put up to a few products side by side.
- **Store pages** (`/store/<name>`): a verified seller's profile and products.
- **Suppliers** (`/suppliers`): a directory of verified vendors.
- **Bulk procurement** (`/bulk-procurement`): public open tenders, without the buyer's confidential details.

To buy, ask a seller a question, or post a requirement, you need an account. Guest checkout is not available in v0.0.1.

## 2. Customers

**Signing in.** After 5 wrong passwords in a row, sign-in for that account is paused for 15 minutes and you get an email. Use **Forgot password?** to unlock it straight away.

**Create an account.** Go to **Register** and choose *Customer*. Use a Nepal mobile number and a password of at least 8 characters with a letter and a number. Then verify your email: open the link that is emailed to you. In development the link is shown on screen instead.

**Add an address.** Go to **Account → Addresses**. Choose a province, then a district from that province, then enter the municipality, ward (1–35), street or tole, an optional landmark and delivery instructions.

**Buy something:**
1. Add products to the **Cart**. Bulk tier prices apply automatically once you reach the tier quantity, and some products have a minimum order quantity.
2. Apply a coupon if you have one.
3. At **Checkout**, choose the address, delivery method (Standard, Express or Pickup) and a payment method. Only methods the platform has enabled *and* configured are shown:
   - **Cash on Delivery**: pay the courier. The order is marked paid when it is delivered.
   - **Bank transfer**: the platform's account details are shown after you place the order, and again on the order page until it is paid. Use your order number as the reference. The platform's finance team confirms the payment once it arrives.
   - **eSewa / Khalti**: only appear once the operator has connected the gateway. You are sent to the gateway, and the order is marked paid only after Byapari's server has confirmed the payment with the gateway itself. Finish paying within the time shown at checkout (30 minutes by default); otherwise the order is cancelled and the items are released.
4. If your cart holds items from several sellers, you get one order per seller, and **one invoice** for the whole purchase with a section per seller. If the platform charges a cash-on-delivery fee, it is shown at checkout before you place the order.

**Track an order.** **Account → Orders** shows each order's status, from Pending through Confirmed, Processing, Packed, Shipped and Out for delivery to Delivered. It also shows the courier and tracking number once the seller has entered them, the **Invoice** (PDF, available once every seller has confirmed their part) and an order summary.

- **Cancel** while the order is Pending or Confirmed. Reserved stock is returned.
- **Confirm delivery** once it arrives.
- **Request a return** within the return window shown on the order (set by the platform), giving a reason. A refund request goes to the finance team.

**Other account pages:** Wishlist, Recently viewed, My reviews (you can review a product once it is delivered, one review per product), Profile, Notifications and Support.

**Get help:** go to **Support → New**. Choose *Support*, *Complaint* or *Dispute*. A dispute must name an order or purchase order, and the seller can see it and reply.

## 3. Individual buyers: posting a requirement

Any customer can request quotations:

1. **Procurement → New requirement**. Enter a title, category, description and one or more line items with quantities and units. Add specifications, a preferred brand (and whether alternatives are allowed), a delivery location and dates, warranty, required documents, attachments and a budget. You can mark the budget as *Not disclosed* to hide it from vendors.
2. Choose a **method**:
   - **RFQ**: quotations, with the option to close early.
   - **Sealed bid**: nobody, including you, sees prices before the opening time.
   - **Reverse auction**: vendors lower their prices in a time window and see only their own rank.
   - **RFP**: proposals.
   - **Direct**: one invited vendor, with a written justification.
3. Choose who can bid: public, same category, same location, invited vendors only, or verified vendors only.
4. **Submit**. Individual buyers approve their own requirements, then **Publish**. Matching vendors are invited and notified.
5. While bidding is open you can answer vendors' questions (answers go to every bidder, and the asker is not named). You can also **amend** the requirement; every vendor is notified, and the deadline must still leave at least 24 hours.
6. After the deadline and opening time, open **Evaluation**:
   - Score each quotation on technical compliance and experience. The weighted total also includes price, warranty and delivery, so the lowest price does not automatically win.
   - Shortlist quotations, ask one vendor for a clarification, or open a **negotiation round** for a best-and-final offer, which can only go down.
   - **Recommend** the winner with a justification, then approve the award.
7. A **purchase order** is created. Issue it. The vendor acknowledges it and dispatches the goods. You record a **goods receipt** (received, accepted and rejected quantities). The vendor invoices for accepted goods, and you approve and pay. Finally, rate the vendor.

## 4. Organizations (companies, schools, hospitals, NGOs, government offices and more)

**Set up the organization (organization admin):**
1. Register with *Organization*, or create an organization from **Organization**. Enter its type (one of 12 Nepal buyer types), PAN/VAT, address and contact details.
2. **Departments**: add departments with budgets. A requirement cannot exceed its department's remaining budget.
3. **Members**: add colleagues by email (they must register first) and give them roles:
   - Procurement Staff: create, publish, evaluate and issue POs.
   - Approving Authority: approve publication and awards.
   - Evaluation Committee: score quotations.
   - Finance Officer: invoices and payments.
   - Delivery Staff.
   - Organization Admin.
   Vendor accounts cannot be organization members, to avoid conflicts of interest.
4. **Verification**: upload the registration certificate (required) and other documents, then submit. A platform admin reviews them by hand.

**How organization purchasing differs from an individual buyer:**
- Publishing needs approval by an Approving Authority, and the person who asked for approval cannot approve it.
- Awards above the platform threshold (default NPR 1,000,000) need two approval levels decided by **different** approvers. Approvers can delegate to another approver in the same organization.
- Evaluation Committee members score independently. A submitted score cannot be changed.
- When a PO is completed, its total is added to the department's spending.

## 5. Vendors (sellers)

**Register and get verified:**
1. Register with *Vendor*, then complete **Vendor → Profile**: business name, owner and authorized representative, registration number, PAN/VAT, vendor type, categories, brands, service areas (districts, or "Nationwide"), years in business, and bank details. Only the last digits of the account number are stored.
2. Upload documents (business registration, PAN/VAT and any others) and **Submit for verification**. An admin may verify you, reject you with a reason, or ask for more documents; you can then upload and resubmit. Your identity fields are locked once you are verified.

**Sell in the shop (verified vendors only):**
- **Products**: add listings with SKU, price, discount, VAT, stock, variants, bulk price tiers, minimum order quantity, warranty and return policy. If the platform requires approval, new listings and material edits wait for an admin. Adjust stock from the list, or deactivate a listing (history is kept).
- **Orders**: confirm, prepare, pack, then mark shipped after entering the courier and tracking number (entered by hand; there is no courier integration), then out for delivery, then delivered. Accept returned goods when a return is requested.
- **Questions**: answer customers' product questions. Answers become public.

**Bid on requirements:**
- **Opportunities** lists requirements that match your categories and service areas, or that you were invited to. Open one to see the details, ask a question, or accept or decline the invitation.
- **Submit a quotation**: price every line at the full quantity, and give the brand, model, compliance, warranty, delivery days, payment terms, validity and the required documents. You can revise or withdraw before the deadline if the buyer allows it. Every revision is kept.
- **Reverse auctions**: during the window, lower your price by at least the minimum decrement. You see only your rank.
- **Negotiation**: if you are shortlisted, you may send one lower best-and-final offer per round.
- **Purchase orders**: acknowledge, dispatch with tracking, and raise invoices for accepted goods (never more than the accepted value). **Invoices** shows their payment status.

**Seller staff.** The vendor owner can add team members on **Vendor → Profile → Seller staff** by entering an email address. The person must already have an account, must not belong to another vendor or to a buyer organization, and must not be platform staff.

- Staff can manage products, orders, questions, opportunities and bids for your business.
- Only the owner can edit the business profile, submit it for verification, manage the team, acknowledge POs and submit invoices.
- Removing a staff member signs them out immediately.

**Earnings & payouts** (Vendor → Earnings & payouts, since 0.0.2): your sales, commission rate and total, refunds, pending and available balance, money already paid and the next statement date. Add your bank account or eSewa / Khalti ID; finance verifies it before the first payout (and again after any change). Download each settlement statement as PDF and your orders with commission as CSV or Excel. Money becomes payable once an order is delivered, its return window has closed, it has no open return or dispute, and, if a platform courier collected cash on delivery, the courier has handed the cash over. If you deliver a cash-on-delivery order yourself you keep the cash, so the commission is deducted from your next settlement.

**Advertise** (Vendor → Advertising, vendor owner only, verified vendors): choose a product, your business or your own image, the places it should appear and the dates, check the preview and **Submit for approval**. Nothing is shown until an administrator approves it. If it is rejected you see the reason and can correct and resubmit it. Editing a running advertisement sends it back for approval. You can pause, resume or remove it and see views, clicks and click-through rate. If Byapari charges for advertising, the page shows the amount and how to pay; there is no online payment for it yet.

## 6. Platform administrators

**Admin** (`/admin`):

| Page | What you do |
|---|---|
| Users | Search users, change roles (only a Super Admin can grant Super Admin), suspend or reactivate. Role changes and suspensions sign the user out everywhere |
| Organizations | Review verification documents; verify or reject with a note |
| Vendors | Work the verification queue: move to under review, request documents, verify, reject or suspend (with a reason) |
| Catalog | Categories (with subcategories), brands and coupons |
| Products | Approve or reject listings awaiting review |
| Orders | View every order |
| Notifications | Send an in-app announcement to everyone or to one role, and check whether emails are being delivered (the outbox) |
| Audit | The append-only audit log: who did what, when, and from which IP |
| Homepage Management | What visitors see now, in order, with links to the tools below |
| Banner Management | Banners at the top of the homepage: desktop and phone image, text, button, colours, dates, order, on/off and preview |
| Homepage Section Builder | Add, remove, move, rename and switch sections on or off; choose products, sellers, columns and layout. **Save draft** keeps it private, **Preview** shows it for desktop and phone, **Publish** makes it live |
| Advertisement Management | Create and edit advertisements and approve, reject, pause or remove them. *Sponsored Companies* and *Sponsored Products* are the same list, filtered |
| Campaign Approvals | Seller advertisements waiting for a decision. Rejecting needs a reason, which the seller sees |
| Advertising Analytics | Views, clicks and click-through rate by day, advertisement, placement and advertiser |
| Advertising Settings | Whether sellers can advertise, longest campaign, the label customers see, optional payment, and per placement: on/off, maximum, template, seller access and rate per day (0 = free) |
| Popup campaigns | Create popup campaigns for the storefront: upload a banner (PNG, JPEG or WEBP, up to 5 MB), add a title, optional description, link and button text, choose how long it stays open (5, 10, 15 or 20 seconds, a custom time, or until the visitor closes it), how often a visitor sees it, a delay, start and end dates, devices and priority. Use **Preview** before saving. The table shows each campaign's status (Active, Inactive, Scheduled, Expired); you can edit, enable or disable, "run only this", or delete (with confirmation). Visitors see at most one popup per page load, never on checkout, payment or sign-in pages |
| Settings (Super Admin) | Commission, shipping fees, VAT, product approval, return window, award approval threshold, closing-soon hours, default evaluation weights, payment methods (a method can only be enabled once its gateway is configured), bank transfer details, fees, support contacts and policies |

Admins **cannot** create, edit or delete vendors' bids, or change evaluation scores. Those actions have no admin API.

**Finance** (`/finance`): confirm bank transfers once the money has arrived, and approve, reject or mark refunds as paid (a refund of part of an order marks it *partially refunded*). Since 0.0.2 (details in [FINANCE.md](FINANCE.md)):

| Page | What you do |
|---|---|
| Marketplace finance | Sales, platform revenue and expenses, cash, vendor payable and pending COD, by date / vendor / payment / delivery; download reports (CSV, Excel, PDF) |
| Vendor settlements | Review statements created each week or month (or create one now), see each vendor's available and waiting balance and why, set schedule / minimum / hold, verify payout accounts, approve, record as paid with the bank or wallet reference after checking the transfer, hold or reject with a reason, download statements. **Nothing is paid by the system: make the transfer yourself, then record it** |
| Delivery & COD | Hand an order to a platform delivery partner, set charges and tracking, mark a failed delivery; manage partners and courier rates; record COD money received from a partner (with its reference); record payments to partners |
| Commission | See the rate each vendor pays and the history. Admins add platform, vendor or product rates (they apply to new orders only) and set the commission base, coupon funding, COD charge, settlement schedule, minimum payout and the customer invoice details and logo |
| Ledger | Every money movement, debit and credit; book a credit or deduction for a vendor |

**Reports** (`/reports`): export sales and orders, inventory, vendors, procurement and invoices as CSV, Excel or PDF. What you see depends on your role.

## 7. Support staff

**Support** (`/admin/support`): view every ticket, assign it to yourself or a colleague, set its priority and status, and reply. A ticket can only be marked **Resolved** with a resolution note. You cannot handle a ticket you raised, or a dispute you are a party to.

## 8. Known limitations in v0.0.1

- There is no guest checkout. eSewa and Khalti work only once the operator configures them; Fonepay and cards are not available.
- There is no courier integration (tracking is entered by hand), and no SMS or push notifications. Email is sent only when SMTP is configured; otherwise notifications are in-app only.
- Awards go to a single vendor (no splitting between vendors), and there is no two-envelope RFP.
- The interface is in English only.
