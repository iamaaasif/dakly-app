# 0014: Public site key resolves the store on website chat routes

- Status: accepted
- Date: 2026-11-29

## Context

Every rule so far says the store id comes only from the verified session. The website chat widget runs on a shop's own site for visitors who have no Dakly session, so a public route has no session to read the store from. The widget needs one public value in the page that tells Dakly which shop it belongs to.

## Decision

A shop's website chat has a public site key (`dk_site_` and 24 random bytes). The key only identifies the shop; it grants nothing a visitor could not do on that shop's site anyway.

- The database stores only the SHA-256 hash of the key, as the `external_account_id` of a `channel_connections` row with kind `website`. The existing function `store_id_for_channel_account` turns the hash into a store id, the same way Meta webhook routes find a store. A shop can see the key once, when it is created or rotated, and then only its last four characters.
- A public route reads the store id from that lookup and nowhere else: never from the body, query string or a header. Everything after the lookup runs under that store's row level security.
- The route also needs a visitor token, signed by Dakly, that binds one visitor to one store and one website connection. The token is the only credential for reading and writing that visitor's chat.
- The `Origin` of every public request must match the shop's allowed domains. This is a guard against other sites using the key in a browser; it does not stop a script, so Turnstile after a burst of messages and per-visitor, per-store and per-IP rate limits carry the abuse control.
- Rotating the key turns the old key off at once. Disconnecting the channel turns every key and token off.
- One website chat per shop at release 1, enforced by a partial unique index.

## Consequences

The session rule gets one named exception, limited to routes under `/public/website-chat`. Those routes never accept a store id, and an integration test must show that one shop's visitor token cannot read another shop's chat. A leaked key lets a stranger start chats in that shop until the key is rotated; the abuse limits cap the cost.
