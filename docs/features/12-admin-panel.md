# Admin panel

|           |                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Release   | 1 (lean core)                                                                                                                     |
| Status    | Building                                                                                                                          |
| Extension | Internal, staff only                                                                                                              |
| Code      | `apps/admin` (Next.js), `packages/core/src/admin/` under `/admin` on the staff hostname; shop `/support` for approved delegations |
| Tasks     | ADM-1 to ADM-10                                                                                                                   |

## Purpose

The console Dakly's own team uses to look after shops, handle support, manage plans and money, watch messaging providers and AI cost, and stop abuse. Shops never see it. There is no prototype design.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D17: the AI provider row is OpenAI, not the Claude API.
- D21: courier provider rows come with the courier release.
- D22: add a row for SendGrid (transactional email).

## Shops list and detail (ADM-3)

Built: `GET /admin/stores` and `GET /admin/stores/:storeId`, open to every staff role and backed by the report functions `admin_shop_list` and `admin_shop_detail`. They return shop metadata only; phones are masked inside the database function, and nothing reads messages, customers or secrets. Opening a shop writes a `shop.viewed` row to the staff audit log before the data is returned.

The admin app has `/shops` (search box, status filter, table at desktop width and cards on a phone, next page by cursor) and `/shops/:storeId` (Overview tab: plan, owner and team, channels, extensions). There is no design image for these screens, so they follow the shop app's theme tokens and layout. Screenshots at 1440 and 360 are in `docs/design/evidence/adm-3-shops/`.

Search matches store name (partial), slug, store ID, owner phone (full number) and a connected channel account ID. Order and invoice number search, the health score, usage against limits, balances and the CSV export are not built yet, because order numbers repeat across shops and the other sources do not exist yet. The list shows MRR as the monthly price of an active or past due subscription, with yearly plans divided by 12. The Danger zone tab uses the ADM-5 shop switches and the ADM-7 suspension actions. A separate AI usage view and a billing tab are planned.

## Product requirements

### What it is for

The admin panel is the internal console Dakly's own team uses to run the business: look after shops, handle support, manage plans and money, watch messaging providers and AI cost, stop abuse, and see company metrics. Shops never see it.

It is a separate app at `admin.dakly.app`, with its own sign-in, its own staff accounts and stricter security than the shop app. It reads the same database through the same API layer, using dedicated admin endpoints that write an audit row for every action.

**Release:** a lean core ships with release 1, because Dakly cannot launch without support, billing and provider controls. The rest follows when the team grows.

| Area                                                                | Release 1 | Later                                 |
| ------------------------------------------------------------------- | --------- | ------------------------------------- |
| Shops list and shop detail                                          | Yes       |                                       |
| Support access (view as shop, with consent)                         | Yes       |                                       |
| Plans, prices, coupons, VAT rate                                    | Yes       |                                       |
| Billing operations: invoices, refunds, credits, balance adjustments | Yes       |                                       |
| Payment reconciliation queue                                        | Yes       |                                       |
| Messaging providers, WhatsApp BSP, SMS sender IDs, template status  | Yes       |                                       |
| AI usage and cost per shop, global AI kill switches                 | Yes       |                                       |
| Abuse and compliance queue (spam, opt-outs, bans)                   | Yes       |                                       |
| Feature flags and extension rollout                                 | Yes       |                                       |
| Company metrics (MRR, churn, activation)                            | Basic     | Cohorts and forecasting               |
| Staff accounts, roles, audit log                                    | Yes       |                                       |
| In-app announcements and maintenance banners                        | Yes       |                                       |
| Data requests (export, delete)                                      | Yes       |                                       |
| Partner and reseller management                                     |           | Yes                                   |
| Support ticketing                                                   |           | Use an external helpdesk until needed |

### User stories

- As a **support agent at Dakly**, I want to find a shop by phone, store name or order number in seconds, so that I can help a shop owner on a call.
- As a **support agent**, I want to see what the owner sees, with their permission, so that I can reproduce a problem without asking for their password.
- As **finance**, I want to issue a refund, a credit note or a balance adjustment with a reason, so that billing mistakes are fixed and audited.
- As **finance**, I want a queue of payments that do not match the gateway report, so that the books close every month.
- As **ops**, I want to see each messaging provider's delivery rate and switch SMS traffic to the backup provider, so that an outage does not stop shops.
- As **ops**, I want to pause AI replies for one shop or for everyone, so that a bad AI behaviour can be stopped at once.
- As **trust and safety**, I want to see shops flagged for spam or high opt-out rates and suspend them, so that Dakly's WhatsApp and SMS numbers stay healthy.
- As the **founder**, I want MRR, new paying shops and churn on one page, so that I know how the business is doing.
- As a **super admin**, I want to give each staff member only the access their job needs, and see everything they did.

### Screens

#### Sign-in

- Email and password plus a mandatory second factor: passkey or authenticator app (TOTP). SMS codes are not allowed for staff.
- Access only from allowed networks: Cloudflare Access in front of `admin.dakly.app` with Dakly's identity provider (Google Workspace), plus an optional IP allowlist.
- Sessions last 8 hours, idle timeout 30 minutes, one active session per staff member.

#### Home

- Today's numbers: new sign-ups, new paying shops, MRR, failed renewals, open reconciliation items, abuse flags, provider health (green, amber, red per provider), AI spend today against the daily budget.
- A list of "needs action" items assigned to the signed-in staff member.

