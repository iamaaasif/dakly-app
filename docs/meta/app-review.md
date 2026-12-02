# Meta App Review submission pack

Dakly serves other businesses, so every Meta permission it uses needs Advanced Access, and that needs business verification and App Review. This pack holds the text and scripts to paste into one review form that covers Facebook, Instagram and WhatsApp. Rules checked against Meta's docs on 30 November 2026; code state checked against `main` on 1 December 2026. Re-read the linked pages before you submit, because Meta changes them.

Sources: [Messenger overview](https://developers.facebook.com/documentation/business-messaging/messenger-platform/overview), [Instagram messaging for other businesses](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-other-businesses), [submission guide](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide), [WhatsApp App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review), [business verification](https://developers.facebook.com/docs/development/release/business-verification), [basic settings](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/basic-settings).

## What Meta asks for

- Advanced Access is needed because shops without a role on the app connect their own Pages and WhatsApp numbers. Unapproved permissions work only for people with a role on the app.
- Business verification of Dakly's Meta business comes first. It is done in Business Manager by a Business Admin, then linked in the app under Settings > Basic > Verification. Data handling questions open after it is approved.
- Each permission needs a written use case and a screen recording. One recording can cover several permissions, except WhatsApp, where every permission needs its own video.
- Each permission needs at least one successful API call in the 30 days before you submit. Calls show in the dashboard within 2 days.
- Meta tests the app itself. If a reviewer is blocked, the whole submission is rejected. A submission in draft is not reviewed.
- Limits: 3 submissions in progress at once and 15 per 30 days per developer account. Decisions usually take about a week (WhatsApp, about a day). Meta may answer the WhatsApp permissions separately from the rest.
- Recording rules: 1080p or better, monitor width 1440 or less, only the app window, no audio, enlarged cursor, English UI (Dakly's UI is English for staff screens; add captions for any Bangla customer text).
- Do not switch the app to Live until it is approved.
- Set App Purpose to Clients. Set Platform to Website with the URL where shops sign in.

## Permissions Dakly uses

Found in `packages/providers/src/channel/meta/`, `packages/providers/src/channel/whatsapp/`, `packages/providers/src/social/meta/`, `packages/providers/src/facebook/` and [feature 02](../features/02-channel-connections.md). Graph version is v27.0. Messenger and Instagram connect through Facebook Login for Business with one configuration (`META_LOGIN_CONFIG_ID`). WhatsApp connects through Embedded Signup with its own configuration (`META_WHATSAPP_CONFIG_ID`) and talks to the Cloud API directly, with no BSP (D44).

| Permission                     | Where the code uses it                                                                                                                                                                                                                                   | Review needed       | Demonstrable today |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------ |
| `pages_show_list`              | Lists the Pages the member manages (`/me/accounts`)                                                                                                                                                                                                      | Yes                 | Yes                |
| `pages_manage_metadata`        | Subscribes the Page to webhooks (`subscribed_apps`)                                                                                                                                                                                                      | Yes                 | Yes                |
| `pages_messaging`              | Sends Messenger replies, including `HUMAN_AGENT` tag sends                                                                                                                                                                                               | Yes                 | Yes                |
| `pages_read_engagement`        | Reads Page data, comments and post insights                                                                                                                                                                                                              | Yes                 | Yes                |
| `pages_manage_engagement`      | Public replies to Facebook comments                                                                                                                                                                                                                      | Yes                 | Yes                |
| `pages_manage_posts`           | Publishes Facebook posts from Social                                                                                                                                                                                                                     | Yes                 | Yes                |
| `instagram_basic`              | Reads the linked Instagram account, name and follower count                                                                                                                                                                                              | Yes                 | Yes                |
| `instagram_manage_messages`    | Instagram direct messages in and out                                                                                                                                                                                                                     | Yes                 | Yes                |
| `instagram_content_publish`    | Publishes Instagram posts from Social                                                                                                                                                                                                                    | Yes                 | Yes                |
| `business_management`          | Dependency of `pages_messaging`, `pages_show_list` and `instagram_manage_messages`; lists Pages owned by a Meta business                                                                                                                                 | Yes                 | Yes                |
| `public_profile`, `email`      | Sign in with Facebook (`facebook-graph-driver.ts`)                                                                                                                                                                                                       | No, standard access | Yes                |
| `whatsapp_business_management` | Embedded Signup: lists the account's numbers, subscribes the app to the business account, registers the number, reads, submits and syncs templates, reads template status and quality updates, and signs up a WhatsApp Business app number (coexistence) | Yes                 | Yes                |
| `whatsapp_business_messaging`  | Receives WhatsApp messages and media, sends replies, reads delivery and read receipts, reads owner replies from the Business app, sends template restarts, automation and campaign templates, honours stop and start                                     | Yes                 | Yes                |

Code facts to keep the submission honest:

- Instagram comment replies and an Instagram first comment may need `instagram_manage_comments`; the code replies to Instagram comments through the `replies` edge, so confirm with a test call and add the permission to the list if Meta returns error 200 (item G9). Insights reads may need `instagram_manage_insights` and `read_insights`; the code reads like counts and follower counts, so confirm the same way (G9).
- WhatsApp has no Human Agent extension. Free text goes out only inside 24 hours of the customer's last message. After that, staff restart the chat with an approved utility template (CHN-15, #926). The AI sends text only on WhatsApp, with no product cards. When its reply job runs more than 24 hours late, it restarts the closed chat with the shop's approved utility template that has no variables (CHN-16, #934), with no model call.
- WhatsApp coexistence is built: the connect dialog offers a new number or the shop's WhatsApp Business app number (#937), and replies the owner types in that app arrive as `smb_message_echoes` and are saved as staff messages (#927). Turn on the `smb_message_echoes` webhook field and enable coexistence in the Embedded Signup configuration before testing it. Dakly does not ask for the phone's contact or chat history sync.
- Stop and start opt-out is built (#933). A message that is only a stop word (English, Bangla or Banglish) withdraws consent on WhatsApp, Messenger and Instagram and gets a one-line confirmation. `start` or `শুরু করুন` re-subscribes only a withdrawn customer. Campaigns and automations skip withdrawn contacts.
- WhatsApp templates are sent from three places: staff restart (utility only), automation send steps (#928, utility or marketing under the matching step type) and WhatsApp campaigns (#938, #943, #944). A campaign template may have an image header, sent with the campaign's image. Marketing templates need granted WhatsApp consent. Template status and quality updates arrive on `message_template_status_update` and `message_template_quality_update` (#939), with a sync every 6 hours as backup.

Ask for the smallest set. One submission can hold all of them; if Meta asks to split, send messaging first, then publishing, then WhatsApp.

## Test setup reviewers need

Meta reviewers use their own accounts and do not get roles on the app. Do not give them personal Facebook, Instagram or WhatsApp logins or Meta test users.

1. Create the review shop with the seed script (CHN-11, merged in #879). Set `DATABASE_ADMIN_URL`, `REVIEW_SHOP_EMAIL`, `REVIEW_SHOP_PASSWORD` and `REVIEW_CHAT_CUSTOMERS`, then run `pnpm --filter @dakly/db build && pnpm --filter @dakly/db db:seed:review`. It creates the "Dakly Review Shop" owner, a paid year of Growth, one product, and a chat per listed customer whose last message is three days old. Give the reviewer the sign-in URL, the email and the password in the Test credentials box. Use "I don't use Facebook Login for Business to log into my website" for the credentials question, since Dakly signs in with email too.
2. Connect the shop's channels before running the script, then run it again: a channel with no active connection is skipped. `REVIEW_CHAT_CUSTOMERS` looks like `messenger:<page scoped id>,instagram:<id>,whatsapp:8801700000000`, using real test accounts. Run it again before each recording so the chats are three days old.
3. Create a test Facebook Page named "Dakly Review Shop". Publish it (Meta requires a published Page). Give the Page at least one product-style post.
4. Link a test Instagram professional account to that Page. Turn on Allow Access to Messages under Connected Tools in the Instagram message controls.
5. Register one real WhatsApp test number on a WhatsApp Business Account in Dakly's verified Meta business, and connect it to the review shop through Embedded Signup. The reviewer can message it from any WhatsApp account. The number must not already be in use on the WhatsApp app.
6. Add 3 products with photos, prices and stock in the test shop so the AI has something to answer from.
7. Turn practice mode off by pressing Go live before you record replies. While practice mode is on, Dakly's replies go only to test messages.
8. Keep a webhook that returns 200 inside 20 seconds. The Dakly webhook queues the work and answers at once.
9. The reviewer connects their own Page through the real login flow, so the shop must be able to connect a Page it does not own. Tell the reviewer they can message the "Dakly Review Shop" Page, Instagram account and WhatsApp number from any account to test replies.
10. Never commit credentials. Paste them into the form only.

## Use-case text

Paste each block into the matching permission box. Edit the shop name if it changes.

### Shared opening, put first in every box

Dakly is a customer messaging and order tool for online shops in Bangladesh. A shop owner signs in to Dakly, connects their own Facebook Page, Instagram account and WhatsApp number, and then reads and answers customer messages from one inbox. Dakly serves many shops, so each shop grants access to its own accounts only. Privacy policy: the `/privacy` page. Data deletion instructions: the `/data-deletion` page.

### business_management

Dakly asks for this permission because Meta lists it as a dependency of `pages_messaging`, `pages_show_list` and `instagram_manage_messages`. Many shop owners manage their Page through a Meta business account, and this permission lets Dakly list those Pages. The login screen tells the owner to grant permission to manage business assets. Dakly uses it only to list the Pages and linked Instagram accounts the owner chooses to connect. It does not read ads, other businesses or any asset the owner did not select.

### pages_show_list

After login, Dakly shows the list of Pages the owner manages so the owner can tick the Pages to connect. Dakly stores only the Pages the owner selects and discards the rest of the list when the owner finishes.

### pages_manage_metadata

When the owner connects a Page, Dakly subscribes the Page to its webhook for `messages`, `messaging_postbacks`, `feed`, `message_deliveries`, `message_reads` and `message_echoes`. Without this, Dakly cannot receive the customers' messages. When the owner disconnects a Page, Dakly removes the subscription.

### pages_messaging

Dakly receives messages sent to a shop's Page and shows them in the Chats inbox. The shop's staff reply from the inbox, and an AI assistant the owner turns on drafts and sends answers about products, price, stock and delivery, using only the shop's own catalogue and knowledge. Dakly replies inside the 24-hour window. When the AI cannot answer, it hands the chat to a person and tells the customer. Custom inbox: yes. Dakly does not delete messages; staff read and reply, and the owner can disconnect the Page at any time, which keeps the chat history for the shop. To test, send a message to the "Dakly Review Shop" Page, open Chats, and read, reply and see the reply arrive in Messenger.

### pages_messaging, Human Agent (if requested)

Shop staff are often away from the inbox for more than a day, for example on weekends and festival holidays. They need up to 7 days to reply to a customer's order question by hand. Dakly sends a reply with the `HUMAN_AGENT` tag only when a staff member writes it by hand, after the 24-hour window has closed. Dakly shows staff how much of the 7 days is left and blocks the send after 7 days. The AI never uses the tag.

### pages_read_engagement

Dakly reads the Page's posts and comments so the shop can see and answer comments in the inbox, and reads reaction and comment counts and follower counts to show post results in Social and Analytics. Dakly stores only the numbers and the comment text needed to show the thread.

### pages_manage_engagement

When a customer comments on a Page post, the comment shows in Chats. A staff member writes a public reply from the inbox and Dakly posts it as the Page. Dakly does not delete or hide comments.

### pages_manage_posts

Shops write or schedule posts in Dakly's Social screen, approve them, and Dakly publishes them to the shop's own Facebook Page at the chosen time. Dakly publishes only content the shop approved.

### instagram_basic

Dakly reads the linked Instagram professional account's id, username and follower count so the shop can pick the account to connect, and so Chats can show the sender's name and username next to Instagram messages.

### instagram_manage_messages

Dakly receives direct messages sent to the shop's Instagram professional account and shows them in the same Chats inbox. Staff reply from the inbox and the AI assistant can reply with the shop's catalogue answers, as for Messenger. Custom inbox: yes; Dakly does not delete messages. To test, send a direct message to the test Instagram account from any Instagram account, open Chats, then read and reply. Unsent messages: when a customer unsends a message, Dakly clears its text in the chat, shows it as removed, and does not use it for AI answers. Human Agent: staff can reply within 7 days after the customer's last message, by hand only.

### instagram_content_publish

Shops publish approved photo posts and a first comment to their linked Instagram account from Social. Dakly creates the media container, waits for it to finish and publishes it, then shows the permalink in My posts.

### whatsapp_business_management

A shop owner connects their own WhatsApp number to Dakly with Meta's Embedded Signup from Integrations. Dakly trades the sign-up code for the shop's business token, lists the numbers on the shop's WhatsApp Business Account to check that the number the browser reports really belongs to it, subscribes Dakly's app to that account so messages reach the webhook, and registers the number for the Cloud API. A shop that keeps its number on the WhatsApp Business app can choose that number instead (coexistence), so the app and Dakly share it. Dakly then shows the number's name, display number, quality rating and daily limit. The shop also creates and submits message templates from the template manager (name, language, category, body with example values, buttons), reads their approval status and Meta's rejection reason, and fixes a rejected one. Dakly keeps the status current from Meta's template status and quality webhook updates and from a sync every 6 hours, and holds a campaign that uses a template Meta has rejected or paused. Dakly only touches the business account the owner selected in the Meta pop-up. The owner can disconnect the number at any time, which clears the saved token.

### whatsapp_business_messaging

Customers message a shop's WhatsApp number and the messages, pictures, voice notes and files show in Chats beside Messenger and Instagram. Staff reply from the inbox, and an AI assistant the owner turns on answers questions about products, price, stock and delivery from the shop's own catalogue, in text only. Dakly sends free text only within 24 hours of the customer's last message. When the AI cannot answer, it hands the chat to a person and tells the customer. After 24 hours, staff restart the chat by picking an approved utility template and filling its variables; the customer's answer opens a new 24-hour window. Shops that keep the number on the WhatsApp Business app also see the owner's replies from that app in the chat, and the AI steps back when the owner replies. Shops send approved templates to customers who agreed to hear from them, from a campaign (with an optional header image) and from automation steps such as an order confirmation, and Dakly skips anyone who has withdrawn. A customer who sends only "stop" is unsubscribed at once and told so in one line; "start" subscribes them again. Dakly reads delivery and read receipts to show the state of each reply. To test, send a WhatsApp message to the review number, open Chats, read it and reply; the reply arrives in the WhatsApp app.

## Screencast scripts

Make these recordings: A (login and connect), B (messages), C (comments), D (publishing), E (WhatsApp management), F (WhatsApp messaging). Reuse A and B for all Facebook and Instagram messaging permissions, and name the permissions in the video title or a caption. E and F are one video for each WhatsApp permission and are not combined. Start every recording from a signed-out browser.

### Recording A: login and permission grant

Covers `business_management`, `pages_show_list`, `pages_manage_metadata`, `instagram_basic`, `pages_read_engagement`.

1. Open the Dakly sign-in URL. Show the URL bar. Sign in as the test Owner.
2. Open Integrations.
3. On the Messenger card press Connect. Show the Facebook window opening.
4. In the Facebook dialog, show the full list of permissions and the Page and Instagram choices, then continue as the Page admin. Pause 3 seconds on the screen that grants business assets.
5. Back in Dakly, show the list of Pages. Tick "Dakly Review Shop" and its Instagram account. Press Connect.
6. Show the cards now listing the Page and the Instagram account as connected.
7. Press Disconnect on the Instagram card, show the confirmation, cancel it. This shows the owner controls the connection.

### Recording B: messages

Covers `pages_messaging`, `instagram_manage_messages`, Human Agent.

1. On a phone or second window, send "Panjabi ta ase?" to the Page from a Facebook account. Show the message leaving the sender's view.
2. In Dakly open Chats. Show the new chat within seconds, with the customer's name.
3. Open the chat. Show the message, the customer panel and the reply box.
4. Type a reply by hand and send it. Switch to the Messenger view and show the reply.
5. Turn on AI auto-reply under AI Agent and Go live. Send "dam koto?" from the customer view. Show the AI reply arrive in Messenger within 30 seconds, with a price from the catalogue.
6. Send "ami manager er sathe kotha bolbo". Show the chat handed over with the reason, and the customer told that a person will reply.
7. Repeat steps 1 to 4 on Instagram with a direct message to the linked account.
8. Unsent message: send a message from Instagram, then unsend it. Show Dakly's chat after: the message is cleared and marked removed.
9. Human Agent: run the seed script again, then open the seeded chat whose last customer message is three days old. Show the label for how much of the 7 days is left, write a reply by hand, send it, and show it arriving in Messenger.

### Recording C: comments

Covers `pages_manage_engagement` and the comment part of `pages_read_engagement`.

1. On the Page, comment "dam koto?" on a post from the customer account.
2. In Dakly, open the Chats comments tab. Show the comment card.
3. Write a public reply and send it. Open the Page post and show the reply posted as the Page.

### Recording D: publishing

Covers `pages_manage_posts`, `instagram_content_publish` and the Facebook insights reads.

1. Open Social, then Create post.
2. Go through the Create a Facebook post wizard: pick a product photo, write a caption, choose the Facebook Page, and publish.
3. Open My posts. Show the Published tab with the post and the result numbers.
4. Open the Facebook Page and show the live post.
5. Create another post. On the Publish step choose the Instagram account, type a first comment and publish.
6. Open My posts, then View on Instagram. Show the live post with the caption and the first comment.

### Recording E: WhatsApp management

Covers `whatsapp_business_management` only. Business verification must be complete first. The template steps use the template manager (CAMP-1, #886 and #889).

1. Open the Dakly sign-in URL, sign in as the test Owner, open Integrations.
2. On the WhatsApp card press Connect WhatsApp. Show Meta's Embedded Signup pop-up: the permission list, the choice of business account and the number. Complete it with the test number.
3. Back in Dakly, show the card with the number's name, display number, quality rating and daily limit. Open Store settings, WhatsApp, and show the same number and the Sending rules card.
4. On the WhatsApp card press Message templates. The list loads from Meta when it opens; press Refresh from Meta and show the statuses.
5. Create a template: lowercase name, language, category Utility, a body with one variable and its example, one quick-reply button. Submit it. Show it listed as In review.
6. Show a rejected template with Meta's reason in plain words, press Fix and send again, change the text and send it. Show it back as In review. Use a template Meta really rejected, or skip this step.
7. Template status webhook: submit a template, wait for Meta to decide, and show the card changing from In review to Approved (or Rejected with the reason) without pressing Refresh. Use the Meta dashboard webhook test if approval is slow, and say so in a caption.
8. Coexistence: on the Integrations page disconnect the number, press Connect WhatsApp again, choose "My WhatsApp Business app number", and show Meta's QR code step. Scan it with the phone that has the WhatsApp Business app and finish. Show the card connected again.
9. Campaign builder: open Campaigns, New campaign, choose WhatsApp. Show that the template list offers only approved marketing templates (one still In review is missing), then the variable rows and the live preview. This shows templates are used only after Meta approves them.

### Recording F: WhatsApp messaging

Covers `whatsapp_business_messaging` only.

1. From a phone with WhatsApp, send "Panjabi ta ase?" to the review number. Show the message leaving the phone.
2. In Dakly open Chats. Show the new WhatsApp chat, the message and the customer panel.
3. Type a reply by hand and send it. Switch to the phone and show it arriving in WhatsApp. Show the delivered and read ticks change in Dakly.
4. Send a photo from the phone. Show it in the chat.
5. Turn on AI auto-reply and Go live. Send "dam koto?" from the phone. Show the text reply with a catalogue price arriving on the phone.
6. Send "ami manager er sathe kotha bolbo". Show the hand-over.
7. Open a chat whose last customer message is more than 24 hours old (the seeded one). Show "Window over" and that the text box is replaced by a template picker.
8. Restart: pick an approved utility template, fill its variables, show the preview and send. Show it arriving on the phone and the Template badge in Dakly. Answer from the phone and show the composer return to free text.
9. Owner reply from the app: on a coexistence number, type a reply in the WhatsApp Business app. Show it in the Dakly chat marked as sent from the app, and show the AI not answering over it.
10. Stop and start: from the phone send "stop". Show the one-line confirmation on the phone and the customer profile showing WhatsApp withdrawn with the date. Send "start" and show consent restored. Then send "stop" again and show that a campaign to this customer skips them.
11. Automation: publish an order confirmation workflow with a WhatsApp send step and an approved template. Place a test order for the phone's number and show the template arriving on the phone with the order number filled in.
12. Campaign: create a WhatsApp campaign with an approved template that has an image header, a small audience of the test phone with consent, and the header image. Show the preview, approve it and show the message with the image arriving on the phone. Show the results page counting it as delivered.

## Pre-flight checklist

Do these before pressing Submit. Items marked "you" are in the Meta dashboard or Business Manager and only the account owner can do them.

### Business and app settings

- [ ] You: business verification of the Dakly Meta business is complete and linked in Settings > Basic > Verification. Upload the trade licence and the other documents Meta asks for.
- [ ] You: App Purpose is Clients. Category is Business and Pages (pick the closest). The app has a monitored primary contact email.
- [ ] You: app icon 1024x1024 with no Meta logos, uploaded in Settings > Basic.
- [ ] You: set Privacy Policy URL to the live `/privacy` page, Terms of Service URL to `/terms`, and User data deletion to the `/data-deletion` instructions URL (all built in #876). Open each in a private window first.
- [ ] You: Platform is Website with the sign-in URL. Domain is listed in App Domains.
- [ ] You: Facebook Login for Business configuration holds exactly the Messenger and Instagram permissions in this pack and no more. Production redirect URI `/integrations/meta` is allowed.
- [ ] You: in the Embedded Signup configuration turn on coexistence (WhatsApp Business app onboarding) so the connect dialog's second choice works. Check it with one real sign-up.
- [ ] You: add the WhatsApp product to the app. Create the Embedded Signup configuration with `whatsapp_business_management` and `whatsapp_business_messaging`, and set its id as `META_WHATSAPP_CONFIG_ID` in production. Add the Dakly web domain to the allowed domains for the JavaScript SDK and for Embedded Signup.
- [ ] You: webhook is verified at `GET /webhooks/meta`, with `META_WEBHOOK_VERIFY_TOKEN` set. Page fields subscribed: `messages`, `messaging_postbacks`, `feed`, `message_deliveries`, `message_reads`, `message_echoes`. Instagram fields: `messages`, `messaging_seen`. WhatsApp Business Account object: same callback URL and token, fields `messages`, `smb_message_echoes`, `message_template_status_update` and `message_template_quality_update`. Meta keeps one callback per object, so set it for each.
- [ ] You: `POST /webhooks/meta` is checked against `META_APP_SECRET` and answers inside 20 seconds. Test from the Meta dashboard.
- [ ] You: one successful live API call per permission within 30 days before submitting. For WhatsApp: connect the test number, receive a message, send a reply, submit a template, send one template message (restart, automation or campaign) and receive one template status webhook.
- [ ] You: the test Page is published, the test Instagram account is professional and linked, Allow Access to Messages is on, and the WhatsApp test number is connected to the review shop.
- [ ] You: run the review seed after all channels are connected, and check you can sign in with the credentials you will paste into the form, from a browser you have never used for Dakly.
- [ ] You: complete Meta's data handling questions after verification, and accept the Platform Onboarding Terms. If Meta asks for Tech Provider onboarding for Embedded Signup, finish it first.
- [ ] You: at least three approved templates on the test number: one utility without an image header (restart and automation), one marketing with an image header (campaign), one rejected (for the fix step, optional).
- [ ] Production runs with `META_CHANNEL_DRIVER=graph`, not the fake driver, and with the WhatsApp driver on.
- [ ] Recordings are 1080p, no audio, cursor enlarged, and each permission names its recording. WhatsApp has one video per permission.

## Gaps a reviewer would hit

Status as of 1 December 2026.

- **G1, open (ops):** production app is not confirmed live for other shops: `META_APP_ID`, login configuration, WhatsApp configuration and webhooks. Reviewers test the real flow.
- **G2, closed (#876):** public privacy policy and terms pages exist at `/privacy` and `/terms` and name Facebook, Instagram and WhatsApp data.
- **G3, closed (#876):** `/data-deletion` tells a person how to ask for deletion. There is no automatic callback; set the instructions URL in the Meta app. Add a signed-request callback later if Meta insists.
- **G4, closed (#879):** the review shop has a fixed owner login and no sign-up steps. Sign in from outside your own network once to confirm.
- **G5, closed (#877):** Instagram unsent messages are cleared and skipped by the AI.
- **G6, closed:** WhatsApp connect, receive, send, media, AI text replies and the template manager (list, sync, create, fix and send again) are merged (#878 to #885, #886, #889, #914). Since then #926 (staff template restart), #928 (automation send steps), #938, #943 and #944 (campaigns and header image) and #939 (template status webhook and 6 hourly sync) are merged and are covered in recordings E and F.
- **G7, closed (#643):** the Human Agent window label is merged. The task tracker still says In review; confirm the label on the live inbox before recording B step 9.
- **G8, answered in text:** Dakly has no "delete a message" action. The use-case text says so.
- **G9, open:** the Instagram comment and insights permission test calls have not been run. Run them with the Page token and add what Meta asks for to the login configuration and to the table.
- **G10, closed (#879):** the seed creates three-day-old chats for Human Agent. It supports Messenger, Instagram and WhatsApp customers; the WhatsApp one shows the 24-hour block, not Human Agent.
- **G11, closed (#933):** a message that is only a stop word withdraws consent on WhatsApp, Messenger and Instagram, with a confirmation, and `start` brings it back. Shown in recording F step 10.
- **G13, closed:** the Social post wizard Publish step lists the shop's Instagram accounts beside its Pages and has an Instagram first comment field, so `instagram_content_publish` can be recorded in D. The photo must be a JPEG, which the AI picture step makes.
- **G12, open (ops):** WhatsApp coexistence is built (#927, #937). Needs the `smb_message_echoes` webhook field and a coexistence-enabled Embedded Signup configuration in the Meta app before a real test.
- **G14, open:** the AI restart of a closed WhatsApp window (CHN-16, #934) is built, but its live eval of the six WhatsApp discount and sold-out cases is still pending. Show it only after that eval passes. Charging the WhatsApp balance for template sends (PAY-8) is not built, so costs shown in the builder are estimates.

## Manual test on a real number

Run this before recording, with one real WhatsApp number on the WhatsApp Business app (for coexistence) and a second phone as the customer. Tick each line; any failure goes into the gaps list before you submit.

### Meta dashboard first

- [ ] WhatsApp product added; webhook callback URL and verify token set on the WhatsApp Business Account object.
- [ ] Webhook fields on: `messages`, `smb_message_echoes`, `message_template_status_update`, `message_template_quality_update`.
- [ ] Embedded Signup configuration has coexistence on and both WhatsApp permissions; its id is `META_WHATSAPP_CONFIG_ID`.
- [ ] Your Facebook account has a role on the app (an unreviewed app only works for role holders).
- [ ] Practice mode is off in the test shop only when a step says so.

### Connect and receive

1. [ ] Integrations, WhatsApp, Connect, choose the Business app number, scan the QR code. The card shows name, number, quality and daily limit.
2. [ ] From the customer phone send "Panjabi ta ase?". The chat appears in Chats within seconds with the customer's name.
3. [ ] Reply from Dakly. The phone gets it; the ticks go to delivered, then read when you open it.
4. [ ] Send a photo and a voice note from the phone. Both show in the chat.

### Owner echo

5. [ ] Reply from the WhatsApp Business app on the shop phone. The reply shows in the Dakly chat as sent from the app within a minute.
6. [ ] With AI auto-reply on and the chat open, send "dam koto?" from the customer phone, then reply by hand in the app first. The AI does not answer over you and the chat is with people.

### Templates

7. [ ] Message templates, Refresh from Meta. Statuses match Meta Business Manager.
8. [ ] Create a utility template with one variable. It shows In review, then Approved without pressing Refresh (webhook). If Meta is slow, press Refresh and record that the webhook did not arrive.
9. [ ] Create a template with a bad example or a banned word. When Meta rejects it the reason shows; Fix and send again works.
10. [ ] Quality or pause change (if Meta sends one) shows on the template card.

### Restart after 24 hours

11. [ ] Open the seeded chat or a chat idle for more than 24 hours. The composer says "Window over" and shows a template picker.
12. [ ] Only approved utility templates are listed. A marketing template is not.
13. [ ] Pick one, fill the variable, send. The phone gets it; the thread shows the Template badge.
14. [ ] Reply from the phone. The composer goes back to free text.

### Stop and start

15. [ ] Send "stop" from the phone. One line of confirmation arrives; the customer profile shows WhatsApp withdrawn with a date.
16. [ ] Send "stop" again. No second confirmation.
17. [ ] Send "please stop the order". Nothing is withdrawn.
18. [ ] Build a campaign aimed at this customer. The audience count excludes them.
19. [ ] Send "start". Confirmation arrives; profile shows consent granted again.
20. [ ] Repeat steps 15 and 19 once on Messenger and once on Instagram if connected.

### Automation

21. [ ] Publish a workflow with a WhatsApp send step and an approved utility template; fill the variables (`{order_number}`, `{order_total}`).
22. [ ] Trigger it for the test customer. The template arrives with real values.
23. [ ] Pause or delete the template in Meta, trigger again. The step fails with the reason and nothing is sent.
24. [ ] Trigger it for a contact who never wrote on WhatsApp. The step is skipped as no address.

### Campaign

25. [ ] Campaigns, New campaign, WhatsApp. Pick a marketing template with an image header; the builder asks for an image link and shows it in the preview.
26. [ ] Pick a template with no image header. The image field clears.
27. [ ] Audience: the test customer with granted WhatsApp consent. Approve and send. The phone gets the template with the image.
28. [ ] The results page counts it sent and then delivered.
29. [ ] A template still In review is not offered in the campaign builder. Reject or disable the template of a scheduled campaign in Meta: the campaign stops sending (CAMP-47, once merged).

### Finish

30. [ ] Each permission has one successful call in Meta's App Review dashboard (allow up to 2 days to appear).
31. [ ] Re-run the review seed, then record E and F from the scripts above.

## Rollout order

1. Finish G1 and run the G9 test calls. Verify the business.
2. Make the six recordings.
3. Submit all permissions in one submission. If Meta splits it, messaging goes first, then publishing, then WhatsApp.

Open items for the owner are in [open questions](../product/open-questions.md) once a number is assigned: who owns the Meta business, and which legal entity name goes on the privacy policy.
