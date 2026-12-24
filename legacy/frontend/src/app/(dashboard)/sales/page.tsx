'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatCurrency } from '@/lib/utils/currency';
import { api } from '@/lib/api-client';

type SaleRow = {
  id: string;
  invoiceNumber?: string;
  billNumber?: string;
  grandTotal?: number;
  totalAmount?: number;
  paymentMode?: string;
  createdAt: string;
  items: Array<{ medicineId: string; medicineName: string; quantity: number; rate: number }>;
};

type SalesListResponse = {
  items: SaleRow[];
  total: number;
  page: number;
  limit: number;
};

const fetchSales = (search: string, page: number) =>
  api.get<SalesListResponse>('/api/sales/list', { search, page, limit: 20 });

export default function SalesPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['sales-list-page', search, page],
    queryFn: () => fetchSales(search, page),
    staleTime: 15000
  });

  const summary = useMemo(() => {
    const rows = query.data?.items ?? [];
    const totalSales = rows.reduce((sum, row) => sum + Number(row.grandTotal ?? row.totalAmount ?? 0), 0);
    const bills = rows.length;
    const avgBill = bills > 0 ? totalSales / bills : 0;
    return { totalSales, bills, avgBill };
  }, [query.data?.items]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Sales & Billing</h1>
          <p className="text-sm text-muted-foreground">Real billing history from your sales API.</p>
        </div>
        <Button asChild>
          <a href="/dashboard/pos">Create New Bill</a>
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Page Sales</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{formatCurrency(summary.totalSales)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Bills</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{summary.bills}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Avg Bill</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{formatCurrency(summary.avgBill)}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Billing Records</CardTitle>
            <Input
              placeholder="Search by invoice number"
              className="w-full max-w-xs"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </CardHeader>
        <CardContent>
          {query.isLoading ? <p className="text-sm text-muted-foreground">Loading sales...</p> : null}
          {query.error ? <p className="text-sm text-destructive">{(query.error as Error).message}</p> : null}
          {!query.isLoading && !query.error && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(query.data?.items ?? []).map((row) => {
                  const amount = Number(row.grandTotal ?? row.totalAmount ?? 0);
                  const invoice = row.invoiceNumber || row.billNumber || '-';
                  const itemCount = row.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs">{invoice}</TableCell>
                      <TableCell>{itemCount}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{row.paymentMode ?? '-'}</Badge>
                      </TableCell>
                      <TableCell className="font-medium">{formatCurrency(amount)}</TableCell>
                      <TableCell>{format(new Date(row.createdAt), 'dd MMM yyyy, HH:mm')}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <Button variant="outline" disabled={page <= 1 || query.isLoading} onClick={() => setPage((p) => p - 1)}>
              Prev
            </Button>
            <Button
              variant="outline"
              disabled={query.isLoading || (query.data?.items?.length ?? 0) < (query.data?.limit ?? 20)}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