**Built (ADM-17).** Staff home reads `GET /admin/home`. New sign-ups count shop registrations since midnight in Asia/Dhaka. New paying shops count the first live paid subscription period that starts today. MRR shows the current paid run rate using the pre-VAT amount on the paid invoice. It divides quarterly and annual prices by three and twelve, respectively, and rounds the total to the nearest poisha. Trials and unpaid or read-only subscriptions are excluded from MRR. Suspending a shop leaves its paid subscription in MRR. A refund does not restate MRR. Older receipts without explicit period fields use the UTC dates in their recorded line description. See the [company metrics glossary](../product/glossary.md#company-metrics).

Failed renewals count shops with a prior paid period that first went past due today, including shops that have since paid. Open reconciliation items count unmatched and escalated settlement lines plus verified live billing payments still unconfirmed after 72 hours. Abuse counts open reports. Those two cards link to their queues. Provider health uses last-hour results when there is traffic and last-day results otherwise. Error rates below 5% are healthy, 5% to below 20% are degraded, and 20% or above are incidents. AI spend sums all shops' stored provider costs since midnight in Dhaka and shows the optional platform budget (`AI_DAILY_PLATFORM_BUDGET_MICRO_USD`). The per-shop AI ceiling is separate.

Support and trust and safety have the basic sign-up figure. Super admins, finance, ops and analysts also see billing figures and AI spend. Provider, reconciliation and abuse sections follow their existing read roles. Needs action shows up to ten in-progress data requests assigned to the signed-in staff member, ordered by due date. No customer details, case notes or provider credentials are returned. Synthetic Chromium screenshots are in [the ADM-17 evidence folder](../design/evidence/adm-17/).

#### Shops

- **List:** search by store name, owner phone, store ID, Facebook page ID, order number or invoice number. Columns: store, owner, plan, status (trial, active, past\_due, read\_only, suspended, deleted), MRR, sign-up date, last active, health score, flags. Filters on each. Export to CSV (finance and super admin only, logged).
- **Shop detail**, with tabs:
  - **Overview:** owner and team (names and roles, phones masked), plan and renewal, balances, connected channels (Facebook page, Instagram, WhatsApp number, quality rating), connected couriers and gateways (status only, never secrets), extensions on, usage this period against limits, health score and reasons.
  - **Billing:** subscriptions, invoices, payments, refunds, credit notes, balance ledger. Actions: refund, issue credit, extend trial, apply coupon, change plan, adjust balance, all with a required reason. Account recovery for a shop user (remove 2-step, replace a lost phone or email, sign out everywhere) with identity checks, a reason and notifications to the user and the store Owners; the shop sees it in its audit history (ADM-10).
  - **Messaging:** WhatsApp and SMS sent, delivered, failed, opt-outs and blocks in the last 30 days; template list with approval status; sender ID.
  - **AI:** AI replies, tokens and cost this period; recent AI replies flagged by owners; per-shop AI switch (on, paused) and per-shop monthly AI cost cap.
  - **Activity:** the shop's own activity log (read-only) and every admin action ever taken on this shop.
  - **Support access:** request access, see current grants.
  - **Danger zone:** suspend, unsuspend, schedule deletion, export data. Each needs a reason and is written to the audit log first (D28: no second approver).

**Built (ADM-14).** The shop Billing tab shows the current subscription, trial and scheduled plan, with separate pages of invoices, credit notes and Dakly billing payments. Super admins, finance and analysts can read it. The read records a staff audit entry and returns billing summaries without billing addresses or gateway credentials. Refunds and wallet credits stay in their existing tabs.

Super admins and finance can extend an existing trial to a later date and schedule an offered plan for the next bill. Both actions require a reason and confirmation and write the staff and shop audit entries before the change. The current charge stays in place. A pending subscription checkout blocks changes until it clears. The ADM-14 checks use fake payment fixtures. Real Nagad sandbox confirmation remains pending merchant credentials. See the synthetic [desktop and mobile screenshots](../design/evidence/adm-14/).

#### Support access (view as shop)

- A support agent clicks Request access and chooses scope (read-only or read and write) and duration (30 minutes to 24 hours). The owner gets an in-app prompt and a code sent to their verified email. Access starts only when the owner approves.
- During access, the admin opens the shop app in a separate session marked by a red bar: "Dakly support (Rahim) is viewing this store. Read-only. Ends 15:40." The owner also sees a banner that support is in their store, with an End now button.
- Messages, orders and customer data are visible only inside this granted session. Outside it, admin screens show counts and metadata, never message bodies or customer phone numbers.
- Break-glass: a super admin can open read-only access without consent during a security incident or legal request. It needs a written reason, alerts the other super admins, and is listed in the shop's activity log.

Support session checks and Owner request lists read current rows without explicit row locks. Customer reads return full phone numbers and remain serialized with the Owner ending access. The support banner checks its session every 30 seconds while visible. Customer reads and writes keep their authorization locks and record audit and activity. Code-delivery failures and temporary send limits leave consent pending; unexpected failures reach the error handler.

#### Plans and pricing

- Plans: name, monthly and yearly price, trial length in days (0 for no trial, D34), VAT inclusive or not, limits (stores, team seats, contacts, AI credits, automations, social accounts), included extensions, visibility (public, hidden, legacy).
- Staff with the finance or super admin role create a plan (a new code, which never changes), edit its values, and add or remove any allowance name in the limits (for example the free plan's AI allowance). The limits sent replace the stored ones. Each change needs a reason and writes a `plan.created`, `plan.updated` or `plan.retired` audit row first; the update row also keeps the previous limits.
- Retiring a plan is permanent: nobody can pick it again and it can no longer be edited, but shops already on it keep it until they change plan. Hiding a plan (not public) is the reversible option.
- Add-ons: Chats AI add-on tiers.
- Unit prices: SMS per message, WhatsApp margin over Meta's rate per category, AI credit packs.
- Coupons: code, percent or fixed, duration (once, 1 to 36 months, forever), limit of uses, expiry, which plans. After first redemption the discount and duration are fixed; staff create another coupon to change them. The lifetime redemption count cannot decrease. See [billing rules](07-payments-and-billing.md#how-it-works) for invoice timing.
- Changing a price never changes existing subscribers until their next renewal, and only if "Apply to existing" is ticked, which schedules a 30-day notice to each affected shop.
- VAT rate and invoice details (Dakly's legal name, BIN, address) live here and are read by invoicing.

Built so far (ADM-4, plans catalogue): the `/plans` screen lists every plan and lets super admins and finance edit name, monthly and yearly price, trial days, allowances and visibility. Analysts can read it. Each save needs a reason and a confirmation, writes `staff_audit_log` first in the same transaction, and keeps the allowance names the plan already has. Subscribers keep the price stored on their current period. Coupons, add-ons, messaging prices, VAT, "Apply to existing" and the 30-day notice wait for PAY-7 and PAY-8.

**ADM-15 pricing editor.** On `/pricing`, analysts can read the plan and AI credit pack catalogues. Finance and super admins can change a fixed pack price or a plan's AI credit allowance per billing period. Each save needs confirmation and a reason of 10 to 1000 characters. The transaction writes the previous and new values to `staff_audit_log` before saving the edit.

Fixed pack prices are stored in poisha. The shop pack list and new quotes use the new price, while issued quotes retain the price they were issued with. A plan edit replaces only `ai_credits` and applies to shops on that plan in the current period. A full plan form opened before the allowance changed must be reopened before it can save. Retired plans stay read-only. The custom top-up rate, quote lifetime, VAT, weights and payment methods are shown for reference.

#### Billing operations and reconciliation

Built so far (ADM-4, reconciliation queue): the `/reconciliation` screen lists settlement lines that are `unmatched` or `escalated`. Super admins and finance can mark a line as a gateway error (it leaves the queue) or escalate it (it stays). Both need a reason and a confirmation, and write `staff_audit_log` first in the same transaction. Analysts can read.

Built so far (ADM-4, refunds): finance and Super admin staff open a shop, choose the **Refunds** tab and refund all or part of a verified Dakly billing payment (`GET /admin/stores/:storeId/refunds/payments`, `POST /admin/stores/:storeId/refunds`). The request carries a reason of 10 to 1000 characters, an idempotency key made by the screen, and a confirmation. One transaction rechecks the staff member, writes the staff and shop audit rows and reserves the amount on the payment; only then is the gateway called, outside any transaction. No second approver is needed at any amount (D28). A gateway refusal releases the reservation; a gateway that does not answer leaves it reserved and the refund `pending` for reconciliation. Nagad has no refund API, so its payments are refunded in the Nagad panel and recorded in the same tab with the panel's reference (`POST .../refunds/record`): no gateway call, the refund is `recorded_manually` and takes the money at once. A refund left `pending` by a silent gateway is listed in the tab (`GET .../refunds/pending`) and settled from what the gateway panel shows (`POST .../refunds/:refundId/resolve`): `refunded` records it as `recorded_manually`, `not_refunded` releases the amount. Each action needs a reason and writes the staff and shop audit rows first. A refund can be settled by hand only after 10 minutes, so a gateway call that is still running cannot be overruled. Finance and Super admin staff also see these refunds from every shop on the reconciliation screen (`GET /admin/reconciliation/refunds`, read through the `pending_refunds_before` definer function); each row opens the shop's Refunds tab (`/shops/:storeId?tab=refunds`).

Finance and Super admins can match an open settlement line by entering the live Dakly billing payment ID and confirming a reason. The payment must have a verified capture on the same gateway for the line's gross amount and must still be unconfirmed. An exact gateway reference takes priority. Dakly rechecks the staff session and shop conflict before the audit row, line link and settlement time commit together. Matching funds does not change the payment's verification status. The nightly job and a staff match can only settle a payment once.

The queue lists verified live Dakly billing payments with no settlement confirmation 72 hours after the recorded success time. Analysts can read open lines and overdue payments. Finance and Super admins also see matched lines and can open a refund for the payment linked to a line. That action uses the same permissions, audit, refund limits and credit notes as the shop Refunds tab. Staff record Nagad refunds after making them in the merchant panel.

- All invoices, payments and refunds across shops, with filters.
- **Reconciliation queue:** lines from the nightly gateway settlement import that did not match a Dakly payment, and Dakly payments that no settlement line confirmed after 3 days. Actions: match by hand, mark as gateway error, create a refund, escalate.
- **Dunning view:** shops in past\_due and read\_only, with retry history and one-click "Send reminder now".
- Monthly close report: gross, VAT, refunds, net per gateway, exported as CSV for the accountant.

#### Providers and messaging health

- One row per provider: WhatsApp BSP, SMS primary (Alpha SMS) and backup (SSL Wireless), payment gateways (Dakly's own accounts), OpenAI (D17), SendGrid (D22). Courier rows come with the courier release (D21).
- For each: status, error rate and latency over the last hour and day, balance with the provider where there is one (SMS credit, WhatsApp prepaid), and the date the credentials expire.
- Actions: switch SMS traffic to the backup provider, pause a provider, rotate credentials (opens the secrets workflow, never shows the secret).
- WhatsApp: each shop's number with quality rating and messaging tier from Meta, templates pending or rejected, and alerts when a number drops to Low quality.
- SMS: sender ID (masking) requests per shop, with status (requested, submitted to operator, approved, rejected).

#### AI operations

- Spend today and month-to-date against budget, by model and by feature (Chats replies, content, campaigns, Ask Dakly AI).
- Top 20 shops by AI cost, and shops whose cost exceeds their plan revenue.
- Global switches per AI feature: on, paused (fall back to "a person will reply soon"), or using the cheaper model only.
- Prompt and model version in use per feature, with rollout percentage. Changes go through feature flags (3.10).
- Flagged AI replies: replies owners marked as wrong, with the conversation excerpt shown only if the owner allowed sharing when flagging.

#### Trust and safety

- Queue of automatic flags: high opt-out rate (over 2% of a send), high WhatsApp block rate, SMS complaints, sudden contact import over 10,000, sign-ups from the same device or payment account, keyword hits for banned products (drugs, weapons, gambling, adult, fake goods) in product names and campaigns.
- Actions: dismiss with a note, warn the shop in the app, pause sending, suspend the shop. Suspension stops all sending and AI but keeps data and lets the owner export it.
- Global block lists: phone numbers that asked never to be contacted by any Dakly shop (if regulation requires), and banned keywords.

#### Feature flags and announcements

- Flags with targeting by percentage, plan, shop ID list or staff only. Every flag shows who changed it and when.
- Extension rollout uses the same flags (for example Physical Shop beta for 20 shops).
- Announcements: in-app banner or modal, audience (all, plan, shop list), schedule, language (Bangla and English). Maintenance banner with start and end time.

Super admins and Ops can list, schedule and cancel announcements through `/admin/announcements`. Both translations, the audience and a start and end time are required. Scheduling and cancellation each write one staff audit entry with a reason. Shop display and the staff editor follow in separate slices.

The shop announcement API returns active notices using the signed-in shop and its current plan. It excludes cancelled notices, notices outside their scheduled window and notices for other audiences. The shop response contains the bilingual messages and their display settings. The shop workspace displays banners and presents modals one at a time. Staff on the shop account can switch between Bangla and English. A modal dismissal applies to the current shop workspace.

Super admins and Ops can open Announcements from Staff home. They can schedule Bangla and English copy with an all-shop, plan or selected-shop audience, using Dhaka time. Maintenance notices use a banner. Scheduling and cancellation each require an audit reason. The list shows the audience, schedule, both messages and cancellation state.

#### Metrics

The Company reports page shows Dhaka calendar month-to-date shop sign-ups to all staff. Super admins, finance, operations, and analysts also see new paying shops this month and a snapshot of paying shops, active trials, and MRR. Paying shops are shops with an active subscription and a verified paid period covering the report time. Active trials come from unexpired trial subscriptions. The scoped staff reporting function uses the ANA-4 glossary definitions and the discounted full-period price for prorated upgrades. Current MRR is unavailable when an older receipt is missing the period data needed to determine its discount.

The Month filter opens closed Dhaka calendar months. `GET /admin/company-reports?month=YYYY-MM` counts sign-ups and, for the same billing roles, shops whose first verified paid period began that month. Both counts stop before midnight on the first day of the following month (`until` in the response). A renewal is excluded when the shop already had a qualifying period. The current month keeps the full month-to-date report. Billing roles also see recorded month-end MRR and subscription counts, along with churn, trial conversion, and activation for covered signup and billing cohorts. The month filter is shown in the [desktop](../design/evidence/adm-8/report-history-1440.png) and [phone](../design/evidence/adm-8/report-history-360.png) captures.

Company metric history starts when recording is enabled. It saves the subscription state, current period and coupon terms in the transaction that changes them. It saves only the first qualifying connected chat channel and first sent or received chat timestamp for each newly signed-up shop. Drafts, failed sends, internal notes and system lines do not count. The records hold shop IDs, dates and billing terms without message content or customer details. A month-end snapshot requires evidence recorded by the close. A cohort requires coverage from the start of its month. Churn and trial conversion wait seven days after the close, and activation waits fourteen. Churn hides the rate and its counts when fewer than 20 shops were paying at the start. A shop returning to a verified paid period in the grace window or moving to Free before that window closes is excluded from churn. Pausing messages or suspending a shop does not change its billing state. Trial conversion uses the last recorded trial end, excluding trials stopped before that date. Earlier periods have no fallback estimate. The saved facts remain when the underlying chat or closed shop data is purged. The [desktop](../design/evidence/adm-8/measured-history-1440.png) and [phone](../design/evidence/adm-8/measured-history-360.png) views show synthetic measurements.

- MRR, ARR, new MRR, expansion, contraction, churned MRR, net MRR movement by month.
- Trial-to-paid conversion, logo churn, revenue churn.
- Activation: share of new shops that connected a channel and sent or received their first chat message within 14 days of signup.
- Usage: messages, AI replies, orders created, campaign sends per day.
- All definitions come from the Glossary tab; the admin panel uses the same metric service as the shop app, so numbers never disagree.

#### Staff and audit

- Staff list, roles, last sign-in, 2FA method and active sessions. Super admins can change roles and disable staff. Disabling ends all sessions at once.
- The staff disable API requires a super admin and a reason. It protects the last active enrolled super admin, records the actor and the status change, and revokes the disabled account’s sessions, challenges and support grants. Repeating a disable preserves the original audit entry.
- Super admins can change a staff role with a reason. The API rejects a stale role selection, protects the last active enrolled super admin and revokes the target’s existing sessions before the account can sign in under its new role.
- Super admins can open Staff accounts from the staff home. The roster shows each staff member’s role, enrollment status, last sign-in in Dhaka time, configured two-step methods and currently usable session count.
- **How to invite staff** on the roster explains the role and reason handoff to the trusted-host operator. The operator verifies the employee’s Cloudflare Access identity, attests their contacts and privately delivers an audited one-use enrollment proof. Follow the [staff authentication runbook](../development/staff-authentication.md#provisioning) for provisioning and renewal.
- The staff roster offers role changes and account disable for active accounts. Both forms require a reason for the audit log and refresh the roster after the change.
- Admin-screen staff invitations are deferred from Release 1 (D53). The screen explains the handoff. A trusted-host operator provisions staff and issues enrollment proof through the [staff authentication runbook](../development/staff-authentication.md).
- **Audit log:** every admin action with who, when, IP, shop, action, before and after values, and reason. Searchable and exportable by super admins. Append-only; nobody can edit or delete it.

#### Data requests

- Requests from shops (export all data, delete store) and from their customers through the shop (delete my data). Status, due date, who handled it. Export produces a signed R2 link valid for 7 days.

### How it works

1. **Separate app, same backend.** The admin panel is its own Next.js app calling `/admin/*` API routes in the NestJS monolith. These routes use a separate guard: the staff JWT is issued only by the admin sign-in, carries the staff role, and is never accepted by shop routes, and the other way round.
2. **Crossing tenants on purpose.** Shop routes always run with row-level security set to one store. Admin routes use the same app database role as the shop app, with no bypass of row level security ([ADR 0005](../adr/0005-cross-store-access-through-functions.md)): store lists come from `admin_store_overview`, and one store's data is read inside that store's scope under a support grant. Every admin query goes through a service that (a) checks the staff role's permission for that action, (b) strips fields the role may not see (message bodies, customer phones, secrets), and (c) writes an audit row in the same transaction as any change.
3. **Support access** creates a time-limited grant row (staff, store, scope, expiry, approved\_by owner). The support session uses its own opaque token bound to the grant and live staff session; it never becomes a shop user or Owner. Every action taken in that session is logged in both the shop's activity log and the admin audit log, with the staff member's name.
4. **Risky actions** (store deletion, refunds or credits above ৳50,000, bulk price changes, global AI pause, break-glass access) need only one staff member with the right role (D28). Each runs through one admin service method that takes a reason and writes `staff_audit_log` before the change, so a second approver could be added there later without changing the record.
5. **Money actions** call the same billing service the shop app uses (tab 10). The admin panel never writes to billing tables directly, so invoices, ledgers and gateway calls stay consistent.
6. **Provider switches and kill switches** are feature flags read by the workers on every job, cached for at most 30 seconds, so a switch takes effect across the system within a minute.
7. **Metrics** are read from the analytics store (Postgres materialised views at launch, ClickHouse later), refreshed every 15 minutes, never from live transactional queries.

### Business rules

- **ADM-R1** Staff accounts must use a passkey or TOTP. Accounts without 2FA cannot sign in.
- **ADM-R2** The admin panel is reachable only through Cloudflare Access with Dakly's identity provider; the origin rejects any request without a valid Access token.
- **ADM-R3** Every write action requires a reason of at least 10 characters and creates an audit row in the same transaction. If the audit write fails, the action fails.
- **ADM-R4** Staff cannot see message bodies, customer phone numbers or files of a shop unless a support access grant is active, or break-glass is used.
- **ADM-R5** Nobody, including super admins, can see stored secrets (gateway keys, Facebook tokens, courier keys). They can only see status and rotate them.
- **ADM-R6** Risky actions (rule 4 above) show a confirmation with the action's effect; no second approver is required (D28).
- **ADM-R7** Staff cannot act on a store they own or work in (conflict of interest check on phone and email).
- **ADM-R8** Balance adjustments are ledger entries with a type (credit, debit, refund, goodwill), never edits of a balance number.
- **ADM-R9** A suspended shop keeps all its data and can still sign in to export it and see the reason for suspension.
- **ADM-R10** Price changes for existing subscribers need 30 days' notice to the shop by SMS, WhatsApp and in-app.
- **ADM-R11** The staff audit log (`staff_audit_log`) is kept for at least 7 years (financial records, D39), stored append-only with a daily hash chain so tampering can be detected. The shop's own `audit_log` follows D31.
- **ADM-R12** Admin exports containing personal data are watermarked with the staff member's name, expire after 24 hours and are logged.

### Roles and permissions

| Capability                            | Super admin | Support               | Finance     | Ops         | Trust and safety | Read-only (analyst) |
| ------------------------------------- | ----------- | --------------------- | ----------- | ----------- | ---------------- | ------------------- |
| Search and view shops (metadata)      | Yes         | Yes                   | Yes         | Yes         | Yes              | Yes                 |
| Request support access                | Yes         | Yes                   | No          | No          | Yes              | No                  |
| Break-glass access                    | Yes         | No                    | No          | No          | No               | No                  |
| Refunds, credits, balance adjustments | Yes         | Up to ৳2,000 goodwill | Yes         | No          | No               | No                  |
| Plans, prices, coupons, VAT           | Yes         | No                    | Yes         | No          | No               | No                  |
| Reconciliation                        | Yes         | No                    | Yes         | No          | No               | View                |
| Providers and kill switches           | Yes         | No                    | No          | Yes         | No               | View                |
| Feature flags and announcements       | Yes         | No                    | No          | Yes         | No               | No                  |
| List and resolve abuse reports        | Yes         | No                    | No          | No          | Yes              | No                  |
| File an abuse report                  | Yes         | Yes                   | Yes         | Yes         | Yes              | No                  |
| Suspend or unsuspend a shop           | Yes         | No                    | No          | No          | Yes              | No                  |
| Delete a store                        | Yes         | No                    | No          | No          | No               | No                  |
| Metrics                               | Yes         | Basic                 | Yes         | Yes         | Basic            | Yes                 |
| Staff and roles                       | Yes         | No                    | No          | No          | No               | No                  |
| Audit log                             | Yes         | Own actions           | Own actions | Own actions | Own actions      | No                  |

### States and edge cases

| Case                                           | What happens                                                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Owner does not answer a support access request | Request expires after 30 minutes; the agent can ask again or help without access.                                            |
| Owner ends access early                        | The support session ends within 10 seconds; open pages show "Access ended by the owner".                                     |
| Staff member leaves Dakly                      | Disabling the account in the identity provider and in the panel ends all sessions and grants immediately.                    |
| Provider switch while sends are in flight      | Jobs already handed to the old provider finish there; new jobs go to the new one.                                            |
| Global AI pause                                | Inbound messages still arrive and are routed to people; shops see a banner "AI replies are paused by Dakly for maintenance". |
| Metrics refresh fails                          | Page shows the last good time ("Updated 45 min ago") instead of wrong numbers.                                               |

### Events and notifications

Events: `admin.action` (every write, with type), `support_access.requested`, `support_access.granted`, `support_access.ended`, `store.suspended`, `store.unsuspended`, `store.deletion_scheduled`, `price.changed`, `flag.changed`, `provider.switched`, `ai.paused`.

Alerts to staff go to a Dakly Slack channel and the admin home (shops get transactional email under D20; staff alerting through Slack is internal and allowed). The shop app shows the suspension reason. Staff warnings use an in-app notice.

### Acceptance criteria

1. **Given** a staff account without 2FA, **when** it signs in, **then** it is forced to set up a passkey or TOTP before seeing any page.
2. **Given** a request to `admin.dakly.app` without a Cloudflare Access token, **then** the origin returns 403.
3. **Given** a Support role, **when** they open a shop's Chats data without a grant, **then** they see counts only, no message text.
4. **Given** the owner approved read-only support access, **when** the agent tries to send a message, **then** it is blocked and logged.
5. **Given** any admin write, **when** the audit insert fails, **then** the change is rolled back.
6. **Given** a refund of ৳60,000, **when** a finance user submits it with a reason, **then** the audit row is written before the gateway call, and the refund runs without a second approver.
7. **Given** ops switches SMS to the backup provider, **when** a new SMS job runs within 60 seconds, **then** it uses the backup provider.
8. **Given** a shop token, **when** it calls any `/admin/*` route, **then** it gets 403, and a staff token on shop routes gets 403.
9. **Given** MRR on the admin metrics page and the sum of active subscriptions, **then** they match to the taka.
10. **Given** a suspended shop owner signs in, **then** they see the suspension reason and can export their data, and nothing is sent from their store.

### Beyond the prototype

The prototype has no admin panel at all; everything here is new. Patterns taken from other products:

- **Support access with consent:** Shopify collaborator access requests and Intercom's "impersonate with permission" both require the account owner's approval and show who is inside. Dakly copies the consent, the time limit and the visible banner.
- **Audit trail:** standard in Stripe's dashboard for sensitive actions and in banking back offices (two-person approval there too, which Dakly does not need at its size, D28); Bangladesh Bank expects strong audit trails from anyone touching payments.
- **Kill switches and flags:** the pattern from LaunchDarkly-style flag systems, built in-house in release 1 as a simple table with caching, because a third-party flag service is not needed at Dakly's size.
- **Messaging health:** WhatsApp quality ratings and messaging tiers are Meta's own signals; BSP dashboards (Gupshup, 360dialog) show them per number, and Dakly surfaces them per shop.

Build advice: do not build a generic CRUD admin over the database (for example by pointing a table editor at Postgres). Every admin action must go through domain services so that rules, ledgers and audit stay correct.

## Prototype screens

The admin panel has no prototype. Build it from this doc with the components in `packages/ui`.

## Engineering

### Release 1 scope

Shops list and detail; support access with the owner's consent; plans, prices, coupons and VAT rate; invoices, refunds, credits and balance adjustments; payment reconciliation queue; messaging providers and template status; AI usage and cost per shop with kill switches; abuse queue; feature flags; basic company metrics; staff accounts and audit log; announcements; data export and delete requests.

### How it works

1. Separate app at `admin.dakly.app` behind Cloudflare Access, with its own staff sessions.
2. Staff accounts are `staff_users`, never shop `users`. Passkey or TOTP is required.
3. Staff roles: super admin, support, finance, ops, trust and safety, analyst (`staffRoles` in `packages/contracts/src/admin.ts`). Refunds over a limit, plan overrides and data deletion need a reason and an audit row (no second approver, D28).
4. Staff read shop data only through a support grant: the shop Owner approves a request in the app; the grant names supported capabilities and expires after 30 minutes to 24 hours. The current implementation supports customer reads by ID and customer creation only; chats, orders and billing are not support capabilities yet. The shop sees a banner while staff are inside.
5. Admin queries for one shop run through `TenantDatabase.forStore` with the granted store id, so RLS still applies. The admin API never connects as a role that bypasses RLS.
6. Cross-store screens (shops list, usage totals, reconciliation) read from `SECURITY DEFINER` report functions or read-only views built for them (pending review must-fix), never by switching RLS off.
7. Every staff action goes through domain services (no generic table editor over the database) and writes `staff_audit_log` (append-only, kept at least 7 years) and the shop's own audit log when it touches a shop.

### Rules

1. No staff action without a matching audit row.
2. No shop data without an active support grant.
3. Kill switches (AI for one shop or everyone, SMS provider switch) take effect within one minute.

### Data

`staff_users`, `staff_sessions`, `staff_audit_log`, `staff_audit_log_days` (ADM-R11 daily hash chain), `abuse_reports` (abuse and compliance queue), `platform_daily_metrics` (MRR, sign-ups, failed renewals, AI spend; owner functions only), `gateway_settlement_lines` (reconciliation queue, feature 07), `platform_settings` (AI models, rates, announcements), all global; `data_requests` is per store; staff exports and settlement reports are `files` rows with no store; `support_grants` lives under the store's RLS so the owner approves it in the shop app. Plans and coupons are in feature 07's tables. Store lists read `admin_store_overview` ([ADR 0005](../adr/0005-cross-store-access-through-functions.md)). Full design: [docs/data](../data/README.md).

### Acceptance

- Given a support agent without a grant, when they open a shop's chats, then the API returns 403 and writes an audit row.
- Given MRR on the metrics page, then it equals the sum of active subscriptions to the taka.

## Open questions

None.

## ADM-1 implementation

The staff app now provides Access-protected password sign-in, real passkey or TOTP enrollment and verification, sign-out and a minimal staff entry screen. Staff identities, challenges, sessions and transactions are separate from shop accounts. Provisioning requires a privileged operator and creates a single-use enrollment proof; no public signup or default password exists. Personal contact evidence is established by the operator and cannot be edited by the browser. See [staff authentication operations](../development/staff-authentication.md) for configuration, operator attribution, pending enrollment renewal and session behavior. Business screens and staff lifecycle controls remain later tasks.

## ADM-2 implementation

Staff can find a target by its exact shop slug or ID, then request read-only or read-and-write customer access for 30 minutes to 24 hours. The reason needs at least ten characters. The Owner sees the request at `/support-access` and receives a request-bound code at their verified email. Approval checks the current Owner, verified email state, current shop session and one-use code. Codes expire after ten minutes; unanswered requests expire after thirty minutes. Delivery happens after the request commits. If delivery fails or the Owner has no verified email, the saved request remains visible and staff see that no code was sent. The Owner can resend once they have a verified email. Denial and End now are Owner-only. Consent records the Owner as the actor in both audits.

Staff open an approved grant from the admin support screen. A sixty-second, one-use form POST transfers it to the fixed shop `/support/exchange` path. Its token stays out of URLs. The shop uses a separate host-only HttpOnly cookie restricted to `/support`; ordinary shop sessions remain intact. Every operation checks the current staff account, parent session, grant, expiry, conflict and feature scope. The verified support response carries an opaque delegation context; customer requests send it as a consistency precondition, never as authority or a shop selector. Replacing the support cookie in another tab rejects the old draft before effects. Customer responses are stamped and checked, queries are scoped and cancelled by delegation, and changing delegation disposes the old form and results. Approval belongs to the staff identity until its own expiry or end. After fresh authenticated sign-in, a new handoff can use the remaining approval; old tokens remain bound to their revoked or expired parent. Disabling staff permanently ends outstanding grants. Successful audited customer work refreshes the thirty-minute idle window without extending the eight-hour absolute session limit. A five-second authorization-status heartbeat displays ended access within ten seconds on an active, connected page and does not extend staff idle time. Browser throttling or offline pages cannot guarantee repaint timing; the API still revokes access on the next request.

The supported customer operations call the existing customer service in a short store transaction and write both audits in that transaction. Read-only write attempts are denied and logged. Support never receives Owner-only account, team, ownership or billing authority. Trusted staff contact matches to verified users persist as identity links, so changed phone/email details cannot erase an established own-store conflict. No customer accounts are merged.

Super admins can search audit history and request a CSV containing at most 1,000 matching entries. Larger matches fail with a request to narrow the filters. The durable export runs on the existing `bulk` queue, shows progress, includes the requesting staff name, logs issuance/download and expires after 24 hours. Downloads require the same requesting identity and a current Super admin session; the issuing session must remain current. Expired artifacts are deleted in bounded batches. This first small export uses PostgreSQL storage, not R2 and not the later bulk customer-data export system.

Staff audit rows and seals are append-only to the app role, retained indefinitely here with a minimum policy of seven years. A daily hash chain uses database timestamps with full microsecond precision and deterministic row order. Per-day locks include transactions that commit after midnight without holding a global writer lock. The worker catches up seven days per tick, including empty days; verification is available in bounded 31-day ranges. A database owner could rewrite rows and all hashes together: detecting that attack requires an external trusted copy of the seals.

See [support and audit operations](../development/staff-support.md) for transport, sealing, export and verification details. Full shop-directory screens, staff lifecycle, recovery and bulk owner-data requests remain their own tasks.

## ADM-6 implementation

Super admins can review and confirm read-only break-glass access for a security incident or legal request. The existing customer scope supports reads by customer ID only. The preview shows the exact shop, reason, scope and deadline in Asia/Dhaka. Its deadline is thirty minutes from preview and confirmation expires in five minutes. Confirmation never moves that deadline. The signed effect binds the action ID, staff identity, current parent session and every displayed material value; target changes and stale confirmation require a new preview. No grant or alert intent exists before confirmation.

Both staff and shop audits record the actual actor, reason and read-only effect before the grant is created, in the same tenant transaction as durable alert intent. The grant uses the existing support handoff/session path and `isBreakGlass`, without Owner approval or membership. Every use rechecks current Super admin role, active/enrolled staff, live parent session, conflict, grant and expiry. Owner End now and staff disable remain effective; retries of a committed action cannot create another grant or revive ended access. Shop history and the access banner identify break-glass explicitly.

Current Super admins see a bounded break-glass alert history on the admin home. The separate worker delivers alerts to the configured internal Slack channel, with five bounded attempts, expiring claims and visible failure state. A Super admin can request another bounded retry after repair with an audited reason. Missing configuration cannot count as delivery. No recipient count or second approver blocks the action. The alert text contains event/staff/shop identifiers, purpose and deadline; free-text reasons remain in restricted Dakly history. Slack delivery is at-least-once across ambiguous remote acknowledgement or worker crashes.

This slice does not implement refunds, billing, deletion, global AI controls or account recovery. ADM-10 may reuse the effect signer and the transactional staff audit service at its own concrete recovery action. See [staff support operations](../development/staff-support.md) for deployment and local verification limits.

### ADM-10 implementation

Support and Super admins recover shop accounts at `/account-recovery`. An exact
verified phone or email lookup returns only the eligible account's ID and name.
Other staff roles, staff-linked accounts, staff-owned replacement contacts and
own/work-store conflicts are rejected. Staff identity links survive changes to
verified shop contacts; an unverified email does not establish a link.

The form records a reason type, a 10–1000 character explanation and check outcomes:
NID last four matched, shop details matched when the person belongs to a shop, and
call-back to the old number attempted. It never asks for document values. The
confirmation names the person, requested changes and five-minute deadline. A
replacement phone or email needs its own single-use code, bound to this action,
account, staff session and current account security state. Removing 2-step with no
replacement contact needs one such code sent to the account's current verified phone
or email, chosen on the confirmation screen. An account with neither is refused with
`RECOVERY_CONTACT`. Sign-out-only recovery needs no code.

One account transaction locks the person, their shops in ID order, the staff row
and staff session. Memberships are refreshed after store-lock waits, so a former
shop receives neither notices nor history. New memberships serialize through the
user identity lock. It checks current authority again, inserts `staff_audit_log`
before changing credentials, removes selected TOTP and backup codes, changes
verified contacts, cancels pending self-service recovery, revokes every session,
records staff-attributed account history and writes encrypted notice intents.
Any failed write rolls everything back. The same authority, target and state checks
run once before any code is consumed, so a refused request leaves the codes usable.
Codes are then consumed before the recovery transaction takes its locks and are never
restored. The persisted action ID rejects replay, including sign-out-only recovery.
No cache operation is needed to revoke access.

Security notices name what changed, when and the reason type. Each available
verified old and replacement contact receives its channel's notice. Every relevant
Owner receives both SMS and email when both are verified, including disabled Owners.
Shared destinations are deduplicated. The existing account notice worker retries
individual durable deliveries. Recovery does not wait for delivery. A request can
cover at most 100 shops and 1,000 distinct Owners; overflow fails before mutation
or audit, and never silently drops recipients. With the current one-active-Owner-per-shop rule, at most 204 messages are
constructed before deduplication.

`GET /account-recovery-history` requires the current shop Owner and reads immutable
RLS-protected mappings to the shops involved at recovery time. Later membership
in another shop cannot expose older recoveries there. A later Owner of the original
shop can read its history. ACC-13 will integrate this endpoint into the full Owner
audit page. The person's `/security` page already displays “Recovered by Dakly
support”, date and reason type through `GET /me/security-history`; ACC-8 will
integrate it into the full Security screen. Neither endpoint exposes the free-text
staff reason, check outcomes, or document data.

## ADM-5 implementation

### Kill switches

Super admins and ops staff can pause AI replies, campaign sending or social posting for every shop or for one shop. Analysts can read the list. A change needs a reason of at least ten characters and `confirmed: true`; resuming needs a reason too. The staff audit row (`kill_switch.paused` or `kill_switch.resumed`) is inserted first, in the same transaction as the change, so a refused change leaves no audit row. A shop switch also checks the staff member's live session and conflict of interest (ADM-R7).

A paused switch is a row in `kill_switches`; resuming deletes it and `staff_audit_log` keeps the history. Workers read the table through `KillSwitchesService` with a 30 second cache. The campaign batch and post publishing jobs check it first and, while paused, move themselves back by one minute instead of running, so queued work waits and is not dropped. A paused AI reply does not wait: the AI reply service hands the chat to people with the reason `ai_paused` and the normal hand-over message, so no customer waits for the pause to end and the AI never answers old messages late. A switch therefore takes effect within a minute across the system. Contacts, orders, inbound messages and owner-written replies are not affected.

Routes: `GET /admin/kill-switches`, `PUT /admin/kill-switches/:feature` and `PUT /admin/stores/:storeId/kill-switches/:feature`.

### Provider health and AI cost

`GET /admin/provider-health` (super admin, ops, analyst) shows attempts and failures over the last hour and day for each vendor path Dakly records outcomes for: each AI model (failed and timed out runs from `ai_runs`, with average latency), SMS sent outside chats, and outbound chat messages per channel. Queued rows are not attempts. Balances, credential expiry and the SMS backup switch are not covered yet because no data records them.

`GET /admin/ai-cost?day=YYYY-MM-DD` (super admin, ops, finance, analyst) lists the 20 shops with the highest AI cost for a Dhaka day, with runs, failed runs and whether the shop passed the ceiling. Both reads go through `SECURITY DEFINER` report functions (`admin_ai_cost_by_store`, `admin_provider_health`), so no shop row, message text or customer data is returned.

The daily ceiling is one platform value, `AI_DAILY_STORE_COST_CEILING_MICRO_USD`, applied to every shop; with no value there are no alerts. A worker job runs every 15 minutes and sends one Slack notice per shop and Dhaka day to the staff alert channel, recorded in `ai_cost_alerts`. It does not pause the shop's AI; staff do that with the kill switch. The owner-set `daily_cost_ceiling_poisha` on `ai_agent_settings` is a separate, unenforced field and needs a currency rate before it can be compared with vendor cost.

### Operations screen

`/operations` in the admin app shows the three kill switches with a pause or resume form each (reason and a confirmation box), the shops paused on their own, a form to pause one shop by ID, the provider health table and AI cost per shop for a chosen Dhaka day. Super admins and ops can change switches; analysts see the same page without the forms. There is no admin design image, so it follows the shop app theme tokens, as the other staff screens do. Finance can read the AI cost route but has no link yet, because the page also loads provider health.

## ADM-9 implementation

### Data requests (API)

Table `data_requests` (migration 0138 adds `identity_evidence`, `retention_exception` and `completion_proof`). A request has a kind (`store_export`, `store_delete`, `contact_delete`), a status (`open`, `in_progress`, `done`, `rejected`) and a due date 30 days after it was made.

**Intake.** `POST /data-requests` takes `{ kind }` (plus `contactId` for `contact_delete`); `GET /data-requests` lists the shop's own 50 latest. The store comes from the session. Store export and store deletion need the Owner (the same right as closing the business); a customer's deletion needs the right to erase customers. One open request per kind per shop, and per customer for `contact_delete`. The Owner does not erase a customer through a request: the existing erase action stays for that, and the request is for a customer's "delete my data" the shop wants Dakly staff to verify and carry out.

**Staff handling.** Super admins and support staff see open and in-progress requests from every shop, oldest due date first (`GET /admin/data-requests?status=`, read through the `admin_data_request_queue` definer function, which returns request metadata and the notes staff wrote, never customer content). They work a request in three steps, each with a reason of 10 to 1000 characters and an audit row (`staff_audit_log` and the shop's `audit_log`) committed with the change:

1. `POST /admin/data-requests/:id/claim` moves `open` to `in_progress` and records who has it.
2. `POST /admin/data-requests/:id/complete` needs the identity evidence (what was checked to confirm who asked), the completion proof (where the result went), an optional retention exception (what is kept by law, such as invoices and the audit logs) and a confirmation. Only the staff member who claimed the request can complete or reject it.
3. `POST /admin/data-requests/:id/reject` closes it with the reason, kept as the note.

Completing runs the effect inside the same transaction as the audit row: `contact_delete` erases the customer through the existing erasure service; `store_delete` closes the store like the Owner's Close business (30 days, then the purge job), and only a super admin may complete it; `store_export` has no automatic effect. Staff conflict of interest (ADM-R7) is checked as for other store actions.

**Not built:** a bulk export file. The Owner already downloads customers and orders from the Close business screen, so an export request records that staff checked the owner and handed those over (the proof says how). A full archive with a signed R2 link valid for 7 days needs the storage design noted in [staff support](../development/staff-support.md).

### Reopening a closing store (API)

`POST /admin/stores/:storeId/reopen` takes a reason and a confirmation, for super admin and support staff. One transaction rechecks the staff member, writes the staff audit row (`store.reopened`) and calls the closure service, which marks the store active and writes the shop's own audit row. It fails with `STORE_REOPEN_NOT_ALLOWED` when the store is not closing or its 30 days are over. The subscription stays read only until the Owner picks a plan again.

### Data requests and reopen screens

`/data-requests` in the admin app (super admin and support staff) lists open and in-progress requests from every shop, oldest due date first; `?status=done` and `?status=rejected` show finished ones. Each card names the shop (linked to its page), the kind, when it was asked and the answer-by date. An open request shows a claim form. A request claimed by the signed-in staff member shows the completion form (identity check, data kept by law, proof, reason, and a confirmation that spells out the effect for that kind) and a reject button; a request claimed by someone else says so. A store deletion can only be completed by a super admin, so support staff see a note and the reject button only. The shop page shows a **Reopen this shop** card above the tabs when the shop is `closing` (super admin and support): reason and confirmation, then the closure is undone. The design set has no screen for either, so both follow the other admin screens and are **unverified against a design**. Screenshots at 1440 and 360 are in `docs/design/evidence/adm-9-data-requests/`, taken against a stub API.

## ADM-7 shop suspension

Super admins and trust and safety staff change a shop's suspension with `POST /admin/stores/:storeId/suspend` or `POST /admin/stores/:storeId/unsuspend`. The request needs a reason of 10 to 1000 characters and confirmation. One store transaction checks the live staff session, role and conflicts of interest, writes the staff audit row, and changes the shop's status. Suspension saves its reason. Unsuspension clears it. A shop that is closing stays on its closure schedule.

While a shop is suspended, dispatch stops queued chat replies, website replies and transactional messages. New campaign sends wait until the shop is active again. The worker can still settle receipts and cancellations. Automation jobs stop and record a failure. Comment replies are blocked. AI requests stop at the AI gate. Scheduled posts use the existing status check before reaching Meta.

The Owner can still sign in and see the reason, a WhatsApp link for Dakly support, and a link to export customers and orders. Other members see the suspension status and support link. Existing store and export permissions still apply. The owner view is shown at [1440 pixels](../design/evidence/adm-7/owner-1440.png) and [360 pixels](../design/evidence/adm-7/owner-360.png).

### ADM-11 danger zone tab

On `/shops/:storeId?tab=danger-zone`, super admins and trust and safety staff can suspend or unsuspend the shop. A closing shop stays on its closure schedule. The suspension banner stays visible across shop tabs and shows the saved reason. The ADM-7 rules for shop owners still apply.

Super admins and ops can pause or resume AI replies and campaign sending for this shop. Analysts can read both switches. The tab shows a shop pause and a platform-wide pause separately, since lifting the shop pause leaves a platform-wide pause in effect. Support and finance see the shop suspension status. Each change asks for a reason of 10 to 1000 characters and explicit confirmation. The existing ADM-5 and ADM-7 services write the staff audit row before changing the setting.

The tab uses the admin theme and existing shop layout. The design set has no image for this tab. Playwright used a synthetic API at device scale factor 1 for the [1440 px tab](../design/evidence/adm-11/danger-zone-1440.png), [360 px tab](../design/evidence/adm-11/danger-zone-360.png), [1440 px confirmation](../design/evidence/adm-11/unsuspend-1440.png) and [360 px confirmation](../design/evidence/adm-11/unsuspend-360.png).

### ADM-12 abuse queue API

Super admins and trust and safety staff list reports at `GET /admin/abuse-reports`. The queue includes reports for deleted shops. It filters by `storeId`, `status`, `source` and `category`, and returns newest reports first. Use `status=open` for pending reports and pass `nextCursor` as `cursor` for the next page. Responses include the report summary and resolution. Raw evidence stays outside this API under ADM-R4.

Staff with write roles can file a report with `POST /admin/stores/:storeId/abuse-reports`. They choose a category and enter a 10 to 1000 character description of the issue. The API records the source as staff and takes the reporter ID from the active staff session. The description serves as the filing reason. Use a summary free of customer message text, contact details and file links.

Super admins and trust and safety staff resolve an open report with `POST /admin/stores/:storeId/abuse-reports/:reportId/resolve`. Every resolution requires a 10 to 1000 character reason. The API checks the staff member's role, active session and conflict of interest again before applying the decision.

- `dismiss` keeps the reason as an internal note and marks the report dismissed. Staff can dismiss reports for deleted shops.
- `warn` sends a separate staff-written message to the shop owner as an in-app security notice. The report reason stays internal. If the shop has no active owner with an enabled account, the report stays open.
- `pause_sending` uses the ADM-5 campaign sending switch for the reported shop.
- `suspend` uses ADM-7. This reason appears in the shop app.

Warnings, pauses and suspensions require explicit confirmation. Each successful decision records the handler, time and reason, and commits the report and staff audit entry with the resulting change. The shop’s audit log also records warnings, pauses and suspensions. A refused change leaves the report open. An already resolved report returns a conflict.

### ADM-13 abuse screen

Super admins and trust and safety staff open Abuse reports from Staff home or from a shop's open report count. The queue starts with open reports. Shop ID, status, source, category and the page cursor are in the URL. Cards show the summary, source, date, status and any saved resolution. Each links to the shop by ID, and deleted shops still appear in the queue.

The resolution dialog shows what each action does and requires a reason. Warning the shop, pausing its campaign sending and suspending it also require confirmation. The warning form has a separate message for the owner. The suspension reason is visible to the shop. The queue refreshes after a resolution or when the API reports that another reviewer already resolved it.

The Shops list and shop detail show counts of open reports to super admins and trust and safety staff. Staff with write roles can file a report from shop detail. The filing form asks for a category and a summary. The ADM-12 API records the actions and applies any enforcement.

Playwright used synthetic data at device scale factor 1 for the queue at [1440 px](../design/evidence/adm-13/queue-1440.png) and [360 px](../design/evidence/adm-13/queue-360.png), the warning dialog at [1440 px](../design/evidence/adm-13/warning-1440.png) and [360 px](../design/evidence/adm-13/warning-360.png), and the [Shops list at 360 px](../design/evidence/adm-13/shop-flags-360.png).
