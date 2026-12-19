'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Printer, ShoppingCart, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDashboardStats, useSalesChart, useAlerts, useRecentSales, useTopMedicines } from '@/hooks/useDashboard';
import { useCountUp } from '@/hooks/useCountUp';
import { formatCurrency } from '@/lib/utils/currency';
import type { StockEntry } from '@/types';
import { api } from '@/lib/api-client';

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const fetchTodayStock = () => api.get<StockEntry[]>('/api/stock/today');

export default function DashboardPage() {
  const { data: session } = useSession();
  const { data: stats } = useDashboardStats();
  const [chartPeriod, setChartPeriod] = useState<'7d' | '30d' | '3m'>('7d');
  const { data: chartData, isLoading: chartLoading } = useSalesChart(chartPeriod);
  const { data: alerts, isLoading: alertsLoading } = useAlerts();
  const { data: recentSales, isLoading: recentLoading } = useRecentSales();
  const { data: topMedicines, isLoading: topLoading } = useTopMedicines();

  const todayStockQuery = useQuery({
    queryKey: ['today-stock-entries'],
    queryFn: fetchTodayStock,
    staleTime: 30000,
    refetchInterval: 30000
  });

  const todaySales = useCountUp(stats?.todaySales || 0);
  const cashInHand = useCountUp((stats?.cashTotal || 0) + (stats?.upiTotal || 0));
  const todayProfit = useCountUp(stats?.todayProfit || 0);
  const stockValue = useCountUp(stats?.totalStockValue || 0);

  const salesDeltaPercent = useMemo(() => {
    const yesterday = Number(stats?.yesterdaySales ?? 0);
    if (yesterday <= 0) return Number(stats?.todaySales ?? 0) > 0 ? 100 : 0;
    return Math.round(((Number(stats?.todaySales ?? 0) - yesterday) / yesterday) * 100 * 10) / 10;
  }, [stats?.todaySales, stats?.yesterdaySales]);

  const todayItemsSold = useMemo(
    () => (recentSales ?? []).reduce((sum, sale) => sum + Number(sale.itemsCount || 0), 0),
    [recentSales]
  );

  const totalAlerts =
    (alerts?.expired?.length ?? 0) + (alerts?.expiringSoon?.length ?? 0) + (alerts?.lowStock?.length ?? 0);
  const formattedDate = format(new Date(), 'EEEE, d MMM yyyy');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {getGreeting()}, {session?.user?.name || 'User'}
          </h1>
          <p className="text-sm text-muted-foreground">Live operations summary for {formattedDate}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <Printer className="mr-2 h-4 w-4" />
            Print Report
          </Button>
          <Button asChild size="sm" className="bg-green-600 hover:bg-green-700">
            <Link href="/dashboard/pos">
              <Zap className="mr-2 h-4 w-4" />
              Quick Sale
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-muted-foreground">Today&apos;s Sales</p>
            <p className="text-2xl font-bold">{formatCurrency(todaySales)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{stats?.todayBills ?? 0} bills generated</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-muted-foreground">Collected (Cash + UPI)</p>
            <p className="text-2xl font-bold">{formatCurrency(cashInHand)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Cash {formatCurrency(stats?.cashTotal ?? 0)} | UPI {formatCurrency(stats?.upiTotal ?? 0)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-muted-foreground">Today&apos;s Profit</p>
            <p className="text-2xl font-bold">{formatCurrency(todayProfit)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Credit sales {formatCurrency(stats?.creditTotal ?? 0)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-sm text-muted-foreground">Stock Value</p>
            <p className="text-2xl font-bold">{formatCurrency(stockValue)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{stats?.uniqueMedicines ?? 0} active medicines</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Sales Trend</CardTitle>
              <div className="flex gap-2">
                {(['7d', '30d', '3m'] as const).map((period) => (
                  <Button
                    key={period}
                    variant={chartPeriod === period ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setChartPeriod(period)}
                  >
                    {period === '7d' ? '7D' : period === '30d' ? '30D' : '3M'}
                  </Button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {chartLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={chartData ?? []}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis />
                  <Tooltip />
                  <Area type="monotone" dataKey="sales" stroke="#16a34a" fill="#16a34a" fillOpacity={0.3} />
                  <Area type="monotone" dataKey="profit" stroke="#0284c7" fill="#0284c7" fillOpacity={0.25} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Medicines</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {topLoading
              ? Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-14 w-full" />)
              : (topMedicines ?? []).slice(0, 8).map((medicine, index) => {
                  const maxRevenue = topMedicines?.[0]?.revenue || 1;
                  const progress = (medicine.revenue / maxRevenue) * 100;
                  return (
                    <div key={medicine.medicineId} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">
                          {index + 1}. {medicine.name}
                        </span>
                        <span>{formatCurrency(medicine.revenue)}</span>
                      </div>
                      <Progress value={progress} className="h-1.5" />
                    </div>
                  );
                })}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Alerts</CardTitle>
              <Badge variant={totalAlerts > 0 ? 'destructive' : 'secondary'}>{totalAlerts}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {alertsLoading ? <Skeleton className="h-24 w-full" /> : null}
            {!alertsLoading && totalAlerts === 0 ? (
              <p className="text-sm text-muted-foreground">No active alerts.</p>
            ) : null}
            {(alerts?.expired ?? []).slice(0, 3).map((item) => (
              <div key={item.batchId} className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm">
                {item.medicineName} expired on {format(new Date(item.expiryDate), 'dd MMM yyyy')}
              </div>
            ))}
            {(alerts?.expiringSoon ?? []).slice(0, 3).map((item) => (
              <div key={item.batchId} className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm">
                {item.medicineName} expires in {item.daysUntilExpiry} day(s)
              </div>
            ))}
            {(alerts?.lowStock ?? []).slice(0, 3).map((item) => (
              <div key={item.medicineId} className="rounded-md border border-yellow-200 bg-yellow-50 px-3 py-2 text-sm">
                {item.name}: {item.currentStock} left (min {item.minStockLevel})
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Sales</CardTitle>
          </CardHeader>
          <CardContent>
            {recentLoading ? (
              <Skeleton className="h-52 w-full" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(recentSales ?? []).slice(0, 8).map((sale) => (
                    <TableRow key={sale.id}>
                      <TableCell className="font-mono text-xs">{sale.billNumber}</TableCell>
                      <TableCell>{sale.customerName}</TableCell>
                      <TableCell>{formatCurrency(sale.totalAmount)}</TableCell>
                      <TableCell>{format(new Date(sale.createdAt), 'HH:mm')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Today Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span>Bills</span>
              <span>{stats?.todayBills ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Items Sold</span>
              <span>{todayItemsSold}</span>
            </div>
            <div className="flex justify-between">
              <span>Sales vs Yesterday</span>
              <span>{salesDeltaPercent}%</span>
            </div>
            <div className="flex justify-between">
              <span>Low Stock</span>
              <span>{stats?.lowStockCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Expiring Soon</span>
              <span>{stats?.expiringSoonCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Expired</span>
              <span>{stats?.expiredCount ?? 0}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Stock Received Today</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {todayStockQuery.isLoading ? <Skeleton className="h-20 w-full" /> : null}
            {!todayStockQuery.isLoading && (todayStockQuery.data?.length ?? 0) === 0 ? (
              <p className="text-muted-foreground">No stock entries today.</p>
            ) : null}
            {(todayStockQuery.data ?? []).slice(0, 5).map((entry) => (
              <div key={entry.id} className="rounded border px-3 py-2">
                <div className="font-medium">{entry.medicineName}</div>
                <div className="text-xs text-muted-foreground">
                  +{entry.quantityReceived} {entry.unitType} | Batch {entry.batchNumber}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Button asChild className="h-16 flex-col gap-1">
              <Link href="/dashboard/pos">
                <ShoppingCart className="h-4 w-4" />
                New Sale
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-16 flex-col gap-1">
              <Link href="/dashboard/stock/add">Add Stock</Link>
            </Button>
            <Button asChild variant="outline" className="h-16 flex-col gap-1">
              <Link href="/customers">Customers</Link>
            </Button>
            <Button asChild variant="outline" className="h-16 flex-col gap-1">
              <Link href="/reports">Reports</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
