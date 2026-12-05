# Channel connections and webhook intake

|           |                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Release   | 1                                                                                                                                      |
| Status    | Not started                                                                                                                            |
| Extension | Core                                                                                                                                   |
| Code      | `packages/core/src/channels/`, `packages/providers/src/channel/{messenger,instagram,whatsapp}/`, `apps/web/src/features/integrations/` |
| Tasks     | CHN-1 to CHN-6, CHN-8                                                                                                                  |

In release 1 the SMS sender card shows Coming soon, and SMS settings have no sender registration, test sends, balance or sending-rule controls. Saved sender names and their decisions remain in the store data.

## Release 1: SMS (D51)

Release 1 keeps sender ID records and the SMS driver. The API refuses new sender requests and SMS tests with `SMS_COMING_SOON`.

## Purpose

Connects a shop's Facebook Page, Instagram professional account and WhatsApp number to Dakly, and receives their messages, comments and delivery receipts safely and quickly.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D44 (changes D9 for release 1): each shop connects WhatsApp directly to Meta's Cloud API through Dakly's Meta app and pays Meta with its own card. A BSP with a prepaid ৳ balance comes after release 1 (Q2 names it).
- Coexistence lets a shop keep using the WhatsApp Business app on its phone while Dakly uses the same number. Unofficial QR tools that act like WhatsApp Web are banned: they break WhatsApp's terms and get numbers blocked.
- D20: the Email settings tab stays hidden because email campaigns are later; transactional email needs no shop setting.
- D21: courier connections are not in release 1, so Integrations shows no courier section.

## Product requirements

### From the account and settings tab

#### WhatsApp connection (Store settings › WhatsApp)

1. Connect WhatsApp opens Meta's embedded signup in a pop-up: log in to Facebook, pick or create the Meta business, add the phone number (new number, or the existing WhatsApp Business app number through Coexistence), verify by code.
2. Dakly receives the WABA ID and phone number ID, subscribes to webhooks, syncs approved templates, and shows: number, display name, Meta messaging limit tier (for example 1,000 people a day), quality rating, today's sends.
3. Template list with filters All / Approved / In review / Rejected; Rejected shows Meta's reason in plain words and a Fix button that opens the template in the builder.
4. Quiet hours (default 21:00–09:00) and daily limit (default on, 1,000) protect quality rating; big campaigns spread over several days when on.
5. Disconnect asks for confirmation and pauses all WhatsApp sends and AI replies on WhatsApp.

#### SMS settings

Balance and "about N Bangla messages"; sender choice between the shared number and approved brand sender IDs; Request a sender ID (3 to 11 English letters, numbers or spaces; upload trade licence and NID; status Requested → Approved or Rejected, typically about 7 days); test SMS; quiet hours (default 21:00–09:00); daily limit (default 2,000).

CHN-10 adds the SMS rules to the `settings.sending.sms` section of the store settings: `quietHoursOn` (default on) and `dailyLimit` with `on` (default on) and `perDay` (default 2,000, 1 to 1,000,000). The send gate (`SendPolicyService`) reads them. With quiet hours off, marketing SMS go out at any hour; Messenger and WhatsApp keep `quietHours`, which stay the shared whole-hour pair. With the limit on, the gate counts the shop's marketing SMS from campaigns and workflows since local midnight and defers any further one to the next local midnight; an approval check defers the recipients beyond what is left. The count takes no lock, so two workers sending at once can pass the limit by a few messages.

CHN-10 adds a balance line and a Sending rules card to the SMS settings tab. The balance line sits in the Sender name card under its description, in muted text: "SMS balance: N SMS · About N Bangla messages", with a Low badge under 500. It reads `GET /wallets` (`smsCredits`) and counts two credits for a typical Bangla offer text; members without the billing permission do not see it. Sending rules has the Don't send at night switch with Pause from (8 to 10 pm) and Start again at (8 to 10 am), both on the hour, and the Daily sending limit switch with Most SMS per day (1 to 1,000,000). Each switch saves at once, a changed field saves when it loses focus, and an invalid value shows its reason and is not saved. Members without `storeSettings.edit` see the values with disabled controls. Differences from the prototype: the balance is a line, not a card, as the design shows none; the times must be whole hours inside the contract range, there is no Buy credits button because the billing screen is not built, and the used-this-month figure is left out because no API returns it. Evidence: `docs/design/evidence/chn-10-sms-rules/`.

CHN-7 builds the SMS sender screen at `/settings?tab=sms` (Store settings, SMS settings): a Sender name card that lists every request, newest first, with its status badge, the rejection reason and, for an approved name, Send test SMS; the shared sender row stays below and is highlighted while no brand name is approved. Request a sender name opens a dialog with the name, the trade licence and NID uploads (PDF, JPEG or PNG up to 5 MB, uploaded straight to storage on choosing the file) and the ownership tick; it is disabled while a request is requested, in review or approved. Members without `storeSettings.edit` see the list without buttons. Differences from the prototype: the dialog gains the two uploads the prototype leaves out; the name hint follows the contract (spaces are allowed); the review time reads about 7 days, not 2 to 3 working days; there are no radio buttons, because the approved name is used automatically and no API picks between the shared sender and a brand name; the Sending rules card and the balance line are CHN-10. The name is shown exactly as it was sent and stored, with no case change, because the test SMS and every message use that spelling.

