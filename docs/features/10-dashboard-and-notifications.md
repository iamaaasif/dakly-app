# Dashboard, notifications and Ask Dakly AI

|           |                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------- |
| Release   | 1                                                                                                          |
| Status    | Not started                                                                                                |
| Extension | Core                                                                                                       |
| Code      | `packages/core/src/{dashboard,notifications,ask}/`, `apps/web/src/features/{dashboard,notifications,ask}/` |
| Tasks     | HOME-1 to HOME-6                                                                                           |

## Purpose

The first screen after sign-in: what needs the owner today, what Dakly earned them, and a box to ask questions about their own shop in Bangla or English.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D17: Ask Dakly AI runs on OpenAI through `AiService`, not the Claude API.
- D20: the daily or weekly digest goes by WhatsApp in release 1; a digest by email can follow because transactional email is in release 1, but it is not built until Asif asks.
- Schema review (pending review): one notification row per user who should see it.

## Product requirements

### What it is for

Tell the owner, in under a minute, how the shop is doing and the one thing to do next. The Dashboard shows the state, Smart notifications list the opportunities and problems, and Ask Dakly AI answers questions in plain Bangla or English. Release 1.

### User stories

- As an owner, I want to see money earned from Dakly, returning and new customers and orders at a glance, so I know if things are improving.
- As an owner, I want Dakly to tell me which customers to contact today and how much that could earn, so I don't have to analyse anything.
- As an owner, I want to ask "who hasn't bought in 2 months?" and get a list I can message, so I act straight away.
- As an owner, I want to be told immediately when something breaks (messages failing, a page disconnected, customers waiting), so I don't lose sales.

### Screens

| Screen              | Elements                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard           | Date and greeting, shop overview, setup guide, to-do list, quick actions and support.                                                                                                                                                                                                                                                                                        |
| Smart notifications | Bell with unread count in the top bar; page with To do and Done tabs; header "You could earn ৳X from N ideas below"; groups Fix now, Ways to sell more, Good news; each card: title, reason, avatars and count of people, estimated ৳, primary button, Done, Undo. Detail view: why, data used, suggested action, two buttons. Preferences: categories on/off and frequency. |
| Ask Dakly AI panel  | Opens from the top bar, slides in from the right (full screen on phone). Shows 3 suggestions for the current page, chat history, input with send, "Dakly AI uses only your shop's data. It never sends or publishes anything without your approval."                                                                                                                         |
| Ask Dakly AI page   | Left: New conversation, recent conversations by date. Main: 7 starter prompts (Customers, Campaigns, Segments, Content, Offers, Results, Growth), then the conversation.                                                                                                                                                                                                     |

### How it works

**Dashboard data**

All numbers come from the Glossary definitions. "Money from Dakly messages" = Money from marketing. "Your customers at a glance" = lifecycle stages, which always sum to Total customers; each row opens All customers filtered to that stage. Campaign rows open the campaign results page. "Coming up" lists scheduled campaigns, scheduled posts, automations running today ("Automatic · N sent today") and items waiting for approval ("Needs your OK" with Review). The activity feed shows the latest 5 events of these kinds: new customer, purchase, became a Best customer, read a message, came back after N days; each links to the customer.

**Insight sentence on the buyer chart**

Written by rules, not free AI text: busiest week in the period and its buyer count; share of buyers who had bought before; if that share is 50% or more add "so messaging past customers works well for you", otherwise "so finding new buyers matters most right now".

**Smart notifications engine**

A nightly job (06:00 local) plus real-time triggers create notification cards. Each card type has a rule, an audience, an estimate and an action:

