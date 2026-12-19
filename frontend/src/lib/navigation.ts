import type { NavItem } from '@/types/navigation';

export const navItems: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', roles: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { label: 'Stock', href: '/dashboard/stock', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Stock Add', href: '/dashboard/stock/add', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'POS', href: '/dashboard/pos', roles: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { label: 'Inventory', href: '/inventory', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Sales', href: '/sales', roles: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { label: 'Customers', href: '/customers', roles: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { label: 'Prescriptions', href: '/prescriptions', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Suppliers', href: '/suppliers', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Purchase Orders', href: '/purchases', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Reports', href: '/reports', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Alerts', href: '/alerts', roles: ['ADMIN', 'PHARMACIST'] },
  { label: 'Expenses', href: '/expenses', roles: ['ADMIN'] },
  { label: 'Payments', href: '/payments', roles: ['ADMIN', 'CASHIER'] },
  { label: 'Users', href: '/users', roles: ['ADMIN'] },
  { label: 'Settings', href: '/settings', roles: ['ADMIN'] }
];
