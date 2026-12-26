import { describe, expect, it } from 'vitest';
import { curationItemSchema, shopSkuFeedRowSchema } from '@chemist/contracts';
import { newId } from '@chemist/domain';
import { type ShopAccess } from '../src/modules/identity/auth.guard.js';
import { toCurationItem } from '../src/modules/inventory/curation.service.js';
import { canChangeActive, normaliseLocalName } from '../src/modules/inventory/inventory.service.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const access = (role: ShopAccess['role'], isPharmacist = false): ShopAccess => ({
  shopId: newId(),
  membershipId: newId(),
  role,
  isPharmacist
});

describe('local item names', () => {
  it.each([
    ['Dolo 650', 'Dolo 650'],
    ['  Dolo   650 ', 'Dolo 650'],
    ['Dolo\t650\n', 'Dolo 650'],
    ['Gaon  Ki  Dawa', 'Gaon Ki Dawa']
  ])('folds spacing in %j', (input, expected) => {
    expect(normaliseLocalName(input)).toBe(expected);
  });
});

describe('who may deactivate or reactivate an item', () => {
  it('owner or the verified pharmacist only', () => {
    expect(canChangeActive(access('OWNER'))).toBe(true);
    expect(canChangeActive(access('STAFF'))).toBe(false);
    expect(canChangeActive(access('PHARMACIST'))).toBe(false); // the role alone is not the registered duty
    expect(canChangeActive(access('PHARMACIST', true))).toBe(true);
    expect(canChangeActive(access('STAFF', true))).toBe(true);
    expect(canChangeActive(access('AGENT_TEMP'))).toBe(false);
  });
});

describe('curation item mapping', () => {
  it('produces the contract shape', () => {
    const row = {
      shopId: newId(),
      id: newId(),
      shopSkuId: newId(),
      proposedName: 'Gaon Balm',
      proposedManufacturer: null,
      proposedPackLabel: '25 g',
      proposedComposition: null,
      gtin: null,
      unitsPerPack: 25,
      baseUnit: 'G' as const,
      state: 'PROPOSED' as const,
      linkBrandProductId: null,
      linkProposedBy: null,
      linkProposedAt: null,
      decidedBy: null,
      decidedAt: null,
      rejectReason: null,
      rejectNote: 'internal note',
      createdAt: new Date('2026-12-26T05:00:00.000Z')
    };
    const item = toCurationItem(row);
    expect(curationItemSchema.parse(item)).toEqual(item);
    expect(item).not.toHaveProperty('rejectNote');
  });
});

describe('feed allow-list', () => {
  it('the migration publishes exactly the columns of the contract feed row', () => {
    const sql = readFileSync(
      join(import.meta.dirname, '..', 'prisma', 'migrations', '20261226000000_r1_inventory_curation', 'migration.sql'),
      'utf8'
    );
    const call = /sync\.capture_change\('shop_id', 'shop_sku',([^)]*)\)/.exec(sql);
    expect(call).not.toBeNull();
    const columns = [...call![1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(columns.sort()).toEqual(Object.keys(shopSkuFeedRowSchema.shape).sort());
  });
});
