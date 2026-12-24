'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api-client';

const READ_NOTIFICATIONS_KEY = 'mms.readNotifications.v1';

type ExpiredAlert = {
  batchId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  quantityLeft: number;
};

type ExpiringSoonAlert = {
  batchId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  quantityLeft: number;
  daysUntilExpiry: number;
};

type LowStockAlert = {
  medicineId: string;
  name: string;
  currentStock: number;
  minStockLevel: number;
};

type AlertsData = {
  expired: ExpiredAlert[];
  expiringSoon: ExpiringSoonAlert[];
  lowStock: LowStockAlert[];
};

export type NotificationItem = {
  id: string;
  title: string;
  message: string;
  type: 'expired' | 'expiringSoon' | 'lowStock';
  severity: 'critical' | 'warning';
  createdAt: string;
  read: boolean;
};

function loadReadIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(READ_NOTIFICATIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return new Set();
  }
}

function persistReadIds(readIds: Set<string>) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(READ_NOTIFICATIONS_KEY, JSON.stringify(Array.from(readIds)));
}

function buildNotifications(data: AlertsData, readIds: Set<string>): NotificationItem[] {
  const expiredItems: NotificationItem[] = data.expired.map((item) => {
    const id = `expired-${item.batchId}`;
    return {
      id,
      title: `${item.medicineName} batch expired`,
      message: `Batch ${item.batchNumber} has ${item.quantityLeft} units expired.`,
      type: 'expired',
      severity: 'critical',
      createdAt: item.expiryDate,
      read: readIds.has(id)
    };
  });

  const expiringItems: NotificationItem[] = data.expiringSoon.map((item) => {
    const id = `expiring-${item.batchId}`;
    return {
      id,
      title: `${item.medicineName} expiring soon`,
      message: `Batch ${item.batchNumber} expires in ${item.daysUntilExpiry} day(s).`,
      type: 'expiringSoon',
      severity: 'warning',
      createdAt: item.expiryDate,
      read: readIds.has(id)
    };
  });

  const lowStockItems: NotificationItem[] = data.lowStock.map((item) => {
    const id = `stock-${item.medicineId}`;
    return {
      id,
      title: `${item.name} low stock`,
      message: `${item.currentStock} left, minimum required ${item.minStockLevel}.`,
      type: 'lowStock',
      severity: 'warning',
      createdAt: new Date().toISOString(),
      read: readIds.has(id)
    };
  });

  return [...expiredItems, ...expiringItems, ...lowStockItems].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function useNotifications() {
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const data = await api.get<AlertsData>('/api/dashboard/alerts');
      setNotifications(buildNotifications(data, readIds));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [readIds]);

  useEffect(() => {
    const storedReadIds = loadReadIds();
    setReadIds(storedReadIds);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 60000);
    return () => clearInterval(timer);
  }, [refresh]);

  const markAsRead = useCallback((id: string) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      persistReadIds(next);
      return next;
    });
    setNotifications((prev) =>
      prev.map((notification) => (notification.id === id ? { ...notification, read: true } : notification))
    );
  }, []);

  const markAllAsRead = useCallback(() => {
    setReadIds((prev) => {
      const next = new Set(prev);
      notifications.forEach((item) => next.add(item.id));
      persistReadIds(next);
      return next;
    });
    setNotifications((prev) => prev.map((notification) => ({ ...notification, read: true })));
  }, [notifications]);

  const unreadCount = useMemo(() => notifications.filter((notification) => !notification.read).length, [notifications]);

  return {
    notifications,
    unreadCount,
    isLoading,
    error,
    refresh,
    markAsRead,
    markAllAsRead
  };
}
