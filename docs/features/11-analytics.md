# Analytics

|           |                                                                    |
| --------- | ------------------------------------------------------------------ |
| Release   | 1                                                                  |
| Status    | Not started                                                        |
| Extension | Core                                                               |
| Code      | `packages/core/src/analytics/`, `apps/web/src/features/analytics/` |
| Tasks     | ANA-1 to ANA-4                                                     |

## Purpose

Shows the owner in Taka what Dakly earned them and where sales come from: chats, campaigns, automations, posts.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D20: the Email row in the Channels tab stays hidden until email campaigns ship.
- D21: courier performance needs courier data and moves to the courier release.
- D1 and D6: Shop counter and POS appear in the Sales tab only when those sources exist (POS by CSV import in release 1).

## Product requirements

### What it is for

Answer two questions for the owner: "How much did my marketing earn?" and "What should I do more of?" Analytics reads from the shared metrics service defined in the Glossary, so its numbers always match the Dashboard, Campaigns and Chats. Release 1, core (every plan). The Sales tab is new in this PRD; it is not in the design yet.

### User stories

- As an owner, I want one headline number for money my marketing earned, with the change from before, so I know if Dakly pays for itself.
- As an owner, I want to see what came back for every ৳1 I spent on messages, so I can compare SMS and WhatsApp honestly.
- As a marketer, I want to rank campaigns, automations, channels and posts by money earned, so I repeat what worked.
- As an owner, I want to see where messages lose people (sent → delivered → read → tapped → ordered), so I know what to fix.
- As an owner with a shop and a page, I want one view of all sales by source (chats, order link, shop counter, POS, website), so I see the whole business.
- As an accountant, I want to download the numbers as CSV.
- As a skeptical owner, I want to read how Dakly decides an order came from marketing, and change the window.

### Screens

| Screen                  | What it shows                                                                                                                                                                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Header                  | Title, one-line explanation, period picker (30 days, 3 months, 12 months, Custom range), "Compare with before" toggle, Download button                                                                                                                                                       |
| Headline card           | "Your marketing earned ৳X from N orders in the last P", change vs before; side card "৳Y came back for every ৳1 you spent on messages" with the cost line                                                                                                                                     |
| KPI row                 | Money from marketing, Orders, Messages sent, Tapped your link, Cost of messages, each with change and a one-line definition                                                                                                                                                                  |
| Tabs                    | Overview, Campaigns, Automations, Channels, Social posts, Sales                                                                                                                                                                                                                              |
| Overview tab            | Stacked area chart of money by channel per week (tap legend to hide a channel), three "Best" cards, the funnel "From message to order", one AI tip under the funnel                                                                                                                          |
| Campaigns tab           | Table: campaign, channel, sent date, sent, delivered, read, tapped, orders, money, cost, return per ৳1, status label. Sort by any column. Row opens Campaign results (tab 6). The Great or Good label in the design waits on open question Q16                                               |
| Automations tab         | Table: automation, trigger, people entered, messages sent, orders, money, cost, return per ৳1, on/off. Row opens the automation                                                                                                                                                              |
| Channels tab            | One row per channel (WhatsApp, SMS, Messenger, Instagram, Social posts; Email added when it ships): sent, delivered rate, read rate, tap rate, orders, money, cost, return per ৳1                                                                                                            |
| Social posts tab        | Table: post preview, network, posted at, reach, reactions, comments, link taps, chats started, orders, money. Data from Meta insights plus Dakly links                                                                                                                                       |
| Sales tab (new)         | Total sales by source: Chats, Order link, Shop counter, POS, Shopify, WooCommerce, Manual. Order count, sales money, average order value, share of total, change. Line chart by week. Footnote: "Sales counts every order. Money from marketing counts only orders after a message or post." |
| How Dakly counts orders | Side sheet: plain explanation of touches and last-touch credit, window selector 1, 3 or 7 days (owner only), example timeline, list of what is not counted                                                                                                                                   |

