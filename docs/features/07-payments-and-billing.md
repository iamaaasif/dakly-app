# Payments and billing

|           |                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Release   | 1                                                                                                                                                            |
| Status    | Building                                                                                                                                                     |
| Extension | Core                                                                                                                                                         |
| Code      | `packages/core/src/{payments,billing,usage,wallets}/`, `packages/providers/src/payment/{bkash,nagad,citybank}/`, `apps/web/src/features/{payments,billing}/` |
| Tasks     | PAY-1 to PAY-11                                                                                                                                              |

The usage screen shows the WhatsApp balance and omits the SMS balance. SMS pack payments remain visible in payment history.

## Purpose

Dakly takes money in two ways that must never mix.

| Flow             | Merchant                        | Who pays     | For                                       |
| ---------------- | ------------------------------- | ------------ | ----------------------------------------- |
| A. Dakly billing | Dakly's own merchant accounts   | Shop owner   | Plan and AI credit top-ups                |
| B. Shop payments | The shop's own merchant account | The customer | COD advances and full payments for orders |

Dakly never holds shop money (D14): collecting for others needs a Bangladesh Bank PSO licence.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D20 originally added email notices alongside SMS and WhatsApp. In release 1, renewal reminders and dunning use email and in-app notifications under PAY-7 and D51.
- D51: Nagad is the release 1 gateway for Dakly billing and shop payments. bKash, City Bank cards, Bangla QR and SMS packs are coming soon. Renewal uses a one-time pay link, with reminders by email and in-app. Earlier requirements below for SMS notices, bKash auto-renew and card tokenisation are deferred. D44 leaves WhatsApp charges with Meta.
- D1: the Shop counter staff column in the permissions table applies from release 2.

## Release 1 invoice scope

Plan payments issue numbered, printable invoices. Confirmed subscription refunds and refunds of unused AI credits issue credit notes with a number and a link to the original invoice. Partial subscription refunds credit their share of the original VAT in poisha. Invoice and credit note PDFs use the same print page.

SMS packs are coming soon (D51). Meta bills shops directly for WhatsApp (D44).

## Product requirements

### What it is for

Dakly takes money in two different ways, and they must never be mixed up.

| Flow          | Who is the merchant | Who pays            | Release 1 payment purpose                          | Where the money lands         |
| ------------- | ------------------- | ------------------- | -------------------------------------------------- | ----------------------------- |
| Dakly billing | Dakly               | The shop owner      | A paid plan period or AI credits                   | Dakly's Nagad billing account |
| Shop payments | The shop            | The shop's customer | An order advance or prepayment when PAY-6 is ready | The shop's own Nagad account  |

Nagad is the release 1 gateway under D51. Plan renewal uses a pay link for one period. bKash, City Bank cards, Bangla QR, and SMS packs are coming soon. WhatsApp charges stay with Meta under D44. The older multi-gateway screens and stories below are product design references for their respective deferred work.

**Why shops connect their own accounts (licensing).** Under Bangladesh's Payment and Settlement Systems Act 2024, collecting money on behalf of other merchants is aggregation and needs a Payment System Operator (PSO) licence from Bangladesh Bank, and banks may not deal with unlicensed operators. Dakly does not hold that licence, so in flow B Dakly only creates the payment request and verifies the result. The money moves directly from the customer to the shop's account. Dakly never receives, holds, splits or pays out shop money. Revisit only if Dakly decides to apply for a PSO licence (see Decisions log D14).

**Why this matters to shops.** Most Bangladeshi f-commerce orders are cash on delivery, and fake or refused orders cost the shop the delivery charge both ways. Asking for the delivery charge in advance by bKash is the most common defence today, but it is done by hand: "send money to 01XXXXXXXXX and send me the TrxID", then the owner checks the bKash app. Dakly automates this with a verified payment link that the AI agent can send in chat.

### User stories

- As a **shop owner**, I want to pay my Dakly plan with bKash once and have it renew by itself, so that my store never stops working.
- As a **shop owner**, I want to top up my WhatsApp and SMS balance in under a minute, so that a campaign is not blocked.
- As a **shop owner**, I want to connect my own bKash merchant account, so that customers pay me directly and Dakly can confirm the payment for me.
- As a **support agent**, I want to send a payment link for the delivery charge from the chat, so that I do not have to check TrxIDs by hand.
- As the **AI sales agent**, I want to send a payment link when the shop's rule says an advance is needed, so that risky COD orders are filtered before booking a courier.
- As a **customer**, I want to pay from my phone in a few taps in Bangla, using bKash, Nagad or a card, and see a clear receipt.
- As a **shop admin**, I want to refund all or part of a payment, so that I can handle cancellations properly.
- As **Dakly finance**, I want every payment, refund and invoice to reconcile with gateway settlement reports, so that the books are correct.

### Screens

#### Settings › Payments › Payment methods (flow B)

- One card per gateway: logo, name, status chip (Not connected, Connected, Sandbox, Needs attention), the account label (for example "bKash merchant ••••4521"), last successful verification time, and buttons Connect, Test, Disconnect.
- **Connect bKash:** fields App key, App secret, Username, Password; mode Live or Sandbox. Help text links to how to get a bKash merchant account (PGW) and where to find the keys.
- **Connect Nagad:** fields Merchant ID, Merchant private key (paste or upload), Nagad public key; mode Live or Sandbox. Shows the callback URL the shop must register in the Nagad merchant panel, with a Copy button.
- **Connect City Bank:** fields Merchant ID, API username and password or client certificate (whichever City Bank issues), terminal ID; mode Live or Test. Shows the return URLs to give City Bank.
- On Save, Dakly calls the gateway with a harmless request (token grant or status query) and shows "Connected" only if it succeeds. Secrets are write-only: after save they show as •••• with a Replace button, never in clear again.
- **Payment rules** section on the same page: default advance type (None, Delivery charge, Fixed amount, Percent of order, Full amount), "Ask for advance when return risk is High" toggle, link expiry (default 24 hours, 1 hour to 7 days), and which connected methods to show customers and in which order.
- **Manual payments** toggle: "I also accept Send Money to a personal number". When on, the shop lists numbers; payments recorded this way are marked Unverified (see PAY-R14).

#### Request payment drawer (from an order or a chat)

- Opened from Order detail › Request payment, or from the chat composer's ৳ button.
- Fields: amount type (advance or full), amount (prefilled from the rule), note shown to the customer, methods offered, expiry.
- Preview of the message that will be sent, in Bangla by default: "আপনার অর্ডার #1063 নিশ্চিত করতে ডেলিভারি চার্জ ৳120 অগ্রিম দিন: {link}".
- Buttons: Send in chat, Copy link. Sending posts the message through the chat channel and logs it on the order timeline.

#### Public payment page (customer side)

- Address: `pay.dakly.app/{short-code}`. Mobile-first, Bangla by default with an English switch, shop logo and name, order number, items summary, amount, expiry countdown.
- One button per method the shop has connected, in the shop's order. Tapping a method redirects to that gateway's hosted page. Dakly never collects card numbers, wallet PINs or OTPs on its own page.
- After the gateway returns: a result page that shows "Checking your payment…" until the server has verified it, then Paid (with TrxID, amount, time, and a Download receipt button), Failed (Try again or choose another method), or Expired.
- The page works on 2G-class connections: under 100 KB, no third-party trackers, server-rendered.

#### Payments list and detail (flow B)

- Under Orders › Payments. Columns: time, order, customer, method, amount, status, TrxID, link. Filters: status, method, date, order. Export to CSV.
- Detail: a timeline of every event (link created, sent, opened, gateway started, gateway callback, verified, refunded) with raw gateway reference IDs, and a Refund button.
- **Refund dialog:** full or partial amount (max is captured minus already refunded and reserved refunds), reason (required), confirmation with the owner's 2FA code when the amount is over the store's refund threshold.

#### Settings › Plan and billing (flow A)

