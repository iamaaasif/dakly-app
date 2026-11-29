# 0013: Real time over WebSockets

- Status: accepted
- Date: 2026-11-29

## Context

Decision P1 chose Server-Sent Events (SSE) for the staff app: one `GET /events/stream` per tab, carrying notifications and a signal that a chat changed. SSE cannot carry anything from the browser to the server, and the website chat widget (visitor typing, seen marks, send acknowledgements) needs a channel that works in both directions. Running two transports for one product costs more than moving once while the app is still in development. The staff inbox must keep showing AI replies and hand-overs as they happen, so the move needs replay and tests.

## Decision

All real time uses one WebSocket gateway in the API. SSE is removed once the web app has moved over (RT-4). Socket.IO is not used.

- Library: plain `ws` on the Fastify HTTP server, with a small own protocol. No Socket.IO, so the browser and the widget need no client library and the wire format is ours to validate.
- One socket per signed-in tab. The store and user come from the verified session cookie at upgrade, never from a frame. Visitors for the website chat use the same gateway with a visitor token (WSC-3).
- Upgrade checks, before the socket opens: `Origin` must be one of the configured web origins, the session must be active, the user must be a member of the session's store, and rate limits apply per IP. A failed check answers an HTTP error, not a socket.
- Frames are JSON, at most 4 KB, validated with zod from `packages/contracts`. Server frames: `ready`, `heartbeat`, `notification`, `inbox`, and later `bulk.progress`. Client frames: `resume` with the last notification id. Anything else closes the socket with code 1008.
- Replayable frames carry an `id`: the notification row id, a UUID v7. After a reconnect the client sends `resume` with its last id and the server first sends that user's rows with a greater id (at most 100, the list route has the rest), then goes live and sends `ready`. The server sends each id at most once per socket and the client drops an id it has already seen. `inbox` frames carry only a conversation id and are not stored, so after any reconnect the client reads the chats again.
- Liveness: the server sends a WebSocket ping every 25 seconds and closes a socket that has not answered within 45 seconds. It also sends a `heartbeat` frame every 25 seconds, so a browser, which cannot see protocol pings, can reconnect after 60 seconds of silence. Every 25 seconds the server checks the session and the membership again and closes the socket when either has ended.
- Reconnect: exponential backoff from 1 second to 30 seconds with full jitter, reset after 30 seconds connected. A deploy drops every socket, and the jitter and the replay cover it.
- Fan-out: the same Valkey pub/sub channels as today (`notifications:<storeId>`, `inbox:<storeId>`), one subscriber connection per API process, with a store's channels joined while the store has an open socket. A channel carries only ids; the API reads the row for each socket's own store and user.
- Limits: 20 sockets per user, 500 per store, 60 upgrade attempts per IP per minute (a shop office shares one address, and a deploy makes every tab reconnect), 20 client frames per second per socket. Numbers are set in `ws-gateway.config.ts` and changed in RT-5 if the load check says so.
- Fallback: a long-poll endpoint, `POST /realtime/poll`, for networks that block WebSockets. The client holds one request open for up to 25 seconds. The server keeps a mailbox for the poll id for 60 seconds between requests; a poll that finds no mailbox, for example after it reached another API server, answers `reset` and the client reads everything again. The web app uses one transport class with `connect`, `send`, `onEvent` and `close`, with a WebSocket and a long-poll implementation; it tries the WebSocket first and moves to long polling after two failed upgrades.
- Delivery never depends on a socket. Services save the row and queue the AI reply first; the socket only pushes the row or a signal.
- Cloudflare: the zone must allow WebSockets. Its idle timeout is 100 seconds, so the 25 second heartbeat keeps the socket open.

## Consequences

One transport serves staff now and visitors later, with typing and seen marks. Each tab holds a socket and API memory per connection, which RT-5 measures at 5,000 connections. The API process now handles `Upgrade` requests, so reverse proxies must forward them. The old route `GET /events/stream` and the SSE test helpers go in RT-4. P1 in the plumbing plan is superseded by this record.