### How it works

#### Attribution engine

1. Every outbound message and tracked link records a touch candidate: store, customer, channel, source (campaign id, automation id or post id), sent at, and later delivered at, read at, tapped at.
2. A touch becomes eligible to earn credit by the Glossary rule: SMS when delivered, WhatsApp, Messenger and Instagram when read (email too, once it ships), any channel when the link is tapped, a social post only when the customer taps a Dakly link in it or starts a chat from it.
3. When an order is created (any source except cancelled orders and walk-in sales with no phone), the engine finds the customer by phone and looks back over the store's window (default 7 days) for eligible touches. The touch time used is the moment the touch became eligible (read or tapped time), not the send time.
4. The most recent eligible touch gets 100% of the credit (last touch). If none, the order is "not from marketing" and only appears in the Sales tab.
5. The attributed record stores order id, touch id, source, channel, order money at that time and window used. One order has at most one attribution record.
6. If the order is later cancelled, the record is deleted. If it is returned, money from marketing drops by the returned amount on the return date's recalculation (history is restated, not reversed on a later date, so past periods change when returns arrive; the page says "Includes returns up to today").
7. If the owner changes the window, attribution is recalculated for the last 365 days in a background job (under 10 minutes for 100,000 orders) and a banner says "Recalculating with the new 3-day window".
8. Test messages, messages to team members and messages that failed to send never create touches.

Edge cases: an order placed by phone with a different number than the one messaged is not linked (no fuzzy matching in release 1). For message receipts in the same minute, a tap wins over a read. Two taps with the same exact time are ordered by visit ID. If two other touches are still tied, a campaign wins over a workflow. A chat started from a Click-to-Messenger ad is not a Dakly touch (ads are out of scope) unless the customer taps a Dakly link.

#### Best cards

- **Best campaign:** highest return per ৳1 among campaigns sent in the period with at least 100 delivered and at least 3 orders. Shows money earned and "৳X back for every ৳1". If none qualify: "Send a campaign to 100 or more customers to see your best one."
- **Best channel:** highest return per ৳1 among paid channels with at least ৳500 cost in the period. Label says "Best return", not "most money", so a cheaper channel can win while another earns more. A second line shows the channel that earned the most money if it is different.
- **Best automation:** highest money from marketing among automations; ties broken by return per ৳1.

#### Funnel "From message to order"

Steps: Sent → Delivered → Read → Tapped → Ordered. Each step shows the count and "% of the step before".

- Sent and Delivered include every channel.
- Read uses only channels that report reads (WhatsApp, Messenger, Instagram). The step label says "(not SMS)" and its percentage is Read ÷ delivered on those channels only, so the bar never implies SMS was unread.
- Tapped counts unique people who tapped, all channels.
- Ordered equals "Orders from marketing" in the KPI row for the same period. This fixes the design, where the funnel showed 264 and the KPI showed 277.
- The AI tip under the funnel names the step with the biggest drop against the store's own 90-day median and suggests one fix (for example clearer offer, one button, send at the time customers read).

#### Compare with before

When on, each KPI shows the previous period value in grey, and charts draw the previous period as a dashed line. Period alignment follows the Glossary (previous period of equal length).

#### Download

CSV per tab, UTF-8 with BOM so Excel shows Bangla correctly. File name `dakly-analytics-<tab>-<from>-<to>.csv`. Columns match the table plus ids. Exports over 50,000 rows are generated in the background and offered as an in-app notification link valid for 7 days. Release 1 downloads directly: the tabs list campaigns, automations, channels and posts, which stay far below 50,000 rows in 12 months, so the background export waits until a tab can pass that.

### Business rules

