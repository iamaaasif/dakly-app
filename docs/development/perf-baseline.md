# Performance baseline

Measured on 2026-12-05 from `main`, before any speed work. Later performance PRs compare against these numbers and put their own in the PR description. Nothing in the app changed to take them.

## How it was measured

- Build: `next build` (Next.js 16.4, Turbopack), production `next start`, API and worker built from the same commit.
- Data: one shop with 300 conversations (8 messages each), 120 products and 200 orders, all inserted with SQL. Messages are outbound only, because inbound rows need a sender identity.
- Lighthouse 12 with the mobile profile: 360 x 640 screen, 2x pixel ratio, simulated slow 4G and 4x CPU slowdown. Signed in with a session cookie. Median of 5 runs per route. Chromium ran headless on a shared cloud machine, so use the numbers to compare against each other, not as absolute device speed.
- Bundle size: the JavaScript files a route loads on first visit (page, layouts and shared chunks), read from the build manifests. Gzip size is the number to watch.
- Scroll and tap latency: Playwright, 360 x 640 touch viewport, 4x CPU slowdown through the browser protocol.

## Bundle size per route

| Route        | JS chunks | Raw KB | Gzip KB |
| ------------ | --------- | ------ | ------- |
| `/dashboard` | 22        | 1,417  | 395     |
| `/chats`     | 25        | 1,676  | 471     |
| `/orders`    | 25        | 1,634  | 460     |
| `/products`  | 26        | 1,607  | 453     |

The four routes share most of their code (the app shell), so about 390 KB gzip is paid on the first screen whichever it is.

## Lighthouse at 360, throttled

| Route        | Score | FCP ms | LCP ms | TBT ms | CLS  | Transfer KB | Requests |
| ------------ | ----- | ------ | ------ | ------ | ---- | ----------- | -------- |
| `/dashboard` | 63    | 1,090  | 4,960  | 771    | 0    | 565         | 51       |
| `/chats`     | 55    | 1,094  | 5,583  | 1,142  | 0.08 | 645         | 56       |
| `/orders`    | 78    | 718    | 718    | 1,033  | 0    | 632         | 49       |
| `/products`  | 76    | 1,096  | 1,096  | 1,268  | 0    | 627         | 54       |

Spread over the 5 runs was small (LCP within 3 percent) except `/orders` and `/products`, which alternated between about 650 and 1,100 ms.

What stands out:

- Total blocking time is 770 to 1,270 ms on every route. Lighthouse rates anything above 600 ms as poor. This is the main cause of the "lag" feeling and points at too much JavaScript running at start.
- LCP on `/dashboard` and `/chats` is 5 to 5.6 seconds while FCP is about 1.1 seconds. The largest element appears long after the first paint, so it waits on data or on a late client render. `/orders` and `/products` paint their largest element with the first paint.
- `/chats` shifts layout (CLS 0.08) while it loads.

INP is not part of a Lighthouse page load run, so it is measured below.

## Interaction latency (INP proxy)

Taps on the first buttons and tabs of each page at 4x CPU slowdown, using the browser's event timing. This is a small sample, not a full INP report.

| Route        | Interactions | Worst ms | Notes                                |
| ------------ | ------------ | -------- | ------------------------------------ |
| `/dashboard` | 15           | 72       | Most taps under 40 ms                |
| `/chats`     | 3            | 216      | One tap, which opened a conversation |
| `/orders`    | 3            | 264      | One tap, which led to a route change |
| `/products`  | 3            | 296      | One tap, which led to a route change |

Taps that change route or open a thread cost 200 to 300 ms at 4x slowdown, above the 200 ms "good" line. Taps that stay on the page are fast.

## Chat list scroll cost

`/chats` at 360 x 640, 4x CPU slowdown, scrolling the list in 120 steps from top to bottom.

| Measure                   | Value                               |
| ------------------------- | ----------------------------------- |
| Rows rendered             | 60 of 300 (the list loads in pages) |
| List height               | 2,913 px                            |
| DOM nodes on the page     | 1,050                               |
| Frame time median and p95 | 16.7 ms and 16.7 ms                 |
| Slowest frame             | 16.8 ms                             |
| Frames over 33 ms         | 0                                   |
| Long tasks                | 0                                   |

Scrolling is smooth with 60 rows. This does not yet cover loading the next page of the list or a list with several hundred rows rendered at once, so repeat it after any change to the list.

## Targets for the polish work

These are proposals for the next PRs to work toward, not measured facts.

