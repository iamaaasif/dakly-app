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