| Card                             | Trigger rule                                                                      | Estimated ৳                                            | Action                                          |
| -------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| Messages didn't send             | Any WhatsApp failures in a campaign in the last 24 h                              | None                                                   | Send by SMS to those with SMS consent           |
| Account disconnected             | Meta token expired or expiring within 7 days                                      | None                                                   | Reconnect                                       |
| Customers waiting for a reply    | Chats in Needs you for over 30 minutes during business hours                      | None                                                   | Reply now (opens Chats › Needs you)             |
| Showed interest but didn't order | Chats where price was shared, no order, no reply for 24 h                         | Count × average order value × 20%                      | Follow up (opens a pre-written follow-up)       |
| Stopped buying                   | Stopped buying stage grew by 10+ people in 14 days                                | Count × AOV × store's win-back conversion (default 8%) | Win them back (campaign builder, goal win-back) |
| VIPs overdue                     | VIP segment members past 1.5 × their usual gap                                    | Count × their AOV × 40%                                | Send VIP offer                                  |
| New customers not welcomed       | New customers with no message in their first 7 days, and no welcome automation on | Count × AOV × store's second-order rate                | Say welcome                                     |
| No posts planned                 | No scheduled post in the next 7 days and Social Auto Post is on                   | None                                                   | Plan posts                                      |
| Campaign doing well              | Tap rate 50%+ above the store's median                                            | None                                                   | Send it again to a similar group                |
| Metric milestone                 | Repeat purchase rate up 1+ point vs previous 30 days                              | None                                                   | See report                                      |

Conversion defaults are replaced by the store's own rates once it has 3 or more campaigns of that kind. Cards expire after 7 days or when their condition is no longer true. A card the owner marks Done moves to Done; Undo brings it back.

**Ask Dakly AI**

The assistant is a language model with read-only tools over the current store's data. It never writes data directly; every action is a button that opens the right screen pre-filled for the owner to review.

| Tool the AI can call                  | Returns                                                  |
| ------------------------------------- | -------------------------------------------------------- |
| query\_customers(filters)             | Count and sample of customers matching filters           |
| get\_segment(name) / list\_segments() | Segment rules, counts, spend                             |
| get\_campaign\_results(id or period)  | Sent, delivered, read, tapped, orders, revenue, failures |
| get\_metrics(names, period)           | Any Glossary metric                                      |
| get\_products(filters)                | Products, prices, stock, sales, times asked              |
| get\_customer(id)                     | Profile facts for the customer page                      |
| get\_brand\_profile()                 | Voice and language settings for writing                  |

| Answer type              | When                                                                                | Shows                                                                           | Buttons                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Audience suggestion      | "Who should I target?", "inactive", "haven't bought"                                | Suggested audience and count, why, recommended action, data used, draft message | Generate campaign; View customers                                         |
| Segment from description | Owner describes a group in words                                                    | Rules in plain words, estimated count, data used                                | Review and save segment; View customers                                   |
| Top segments             | "Highest value"                                                                     | Ranked segments with count, spend, average, one-line meaning                    | Create campaign; Open segments                                            |
| Content draft            | "Write a post / message"                                                            | Headline, text, hashtags in the brand voice                                     | Copy; Make an English (or Bangla) version; Use in campaign; Schedule post |
| Offer ideas              | "Offer for VIPs"                                                                    | 3 offer types with reasons; never invents discount values or codes              | Create campaign                                                           |
| Performance explained    | "Explain my campaign"                                                               | Facts, Dakly's interpretation, attribution note                                 | Retry failed by SMS; Create follow-up                                     |
| Advice                   | "How do I get more repeat orders?"                                                  | 3 numbered actions with the store's numbers                                     | One button per action                                                     |
| Customer next step       | Asked on a customer profile                                                         | Facts and one suggestion                                                        | Send personal offer                                                       |
| Not enough data          | The answer needs data the store doesn't have yet (for example fewer than 30 orders) | What is missing and how to get it                                               | Relevant setup action                                                     |
| Can't do that            | Request outside Dakly (for example "refund this card")                              | One sentence on what Dakly can do instead                                       | Up to 2 suggestions                                                       |

### Business rules

