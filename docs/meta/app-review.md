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

| Permission                     | Where the code uses it                                                                                                                      | Review needed       | Demonstrable today                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------ |
| `pages_show_list`              | Lists the Pages the member manages (`/me/accounts`)                                                                                         | Yes                 | Yes                                  |
| `pages_manage_metadata`        | Subscribes the Page to webhooks (`subscribed_apps`)                                                                                         | Yes                 | Yes                                  |
| `pages_messaging`              | Sends Messenger replies, including `HUMAN_AGENT` tag sends                                                                                  | Yes                 | Yes                                  |
| `pages_read_engagement`        | Reads Page data, comments and post insights                                                                                                 | Yes                 | Yes                                  |
| `pages_manage_engagement`      | Public replies to Facebook comments                                                                                                         | Yes                 | Yes                                  |
| `pages_manage_posts`           | Publishes Facebook posts from Social                                                                                                        | Yes                 | Yes                                  |
| `instagram_basic`              | Reads the linked Instagram account, name and follower count                                                                                 | Yes                 | Yes                                  |
| `instagram_manage_messages`    | Instagram direct messages in and out                                                                                                        | Yes                 | Yes                                  |
| `instagram_content_publish`    | Publishes Instagram posts from Social                                                                                                       | Yes                 | Yes                                  |
| `business_management`          | Dependency of `pages_messaging`, `pages_show_list` and `instagram_manage_messages`; lists Pages owned by a Meta business                    | Yes                 | Yes                                  |
| `public_profile`, `email`      | Sign in with Facebook (`facebook-graph-driver.ts`)                                                                                          | No, standard access | Yes                                  |
| `whatsapp_business_management` | Embedded Signup: lists the account's numbers, subscribes the app to the business account, registers the number, reads and submits templates | Yes                 | Connect yes; template screen is #889 |
| `whatsapp_business_messaging`  | Receives WhatsApp messages and media, sends replies, reads delivery and read receipts                                                       | Yes                 | Yes                                  |

Code facts to keep the submission honest:

- Instagram comment replies and an Instagram first comment may need `instagram_manage_comments`; the code replies to Instagram comments through the `replies` edge, so confirm with a test call and add the permission to the list if Meta returns error 200 (item G9). Insights reads may need `instagram_manage_insights` and `read_insights`; the code reads like counts and follower counts, so confirm the same way (G9).
- WhatsApp has no Human Agent extension. Free text goes out only inside 24 hours of the customer's last message. The AI sends text only on WhatsApp, with no product cards.
- Dakly does not offer WhatsApp coexistence yet (`featureType` is empty in the sign-up pop-up), so owner echoes (`smb_message_echoes`) are not read and are not part of this submission.
- Dakly has no inbound "stop" handling in chats. The earlier draft of this pack said it did. It is removed from the text below (G11).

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

A shop owner connects their own WhatsApp number to Dakly with Meta's Embedded Signup from Integrations. Dakly trades the sign-up code for the shop's business token, lists the numbers on the shop's WhatsApp Business Account to check that the number the browser reports really belongs to it, subscribes Dakly's app to that account so messages reach the webhook, and registers the number for the Cloud API. Dakly then shows the number's name, display number, quality rating and daily limit. The shop also creates and submits message templates from the template manager (name, language, category, body with example values, buttons), reads their approval status and Meta's rejection reason, and fixes a rejected one. Dakly only touches the business account the owner selected in the Meta pop-up. The owner can disconnect the number at any time, which clears the saved token.

### whatsapp_business_messaging

Customers message a shop's WhatsApp number and the messages, pictures, voice notes and files show in Chats beside Messenger and Instagram. Staff reply from the inbox, and an AI assistant the owner turns on answers questions about products, price, stock and delivery from the shop's own catalogue, in text only. Dakly sends free text only within 24 hours of the customer's last message. When the AI cannot answer, it hands the chat to a person and tells the customer. Dakly reads delivery and read receipts to show the state of each reply. To test, send a WhatsApp message to the review number, open Chats, read it and reply; the reply arrives in the WhatsApp app.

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

