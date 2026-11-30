# Billing backend plan for the new Billing design

Scope: planning only. Design source: the Figma Billing page (node 95-18743) and the task text.

What the design shows (Overview, Usage, Plans, Overview with custom amount), and what it means for the contracts:

- **One AI credit pool.** Overview says "AI credits left 580 · 580 from your plan · resets Dec 1". Usage says "AI credits 1,420 of 2,000", described as "Replies, posts and segments written by AI". There are no separate chat, content, Ask or scan meters. So the contract returns one `aiCredits` block (decision 5).
- **Pack and custom copy** match the task: ৳400/1,000, ৳1,850/5,000, ৳3,500/10,000, custom "Minimum ৳200. Every ৳100 gives 250 AI credits", ৳6,000 gives 15,000. Header text "Never expire · added instantly". No maximum is shown. The pay button shows the pack price with no VAT line.
- **Payment methods** are named as "Bangla QR, bKash, Nagad" in the page subtitle and the payment history header.
- **Payment history** rows: title (e.g. "Growth plan, Nov 1 – Dec 1, 2026", "SMS credits, 5,000 pack"), date plus method plus masked reference ("bKash 01712-•••821", "Bangla QR"), amount, a Paid badge, a download icon, and "Show all 5". The reference is a masked phone number, not a transaction id. SMS packs appear in this list too, so SMS pack receipts (PAY-8, still open) belong in the list, not just AI top-ups.
- **Where AI credits went** has four rows: Chat replies 62%, Social posts 18%, Campaign messages 14%, Segments and insights 6%.
- **Automations** shows "4 · unlimited".
- **Messaging:** "SMS balance 3,240 SMS, about ৳0.35 each", and "WhatsApp, charged by Meta per conversation · billed by Dakly, ৳1,000 / month".
- **Plans:** selector is Monthly | Yearly "Save 10%" | Yearly "Save 20%". Starter ৳1,490, Growth ৳3,490 (current), Pro ৳7,990, all "/ month", "Prices in Taka". Limits: Starter 2,000 customers, 500 AI credits, 2 team members, 3 automations; Growth 10,000, 2,000, 5, unlimited; Pro 50,000, 8,000, 15, multiple stores.
- Overview also has Cancel plan, Upgrade plan, Add AI credits, and "Cancel any time. You keep your plan until Dec 1, 2026."

## 1. Decisions

**All numbers in this plan and in the Figma design (pack prices, credits per taka, plan prices, plan limits, discounts, refund window) are placeholders.** None are hard-coded: they are catalogue or admin-setting data, so the real values can be calculated later and entered without a code change. Nothing is seeded as final.