- Current plan, renewal date, price, payment method on file (for example "bKash 017••••321, auto-renew on"), Change plan, Cancel plan.
- **Pay or change payment method:** choose bKash (auto-renew available), Nagad (one-time), or card through City Bank (one-time, or saved card if City Bank tokenisation is enabled).
- **Balances:** WhatsApp balance (৳), SMS credits, Chats AI credits, each with Top up. Top-up amounts as chips (৳200, ৳500, ৳1,000, ৳2,000, custom). Auto top-up: when balance falls below ৳X, charge ৳Y to the saved bKash agreement (off by default).
- **Invoices:** list with number, date, item, amount, VAT, status, PDF download. PDF is a VAT invoice (Mushak 6.3 format) once Dakly is VAT-registered.
- **Invoice history fields:** each invoice also carries the billing period, the payment method (bKash, Nagad or Bangla QR), a masked payment reference and the purchase kind (plan, AI top-up or SMS pack). Invoices issued before these fields existed show them empty. The list pages by invoice id: `limit` (1 to 100, default 100) and `cursor`, newest first, and returns `nextCursor`. No gateway returns the payer number yet, so the masked reference stays empty until one does.
- **Usage meters:** the plan page also shows active automations, with no allowance until a plan sets one. In the AI usage breakdown, Ask Dakly answers and Khata pages are counted under Other until the product maps them (one table in `usage.service.ts`).
- **Downgrade:** Before scheduling, the owner reviews the current period end, the selected billing cycle and the new plan’s limits. A paid next period starts after the renewal payment is verified. Existing customers and team members stay in the shop. New invitations need an open seat. The AI allowance applies per billing period and available purchased AI credits carry over. [Phone](../design/evidence/rev-6/billing-downgrade-review-360.png) and [desktop](../design/evidence/rev-6/billing-downgrade-review-1440.png).
- **Billing banners:** "Payment failed, we'll retry on 14 Nov", "Your plan ends in 3 days, add a payment method", "Your store is in read-only mode, pay now".

### How it works

#### The payment intent (shared by both flows)

Every attempt to take money is a **payment intent** row in Dakly, created before the customer sees any gateway page. It has: id, flow (billing or shop), store\_id, amount in poisha (integer), currency BDT, purpose, gateway, merchant reference (unique, for example `DK-7Q2M-01`), status, expiry, and links to the order or invoice.

Statuses: `created` → `pending` (customer sent to gateway) → `succeeded` or `failed` or `cancelled` or `expired`. After success: `partially_refunded`, `refunded`, and for cards `disputed`. Status only moves forward, and every change writes an event row.

The golden rule: **the browser redirect and the callback are only hints.** A payment is succeeded only when Dakly's server has called the gateway's execute or query API itself and the reply matches the intent's amount, currency and merchant reference.

#### Nagad Online Payment (driver built)

`packages/providers/src/payment/nagad/`. Initialise, complete and verify follow the published SDK shapes, with RSA encryption and signatures both ways and a reply signature check. Shop credentials are Merchant ID, merchant private key and Nagad public key (PEM or bare base64). Dakly's own account comes from `NAGAD_BILLING_*`. The shapes are unconfirmed until a merchant sandbox is available; Nagad's order id length limit also needs checking against our merchant references. Its `refund` returns `unsupported` because Nagad's merchant API has no refund call; the shop refunds in the Nagad panel and the refund is recorded manually.

#### bKash Tokenized Checkout

Used for flow A (including auto-renew) and flow B. Steps, per bKash's tokenized checkout API (endpoint names to be confirmed against the official docs at developer.bka.sh when the merchant account is approved):