- TBT under 300 ms on all four routes.
- LCP under 2,500 ms on `/dashboard` and `/chats`.
- Gzip JS per route below the numbers above, never above.
- Tap latency under 200 ms for opening a conversation and changing route.

## Repeat the measurement

1. Start Postgres 16 with pgvector, Valkey or Redis, run migrations, and build with `WEB_API_URL` pointing at the test API.
2. Start the API, worker and `next start` as `scripts/browser-tests.mjs` does, with a seeded session cookie.
3. Insert the data described above, then run Lighthouse with the settings above and the scroll script.

The Lighthouse, scroll and tap scripts were run from outside the repository so no dependency changed.

## After POL-7 (code splitting)

POL-7 loads screens, tabs, dialogs and panels that are not on screen at first paint through `next/dynamic`, so they leave the first load. Nothing visible changed: the 1440 and 360 shots in `docs/design/evidence/pol-7/` match the same screens from `main` pixel for pixel, apart from the relative times on `/chats`.

Gzip JS on first visit, from the same build manifests as the table above, `main` against this branch. The numbers differ from the table at the top because they come from a later build on a different machine; compare the two columns here with each other.

| Route            | Before KB | After KB | Change |
| ---------------- | --------- | -------- | ------ |
| `/dashboard`     | 356       | 322      | -34    |
| `/chats`         | 433       | 415      | -18    |
| `/orders`        | 423       | 393      | -30    |
| `/products`      | 414       | 354      | -60    |
| `/ai-agent`      | 410       | 349      | -61    |
| `/analytics`     | 376       | 333      | -43    |
| `/campaigns/new` | 402       | 339      | -63    |

About 283 KB of every route is React, Next.js and the router (the public `/support` page loads the same). That part cannot be split, so the cut on the app code is larger than the percentages suggest.

Main-thread blocking after first paint, measured in Playwright at 360 x 640, 4x CPU slowdown and 1.6 Mbit/s with 150 ms latency, median of 3 runs. It sums the part of each long task over 50 ms, so it follows TBT but is not a Lighthouse score.

| Route            | Before ms | After ms |
| ---------------- | --------- | -------- |
| `/dashboard`     | 387       | 259      |
| `/chats`         | 680       | 696      |
| `/orders`        | 561       | 516      |
| `/products`      | 725       | 566      |
| `/ai-agent`      | 456       | 322      |
| `/analytics`     | 471       | 318      |
| `/campaigns/new` | 364       | 298      |

`/chats` did not move: the list, conversation, composer and customer panel are all on screen at first paint, so little of it can leave the first load. LCP on `/dashboard` (about 3.9 s) and `/chats` (about 4.8 s) is unchanged because it waits on data, not on script size. That is the next piece of work.

What now loads on demand: the AI agent tabs, comments view, template reply panel, order detail sheet, order export menu, product import, quick add and bulk edit dialogs, the six analytics report tabs other than overview, the three campaign channel drafts, the notification list and the Ask Dakly panel.

## After POL-18 (tap and filter response)

POL-18 measures the delay between a tap and the next paint (the INP of that interaction) for the main actions on `/chats`, `/orders` and `/products`, and removes the long tasks behind the slow ones.

Method: Playwright with a 360 x 640 touch viewport, 4x CPU slowdown, production build, one shop with 300 chats (8 messages each), 120 products and 200 orders. Each action ran 5 times and the table gives the median in ms, with the slowest run in brackets. The browser's event timing gives the delay, and the largest event of one tap counts. `main` and this branch ran the same script on the same machine, one after the other. It is a shared cloud machine, so compare the two columns with each other.

| Screen   | Action                      | Before ms | After ms  |
| -------- | --------------------------- | --------- | --------- |
| Chats    | Open a chat                 | 128 (192) | 88 (128)  |
| Chats    | Send a reply                | 80 (96)   | 88 (96)   |
| Chats    | Open the filter panel       | 192 (256) | 160 (288) |
| Chats    | Open the assign menu        | 136 (192) | 128 (168) |
| Orders   | Switch tab, filter the list | 112 (448) | 120 (192) |
| Orders   | Open the order sheet        | 264 (312) | 160 (176) |
| Orders   | Open the filters            | 104 (208) | 104 (152) |
| Products | Open a product              | 32 (40)   | 32 (32)   |
| Products | Open a row menu             | 208 (232) | 160 (320) |
| Products | Tick a row                  | 224 (280) | 80 (96)   |

Changing a chat's status was not measured: that tap needs a connected channel to finish, which the test shop does not have.

