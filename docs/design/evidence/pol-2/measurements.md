# POL-2 list speed measurements

Screenshots could not be taken in this build environment: it has no Docker daemon, so the API,
database and browser fixture do not start. The reviewer or the next run with a database should add
the 360 and 1440 screenshots of the chats, orders and products lists here.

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