#### Connection screens

| Screen         | Elements                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Store settings | Tabs Store information, SMS settings, WhatsApp settings (Email settings hidden until email campaigns ship).       |
| Integrations   | Online store (Shopify, WooCommerce), POS system, Messaging and social (Facebook Pages, Instagram, WhatsApp, SMS). |

#### Meta token expiry

- Meta token expired: show a banner on every affected page (Chats, Social, Integrations) 7 days before expiry and again after, with Reconnect.

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**Connect Facebook Page**

![Connect Facebook Page](../design/screenshots/channel-connections/add-facebook-page.webp)

**Waiting for Facebook**

![Waiting for Facebook](../design/screenshots/channel-connections/add-facebook-page-step-2.webp)

**Connect Instagram**

![Connect Instagram](../design/screenshots/channel-connections/add-instagram.webp)

**Reconnect Instagram**

![Reconnect Instagram](../design/screenshots/channel-connections/reconnect.webp)

**Connect WooCommerce, step 1**

![Connect WooCommerce, step 1](../design/screenshots/channel-connections/connect-woocommerce.webp)

**Shopify sync settings**

![Shopify sync settings](../design/screenshots/channel-connections/settings.webp)

**Connect POS, step 1**

![Connect POS, step 1](../design/screenshots/channel-connections/connect.webp)

**Connect POS, step 2**

![Connect POS, step 2](../design/screenshots/channel-connections/connect-step-2.webp)

**Connect POS, step 3**

![Connect POS, step 3](../design/screenshots/channel-connections/connect-step-3.webp)

**Store settings: SMS**

![Store settings: SMS](../design/screenshots/channel-connections/sms-settings.webp)

**Store settings: WhatsApp**

![Store settings: WhatsApp](../design/screenshots/channel-connections/whatsapp-settings.webp)

## Where the prototype is wrong or missing

The prototype is a concept with sample data. Build from this doc, not from the prototype, where they differ.

### Missing design: WhatsApp onboarding and template manager

**Why it's needed.** WhatsApp is Dakly's main channel (67% of marketing money in the mock), but the design only shows a number that's already connected and verified by Meta. Getting there is the hardest step for a shop owner. They need a Meta Business account, a phone number that isn't already on the WhatsApp app, display-name approval and business verification. Every marketing message also needs a Meta-approved template.

**What to design.**

