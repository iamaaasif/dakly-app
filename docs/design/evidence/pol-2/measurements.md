# POL-2 list speed measurements

Run against a local production build with 80 chats, 40 orders and 40 products seeded in one shop.
Screenshots are `<screen>-before-<width>.png` and `<screen>-after-<width>.png` at 1440 and 360 px.
The lists look the same before and after, on purpose: this change is about speed, not layout.

## Opening a chat

Time from clicking a chat row to the row showing as selected, median of 6 clicks, headless Chromium
on the local build. Real API latency adds to the before number and not the after number.

| Build  | Median |
| ------ | ------ |
| Before | 73 ms  |
| After  | 25 ms  |

## Row rendering cost

A standalone page in headless Chromium, 1440 px wide, 2,000 chat-style rows, median of 5 runs of
inserting the rows and waiting for two frames.

| Rows                             | Time to first render |
| -------------------------------- | -------------------- |
| Before: normal rows              | 167 ms               |
| After: `content-visibility:auto` | 56 ms                |

This measures the technique on synthetic rows, not the real screens.

## What changed

- Chat rows and folder links open through the address in the browser, with no server round trip.
- Chat, order card and product card rows skip layout and paint while off screen. No library was
  added, so `pnpm-lock.yaml` is unchanged.
- The chat list loads with rows shaped like real rows.
- Chats, orders and products have a route loading state, so a click shows the page frame at once.
