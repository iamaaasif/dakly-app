# Frontend polish: backend notes

Backend changes the frontend polish work found it needs. The polish developer adds entries here and does not make the changes. See [frontend-polish.md](frontend-polish.md).

Entry format:

```text
### <short title>

- Screen: <route and design image>
- Missing: <what the screen cannot do or show today>
- Why: <what the person using the screen gets from it>
- Expected API: <method and path, request fields, response fields>
- Workaround in the UI: <what the screen does until then>
```

## Entries

The three entries from the auth screens were built in ACC-19 parts 5 and 6: sign-up saves the source, business name, website and offering and creates the first shop, Continue with Facebook is a real redirect flow, and the reset code error shows on the password step. See [01-account-and-team.md](../features/01-account-and-team.md).

### Unsaved changes in the app shell

- Screen: the app shell on pages with an editor.
- Missing: a shared prompt before navigation discards edits, including browser Back and Forward.
- Why: sellers can stay on the page and save when they navigate by mistake.
- Expected API: none. The app shell handles the navigation.
- Workaround in the UI: the product editor saves when the seller presses Create or Save.

### Product column settings

- Screen: `/products`, [products list design](../design/screenshots/products-and-stock/redesign/products-list.webp)
- Missing: The products list has no saved column preferences.
- Why: A seller can keep the columns they use visible and reclaim space from the others.
- Expected API: Read and update the visible product column keys. The endpoint and whether preferences belong to a shop or a member need to be defined before implementation.
- Workaround in the UI: The list shows its standard columns.

### Bulk actions on selected contacts

- Screen: `/customers` and `/contacts`, the bar that shows when rows are ticked.
- Missing: Add tag, Add to segment, Send campaign and Export selected need an API that takes a list of contact ids.
- Why: sellers act on a hand-picked group. Add tag must append one tag on the server and skip contacts whose tag list is full, because a PATCH replaces the whole tag list and would drop a tag added since the list loaded.
- Expected API: `POST /contacts/bulk-tags` with up to 100 contact ids and one tag, appending when missing and emitting `contact.tag_added` for each; ids as a filter for segment, campaign and export.
- Status: Add tag and Export selected are built (CUS-18). Add to segment and Send campaign are built (CUS-19) on a hand-picked segment condition.
- Workaround in the UI: the bar shows the count, Add tag, Export selected and Clear.

### Conversation reporting

- Screen: Reports, Figma frame 192:5124.
- Missing: Message and reply counts by actor, first response time, comment replies, orders and revenue from chats, peak messaging hours, topics, and team performance. Reports cannot filter conversation metrics by channel or export them.
- Why: Shop owners need to see where replies slow down and which conversations lead to orders.
- Expected API: GET /analytics/conversations with period (7, 30 or 90) and channel (all, messenger, instagram or whatsapp). Return current and previous totals, daily series, status counts, activity buckets in shop time, topics, and team rows. Add a conversation file to the existing analytics export workflow with the same filters and permissions. Define order attribution, reply timing, and data retention before implementing.
- Workaround in the UI: Chats shows live inbox counts for users with chat access. Sales, campaigns, automations and existing exports still use the current analytics API.

### Store list, business identity and profile

- Screen: Settings, Figma frames 128:23511 and 128:24403.
- Missing: The account’s store list lacks plan, website, creation time and access role. Creating another store is also unavailable for an existing owner. The profile still needs an avatar upload flow.
- Why: Members can identify the right shop and keep the account information their team sees up to date.
- Expected API: Add role, plan, websiteUrl and createdAt to GET /me/stores where the membership permits disclosure. Define authorized creation of an additional store separately from onboarding. Define an authorized avatar upload flow.
- Workaround in the UI: Members can switch among existing stores and use the verified email and phone flows. The profile displays initials while avatar uploads are pending.

### Notification preferences by event and channel

- Screen: Settings, Figma frame 128:28184.
- Missing: Per-event delivery rules, notification language, quiet hours, urgent exceptions, digest schedules, and test delivery. The current settings support digest frequency, delay, browser push and urgent SMS.
- Why: Members can direct time-sensitive alerts to the channels they watch and mute routine alerts outside work hours.
- Expected API: Extend GET and PUT /notifications/preferences with event/channel rules, quiet hours with a time zone and exceptions, preferred language and digest scheduling. Define POST /notifications/preferences/test for permitted destinations. Team defaults need a separate permission review.
- Workaround in the UI: The current preferences remain editable.

### Notification card details and bulk read

- Screen: Notifications, Figma frame 152:57416.
- Missing: Opportunity counts, estimated revenue and related people require structured event data.
- Why: Owners can evaluate an opportunity and clear notifications they have already seen.
- Expected API: Extend GET /notifications items with event-specific fields after producers supply them. POST /notifications/seen marks unread notifications seen for the current member in the current store and returns 204.
- Workaround in the UI: Cards use actual alert text, actions and status. Bulk read calls the endpoint merged under HOME-8.

### Dashboard and team reporting details

- Screen: Dashboard/Home and Team and permissions, Figma frames 219:488, 142:48890 and 142:53640.
- Missing: The dashboard cannot show the oldest waiting chat or today's AI reply count and share. The team API does not support cross-page member search or member counts by role.
- Why: Owners can judge how long a queue has been waiting and find colleagues without paging through results.
- Expected API: Add the oldest waiting timestamp and an authorized daily AI reply summary to GET /dashboard. Add search to GET /members and a membership count to GET /roles when the corresponding team view or edit permission allows it.
- Workaround in the UI: Dashboard presents live queue and sales totals. Team search applies to the loaded member list.

### Security and billing design differences

- Screen: Settings Security and Payments and invoices, Figma frames 128:27525 and 142:32199.
- Missing: SMS and WhatsApp second factors in the mockup require a product and security decision. Payment method and invoice profile work is already tracked under PAY-9.
- Why: The UI must describe the sign-in and billing controls that people can use today.
- Expected API: The existing authenticator app flow stays in use. Billing changes are tracked in [Billing](../features/07-payments-and-billing.md).
- Workaround in the UI: Settings links to the supported account security and billing screens.

### Contracts load all of zod on the orders, chats and products screens

- Screen: Orders, Chats and Products lists (first load).
- Missing: `packages/contracts` is built as CommonJS (`dist/*.js` with `require("zod")`), so the bundler cannot drop unused zod code. A screen that imports one constant from a contracts file that also holds schemas, such as `couriers` or `maxOrderShippingLabels`, ships the whole zod library: about 96 KB gzip and 60 to 100 ms of start-up work at 4x CPU slowdown.
- Why: The shell no longer loads zod (POL-14), so these three screens are the only routes where it still sits on the first load. Dashboard dropped from 323 to 229 KB gzip JS.
- Expected change: Either move constants and label maps into files without schemas (for example `orders-constants.ts`), or build contracts as ESM with `"sideEffects": false` and pure-annotated schema declarations. The web app then imports the constants file and parses URLs with a lazily loaded schema.
- Workaround in the UI: None. The screens keep working; they carry the extra weight.

### Title for PDF and link knowledge

- Screen: Add new Knowledge with Upload PDF or Website URL (POL-9, `ai-agent-design/add-pdf-1440.png`).
- Missing: The design shows a Title field for every knowledge type. The create contract takes a title only for answers.
- Why: Owners could name a PDF or link in the list instead of seeing the file name or address.
- Expected API: `title` (optional string, up to 120 characters) on the `file` and `url` variants of `POST /knowledge-items`, returned as `title` in the item.
- Workaround in the UI: The Title field is shown for answers only; PDF and link rows are listed by file name and address.