What changed:

- Chat, order and product rows are memoised and take plain values, so opening a chat or ticking one box redraws the rows that changed and not the whole list.
- The products list drew the table and the phone cards at the same time and hid one with CSS. It now draws the one that fits the screen.
- A cached orders tab or products page draws its first 8 rows at once and the rest in a second pass that the browser can interrupt. The worst tab switch fell from 448 ms to 192 ms.
- The order sheet code loads when the browser is idle after the list paints, so the first tap on a row does not wait for it.
- Chat and order rows show a pressed colour on touch. Links, buttons, tabs and menu items set `touch-action: manipulation`, so no tap waits for a double-tap zoom.

Not changed: pricing, discounts, stock, requests and responses. Shots in `docs/design/evidence/pol-18/` (`*-before-*` from `main`, `*-after-*` from this branch, at 1440 and 360) differ by under 0.2 percent of pixels, from relative times and the order of products that were created in the same second.

## After POL-14 (app shell)

Same machine and method as above, but measured with the browser test fixture shop (no seeded rows), Playwright at 360 x 640, 4x CPU slowdown, slow 4G, median of 5 runs. The baseline was re-measured the same way from `main` for the comparison. Total blocking time on a shared machine varies by 200 ms or more between runs, so only the JavaScript size is a firm result.

| Route        | Gzip JS before | Gzip JS after | TBT ms before | TBT ms after | Worst tap ms before | Worst tap ms after |
| ------------ | -------------- | ------------- | ------------- | ------------ | ------------------- | ------------------ |
| `/dashboard` | 323            | 229           | 542           | 449          | 416                 | 288                |
| `/chats`     | 417            | 417           | 582           | 523          | 264                 | 192                |
| `/orders`    | 395            | 395           | 717           | 731          | 160                 | 192                |
| `/products`  | 357            | 357           | 659           | 484          | 280                 | 176                |

The shell no longer loads zod: the realtime socket loaded the frame schema on start-up, and contracts ships zod as CommonJS, so all 96 KB gzip came with it. The schema now loads when the first notification or inbox frame arrives. Orders, chats and products still load zod for their own contracts imports; see the contracts entry in [frontend-polish-backend-todo.md](frontend-polish-backend-todo.md).

## POL-13: first screen from the server

The shell counts, the dashboard and the inbox now load their first screenful on the server and arrive in the HTML, so the browser no longer waits for the JavaScript to download before it asks for data. Before this, every API request of the first screen started about 4.2 seconds into the load (when the JavaScript finally ran) and the inbox then waited for the channel list before it asked for chats.

Measured on 2026-12-05 with the same method as above, but with a local run on a shared cloud machine: Chromium at 360 x 640, 2x, 4x CPU slowdown, 1.6 Mbit/s and 150 ms latency, 300 chats with 8 messages each, no orders or products. Median of 3 runs before and 5 runs after.

| Route        | LCP before | LCP after | TBT before | TBT after | CLS before | CLS after | Requests before | Requests after |
| ------------ | ---------- | --------- | ---------- | --------- | ---------- | --------- | --------------- | -------------- |
| `/dashboard` | 4,516 ms   | 1,052 ms  | 719 ms     | 619 ms    | 0          | 0.007     | 49              | 43             |
| `/chats`     | 5,008 ms   | 1,052 ms  | 645 ms     | 991 ms    | 0.08       | 0         | 52              | 46             |

- LCP now equals FCP on both routes, because the largest element is in the first HTML.
- The inbox banner "AI is not live yet" is in the HTML too, which removes the layout shift it caused when it appeared late.
- TBT is not solved. It is hydration of the shared JavaScript (about 400 KB gzip, of which the zod library is 96 KB), which this change does not touch. On `/chats` it went up in this run because 30 rows now hydrate at once instead of a skeleton; the spread between runs was large (645 to 1,142 ms), so treat it as unchanged until a quieter machine says otherwise. Next steps are splitting the shell and removing zod from the client path, both larger than a data-loading change.
- A query that fails or takes over 1.5 seconds on the server is left out and loads in the browser as before.

## After the polish PRs (POL-23)

