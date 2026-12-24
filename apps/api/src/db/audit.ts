import { createHash } from 'node:crypto';
import { type Prisma } from '../generated/prisma/client.js';
import { type Tx } from './client.js';

/** prev_hash of the first entry in every shop's chain. */
export const GENESIS_HASH: Buffer = Buffer.alloc(32);

/** JSON-safe audit payload. Never put phone numbers, PINs, OTPs or prescription content here. */
export type AuditData = Record<string, string | number | boolean | null | string[] | Record<string, unknown>>;

export interface AuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  actorPersonId?: string | null;
  data?: AuditData;
  occurredAt?: Date;
}

interface HashedFields {
  shopId: string;
  seq: bigint;
  occurredAt: Date;
  actorPersonId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  data: unknown;
}

/** JSON with object keys sorted at every level, so the same content always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** sha256(prev_hash ‖ canonical entry). Changing any field of any entry breaks every later hash. */
export function computeAuditHash(prevHash: Uint8Array, entry: HashedFields): Buffer {
  const material = canonicalJson({
    shopId: entry.shopId,
    seq: entry.seq.toString(),
    occurredAt: entry.occurredAt.toISOString(),
    actorPersonId: entry.actorPersonId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    data: entry.data
  });
  return createHash('sha256').update(prevHash).update(material, 'utf8').digest();
}

/**
 * Append one entry to the shop's audit chain. Must run inside withShop(), in the same
 * transaction as the change it records, so the change and its audit entry commit together.
 * The audit_head row lock serialises concurrent appends for the same shop.
 */
export async function appendAudit(tx: Tx, shopId: string, input: AuditInput): Promise<{ seq: bigint; hash: Buffer }> {
  await tx.$executeRaw`
    INSERT INTO platform.audit_head (shop_id, last_seq, last_hash, updated_at)
    VALUES (${shopId}::uuid, 0, ${GENESIS_HASH}, now())
    ON CONFLICT (shop_id) DO NOTHING`;
  const heads = await tx.$queryRaw<{ last_seq: bigint; last_hash: Uint8Array }[]>`
    SELECT last_seq, last_hash FROM platform.audit_head WHERE shop_id = ${shopId}::uuid FOR UPDATE`;
  const head = heads[0];
  if (!head) throw new Error('appendAudit: audit head not visible; is the tenant context set for this shop?');

  const seq = BigInt(head.last_seq) + 1n;
  const fields: HashedFields = {
    shopId,
    seq,
    // Stored with millisecond precision; hash the exact stored value.
    occurredAt: new Date(Math.trunc((input.occurredAt ?? new Date()).getTime())),
    actorPersonId: input.actorPersonId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    data: input.data ?? {}
  };
  const prevHash = Buffer.from(head.last_hash);
  const hash = computeAuditHash(prevHash, fields);

  await tx.auditEntry.create({
    data: {
      ...fields,
      data: fields.data as Prisma.InputJsonValue,
      prevHash: new Uint8Array(prevHash),
      hash: new Uint8Array(hash)
    }
  });
  await tx.$executeRaw`
    UPDATE platform.audit_head SET last_seq = ${seq}, last_hash = ${hash}, updated_at = now()
    WHERE shop_id = ${shopId}::uuid`;
  return { seq, hash };
}

export type ChainVerification =
  { valid: true; entries: number } | { valid: false; entries: number; brokenAtSeq: bigint; reason: string };

/** Recompute the shop's whole chain and compare it with the stored hashes and head. Run inside withShop(). */
export async function verifyAuditChain(tx: Tx, shopId: string, batchSize = 1_000): Promise<ChainVerification> {
  let expectedSeq = 1n;
  let prevHash: Uint8Array = GENESIS_HASH;
  let entries = 0;

  for (;;) {
    const batch = await tx.auditEntry.findMany({
      where: { shopId, seq: { gte: expectedSeq } },
      orderBy: { seq: 'asc' },
      take: batchSize
    });
    for (const e of batch) {
      const fail = (reason: string): ChainVerification => ({ valid: false, entries, brokenAtSeq: e.seq, reason });
      if (e.seq !== expectedSeq) return fail(`expected seq ${expectedSeq}`);
      if (!Buffer.from(e.prevHash).equals(Buffer.from(prevHash))) return fail('prev_hash does not match');
      const recomputed = computeAuditHash(prevHash, {
        shopId: e.shopId,
        seq: e.seq,
        occurredAt: e.occurredAt,
        actorPersonId: e.actorPersonId,
        action: e.action,
        entityType: e.entityType,
        entityId: e.entityId,
        data: e.data
      });
      if (!recomputed.equals(Buffer.from(e.hash))) return fail('content does not match hash');
      prevHash = e.hash;
      expectedSeq += 1n;
      entries += 1;
    }
    if (batch.length < batchSize) break;
  }

  const head = await tx.auditHead.findUnique({ where: { shopId } });
  const headSeq = head ? head.lastSeq : 0n;
  if (headSeq !== BigInt(entries) || (head && !Buffer.from(head.lastHash).equals(Buffer.from(prevHash)))) {
    return { valid: false, entries, brokenAtSeq: expectedSeq, reason: 'chain head does not match the last entry' };
  }
  return { valid: true, entries };
}
