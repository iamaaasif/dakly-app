# Meta App Review submission pack

Dakly serves other businesses, so every Meta permission it uses needs Advanced Access, and that needs business verification and App Review. This pack holds the text and scripts to paste into the review form. Rules checked against Meta's docs on 30 November 2026; re-read the linked pages before you submit, because Meta changes them.

Sources: [Messenger overview](https://developers.facebook.com/documentation/business-messaging/messenger-platform/overview), [Instagram messaging for other businesses](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/app-review/apps-for-other-businesses), [submission guide](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide), [WhatsApp App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review), [business verification](https://developers.facebook.com/docs/development/release/business-verification), [basic settings](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/basic-settings).

## What Meta asks for

- Advanced Access is needed because shops without a role on the app connect their own Pages. Unapproved permissions work only for people with a role on the app.
- Business verification of Dakly's Meta business comes first. It is done in Business Manager by a Business Admin, then linked in the app under Settings > Basic > Verification. Data handling questions open after it is approved.
- Each permission needs a written use case and a screen recording. One recording can cover several permissions, except WhatsApp, where every permission needs its own video.
- Each permission needs at least one successful API call in the 30 days before you submit. Calls show in the dashboard within 2 days.
- Meta tests the app itself. If a reviewer is blocked, the whole submission is rejected. A submission in draft is not reviewed.
- Limits: 3 submissions in progress at once and 15 per 30 days per developer account. Decisions usually take about a week (WhatsApp, about a day).
- Recording rules: 1080p or better, monitor width 1440 or less, only the app window, no audio, enlarged cursor, English UI (Dakly's UI is English for staff screens; add captions for any Bangla customer text).
- Do not switch the app to Live until it is approved.
- Set App Purpose to Clients. Set Platform to Website with the URL where shops sign in.

## Permissions Dakly uses

Found in `packages/providers/src/channel/meta/`, `packages/providers/src/social/meta/`, `packages/providers/src/facebook/` and [feature 02](../features/02-channel-connections.md). Graph version is v27.0. Messenger and Instagram connect through Facebook Login for Business with one configuration (`META_LOGIN_CONFIG_ID`).

| Permission                     | Where the code uses it                                                                                                   | Review needed       | Demonstrable today     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------- | ---------------------- |
| `pages_show_list`              | Lists the Pages the member manages (`/me/accounts`)                                                                      | Yes                 | Yes                    |
| `pages_manage_metadata`        | Subscribes the Page to webhooks (`subscribed_apps`)                                                                      | Yes                 | Yes                    |
| `pages_messaging`              | Sends Messenger replies, including `HUMAN_AGENT` tag sends                                                               | Yes                 | Yes                    |
| `pages_read_engagement`        | Reads Page data, comments and post insights                                                                              | Yes                 | Yes                    |
| `pages_manage_engagement`      | Public replies to Facebook comments                                                                                      | Yes                 | Yes                    |
| `pages_manage_posts`           | Publishes Facebook posts from Social                                                                                     | Yes                 | Yes                    |
| `instagram_basic`              | Reads the linked Instagram account, name and follower count                                                              | Yes                 | Yes                    |
| `instagram_manage_messages`    | Instagram direct messages in and out                                                                                     | Yes                 | Yes                    |
| `instagram_content_publish`    | Publishes Instagram posts from Social                                                                                    | Yes                 | Yes                    |
| `business_management`          | Dependency of `pages_messaging`, `pages_show_list` and `instagram_manage_messages`; lists Pages owned by a Meta business | Yes                 | Yes                    |
| `public_profile`, `email`      | Sign in with Facebook (`facebook-graph-driver.ts`)                                                                       | No, standard access | Yes                    |
| `whatsapp_business_management` | Embedded Signup, templates                                                                                               | Yes                 | No: CHN-3 is not built |
| `whatsapp_business_messaging`  | WhatsApp send and receive                                                                                                | Yes                 | No: CHN-3 is not built |

Two code facts to keep the submission honest. Instagram comment replies and an Instagram first comment may need `instagram_manage_comments`; the code replies to Instagram comments through the `replies` edge, so confirm with a test call and add the permission to the list if Meta returns error 200 (item G9). Insights reads may need `instagram_manage_insights` and `read_insights`; the code reads like counts and follower counts, so confirm the same way (G9).

Ask for the smallest set. Submit messaging first (G1 to G4 closed), then publishing. Do not request WhatsApp until Embedded Signup exists.

## Test setup reviewers need

Meta reviewers use their own Facebook accounts and do not get roles on the app. Do not give them personal Facebook or Instagram logins or Meta test users.

1. Create one Dakly test shop with an Owner account. Give the reviewer the sign-in URL, the email and the password in the Test credentials box. Use "I don't use Facebook Login for Business to log into my website" for the credentials question, since Dakly signs in with email too.
2. Create a test Facebook Page named "Dakly Review Shop". Publish it (Meta requires a published Page). Give the Page at least one product-style post.
3. Link a test Instagram professional account to that Page. Turn on Allow Access to Messages under Connected Tools in the Instagram message controls.
4. Add 3 products with photos, prices and stock in the test shop so the AI has something to answer from.
5. Keep the shop in practice mode off for the recording of replies, or send the word `test` from the reviewer's account. Dakly's replies go only to test messages until Go live is pressed.
6. Keep a webhook that returns 200 inside 20 seconds. The Dakly webhook queues the work and answers at once.
7. The reviewer connects their own Page through the real login flow, so the shop must be able to connect a Page it does not own. Tell the reviewer in the instructions that they can message the "Dakly Review Shop" Page from any Facebook account to test replies.
8. Never commit credentials. Paste them into the form only.

## Use-case text

Paste each block into the matching permission box. Edit the shop name if it changes.

### Shared opening, put first in every box

Dakly is a customer messaging and order tool for online shops in Bangladesh. A shop owner signs in to Dakly, connects their own Facebook Page and Instagram account through Facebook Login for Business, and then reads and answers customer messages from one inbox. Dakly serves many shops, so each shop grants access to its own Pages only.

### business_management

Dakly asks for this permission because Meta lists it as a dependency of `pages_messaging`, `pages_show_list` and `instagram_manage_messages`. Many shop owners manage their Page through a Meta business account, and this permission lets Dakly list those Pages. The login screen tells the owner to grant permission to manage business assets. Dakly uses it only to list the Pages and linked Instagram accounts the owner chooses to connect. It does not read ads, other businesses or any asset the owner did not select.

### pages_show_list

After login, Dakly shows the list of Pages the owner manages so the owner can tick the Pages to connect. Dakly stores only the Pages the owner selects and discards the rest of the list when the owner finishes.

### pages_manage_metadata

When the owner connects a Page, Dakly subscribes the Page to its webhook for `messages`, `messaging_postbacks`, `feed`, `message_deliveries`, `message_reads` and `message_echoes`. Without this, Dakly cannot receive the customers' messages. When the owner disconnects a Page, Dakly removes the subscription.

### pages_messaging

Dakly receives messages sent to a shop's Page and shows them in the Chats inbox. The shop's staff reply from the inbox, and an AI assistant the owner turns on drafts and sends answers about products, price, stock and delivery, using only the shop's own catalogue and knowledge. Dakly replies inside the 24-hour window. Customers can say stop at any time and Dakly stops messaging them. When the AI cannot answer, it hands the chat to a person and tells the customer. Custom inbox: yes. To test, send a message to the "Dakly Review Shop" Page, open Chats, and read, reply and see the reply arrive in Messenger.

### pages_messaging, Human Agent (if requested)

Shop staff are often away from the inbox for more than a day, for example on weekends and festival holidays. They need up to 7 days to reply to a customer's order question by hand. Dakly sends a reply with the `HUMAN_AGENT` tag only when a staff member writes it by hand, after the 24-hour window has closed. Dakly shows staff how many days are left and blocks the send after 7 days. The AI never uses the tag.

### pages_read_engagement

Dakly reads the Page's posts and comments so the shop can see and answer comments in the inbox, and reads reaction and comment counts and follower counts to show post results in Social and Analytics. Dakly stores only the numbers and the comment text needed to show the thread.

### pages_manage_engagement

When a customer comments on a Page post, the comment shows in Chats. A staff member writes a public reply from the inbox and Dakly posts it as the Page. Dakly does not delete or hide comments.

### pages_manage_posts

Shops write or schedule posts in Dakly's Social screen, approve them, and Dakly publishes them to the shop's own Facebook Page at the chosen time. Dakly publishes only content the shop approved.

### instagram_basic

Dakly reads the linked Instagram professional account's id, username and follower count so the shop can pick the account to connect, and so Chats can show the sender's name and username next to Instagram messages.

### instagram_manage_messages

Dakly receives direct messages sent to the shop's Instagram professional account and shows them in the same Chats inbox. Staff reply from the inbox and the AI assistant can reply with the shop's catalogue answers, as for Messenger. Custom inbox: yes. To test, send a direct message to the test Instagram account from any Instagram account, open Chats, then read and reply. Unsent messages: when a customer unsends a message, Dakly marks it as removed in the chat and does not use it for AI answers (see gap G5). Human Agent: staff can reply within 7 days after the customer's last message, by hand only.

### instagram_content_publish

Shops publish approved photo posts and a first comment to their linked Instagram account from Social. Dakly creates the media container, waits for it to finish and publishes it, then shows the permalink in My posts.

## Screencast scripts

Make four recordings: A (login and connect), B (messages), C (comments), D (publishing). Reuse A and B for all messaging permissions, and name the permissions in the video title or a caption. Start every recording from a signed-out browser.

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
8. Unsent message: send a message from Instagram, then unsend it. Show Dakly's chat after (G5 must be closed first).
9. Human Agent: open an old chat whose last customer message is more than 24 hours old (use a seeded test chat). Show the "days left" label, write a reply by hand, send it, and show it arriving in Messenger.
10. Show the customer typing "stop" and Dakly sending nothing more to them.

### Recording C: comments

Covers `pages_manage_engagement` and the comment part of `pages_read_engagement`.

1. On the Page, comment "dam koto?" on a post from the customer account.
2. In Dakly, open the Chats comments tab. Show the comment card.
3. Write a public reply and send it. Open the Page post and show the reply posted as the Page.

### Recording D: publishing

Covers `pages_manage_posts`, `instagram_content_publish` and the insights reads.

1. Open Social, then Create post.
2. Pick a product photo, write a caption, tick the Facebook Page and the Instagram account, and choose Post now.
3. Open My posts. Show the Published tab with both posts and the result numbers.
4. Open the Facebook Page and the Instagram profile and show the live posts.
5. Add a first comment on the Instagram post from Dakly and show it.

### WhatsApp recordings (later)

Two separate videos once CHN-3 ships. For `whatsapp_business_management`: Embedded Signup in Dakly, then creating a message template in the template manager. For `whatsapp_business_messaging`: send a message from Dakly and show it arriving in the WhatsApp app on a phone. Do not combine them. Business verification must be complete first.

## Pre-flight checklist

Do these before pressing Submit. "Dakly" items need code and are listed as gaps below.

### Business and app settings

- [ ] Business verification of the Dakly Meta business is complete and linked in Settings > Basic > Verification. Upload the trade licence and the other documents Meta asks for.
- [ ] App Purpose is Clients. Category is Business and Pages (pick the closest). The app has a monitored primary contact email.
- [ ] App icon 1024x1024 with no Meta logos, uploaded in Settings > Basic.
- [ ] Privacy policy URL is live on a public page and set in Settings > Basic. It must say what Dakly reads from Facebook and Instagram, who sees it, how long it is kept, and how a person asks for deletion (G2).
- [ ] Terms of service URL is live and set in Settings > Basic (G2).
- [ ] User data deletion URL or callback is set in Settings > Basic (G3).
- [ ] Platform is Website with the sign-in URL. Domain is listed in App Domains.
- [ ] Facebook Login for Business configuration holds exactly the permissions in this pack and no more. Production redirect URI `/integrations/meta` is allowed.
- [ ] Webhook is verified at `GET /webhooks/meta`, with `META_WEBHOOK_VERIFY_TOKEN` set. Page fields subscribed: `messages`, `messaging_postbacks`, `feed`, `message_deliveries`, `message_reads`, `message_echoes`. Instagram fields: `messages`, `messaging_seen`.
- [ ] `POST /webhooks/meta` is checked against `META_APP_SECRET` and answers inside 20 seconds. Test from the Meta dashboard.
- [ ] One successful live API call per permission within 30 days before submitting.
- [ ] The test Page is published, the test Instagram account is professional and linked, and Allow Access to Messages is on.
- [ ] The test shop has products, a working AI and a reviewer login. A reviewer can reach every screen in the scripts without a role on the app.
- [ ] Production runs with `META_CHANNEL_DRIVER=graph`, not the fake driver.
- [ ] Recordings are 1080p, no audio, cursor enlarged, and each permission names its recording.
- [ ] Platform Onboarding Terms accepted.

## Gaps a reviewer would hit

Each gap needs code or content outside this PR. They are not built here.

| Id  | Gap                                                                                                                                                                                | Why it matters                                                              | Needs                                                                                                                                                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | Production app is not live for other shops: no confirmed production `META_APP_ID`, login configuration and webhook.                                                                | Reviewers test the real flow.                                               | Ops setup, not code.                                                                                                                                                                                                                                                                      |
| G2  | Public privacy policy and terms pages. The sign-up form links to `termsUrl` and `privacyUrl` from config, and I found no page in `apps/web` that serves them.                      | Meta requires a working privacy policy URL, and terms for the review.       | Write the pages, set `legal` config, set both URLs in the Meta app. Content must name Facebook and Instagram data.                                                                                                                                                                        |
| G3  | Meta data deletion callback. Dakly has `POST /data-requests` for shops but no endpoint that Meta calls when a person removes the app, and no deauthorize callback.                 | Meta needs a deletion URL or callback. Without one the setting stays empty. | Either a public instructions page that tells a person how to ask for deletion, or a signed-request callback that finds the contact by Page-scoped id, queues the erase, and returns a status URL and confirmation code. Check Meta's data-deletion-callback page for the response format. |
| G4  | Reviewer access to a shop without a role on the app. Sign-up may need invites, a bot check or a phone step that a reviewer cannot pass.                                            | A blocked reviewer rejects the whole submission.                            | A review shop with a fixed login, and confirm sign-in works from Meta's review network.                                                                                                                                                                                                   |
| G5  | Instagram unsent messages. Meta asks how unsent messages are handled. I found no handler for the unsend event.                                                                     | The review form asks and the recording step 8 needs it.                     | Parse the unsend event, mark the message removed, skip it in AI history. If it is not built, answer "Dakly does not act on unsent messages" and drop step 8 only if Meta allows.                                                                                                          |
| G6  | WhatsApp: Embedded Signup, template manager and webhook are not built (CHN-3, CAMP-1 are blocked).                                                                                 | Both WhatsApp permissions need videos of real flows.                        | Build CHN-3 and CAMP-1 first. Submit WhatsApp as a second review.                                                                                                                                                                                                                         |
| G7  | The expiry banner on Chats and Social and the Messenger reply window label are partial (see the Left out note in feature 02; CHAT-15 is in review).                                | Human Agent needs a visible 7-day label for the recording.                  | Finish CHAT-15.                                                                                                                                                                                                                                                                           |
| G8  | Instagram messaging needs a real inbox view where staff read, reply and see deletion. Dakly has no "delete a message" action in Chats.                                             | Meta asks, for a custom inbox, how to read, reply to and delete messages.   | Either add the action or answer that Dakly does not delete and explain it.                                                                                                                                                                                                                |
| G9  | Comment and insight permissions may be incomplete: Instagram comment replies and insights may need `instagram_manage_comments` and `instagram_manage_insights` or `read_insights`. | A missing permission fails at review or in production with error 200.       | Run test calls with the Page token. Add what Meta asks for to the login configuration and to this table.                                                                                                                                                                                  |
| G10 | Seeded old chat for Human Agent recording, and a reviewer-friendly practice mode.                                                                                                  | Recording B step 9 needs a chat with a customer message over 24 hours old.  | A seed script or a test shop fixture.                                                                                                                                                                                                                                                     |

## Rollout order

1. Finish G1 to G4. Verify the business.
2. Submit messaging: `business_management`, `pages_show_list`, `pages_manage_metadata`, `pages_messaging`, `pages_read_engagement`, `instagram_basic`, `instagram_manage_messages`, with Human Agent if G7 is done.
3. Submit comments and publishing: `pages_manage_engagement`, `pages_manage_posts`, `instagram_content_publish`, plus G9 permissions.
4. Submit WhatsApp after CHN-3 and CAMP-1.

Open items for the owner are in [open questions](../product/open-questions.md) once a number is assigned: who owns the Meta business, and which legal entity name goes on the privacy policy.
