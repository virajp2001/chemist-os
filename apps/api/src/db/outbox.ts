import { type Tx } from './client.js';

export interface OutboxEventInput {
  /** Dotted event name, e.g. "shop.created". */
  topic: string;
  shopId?: string | null;
  /** No personal data beyond IDs: events fan out to other modules and services. */
  payload: Record<string, unknown>;
}

/**
 * Record an event in the same transaction as the change that caused it. If the transaction
 * rolls back, the event disappears with it; the relay worker publishes committed events.
 * Raw INSERT on purpose: the API role may insert into the outbox but not read it.
 */
export async function enqueueEvent(tx: Tx, event: OutboxEventInput): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO platform.outbox (shop_id, topic, payload)
    VALUES (${event.shopId ?? null}::uuid, ${event.topic}, ${JSON.stringify(event.payload)}::jsonb)`;
}