- **ANA-R1:** Every metric uses the Glossary definition. No screen computes its own version.
- **ANA-R2:** Attribution is last touch with a store-level window of 1, 3 or 7 days (default 7). Only the owner can change it; the change is logged.
- **ANA-R3:** Money from marketing excludes delivery charge and subtracts returns. Sales tab money includes all non-cancelled orders and also excludes delivery, so the two can be compared.
- **ANA-R4:** Return per ৳1 is hidden when cost is ৳0 (free channels show "Free").
- **ANA-R5:** The funnel's Ordered step equals Orders from marketing.
- **ANA-R6:** Walk-in shop sales count in the Sales tab but never in marketing attribution.
- **ANA-R7:** Social post reach and reactions come from Meta and can lag up to 48 hours; the tab says "Facebook updates these numbers for up to 2 days".
- **ANA-R8:** Periods longer than 12 months are not offered in release 1. Reports read daily rollups (`store_daily_metrics`), kept 24 months; raw rows follow the retention in D31 (D39).

### States and edge cases

| State                                              | What the user sees                                                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| New store, no messages yet                         | Empty state: "Send your first campaign to see what your marketing earns" with a button to Campaigns. Sales tab still works if orders exist. |
| Messages but no orders yet                         | Numbers show ৳0 with "Orders usually arrive within 3 days of a message".                                                                    |
| Recalculating window                               | Banner, numbers dimmed until done.                                                                                                          |
| Meta insights not connected                        | Social posts tab shows Dakly link taps and orders only, with "Connect Facebook Page to see reach".                                          |
| Period with partial data (plan started mid-period) | Note: "Dakly started counting on 3 Oct".                                                                                                    |
| Very small numbers                                 | Percentages based on fewer than 20 people show "Too few to compare" instead of a change.                                                    |

### Permissions

Uses the Analytics area from Team and permissions (tab 1). Owner: all tabs and the attribution window setting. Admin: all tabs and the current window. Marketer (View by default): all tabs except the Sales tab, which needs Orders or Shop sales access; cannot change the window. Support agent and Shop counter staff: no access by default. "Download customer lists" is not needed to download Analytics CSVs, because they contain no phone numbers.

### Events

`attribution.created`, `attribution.removed`, `attribution.window_changed`, `analytics.exported`, `analytics.viewed` (tab, period) for product analytics.

### Acceptance criteria

- Given a customer read a WhatsApp campaign on day 1 and tapped an SMS link on day 3, when they order on day 5 with a 7-day window, then the SMS campaign gets the order and the WhatsApp campaign does not.
- Given the window is 3 days and a customer ordered 4 days after their only touch, then the order appears in the Sales tab and not in Money from marketing.
- Given an attributed ৳2,000 order is returned, then Money from marketing for its period drops by ৳2,000 on next refresh and Orders stays the same while the order is counted under returns.
- The Dashboard "Money from Dakly messages", the Analytics headline and the Overview chart total show the same value for the same period.
- The funnel's Ordered count equals the KPI Orders count for every period.
- Best channel with SMS ৳94 per ৳1 and WhatsApp earning more money shows SMS with label "Best return" and a second line naming WhatsApp as most money.
- CSV opens in Excel with Bangla names readable and the same totals as the screen.

### Beyond the prototype

The prototype's analytics numbers are samples and disagreed with each other. These additions make Analytics trustworthy at scale.

| Addition                                                                                                                  | Why                                            | Release |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------- |
| Profit view: money from marketing minus product cost, delivery and message cost, and return per ৳1 on profit              | Revenue can look good while profit is negative | 1       |
| Courier performance: delivery success, return rate, average days to deliver and COD payout delay per courier and district | Helps choose couriers; data Dakly already has  | 1       |
| AI agent report: chats handled, resolution rate, orders from AI chats, hand-over reasons, AI cost                         | Proves the Chats AI add-on pays for itself     | 1       |
| Cohort retention: of customers who first bought in a month, how many bought again in months 1, 2, 3                       | Standard retention view (Klaviyo, Shopify)     | 2       |
| Lift from holdout groups shown next to last-touch numbers                                                                 | Honest incrementality                          | 2       |
| All analytics served from the columnar store with pre-computed daily tables                                               | Required by the scale tab                      | 1       |

