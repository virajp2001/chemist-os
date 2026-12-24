import { newId, type IndianMobile } from '@chemist/domain';
import { Prisma } from '../../generated/prisma/client.js';
import { type Db, type Tx } from '../../db/client.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';

/** People are global (not shop-owned): no tenant context needed. Lookup is by the phone blind index. */
export async function findOrCreatePerson(db: Db | Tx, crypto: PiiCrypto, phone: IndianMobile) {
  const phoneHash = crypto.blindIndex(phone);
  const existing = await db.person.findUnique({ where: { phoneHash } });
  if (existing) return existing;
  try {
    return await db.person.create({
      data: { id: newId(), phoneHash, phoneCiphertext: crypto.encrypt(phone) }
    });
  } catch (err) {
    // Two first logins for the same number at once: the other request created it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return db.person.findUniqueOrThrow({ where: { phoneHash } });
    }
    throw err;
  }
}

export const getPerson = (db: Db | Tx, id: string) => db.person.findUnique({ where: { id } });

export interface NewSession {
  id: string;
  personId: string;
  refreshHash: Uint8Array<ArrayBuffer>;
  expiresAt: Date;
  deviceId?: string | undefined;
  deviceName?: string | undefined;
  userAgent?: string | undefined;
}

export const createSession = (db: Db, s: NewSession) =>
  db.session.create({
    data: {
      id: s.id,
      personId: s.personId,
      refreshHash: s.refreshHash,
      expiresAt: s.expiresAt,
      deviceId: s.deviceId ?? null,
      deviceName: s.deviceName ?? null,
      userAgent: s.userAgent?.slice(0, 200) ?? null
    }
  });

export const getSession = (db: Db, id: string) => db.session.findUnique({ where: { id } });

/**
 * Compare-and-swap rotation: succeeds only if the refresh hash is still `expectedHash`, so two
 * concurrent refreshes can never both rotate from the same token. Returns false if it lost the race.
 */
export async function rotateSession(
  db: Db,
  id: string,
  expectedHash: Uint8Array<ArrayBuffer>,
  next: { refreshHash: Uint8Array<ArrayBuffer>; prevRefreshHash: Uint8Array<ArrayBuffer>; expiresAt: Date }
): Promise<boolean> {
  const now = new Date();
  const { count } = await db.session.updateMany({
    where: { id, refreshHash: expectedHash, revokedAt: null },
    data: { ...next, rotatedAt: now, lastUsedAt: now }
  });
  return count === 1;
}

export const revokeSession = (db: Db | Tx, id: string, reason: string) =>
  db.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });

/** Log out everywhere: bump token_version (kills every access token) and revoke every session. */
export async function revokeAllSessions(db: Db, personId: string, reason: string): Promise<number> {
  return db.$transaction(async (tx) => {
    const person = await tx.person.update({
      where: { id: personId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true }
    });
    await tx.session.updateMany({
      where: { personId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason }
    });
    return person.tokenVersion;
  });
}