1. **AI pack prices and the custom rate.** ৳400/1,000, ৳1,850/5,000, ৳3,500/10,000 and "৳100 = 250 credits, minimum ৳200" are placeholders from the design. They live in a catalogue table and admin settings, not constants. The examples are not one linear rate (৳0.40, ৳0.37, ৳0.35 per credit, custom ৳0.40); the real rates are set in the admin panel.
2. **Custom amount rules.** Whole taka in steps of ৳100, with a minimum and maximum (placeholders ৳200 and ৳20,000), credits = amount / step x credits per step (placeholder 250). Step, minimum, maximum and credits per step are admin settings. Reject anything else.
3. **VAT is zero for now.** Top-up quotes and invoices carry `vatPoisha: 0` and the payable total equals the pack price, as the design shows. Keep the VAT fields in the contracts and tables so a rate can be added later (from an admin setting) without a breaking change. Existing subscription VAT (fixed 15% constant) is left as is.
4. **Payment methods.** Nagad is the only live method for top-ups in release 1, so the Nagad driver is built first and no other driver is needed for slice 1. bKash, Bangla QR and any others are upcoming: the quote and purchase contracts take a `gateway` value but accept only methods enabled in an admin or env setting (start with `nagad`), and the UI shows the others as coming soon. Adding a method later needs a driver and a setting change, no contract change. Dakly's own Nagad merchant account (env `NAGAD_BILLING_*`) must be live before production.
5. **One shared AI credit pool.** The design shows a single "AI credits" pool (2,000 a month on Growth) covering replies, posts and segments. One shared pool at 1 credit per unit used, across chat, content, Ask Dakly and Khata scans, shown as one total. Decision 14 covers the four per-unit plan allowances.
6. **Spend order and expiry.** Plan allowance first, purchased credits second, purchased credits never expire, survive plan reset, plan change and cancellation. In `read_only` status AI stays blocked, as today, and the balance is kept. The 80% and 100% allowance notices stay tied to the plan allowance only.
7. **Refunds are admin-only.** Customers cannot refund themselves; staff do it through the existing admin refund path (ADM-4: reason, audit rows, gateway call after commit). The PAY-R16 rule (within 7 days, nothing used) is held as admin-editable settings (window days, on or off), with the same eligibility check in the admin screen so staff see why a refund is blocked. A super admin can override only with a written reason. A refund reverses the credit grant and issues a credit note. A partly used pack is not refunded.
8. **Quote validity.** A quote is valid 30 minutes (admin setting), then the payment intent expires and a late confirmed payment is held for staff review rather than auto-granted (see 3.3).
9. **Quarterly and yearly prices.** Figma shows Save 10% on the first yearly-labelled tab and Save 20% on the second. Quarterly is 10% and Yearly is 20%, both placeholders, stored as a per-plan quarterly price (admin plan editor gets one new field) plus the existing yearly price. The discounts apply to the price before VAT.
10. **The two "Yearly" tabs.** Both tabs read "Yearly" in the design. The first (Save 10%) becomes Quarterly in the build.
11. **Cycle change timing.** A cycle change, like a plan change today, takes effect at the next renewal. Upgrades to a bigger plan keep the doc rule (start now, charge the prorated difference) and are not changed here.
12. **WhatsApp amount on Usage.** Figma shows "৳1,000 / month, charged by Meta per conversation, billed by Dakly". That reads like monthly spend, not a fee or a balance. Show the wallet balance from `GET /wallets` with the design's label and no new pricing field. If the figure turns out to be monthly spend, a budget or a fixed fee, record it in [open-questions.md](../product/open-questions.md).
13. **Usage categories.** Figma shows Chat replies, Social posts, Campaign messages, Segments and insights. Current types are chat_reply, photo, voice, ad_photo, content, answer_polish, ask, khata_scan, other. Map chat_reply, photo, voice and answer_polish to Chat replies, content to Social posts, and adding the last two only if those AI calls already record usage events. Ask Dakly and Khata scans have no row in the design: they fold into Chat replies in release 1. Percentages use one total.
14. **Plan AI limits are per-unit today, the design shows one number.** Add one `ai_credits` plan limit (placeholders from the design: Starter 500, Growth 2,000, Pro 8,000) and deriving the old per-unit allowances from it in one place, with a catalogue data migration. Catalogue prices are still Q1 placeholders per tasks.md.

## 2. What exists today (verified in code)

- Contracts: `packages/contracts/src/billing.ts` has `billingCycles = ['monthly','yearly']`, `PlanOverview`, `AiUsage`, `InvoiceSummary`, `changePlanSchema`. It already lists `wallets` including `ai_conversations`, and `usageSources = ['allowance','top_up']`. Payment intents already accept `purpose: 'ai_top_up'` for `flow: 'billing'`.
- Usage: `UsageService.consume` locks the unit, dedupes on `(storeId, unit, reference)`, and throws `USAGE_ALLOWANCE_EXCEEDED` when the plan allowance is used up. It always writes `source: 'allowance'`.
- Wallets: `WalletService` covers `sms_credits` and `whatsapp_poisha`. The doc says AI top-ups stay with usage and wallets never call `UsageService`.
- Payments: intents, callbacks, verification, nightly reconciliation and staff refunds exist. Only a `subscription` purpose has a settlement hook (`succeededSubscriptionPayment`, `SubscriptionRenewalService`). No code creates a billing intent from an API call yet.
- Invoices: `InvoicesService.issuePaidSubscriptionInvoice` writes a one-line plan invoice inside the payment transaction. `InvoiceSummary` has no period dates, method, reference or kind.
- Cycles: `nextPeriodEnd(start, cycle)` in `subscription-renewal.ts` and `plans.yearly_price_poisha` drive renewal. `subscriptions.billing_cycle` has a check constraint on the two values.

## 3. Proposed API contracts

All routes are store-scoped. The store id comes from the session only. Reads need `billing.view`. Anything that starts a purchase or changes a subscription needs `billing.edit` (Owner and Admin).

### 3.1 AI top-up (slice 1)

New feature folder `packages/core/src/ai-credits/` (service, repository, controller, errors), copied from the `contacts/` shape. The wallet service is not reused, because it is built for reserve and charge on messaging wallets and the doc keeps AI with usage.

