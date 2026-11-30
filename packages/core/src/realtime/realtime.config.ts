// The numbers from ADR 0013. Counts are per API process: each process only sees its own sockets.
export const REALTIME_PING_MS = 25_000;
export const REALTIME_PONG_TIMEOUT_MS = 45_000;
// A client that connects and then says nothing would hold a socket and a Valkey subscription.
export const REALTIME_RESUME_TIMEOUT_MS = 5_000;
export const REALTIME_MAX_SOCKETS_PER_USER = 20;
export const REALTIME_MAX_SOCKETS_PER_STORE = 500;
export const REALTIME_UPGRADES_PER_IP_PER_MINUTE = 60;
export const REALTIME_CLIENT_FRAMES_PER_SECOND = 20;
// A phone on a bad network stops reading; past this the socket is dropped and the client resumes.
export const REALTIME_MAX_BUFFERED_BYTES = 1024 * 1024;
// Sessions are re-checked this many sockets at a time, so a sweep never floods the database.
export const REALTIME_CHECK_CONCURRENCY = 20;
// A long poll that finds nothing answers after this long, well inside Cloudflare's 100 seconds.
export const REALTIME_POLL_HOLD_MS = 25_000;
// A mailbox with no poll for this long is dropped; the next poll answers `reset`.
export const REALTIME_MAILBOX_IDLE_MS = 60_000;
// Frames that arrive together go out in one response.
export const REALTIME_POLL_COALESCE_MS = 20;
export const REALTIME_MAILBOX_MAX_FRAMES = 200;
// Website visitors: a chat window is one socket, and a shop's visitors share one pool. The upgrade
// limit per address is the same as for staff, since a school or an office shares one address.
export const REALTIME_MAX_SOCKETS_PER_VISITOR = 3;
export const REALTIME_MAX_VISITOR_SOCKETS_PER_STORE = 2000;
