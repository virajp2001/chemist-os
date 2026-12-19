export type UserRole = 'ADMIN' | 'PHARMACIST' | 'CASHIER';

export type NavItem = {
  label: string;
  href: string;
  roles: UserRole[];
};