```
GET  /billing/ai-credit-packs
  200 { packs: [{ id, name, credits, pricePoisha }], custom: { minPoisha, maxPoisha, stepPoisha, creditsPerStepPoisha }, vatRateBasisPoints }

POST /billing/ai-credit-quotes
  body: { packId } | { amountPoisha }            // one of, zod discriminated union
  200 { quoteId, subtotalPoisha, vatPoisha, totalPoisha, credits, expiresAt }
  errors: AI_TOP_UP_PACK_NOT_FOUND, AI_TOP_UP_AMOUNT_INVALID (below min, above max, not a step)

POST /billing/ai-credit-purchases
  body: { quoteId, gateway: 'nagad' }  // only enabled gateways accepted  // no amount or credits accepted
  201 { purchaseId, status: 'pending', redirectUrl | instructions, expiresAt }
  errors: AI_TOP_UP_QUOTE_EXPIRED, AI_TOP_UP_QUOTE_NOT_FOUND, PAYMENT_GATEWAY_UNAVAILABLE

GET  /billing/ai-credit-purchases/:id
  200 { id, status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'needs_review' | 'refunded',
        credits, totalPoisha, invoiceId | null, createdAt }
  The browser return page only calls this. It never marks anything paid.
```

Quote rule: the quote row stores the pack id or amount, credits, VAT and total at creation. The purchase and the payment intent copy those numbers from the quote row, never from the request.

Balance fields, added to the existing responses (additive, no break):

```
GET /billing/overview  -> usage meters unchanged, plus
  aiCredits: { total, fromPlan, purchased, planAllowance, planResetsAt }   // one pool, as designed
GET /billing/usage     -> same aiCredits block (used = planAllowance - fromPlan)
```

### 3.2 Billing cycles (slice 5)

```
GET  /plans             PublicPlan gains quarterlyPricePoisha
POST /billing/plan-change   body: { planCode, billingCycle?: 'monthly'|'quarterly'|'yearly' }
  200 { pendingPlanCode, pendingBillingCycle, effectiveAt, nextBillPoisha (incl. VAT) }
GET  /billing/overview  gains pendingBillingCycle
```

`billingCycles` becomes `['monthly','quarterly','yearly']`. Omitting `billingCycle` keeps today's behaviour.

### 3.3 Settlement, pending and late payments

- Pending: stays pending until the server-side status call returns paid. A redirect only requests a check (PAY-R1).
- Failed or cancelled: purchase becomes `failed` or `cancelled`, no credits, no invoice. The user can start a new purchase from a fresh quote.
- Expired: the intent expiry job marks the purchase `expired`. If the gateway later reports paid for an expired purchase with the right amount, it goes to `needs_review` and staff see it in the existing reconciliation queue. This is chosen over auto-granting because the quote price may no longer be approved.
- Amount or currency mismatch: `needs_review` (PAY-R8), no grant.

### 3.4 Payment history fields (slice 6)

`InvoiceSummary` gains optional `periodStart`, `periodEnd`, `paymentMethod` (`bkash`|`nagad`|`bangla_qr`), `paymentReference` (a masked display string like 01712-•••821; never store or return the full number), `purchaseKind` (`subscription`|`ai_top_up`|`sms_pack`). Older invoices return `null` for each. `UsageMeter` gains `automations` with `{ used, allowance, isUnlimited }` (the design prints "4 · unlimited"). The list also needs paging (design: "Show all 5"), so `GET /billing/invoices` gains `limit` and `cursor`; the first page is 4 rows.

## 4. Data and migrations

All generated with `pnpm --filter @dakly/db db:generate`. Every new table gets `store_id` and an RLS policy in the same migration.

1. `ai_credit_packs` (platform catalogue, no store id): id, name, credits, price_poisha, active, sort_order. Seeded with the placeholder packs from decision 1, flagged as placeholders.
2. `ai_credit_quotes`: id, store_id, pack_id null, subtotal, vat, total, credits, expires_at, created_at.
3. `ai_credit_purchases`: id, store_id, quote_id, payment_intent_id (unique), status, credits, total_poisha, invoice_id null, granted_at null, refunded_at null. Unique on payment_intent_id is what makes settlement apply once.
4. `ai_credit_ledger` (append-only): id, store_id, revision, kind (`grant`, `spend`, `refund_reversal`), quantity_delta, balance_after, purchase_id null, usage_event_id null, idempotency_key (unique per store). Same revision and balance check pattern as `wallet_ledger`. Balance check `>= 0` makes overspend impossible at the database level.
5. `usage_events.source = 'top_up'` already exists. No change, but spend rows link to the ledger row.
6. `invoices`: add nullable `kind`, `period_start`, `period_end`, `payment_method`, `payment_reference`. Backfill is not needed (older rows stay null) and subscription invoices are not backfilled.
7. `plans`: add `quarterly_price_poisha` (not null; the migration sets it to monthly x 3 as a placeholder, then admin sets it). `subscriptions.billing_cycle` check constraint extended. Never edit an applied migration.

## 5. Services and flows

