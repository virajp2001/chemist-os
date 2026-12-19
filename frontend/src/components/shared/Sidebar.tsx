'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutGrid,
  Pill,
  ShoppingCart,
  Users,
  ClipboardList,
  Truck,
  FileSpreadsheet,
  Settings,
  Bell,
  Wallet,
  CreditCard,
  UserCog
} from 'lucide-react';
import { navItems } from '@/lib/navigation';
import type { UserRole } from '@/types/navigation';
import { useSession } from 'next-auth/react';
import { cn } from '@/lib/utils';

const DEFAULT_ROLE: UserRole = 'ADMIN';
const iconMap = {
  Dashboard: LayoutGrid,
  Stock: Pill,
  'Stock Add': Pill,
  POS: ShoppingCart,
  Inventory: Pill,
  Sales: ShoppingCart,
  Customers: Users,
  Prescriptions: ClipboardList,
  Suppliers: Truck,
  'Purchase Orders': Truck,
  Reports: FileSpreadsheet,
  Alerts: Bell,
  Expenses: Wallet,
  Payments: CreditCard,
  Users: UserCog,
  Settings: Settings
};

type SidebarProps = {
  className?: string;
};

export function Sidebar({ className }: SidebarProps) {
  const { data } = useSession();
  const pathname = usePathname();
  const role = (data?.user?.role as UserRole | undefined) ?? DEFAULT_ROLE;
  const items = navItems.filter((item) => item.roles.includes(role));

  return (
    <aside
      className={cn(
        'flex w-72 shrink-0 flex-col gap-6 border-r border-border/60 bg-card/80 px-6 py-6 backdrop-blur',
        className
      )}
    >
      <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-emerald-600/90 via-cyan-600/70 to-slate-900/80 p-4 text-white">
        <div className="text-xs uppercase tracking-[0.3em] text-white/70">MediDukan</div>
        <div className="mt-2 text-lg font-semibold">Medical Shop Suite</div>
        <div className="mt-1 text-xs text-white/70">Role: {role}</div>
      </div>

      <nav className="space-y-2">
        {items.map((item) => {
          const Icon = iconMap[item.label as keyof typeof iconMap] ?? LayoutGrid;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition',
                active
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto rounded-2xl border border-dashed border-border/60 bg-muted/40 p-4 text-xs text-muted-foreground">
        Keep stock updated to avoid expiry losses. Alerts appear on the dashboard.
      </div>
    </aside>
  );
}
