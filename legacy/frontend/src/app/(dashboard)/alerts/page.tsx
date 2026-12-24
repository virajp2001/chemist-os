'use client';

import { Bell, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useNotifications } from '@/hooks/useNotifications';

function formatDateLabel(date: string) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return 'Just now';
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function AlertsPage() {
  const { notifications, unreadCount, isLoading, error, markAsRead, markAllAsRead, refresh } = useNotifications();

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Notifications & Alerts</h1>
          <p className="text-sm text-muted-foreground">
            Real-time expiry and low-stock notifications for your pharmacy.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{unreadCount} unread</Badge>
          <Button variant="outline" onClick={() => void refresh()} className="gap-2">
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
          <Button onClick={markAllAsRead}>Mark all as read</Button>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Total Notifications</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{notifications.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Unread</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-amber-600">{unreadCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Critical</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-rose-600">
              {notifications.filter((notification) => notification.severity === 'critical').length}
            </p>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Notifications</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? <p className="text-sm text-muted-foreground">Loading notifications...</p> : null}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {!isLoading && !error && notifications.length === 0 ? (
            <p className="text-sm text-muted-foreground">No notifications right now.</p>
          ) : null}
          {notifications.map((notification) => (
            <button
              key={notification.id}
              type="button"
              onClick={() => markAsRead(notification.id)}
              className={`flex w-full items-start justify-between gap-4 rounded-lg border px-4 py-3 text-left transition ${
                notification.read
                  ? 'border-border/60 bg-background'
                  : 'border-amber-400/50 bg-amber-50/40 dark:bg-amber-950/20'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-muted-foreground" />
                  <p className="text-sm font-medium">{notification.title}</p>
                  {!notification.read ? (
                    <Badge variant="outline" className="text-[10px]">
                      New
                    </Badge>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">{notification.message}</p>
              </div>
              <span className="text-xs text-muted-foreground">{formatDateLabel(notification.createdAt)}</span>
            </button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