| ID       | Rule                                                                                                                                                                       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HOME-R1  | Dashboard numbers equal the Analytics numbers for the same period and window (Glossary).                                                                                   |
| HOME-R2  | Clickable-looking rows always open something: stage rows open a filtered list, campaign rows open results, feed items open the customer.                                   |
| AI-R1    | The assistant only uses the current store's data. It must quote the numbers it used and say "sample estimate" when a count is estimated.                                   |
| AI-R2    | It answers in the language of the question (Bangla script, Banglish or English).                                                                                           |
| AI-R3    | It never invents prices, discounts, coupon codes, delivery charges or policies. If asked, it asks the owner to set them.                                                   |
| AI-R4    | It never sends, publishes, deletes or spends money. Buttons only open screens.                                                                                             |
| AI-R5    | Each answer costs AI usage: 1 unit per answer, 3 per content draft with options. Shown under the input as "N AI credits left". At 0, the panel explains and offers top-up. |
| AI-R6    | Conversations are kept for 90 days per user and are private to that user.                                                                                                  |
| NOTIF-R1 | A person can appear in at most one "Ways to sell more" card at a time (highest estimated value wins), so estimates are not double-counted in "You could earn".             |
| NOTIF-R2 | Fix now cards are also sent as a push or SMS to the Owner if not opened within 2 hours (configurable in preferences).                                                      |

### States and edge cases

- New store with no orders: KPIs show ৳0 and "No orders yet"; the buyer chart is replaced by "Your chart appears after your first 5 orders"; at-a-glance shows the import options.
- Less than one full period of history: change badges show "New" instead of a percentage.
- Assistant offline or provider error: "Dakly AI is busy. Try again in a minute." and keep the typed question.
- Owner asks about another store: "I can only see Urban Trend. Switch store to ask about Urban Trend Kids."

### Permissions

