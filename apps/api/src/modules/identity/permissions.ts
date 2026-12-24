import { type MembershipRole } from '@chemist/contracts';

/**
 * What each shop role may do. Resolved on the server from the membership row, never from the client.
 * Statutory duties follow the Drugs and Cosmetics Rules: only a registered pharmacist signs off
 * prescription (Rx) and H1/X dispensing. That duty comes from an ops-verified registration on record
 * for the member, never from a role an owner can hand out.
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
  'rx.signoff',
  /** Offline sync of a shop device. Not for AGENT_TEMP: the feed carries shop data. */
  'sync.use'
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const DAILY_COUNTER_WORK: Permission[] = ['shop.view', 'billing.create', 'stock.in', 'khata.write', 'sync.use'];

const ROLE_PERMISSIONS: Record<MembershipRole, ReadonlySet<Permission>> = {
  OWNER: new Set([
    ...DAILY_COUNTER_WORK,
    'shop.manage',
    'shop.onboard',
    'staff.manage',
    'registers.view',
    'reports.view'
  ]),
  // Rx sign-off is not in any role: it comes only from a verified pharmacist registration (below).
  PHARMACIST: new Set([...DAILY_COUNTER_WORK, 'registers.view', 'reports.view']),
  STAFF: new Set(DAILY_COUNTER_WORK),
  /** Field agent (Dukaan Mitra) helping a chemist sign up: onboarding only, no shop data. */
  AGENT_TEMP: new Set(['shop.view', 'shop.onboard'])
};

/** Duties that come from being the verified registered pharmacist on record, whatever the role. */
const PHARMACIST_DUTIES: Permission[] = ['rx.signoff', 'registers.view'];

/**
 * `isPharmacist`: the member has an active, ops-verified pharmacist record in this shop. In village
 * stores the owner is very often the pharmacist; they then get the statutory duties as well.
 */
export function can(role: MembershipRole, permission: Permission, isPharmacist = false): boolean {
  return ROLE_PERMISSIONS[role].has(permission) || (isPharmacist && PHARMACIST_DUTIES.includes(permission));
}

export function permissionsOf(role: MembershipRole, isPharmacist = false): Permission[] {
  return PERMISSIONS.filter((p) => can(role, p, isPharmacist));
}