**Do not copy from the prototype:** every value on the page, the funnel counts (264 vs 277) and "best" cards. The Glossary and this tab define them.

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**Campaigns tab**

![Campaigns tab](../design/screenshots/analytics/campaigns.webp)

**Automations tab**

![Automations tab](../design/screenshots/analytics/automations.webp)

**Channels tab**

![Channels tab](../design/screenshots/analytics/channels.webp)

**Social posts tab**

![Social posts tab](../design/screenshots/analytics/social-posts.webp)

**How Dakly counts orders**

![How Dakly counts orders](../design/screenshots/analytics/how-dakly-counts-orders.webp)

## Where the prototype is wrong or missing

The prototype is a concept with sample data. Build from this doc, not from the prototype, where they differ.

### Design review: Analytics

Analytics answers the right question for a shop owner ("how much did my marketing earn?"), and the editable attribution window is a smart, honest touch. But its numbers don't match the Dashboard or Campaigns pages, or even its own sub-tabs. The team needs one metrics definition before engineering starts.

| Feature                              | What the design shows                                                                                                                                                                            | Gaps and questions for build                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Headline                             | "Your marketing earned ৳5,15,124 from 277 orders in the last 30 days", return per ৳1 spent (৳59), total message cost (৳8,739); 30 days / 3 months / 12 months; compare with before; CSV download | The Dashboard shows ৳3,42,800 for the same 30 days and the same 7-day rule.                                                                                                    |
| KPI cards                            | Money, orders, messages sent (9,182, 98.3% delivered), link taps (13.8%), cost                                                                                                                   | Good set. Tap rate is 13.8% here but the funnel works out to 17%.                                                                                                              |
| Revenue by channel chart             | WhatsApp ৳3,45,750, SMS ৳1,37,100, Social ৳32,274, tap to show or hide each                                                                                                                      | These add up correctly to the headline.                                                                                                                                        |
| Best campaign / channel / automation | Puja winback (৳204 back per ৳1), SMS (৳94 per ৳1), Welcome new subscribers                                                                                                                       | "Best" is ranked by return, not money: New Kurti earned more. Label it "Best return".                                                                                          |
| Message funnel                       | Sent 9,182, delivered 9,026, read 7,172, tapped 1,250, ordered 264, plus advice                                                                                                                  | 264 orders here vs 277 in the headline. SMS reads can't be tracked, so "Read" should say it's WhatsApp and email only on the chart itself.                                     |
| Campaigns tab                        | 4 campaigns, ৳3,67,300, sent, tap rate, orders, earned, return, rating (Great/Good)                                                                                                              | Lists "Weekend Panjabi sale" and "Back in stock: silk scarves", which are missing from the Campaigns page. Tap rates differ slightly from the Campaigns page (21.6% vs 21.3%). |
| Automations tab                      | ৳1,15,550 earned on autopilot, per-workflow results                                                                                                                                              | Welcome series is labelled "WhatsApp" here but "SMS, WhatsApp" on the Automations page.                                                                                        |
| Channels tab                         | Share of money, orders, return, read and tap rates, cost per message (WhatsApp \~৳0.95, SMS \~৳0.35, social free), email empty state with advice                                                 | Good comparison. Email costs are "almost nothing" but no email sender is set up anywhere.                                                                                      |
| Social posts tab                     | Ranked posts with reach, reactions, link taps, orders; insight that Bangla posts reach 30% more                                                                                                  | The summary (6,902 reached, 188 taps, 13 orders) doesn't match the 4 posts listed (15,185 reached, 414 taps, 29 orders).                                                       |
| How orders are counted               | Explains the rule and lets the owner pick a 1, 3 or 7 day window                                                                                                                                 | Keep. The window must apply everywhere (Dashboard, Campaigns, Automations).                                                                                                    |

