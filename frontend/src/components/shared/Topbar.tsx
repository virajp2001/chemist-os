'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Bell, CalendarDays, LayoutGrid, LogOut, Menu, Moon, Search, Sun } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { signOut, useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetClose, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { useTheme } from 'next-themes';
import { useNotifications } from '@/hooks/useNotifications';
import { navItems } from '@/lib/navigation';
import type { UserRole } from '@/types/navigation';
import { cn } from '@/lib/utils';

function formatNotificationDate(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Just now';
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const subscribeNoop = () => () => {};

export function Topbar() {
  const { data } = useSession();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  // true only after hydration, so the theme icon never mismatches the server render.
  const isMounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const { notifications, unreadCount, isLoading, markAsRead, markAllAsRead } = useNotifications();
  const role = (data?.user?.role as UserRole | undefined) ?? 'ADMIN';
  const items = navItems.filter((item) => item.roles.includes(role));

  const handleLogout = async () => {
    await signOut({ callbackUrl: '/login' });
  };

  return (
    <header className="flex h-16 items-center gap-2 border-b border-border/60 bg-background/70 px-3 backdrop-blur sm:gap-4 sm:px-6">
      <div className="flex items-center gap-2">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="lg:hidden" aria-label="Open menu">
              <Menu className="h-4 w-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[86vw] max-w-[320px] p-0">
            <div className="flex h-full flex-col">
              <div className="border-b border-border/60 bg-gradient-to-br from-emerald-600/90 via-cyan-600/70 to-slate-900/80 p-4 text-white">
                <div className="text-xs uppercase tracking-[0.3em] text-white/70">MediDukan</div>
                <div className="mt-2 text-lg font-semibold">Medical Shop Suite</div>
                <div className="mt-1 text-xs text-white/70">Role: {role}</div>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto p-3">
                {items.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <SheetClose asChild key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
                          active
                            ? 'bg-emerald-600 text-white'
                            : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                        )}
                      >
                        <LayoutGrid className="h-4 w-4" />
                        {item.label}
                      </Link>
                    </SheetClose>
                  );
                })}
              </nav>
            </div>
          </SheetContent>
        </Sheet>
        <div>
          <div className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Overview</div>
          <div className="text-base font-semibold sm:text-lg">Dashboard</div>
        </div>
      </div>

      <div className="ml-6 hidden w-[380px] items-center gap-2 rounded-full border border-border/60 bg-card/70 px-3 py-1.5 md:flex">
        <Search className="h-4 w-4 text-muted-foreground" />
        <Input
          className="h-7 border-0 bg-transparent px-0 text-sm focus-visible:ring-0"
          placeholder="Search invoice, customer, medicine..."
        />
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <div className="hidden items-center gap-2 text-xs text-muted-foreground md:flex">
          <CalendarDays className="h-4 w-4" />
          Today
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label="Toggle theme"
        >
          {isMounted ? (
            theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" className="relative" aria-label="Open notifications">
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[calc(100vw-2rem)] max-w-[360px] space-y-3 p-0">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="text-sm font-semibold">Notifications</div>
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{unreadCount} unread</Badge>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    markAllAsRead();
                    toast.success('All notifications marked as read');
                  }}
                >
                  Mark all
                </Button>
              </div>
            </div>
            <div className="max-h-80 space-y-2 overflow-y-auto px-4 pb-2">
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading notifications...</p>
              ) : notifications.length === 0 ? (
                <p className="text-sm text-muted-foreground">No notifications right now.</p>
              ) : (
                notifications.slice(0, 8).map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => markAsRead(notification.id)}
                    className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                      notification.read
                        ? 'border-border/60 bg-background'
                        : 'border-amber-400/40 bg-amber-50/40 dark:bg-amber-950/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">{notification.title}</p>
                        <p className="text-xs text-muted-foreground">{notification.message}</p>
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {formatNotificationDate(notification.createdAt)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
            <div className="flex items-center justify-between border-t px-4 py-3">
              <Button asChild variant="ghost" size="sm">
                <Link href="/alerts">View all alerts</Link>
              </Button>
            </div>
          </PopoverContent>
        </Popover>
        <Button variant="outline" size="sm" onClick={handleLogout} className="gap-2 px-2 sm:px-3">
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Logout</span>
        </Button>
        <div className="hidden text-right text-xs sm:block">
          <div className="text-muted-foreground">Signed in as</div>
          <div className="font-semibold text-foreground">{data?.user?.name ?? 'Admin'}</div>
        </div>
      </div>
    </header>
  );
}
