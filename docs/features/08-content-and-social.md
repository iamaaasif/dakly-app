# Content Studio and Social Auto Post

|           |                                                                                  |
| --------- | -------------------------------------------------------------------------------- |
| Release   | 1                                                                                |
| Status    | In progress                                                                      |
| Extension | Core (Content Studio), Social Auto Post                                          |
| Code      | `packages/core/src/{content,social}/`, `apps/web/src/features/{content,social}/` |
| Tasks     | SOC-1 to SOC-6                                                                   |

## Purpose

Writes Facebook and Instagram posts in the shop's voice and publishes them on a schedule, so a small shop posts every day without a social media person.

## Decisions that change the PRD

The product requirements below are the PRD text from 12 November 2026. Where a later decision changed it, the decision wins:

- D7: every AI-written post needs a person to approve it before it is published.
- D4: Instagram stays in Social posting and Chats; Instagram DM campaigns are release 2.

## Product requirements

### What it is for

Shop owners know they should post every few days and write good Bangla captions, but don't have time. Content Studio writes posts, messages and product descriptions in the shop's own voice; Social Auto Post schedules them to Facebook Pages and Instagram at the times followers are online. Release 1 (Content Studio in core; Social Auto Post is an extension). TikTok stays "Coming soon".

### User stories

- As an owner, I want 3 caption options in Bangla, Banglish or English in my shop's voice, so I just pick one.
- As an owner, I want Dakly to post at the best time automatically, so I don't need to remember.
- As an owner, I want one calendar of everything scheduled, published or failed, and to drag a post to another day.
- As an owner, I want to see which posts got reach, comments and orders.

### Screens

| Screen            | Elements                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI Content Studio | AI credits left and reset date; tabs Create, Library, Brand profile. Create: (1) What do you want to write? Facebook post, Instagram caption, WhatsApp message, SMS, Product description (Email subject lines hidden until Email ships); (2) What's it about? New arrival, Sale or offer, Festival greeting (Eid ul-Fitr, Eid ul-Adha, Durga Puja, Pohela Boishakh, Victory Day, Winter sale), Back in stock, Thank you, Behind the scenes; product (optional); anything else Dakly should know; (3) How should it sound? Language (Bangla, English, Banglish), length (Short, Medium, Long), tone (Friendly, Festive, Urgent, Premium, Playful), add my hashtags, end with how to order, use my Brand Profile; Write 3 options ("Uses 3 AI credits"). Results: 3 cards with Copy, Edit, Save to library, Use in post, Use in campaign. Idea chips to start.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Brand profile     | Shop name, what you sell, who you sell to, voice (chips), words to use, words to avoid, default language, call to action in Bangla and English, hashtags, website or link.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Library           | Saved pieces with type, language, date; search; reuse.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Social hub        | Connected channels (Facebook Pages and Instagram accounts with followers and status Connected, Access expired with Reconnect; TikTok Coming soon with Notify me); Connect account; Drafts (private to creator until scheduled) with Edit, Duplicate, Delete; Posting schedule; Create post; banner when an account needs reconnecting.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Create post       | A four-step wizard inside the app shell, titled Create a Facebook post, with a back button, Save draft, the step button and a live preview beside every step (Facebook, plus an Instagram card when an Instagram account is ticked). Step 1 Post Type: type (Winter Sale, Eid Offer, Flash Sale, New Arrival, Back in Stock, Announcement), How much off? chips (10, 15, 20, 25, 30 percent, only for the sale types), an optional product, language (Bangla, English, Banglish) and a short description of up to 300 characters. Step 2 Content writes one post from the step 1 answers (1 credit), with the chosen offer as the only discount, and shows it in an editable box with its character count. Ask Dakly AI to change it takes a typed instruction in any language and replaces the text; Regenerate writes a new post from step 1. Dakly AI text saves the draft as AI-written even when the owner types over it. Step 3 Picture, Make the picture: four style tiles (Clean, Bold, Sale, Festive) drawn from the step 1 product by `POST /post-pictures`, a My own photo Upload tile, and the Ask Dakly AI to change it box with Regenerate. Clean is drawn when the owner arrives; the other styles are drawn when chosen, because each picture costs AI credits, and a change by prompt makes the other styles draw again. With no product in step 1 only the upload is offered. The picture chosen is the post's one photo and shows in the live preview. An Instagram post with no picture is stopped on the Publish step with Instagram needs a picture. Step 4 Publish: Post to (each connected Facebook Page and Instagram account; the design shows Pages only, so an Instagram account uses the same card), an optional Instagram first comment field once an Instagram account is ticked, When? with Post now or Choose a time (date and time), and a Post now or Schedule post button. A Your post is on its way or Your post is scheduled screen follows, with View in calendar and Create another post. The step 1 answers are saved with the draft as its brief. Edit on a draft (Draft tab or Social hub) opens the wizard on step 1 with the draft's brief, caption and picture, titled Edit draft because the design has no edit frame: Save draft and Post now or Schedule post update the same draft. The product list shows the first 50 products; a search picker is needed for larger catalogs. |
| Posting schedule  | Weekly time slots per day (default from follower activity, for example Sat 12:30 and 20:30, Fri 11:00 and 20:30); Use recommended times; add or remove slots; time zone note.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| My posts          | Tabs Calendar, Published and Draft, each with a count (the Draft tab lists your own unscheduled drafts, with Duplicate and Delete). Published has a count line, an account filter and a sort. With no channel connected the page shows Connect your channel. The colour legend and the Dhaka time note sit under the calendar. Calendar: Month, Week, List; filter by account; colour legend Scheduled, Needs attention, Published, Failed; drag a scheduled post to another day; click opens the post. Published: sort by newest, most reach, most reactions; each with reach, reactions, comments, link taps and orders. Built so far: the Calendar and Published tabs; the details dialog says why a target needs attention (the Calendar count is upcoming posts); weeks start on Saturday; phones open on List; a post with a blocked account shows as Needs attention. A scheduled post moves to another day by dragging it, keeping its time, or from its details with a Move to date and time; the move follows the schedule rules (future time, one post per account per time). A published target stores its address from Meta (`post_targets.permalink`, read on the first results pull) and the Published tab and the post details show View on Facebook or View on Instagram, opening it in a new tab. Orders per post (Q17) follow. The tabs read Published, Drafts, Calendar; Published is a table with search, account filter, sort, column picker (kept in the address), row checkboxes, 12 rows a page and a row menu (the Shares column stays empty until Meta share counts are stored); with no posts or drafts the page shows No Social Post Created Yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### How it works

