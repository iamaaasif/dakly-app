import {
  REALTIME_MAX_SOCKETS_PER_STORE,
  REALTIME_MAX_SOCKETS_PER_USER,
  REALTIME_UPGRADES_PER_IP_PER_MINUTE,
} from './realtime.config';

const MINUTE_MS = 60_000;

export type SocketOwner = { storeId: string; userId: string };
type SocketCaps = { perUser: number; perStore: number };

// Counters for upgrade attempts and open sockets. No I/O, so the gateway tests it directly.
export class RealtimeLimits {
  constructor(
    private readonly caps: SocketCaps = {
      perUser: REALTIME_MAX_SOCKETS_PER_USER,
      perStore: REALTIME_MAX_SOCKETS_PER_STORE,
    },
  ) {}

  private readonly attempts = new Map<string, number[]>();
  private readonly perUser = new Map<string, number>();
  private readonly perStore = new Map<string, number>();

  allowsAttempt(address: string, now: number): boolean {
    const recent = (this.attempts.get(address) ?? []).filter((at) => now - at < MINUTE_MS);
    if (recent.length >= REALTIME_UPGRADES_PER_IP_PER_MINUTE) {
      this.attempts.set(address, recent);
      return false;
    }
    recent.push(now);
    this.attempts.set(address, recent);
    return true;
  }

  forgetOldAttempts(now: number) {
    for (const [address, times] of this.attempts) {
      const recent = times.filter((at) => now - at < MINUTE_MS);
      if (recent.length) this.attempts.set(address, recent);
      else this.attempts.delete(address);
    }
  }

  // Reserves a place for the socket, or returns false when the user or the store is full.
  reserve({ storeId, userId }: SocketOwner): boolean {
    if ((this.perUser.get(userId) ?? 0) >= this.caps.perUser) return false;
    if ((this.perStore.get(storeId) ?? 0) >= this.caps.perStore) return false;
    this.perUser.set(userId, (this.perUser.get(userId) ?? 0) + 1);
    this.perStore.set(storeId, (this.perStore.get(storeId) ?? 0) + 1);
    return true;
  }

  release({ storeId, userId }: SocketOwner) {
    decrement(this.perUser, userId);
    decrement(this.perStore, storeId);
  }
}

function decrement(counts: Map<string, number>, key: string) {
  const next = (counts.get(key) ?? 1) - 1;
  if (next > 0) counts.set(key, next);
  else counts.delete(key);
}