Covers `whatsapp_business_management` only. Business verification must be complete first. The template steps need the template manager (#889).

1. Open the Dakly sign-in URL, sign in as the test Owner, open Integrations.
2. On the WhatsApp card press Connect WhatsApp. Show Meta's Embedded Signup pop-up: the permission list, the choice of business account and the number. Complete it with the test number.
3. Back in Dakly, show the card with the number's name, display number, quality rating and daily limit. Open Store settings, WhatsApp, and show the same number and the Sending rules card.
4. Open the template manager. Press Sync and show the list with statuses.
5. Create a template: lowercase name, language, category Utility, a body with one variable and its example, one quick-reply button. Submit it. Show it listed as In review.
6. Show a rejected template with Meta's reason in plain words and open Fix. Use a template Meta really rejected, or skip this step.

### Recording F: WhatsApp messaging

Covers `whatsapp_business_messaging` only.

1. From a phone with WhatsApp, send "Panjabi ta ase?" to the review number. Show the message leaving the phone.
2. In Dakly open Chats. Show the new WhatsApp chat, the message and the customer panel.
3. Type a reply by hand and send it. Switch to the phone and show it arriving in WhatsApp. Show the delivered and read ticks change in Dakly.
4. Send a photo from the phone. Show it in the chat.
5. Turn on AI auto-reply and Go live. Send "dam koto?" from the phone. Show the text reply with a catalogue price arriving on the phone.
6. Send "ami manager er sathe kotha bolbo". Show the hand-over.
7. Open a chat whose last customer message is more than 24 hours old (the seeded one). Show that free text is blocked after 24 hours with the reason shown.

## Pre-flight checklist

Do these before pressing Submit. Items marked "you" are in the Meta dashboard or Business Manager and only the account owner can do them.

### Business and app settings

- [ ] You: business verification of the Dakly Meta business is complete and linked in Settings > Basic > Verification. Upload the trade licence and the other documents Meta asks for.
- [ ] You: App Purpose is Clients. Category is Business and Pages (pick the closest). The app has a monitored primary contact email.
- [ ] You: app icon 1024x1024 with no Meta logos, uploaded in Settings > Basic.
- [ ] You: set Privacy Policy URL to the live `/privacy` page, Terms of Service URL to `/terms`, and User data deletion to the `/data-deletion` instructions URL (all built in #876). Open each in a private window first.
- [ ] You: Platform is Website with the sign-in URL. Domain is listed in App Domains.
- [ ] You: Facebook Login for Business configuration holds exactly the Messenger and Instagram permissions in this pack and no more. Production redirect URI `/integrations/meta` is allowed.
- [ ] You: add the WhatsApp product to the app. Create the Embedded Signup configuration with `whatsapp_business_management` and `whatsapp_business_messaging`, and set its id as `META_WHATSAPP_CONFIG_ID` in production. Add the Dakly web domain to the allowed domains for the JavaScript SDK and for Embedded Signup.
- [ ] You: webhook is verified at `GET /webhooks/meta`, with `META_WEBHOOK_VERIFY_TOKEN` set. Page fields subscribed: `messages`, `messaging_postbacks`, `feed`, `message_deliveries`, `message_reads`, `message_echoes`. Instagram fields: `messages`, `messaging_seen`. WhatsApp Business Account object: same callback URL and token, field `messages`. Meta keeps one callback per object, so set it for each.
- [ ] You: `POST /webhooks/meta` is checked against `META_APP_SECRET` and answers inside 20 seconds. Test from the Meta dashboard.
- [ ] You: one successful live API call per permission within 30 days before submitting. For WhatsApp: connect the test number, receive a message, send a reply, submit a template.
- [ ] You: the test Page is published, the test Instagram account is professional and linked, Allow Access to Messages is on, and the WhatsApp test number is connected to the review shop.
- [ ] You: run the review seed after all channels are connected, and check you can sign in with the credentials you will paste into the form, from a browser you have never used for Dakly.
- [ ] You: complete Meta's data handling questions after verification, and accept the Platform Onboarding Terms. If Meta asks for Tech Provider onboarding for Embedded Signup, finish it first.
- [ ] Production runs with `META_CHANNEL_DRIVER=graph`, not the fake driver, and with the WhatsApp driver on.
- [ ] Recordings are 1080p, no audio, cursor enlarged, and each permission names its recording. WhatsApp has one video per permission.

## Gaps a reviewer would hit

Status as of 1 December 2026.

- **G1, open (ops):** production app is not confirmed live for other shops: `META_APP_ID`, login configuration, WhatsApp configuration and webhooks. Reviewers test the real flow.
- **G2, closed (#876):** public privacy policy and terms pages exist at `/privacy` and `/terms` and name Facebook, Instagram and WhatsApp data.
- **G3, closed (#876):** `/data-deletion` tells a person how to ask for deletion. There is no automatic callback; set the instructions URL in the Meta app. Add a signed-request callback later if Meta insists.
- **G4, closed (#879):** the review shop has a fixed owner login and no sign-up steps. Sign in from outside your own network once to confirm.
- **G5, closed (#877):** Instagram unsent messages are cleared and skipped by the AI.
- **G6, mostly closed:** WhatsApp connect, receive, send, media and AI text replies are merged (#878 to #885, #914). The template manager screen is #889, still open with conflicts. Recording E needs it, and so does the template part of the `whatsapp_business_management` use case.
- **G7, closed (#643):** the Human Agent window label is merged. The task tracker still says In review; confirm the label on the live inbox before recording B step 9.
- **G8, answered in text:** Dakly has no "delete a message" action. The use-case text says so.
- **G9, open:** the Instagram comment and insights permission test calls have not been run. Run them with the Page token and add what Meta asks for to the login configuration and to the table.
- **G10, closed (#879):** the seed creates three-day-old chats for Human Agent. It supports Messenger, Instagram and WhatsApp customers; the WhatsApp one shows the 24-hour block, not Human Agent.
- **G11, open:** no inbound "stop" or opt-out handling in chats. The pack no longer claims it. Build it if you want to tell Meta customers can opt out of messages.
- **G13, closed:** the Social post wizard Publish step lists the shop's Instagram accounts beside its Pages and has an Instagram first comment field, so `instagram_content_publish` can be recorded in D. The photo must be a JPEG, which the AI picture step makes.
- **G12, open:** WhatsApp coexistence is off and owner echoes are unread (CHN-14). Not needed for review; do not mention coexistence in the form.

## Rollout order

1. Finish G1, merge #889 and run the G9 test calls. Verify the business.
2. Make the six recordings.
3. Submit all permissions in one submission. If Meta splits it, messaging goes first, then publishing, then WhatsApp.

Open items for the owner are in [open questions](../product/open-questions.md) once a number is assigned: who owns the Meta business, and which legal entity name goes on the privacy policy.