**Writing**

The language model receives: the format and its limits, the topic, product facts (name, price, sizes, description) from Products, the brand profile, the language and tone, and rules (no emoji unless the brand allows, a clear call to action, 2–3 hashtags at the end, no invented prices or discounts). It returns exactly 3 options. Banglish means natural mixed Bangla script and English words as Bangladeshi shoppers write on Facebook. Each generation uses 3 AI credits; editing tools (shorten, friendlier, translate, hashtags) use 1. Revise takes the current text and a short instruction in any language (for example "make it shorter" or "add the price") and returns the whole post, for 1 credit. With a saved product attached, a price must equal the product price (or that price less the owner's chosen discount percent) and stock claims are refused; a discount is allowed only at the percent the owner chose. With no product, the result may use only numbers the owner wrote in the text or the instruction. The same applies to a post written from the wizard's step 1 with no saved product: numbers come only from the topic, the brand call to action and the chosen offer; a discount word is allowed only when an offer was chosen or the owner wrote one, and any percent stated must be the chosen one. The wizard asks for one option (1 credit) instead of three.

**Scheduling and publishing**

1. Add to queue picks the next free slot in the posting schedule that is at least 15 minutes ahead.
2. At publish time Dakly calls the Facebook Pages API or the Instagram content publishing API with media and caption (and first comment, link).
3. On success the post becomes Published and stores the post ID; reach, reactions, comments and link taps are pulled every 6 hours for 7 days, then daily for 30 days.
4. A failed destination shows the reason, and the owner gets a Fix now notification. After a confirmed publishing failure, an editor can open a private retry draft for that connected destination, review it and choose when to publish. Other destinations stay on the original post. If publishing may have succeeded, check the account before posting again. [Phone](../design/evidence/rev-6/my-posts-retry-draft-360.png) and [desktop](../design/evidence/rev-6/my-posts-retry-draft-1440.png).

   Reopening the retry for the same destination and editor returns their existing draft. If the retry has since moved out of Drafts, the details explain to check it in My posts. [Phone](../design/evidence/rev-6/my-posts-retry-already-scheduled-360.png) and [desktop](../design/evidence/rev-6/my-posts-retry-already-scheduled-1440.png).

5. Needs attention = scheduled within 24 hours but something will block it (expired access, missing media for Instagram).

**Recommended times**

From Page insights (when followers are online, last 30 days) and the store's order times. New Pages with no data use a default schedule (12:30 and 20:30 daily, Dhaka time) until 30 days of data exist.

**Orders from posts**

Q17 gives a post seven days to receive order credit. A visit to a Dakly-tracked redirect counts when the link records the buyer and the same shop's post, and the visit follows publication. The latest eligible touch competes with campaign and workflow touches. My posts shows one order count per published post across all accounts, excluding cancelled orders. The count is unavailable until a matching credit is recorded.

Staff private replies on a published post wrap web links in Dakly redirects when the commenter is a known contact. The redirect identifies the contact and the post for order attribution. The publisher still uses public links, which cannot identify a buyer.

An explicit Messenger or Instagram quote of a private comment reply can also earn the post order credit. Dakly matches the quoted provider message ID to the private reply receipt on the same shop, channel connection and recipient. The first confirmed customer response to each private reply is a post touch. Ordinary replies without a quoted message ID stay unattributed.

### Business rules

| ID      | Rule                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| SOC-R1  | Instagram posts need at least 1 photo, caption up to 2,200 characters and up to 30 hashtags. Stories need 1 photo.                          |
| SOC-R2  | A scheduled time must be in the future (store time zone).                                                                                   |
| SOC-R3  | Warn 7 days before Meta access expires and again on expiry; scheduled posts for that account show Needs attention.                          |
| SOC-R4  | Drafts are visible only to their creator until scheduled; Owners and Admins can see all drafts in a "Team drafts" filter.                   |
| SOC-R5  | Deleting a published post in Dakly does not delete it from Facebook or Instagram (stated in the confirm dialog).                            |
| CONT-R1 | AI writing never invents prices, discounts, codes or claims ("best in Bangladesh", "guaranteed"); words in "words to avoid" are never used. |
| CONT-R2 | When AI credits are 0, Write is disabled with the reset date and a top-up option.                                                           |

### States and edge cases

- No Page connected: Social hub shows Connect your Facebook Page as the only action.
- Photo too large or wrong ratio for Instagram: auto-crop preview with "Adjust".
- Two posts in the same slot: second moves to the next free slot with a toast.
- AI service slow: after 20 seconds show the fallback "Try again"; never post an empty caption.

### Permissions

View Social posts: see calendar and results. Edit: create, schedule, publish, connect accounts (connecting needs Owner or Admin because it uses their Facebook login).

### Events

post.scheduled, post.published, post.failed, post.metrics\_updated, account.token\_expiring, content.generated.

### Acceptance criteria

- Given the schedule has Fri 20:30 free, when the owner adds a post to the queue on Friday at 18:00, then it is scheduled for Fri 20:30.
- Given Instagram access expired, when a post for Facebook + Instagram is due, then Facebook publishes, Instagram is marked Failed with "Access expired", and a Fix now notification appears.
- Given the brand profile avoids "cheap", when 3 options are generated, then none contains "cheap".
- Given a published post, after 6 hours its reach and reactions appear in Published.

### Beyond the prototype

The prototype's posts, captions and best-time charts are samples. Nabik's Social Studio, Buffer and Later show the useful additions.

| Addition                                                                                                                                 | Why                                                            | Release |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------- |
| Weekly content plan: AI proposes 3–7 posts for the week from new products, stock, offers and festivals; the owner approves all in one go | Owners want a plan, not a blank editor (Nabik)                 | 1       |
| Bangladesh festival and sale calendar (Pohela Boishakh, Eid, Puja, Victory Day, 11.11, winter season) feeding suggestions                | Most sales spikes are seasonal                                 | 1       |
| Product photo tools: remove background, add price tag and logo, square and story sizes                                                   | Most sellers shoot on a phone                                  | 1       |
| AI images only for backgrounds and banners, never to change how a product looks                                                          | Misleading product images cause returns and Meta policy issues | 1       |
| Idea board and saved drafts shared by the team                                                                                           | Collaboration                                                  | 1       |
| Post results from Meta (reach, reactions, comments, link taps, chats started, orders) per post                                           | Ties posts to sales                                            | 1       |
| Meta catalog sync from Products, so posts and ads can tag products                                                                       | Shops tagging products sell more on Instagram                  | 2       |

**Do not copy from the prototype:** sample captions, follower counts, best-time values and post results. Best times are computed from the Page's own insights.

## Prototype screens

Captured from the prototype on 13 Nov 2026 by opening each button, tab and dialog. Layout only: the numbers, names and some flows are sample data (see the next section).

**Create post**

![Create post](../design/screenshots/content-and-social/create-post.webp)

**Connect account**

![Connect account](../design/screenshots/content-and-social/connect-account.webp)

**Posting schedule**

![Posting schedule](../design/screenshots/content-and-social/posting-schedule.webp)

**Edit a post**

![Edit a post](../design/screenshots/content-and-social/edit.webp)

**My posts: create post**

![My posts: create post](../design/screenshots/content-and-social/create-post.webp)

**My posts: list view**

![My posts: list view](../design/screenshots/content-and-social/list.webp)

**My posts: week view**

![My posts: week view](../design/screenshots/content-and-social/week.webp)

## Where the prototype is wrong or missing

The prototype is a concept with sample data. Build from this doc, not from the prototype, where they differ.

### Design review: Social hub and My posts

The My posts browser test uses a future month with the design's weekday layout so the live test worker does not expire its scheduled posts.

The post composer and scheduling are well thought out. But the design can't decide whether Instagram is supported: it shows a connected Instagram account with scheduled posts, while the connect and compose screens say Instagram is "Coming soon". The team needs to settle that before build.

| Feature            | What the design shows                                                                                                                                                                                                                                                                                   | Gaps and questions for build                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Connected channels | 2 Facebook Pages and 1 Instagram account with follower counts; Instagram "Access expired" with Reconnect; TikTok "Coming soon" with Notify me                                                                                                                                                           | Meta tokens expire. Decide how early to warn (the design warns only after expiry).                                                                                                               |
| Connect account    | Choose Facebook Page or Instagram business account (Instagram marked "Coming soon")                                                                                                                                                                                                                     | Contradicts the connected @urbantrend.bd account and the Instagram filter on the calendar.                                                                                                       |
| Create post        | Post or Story, AI captions (topic, tone: Friendly/Festive/Urgent/Premium, language: English/Bangla/Banglish), caption tools (shorten, friendlier, translate to Bangla, hashtags), up to 10 photos from upload or from products, Facebook link, Instagram first comment, live Facebook/Instagram preview | "Post to" only offers Facebook, Instagram marked "Coming soon". "From products" needs the store product sync. Instagram Stories need the Instagram API, so Story may be Facebook-only at launch. |
| When to post       | Auto-schedule at the next open slot (recommended), pick a time, or publish now                                                                                                                                                                                                                          | The suggested slots (Fri, Nov 6) are in the past compared with the prototype's own date (Sat, Nov 7).                                                                                            |
| Posting schedule   | 9 weekly time slots, "Use recommended times" based on when followers were online in the last 30 days                                                                                                                                                                                                    | Needs Page insights permission from Meta. New Pages have no data, so define a default schedule.                                                                                                  |
| Drafts             | 3 drafts, only visible to the creator until scheduled; Edit, Duplicate, Delete with confirm                                                                                                                                                                                                             | Should team members (Marketer role) see each other's drafts?                                                                                                                                     |
| My posts calendar  | Month/Week/List views, filter by account, colour legend (Scheduled, Needs attention, Published, Failed), drag to reschedule, Bangla and English posts                                                                                                                                                   | Good. Failed and "needs attention" posts need a retry flow.                                                                                                                                      |
| Published posts    | Tab with 4 published posts                                                                                                                                                                                                                                                                              | Post results (reach, clicks, orders) feed Analytics; define which Meta metrics are pulled and how often.                                                                                         |

## Engineering

### Posts and targets

The posts API saves, reads, edits and deletes drafts. Each target names a connected
Facebook Page or Instagram account in the store. Drafts belong to their creator.
Owners and Admins can read team drafts. Editing an AI-written draft keeps its
approval requirement. Reusing a create key returns the creator's saved draft.
A draft also keeps its brief: the post type, discount, product, language and short
description from the first wizard step, so it reopens as it was left.
Duplicating a post you can read, even a scheduled or published one, creates a new
private draft of yours with the same caption, photos, link, first comment and
accounts with their captions. It keeps the AI-written flag, so approval is needed
again, and it has no time.

Owners, Admins and Marketers can approve an AI-written draft. Scheduling it can
also record their approval. Editing the draft clears an earlier approval.
People can pick a future time or queue each target in the store's time zone.
Each connection can save weekly posting slots. An account without saved slots
uses 12:30 and 20:30 daily. A queue slot must be at least 15 minutes away, and
one account can use a slot once. Scheduling records `post.scheduled` for each
target. Moving a scheduled post records `post.scheduled` again for the new time; the earlier publish job finds no target at its time and does nothing.

When a shop chooses a time in the post wizard (DSN-20), the screen shows the next three open times for each selected account. `GET /posts/queue-slots` returns these times using the shop's time zone, weekly slots, the 15-minute minimum and existing reservations. An account with all weekly slots turned off has no suggestions.

With Meta publishing configured, the worker queues a publish job for each target. Instagram waits for its media
container to finish. A successful target stays published when another target
fails. Each target gets three retries over 30 minutes and a Fix now notification
if it fails. A check 24 hours before publishing flags an account that needs
reconnecting or a photo that is missing. Instagram targets require JPEG photos
when saved, approved and published. When Instagram is selected for a feed post,
the editor warns when a photo needs cropping and previews the largest crop that
fits Instagram’s limits. The shop can move the crop before publishing or
scheduling, and drafts retain the adjustment. The publishing worker applies
the same crop for Instagram and uses the original photo for Facebook. A suspended store cannot publish. Its
target fails if the store is still suspended on the last attempt. A first
comment goes to Instagram only. A recovery job runs each minute and restores
missing or failed jobs for targets due within 24 hours. The window for a missed
or failed publication ends 30 minutes after the scheduled time, including time
with Meta publishing disabled. After that, recovery records a saved receipt or
marks the target failed.

If Meta receives a publish request without returning a result, Dakly checks the
Instagram container for confirmation. A confirmed container can be marked
published even if Meta did not return the post ID. For a Facebook result it cannot confirm,
Dakly asks the shop to check the Page before posting again.

Facebook and Instagram use the connected Page token. Live publishing requires
Meta app review for `pages_manage_posts` and `instagram_content_publish`. Stores
may need to reconnect to grant them. An Instagram first comment needs comment
permission. Dakly shows a warning if it cannot confirm the comment.

The web screens (SOC-5) are a separate task. SOC-4 adds AI
caption generation and checks generated text before scheduling.

### AI pictures for the post wizard (SOC-11)

`POST /post-pictures` (needs `social.edit` and product view) makes the step 3 picture from a product's first photo, placed on an AI background. The body is `{ productId, style, language, discountPercent, instructions }`; style is `clean`, `bold`, `sale` or `festive`, and `instructions` are the owner's changes so far (at most 5, 300 characters each, any language, newest last). Regenerate sends the same body again; change by prompt adds one instruction. Each call starts from the product photo, so nothing is stored between calls. It returns `{ id, url }` of a ready `post_media` file, a square JPEG that Instagram also accepts.

- The product on the picture is the shop's own photo, placed whole on the generated background as a framed card with round corners and a soft shadow (`post-picture-compose.ts`). It is only scaled, never redrawn, so the product cannot change. Cutting the product out of its photo is a later change.
- The model (`AiService.generateImage`, tier `image`, `AI_IMAGE_MODEL`, default `gpt-image-1.5`, behind `ImageDriver` in `packages/providers/src/image/`) draws the background only, from words, and never sees the product. The prompt forbids products, objects and any writing, and ignores requests for text, prices, discounts or products.
- The price and the offer are drawn by the server (`post-picture-overlay.ts`, sharp) from the product's single price and the `discountPercent` the owner chose in step 1. A product whose variants have different prices gets no price on the picture. The discounted price is rounded to whole taka, like the caption writer. Production images need Noto Sans Bengali installed for the text.
- A vision check (`check_post_picture`) looks at the generated background. A background with writing or an object that looks like a product is thrown away and drawn once more; after two failures the call ends with `POST_PICTURE_REJECTED`.
- Credits: the call needs `POST_PICTURE_CONTENT_UNITS` (4, a placeholder) of `ai_content` and is charged once, after the picture is accepted, with reference `post-picture:<run id>`.
- A product that is hidden or out of stock (the products service's `readiness`) is refused with `POST_PICTURE_PRODUCT_UNAVAILABLE` before any AI call, so no offer is made for something the shop cannot sell.
- Errors: `POST_PICTURE_PRODUCT_UNAVAILABLE`, `POST_PICTURE_NO_PHOTO`, `POST_PICTURE_PHOTO_UNREADABLE`, `POST_PICTURE_CREDITS_UNAVAILABLE`, `POST_PICTURE_REJECTED`, `POST_PICTURE_TIMEOUT`, `POST_PICTURE_UNAVAILABLE`.

### Screens in release 1

![Social hub](../design/screenshots/social-hub.webp)

![My posts](../design/screenshots/my-posts.webp)

### Web screens (SOC-5)

Follower targeting is deferred from Release 1 (D55). Meta provides follower counts. Marketing audiences use people who have messaged the shop and given consent.

The Social hub lists each connected Facebook Page and Instagram account with its status, then the signed-in person's drafts, and shows a reconnect banner for an account whose access expired. Connect account opens the choice of Facebook Page or Instagram account, then the same Facebook sign-in dialog as Integrations (`components/meta-connect/`). Reconnect opens that dialog for the expired account. Where the screen differs from the design on purpose:

- Follower counts are read from Meta once a day per store (`refresh-follower-counts`, swept by `queue-follower-refreshes`) and kept on `channel_connections.follower_count`. A count Meta does not give keeps the last one. The TikTok row has a Notify me button that saves one row per person in `platform_interests` (`GET /social/platform-interests`, `PUT` and `DELETE /social/platform-interests/tiktok`, any member who can see Social); pressing it again takes the request back. Draft rows show the first photo as a thumbnail; post responses carry `photos` (id and a 15 minute download link for each ready photo, in post order; a photo that is not ready is left out).
- Instagram shows its single brand pink (`--color-instagram`) in place of the gradient.
- Posting schedule edits one account's weekly slots at a time (an account picker shows when there are several), because slots are stored per connection. Use recommended times fills the editor (nothing is saved until Save schedule) with the two busiest order hours of the last 30 days in the shop's time zone, at least 3 hours apart, every day. With fewer than 20 orders in that time it fills the standard 12:30 and 20:30 and says so. Meta's follower-online data is not used (SOC-7 keeps follower counts and Notify me).
- Duplicate copies the draft with its accounts and captions; Delete asks first. Edit arrives in a later SOC-5 part.
- Create post (`/social/posts/new`) is a full-screen editor outside the app shell, like the workflow canvas, built from the shared post editor in `features/social/components/post-editor/`, which Content Studio reuses for Use in post. It has Post to, Post or Story, the caption (one for all or per network), a live Facebook and Instagram preview, When (Add to queue, Pick date and time, Publish now), Save draft and Add to queue. The preview shows "Next open slot" or the chosen time instead of a sample date, and an Instagram account whose access expired shows Access expired and cannot be selected.
- Create post also has the AI caption panel (topic, tone, language, 3 options; Shorten, Make friendlier, Translate to Bangla or English), Add hashtags, photos from Products, the Facebook link and the Instagram first comment. Add hashtags builds tags from the caption's own words and uses no AI credits. A caption picked from, or changed by, the AI panel saves the draft as AI-written, so it needs approval (D7).
- Photos can also come from the device (Upload from device): JPEG, PNG or WebP up to 5 MB. The browser asks `POST /post-media/upload-url`, uploads straight to storage, then calls `POST /post-media/confirm`; the API checks the stored size and type, scans and re-encodes the image, then saves the screened copy as the ready post photo. A rejected file or unavailable scanner leaves the upload private. All previews and publishing use the screened copy for newly confirmed uploads. Instagram needs JPEG, so a PNG or WebP upload is refused when the post is saved with an Instagram account.
- With `POST_PHOTO_TOOLS_PREVIEW=true`, the Picture step shows Photo tools after a device upload. Choose a square or story size, remove a solid background, and optionally add an uploaded logo or the selected in-stock product price. Preview the JPEG and choose Use edited photo to add it to the draft. The preview uses a fake image driver while the image vendor is unselected.
- An AI-written draft that nobody approved shows Needs your OK (D7).
- Content Studio (`/content-studio`, tabs in the URL: Create, Library, Brand profile) follows the prototype page ([create](../design/screenshots/content-and-social/content-studio-create.webp), [options](../design/screenshots/content-and-social/content-studio-results.webp)). Create has the three numbered steps (format cards, what it is about with idea chips, product and notes, then language, length (Medium by default, which keeps a post to 700 characters; Short is 300 and Long uses the format limit) and tone, Add your hashtags, End with how to order and the Use my Brand Profile row with an Edit link to the Brand profile tab), the credits left and reset date at the top, the start ideas, and 3 option cards with Make it Shorter, Friendlier and To English or To Bangla (1 credit each), Edit, Copy, Preview, Save and Schedule post. Schedule post saves the option to the library with its AI run, then opens Create post with that text, so the draft is saved as AI-written (D7). The Use my Brand Profile box is shown ticked and cannot be changed, because the saved profile always applies.

Write uses the same credit check as generation. Content Studio disables Write when the available plan and purchased credits cannot cover three options. It shows the reset date and a balance recheck. Owners can open billing to add credits, and staff can ask the owner.

- Create's start panel lists up to 3 festival and sale days in the next 45 days under Coming up (the days are counted from today in Asia/Dhaka). Choosing one fills a Facebook post with Festival greeting, or Sale or offer for a sale day, and a note such as `Victory Day, Dec 16`. The list is `packages/contracts/src/festival-calendar.ts`, one list per year, so a year without a list shows nothing. The 2027 list was copied from Prothom Alo's 5 Nov 2026 report of the cabinet-approved 2027 holiday list (Mother Language Day 21 Feb, Eid ul-Fitr 10 Mar, Independence Day 26 Mar, Pohela Boishakh 14 Apr, Eid ul-Adha 17 May, Bijoya Dashami 10 Oct, Victory Day 16 Dec, Christmas 25 Dec) plus the 11.11 sale. The 2026 list holds only Victory Day and Christmas on their fixed national dates, because the 2026 holiday notice could not be opened. Eid dates follow the moon, so the panel tells the shop to check the day. Add each year's list when the government publishes it. There is no design for this panel yet; it reuses the start ideas style. Plan my week sits under the writing area: one AI credit returns 3 to 7 post ideas for the next 7 days, each with a day, a format, an idea and a short title, built from the newest products, the festivals coming up and the brand profile. Write this fills the form with that idea so the text still goes through the normal guardrails; the plan itself holds no captions, prices or offers. It has no design yet and is not verified by the owner. The plan author can use Approve all to save the ideas together and share the latest approved plan with teammates who can view Social. Approval uses no extra AI credits. Each shared idea still opens the usual writing form.
- The Library tab ([design](../design/screenshots/content-and-social/content-studio-library.webp)) shows saved writing as cards with its type, language and saved date, and Edit, Copy (Copy description for a product), Preview, Delete (asks first) and Schedule post for Facebook and Instagram writing. The group pills (All, Social posts, Messages, Products) and the search sit in the URL and filter the loaded pieces, 100 at a time with Load more, because the list API filters by one kind and language only. SMS and WhatsApp cards have Use in campaign, which opens `/campaigns/new?piece=<id>`; the builder reads the piece's text and creates the SMS or Messenger draft with it as the message (the shop can change it before sending, and WhatsApp wording goes out as SMS or Messenger until WhatsApp campaigns ship). The tab names show the Library count (`Library (5)`); the list API has no total, so it is the loaded count, with a plus when more pieces remain. Left out: the topic line and the Posted, Used in a campaign and Sent to status lines (not stored).
- The Brand profile tab ([design](../design/screenshots/content-and-social/content-studio-brand.webp)) edits the saved profile: who your customers are, voice chips, words to use, words to never use, and the call to action in English and in Bangla. Voice chips are saved as words separated by commas in the voice field, and words the chips do not offer are kept. Members without edit permission see it read only. It also shows the shop name, website and what you sell read only, taken from the sign-up details in Store settings (`GET /store` now returns `websiteUrl`), with a link to change them there; those are not asked again. The usual language (Bangla, English or Banglish) and your hashtags are saved on the profile, with a Sample with these settings panel beside the form. The sample is a fixed template filled from the form as you type; it is not an AI call and costs no credits. Hashtags are typed with spaces and a missing # is added. The saved profile is what the language model receives.

TikTok shows Coming soon and stays hidden in release 1. The prototype's Instagram "Access expired" disagrees with the campaign builder; status comes from the real connection.

### How it works

1. A post has one row (caption, media, post or story) and one target per account it goes to. Each target has a nullable caption override and its own status (`draft`, `waiting_approval`, `scheduled`, `publishing`, `published`, `failed`), external post id and error, so Facebook can publish while Instagram fails.
2. AI-written captions need approval (D7): saving one sets `waiting_approval` until an Owner, Admin or Marketer schedules it. Captions a person typed skip this.
3. Add to queue picks the first free posting slot at least 15 minutes ahead in Asia/Dhaka. A unique index on account and time settles a race; the loser takes the next slot.
4. Publishing is a delayed job per target. Instagram uses the container flow (create, wait for finished, publish). Three retries over 30 minutes, then `failed` with a Fix now notification.
5. 24 hours ahead, a job flags targets whose token is expired or whose media is missing.
6. Insights are fetched every 6 hours for 7 days, then daily to day 30. Publishing sets the first refresh 6 hours out. An hourly sweep queues one refresh job per due published target, and the job reads reach, reactions, comments and shares through the Meta driver and overwrites the saved numbers, so a repeat run writes the same values. A count Meta does not report for that post stays empty; a story has reach only. A rate limit or outage retries with exponential backoff starting at 5 minutes. A rejected token marks the account for reconnect through the channels service, and a post Meta refuses to read keeps its last numbers; both move on to the next refresh time. After day 30 the target has no next refresh time.
7. Content Studio writes 3 options per request using the brand profile. Shorten, Friendlier and Translate return one option. Product writing uses saved product details. The model gets the brand profile only when the member can view it. The store's words to avoid always apply. A generation can also set Length (short up to 300 characters, medium up to 700, long up to the format limit), Add hashtags and End with how to order; the last two default to on, and a draft that breaks a choice is refused like a word to avoid. `GET /content-pieces/credits` (social.view) returns the `ai_content` credits left and when they reset. A valid generation uses 3 `ai_content` credits and a valid edit uses 1.
8. Save to library stores the edited text, format, language, creator and AI provenance in `content_pieces`. Formats are Facebook post, Instagram caption, WhatsApp, SMS and product description; languages are Bangla, English and Banglish. Save to library checks that an AI run belongs to this store and completed content writing before adding AI provenance. Copying or editing an AI piece keeps its AI-written approval provenance. Library filters use kind and language, ordered by `(created_at, id)`.
9. Each `(post, connection)` has one target. A null caption override uses the post caption; an empty override intentionally has no caption. Resolve this effective text before validating each selected network's format and limits at save, approval and publish. The storage ceiling is not proof that a provider accepts the caption.
10. Brand audience, preferred words and Bangla/English calls to action have dedicated fields. Brand voice remains the writing style; it does not carry unrelated values. A store with no saved profile starts with empty fields.
11. Library pages show the newest pieces first. Editing keeps the creator and AI provenance. A copy uses the current member as its creator and keeps the source's AI provenance.

### Rules

1. Nothing AI-written is published without a person's approval.
2. Publishing uses the Page token from the channel connection; there is no separate login.
3. Generated text passes moderation before it can be scheduled.

### Permissions

`social.view`, `social.edit`.

### Events

Emits `post.scheduled`, `post.published`, `post.failed`.

### Data

`brand_profiles` (including `audience`, `preferred_words`, `call_to_action_bn`, `call_to_action_en`), `content_pieces` (saved body, kind, language, creator and provenance), `posts`, `post_targets` (caption override and metrics as columns), `files` for media. The posting schedule lives in each connection's `settings`; `ai_runs` retains generation telemetry, never the saved text. Full design: [docs/data](../data/README.md).

### Edge cases to test

- Facebook publishes and Instagram fails: two target statuses, one post.
- Two posts race for one slot.
- Token expires the day before a scheduled post.
- Save, reload, edit and copy an SMS, WhatsApp message and product description in each language: body, author and AI provenance survive.
- Save separate Facebook and Instagram captions, reload and publish: each account receives its override; a null override receives the common caption and an empty override stays empty.
- A second target for the same post and connection is rejected; separate posts still compete for the scheduled slot.

### Acceptance

- Given a post to Facebook and Instagram, when Instagram rejects the image, then Facebook shows Published and Instagram shows Failed with the reason and Fix now.

- Given an AI-generated Bangla SMS is edited and saved to the Library, when it is reloaded by type and language, then the exact edited text and creator are present and using it in a campaign still requires approval.
- Given different captions for Facebook and Instagram, when a saved draft is reopened, then each caption is preserved and checked against its selected network before publishing.

## Open questions

None.
