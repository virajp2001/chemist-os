import { describe, expect, it } from 'vitest';
import { getDiscountLimit, hasPermission, isDiscountWithinLimit, requiresDiscountApproval } from '@/lib/permissions';

describe('hasPermission', () => {
  it('grants everything to ADMIN', () => {
    expect(hasPermission('ADMIN', 'anything.at.all')).toBe(true);
  });

  it('lets PHARMACIST manage stock but not CASHIER', () => {
    expect(hasPermission('PHARMACIST', 'stock.add')).toBe(true);
    expect(hasPermission('CASHIER', 'stock.add')).toBe(false);
  });

  it('lets CASHIER sell, hold, return and run shifts', () => {
    for (const p of ['pos.sale', 'pos.hold', 'pos.return', 'shift.start', 'shift.end']) {
      expect(hasPermission('CASHIER', p)).toBe(true);
    }
  });

  it('denies unknown permissions to non-admins', () => {
    expect(hasPermission('PHARMACIST', 'users.delete')).toBe(false);
  });
});

describe('discount limits', () => {
  it.each([
    ['CASHIER', 5],
    ['PHARMACIST', 15],
    ['ADMIN', 100]
  ] as const)('%s may give up to %i%%', (role, limit) => {
    expect(getDiscountLimit(role)).toBe(limit);
  });

  it('requires approval only above the role limit', () => {
    expect(requiresDiscountApproval('CASHIER', 5)).toBe(false);
    expect(requiresDiscountApproval('CASHIER', 6)).toBe(true);
    expect(requiresDiscountApproval('PHARMACIST', 15)).toBe(false);
    expect(requiresDiscountApproval('ADMIN', 90)).toBe(false);
  });

  it('isDiscountWithinLimit matches the limits', () => {
    expect(isDiscountWithinLimit('PHARMACIST', 16)).toBe(false);
    expect(isDiscountWithinLimit('ADMIN', 100)).toBe(true);
  });
});