- **Connect WhatsApp wizard** (Meta embedded signup): explain what's needed up front; choose a new number, or keep the WhatsApp Business app number on the phone (coexistence; the new number stops working in the app); verify by SMS or call; set display name and business profile (logo, address, hours); show approval status.
- **Connection health**: quality rating (green, yellow, red), messaging tier (1,000 / 10,000 / 100,000 a day) and how to grow it, display-name status, and alerts when quality drops.
- **Template manager**: list of templates with category (marketing, utility, authentication), language (Bangla, English), status (approved, pending, rejected with Meta's reason), last used; create or edit with header image, body with {{variables}}, buttons; preview; submit for approval.
- **In the campaign builder**: only approved templates are selectable; a new AI-written message shows "Needs Meta approval, usually a few minutes to 24 hours" and the campaign waits.

**States.** Number already used on WhatsApp app; Meta business verification pending; display name rejected; template rejected (show reason and a "Fix with AI" option); quality rating dropped and sending paused; number disconnected.

## Engineering

### Screens in release 1

![Integrations](../design/screenshots/integrations.webp)

CHN-5 builds the Messaging and social part of this screen at `/integrations`: a Messenger card and an Instagram card that list the connected accounts with Connect, Reconnect and Disconnect, a WhatsApp card that reads "Waiting for setup", and an SMS sender card that shows the latest request from `GET /sms-sender-ids`. The sections for Shopify, WooCommerce and POS are left out: nothing sits behind them in release 1 (D6, D21).

Connect opens the Facebook window from the URL that `POST /channel-connections/meta/start` returns. Facebook sends the window back to `/integrations/meta`, which hands the code and state to the Integrations tab and closes. The tab lists the accounts, the shop ticks the ones to connect, and `POST /channel-connections/meta` saves them. Reconnect runs the same flow for an account in `needs_reconnect` or whose access ends within 7 days, with that account ticked. Disconnect asks for confirmation first and keeps all chats. Members without `storeSettings.edit` see the cards without buttons. Development and browser tests set `META_CHANNEL_DRIVER=fake` and `META_OAUTH_REDIRECT_URI` to this page.

Left out until their tasks land: the expiry banner on Chats and Social (their screens).

The prototype's WhatsApp connect is a one-click stub. The real flow is Meta Embedded Signup, which is not designed yet. POS cards show demo partners; release 1 is CSV only (D6).

### How it works

WhatsApp (CHN-3, connect only)

1. `GET /channel-connections/meta/whatsapp/configuration` returns the Meta app id and the Embedded Signup configuration id (`META_WHATSAPP_CONFIG_ID`) so the browser can open Meta's pop-up. Without that variable it answers 503 and WhatsApp stays off.
2. When the pop-up finishes, the browser sends the code, the business account id, the phone number id and whether the number stays on the WhatsApp Business app (`coexistence`) to `POST /channel-connections/meta/whatsapp`. An Owner or Admin can do this.
3. Dakly trades the code for the shop's business token, lists the numbers on that business account with the token, and accepts only a phone number id that appears there; the ids from the browser are never trusted alone. A number connected to another store is refused.
4. Dakly subscribes its app to the business account, registers the number with a random six-digit PIN unless it is a coexistence number, then saves the connection (kind `whatsapp`, external account id = phone number id) with the encrypted token, the business account id and display number in `settings`, and the quality rating and messaging tier Meta reports. It publishes `channel.connected`.
   When the [token exchange](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-customers-as-a-solution-partner#step-1-exchange-the-token-code-for-a-business-token) reports `expires_in`, Dakly saves the deadline from that exchange with the credential. Reconnecting stores the new token's deadline. If Meta supplies no usable lifetime, the deadline is empty.
5. Meta posts WhatsApp deliveries (`object: whatsapp_business_account`) to the same `/webhooks/meta` URL, signed with the same app secret. The `messages` field is read for text, a tapped button or list row, and the click-to-WhatsApp ad referral. The phone number id in `metadata` finds the store. Pictures, voice notes, videos and files arrive as attachments with their caption as the text. Each carries the media id; the copy job asks Meta for the download link with the number's business token, then saves the file like a Messenger one (CHAT-7), so voice notes are transcribed and photos described. Quality updates are not read. The first message from a Bangladeshi WhatsApp sender saves their number as the contact's phone and marks it verified, because WhatsApp itself proves it. A phone another contact already has is not taken: both contacts stay and staff get a possible match (D27). A sender from another country gets no phone.
6. The Integrations WhatsApp card (CHN-3 part 4) loads Meta's Facebook SDK, opens Embedded Signup from `Connect WhatsApp`, and posts the code and the ids from the pop-up message to the endpoint above. Each number shows its name, display number, quality rating and daily limit from `whatsapp` on `GET /channel-connections`. If the connection has a known access expiry in the next seven days, Integrations and WhatsApp settings show the date and offer Reconnect to members who can edit the connection. Evidence: `docs/design/evidence/chn-3-whatsapp-connect/` at 1440 and 360. Store settings › WhatsApp (`/settings?tab=whatsapp`, nav item WhatsApp settings) shows the same number card as the design does: name, Connected, number · Verified by Meta, Disconnect and the Daily limit tile (no Add button or quality badge there). Evidence: `docs/design/evidence/chn-3-whatsapp-settings/`.
7. Staff replies go out through `POST /conversations/:id/replies`, the same as Messenger. WhatsApp allows free text only within 24 hours of the customer's last message; there is no Human Agent extension. After the window the composer has no text box: a person picks an approved utility template, fills its variables and sends it with `POST /conversations/:id/template-replies` (`GET /conversations/reopen-templates` lists the choices). The send gate lets a template through a closed window, the message is saved with the template name, language and variables in `messages.template`, and the thread shows a Template badge. The customer's answer opens a new 24-hour window, and then staff and the AI write freely again. Marketing templates cannot restart a chat. The AI writes no free text after the window. A customer's own message opens a fresh window, so this only happens when the reply job queued for that message runs more than 24 hours late, for example after an outage. Returning a chat to the AI does not queue a reply, so that path never reaches it. A chat whose last customer message is more than 48 hours old gets nothing. If the reply job finds a closed WhatsApp window within that limit for a chat it owns, it sends the shop's newest approved utility template that has no variables (`WhatsAppRestartService`), once per customer message, as an automatic message with no model call, so no price or discount can be in it. With no such template it sends nothing and the burst reaches automations as before. The customer's answer then gets a normal AI reply. Meta's `delivered` and `read` statuses become receipts; `sent` and `failed` statuses are ignored because the send call already answers them. The AI answers WhatsApp chats like the others (practice mode first), but with no `send_product_card` tool because only text is sent, so it describes products in words. WhatsApp marketing messages are not built yet. The connect dialog asks which number to connect: a new number (the default, `featureType` empty) or the shop's WhatsApp Business app number (`featureType` is `whatsapp_business_app_onboarding`, so Meta shows its QR code step). Meta ends the second flow with `FINISH_WHATSAPP_BUSINESS_APP_ONBOARD`, which sets `coexistence`. Dakly does not ask Meta to sync the phone's contacts or old chats (`smb_app_data`); a chat starts when the customer next writes or the owner next replies. When a shop keeps the number on the WhatsApp Business app (coexistence), replies the owner types there arrive as `smb_message_echoes` (CHN-14). Dakly saves each one in the chat as a staff message with source `owner_app` and no author user, sent at the time Meta gives, once per message id. Text is kept as typed; a picture, voice note or file is kept as one line saying it was sent from the app. Echoes for people with no chat yet, and echoes from before the number was connected, are ignored. The AI then steps back like it does for a staff reply: the chat goes to people for the store's return timer, or until someone hands it back when the store has no timer, and an AI reply still being written is dropped. Turn on the `smb_message_echoes` field in the Meta app's Webhooks settings for the WhatsApp Business Account object before offering coexistence.
8. The Sending rules card on Store settings › WhatsApp (`/settings?tab=whatsapp`) has the same two rules as SMS: Don’t send at night, which uses the shared quiet hours and can be switched off for WhatsApp alone, and a Daily sending limit (default on, 1,000, up to 1,000,000). Both live in `settings.sending.whatsapp`, so no migration. Send policy defers WhatsApp marketing at night and past the day's count, counted since local midnight. WhatsApp marketing stays blocked until templates exist (CAMP-1), so these rules take effect then; replies and order updates are never limited by them.

WhatsApp templates (CAMP-1 part 1, API)

1. Templates belong to the business account, not to a number. Every call reads the account id saved when the number was connected and fails with `CHANNEL_NOT_CONNECTED` when no active WhatsApp number exists. A shop with numbers on two business accounts sees the templates of the oldest active number only. The `whatsapp_templates` table holds a copy; Meta holds the truth.
2. `GET /whatsapp-templates?status=` lists the copy. `POST /whatsapp-templates/sync` reads every page of Meta's list, overwrites status, reason and quality rating, and removes a copy that Meta no longer lists unless it is ready-made. A partial list never deletes anything. A template Meta no longer lists is removed, or set to `disabled` when a campaign still uses it, so a later sync never fails on that link.
3. `POST /whatsapp-templates` submits a new template: a lowercase name, language `bn` or `en`, category Marketing or Utility, a body with numbered variables and one example for each, an optional footer and up to 3 buttons (quick replies and at most 2 https links). The editor blocks a body that starts or ends with a variable and any variable inside a button link, which are Meta's rules. The row starts as `pending`.
4. `PUT /whatsapp-templates/:id` is the Fix action for an approved, paused or rejected template: it sends the new content to Meta and puts the template back in review. A template with a header made in Meta's tools cannot be changed here, because the edit would drop the header.
5. A rejection reason is stored as Meta's code and shown in plain words: format, abusive wording, category mismatch, scam, or a generic line when Meta gives none.
6. Reading needs `storeSettings.view`; sync, submit and fix need `storeSettings.edit`. Submit and fix are written to the audit log.
7. The template manager is at `/integrations/whatsapp-templates`, linked from the WhatsApp card as Message templates (CAMP-1 part 2). Tabs All, Approved, In review and Rejected keep their state in the URL (`?status=`). Opening the page reads Meta once, and Refresh from Meta reads it again. A rejected template shows Meta's reason and a Fix and send again button that opens the form with the name and language locked. The form shows one example field per variable and a live preview. Editing an approved template sends it back to review, so its form says that campaigns using the template wait until Meta approves the change. Members without store settings edit rights see the list only. There is no design image for this screen; it follows the Integrations page and the shared components.
8. Left for later parts: a header image (needs Meta's upload step), a status webhook and scheduled sync, and the campaign builder reading approved templates.

Messenger and Instagram

1. `POST /channel-connections/meta/start` returns the Facebook Login for Business URL. An Owner or Admin can start this flow. The login state can be used once in the same store and session, within 10 minutes.
2. The Integrations screen passes the returned code and state to `POST /channel-connections/meta/accounts`. The API exchanges them and lists Pages the member can manage and their linked Instagram accounts. The response includes an opaque selection id. The credential stays encrypted in Valkey for up to 10 minutes, bound to the same store, member and session.
3. Graph login uses a User access token configuration with `pages_show_list`, `pages_manage_metadata`, `instagram_basic` and `pages_read_engagement`. Add `business_management` for Pages linked to a Meta business account. The member must have a role on that business. Meta lists `ads_read` or `ads_management` for Instagram user fields when the Page role was granted through Business Manager. Credentials for Graph login alone leave webhook intake disabled. [Page discovery requirements](https://developers.facebook.com/docs/graph-api/changelog/non-versioned-changes/nvc-2023#september-15-2023) · [Instagram user requirements](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/v21.0/)
4. `POST /channel-connections/meta` accepts the selection id and chosen account ids. Dakly rechecks access and store ownership, subscribes each Page to `messages`, `messaging_postbacks`, `feed` and the receipt fields below, and saves the selected connections with encrypted long-lived Page tokens. Add `pages_messaging` to the Meta configuration for the Page message subscription. Dakly clears the OAuth grant after saving or a final rejection. [Page webhook requirements](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages)
5. `GET /channel-connections` lists the store’s connections with status and dates. Use `cursor` and `limit` to page through the list. An Owner or Admin can disconnect at `DELETE /channel-connections/:channelConnectionId`. Disconnect clears the saved token and keeps the conversation history.

WhatsApp

1. Embedded Signup through the BSP (Q2) returns the WABA id and phone number id. Dakly registers the number and stores the system user token.
2. Only the official Business API. Never QR or linked-device sessions.

Every connection is a `channel_connections` row: kind, external account id, encrypted token, status (`active`, `needs_reconnect`, `disconnected`), expiry.

Webhook intake

1. `GET /webhooks/meta` returns the challenge as plain text when the subscription token matches `META_WEBHOOK_VERIFY_TOKEN`.
2. `POST /webhooks/meta` checks `X-Hub-Signature-256` against the exact request bytes using `META_APP_SECRET`. A bad signature on a valid JSON request returns 401 and logs a security event. Fastify refuses malformed JSON and bodies over 1 MiB.
3. The handler saves one payload per signed delivery in `webhook_events`. Its external id is the SHA-256 hex digest of the verified bytes. The handler queues one `process-webhook-event` job by row id and returns 200. An identical retry restores a missing job for an unprocessed row.
4. The worker parses Messenger and Instagram messages with the driver and looks up each connected store through `store_id_for_channel_account(kind, externalId)`. It passes text messages for known accounts to `MessagingService.receiveInboundMessage`. Messaging checks when Dakly received the delivery and when Meta sent the message against the current connection’s start time. It ignores messages in the first minute of a connection to cover clock skew and keep a previous shop’s messages private after a transfer. The worker records a result and clears the payload. A tap on a button the shop sent arrives as a postback. The worker passes it to `MessagingService.receivePostback`, which finds the contact and chat by the sender's Page-scoped id and emits `message.postback_received` with the button's payload string. A tap is not stored as a message, but it counts as the customer acting: it moves the last inbound time and the 24-hour window like a message does. A tap from someone with no chat on that Page is ignored. CHAT-2 adds receipt handling. CHAT-7 adds stored media and attachment-only messages before live intake. When an Instagram customer unsends a message, Meta sends the same `messages` event with `is_deleted`. The worker passes it to `InboundRemovalService`, which finds the stored message by sender and Meta message id, clears its text, transcript, attachments and card, and sets `messages.removed_at`. The chat shows "The customer unsent this message." The AI and staff then read an empty message. Photo files already saved stay in storage until the shop is erased, and the staff view does not refresh until the thread is read again. Messenger does not send this event.

For Facebook comment intake, subscribe to `feed` on the Page object in the Meta app. Public replies also require `pages_manage_engagement` and a Page access token granted by someone with the `MODERATE` task. Reconnect affected Pages after adding the permission to Facebook Login for Business. [Meta comment permissions](https://developers.facebook.com/docs/graph-api/reference/object/comments/)

Enable `message_deliveries`, `message_reads` and `message_echoes` for the Page object and `messaging_seen` for the Instagram object in the Meta app's Webhooks settings. Messenger Pages subscribe to the three Page fields on connect. Reconnect any staging Page linked before those fields were added.

For Instagram messaging, add `instagram_manage_messages` to the Facebook Login configuration so the Page token carries that permission. Turn on **Allow Access to Messages** under **Connected Tools** in the Instagram account's message controls, then reconnect the staging account to grant the updated permission. [Meta Instagram Messaging setup](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/get-started)

A crash or later failure during selection can leave a Page subscribed at Meta without a Dakly connection. The routing worker ignores deliveries for those Pages. `POST /channel-connections/meta` saves the Page token encrypted in `meta_page_subscriptions` before it calls Meta, and deletes that record in the same transaction that saves the connections. A record that is still there therefore means Dakly subscribed the Page and no connection backs it.

An Instagram connection stores the Page it messages through in `linked_page_external_id`, set when the shop picks the account. Instagram messages reach Dakly through that Page's subscription, so the Page stays subscribed while a Messenger connection or a linked Instagram connection for it is live.

Disconnecting a Messenger or Instagram connection moves its Page token into `meta_page_subscriptions` in the disconnect transaction, then runs the same check as the daily job at once. The disconnect succeeds even when Meta fails.

Every day, `reconcile-meta-page-subscriptions` goes through records older than one hour, so a selection still in progress is left alone. For each record it checks, across all stores through `meta_page_is_connected`, whether a Messenger connection or a linked Instagram connection that is not disconnected exists for the Page. If one does, it deletes the record and leaves the Page subscribed. If none does, it calls Meta to unsubscribe the Page, outside any transaction, and deletes the record once Meta accepts. A Meta error leaves the record for the next run. If Meta rejects the token and the record is older than 30 days, the shop most likely removed the app or lost the Page, so the record is deleted with one warning. Other errors keep retrying daily.

Every minute, the worker checks Meta deliveries received more than one minute ago that still need processing. If a delivery’s Valkey job is missing, the worker queues it again with the same row id as its job id. If the final processing attempt fails, the worker marks the delivery as failed and keeps its payload until the daily purge.

The daily token sweep queues one job per store with an active Meta connection that has no fixed expiry or expires within seven days. The worker checks Meta outside the database transaction. A valid credential with a known expiry gets one warning for that expiry date. An invalid credential moves to `needs_reconnect` and notifies members with permission to edit store settings once per connection and UTC day.

SMS sender name (CHN-6)

1. Until a store's own sender name is approved, every SMS goes from Dakly's shared sender. `MessagingService.send` reads the store's approved name from `SmsSendersService` and passes it to the SMS driver; without one the driver uses the shared sender.
2. `POST /sms-sender-ids` (`storeSettings.edit`) requests a name of 3 to 11 English letters, numbers or spaces, with the ids of two confirmed documents: `tradeLicenceFileId` and `nidFileId`. Each must be a different file of this store with purpose `sms_sender_document`; anything else returns `422 SMS_SENDER_DOCUMENT_INVALID`. It saves an `sms_sender_ids` row as `requested` with the member who asked. A store has one sender at a time: a second request while one is requested, in review or approved returns `409 SMS_SENDER_ID_ALREADY_ACTIVE` (partial unique index `sms_sender_ids_store_id_active_key`). After a rejection the store can request again.
   Documents (CHN-7). `POST /sms-sender-ids/documents/upload-url` (`storeSettings.edit`) takes a PDF, JPEG or PNG up to 5 MB and returns a `fileId` and a presigned upload URL under `stores/<storeId>/sms_sender_document/<fileId>`; the browser sends the file straight to storage. `POST /sms-sender-ids/documents/confirm` checks the stored object's type and size against what the browser said and writes the `files` row as `ready`, with `expires_at` one day ahead so a document nobody attaches is purged. Nothing in the API lists or downloads a document: only staff review them, and the staff view comes with ACC-14. When staff decide a request, the same transaction clears both file references and sets `expires_at` to the decision time, so the purge job deletes the files and their objects (feature 12, retention).
3. `GET /sms-sender-ids` (`storeSettings.view`) lists the store's requests, newest first, with status, rejection reason and decision time.
4. Super admins and ops staff (feature 12) see undecided requests from every store at `GET /admin/sms-sender-ids`, oldest first, through the `open_sms_sender_ids` `SECURITY DEFINER` function. They approve or reject one at `POST /admin/stores/:storeId/sms-sender-ids/:smsSenderIdId/approve` or `/reject` with a reason of at least 10 characters. The service checks the live staff session and conflict of interest, writes the staff audit row and the shop's audit row, then moves the request from `requested` or `in_review` to `approved` or `rejected`, all in one store transaction. A store id that does not exist returns `404 STORE_NOT_FOUND` before anything is written. A rejection's reason is shown to the shop. A request is decided once; a second decision returns `409 SMS_SENDER_ID_ALREADY_DECIDED`. Staff register the name with the operators by hand before they approve it, so approved means registered and live. The `in_review` step and revoking an approved name come with CHN-7; until then a store keeps one active name, and staff revoke the old one before a new request.
5. `POST /sms-sender-ids/:smsSenderIdId/test` (`storeSettings.edit`) sends a test SMS from an approved name to the signed-in member's own verified phone, never to a customer. An unapproved name returns `409 SMS_SENDER_ID_NOT_APPROVED`; a member without a verified phone gets `409 SMS_SENDER_TEST_PHONE_REQUIRED`. A store can send 5 test SMS an hour (`sms-sender-test:<storeId>` in the Valkey limiter); the sixth returns `429 SMS_SENDER_TEST_RATE_LIMITED`.
6. Development and CI send through Mailpit, which shows the store's sender as the From name. Registering the name with the operator, the trade licence and NID uploads, and the status screen come with CHN-7.

### Rules

1. One external account belongs to one store (unique on kind and external account id across all stores).
2. Connecting and disconnecting needs Owner or Admin.
3. Disconnecting keeps all chats and messages.
4. Webhook handlers never do work inline; Meta retries if we answer slowly.
5. The worker clears each webhook payload as soon as it processes or ignores the delivery. The daily purge deletes finished webhook rows received more than seven days ago in batches. Rows still waiting for processing stay available for recovery (D39).

### Events

Emits `channel.connected`, `channel.needs_reconnect`, `channel.disconnected`.

### Website chat

A shop has at most one `website` connection. Its public site key is shown once when it is created or rotated; only the SHA-256 hash is stored, as the connection's `external_account_id`, and `settings` holds the allowed domains, the widget look and the last four characters of the key ([ADR 0014](../adr/0014-website-chat-public-site-key.md)). Owners and Admins use `GET`, `POST`, `PATCH /website-channel` and `POST /website-channel/rotate-key`; disconnect uses the existing `DELETE /channel-connections/:id`. Like every channel it starts in practice mode.

Visitors call `POST /public/website-chat/session` with the site key. The API finds the shop from the key, checks that the `Origin` header is one of the shop's allowed domains (exact host or `*.host`), limits each address to 60 sessions per 10 minutes, and returns a signed visitor token (30 days) with the widget settings and whether the AI is live. The widget shows the shop's "nobody is here" note only when the AI is not live. The token carries the visitor, store and connection, and is the only credential for later calls. Local runs sign with a fixed key; production needs `WEBSITE_VISITOR_SIGNING_KEY`. Turnstile does not guard the session.

`POST /public/website-chat/messages` (bearer visitor token) stores one visitor text through the same inbound path as Messenger: contact, conversation, `message.received` event. The client sends a `clientMessageId`, so a retry stores one message. A normal chat is never challenged. A visitor who has not passed Turnstile is challenged only after a burst: more than 5 messages in 10 seconds, 40 a minute from one address, or 300 a minute on one channel. A pass is remembered for 30 days. With no Turnstile keys configured, a burst is refused with `WEBSITE_CHAT_RATE_LIMITED` instead. An unchecked visitor may upload 3 photos an hour; more needs a pass. The refusal (`WEBSITE_CHAT_BOT_CHECK_FAILED`, 403) carries `Access-Control-Allow-Origin` for the checked origin and `Vary: Origin`, so the widget can read it and send again with a token. Limits: 20 messages a minute per visitor, 120 per address, 600 per shop. `GET /public/website-chat/messages?after=<id>` returns the visitor's own texts and the shop's and AI's replies, oldest first, never internal notes. Every call checks the token, that the website chat still exists and that the `Origin` is still allowed. Replies from the AI to website chats arrive with the outbound work in WSC-3; staff replies saved to the chat already show in history.

The widget is `apps/widget`: one vanilla script of about 20 KB built with esbuild into `dist/widget.js`, with a hashed copy for caching. A shop pastes `<script src=".../widget.js" data-site-key="dk_site_..." data-api="..." data-lang="bn" async></script>`; `data-lang` is `bn` or `en`. It draws inside a shadow DOM so the page's styles cannot reach it, writes visitor text with `textContent` only, and opens as a full-screen sheet at 600 px wide or less. The socket opens only while the window is open and the tab is visible; after two failed upgrades it uses long polling, and a message that fails to send is retried with the same `clientMessageId` when the browser comes back online. The saved session and settings are reused for one hour. Turnstile shows only when a message is refused for a burst. It runs inside an iframe at `GET /public/website-chat/bot-check?parent=<origin>` on Dakly's API host, which sends the token to the widget with `postMessage` addressed to the embedding origin; the widget accepts only a message from that frame and origin. Cloudflare therefore only sees Dakly's host: the Turnstile widget needs only the API host (for example `dakly-dev.wowapps.io`) in its hostname list, never a shop's domain.

The web app serves the script at `/widget.js`: the widget build copies it into the web app's `public` folder, and the web build runs after it. The code a shop pastes points `data-api` at the web address's `/api`, so pages, long polling and the visitor socket (`/api/realtime/visitor`) all go through the same proxy as the staff app. The file name has no hash there, so it is cached for a short time only; the hashed copy stays in the widget's `dist` for a CDN.

The widget may send the page address with a message (`pageUrl`, no query or fragment). It is kept on the visitor's contact identity as `last_page_url`, and the customer panel of a website chat shows it next to when the visitor was first seen.

`POST /public/website-chat/phone` (bearer visitor token, `{ phone }`) saves the visitor's own Bangladesh mobile number. The widget asks only after the shop's first reply, never before. The number takes the same route as a buyer's phone in a chat (D27): an empty profile keeps it, and a number another profile holds becomes a possible match for staff. The answer is the same either way. Limits: 5 a visitor and 20 an address an hour.

The widget header has a call button. It opens a small form with a Bangladesh mobile number and an optional note, and sends `POST /public/website-chat/callback` (bearer visitor token, `clientMessageId`, `phone`, `note`, `language`, `pageUrl`). The request is stored as one ordinary message from the visitor in their language ("Call-back request: 01712345678", the note on the next line), so staff see it in the chat and the conversation reopens like for any message; there is no separate list or table. The number is saved to the profile like the phone ask. It uses the message limits and the bot check, and a retry with the same `clientMessageId` stores it once.

The Integrations page has a Website chat card. A shop adds the chat with the domains it runs on, the first message, a message for when nobody is here, a colour and a side, and sees a preview of the window as it changes. The code to paste is shown once, when the key is made; later the card shows only the last characters of the key, and "Make a new key" replaces it after a confirmation that warns the chat on the site stops until the new code is pasted (the old key stops at once). Only roles that can edit store settings see the buttons.

The WSC-6 browser test captures the install screen at 1440 px and 360 px. The [screenshots](../design/evidence/wsc-6-install-screen) show the empty card, settings, install code and saved key hint.

The card also says whether the code is installed. Every session start from an allowed domain saves `channel_connections.widget_seen_at`, at most once an hour, and the card shows "Installed" with the last time, or "Not installed yet" while it is empty, checking again every 10 seconds until it is set. A new key clears it, because the new code is on no page yet.

The shop can also set a different first message for some pages. `settings.widget.pageGreetings` is a list of up to 20 `{ path, greeting }` rules; a path is `/shoes` for one page or `/shop/*` for every page below `/shop`, with no query or fragment. The widget reads the page the visitor is on when it draws, picks the longest matching path, and falls back to the usual first message. Shops saved before this have an empty list. The list lives in `settings`, so it needs no migration. In the dialog it is one line per rule: the page, a space, the message.

History and the socket carry the shop's photo (`imageUrl`, a link good for one hour) and product card (`card`: title, price line, photo link and buttons) as well as text, so a visitor sees what Messenger shows. Button payloads never reach the page. The widget draws a card as a strip of cards, writes everything with `textContent`, opens link buttons only for `http` and `https` addresses, and sends a tapped button's label as the visitor's own message, which the AI answers like any text.

The widget browser test (WSC-5) opens a page with its own greeting while the shop is offline, sends a photo and submits the callback form in the same chat.

#### Pass a known visitor's details (WSC-13)

A shop whose site has logged-in customers can tell the widget who they are, so staff and the AI do not ask. Put this on the page, before or after the widget script, once the details are known:

```html
<script>
  window.dakly = window.dakly || [];
  dakly.push([
    'identify',
    { name: 'Rahim Uddin', email: 'rahim@example.com', phone: '01712345678' },
  ]);
</script>
```

Every field is optional but at least one is needed. `name` is 2 to 60 characters with no digits, links or angle brackets; `email` is an email address; `phone` is a Bangladesh mobile number. A field that is not plain text of a sane size is dropped by the widget, and the server checks again.

The widget keeps the details until the visitor has sent a first message, because the shop has no profile for the visitor before that, then sends them with `POST /public/website-chat/identify` (bearer visitor token, allowed Origin, 10 calls an hour per visitor). The same details on a later page of the visit are not sent again.

The details come from the visitor's browser, so they are never treated as verified. Each one fills an empty field on the profile and nothing else: a name or email already there, from staff or the AI, stays, and a phone follows the buyer's own-phone rule (D27), so a number another profile holds becomes a possible match for staff and the answer never says so. The email is not used to match or merge profiles and gives no marketing consent. The call needs the visitor's own token and an allowed domain, and no store id is read from the request.

### Data

`channel_connections` (posting schedule and WhatsApp ids in `settings`), `sms_sender_ids`, `webhook_events` (global, no `store_id`). The webhook finds its store through `store_id_for_channel_account`, a hardened `SECURITY DEFINER` function ([ADR 0005](../adr/0005-cross-store-access-through-functions.md)). Full design: [docs/data](../data/README.md).

### Edge cases to test

- The same webhook delivered twice stores one event.
- A Page already connected to another store cannot be connected again.
- A webhook for a disconnected Page is stored and ignored.
- A signature computed over re-serialised JSON fails.

### Acceptance

- Given a connected Page, when a customer sends a message, then it shows in Chats within 5 seconds.
- Given an expired Page token, when a send fails, then the Integrations card and the Chats header show Reconnect.

## Meta App Review shop

Meta reviewers get no role on the Dakly app, so they sign in to one ordinary shop with an owner email and password. Sign-up codes, invites and phone steps do not apply because the shop is created by a script, not the sign-up flow.

Run `pnpm --filter @dakly/db build && pnpm --filter @dakly/db db:seed:review` with `DATABASE_ADMIN_URL`, `REVIEW_SHOP_EMAIL` and `REVIEW_SHOP_PASSWORD` set (the password follows the normal rules). It creates or updates the "Dakly Review Shop" owner, a paid year of the Growth plan, one product and, for each customer listed in `REVIEW_CHAT_CUSTOMERS` (for example `messenger:<page scoped id>,whatsapp:8801700000000`), a chat whose last customer message is three days old. That is past the 24 hour window and inside the seven day Human Agent window, so the composer shows the days left and a hand-written reply goes out with the Human Agent tag.

Rules for the script:

- Connect the shop's Page, Instagram account or WhatsApp number first. A channel with no active connection is skipped and reported; run the script again after connecting.
- The customer id must be a real Page-scoped id or WhatsApp number of a test account, or the reply cannot be delivered.
- Run it again before each recording. It moves the chat back to three days old and keeps one chat per customer.
- It never runs in the sign-up path and holds no secrets; the password comes only from the environment.

## Open questions

Q2 (WhatsApp BSP).