Final measure on `main` at 3999108, after the polish PRs (#1154 to #1177) merged. Method as in the baseline: production build, one shop with 300 chats (8 messages each), 120 products and 200 orders, Lighthouse 12 mobile profile (360 x 640, 2x, simulated slow 4G, 4x CPU slowdown), signed in with a session cookie, median of 5 runs. It ran on a smaller shared cloud machine than the baseline, with the API and Next server on the same host, so compare the two columns as a trend. The first one or two runs on `/dashboard` and `/chats` were cold-start outliers (LCP 4.6 to 5.8 s) and the median hides them.

| Route        | Score | LCP before | LCP after | TBT before | TBT after | CLS before | CLS after | Gzip JS before KB | Gzip JS after KB |
| ------------ | ----- | ---------- | --------- | ---------- | --------- | ---------- | --------- | ----------------- | ---------------- |
| `/dashboard` | 92    | 4,960      | 846       | 771        | 350       | 0          | 0.001     | 395               | 268              |
| `/chats`     | 76    | 5,583      | 1,251     | 1,142      | 958       | 0.08       | 0         | 471               | 455              |
| `/orders`    | 82    | 718        | 629       | 1,033      | 727       | 0          | 0         | 460               | 434              |
| `/products`  | 80    | 1,096      | 621       | 1,268      | 852       | 0          | 0         | 453               | 397              |

Gzip JS is the sum of the script files in the route's HTML, compressed at level 9, so it is a few percent lower than the manifest-based figure in the baseline.

Against the targets:

- LCP under 2,500 ms on `/dashboard` and `/chats`: met (846 and 1,251 ms), from POL-13.
- Gzip JS never above the baseline: met on all four routes.
- TBT under 300 ms: not met. Only `/dashboard` is close (350 ms). `/chats` is still about 960 ms, `/orders` 730 ms and `/products` 850 ms.
- CLS on `/chats` is gone.

Top remaining causes of TBT:

1. Shared runtime and hydration. The largest first-load chunk (React and Next runtime, 70 KB gzip) spends about 1.0 to 1.5 s in script evaluation at 4x slowdown on every route.
2. The contracts bundle still loads on `/chats`, `/orders` and `/products` (a 94 KB gzip chunk that carries zod, 107 to 154 KB gzip of zod chunks per route). `/dashboard` does not load it, which is most of its 127 KB gain. See [frontend-polish-backend-todo.md](frontend-polish-backend-todo.md).
3. `/chats` hydrates 30 server-rendered rows plus the thread, composer and customer panel at once, so little of it can be split off. About 113 KB of the JavaScript each route loads is unused on first paint.
4. `/orders` showed one run with a 4.4 s script task in the page's own chunk; the other runs were far lower. Check it again on a quieter machine before acting on it.

## After POL-27 (zod off the first load)

Same stack as above with the fixture shop (no seeded rows), run locally on a shared cloud machine: Chromium at 360 x 640 touch, 4x CPU slowdown, 1.6 Mbit/s and 150 ms latency, median of 9 runs. `main` and this branch ran the same script on the same machine, one after the other. "Early" is up to one second after the network went quiet; "Total" adds five more seconds, which is when the parser chunk that loads after the page settles has arrived. The machine is noisy (the dashboard, which this change does not touch, moved from 527 to 428 ms between the two runs), so read the JavaScript size as the firm number.

| Route        | Gzip JS early before | Gzip JS early after | TBT early before | TBT early after | TBT total before | TBT total after |
| ------------ | -------------------- | ------------------- | ---------------- | --------------- | ---------------- | --------------- |
| `/dashboard` | 230                  | 230                 | 527              | 428             | 527              | 428             |
| `/chats`     | 418                  | 282                 | 767              | 376             | 767              | 407             |
| `/orders`    | 418                  | 424                 | 560              | 599             | 560              | 599             |
| `/products`  | 359                  | 260                 | 538              | 463             | 538              | 550             |

What changed:

- Constants that sat in schema files (`orderTabs`, `couriers`, `conversationFolders`, `chatChannels`, `maxOrderShippingLabels` and others) moved to files without zod. The old files re-export them, so the API is unchanged.
- The address parsers of `/chats`, `/orders` and `/products` moved to their own files. The server still parses the address for the first paint. The browser loads the parser about two seconds after the page settles, or at once if the address changes first, and until it arrives the server value stays on screen.
- Forms that only need zod when someone submits load it then (`lazyZodResolver`): the product search box, the restock dialog, the make order form on the customer panel and the orders filter popover. The two chat dialogs (not a customer, block) load when opened. The chat photo upload loads its schema on first use.

`/orders` did not move. The order sheet is fetched while the page is idle so the first tap on a row opens it at once, and that sheet holds the stage, edit, refund and reconcile dialogs, which carry zod. Making those dialogs load on open is the next piece of work for this route.
