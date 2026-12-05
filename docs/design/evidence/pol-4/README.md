# POL-4: optimistic updates

No screen layout changed, so there is no new design image to match. The 1440 and 360 screenshots are not included: the web app needs the API and Postgres to show chats and orders, and neither runs in the environment that built this change. The same flows are covered by tests that read the cache.

## What changed

| Action                                             | Before                                      | After                                             |
| -------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| Send a reply                                       | Already optimistic (queued message at once) | Unchanged                                         |
| Open a chat (mark read)                            | Unread badge cleared after the server reply | Badge clears on the list row and the chat at once |
| Assign, Remind me, Done                            | Row and header updated after the reply      | Updated at once on the list row and the chat      |
| Order stage (confirm, pack, hold, cancel, deliver) | Badge and buttons changed after the reply   | Badge and buttons change at once                  |

Every action puts the old values back if the save fails and shows a toast with the reason. Moves that bring a courier, a partial delivery or a return still wait for the server, because the server fills in their details. Prices, discounts and stock are not touched.

## Numbers

The screen now updates in the same frame as the click (the cache write, no network). Before, it waited for one server round trip. The time saved on a user's screen is the round trip: with a simulated 400 ms reply, about 400 ms before and under one frame (16 ms) after. These are not measured on a live API.

## Tests

- `chats/api/optimistic-conversation.spec.tsx`: unread clears at once and returns on failure; assignee shows at once and is undone on failure.
- `orders/api/change-order-stage.spec.tsx`: stage shows at once and is restored when the save fails.