1. **Grant token.** Server calls Grant Token with app key, app secret, username and password, and caches the id\_token per merchant account until shortly before it expires (about 1 hour); uses Refresh Token after that. Tokens are cached in Valkey, encrypted, keyed by credential id.
2. **Create payment.** Server calls Create Payment with amount, currency BDT, intent "sale", the merchant invoice number (the intent's merchant reference), the payer reference, and the callback URL. bKash returns a paymentID and a bkashURL. Dakly stores the paymentID on the intent and redirects the customer to the bkashURL.
3. **Customer pays** on bKash's page with wallet number, OTP and PIN.
4. **Callback.** bKash redirects the browser to Dakly's callback URL with paymentID and status (success, failure or cancel).
5. **Execute.** On a success callback, the server calls Execute Payment with the paymentID. A reply with statusCode `0000` and transactionStatus Completed, with matching amount and invoice, marks the intent succeeded and stores the trxID.
6. **Query if unsure.** If Execute times out or returns an error, the server calls Query Payment before deciding. The reconciliation job does the same for intents left pending.

**Auto-renew (flow A only).** On first payment the shop can tick "Renew automatically with this bKash account". Dakly then runs the bKash **agreement** flow (create agreement, customer approves on bKash's page, execute agreement) and stores the agreementID. Renewals call Create Payment with the agreementID, which charges without the customer re-entering a PIN, subject to bKash's rules for the merchant account. The shop can cancel the agreement from Plan and billing at any time, and Dakly calls Cancel Agreement.

**Refunds.** Refund API with paymentID, trxID, amount and reason; partial refunds allowed up to the original amount. Refund Status API is used to confirm. Refunds are only possible within bKash's refund window for the account, so the Refund button is disabled with a reason after that.

#### Nagad Online Payment

Billing uses the sandbox or live credentials for the configured mode. Local testing uses `NAGAD_BILLING_MODE=fake` without credentials. See the [Nagad sandbox checklist](../operations/nagad-sandbox-checklist.md).

Used for flow A (one-time payments only at launch) and flow B. Nagad gives its API docs and sandbox only to approved merchants, so the details below come from published SDKs and must be confirmed during onboarding.

1. **Keys.** The merchant generates an RSA key pair in the Nagad merchant panel, keeps the private key, and gets Nagad's public key. Dakly stores both encrypted.
2. **Initialise.** Server sends merchant ID, order ID (the merchant reference), date-time (Asia/Dhaka) and a random challenge, encrypted with Nagad's public key and signed with the merchant's private key. Nagad returns a payment reference ID and its own challenge, encrypted and signed the other way. Dakly verifies Nagad's signature before continuing.
3. **Complete order.** Server sends amount, currency code 050 (BDT), the challenge and the callback URL, encrypted and signed the same way. Nagad returns the URL of its payment page, and the customer is redirected there.
4. **Callback.** Nagad redirects to Dakly's callback URL with the payment reference ID and a status.
5. **Verify.** Server calls Nagad's verify endpoint with the payment reference ID and accepts the payment only if status is Success and amount and order ID match. If the response includes a payment reference ID that differs from the one queried, the attempt returns a provider error and leaves settlement for a later check.

Refunds: through the Nagad API where the merchant account allows it, otherwise the shop does it in the Nagad merchant panel and records it in Dakly (the refund is then marked "Recorded manually").

#### City Bank card payments (TranzWare hosted payment page)

Used for flow A (cards) and flow B (cards). City Bank's e-commerce acquiring runs on Compass Plus TranzWare, with 3-D Secure for Visa, Mastercard and Amex. City Bank shares the API spec on signing the merchant agreement; the flow below is the standard hosted-page pattern and must be confirmed then.

1. **Create order.** Server calls City Bank's create-order API with amount (in poisha), currency 050, description, and approve, decline and cancel return URLs. City Bank returns an order ID, a session ID and the hosted page URL.
2. **Customer pays** on City Bank's hosted page, including 3-D Secure. Dakly never sees card data, which keeps Dakly out of PCI DSS card-data scope (SAQ A).
3. **Return.** City Bank redirects the browser to one of the return URLs.
4. **Verify.** Server calls the get-order-status API with the order ID and session ID. Only status Approved with matching amount marks the intent succeeded; store the approval code and masked card (for example "Visa ••••4242").
5. Connection is over mutual TLS with a client certificate if City Bank requires it, stored in the secrets store, never in the database.

**Saved cards for auto-renew** are only built if City Bank enables tokenisation (card-on-file) for Dakly's merchant account, which its Mastercard Payment Gateway Services partnership supports. Until then card payers renew by hand after an SMS or WhatsApp reminder.

**Refunds and disputes.** Refund (full or partial) through the refund API or City Bank's merchant portal. A chargeback notice, entered by Dakly finance or imported from the bank's report, marks the intent `disputed` and alerts the owner.

#### Flow B end to end: advance payment for a COD order

1. An order is drafted in chat (tab 4) or created by hand (tab 5).
2. The payment rule decides whether an advance is needed: always, never, or only when return risk is High.
3. If needed, Dakly creates a payment intent and a short link, and either the AI agent or a person sends it in chat. The order status is "Waiting for advance".
4. The customer opens the link and pays with bKash, Nagad or card on the shop's own merchant account.
5. Dakly verifies the payment with the gateway (4.2 to 4.4). The order moves to "Advance paid", a receipt message is sent in the same chat, and the courier COD amount is reduced by the advance automatically when the parcel is booked.
6. If the link expires unpaid, the order stays in "Waiting for advance" and appears in the "Needs follow-up" filter. The shop can resend, change the amount (which voids the old link), or confirm without an advance.

#### Flow A end to end: subscription and renewal

1. Trial ends or the owner upgrades. Dakly creates an invoice and a payment intent on Dakly's own merchant account.
2. The owner pays by bKash (optionally saving an agreement), Nagad or card.
3. On success the invoice is marked paid, the plan period starts, and a receipt goes by SMS or WhatsApp with a link to the PDF in Dakly.
4. **Renewal:** the owner gets an in-app reminder and an email three days before the due date. On the due date the reminder links to Billing for a one-time Nagad payment.
5. **Failed renewal (dunning):** status past\_due. Retries on day 1, 3 and 5 after the due date, each with a reminder. All features keep working for 7 days of grace. On day 8 the store goes read-only: inbox and orders can be viewed, but AI replies, campaigns, posts and automations stop. Paying at any time restores everything at once. After 60 days unpaid, the store is scheduled for data deletion with 14 days' notice.
6. **Plan changes:** upgrades start now and charge the prorated difference; downgrades start at the next renewal.

#### Reconciliation

- A job runs at 1, 5, 15 and 60 minutes after an intent goes `pending`, and then every 6 hours for 3 days, calling the gateway's query or status API. This catches customers who paid but closed the page before the callback.
- The nightly job matches settlement lines loaded for Dakly's own merchant accounts (flow A) by gateway, trxID and verified gross amount. Unmatched lines go to the admin Reconciliation queue. The job starts from rows already loaded in `gateway_settlement_lines`. Production report loading still needs a feed.
- For flow B, Dakly does not reconcile settlements (that money is the shop's), but it shows the shop a CSV export they can match against their own gateway statement.

### Business rules

- **PAY-R1** A payment is succeeded only after a server-to-server execute, query or status call returns success with the same amount, currency and merchant reference as the intent. Redirect parameters alone never mark a payment paid.
- **PAY-R2** Amounts are stored as integers in poisha (৳1 = 100 poisha). Currency is BDT only. Displayed amounts use the ৳ sign and Bangladeshi grouping (৳1,25,000).
- **PAY-R3** Each intent has a unique merchant reference, and each gateway transaction ID (trxID, payment reference, order ID) can be linked to only one intent. A second success for the same reference is ignored and logged.
- **PAY-R4** Every gateway callback and webhook handler is idempotent: processing the same callback twice has the same result as once.
- **PAY-R5** Shop payments (flow B) are always created on the shop's own credentials. Dakly's own merchant accounts are used only for flow A. Code must make it impossible to create a flow B intent on Dakly credentials.
- **PAY-R6** Gateway credentials are write-only in the UI and encrypted at rest with envelope encryption (per-store data key, master key in the secrets manager). They are decrypted only inside the payments worker, never logged, and never sent to the browser or the AI.
- **PAY-R7** A payment link can be paid once. Changing the amount or methods voids the old link and creates a new one. Expired, voided or paid links show a clear page, never a gateway button.
- **PAY-R8** If the verified amount differs from the intent amount, the intent is marked `needs_review`, not succeeded, and the shop is alerted.
- **PAY-R9** If a customer pays twice for the same order, the second payment is marked "Duplicate" and the shop is prompted to refund it. Dakly never refunds by itself.
- **PAY-R10** Refunds need the Owner or Admin role. Refunds above the store's threshold (default ৳5,000) also need the owner's 2FA code. Total refunds can never exceed the captured amount.
- **PAY-R11** The AI agent may create and send a payment link using the store's payment rules (tool `create_payment_link`). It may not change amounts outside the rule, record a manual payment, mark anything paid, or refund.
- **PAY-R12** An order whose advance is paid has the advance deducted from the COD amount when it is sent with the courier. If the order is cancelled after an advance, the order shows "Refund due ৳X" until a refund is issued or the owner marks it "Kept as cancellation fee".
- **PAY-R13** If a gateway errors or times out 3 times in 5 minutes for a store, that method is hidden from new payment pages for 10 minutes and the store sees "bKash is having problems; customers can still use Nagad or card".
- **PAY-R14** Manual Send Money payments (to a personal number, with a TrxID typed by the customer or staff) are stored as "Unverified" because personal wallets have no API. They count toward the order only after a person ticks "I checked this in my bKash app", which is logged with their name.
- **PAY-R15** Subscription renewal: 7 days of grace, retries on day 1, 3 and 5, read-only from day 8, deletion notice at day 60. Messaging balances (WhatsApp, SMS) are never deleted and remain usable for 12 months after the last top-up.
- **PAY-R16** Top-ups are non-refundable once any of the balance is used. An unused top-up can be refunded within 7 days on request through support.
- **PAY-R17** Every flow A payment creates an invoice with a sequential number per financial year (July to June), for example `DK-2026-27-000123`. Invoices are never edited or deleted; corrections are credit notes.
- **PAY-R18** VAT is applied at the rate set by Dakly finance in the admin panel (currently expected to be the 15% standard rate; to confirm with Dakly's accountant). Prices on the pricing page say whether they include VAT.
- **PAY-R19** Gateway fees on flow B are the shop's agreement with its gateway. Dakly does not add any per-payment fee in release 1.
- **PAY-R20** All times for expiry, renewal and reports use Asia/Dhaka.

### States and edge cases

| Case                                                     | What happens                                                                                                                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer closes the bKash page before finishing          | Intent stays `pending`; the reconciliation job queries it. If bKash says not paid, it becomes `cancelled` after expiry.                                         |
| Callback never arrives but money was taken               | Reconciliation catches it within 60 minutes and marks it succeeded; the chat receipt goes out then.                                                             |
| Execute call times out                                   | Query Payment before retrying Execute. Never execute twice without a query in between.                                                                          |
| Gateway credentials invalid or revoked                   | Card shows Needs attention; new links for that method are blocked; the owner gets an in-app and SMS alert.                                                      |
| Store has no gateway connected                           | Request payment shows "Connect bKash, Nagad or a card gateway first" with a button; the AI agent falls back to the store's manual payment instructions, if any. |
| Order amount changes after the link was sent             | Old link voided automatically; the agent or staff is prompted to send the new one.                                                                              |
| Sandbox mode                                             | Payment pages show a yellow "Test payment, no real money" banner; test payments never mark real orders paid.                                                    |
| Card chargeback                                          | Intent `disputed`; owner alerted; order shows the dispute with the bank's deadline.                                                                             |
| Subscription payment fails because of low wallet balance | Dunning (4.6) with a message that names the reason when the gateway gives one.                                                                                  |
| Owner removes the bKash agreement                        | Auto-renew turns off; reminders switch to pay links.                                                                                                            |
| Two staff refund at the same time                        | Row lock on the intent; the second request sees the updated refundable amount and is rejected if it would exceed it.                                            |
| Offline (staff app)                                      | Request payment and refunds need a connection; the button is disabled with "You're offline".                                                                    |

### Permissions

| Action                                 | Owner                     | Admin                 | Marketer | Support agent     | Shop counter staff |
| -------------------------------------- | ------------------------- | --------------------- | -------- | ----------------- | ------------------ |
| Connect or replace gateway credentials | Yes                       | No                    | No       | No                | No                 |
| Edit payment rules                     | Yes                       | Yes                   | No       | No                | No                 |
| Send a payment link                    | Yes                       | Yes                   | No       | Yes               | Yes                |
| View payments                          | Yes                       | Yes                   | No       | Own chats' orders | Own sales          |
| Record a manual payment                | Yes                       | Yes                   | No       | Yes               | Yes                |
| Mark a manual payment checked          | Yes                       | Yes                   | No       | No                | No                 |
| Refund                                 | Yes (2FA above threshold) | Yes (below threshold) | No       | No                | No                 |
| Plan, billing, invoices, top-ups       | Yes                       | View and top up       | No       | No                | No                 |

### Events and notifications

Outbox events: `payment_intent.created`, `payment_intent.succeeded`, `payment_intent.failed`, `payment_intent.expired`, `payment_intent.needs_review`, `refund.created`, `refund.succeeded`, `refund.failed`, `payment.disputed`, `gateway.credentials_invalid`, `subscription.renewed`, `subscription.past_due`, `subscription.read_only`, `wallet.topped_up`, `wallet.low_balance`.

Notifications (email added by D20 for owners with a verified email): payment received goes in-app and to the chat as a receipt; failed renewal, read-only and low balance go by SMS, WhatsApp and email to the owner plus in-app; credential problems go in-app and by SMS to the owner. Automations (tab 6) can trigger on `payment_intent.succeeded` and `payment_intent.expired`, for example "Advance not paid in 6 hours → send reminder".

### Acceptance criteria

1. **Given** a store with bKash connected, **when** a customer pays a ৳120 advance link and the callback arrives with status success, **then** Dakly calls Execute, the intent becomes succeeded with the trxID, the order shows "Advance paid ৳120" and a Bangla receipt is posted in the chat within 5 seconds.
2. **Given** a success callback, **when** Execute returns a different amount, **then** the intent is `needs_review` and the order is not marked paid.
3. **Given** a customer who paid but closed the browser, **when** no callback arrives, **then** the reconciliation job marks it succeeded within 60 minutes.
4. **Given** the same callback delivered three times, **when** processed, **then** there is one succeeded intent, one receipt and one event.
5. **Given** a paid link, **when** someone opens it again, **then** it shows "Already paid" with the receipt and no payment buttons.
6. **Given** a Support agent, **when** they open a payment, **then** the Refund button is not shown.
7. **Given** an Admin, **when** they try to refund ৳6,000 on a ৳5,000 threshold, **then** they are asked for the owner's approval instead.
8. **Given** a subscription with a bKash agreement, **when** the renewal charge fails, **then** retries happen on days 1, 3 and 5, and on day 8 the store becomes read-only with a Pay now banner, and paying restores it immediately.
9. **Given** gateway credentials are saved, **when** any API response, log line or page source is inspected, **then** no secret appears.
10. **Given** a flow B request, **when** the store has no credentials, **then** no intent can be created on Dakly's own merchant accounts (unit-tested).
11. **Given** Nagad's reply signature does not verify, **when** initialising, **then** the payment is stopped and logged as a security event.
12. **Given** a City Bank card payment, **when** the customer returns on the approve URL but get-order-status says Declined, **then** the intent is failed.

### Beyond the prototype

The prototype shows a Payments settings page with toggles and a sample transaction list. Treat that as layout only. What the prototype does not show, and this tab now defines:

- The split between Dakly billing and shop payments, and the licensing reason Dakly must not hold shop money.
- Server-side verification, idempotency, reconciliation and the payment intent state machine.
- Auto-renew through bKash agreements and the dunning schedule.
- Manual Send Money support, which is how most small BD shops take advances today.
- Refund controls, disputes and VAT invoices.

**How others do it, and what Dakly copies:**

- **Shopify** lets merchants connect their own third-party payment providers and only processes payments itself where it is licensed. Dakly copies the "connect your own provider" model for flow B.
- **Stripe Billing** uses smart retries and a grace period before cancelling. Dakly copies the retry plus grace pattern with a fixed schedule suited to bKash.
- **Paddle and Lemon Squeezy** act as merchant of record and collect on behalf of sellers. Dakly cannot do this in Bangladesh without a PSO licence, so it does not.
- **AiPraktor and Nabik** sell prepaid credits topped up by bKash. Dakly does the same for messaging balances, plus a subscription for the plan.
- **WooCommerce bKash and Nagad plugins** in BD usually verify on callback only. Dakly adds the query step and the reconciliation job, which fixes the common "customer paid but order shows unpaid" complaint.

**Still to confirm with the gateways (owner: Dakly finance):**

- Official bKash PGW, Nagad and City Bank API specs and sandbox access.
- Whether bKash allows agreement payments for SaaS subscriptions on Dakly's merchant category.
- City Bank tokenisation for saved cards.
- Each gateway's refund window and fees.
- Dakly's VAT registration.

### Sources

- bKash tokenized checkout overview: https://developer.bka.sh/docs/tokenized-checkout-overview
- bKash tokenized SDK examples (grant, create, execute, query, agreement, refund): https://packagist.org/packages/karim007/laravel-bkash-tokenize, https://github.com/Itsmmdoha/pybkash
- Nagad API (initialise, complete, verify, RSA keys): https://packagist.org/packages/xenon/nagad-api, https://github.com/codeboxrcodehub/nagad, https://corefy.com/docs/connectors/nagad/
- City Bank move to Compass Plus TranzWare: https://www.finextra.com/pressarticle/103230/city-bank-revamps-e-commerce-acquiring-business-with-compass-plus-technologies
- City Bank and Mastercard Payment Gateway Services: https://www.businessinsiderbd.com/banking-insurance/news/11459/city-bank-inks-deal-to-integrate-mastercard-payment-gateway-services
- City Bank hosted checkout in third-party plugins: https://www.cartdna.com/shopify-payment-methods/city-bank-ipg, https://www.nop-station.com/city-bank-payment
- PSO licensing and banks not dealing with unlicensed operators: https://www.tbsnews.net/economy/banking/no-bank-can-make-transactions-unapproved-digital-payment-systems-52483, https://www.tbsnews.net/economy/banking/bb-unveils-draft-rules-open-digital-payments-non-bank-players-1279741
- SSLCommerz API (possible future adapter): https://developer.sslcommerz.com/doc/v4/

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**Change plan**

![Change plan](../design/screenshots/payments-and-billing/upgrade.webp)

**Move to a smaller plan**

![Move to a smaller plan](../design/screenshots/payments-and-billing/downgrade.webp)

**Cancel plan**

![Cancel plan](../design/screenshots/payments-and-billing/cancel-plan.webp)

**Buy SMS credits**

![Buy SMS credits](../design/screenshots/payments-and-billing/buy.webp)

**Add a payment method**

![Add a payment method](../design/screenshots/payments-and-billing/add-payment-method.webp)

**VAT invoice (Mushak-6.3)**

![VAT invoice (Mushak-6.3)](../design/screenshots/payments-and-billing/view.webp)

## Engineering

New checkouts and new order payment links reject a gateway that is coming soon with `PAYMENT_GATEWAY_COMING_SOON`. Callbacks and verification use the gateway stored on the intent so existing bKash payments can still settle.

### Screens in release 1

![Plan and usage](../design/screenshots/plan-and-usage.webp)

![Payments and invoices](../design/screenshots/payments-and-invoices.webp)

The prototype shows Rocket. The release 1 payment choices offer Nagad and label bKash, City Bank cards and Bangla QR Coming soon. Settings › Payment methods (flow B), the request payment drawer and the customer payment page are not in the prototype.

### How it works

Payment intent (both flows): every attempt to take money is a `payment_intents` row created before the customer sees a gateway page, with flow, store, amount in poisha, purpose, gateway, a unique merchant reference (`DK-7Q2M-01`), status and expiry.

Statuses: `created` → `pending` → `succeeded` | `failed` | `cancelled` | `expired`; after success `partially_refunded`, `refunded`, and `disputed` for cards. Status only moves forward and every change writes an event row.

1. The service creates the intent and asks the driver for a gateway URL.
2. The customer pays on the gateway's hosted page. Dakly never sees PINs or card numbers.
3. The callback (`/payments/{gateway}/callback`) trusts nothing in its parameters. It loads the intent by merchant reference, enqueues `verify-payment-intent`, and shows "Checking your payment" while the page polls.
4. The job calls the gateway's execute or query API. Only a reply with the same amount, currency and reference marks the intent `succeeded`.
5. Status updates use `UPDATE ... WHERE id = :id AND status = :expected`, so two racing callbacks give one success.
6. Reconciliation jobs check pending intents at 1, 5, 15 and 60 minutes, then every 6 hours for 3 days.

Credentials: each store's gateway credentials use envelope encryption. A per-store data key is encrypted by the master key from the secrets store; values are AES-256-GCM with the store id as associated data, so a copied ciphertext fails in another store.

Billing (flow A): subscription status `trialing`, `active`, `past_due`, `read_only`, `cancelled`. A daily job at 10:00 Asia/Dhaka renews (bKash agreement or pay link), retries on days 1, 3 and 5, sets `read_only` on day 8, and sends a deletion notice at day 60. One guard enforces read-only: AI replies, campaign sends, post publishing and automations fail with `STORE_READ_ONLY`; reading keeps working.

Plan catalogue (PAY-10): `plans.trial_days` is 0 to 90; 0 means no trial. The one-time catalogue migration starts Free at 0 and Starter, Growth and Pro at 14 days. For an existing code it changes only a trial length still at 0. Later admin edits stay. Prices and allowances remain placeholders until Q1. The development seed uses these trial lengths too.

ACC-16 implements `BillingService.startPlan` inside store creation. It accepts only
public base plans and snapshots the selected monthly or yearly price. Zero price
starts active with no trial, even if the plan has trial days. A paid price with trial
days starts trialing; its trial and current period end at creation time plus that
many UTC days. A paid price without a trial returns `409 PLAN_NEEDS_PAYMENT` until
PAY-7 adds checkout. Free periods end one calendar month or year later, clamped to
the last day of that month. Later catalogue edits affect new subscriptions only;
existing trial end dates and agreed prices stay unchanged. No vendor is called
inside the store transaction.

Coupons carry `duration` (`once`, `months`, `forever`). `duration_months` is required only for `months`, from 1 to 36. Existing coupons default to `once`. Subscriptions carry `coupon_id` and `coupon_ends_at`; forever has no end time. The discount and duration cannot change after the first redemption; staff create a new coupon instead. The database rejects those edits and decreases to the lifetime redemption count.

Coupon billing rules for PAY-7: once discounts the first paid invoice, then detaches. Months discounts each paid invoice whose period starts before redemption time plus N calendar months (`coupon_ends_at`). A yearly plan with a three-month coupon gets one discounted year. A failed and retried invoice remains one invoice and one redemption. PAY-10 adds storage and contracts only; redemption, expiry and invoice consumers (PAY-7) remain planned.

Billing cycles (PAY-13): `billingCycles` is `monthly`, `quarterly` (every 3 months) and `yearly`. Until the admin panel owns prices, `packages/contracts/src/plan-pricing.ts` is the one place for plan details and cycle discounts. A cycle price is the monthly price times the months in the cycle, less the cycle discount (placeholders: quarterly 10%, yearly 20%), rounded to whole taka, before VAT. `POST /billing/plan-change` takes `{ planCode, billingCycle? }` and returns `{ pendingPlanCode, pendingBillingCycle, effectiveAt, nextBillPoisha }`; the change is stored as `subscriptions.pending_billing_cycle` and starts at the next renewal. Leaving the cycle out keeps the cycle in place or already scheduled; choosing the current plan and cycle again clears a waiting change. Renewal, the paid-plan invoice and the period end all read the cycle the next period starts with. Subscription VAT is unchanged. The yearly price no longer reads `plans.yearly_price_poisha`; the admin plan screen still shows that column until it moves to this file.

Plan and usage page (PAY-9 part 1): `/billing` shows the current plan, status, next bill with VAT, how the plan renews, usage against the plan (customers, team members, AI chat replies, AI content credits, Ask Dakly AI) and the public plans with a monthly and yearly switch. `GET /billing/overview` needs `billing.view` and is served by `packages/core/src/plan-overview/`. VAT is a fixed 15% in `subscriptionVatBasisPoints` until invoices read it from platform settings (PAY-8). Change plan and cancel plan are described below. Release 1 uses Nagad one-time payment links.

AI usage page (AI-15): `/billing/usage` shows the AI credits used and left this plan period (chat replies, content drafts, Ask Dakly AI answers, Khata pages) with the same meters as `/billing`, a count of what the credits went on, and a link back to the plan page. `GET /billing/usage` needs `billing.view` and is served by `UsageController`. The kind comes from the prefix of the usage reference: `ai-window:` is an AI chat reply window, `photo:` a customer photo, `voice:` a voice note and `ad:` an ad photo, each one `ai_conversation` unit; `polish:` is an answer polished in the Knowledge tab, recorded under `ai_content` or the free `ai_reply_draft` unit and counted as Answers polished either way; other units map to one kind each, and anything else counts as Other. Reading a customer's photo or voice note uses `photo:<messageId>:<index>` or `voice:<messageId>:<index>`. Files read before this change were recorded as `media:` and show as Other until the period ends.

Change and cancel plan (PAY-9 part 3): `POST /billing/plan-change` (body `planCode`) stores the plan as `pending_plan_id`, so the next renewal bills and switches to it; nothing is charged or switched today, and choosing the current plan again removes a waiting change. `POST /billing/cancel` sets `is_cancellation_scheduled` and the renewal then ends the plan at the period end; `POST /billing/resume` clears it. All three need `billing.edit` (Owner) and write an audit row. This action schedules the choice for renewal. Immediate prorated upgrade checkout uses the subscription payment endpoint.

Invoices (PAY-8 part 1): applying a plan payment issues one paid invoice in the same store transaction, numbered `DK-<financial year>-<six digits>` from `invoice_counters` (financial year July to June, Dhaka time). The due amount of a plan payment is the plan price after coupon plus VAT (`addSubscriptionVat`); a smaller payment is not applied. Whatever creates the billing payment intent for a renewal (the Pay or renew step, not built yet) must charge `addSubscriptionVat` of the amount, or every renewal is reported as underpaid. `GET /billing/invoices` and `GET /billing/invoices/:id` need `billing.view`. The PDF is the printable page `/billing/invoices/:id/print`, which opens the browser's Save as PDF. The Payments and invoices page at `/billing/invoices` lists them alongside the Nagad payment method and billing information. Credit notes use the same list and print page as invoices. SMS packs are coming soon, and Meta bills shops directly for WhatsApp.

In narrow layouts, each invoice appears as a card with the amount, VAT when charged, payment status and a PDF link.

Usage (PAY-1): every billable AI action goes through `UsageService.consume(storeId, { unit, quantity, reference })`. Units are the AI allowances the schema allows: `ai_conversation`, `ai_content`, `ai_ask`, `ai_scan` and `ai_reply_draft`. `ai_reply_draft` is the month's free AI reply drafts in Chats; once they are used, each draft costs the plan's `ai_reply_draft_credits` limit in `ai_content` (1 when the plan does not set it, and 0 keeps every draft free), and running out of free drafts sends no usage warning. SMS credits and WhatsApp money are wallets in `wallet_ledger` (PAY-11), not usage units.

- The allowance is the base plan's `limits` entry, read through `BillingService.currentAllowance`; a limit the plan omits is 0. Chat, Ask, content and scan units share one plan limit, `ai_credits` (placeholders: Free 100, Starter 500, Growth 2,000, Pro 8,000), and each use takes its weight from it. `ai_reply_draft` keeps its own limit. A request is charged in credits: plan credits pay first, even when they cannot cover a whole unit, and purchased credits pay only the rest. The usage page and the plan cards show one AI credits figure, not a meter per unit; `summary` still reports a pooled unit as the units used plus the units the credits left can pay for. Add-ons add no allowance yet. A store with no subscription gets `404 SUBSCRIPTION_NOT_FOUND`.
- The period is the subscription's current period. `usage_events.period_start` holds the UTC date of `current_period_start`, because billing counts periods in UTC calendar days. A new period starts at zero.
- One store transaction takes an advisory lock on (store, unit), or on `ai_credits` for the four pooled units, so two consumes of the last credits cannot both pass. A reference already used for that unit returns its first row and writes nothing. Otherwise, when the period's total plus the quantity passes the allowance, it refuses with `409 USAGE_ALLOWANCE_EXCEEDED`; if not, it writes one row with source `allowance`.
- Purchased AI credits (PAY-12) cover what the plan allowance cannot. In the same transaction, the part of a request past the unit's allowance is charged at the unit's credit weight (`aiCreditWeights` in `plan-pricing.ts`: chat 1, Ask 2, content 5, scan 5; placeholders from `docs/plans/ai-credit-pricing.md`) as one `spend` row in `ai_credit_ledger`, key `usage:<unit>:<reference>`, under the store's ledger lock. The usage row then has source `top_up`. A balance that falls short refuses with `409 USAGE_ALLOWANCE_EXCEEDED` and writes nothing, so parallel consumes cannot overspend and a retried reference never charges twice. Free reply drafts never use purchased credits. The 80% and 100% notices follow the plan's `ai_credits` as one total (key `usage-<percent>:ai_credits:<period>`), and purchased credits survive period resets.
- `GET /billing/overview` and `GET /billing/usage` carry `aiCredits: { total, fromPlan, purchased, planAllowance, planResetsAt }`. The plan side is the plan's `ai_credits` limit and what is left after chat, Ask, content and scans took their weights.
- A consume that crosses 80% or 100% of the allowance notifies members with `billing.view` (Owner, Admin and custom roles that view billing, the roles that can top up) in the `billing` category, with dedupe key `usage-<percent>:<unit>:<period start>`, so each notice goes once per period. The `usage.threshold_reached` event is not emitted yet.

### Payment intents and callbacks (PAY-2)

Creating an intent records a `created` event in the same store transaction. A shop
intent needs a connected credential for its gateway in that store. Billing
intents use Dakly's own merchant account. When checkout starts, the intent
records the gateway payment id and becomes `pending`.

The API limits signed callback bodies to 64 KB and limits requests by IP.
It saves the original bytes and the gateway's signature headers in
`webhook_events`. The hash of both deduplicates exact replays. The API queues a
job and returns 204. The worker looks up the
merchant reference and verifies the bytes with that merchant's credentials.
An unknown reference or invalid signature is marked ignored and its payload
is cleared. A verified callback records one payment event per gateway event
id and makes the intent due for a check. Completed intake rows use the
seven-day webhook purge.
A server-to-server result must match the reference, currency and amount.
An amount or currency mismatch, duplicate transaction or late success goes
to `needs_review` and leaves the intent unpaid. The event retains the gateway
transaction id and verified amount for review. The browser return belongs to the
gateway integration and can only request a server-to-server check.

The payments worker opens checkout and checks due intents through the saved
merchant. It decrypts shop credentials only for those calls. A new callback
queues verification through the outbox. The due sweep recovers verification
after a missing callback or a lost queue entry. A separate sweep requeues
deliveries that are still waiting and clears any left after seven days.
The outbox records verified live successes and failures. An amount mismatch
also creates an in-app notice.
Nightly reconciliation matches loaded settlement lines for Dakly billing by
gateway, transaction id and verified gross amount. A match updates the line and
the intent together. Unmatched lines remain available for staff review. Shop and
sandbox payments are excluded. A staff match uses a verified live payment on the
same gateway for the same gross amount. The queue also shows payments still
waiting for settlement 72 hours after success and opens the standard staff
refund flow from a matched settlement line.

### bKash driver (PAY-3)

`packages/providers/src/payment/bkash/` implements the payment driver on bKash tokenized checkout (v1.2.0-beta): grant token, create, execute and payment status. Endpoint names and fields come from bKash's public docs and recorded fixtures; they are not yet run against a live sandbox, which needs merchant keys.

- Shop credentials are a JSON object `{ appKey, appSecret, username, password }`. Dakly's own account comes from `BKASH_BILLING_*` env vars and is optional.
- The token is cached in memory per account until one minute before it expires.
- `getStatus` calls Execute first, because that captures the money after the customer approves. If Execute errors, times out or is refused, it calls Query. Only a `Completed` reply with `0000`, a trxID, currency, invoice and a parseable amount counts as paid.
- Amounts go to bKash as taka with two decimals, built from poisha with integer maths.
- bKash does not sign its redirect. The web layer forwards `paymentID`, `status` and the merchant reference as JSON; the driver only reads the reference and builds the event id. The callback is a hint and the status check decides.
- `refund` posts to `payment/refund` with the payment id, trxID and amount in taka. A refusal comes back as `rejected` with bKash's message; a transport failure throws, so the caller keeps the amount reserved. Agreements (auto-renew) and Cancel Agreement are not built yet; PAY-7 adds them.

### Order payment links (PAY-6, part 1)

Staff with `orders.edit` make a link for an order with `POST /orders/:orderId/payment-links` (`kind` advance or full, the shop's own connected credential, an expiry of 1 to 168 hours, default 24). `GET` lists the order's links and `POST .../:intentId/void` voids one that is unpaid.

- The amount comes from the order, never from the caller's own total. A full payment asks for what is still unpaid. An advance asks for the delivery charge unless staff name an amount; it is refused when it is zero or above what is still unpaid.
- Making a link moves a cash-on-delivery order to "waiting for advance" (`advance_requested`) and voids the shop's older unpaid links for that order, so one amount is open at a time (PAY-R7). Only to-confirm and to-pack orders that are not synced from another system can take a link.
- When a payment is verified, the `payment.succeeded` event runs a job that sets the order's received money to verified minus refunded across the order's live intents. Running it twice changes nothing. Sandbox payments never count. An earlier sandbox intent alone does not block recovery of a legacy manual advance. An unresolved or verified live checkout still needs reconciliation before Dakly can separate its gateway amount from the manual advance. A fully paid order is `paid`, a partly paid one `advance_paid`, and an order cancelled meanwhile shows `refund_due`. If more than the order total arrives, the order keeps the total and the extra stays visible on the payment for a refund (PAY-R9).
- New links use `SHORT_LINK_BASE_URL/pay/<short code>`. Earlier `/p` links open the same Bangla page. The exact short code selects the store and payment. The customer completes Turnstile and pays the stored amount on Nagad’s hosted checkout. The page reports success only after server verification. IP and checkout-attempt limits apply. `GET /l/pay/:code/quote` returns only the amount in poisha, expiry and open status. The public page has no design and follows order confirmation.

- The chat agent can send a Nagad link for a buyer's own order when the high-return-risk policy requires a delivery advance. The buyer asks for a link or agrees to confirm an order that requires the advance. The tool uses the order's delivery charge and the shop's connected live Nagad account. It can reuse a matching unpaid link. The reply gives the returned amount and URL without claiming payment was received.

Shop Nagad accounts (PAY-6): owners can save a live or sandbox account with `POST /payment-gateways/nagad`. Dakly checks key format and encrypts the merchant ID and keys for that store. `GET /payment-gateways/nagad` returns the callback URL and each account's ID, mode and status. Saving a second account in the same mode is refused so an existing intent keeps its original credentials. A successful save writes an audit entry. In Settings › Shop payments, owners can connect a live or sandbox account and copy the URL for Nagad callbacks. Saved keys are cleared from the form and the account list shows its mode and status. Owners can replace credentials with `POST /payment-gateways/nagad/:credentialId/replace`. The replacement keeps the mode and has a new credential ID. Started checkouts verify with the original encrypted credentials. New links use the replacement. Owners need to recreate links whose checkout has yet to start. In Shop payments, the owner can use Replace keys beside each connected or needs-attention account. The dialog keeps the existing mode, starts with blank fields and asks the owner to recreate links whose checkout has yet to start. Sandbox verification is owed.

### Subscription renewal (PAY-7)

Owners of past-due and read-only shops can start Nagad checkout from the billing overview. The amount uses the next period’s plan, billing cycle, coupon and VAT. The same open checkout can be resumed for 15 minutes. The verification worker checks the payment before the subscription advances and an invoice is issued. If the quoted period or price changes while the shop is paying, staff review the payment.

`SubscriptionRenewalService` in `packages/core/src/billing/` moves a store's one subscription through its periods. A job sweeps stores due through the next three days every day at 10:00 Asia/Dhaka and queues a renewal job and a reminder job per store. Each job checks whether the store is due for its action.

The subscription payment endpoint also accepts `upgradePlanCode` for an active period. It charges the remaining-time share of the price difference for the current cycle, then adds VAT. Both plan prices use the period's coupon. Nagad verification starts the upgrade and issues an invoice for the difference. The next renewal date and any scheduled downgrade stay in place. If the paid checkout no longer matches its quoted period, it goes to staff review. The plan screen shows the remaining price, unused credit, VAT and amount due before sending the owner to Nagad. The amount charged cannot exceed the shown quote.

A verified subscription payment is linked to its issued invoice in the renewal transaction. A later retry of the same payment finds that invoice and leaves the current period alone.

- A due free plan, or one a coupon makes free, rolls into the next period by itself. A paid plan with no payment becomes `past_due` with `past_due_since` set to the due date. A cancellation scheduled for period end sets `cancelled`.
- Dunning steps count from the due date: retries on day 1, 3 and 5, then `read_only` on day 8. Each step publishes `subscription.past_due` with the attempt number, and day 8 publishes `subscription.read_only`. The owner gets an in-app notice on the due date and each dunning step. Each notice links to Billing for a one-time Nagad payment.
- A succeeded billing payment with purpose `subscription` starts the next period at once (from the due date when paid early, otherwise from now), clears past-due and read-only state, and publishes `subscription.renewed`. The payment id is kept in `last_payment_intent_id`, so the same payment applies once. A payment below the next period's price is not applied: staff get an alert with the store, payment and amounts to settle it by hand, and the job ends without retrying.
- The next period's plan and price come from a scheduled plan change, or a price change whose 30-day notice has passed (ADM-R10), less a coupon that still runs. They are catalogue data, never constants.
- Read-only mode (`read_only` status, from day 8) is enforced in one place per path, and reading stays open:
  - Routes that start sending or automation carry `@RequireWritableStore()` and answer `402 STORE_READ_ONLY`: campaign approve, resume and test send; post approve, schedule and reschedule; automation publish and enable. Pause, cancel, edit and delete stay open.
  - Background work waits instead of failing, so it continues as soon as the plan is paid: the campaign batch and post publish jobs defer five minutes, and an automation step is left for the sweep.
  - The AI agent hands the chat to a person with the reason `store_read_only` and the owner sees why.
- A paid plan due within three days gets an in-app notice and an email to the owner if their email is verified. Both link to Billing, where the owner can pay with Nagad once the period is due. The owner also gets an email on the due date and at each dunning step while payment is still outstanding.

### Rules

The PRD's payment rules apply in full. The ones code must make impossible to break:

1. Paid only after a server-to-server check with matching amount, currency and reference (PAY-R1). Redirect parameters never mark anything paid.
2. Every callback and webhook is idempotent (PAY-R4).
3. A flow B intent can only use the store's own credentials; a check constraint and a test prove it (PAY-R5).
4. Credentials are write-only in the UI, encrypted at rest, decrypted only in the payments worker, never logged (PAY-R6).
5. An amount mismatch sets `needs_review`, not `succeeded` (PAY-R8).
6. Refunds need Owner or Admin; above ৳5,000 also the owner's 2-step code; total refunds never exceed the captured amount (PAY-R10).
7. The AI may create a payment link from the store's rule; it may not set amounts, record payments, mark paid or refund (PAY-R11).
8. Manual Send Money payments are Unverified until a person confirms them (PAY-R14).
9. Invoices are numbered per financial year (July to June), never edited; corrections are credit notes (PAY-R17). The PDF is in the app and is emailed to the owner when they have a verified email.

### Permissions

`billing.view`, `billing.edit` (Owner only for plan changes). Shop payments: `orders.edit` to request; `refund` flag to refund.

### Events

Emits `payment.succeeded`, `payment.failed`, `payment.refunded`, `subscription.renewed`, `subscription.past_due`, `subscription.read_only`.

`usage.threshold_reached` is not emitted yet: it is not in the event catalogue (`packages/contracts/src/events/`). Crossing 80% or 100% of an allowance only creates the notification described under Usage (PAY-1) above.

Refund reservations serialize on the common payment intent, not on the individual refund request. In one short transaction, lock the intent, check the permanent refund idempotency key, then reserve the amount in `reserved_refund_poisha` and insert the refund. `requested` and `pending` refunds consume reserved capacity; `succeeded` and `recorded_manually` consume `refunded_poisha`. Their combined amount cannot exceed `verified_amount_poisha`; an unverified payment has no refundable capacity. A manually verified payment records that verified amount first. Commit before calling the gateway. Completion moves the amount from reserved to refunded exactly once under the same lock; a confirmed failure releases the reservation. An unknown gateway outcome stays reserved until reconciliation. A simple SUM-before-insert without this common lock is insufficient.

Wallet writers take a transaction-scoped advisory lock for `(store_id, wallet)`, read the greatest `revision`, then insert the next revision and its resulting balance in the same transaction. Revision starts at 1 and is unique within the wallet; balance reads order by revision, never transaction-start `created_at`. A retried idempotency key returns its existing entry without allocating a revision or changing balance. Legacy rows receive a one-time deterministic revision in migration; this cannot recover historical lock order that was never recorded. The refund protocol still needs implementation and concurrency tests.

### Staff refunds of billing payments (ADM-4)

`RefundsService` in `payments/` reserves and settles refunds of Dakly's own billing payments; `AdminRefundService` in `admin/` wraps it with the staff checks and audit rows. Reserving follows the protocol above: lock the intent row, check the idempotency key, add the amount to `reserved_refund_poisha` and insert the refund as `pending`. After the commit the driver's `refund` is called with no transaction open. `succeeded` moves the amount from reserved to refunded and sets the payment `partially_refunded` or `refunded`; a refusal or an unsupported gateway releases it and the refund is `failed`; a thrown gateway error changes nothing and the refund stays `pending`. Each step writes a `payment_events` row. `recordManually` takes the captured money at once for a refund made in the gateway panel (Nagad); `settle` also accepts `recorded_manually` for a pending refund staff confirm from the panel. A pending refund can be settled by hand only after 10 minutes, so a gateway call that is still running cannot be overruled; a settle that finds the refund already settled is refused with 409. The PAY-6 shop refund ledger records a manual Nagad refund against a verified shop payment. It caps the total under the payment row lock, records the actor and reason, and prevents reuse of a Nagad refund receipt in the same shop. Owners and admins with refund access can record a refund through `POST /orders/:orderId/payment-links/:intentId/refunds`. Above ৳5,000 the route requires a fresh authenticator code from the current owner. A retry of an already approved refund from the same actor reuses the recorded result. The order balance and audit update with the refund, and a cancelled order with the advance fully repaid shows Refunded. Order balances keep staff-entered advances separate from gateway money. An older order keeps its recorded staff advance when a link is issued if every earlier link was never opened or Nagad definitively cancelled it before a verified payment. Pending, failed, expired and review cases still need reconciliation. A verified receipt proves the gateway amount, but the old order balance was overwritten with the verified total and the order audit stored changed field names and states. When a verified payment exists, reconciliation needs the original manual advance in poisha from a trusted order record. Payments already started at Nagad can still be verified. Eligible owners and admins can record the refund from the order details sheet after completing it in the Nagad merchant panel. The form shows the Nagad transaction, remaining refundable amount and owner authenticator prompt when needed. Live Nagad checks and AI evaluation remain pending.

#### Reconciling a legacy shop advance (PAY-6)

An owner or admin with Orders edit and shop refund access can check `GET /orders/:orderId/payment-links/legacy-reconciliation`. Once the gateway evidence is ready, **Review advance** in Order details shows the verified Nagad amount beside the editable original manual amount and record reference. The form posts `manualAdvancePaidPoisha` and `evidenceReference` to the same route. The reference identifies the original shop order record or receipt. The form accepts Bangla and ASCII digits, including mixed digits, and converts the taka amount to whole poisha. Enter the original staff-recorded advance from that record, including zero when the record confirms it. Keep customer details, credentials and receipt contents out of the reference. The prior order balance may already contain gateway money and cannot establish the manual amount.

Dakly reads the order's live Nagad intents and uses confirmed receipts minus recorded refunds. A definite Nagad cancellation counts as zero. An active new checkout, an unverified or disputed outcome, or a refund still reserved returns `waiting_for_gateway` and leaves the order unchanged. In Order details, **Request Nagad check** queues the existing verifier for an eligible live checkout with its original payment reference. It can confirm a terminal cancellation after a failed or expired checkout. Late success and mismatched or duplicate receipts still need review. An unresolved payment or an unavailable original shop record keeps the reconciliation open. The advances and COD already collected must fit within the order total.

The write rechecks access and locks the order and its payment rows. It saves the original advance, recalculates the order balance and records the actor, reference and changed fields in the same transaction. Repeating the same amount and reference reuses the saved breakdown. A conflicting amount or reference is refused. This action leaves the payment, refund and gateway receipt as they were.

The order details panel follows the existing refund dialog. Synthetic screenshots show the waiting state at [360 pixels](../design/evidence/pay-6-legacy-advance/legacy-advance-waiting-360.png) and [1440 pixels](../design/evidence/pay-6-legacy-advance/legacy-advance-waiting-1440.png) and the review form at [360 pixels](../design/evidence/pay-6-legacy-advance/legacy-advance-review-360.png) and [1440 pixels](../design/evidence/pay-6-legacy-advance/legacy-advance-review-1440.png).

### AI credit top-ups (PAY-12)

`AiCreditsService` in `ai-credits/` sells extra AI credits. The default pack prices and other top-up settings live in `packages/contracts/src/pricing.ts` (`aiTopUpPricing`). A staff override in `platform_settings` takes effect in the shop pack list and when a new quote is issued. An issued quote keeps its price until it expires. The config also holds the custom amount rule (minimum, maximum, step, credits per step), the VAT rate (zero for now, the fields stay on every quote and invoice), how long a quote lasts, and the enabled gateways (only Nagad).

- `GET /billing/ai-credit-packs` returns the packs, the custom rule and the enabled gateways. It needs `billing.view`.
- `POST /billing/ai-credit-quotes` takes `{ packId }` or `{ amountPoisha }` and stores the server's price: subtotal, VAT, total, credits and expiry. It needs `billing.edit`. A custom amount outside the minimum or maximum, or not a whole number of steps, is `AI_TOP_UP_AMOUNT_INVALID`.
- `POST /billing/ai-credit-purchases` takes `{ quoteId, gateway }` and nothing else. In one store transaction it creates a billing payment intent for the quote total, expiring when the quote does, and the purchase row. The Nagad call runs after the commit and returns the redirect URL. The same quote again returns the same purchase; if the gateway call failed the first time, it is tried again.
- `GET /billing/ai-credit-purchases/:id` returns `pending`, `paid`, `failed`, `cancelled`, `expired` or `needs_review`. The browser return page only reads this; only the verified payment can mark a purchase paid.

**Settlement.** When the payment is verified as succeeded, the `payment.succeeded` event reaches `ApplyAiTopUpPayment`, which calls `AiCreditsService.settle`. Under a lock on the purchase row it checks that the verified amount equals the quote total in BDT, then in one store transaction appends a `grant` row to `ai_credit_ledger` (key `purchase:<id>:grant`), issues a paid invoice (VAT from the quote, zero for now) and sets `granted_at` and the invoice id. A second or parallel run finds the purchase granted and does nothing. A payment that is only redirected, held for review (amount mismatch, or paid after the quote expired) or in a sandbox never grants. If a verified amount still differs from the quote, nothing is granted and staff get an alert. Credits never expire. `UsageService.consume` spends them once the plan allowance is used up.

**Refunds.** Only staff refund a top-up, through the staff refund path above (reason and audit rows first, gateway call after the commit). Customers cannot. The rules live in `aiTopUpPricing.refund` in `pricing.ts`: `isEnabled` and `windowDays` (7, a placeholder). A top-up is refundable only when it was granted, is not already refunded, refunds are on, the grant is inside the window, and no `spend` row came after the grant (credits are one pool, so any later spend counts as use). There is no override role. A refund must be for the whole amount paid; a part is refused. The staff payments list returns `aiTopUp: { credits, blockedReason }` for these payments, and the screen shows the reason in plain words instead of the form. When the refund is reserved, in the same transaction, `AiCreditsService.takeBackForRefund` locks the purchase row, then the credit ledger lock that settlement and spending use, checks the rules and appends a `refund_reversal` row (key `purchase:<id>:refund:<refund key>:reversal`). A spend and a refund started together serialise on that lock, so one of them loses cleanly: either the refund is refused with `409 AI_TOP_UP_REFUND_NOT_ALLOWED` or the spend is refused for lack of balance. When the gateway pays out (or staff record or confirm it), `completeRefund` issues a credit note for the purchase's own invoice and saves it on the purchase (`credit_note_id`); a retry finds it and does nothing. If the gateway refuses, `releaseRefund` appends a `grant` row (key `...:restore`) and clears `refunded_at`, so the top-up can be refunded again. A refund left pending by a silent gateway keeps the credits out until staff resolve it.

Finance, analysts and super admins can see current pack prices and plan allowances on `/pricing` in the admin app (`GET /admin/pricing`). Finance and super admins can edit a fixed pack's price (`PUT /admin/pricing/packs/:packId`) or a plan's `ai_credits` allowance (`PUT /admin/plans/:code/ai-credits`) after confirming the effect and giving a reason. Migration 0153 gives each existing plan an `ai_credits` limit and drops the four per-unit limits.

### Wallets (PAY-11)

`WalletService` in `wallets/` serves the two messaging wallets, `sms_credits` (a count) and `whatsapp_poisha` (poisha). AI top-ups (`ai_conversations`) stay with the usage allowance (P2), and wallets never call `UsageService`. Every write takes an idempotency key, unique per store: the same key again returns the first entry and writes nothing.

| Method                                         | Rows written                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `balance(storeId, wallet)`                     | None; the `balance_quantity_after` of the highest revision, 0 for an empty wallet                                                                   |
| `reserve(storeId, { wallet, quantity, ... })`  | `reserve` of minus the quantity. Its row id is the reservation id                                                                                   |
| `release(storeId, { reservationId, ... })`     | `release` of plus the reserved quantity                                                                                                             |
| `charge(storeId, { reservationId, quantity })` | `release` of the whole reservation, then `charge` of minus the charged quantity, in one transaction                                                 |
| `credit(storeId, { wallet, quantity, ... })`   | `adjustment` of plus the quantity, by staff, referencing the staff audit row; a new entry publishes `wallet.credited`, at the entry's database time |

Release and charge rows reference the reservation (`reference_type` `wallet_reservation`, `reference_id` the reserve row id). Every settled reservation has exactly one `release` row; under the wallet lock a second release or charge of the same reservation fails with `WALLET_RESERVATION_SETTLED`. A charge may be smaller than the reservation, never larger (`WALLET_CHARGE_OVER_RESERVATION`). Reserve, charge and credit quantities are whole numbers above 0 (`WALLET_QUANTITY_INVALID`); a charge of nothing is a release. Writing the charge as its own row keeps every delta non-zero, keeps the balance equal to the sum of deltas, and records the full charge of a reservation. A write that would take the balance below zero fails with `WALLET_BALANCE_TOO_LOW`; the service checks this before writing, and the `wallet_ledger_balance` check constraint maps to the same error.

A staff credit is an `adjustment`, not a `top_up`: nothing was paid, so the top-up refund rule (PAY-R16) does not apply to it. Until PAY-8 sells SMS packs and WhatsApp top-ups, support and Super admin staff credit a shop from the admin app (P4, D28) with `POST /admin/stores/:storeId/wallet-credits/preview` and then `POST /admin/stores/:storeId/wallet-credits`. This follows the ADM-6 risky action pattern: a reason of 10 to 1000 characters, a signed effect naming the shop, wallet and quantity that expires in five minutes, then one store transaction that rechecks the staff member, writes the staff audit row and the shop audit row, and only then appends the ledger row. If either audit write fails, nothing changes. A retried confirmation returns the first credit.

In the admin app, support and Super admin staff open a shop and use the **Credits** tab: choose the wallet, enter a count (SMS) or whole taka (WhatsApp), give the reason, review the effect and confirm. Other roles do not see the tab.

The shop reads its balances with `GET /wallets`, which needs `billing.view`: Owner and Admin have it, and a custom role can be given it. The response is `{ smsCredits, whatsappPoisha }`.

Issued invoice document fields are immutable through application grants. Only `status` and `paid_at` can change; bill-to, lines, totals, tax, number and issue time require a separate credit note rather than an edit.

### Data

`payment_gateway_credentials`, `payment_intents` (also the payment link, by `short_code`), `payment_events` (append-only), `refunds`, `plans` (plans and add-ons by `kind`), `coupons` (`discount_percent` or `discount_amount_poisha`), `subscriptions` (current period price, pending price and its start date, ADM-R10), `subscription_items` (add-ons such as Chats AI tiers), `invoices`, `invoice_counters`, `wallet_ledger` (append-only; `quantity_delta` is poisha for WhatsApp and a count for SMS and AI), `usage_events`, `gateway_settlement_lines` (nightly settlement import for Dakly's own accounts; a match sets `payment_intents.settled_at`). Full design: [docs/data](../data/README.md).

### Edge cases to test

- Callback arrives twice: one success.
- Two different refund keys compete for the last refundable amount: at most one reservation succeeds; completed manual refunds consume capacity.
- A gateway timeout retains the reservation; repeated success/failure callbacks settle it once.
- Wallet transactions start A then B but lock B then A: the highest revision still gives the correct balance.
- An app-role edit to issued invoice contents fails while settlement status and paid time remain editable.
- Verified amount differs: `needs_review` and a shop alert.
- Customer pays twice for one order: second marked Duplicate; Dakly never refunds by itself.
- A gateway errors 3 times in 5 minutes: that method is hidden for 10 minutes.

### Acceptance

- Given an order with a ৳200 advance rule, when the customer pays by bKash and the execute call succeeds, then the order shows `advance_paid` and COD drops by ৳200.
- Given a subscription 8 days past due, when the AI tries to reply, then it is blocked with `STORE_READ_ONLY` and the owner sees why.

## Open questions

Q1 (prices). City Bank card tokenisation is not confirmed (D15). Gateway API details come only after merchant approval.

### Billing web redesign (PAY-9)

[Billing design](https://www.figma.com/design/RGeyTfk0FwDaOH0WSYdk7P/Dakly?node-id=95-18743)

- Overview shows renewal details, cancellation and payment history. Usage shows credit activity, automation limits and the SMS and WhatsApp balances. Plans has its own route.
- Plan changes take effect at renewal. The frontend reads Monthly, Quarterly and Yearly prices from the plans API. Quarterly prices and cycle changes require PAY-13.
- AI top-ups use the PAY-12 pack catalogue and a server quote. The confirmation uses the quoted price and supplies the quote ID and Nagad gateway at checkout. The return page reads the purchase status and refreshes balances when payment settles. bKash and Bangla QR are labelled as coming soon. The purchase controls require the shared credit balance so a merchant can see their purchased credits after settlement.
- The invoice history renders server-reported purchase types, periods and masked references, loads older invoices by cursor, and links to printable receipts. Payments and invoices shows Nagad as the current payment method. Members who can edit store settings can update the billing name, invoice email, address, district and optional BIN on that page. New Mushak-6.3 invoices keep the billing name, email, address and BIN as of issue time.
- The new balance meter requires plan credits remaining, purchased credits remaining, allowance and reset date from Overview and Usage. With the current backend, the legacy allowance remains visible. The breakdown marks Campaign messages and Segments and insights as unavailable until the API reports those categories.
- Empty payment history, invoices and AI credit usage show the shared empty state with an English reason and a Bangla line.
