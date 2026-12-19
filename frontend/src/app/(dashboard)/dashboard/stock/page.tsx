'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { ColumnDef, flexRender, getCoreRowModel, getExpandedRowModel, useReactTable } from '@tanstack/react-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { formatInr } from '@/lib/utils/currency';
import { expiryStatus, stockStatus } from '@/lib/utils/stock';
import { apiFetch } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

type StockRow = {
  id: string;
  name: string;
  manufacturer?: string | null;
  category?: string;
  stockQuantity?: number;
  unitsPerPack?: number;
  minStockLevel?: number;
  expiryDate?: string;
  purchasePrice?: number;
  sellingPrice?: number;
  rackLocation?: string | null;
  createdAt?: string;
};

export default function StockDashboardPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const statsQuery = useQuery({
    queryKey: queryKeys.dashboard.stats,
    queryFn: () =>
      apiFetch<{ totalProducts: number; totalStockValue: number; lowStockItems: number; expiringSoon: number }>(
        '/api/dashboard/stats'
      )
  });

  const listQuery = useQuery({
    queryKey: ['stock-list', search, category, status, sortBy, sortOrder],
    queryFn: () =>
      apiFetch<{ items: StockRow[]; total: number }>(
        '/api/stock/list?' + new URLSearchParams({ search, category, status, sortBy, sortOrder })
      )
  });

  const columns = useMemo<ColumnDef<StockRow>[]>(
    () => [
      {
        header: 'Medicine',
        accessorKey: 'name',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.name}</div>
            <div className="text-xs text-muted-foreground">{row.original.manufacturer || 'Unknown manufacturer'}</div>
          </div>
        )
      },
      {
        header: 'Category',
        accessorKey: 'category',
        cell: ({ row }) => <Badge variant="outline">{row.original.category || 'OTHER'}</Badge>
      },
      {
        header: 'Current Stock',
        accessorKey: 'stockQuantity',
        cell: ({ row }) => {
          const qty = Number(row.original.stockQuantity ?? 0);
          const upp = Number(row.original.unitsPerPack ?? 1);
          const strips = upp > 0 ? Math.floor(qty / upp) : qty;
          const tone = stockStatus(qty, Number(row.original.minStockLevel ?? 0));
          return (
            <span className={tone === 'out' ? 'text-red-600' : tone === 'low' ? 'text-amber-600' : 'text-emerald-600'}>
              {qty} units ({strips} packs)
            </span>
          );
        }
      },
      {
        header: 'Min Stock',
        accessorKey: 'minStockLevel'
      },
      {
        header: 'Expiry',
        accessorKey: 'expiryDate',
        cell: ({ row }) => {
          const value = row.original.expiryDate;
          if (!value) return '-';
          const s = expiryStatus(new Date(value));
          const cls =
            s === 'expired'
              ? 'text-red-600'
              : s === 'soon'
                ? 'text-orange-600'
                : s === 'warning'
                  ? 'text-amber-600'
                  : 'text-emerald-600';
          return <span className={cls}>{new Date(value).toLocaleDateString('en-IN')}</span>;
        }
      },
      {
        header: 'Prices',
        cell: ({ row }) => (
          <div className="text-xs">
            <div>P: {formatInr(Number(row.original.purchasePrice ?? 0))}</div>
            <div>S: {formatInr(Number(row.original.sellingPrice ?? 0))}</div>
          </div>
        )
      },
      {
        header: 'Last Updated',
        cell: ({ row }) =>
          row.original.createdAt ? formatDistanceToNow(new Date(row.original.createdAt), { addSuffix: true }) : '-'
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: () => (
          <div className="flex gap-2">
            <Button size="sm" variant="outline">
              Edit
            </Button>
            <Button size="sm" variant="outline">
              Add Stock
            </Button>
            <Button size="sm" variant="destructive">
              Delete
            </Button>
          </div>
        )
      }
    ],
    []
  );

  // TanStack Table is not React-Compiler compatible yet; the compiler simply skips this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: listQuery.data?.items ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel()
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Total Products</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{statsQuery.data?.totalProducts ?? 0}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Total Stock Value</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">
            {formatInr(statsQuery.data?.totalStockValue ?? 0)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Low Stock Items</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold text-amber-600">
            {statsQuery.data?.lowStockItems ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Expiring Soon</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold text-red-600">
            {statsQuery.data?.expiringSoon ?? 0}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Live Stock Dashboard</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <Input
              placeholder="Search by name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="xl:col-span-2"
            />
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                {['ALL', 'TABLET', 'SYRUP', 'INJECTION', 'CAPSULE', 'CREAM', 'DROPS', 'POWDER', 'DEVICE', 'OTHER'].map(
                  (v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                {['ALL', 'LOW_STOCK', 'EXPIRING', 'OUT_OF_STOCK', 'EXPIRED'].map((v) => (
                  <SelectItem key={v} value={v}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={setSortBy}>
              <SelectTrigger>
                <SelectValue placeholder="Sort By" />
              </SelectTrigger>
              <SelectContent>
                {['name', 'stock', 'expiry', 'updatedAt'].map((v) => (
                  <SelectItem key={v} value={v}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortOrder} onValueChange={(v) => setSortOrder(v as 'asc' | 'desc')}>
              <SelectTrigger>
                <SelectValue placeholder="Order" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="asc">asc</SelectItem>
                <SelectItem value="desc">desc</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {listQuery.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : null}

          {!listQuery.isLoading && (listQuery.data?.items.length ?? 0) === 0 ? (
            <div className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
              No stock data found for selected filters.
            </div>
          ) : null}

          {!listQuery.isLoading && (listQuery.data?.items.length ?? 0) > 0 ? (
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id}>
                    {hg.headers.map((h) => (
                      <TableHead key={h.id}>
                        {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
