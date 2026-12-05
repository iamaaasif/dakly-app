# POL-4: optimistic updates

No screen layout changed, so there is no new design image to match. The screenshots below come from the real app (local Postgres, API and web), with the save requests held for four seconds so the screen shows what the person sees before the server answers. Order stage is covered by the unit test only; it has no screenshot.

| State, four seconds after the click | Before (main)                                                                        | After                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Open a chat, then press Done, 1440  | `before-done-1440.png`: unread badge 3 still on the row, Remind me and Done spinning | `after-done-1440.png`: badge gone, header already shows Reopen |
| Same, 360                           | `before-done-360.png`                                                                | `after-done-360.png`                                           |
| Open a chat only, 1440              | `before-open-chat-1440.png`                                                          | `after-open-chat-1440.png`                                     |

## What changed

| Action                                             | Before                                      | After                                             |
| -------------------------------------------------- | ------------------------------------------- | ------------------------------------------------- |
| Send a reply                                       | Already optimistic (queued message at once) | Unchanged                                         |
| Open a chat (mark read)                            | Unread badge cleared after the server reply | Badge clears on the list row and the chat at once |
| Assign, Remind me, Done                            | Row and header updated after the reply      | Updated at once on the list row and the chat      |
| Order stage (confirm, pack, hold, cancel, deliver) | Badge and buttons changed after the reply   | Badge and buttons change at once                  |

Every action puts the old values back if the save fails and shows a toast with the reason. Moves that bring a courier, a partial delivery or a return still wait for the server, because the server fills in their details. Prices, discounts and stock are not touched.

## Numbers

The screen now updates in the same frame as the click (the cache write, no network). Before, it waited for one server round trip. The time saved on a user's screen is the round trip: with the reply held 4,000 ms in the screenshots above, the screen waited the full 4,000 ms before and changed in under 300 ms (the screenshot delay) after. These are not production timings.

## Tests

- `chats/api/optimistic-conversation.spec.tsx`: unread clears at once and returns on failure; assignee shows at once and is undone on failure.
- `orders/api/change-order-stage.spec.tsx`: stage shows at once and is restored when the save fails.