## Engineering

### Screens in release 1

![Analytics](../design/screenshots/analytics.webp)

Six tabs in the prototype. It ignores the new sales sources (chats, order link); the Sales tab is not designed yet.

### How it works

1. Every number is defined in the [glossary](../product/glossary.md). One report function per number lives in `analytics/` and is used by the dashboard, Ask Dakly AI and this page.
2. Attribution: an order is attributed to the last message or post the contact tapped or read within the window (default 7 days). Cancellation clears attribution. A returned order keeps its source and order count. A full return leaves zero revenue, and a partial return counts only kept items.
3. Reports read summary tables. Incremental outbox processing updates affected store/day/metric rows within five minutes of the source commit, deduplicates event ids and restates original reporting days for late returns and corrections. A nightly reconciliation repairs missed or divergent summaries. Loading a shop with 50,000 customers in under 2 seconds remains a performance acceptance target, not a measured result of this schema PR.
4. All periods use the store’s local calendar days. The default time zone is Asia/Dhaka.
5. A 365-day attribution rebuild needs 372 days of eligible touch evidence (including the maximum 7-day lookback). Keep workflow step evidence through 372 days after run completion. Link taps are kept one row per tap, with exact times, for 13 months (D31); first/last tap counters on the link alone cannot rebuild attribution.

### Rules

1. One definition per number (D13). A new number goes in the glossary first.
2. Totals on different tabs for the same period match to the taka.

### Permissions

`analytics.view`.

### Data

`store_daily_metrics` (one row per store, day, metric and dimension), owned by `analytics/`. The order subscribers write `orders`, `sales`, `delivered_orders` and `net_spend` by the original creation day. Sales is split by order source. Delivered sales is net spend, which also supplies Average order value with the delivered count. COD collection and late returns restate that day.

