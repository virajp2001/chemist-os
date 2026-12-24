import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { newId } from '@chemist/domain';
import { createDb, type Db } from '../../src/db/client.js';
import { withShop } from '../../src/db/tenancy.js';

/** Prisma client connected as the restricted application role (RLS applies). */
export function appDb(poolSize = 20): Db {
  return createDb(inject('appUrl'), poolSize);
}

/** Superuser connection for catalog checks and tamper simulations. Not used by application code. */
export async function ownerClient(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: inject('ownerUrl') });
  await client.connect();
  return client;
}

export interface TestShop {
  shopId: string;
  personId: string;
  membershipId: string;
}

/** Create an owner and a shop the way onboarding will: inside the new shop's own tenant context. */
export async function createShop(db: Db, name = 'Test Medical Store'): Promise<TestShop> {
  const shopId = newId();
  const personId = newId();
  const membershipId = newId();
  await db.person.create({
    data: { id: personId, phoneHash: new Uint8Array(randomBytes(32)), phoneCiphertext: new Uint8Array(randomBytes(24)) }
  });
  await withShop(db, shopId, async (tx) => {
    await tx.shop.create({
      data: {
        id: shopId,
        name,
        tier: 'VILLAGE',
        addressLine: 'Main road',
        pincode: '221001',
        stateCode: 'UP',
        districtLgdCode: 170
      }
    });
    await tx.membership.create({ data: { shopId, id: membershipId, personId, role: 'OWNER' } });
  });
  return { shopId, personId, membershipId };
}

export async function addLicence(db: Db, shopId: string, licenceNo = `UP-${newId().slice(-8)}`): Promise<string> {
  const id = newId();
  await withShop(db, shopId, (tx) =>
    tx.drugLicence.create({
      data: { shopId, id, form: 'FORM_20', licenceNo, issuingState: 'UP', validTo: new Date('2030-12-31') }
    })
  );
  return id;
}