Dashboard is visible to every role, but each card hides if the role has no access to its area (for example a Support agent doesn't see campaign results). Ask Dakly AI only uses data the asking user is allowed to view, and masks phones if their role masks phones.

### Events

notification.created, notification.done, assistant.asked, assistant.action\_clicked (for learning which answers are useful).

### Acceptance criteria

- Given 2,486 customers, when the Dashboard loads, then the 6 stage counts add up to 2,486.
- Given the attribution window is 3 days, when the owner opens Dashboard and Analytics for the last 30 days, then "Money from Dakly messages" equals "Your marketing earned".
- Given the owner asks "কারা ২ মাস কিনেনি?", then the answer is in Bangla and includes a customer count and a View customers button.
- Given 128 customers in Stopped buying of whom 109 have WhatsApp consent, when the owner taps Win them back, then the campaign builder opens with goal Win back, audience Stopped buying and "109 can receive on WhatsApp".

### Beyond the prototype

The prototype's dashboard numbers, notifications and AI answers are hand-written examples. In the product every number comes from the metrics service (Glossary) and every notification from a rule.

| Addition                                                                                                                                                                                                     | Why                                                                   | Release |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ------- |
| Ask Dakly AI answers only from Dakly's own data through fixed query tools, and shows its source under each answer ("From Orders, last 30 days"). If data is missing it says so and suggests what to connect. | Prevents made-up numbers; the prototype's answers were scripted       | 1       |
| Each AI answer that suggests an action has a button that opens the prepared action (draft campaign, segment, reorder list) for approval                                                                      | Turns advice into results, as Klaviyo and Nabik do                    | 1       |
| Daily or weekly digest to the owner on WhatsApp (email in a later release): yesterday's orders, money from marketing, chats waiting, dues, one suggestion                                                    | Owners live in WhatsApp, not dashboards (Nabik sends digests)         | 1       |
| Shop goals: owner sets a monthly sales or repeat-customer goal; Dashboard shows progress and the AI plans towards it                                                                                         | Nabik's "Shop Lead" works toward goals; gives the dashboard a purpose | 2       |
| Smart notifications are rules with thresholds, dedupe keys, snooze, and a "Why am I seeing this?" line; each rule can be turned off                                                                          | The prototype listed fixed examples; real rules must not spam         | 1       |
| Mobile-first dashboard layout and push notifications (installable web app)                                                                                                                                   | Most owners run the shop from a phone                                 | 1       |

**Do not copy from the prototype:** the specific KPI values, the sample notifications text and counts, and the scripted Ask Dakly AI conversations.

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**Ask Dakly AI panel**

![Ask Dakly AI panel](../design/screenshots/dashboard-and-notifications/ask-dakly-ai.webp)

**Ask: who hasn't bought in 2 months (prototype answer)**

![Ask: who hasn't bought in 2 months (prototype answer)](../design/screenshots/dashboard-and-notifications/who-hasn-t-bought-in-2-months.webp)

**Ask: write a Facebook post (prototype answer)**

![Ask: write a Facebook post (prototype answer)](../design/screenshots/dashboard-and-notifications/write-a-facebook-post-for-winter.webp)

**Ask: which product sells best (prototype answer)**

![Ask: which product sells best (prototype answer)](../design/screenshots/dashboard-and-notifications/which-product-sells-best.webp)

**KPI card opened**

![KPI card opened](../design/screenshots/dashboard-and-notifications/money-from-dakly-messages-3-42-800-up-18.webp)

**Stage row opened**

![Stage row opened](../design/screenshots/dashboard-and-notifications/stopped-buying-no-order-in-60-days-128.webp)

**Approve a campaign from Coming up**

![Approve a campaign from Coming up](../design/screenshots/dashboard-and-notifications/review-step-2.webp)

**Open calendar**

![Open calendar](../design/screenshots/dashboard-and-notifications/open-calendar.webp)

**Activity feed item opened**

![Activity feed item opened](../design/screenshots/dashboard-and-notifications/rakib-uddin.webp)

## Where the prototype is wrong or missing

The prototype is a concept with sample data. Build from this doc, not from the prototype, where they differ.

### Design review: Dashboard and Ask Dakly AI

The dashboard is well aimed at a shop owner: money first, then who is buying, who is slipping away, and one-click actions. Ask Dakly AI is the headline feature, but the design only shows its welcome screen. No answer was ever designed, so the team has nothing to build the most important screen from.

| Feature                     | What the design shows                                                                                                                               | Gaps and questions for build                                                                                                                                                                                                                                                                                   |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Greeting and AI ask box     | Date, "Good morning, Jakir", ask box "in Bangla or English", 3 suggested questions                                                                  | Date and greeting are fixed text.                                                                                                                                                                                                                                                                              |
| Get started checklist       | 3 steps: connect store, set up WhatsApp and SMS, send first campaign; "0 of 3 done"                                                                 | Shows 0 of 3 even though the store and WhatsApp are connected and campaigns were sent. Needs real completion rules and should hide when done.                                                                                                                                                                  |
| KPI cards                   | Money from Dakly messages ৳3,42,800, customers who came back 412, new customers 186, orders 904, each with change vs previous 30 days and sparkline | Money figure contradicts Analytics (৳5,15,124 for the same period). No date-range control.                                                                                                                                                                                                                     |
| Who's buying chart          | Weekly bars, came back vs new, with a plain-language insight (busiest week, 69% repeat)                                                             | Maths checks out. Insight text needs rules or the AI to generate it.                                                                                                                                                                                                                                           |
| Customers at a glance       | 6 groups adding to 2,486, a stacked bar, "224 slipping away or stopped" call-out with "Bring them back"                                             | "Bought once" is 752 here but One-time buyers is 702 on Segments. "Regulars" is 1,124 here but Regular customers is 614 on Segments. Rows look clickable but aren't.                                                                                                                                           |
| How your messages are doing | 4 recent campaigns with status label (Working well, Doing okay), tap rate bar, revenue and orders                                                   | Define the thresholds behind "Working well". Rows should open the campaign.                                                                                                                                                                                                                                    |
| Coming up                   | Scheduled campaign, Facebook post, a winback that "Needs your OK" with Review, daily automation                                                     | Approval queue is a good idea. It needs its own place (e.g. a To-do in notifications).                                                                                                                                                                                                                         |
| Shortcuts                   | Send a message, Add customers, Post on Facebook, Ask Dakly AI                                                                                       | Fine.                                                                                                                                                                                                                                                                                                          |
| Latest from your customers  | Activity feed (new customer, purchase, became best customer, read message, came back)                                                               | Good. Each item should link to the customer profile.                                                                                                                                                                                                                                                           |
| Ask Dakly AI side panel     | Knows the current page, 3 page-specific suggestions, "Dakly AI suggests. You approve before anything is sent." Full view keeps a chat history       | Every question, typed or suggested, returns the same capability menu. Design the answer types: a customer list with "Create segment", a drafted message with "Use in campaign", a chart, a "not enough data" reply, and Bangla replies. Define which actions the AI may prepare and which credit cost applies. |

### Missing design: Ask Dakly AI answer screens

**Why it's needed.** The AI assistant is the product's name and pitch. In the prototype, every question returns the same welcome menu ("Here's what I can help with right now"). Engineers have no design for what an answer looks like, which is the most-used screen in an AI product.

**What to design.** One answer layout per kind of question, in both the side panel and Full view:

- **Customer list answer** ("Who hasn't bought in 2 months?"): a one-line summary ("128 customers, ৳6,10,400 spent before"), the first 5 to 10 names with last order and spend, and actions: Save as segment, Create campaign, Export.
- **Draft answer** ("Write a Facebook post for winter"): 2 or 3 caption options in the chosen language, with Use in post, Regenerate, Make shorter, Translate. For messages: Use in campaign.
- **Number or chart answer** ("Which product sells best?"): a short answer with the number first, a small bar chart or ranked list, the date range used, and "See in Analytics".
- **Recommendation answer** ("What should I do to increase repeat purchases?"): 2 or 3 numbered actions, each with expected ৳ impact and a button that opens the prepared campaign, segment or workflow.
- **Bangla and Banglish**: the same layouts with Bangla text, so the team can check line length and fonts.

**States.** Thinking (with what it's reading: "Reading 2,486 customers"); not enough data ("Connect your store first"); question outside scope; AI credits used up; error and retry; feedback (thumbs up or down); "what data did this use" disclosure.

**Rules to decide.** Which actions the AI may prepare but never send (the design promises "You approve before anything is sent"); how many credits each answer type costs; whether chat history is per user or shared with the team.

## Engineering

### Screens in release 1

![Dashboard](../design/screenshots/dashboard.webp)

The Dashboard shows a greeting, sales overview, three-step setup guide, to-do list, quick actions, and a WhatsApp support link. The support number comes from `WEB_SUPPORT_WHATSAPP` (default `8801916353441`), read on the server and passed down. Detailed reports are on Analytics. Open Ask Dakly from the header.

With no sales in the selected dates, the chart explains that sales from orders placed during those dates will appear there. [New-shop Dashboard](../design/evidence/rev-6/dashboard-new-shop-360.png).

### How it works

The dashboard reads `GET /dashboard`. The API accepts 7, 30 or 90 days and defaults to 30. It uses the same report functions as Analytics. The overview shows whole taka and the sales figure follows Orders access. The order and conversation queues supply the work counts. Lifecycle data supplies the win-back count when available. Available actions follow the current shop permissions. The setup guide reads `GET /setup-checklist` (ACC-13, see [01-account-and-team.md](01-account-and-team.md)).

Columns follow the space inside the dashboard. When space is tight, the first overview tile takes a full row when there is an odd number of tiles, and setup cards stack.

Notifications

1. A rule calls `NotificationsService.notify(storeId, { type, category, dedupeKey, recipientPermission, title, body?, actionUrl?, priority? })`. The recipients are the active members whose role grants `recipientPermission` (for example `chats.view`), built-in or custom, read through `TeamService`. In one store transaction it writes one row per recipient and publishes one `notification.created` event per row it created. A dedupe key is used once per user for good, even after the card is done, so a rule that should fire again puts its period or occurrence in the key (for example `usage-80:ai_conversation:2026-11-01`).
2. Routes, for the signed-in member's own rows in the session's store only (`@AnyMember()`, since every role gets notifications): `GET /notifications` (newest first, `cursor`, `limit`, `category`, `status`), `POST /notifications/:notificationId/seen`, `/done` and `/snooze` (`{ until }`, a future UTC time). Each POST answers 204; another member's row is 404 like a missing one.
   `POST /notifications/seen` takes no body and returns 204. It marks all of the member's new cards in the active store as seen in one update. Seen, done and snoozed cards keep their status. Repeating the action is safe.
3. Status moves: seen only moves a new card, so opening a snoozed or done card changes nothing; done is final; snoozing a done card is `NOTIFICATION_DONE` (409) and a past time is `SNOOZE_NOT_IN_FUTURE` (400). Each change is one guarded update, so two changes at once on one card end in a state these rules allow. The `wake-snoozed-notifications` job runs every 30 seconds and moves each snoozed card whose `snoozedUntil` has passed back to `new` with no snooze time. It writes no event, so an open socket does not send the woken card; the list shows it on its next refresh.
4. Web: the bell in the top bar shows the count of `new` cards (one page of up to 100; past that it shows "100+"). It opens a sheet whose tab, All or one category, is the `notifications` search parameter, so `?notifications=fix_now` opens the sheet on Fix now. Each card shows its status as text and offers Mark seen (new cards), Done, and Snooze until a date and time the member picks (read as local time and sent as UTC); a done card has no actions. The list refreshes after each change and when the window gets focus.
5. Live updates: the bell opens one WebSocket per page (see [architecture](../architecture.md#real-time) and [ADR 0013](../adr/0013-websocket-realtime.md)) and opens it again when the session's shop or access changes. Each `notification` frame refreshes the bell count and the open list. After a drop the client reconnects with a growing, jittered wait and sends `resume` with the last notification id it received, so the API replays up to 100 missed rows; on a network that blocks WebSockets it moves to long polling. The same connection carries an `inbox` frame, with the chat's id as data, when a message is received, sent, delivered, read or failed or a chat is handed over; the web app then reads the list, counts and that chat's thread again at once, and once more if more signals arrive within 300 ms. A sent reply shows in the thread before the server answers and the box clears at once; a failed send removes it and puts the words back. While the connection is down the web app polls the bell and list every 15 seconds, and when it is back reads the chats and notifications again to cover the gap.
6. Preferences and devices (HOME-5, first parts): `GET` and `PUT /notifications/preferences` read and replace the signed-in member's own `memberships.notification_preferences` for the session's store (`fixNowAlertAfterMinutes` 15 to 1440, default 120; `fixNowAlertChannels` of `push` and `sms`; `digest` of `off`, `daily` or `weekly`). A value saved before a field existed reads back with that field's default. `POST /push-subscriptions` registers a browser endpoint for the signed-in person and answers its id; posting the same endpoint again returns the same id, and a different member signing in on that browser takes the row over. `DELETE /push-subscriptions/:pushSubscriptionId` removes the person's own device; another person's id is 404. The web screen is Settings, Notifications (`/settings?tab=notifications`), open to every member: the alert time, the alert channels and the digest choice, saved with one Save button. It was built from this description with no design image, so it is not checked against a design. Fix now alert by push (HOME-5, second part): the `escalate-unopened-fix-now` job runs every minute. It reads the active Owner's push preferences once per shop. When the Owner opts into push, the job pages 500 of the Owner's unopened Fix now cards at a time and claims the ones past the chosen wait. The scan covers 24 hours and two more minutes so the longest wait can reach the next sweep. The job sets `escalatedAt` and sends one web push to each of the Owner's devices (title, body and `actionUrl` of the card). The time is set before sending and no transaction is open during the send, so overlapping sweeps send once and a failed push is not retried. A device the browser reports as gone (404 or 410) is deleted. Pushes need `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`; unset, nothing is sent and cards are still marked. Browser sign-up (HOME-5, third part): `GET /push-subscriptions/public-key` answers the VAPID public key, or null when push is not set up. On Settings, Notifications, the "This device" block shows whether push is unsupported, blocked, off or on for this browser, and its button registers `/push-worker.js`, asks the browser's permission, subscribes and posts the endpoint; the saved device id is kept in the browser per person, so a second member on the same browser sees push as off until they turn it on; turning off deletes the saved device and unsubscribes. The worker shows the alert and opens the card's page, same site only. The SMS alert channel is coming soon.
   In Settings › Notifications, the owner can turn WhatsApp delivery on or off. The screen shows the masked verified account phone and keeps the existing digest frequency and alert settings independent. It explains when delivery or account phone verification is unavailable. The controls use `GET` and `PUT /notifications/whatsapp-digest`. Opt-in requires confirming the exact phone already verified on the owner’s Dakly account. Dakly stores a consent fingerprint bound to that phone and verification time. A different number or verification record requires fresh opt-in. Owners without a verified account phone need a supported phone verification path before they can opt in.

   An hourly worker checks the explicitly configured shop. Set `WHATSAPP_DIGEST_STORE_ID`, `WHATSAPP_DIGEST_CONNECTION_ID` and `WHATSAPP_DIGEST_TEMPLATE_ID` to the internal UUIDs in both the API and worker, with the existing Meta Graph configuration and the same `CODE_HASH_KEY`. The schedule is disabled when any of these IDs or the Meta driver configuration is absent. The template must be transactional, use body variables only, and accept these six values in order: report date, orders, marketing revenue, chats that need a reply, outstanding dues, and one suggestion. The sender and template must belong to the same shop. The worker queues a digest only after checking the current owner’s consent for their verified phone. The queue carries only shop and owner IDs, cadence and the report date. Job IDs are retained for eight days. Dispatch checks store status, current owner, preference and verified destination before recording an attempt in the audit log. After the attempt is recorded, Dakly submits at most once per owner and cadence period, even after a worker crash. A send with an unknown outcome needs reconciliation. Meta bills the shop directly under D44.

7. Delivery: in the app over the connection above; web push for staff who allow it (HOME-5); and SMS, WhatsApp or email only for billing, credential and security alerts (email is allowed for these, D20).

Ask Dakly AI

1. Answers questions about the store's own data. It never writes SQL.
2. It calls read-only report tools (sales by period, top products, orders by stage, customers by segment, AI performance) that return glossary numbers. Each tool carries a description, the words owners use for it in Bangla, Banglish and English, the unit of each number and the allowed values of each argument ([ai-and-llm.md](../rules/ai-and-llm.md) rule 15).
3. Each answer shows the numbers it used. With too little data it says so (design needed).
4. Drafts (a post, a campaign) open in their editor and need approval like any other AI-written content (D7).
5. Counts against `ai_ask`.

How it runs (HOME-4 part 1):

1. `POST /assistant/messages` takes `{ question, history, threadId? }`. A saved thread uses up to six earlier turns from the caller's own history and checks access to every source before giving it to the model. New conversations still accept up to six earlier turns from the panel. Each response includes the saved thread id. Any member may ask. Without credits it answers `ASK_CREDITS_UNAVAILABLE` (409) before calling the model; when AI is paused, busy or fails it answers `ASK_UNAVAILABLE` (503).
2. The tools are `get_sales` (orders, sales, average order value), `get_marketing_results` (money and orders from Dakly messages), `get_customers` (new, came back, lifecycle stages) and `get_top_products` (up to 5 products by items sold, with their sales). Each takes one `window` (`last_7_days`, `last_30_days` or `last_90_days`) and returns the window and the one before it, with percent change; the product list covers the window only. `get_sales_today`, `get_sales_yesterday` and `get_sales_this_month` take no argument and give the same sales figures for that calendar period in the shop's time zone, against yesterday, the day before and the same days of last month. Product sales count items after discount, without delivery, and leave out cancelled orders. `get_order_counts` takes no argument and gives the number of orders in each stage right now, with `pending` as To confirm plus On hold; it reads `OrderStageCountsService.byStage`. The other tools read `AnalyticsService`. A member is offered a tool only when their role can view its area: Orders, Analytics or Customers.
3. The model runs up to 4 rounds of tool calls on the `reply` tier. The question and earlier turns go in labelled untrusted blocks.
4. Before the answer is returned, code checks that every figure in it appears in this run's tool results. A failed check, or a figure with no tool call behind it, gives `cannot_answer` and logs a warning with the store id only (no question text in logs); the unanswered log saves the question under the caller's own history. One credit is used when the model answers, even when this check then refuses the answer.
5. AI performance waits for a report on `AnalyticsService`.
6. Completed questions and replies stay in the user's own shop history for 90 days. A daily worker run at 02:30 UTC deletes expired questions and replies even when the user never opens the history. History and unanswered questions are paged and read without using AI credits. If report permissions are revoked, those replies are hidden and excluded from later model context. Product proposals still open their existing review screens. Saved history keeps the reply text and its sources.

Saved new-product drafts can be reopened from the same private conversation by a member who still has Products edit access. Opening the draft fills the New product form without adding a product or using an AI credit.

A saved bulk product proposal shows the price and stock values from the time Dakly prepared it. **View proposed changes** opens the review from the caller’s private history while they still have Products edit access. Choose a reason for stock changes, then select **Apply** to save the batch. Products checks the saved versions and stock counts before it writes. If any product has changed, ask Dakly for a new proposal. Reviewing or applying a saved proposal uses no AI credits. The proposal expires with the conversation after 90 days.

Web (HOME-4 part 2):

1. The dark Ask Dakly AI button in the top bar (icon only on a phone) opens a panel on the right edge, full width on a phone. The panel is open when the `ask` search parameter is `open`, so a link can open it.
2. The panel shows the page it is on when it knows the page, up to three suggestions, the first the member may ask from this list: sales today, campaign performance, customers who came back, best selling product, sales this month, yesterday and the last 30 days (each shown only when the role can view that report), the conversation, an input and the line "Dakly AI suggests. You approve before anything is sent." Each answer shows its sources under the text ("From Orders, last 30 days") and the credits left appear under the input after the first answer. Full view opens `/ask-dakly`, where the signed-in member can select and continue their own conversations. The selected thread is in the address.
3. A busy or paused AI shows "Dakly AI is busy. Try again in a minute." and puts the question back in the input. No credits shows that they are used up for the plan period.
4. Waits on other work: suggestions that differ per page, a customer-targeting suggestion (no tool covers it), the top-up button (no billing screen yet), feedback buttons, and the action buttons under an answer.

### Rules

1. A number shown on the dashboard is computed by the same function as on Analytics. Committed source changes reach its summary within five minutes through incremental outbox processing; nightly reconciliation repairs drift. Late returns and corrections restate the original reporting days.
2. Ask Dakly AI tools read data and prepare proposals. A member may apply reviewed product values through Products.
3. Ask Dakly AI never writes SQL; a question no tool covers gets "I can't answer that yet" and the question is logged for a new tool.

### Permissions

Dashboard cards follow the area permissions behind each card. Ask Dakly AI only uses report tools the member's role can see.

An empty Ask Dakly conversation offers Draft a welcome message to staff who can view and edit Social. Ask Dakly does not write campaign copy. The link opens Content Studio with an editable WhatsApp welcome brief, which works before the shop has sales or campaign data. The shop chooses when to ask Studio to write, when to save and how to use the draft. [Welcome draft link on a phone](../design/evidence/rev-6/ask-welcome-link-360.png) · [Welcome draft link on desktop](../design/evidence/rev-6/ask-welcome-link-1440.png). [Welcome form on a phone](../design/evidence/rev-6/welcome-content-studio-360.png) · [Welcome form on desktop](../design/evidence/rev-6/welcome-content-studio-1440.png).

### Events

Listens to most events to create notifications: `conversation.handed_over`, `payment.failed`, `channel.needs_reconnect`, `usage.threshold_reached`, `post.failed`, `subscription.past_due`.

### Data

`notifications` (one row per user, unique per store, user and dedupe key), `memberships.notification_preferences` (NOTIF-R2 timing and channels, digest daily or weekly), `push_subscriptions`, `assistant_messages`. Full design: [docs/data](../data/README.md).

### Acceptance

- Given a delivered order, a late return or a corrected payment, when its event commits, then Dashboard and Analytics reflect the same corrected period within five minutes without waiting for the nightly job.
- Given money from marketing is ৳3,42,800 on Analytics for the last 30 days, then the dashboard shows the same.
- Given "who hasn't bought in 2 months?", then the answer lists the Stopped buying count and a link to the segment.
- Given "গত মাসে কত বিক্রি হলো?" or "last month sales koto?", then the AI calls the sales report for last month and shows the same taka amount as Analytics.

## Open questions

None.

## Dashboard, notifications and video guide in the app

Dashboard places the setup checklist first when it is visible. Its daily summary uses the shop's live order, chat, customer and due book data. The Sales card shows the last 7 or 14 days in shop time. Tasks and shortcut links keep their existing permissions.

The notification drawer separates To do and Done. Category filters remain available, and Mark all as read changes unread cards to seen. Seen and snoozed cards stay in To do until completed.

Video guide is available under Support in the sidebar. It groups written lessons by topic and links to the matching app screens. Playback needs published video sources and captions.
