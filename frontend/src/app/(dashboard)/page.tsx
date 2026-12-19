import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { KpiCard } from '@/components/shared/KpiCard';

const recentSales = [
  { invoice: 'INV-2026-0211', customer: 'Priya Sharma', items: 3, total: '2340', method: 'UPI' },
  { invoice: 'INV-2026-0210', customer: 'Ravi Patel', items: 2, total: '1180', method: 'Cash' },
  { invoice: 'INV-2026-0209', customer: 'Khan Clinic', items: 6, total: '4620', method: 'Card' }
];

const lowStock = [
  { name: 'Paracetamol 650mg', stock: 12, status: 'Reorder' },
  { name: 'Amoxicillin 500mg', stock: 8, status: 'Critical' },
  { name: 'Vitamin D3 60K', stock: 15, status: 'Reorder' }
];

export default function DashboardIndex() {
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Good afternoon</h1>
          <p className="text-sm text-muted-foreground">
            Track sales, stock health, and operational alerts in one workspace.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline">Download Report</Button>
          <Button>New Sale</Button>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard title="Today's Sales" value="INR 1,24,500" delta="+12% vs yesterday" tone="success" />
        <KpiCard title="Low Stock" value="18" delta="Items below minimum" tone="warning" />
        <KpiCard title="Expiry Alerts" value="6" delta="Next 15 days" tone="warning" />
        <KpiCard title="Cash Collected" value="INR 78,200" delta="Cash + UPI" />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Sales trend</CardTitle>
              <p className="text-xs text-muted-foreground">Last 30 days performance</p>
            </div>
            <Badge variant="secondary">Realtime</Badge>
          </CardHeader>
          <CardContent>
            <div className="h-60 rounded-xl border border-dashed border-border/60 bg-muted/40" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active alerts</CardTitle>
            <p className="text-xs text-muted-foreground">Expiry + low stock summary</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl border border-border/60 bg-card/60 p-3">
              <div className="text-sm font-semibold">Expiry in 7 days</div>
              <div className="text-xs text-muted-foreground">Amoxicillin 500mg, Batch A13</div>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-3">
              <div className="text-sm font-semibold">Low stock</div>
              <div className="text-xs text-muted-foreground">Paracetamol 650mg (12 units)</div>
            </div>
            <div className="rounded-xl border border-border/60 bg-card/60 p-3">
              <div className="text-sm font-semibold">Pending PO</div>
              <div className="text-xs text-muted-foreground">Apex Distributors - 3 items</div>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Low stock watch</CardTitle>
            <p className="text-xs text-muted-foreground">Reorder before stock-out</p>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {lowStock.map((item) => (
                <div key={item.name} className="flex items-center justify-between text-sm">
                  <div>
                    <div className="font-semibold">{item.name}</div>
                    <div className="text-xs text-muted-foreground">{item.stock} units left</div>
                  </div>
                  <Badge variant="outline">{item.status}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Recent invoices</CardTitle>
            <p className="text-xs text-muted-foreground">Latest bills issued</p>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Method</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentSales.map((sale) => (
                  <TableRow key={sale.invoice}>
                    <TableCell className="font-semibold">{sale.invoice}</TableCell>
                    <TableCell>{sale.customer}</TableCell>
                    <TableCell>{sale.items}</TableCell>
                    <TableCell>{`INR ${sale.total}`}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{sale.method}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      <Separator />

      <section className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top medicines</CardTitle>
            <p className="text-xs text-muted-foreground">By revenue this month</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span>Azithromycin 500mg</span>
              <Badge variant="outline">INR 18,400</Badge>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span>Pantoprazole 40mg</span>
              <Badge variant="outline">INR 15,250</Badge>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span>Vitamin D3</span>
              <Badge variant="outline">INR 12,760</Badge>
            </div>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Operations notes</CardTitle>
            <p className="text-xs text-muted-foreground">Checklist for today</p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
              <span>Verify pending supplier deliveries</span>
              <Badge variant="secondary">2 pending</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
              <span>Upload new prescriptions</span>
              <Badge variant="secondary">4 pending</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/40 px-3 py-2">
              <span>Review expiring stock list</span>
              <Badge variant="secondary">6 items</Badge>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
