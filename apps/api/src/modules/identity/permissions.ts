import { type MembershipRole } from '@chemist/contracts';

/**
 * What each shop role may do. Resolved on the server from the membership row, never from the client.
 * Statutory duties follow the Drugs and Cosmetics Rules: only a registered pharmacist signs off
 * prescription (Rx) and H1/X dispensing, even when the owner is someone else.
 */
export const PERMISSIONS = [
  'shop.view',
  'shop.manage',
  'shop.onboard',
  'staff.manage',
  'billing.create',
  'stock.in',
  'khata.write',
  'registers.view',
  'reports.view',
  'rx.signoff'
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const DAILY_COUNTER_WORK: Permission[] = ['shop.view', 'billing.create', 'stock.in', 'khata.write'];

const ROLE_PERMISSIONS: Record<MembershipRole, ReadonlySet<Permission>> = {
  OWNER: new Set([
    ...DAILY_COUNTER_WORK,
    'shop.manage',
    'shop.onboard',
    'staff.manage',
    'registers.view',
    'reports.view'
  ]),
  PHARMACIST: new Set([...DAILY_COUNTER_WORK, 'registers.view', 'reports.view', 'rx.signoff']),
  STAFF: new Set(DAILY_COUNTER_WORK),
  /** Field agent (Dukaan Mitra) helping a chemist sign up: onboarding only, no shop data. */
  AGENT_TEMP: new Set(['shop.view', 'shop.onboard'])
};

export function can(role: MembershipRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function permissionsOf(role: MembershipRole): Permission[] {
  return PERMISSIONS.filter((p) => ROLE_PERMISSIONS[role].has(p));
}