The daily maintenance job also writes `ai_runs`, `ai_cost_micro_usd`, `ai_input_tokens` and `ai_output_tokens` from `ai_runs`, split by AI purpose in the dimension (see the [glossary](../product/glossary.md#ai-usage-metrics)). `AnalyticsService.rollUpAiRunDay` writes them for one store and day.

Each `buyer_activity` row records one buyer and day, with the first non-cancelled order day as its value. That lets a period count each repeat buyer once even when they order on several days. A cancellation can move the first order day, so the subscriber replaces that buyer's retained days.

The nightly lifecycle snapshot stores the count for each of the six stages. Reports read the latest snapshot inside the selected period.

Nightly reconciliation repairs up to 31 order days or 100 buyers per job and prunes expired report rows in pages of 5,000. A contact deletion removes that buyer’s activity. The completed nightly contact stats repair schedules one bulk job per store and local day. The job counts the six lifecycle stages when it runs and replaces the snapshot for the event’s local date.

Order subscribers run on the sync queue. Pending order changes for the same store and original day share a refresh. A change received during a refresh schedules another run. Replaying an event recomputes from current orders and leaves unchanged summary rows as they were. Order edits publish `order.edited` with the order ID. Attribution changes and order stage changes refresh marketing counts and revenue for the original order day. Full design: [docs/data](../data/README.md).

The attribution record is kept on the order. It stores the winning evidence ID and eligibility time, source, channel, item amount after discount in poisha, and the window used. Recording credit leaves the staff order editor revision unchanged. Cancelling an attributed order clears the record and publishes a removal event in the same transaction. The same order and evidence can be recorded again without adding another attribution event.

- Enabled: exact campaign and workflow redirect taps tied to the buyer. The touch must follow a send accepted by the provider. For campaign SMS, the saved destination must also match the buyer's own number. Workflow SMS clears the destination hash after sending, so the tap identifies the buyer by contact ID. The latest tap wins, with the visit ID breaking exact ties. CAMP-3 and workflow senders currently create opt-out links. They need to start wrapping message URLs before their messages produce redirect taps.
- Campaign and workflow delivery and read evidence waits on CAMP-3 results and ACC-14 delivery receipts.
- Post taps use an exact tracked visit when the redirect names the buyer and a published post from the same shop. A post tap has a seven-day window and competes for last touch with campaign and workflow taps. Public post links still need a way to record a verified buyer, and private replies still need a saved link to the conversation the customer started.

The order-created subscriber uses the buyer's contact. For self-delivery the order phone must match the buyer profile. For gifts it uses the buyer's own phone and leaves the recipient's phone out of attribution. Erasing a customer (CUS-11) clears the attribution fields on their orders. The initial worker reads committed evidence. The window rebuild can pick up an earlier tap that was still being recorded when the order was processed.

The Owner changes the window through `PATCH /store/attribution` with 1, 3 or 7 days. A change records the old and new window in the audit log and starts a rebuild. `GET /store/attribution` shows the current window, whether the rebuild is running and how many orders it has processed. The banner and window control are part of ANA-3.

`GET /analytics/overview?period=30|90|365` returns the Overview tab in one read for the `analytics.view` permission: money from marketing and orders with the previous period, messages sent, delivered, tapped and cost, weekly money by channel, the channel rows and the funnel. Money by channel comes from `marketing_revenue` rows whose dimension is `channel:<channel>`, written with the other attribution rows, so days before this change fill in at the next nightly repair. Message counts and cost are read from the sends in campaigns and workflows, split by channel. They are not in a daily summary yet. People who tapped and people delivered to are distinct contacts across campaign sends and workflow send steps, so a person who tapped both counts once. The same response carries the three Best cards (rules above, computed on the server). `GET /analytics/campaigns?period=` returns the campaigns whose sending started in the period, each with sent, delivered, tap rate, orders, money and return per ৳1; `GET /analytics/automations?period=` returns live automations and paused ones with entries or sends in the period, with people entered, messages sent, orders, money, the share who ordered and return per ৳1. Campaign counts and cost are the ones kept on the campaign; orders and money come from the `campaign:<id>` and `automation:<id>` rollups. `GET /analytics/channels?period=` returns one row per channel (WhatsApp, SMS, Messenger) with money, orders, share of all money from marketing, sent, delivered rate, read rate (none for SMS), tap rate of people delivered to, cost, cost per message and return per ৳1, plus the number of posts and their reach for the Social posts card. Orders per channel come from the `marketing_orders` rows with dimension `channel:<channel>` that are written with the money rows, so days before the Overview chart shipped fill in at the nightly repair. `GET /analytics/social-posts?period=` returns posts published in the period, one row per post with its networks added together, ranked by reach, with reach, reactions and comments from the Meta insights job. Order credit for verified post taps is recorded on orders. The Social posts report still leaves chats started, orders and money empty. `GET /analytics/tip?period=` returns the AI tip: the funnel step (delivered, read, tapped or ordered) that fell furthest below the store's own usual, with this period's percent, the usual percent and one suggested fix. The usual is the median of 13 weekly rates ending on the last day of the period, needs at least 4 weeks with something to divide by, and a drop under 5 percentage points gives no tip (`tip` is null and no model call is made). The fix is written through `AiService` on the `fast` tier with the run purpose `summary`; if the model is paused or busy the drop is returned with `suggestion` null. The answer is cached in Valkey per store, period and report day, so a day costs one computation and one model call; an answer without a fix is kept 15 minutes so it is tried again. `GET /analytics/ai-agent?period=` returns the AI agent report (ANA-4): chats handled, resolved, answered by a person, handed over with the reasons, still open, resolution rate, orders and money from AI chats and the agent's cost, each with the previous period. Definitions are in the [glossary](../product/glossary.md#ai-agent-metrics). `GET /analytics/ai-agent/versions?period=` returns one row per prompt version and model, so a prompt or model change is kept only when these numbers improve. A chat counts once, under the version and model of its last `chat_reply` run in the period; each reply run saves the conversation as its subject (`subject_type` `conversation`), and a run that asked for tools saves their names in `tool_calls`, so practice chats and runs from before this change are not counted. Columns: chats, replies (final runs that gave an answer), orders won (an order the AI drafted and the customer confirmed, `confirmed_at` set, not cancelled since), chats handed over, thumbs-down replies (rated bad in the period), the three rates, average model time per reply, average tool rounds per reply and cost per chat in poisha. Reply time is model time only; the time tools take between rounds is not in it. Small counts are noise, so compare versions only after about 50 chats each. Chat counts come from messages and conversations through the messaging feature's `AiChatReportService`, AI orders through `OrderReportingService`, and cost from `ai_runs`. Cost is in poisha: each `ai_runs` row keeps `cost_poisha`, the vendor cost converted at the platform rate when the run was saved. `GET` and `PUT /admin/ai-rate` read and change that rate (`platform_settings` key `ai_usd_poisha_rate`, default `AI_USD_TO_BDT_RATE`, ৳122); a change needs a reason, writes the staff audit log first and applies only to runs saved afterwards. The AI agent tab (ANA-4) reads `GET /analytics/ai-agent`: five figures (chats handled, resolved with the resolution rate, handed to the team, orders from AI chats with their money, AI cost), a bar list of how AI chats ended and a bar list of hand-over reasons. It has no design image and follows the other tabs; it has no CSV download yet. Evidence at 1440 and 360 wide is in `docs/design/evidence/ana-4-ai-agent/`. `GET /analytics/profit?period=` returns the Profit tab (definitions in the [glossary](../product/glossary.md#profit-metrics)): money from marketing, cost of goods, delivery and COD fees, message cost, profit and its return per ৳1, with the previous period, and the count of orders left out because an item has no cost price. The cost of an item is the cost price copied onto the order item, so a later product edit never changes it. Evidence at 1440 and 360 wide is in `docs/design/evidence/ana-4-profit/`; no design image exists for this tab. `GET /analytics/export?tab=&period=` returns the table of one tab as CSV (tabs: overview, campaigns, automations, channels, social; the Overview tab downloads the per-channel figures). The file has a UTF-8 byte order mark, money in taka with two decimals, ids first, and for campaigns the delivered, read and cost columns. Each download writes the audit event `analytics.exported` with the tab and period.

The Analytics screen lives at `/analytics` with the tab, period (30 days, 3 months, 12 months) and the Compare toggle in the URL (`?tab=overview&period=30&compare=off`). The Overview tab shows the headline, the five key figures, the weekly money chart by channel (tap a channel to hide it; Compare draws the previous period as a dashed line) and the funnel. A funnel step that passes 100% of the step before it shows no percent. A change in people tapped under 20 reads "Too few to compare". Evidence is in `docs/design/evidence/ana-3-overview/`. The Overview tab also shows the three Best cards between the chart and the funnel. The Campaigns tab lists campaigns sent in the period with search, a channel filter and sort by any column (`?tab=campaigns&sort=earned&channel=sms&search=eid`); a row opens Campaign results, and "Free" shows where cost is ৳0. The Automations tab lists live automations by money earned with the share who ordered; a row opens the automation and a paused one carries a Paused label. The count and "earned" total above the Campaigns table add up the rows shown. Evidence is in `docs/design/evidence/ana-3-campaign-tabs/`. The Channels tab shows one card per channel (money, orders, share of marketing money, a "Back for every ৳1" bar, sent, read, tapped link and cost per message; SMS read shows "Can't be tracked") and a Social posts card with people reached; its money, orders and taps show a dash and "Dakly links in posts are not tracked yet" until open question Q17 is answered. The Social posts tab ranks posts by reach with reactions, a dash for link taps and result, the network and day, a "See all posts" link to My posts and a line saying Facebook and Instagram update numbers for up to 2 days. On a phone the open tab scrolls into view. Evidence is in `docs/design/evidence/ana-3-channels-social/`. The Overview tab shows the AI tip in a card under the funnel when the API finds one ("12% of people tapped your link this period, against your usual 18%" and one fix); with no drop there is no card. Every tab has a Download button that saves the open tab and period as CSV. The "Money from marketing" figure says "Orders placed within N days of a message or post" with the store's window, and a link under it opens the "How Dakly counts orders" side sheet: the rule in plain words, the window choice of 1, 3 or 7 days (only the owner, shown by the session flag `canChangeAttributionWindow`; others read the current window), an example timeline that follows the chosen window, and what is not counted. Changing the window sends `PATCH /store/attribution`. While `GET /store/attribution` says a recount is running, a banner reads "Recalculating with the new 3-day window", the numbers are dimmed, the screen checks every 3 seconds, and it reads all Analytics numbers again when the recount ends. Evidence is in `docs/design/evidence/ana-3-counting-sheet/`. The design folder has no picture of the sheet itself (its file shows the Social posts tab), so the sheet follows the table row above. Still open: the Great or Good label (open question Q16).

The Money from marketing card explains when linked orders appear. Campaign and workflow messages use the shop attribution window, and tracked posts use seven days. Social post rows wrap long counts on phones. [Empty Social posts](../design/evidence/rev-6/reports-social-posts-empty-360.png), [Long counts on a phone](../design/evidence/rev-6/reports-social-counts-360.png).

The bulk worker covers the latest 365 shop-local dates up to the time of the change. It selects evidence before locking orders. It commits up to 25 orders and the cursor together. A job handles up to 2,000 orders before saving its next outbox event with the final cursor of that job. A newer window replaces the old job's progress. A retry resumes from the last committed cursor. If an order changes during selection, the worker rereads that page. A rebuild keeps the captured amount when it selects the same touch. A page requests a refresh for its original order days, so the report updates any old and new source buckets. It reads the exact tap records across the full lookback horizon. A local run rebuilt 100,000 synthetic orders in 4 minutes 10 seconds with a simulated one-second relay wait per job. Production timing also depends on live queue load.

The marketing rollups store order counts and revenue for the shop and each campaign or workflow. A full return keeps one attributed order and has no revenue. A partial return counts the kept items after discounts. Cancellation and reassignment also refresh the old source bucket. The Dashboard, workflow list and campaign results read these same rollups. The Dashboard uses the selected period and Analytics view permission. Workflows show the last 30 shop-local dates. Campaign results show figures within the two-year summary retention.

The current and previous periods use store-local calendar days. Sales returns the total and the amounts by order source. Delivered sales reads net spend. A returning buyer counts once over the period, while each daily point counts how many of that group ordered that day.

### Acceptance

- Given the headline says 277 orders from marketing, then the funnel's last step also says 277.
- Given an attribution window changes after 90 days, then a 365-day rebuild still finds eligible historic automation sends, and the exact link taps from up to 372 days back.
- Given a late return or correction, then all affected summaries restate the original reporting dates within five minutes and nightly reconciliation produces the same totals.
- Given suspended or closing stores have retained source rows, then maintenance includes them before advancing the global watermark. A failed store or unfinished page prevents advancement and raw partition deletion; retries restart the day without double counting.

## Open questions

None.

## Reports navigation

Reports keeps the existing sales, campaign, automation, channel, social, AI agent and profit views, their current time ranges, and their available exports. The Chats tab shows a snapshot of the current inbox for members with Chats access. Historical conversation metrics are listed in the [backend notes](../development/frontend-polish-backend-todo.md).

Empty campaign, automation and social post lists show an icon, a short reason and the next step in English with a Bangla line under it.
