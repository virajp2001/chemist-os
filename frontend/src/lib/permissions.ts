import type { UserRole } from '@/types/navigation';

export const DISCOUNT_LIMITS: Record<UserRole, number> = {
  ADMIN: 100, // unlimited
  PHARMACIST: 15, // max 15%
  CASHIER: 5 // max 5%
};

export const PERMISSIONS: Record<UserRole, string[]> = {
  ADMIN: ['*'], // all permissions

  PHARMACIST: [
    'pos.view',
    'pos.sale',
    'pos.hold',
    'pos.return',
    'pos.rx_override',
    'pos.discount.extended',
    'shift.start',
    'shift.end',
    'stock.view',
    'stock.add',
    'stock.edit',
    'customer.view',
    'customer.add',
    'prescription.upload'
  ],

  CASHIER: ['pos.view', 'pos.sale', 'pos.hold', 'pos.return', 'shift.start', 'shift.end', 'stock.view']
};

/**
 * Check if a user role has a specific permission
 */
export function hasPermission(role: UserRole, permission: string): boolean {
  if (role === 'ADMIN') return true;

  const rolePermissions = PERMISSIONS[role];
  if (!rolePermissions) return false;

  return rolePermissions.includes(permission) || rolePermissions.includes('*');
}

/**
 * Get max discount percentage for a role
 */
export function getDiscountLimit(role: UserRole): number {
  return DISCOUNT_LIMITS[role] ?? 0;
}

/**
 * Check if discount percent exceeds role limit
 */
export function isDiscountWithinLimit(role: UserRole, discountPercent: number): boolean {
  const limit = getDiscountLimit(role);
  return limit === 100 || discountPercent <= limit;
}

/**
 * Get required approvals for a discount
 */
export function requiresDiscountApproval(role: UserRole, discountPercent: number): boolean {
  if (role === 'ADMIN') return false;
  return discountPercent > getDiscountLimit(role);
}