- `AiCreditsService`: `listPacks`, `quote` (pure price math in one function shared by quote and tests), `startPurchase` (creates the purchase and a `flow: 'billing', purpose: 'ai_top_up'` intent in one store transaction, then the driver call outside any transaction), `balance`, `settle`.
- Settlement hook: add an `ai_top_up` branch next to `succeededSubscriptionPayment`. In one store transaction: lock the purchase row, check intent amount equals the quote total and currency is BDT, insert the ledger grant (key `purchase:<id>:grant`), issue the invoice (`InvoicesService` gets a second method for top-ups, VAT lines from the quote), set purchase `paid`. A second call finds the unique key and returns the first result.
- `UsageService.consume`: inside the existing unit lock, take from the plan allowance first, then for the rest lock the credit ledger and spend from the purchased balance with key `usage:<unit>:<reference>`. A retried reference returns the earlier event. Spend and usage event are written in one transaction. No vendor call inside it.
- Refund: staff refund path (ADM-4) for `ai_top_up` first checks `granted_at` within the refund window setting (default 7 days) and that no spend rows exist for the purchase, under the same ledger lock used by consume, then writes a `refund_reversal` row, so a spend racing a refund serialises and one of them loses cleanly. The gateway refund call happens after the commit, as today.
- Errors (`ai-credits.errors.ts`): the codes above plus `AI_TOP_UP_REFUND_NOT_ALLOWED`.
- Events: `ai_credits.granted`, `ai_credits.refunded`; a low-balance notice is out of scope.
- Billing cycle: `nextPeriodEnd` gains a three-month case. `BillingService.changePlan` and the renewal service read the cycle price through one `priceForCycle(plan, cycle)` helper. Invoice description and `issuePaidSubscriptionInvoice` type widen to the new cycle.
- Reporting: `PlanOverviewService` adds the automations meter by asking the automations feature's exported service for the count of active automations (no repository import).

## 6. Implementation slices

1. **AI top-up end to end** (target about 900 lines, may split quote/purchase from settlement/receipt if over 1,000): contracts, tables 1 to 4, quote and purchase endpoints, intent creation, settlement hook, invoice for top-ups, purchase status endpoint, feature doc and task row (new task id, for example PAY-12). Decisions 1 to 4, 7 and 8 apply.
2. **Spend purchased credits**: `UsageService.consume` change, balance fields on overview and usage, notices unchanged. Decisions 5 and 6 apply. Can be a second PR right after slice 1 since the balance is zero until grants exist.
3. **Top-up refunds**: staff refund branch for `ai_top_up`, reversal row, race handling.
4. **Custom amount polish and expiry sweep** can fold into slice 1 if small.
5. **Quarterly cycle**: contracts, plan column, admin plan editor field, `nextPeriodEnd`, change-plan cycle, renewal and invoice wording. Decisions 9 to 11 apply.
6. **Reporting fields**: invoice summary fields, automations meter, usage breakdown mapping. Decisions 12 and 13 apply.

Slices 1 to 3 form one flow; 5 and 6 are independent and can run in parallel with them.

## 7. Verification

Unit tests (input to result, no mock-order checks):

- Quote math: each pack, custom min, max, off-step, below min, VAT rounding, quote expiry.
- Client sends a different amount or credits in the purchase body: rejected by the strict schema, quote numbers used.
- Cycle: monthly to quarterly adds three months, month-end starts (31 Jan), yearly unchanged, cancel and resume keep the right period end.

Integration tests (Postgres, `pnpm test:int`):

- Settlement: correct payment grants once and issues one invoice; same callback twice; callback and status-poll racing; mismatched amount goes to `needs_review` with no grant; redirect without server confirmation stays pending; paid after expiry goes to review.
- Concurrency: 20 parallel `consume` calls against a small balance never take it below zero; the same usage reference repeated spends once; plan allowance is used before the purchased balance.
- Refund: eligible refund reverses the grant; refund after any spend is refused; a spend and a refund started together end with exactly one winner.
- Isolation: store B cannot read, quote, pay or apply store A's quote, purchase or ledger rows (RLS and service-level checks); store id in a body or header is ignored.
- Invoices: top-up invoice number comes from the same financial-year counter, has no gaps after a failed settlement, and its fields cannot be edited by the app role.
- Renewal: quarterly renewal retries (dunning) do not apply a scheduled cycle change twice.

CI extras: `pnpm check`, then `pnpm test:int`, `pnpm test:e2e`. Web screens are out of scope for this plan; the existing frontend branch `feat/pay-9-billing-redesign` consumes these contracts.

## 8. Risks

- Dakly's own bKash and Nagad merchant onboarding is outside the code and can block slice 1 acceptance in production. Sandbox works.
- Doc conflict to fix in the same PR: `07-payments-and-billing.md` says wallets never call usage and AI top-ups stay with the usage allowance. This plan follows that, with a separate AI ledger, and the doc needs a short section for it.
- `PAY-8` (invoices) is still in progress on `main`; coordinate so the top-up invoice method does not collide with its credit-note work.
