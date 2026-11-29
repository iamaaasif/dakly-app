import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { z } from 'zod';

import { ValkeyClient } from '../platform/cache/valkey-client';

const CHANNEL_PREFIX = 'visitor:';

export type VisitorSignal =
  | { kind: 'message'; messageId: string }
  | { kind: 'typing'; isTyping: boolean }
  | { kind: 'seen'; seenAt: string };

const signalMessageSchema = z.tuple([
  z.string().min(1),
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('message'), messageId: z.uuid() }),
    z.object({ kind: z.literal('typing'), isTyping: z.boolean() }),
    z.object({ kind: z.literal('seen'), seenAt: z.string() }),
  ]),
]);

type Listener = (signal: VisitorSignal) => void;

// Tells a visitor's open sockets and long polls that something happened in their chat. A signal
// carries ids only; the listener reads the row. A shop's visitors share one Valkey channel, and each
// API process keeps one subscriber connection and filters by visitor here.
@Injectable()
export class VisitorStreamService implements OnApplicationShutdown {
  private readonly logger = new Logger(VisitorStreamService.name);
  private readonly listeners = new Map<string, Map<string, Set<Listener>>>();
  private readonly subscribing = new Map<string, Promise<unknown>>();
  private subscriber?: Redis;

  constructor(@Inject(ValkeyClient) private readonly valkey: ValkeyClient) {}

  async publish(storeId: string, visitorId: string, signal: VisitorSignal) {
    await this.valkey.connection.publish(
      CHANNEL_PREFIX + storeId,
      JSON.stringify([visitorId, signal]),
    );
  }

  // Resolves once Valkey confirms the subscription, so nothing sent after it is missed.
  async listen(storeId: string, visitorId: string, listener: Listener): Promise<() => void> {
    let visitors = this.listeners.get(storeId);
    if (!visitors) {
      visitors = new Map();
      this.listeners.set(storeId, visitors);
      this.subscribing.set(storeId, this.connection().subscribe(CHANNEL_PREFIX + storeId));
    }
    const forVisitor = visitors.get(visitorId) ?? new Set<Listener>();
    forVisitor.add(listener);
    visitors.set(visitorId, forVisitor);
    await this.subscribing.get(storeId);
    return () => this.stopListening(storeId, visitorId, listener);
  }

  onApplicationShutdown() {
    this.subscriber?.disconnect();
  }

  private stopListening(storeId: string, visitorId: string, listener: Listener) {
    const visitors = this.listeners.get(storeId);
    const forVisitor = visitors?.get(visitorId);
    if (!visitors || !forVisitor) return;
    forVisitor.delete(listener);
    if (forVisitor.size) return;
    visitors.delete(visitorId);
    if (visitors.size) return;
    this.listeners.delete(storeId);
    this.subscribing.delete(storeId);
    // A dropped connection forgets its channels anyway; nothing waits for this answer.
    void this.subscriber?.unsubscribe(CHANNEL_PREFIX + storeId).catch(() => undefined);
  }

  private connection(): Redis {
    if (this.subscriber) return this.subscriber;
    // The ready check sends INFO, which a connection already in subscribe mode rejects.
    const subscriber = this.valkey.connection.duplicate({ enableReadyCheck: false });
    subscriber.on('error', () => this.logger.error('Valkey subscriber connection failed'));
    subscriber.on('message', (channel: string, message: string) => {
      const parsed = signalMessageSchema.safeParse(safeJson(message));
      if (!parsed.success) return;
      const [visitorId, signal] = parsed.data;
      const forVisitor = this.listeners.get(channel.slice(CHANNEL_PREFIX.length))?.get(visitorId);
      for (const listener of forVisitor ?? []) listener(signal);
    });
    this.subscriber = subscriber;
    return subscriber;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
