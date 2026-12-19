'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { formatInr } from '@/lib/utils/currency';
import { apiFetch } from '@/lib/api-client';

type Customer = {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  isActive?: boolean;
  createdAt?: string;
  totalSalesCount?: number;
  totalCreditSales?: number;
  recoveredAmount?: number;
  outstandingAmount?: number;
};

type CustomerProfile = Customer & {
  totalPurchaseAmount: number;
  sales: Array<{
    id: string;
    billNumber: string;
    totalAmount: number;
    amountPaid: number;
    paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
    isCredit: boolean;
    outstandingAmount?: number;
    createdAt: string;
    saleItems: Array<{
      id: string;
      quantity: number;
      totalPrice: number;
      medicine: {
        id: string;
        name: string;
      };
    }>;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
    reference?: string;
    note?: string;
    createdAt: string;
  }>;
};

type CustomerAgingRow = {
  customerId: string;
  customerName: string;
  phone?: string;
  outstandingAmount: number;
  daysDue: number;
  bucket: 'CURRENT' | 'DUE_1_30' | 'DUE_31_60' | 'DUE_61_90' | 'DUE_90_PLUS';
};

type CustomerStatement = {
  customer: { id: string; name: string; phone?: string; openingBalance: number };
  entries: Array<{
    date: string;
    type: 'SALE' | 'RECOVERY';
    ref: string;
    debit: number;
    credit: number;
    note?: string;
    runningBalance: number;
  }>;
  closingBalance: number;
};

export default function CustomersPage() {
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');

  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerAddress, setNewCustomerAddress] = useState('');
  const [newCustomerNotes, setNewCustomerNotes] = useState('');

  const [recoverAmount, setRecoverAmount] = useState(0);
  const [recoverMode, setRecoverMode] = useState<'CASH' | 'UPI' | 'CARD' | 'CREDIT'>('CASH');
  const [recoverReference, setRecoverReference] = useState('');
  const [recoverNote, setRecoverNote] = useState('');
  const [selectedSaleIdForRecovery, setSelectedSaleIdForRecovery] = useState<string>('');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const [reminderMode, setReminderMode] = useState<'CALL' | 'SMS' | 'VISIT' | 'WHATSAPP'>('CALL');
  const [reminderNote, setReminderNote] = useState('');

  const customersQuery = useQuery({
    queryKey: ['customers-list'],
    queryFn: () => apiFetch<Customer[]>('/api/customers/list')
  });

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customersQuery.data ?? [];
    return (customersQuery.data ?? []).filter((c) =>
      [c.name, c.phone ?? '', c.address ?? ''].join(' ').toLowerCase().includes(q)
    );
  }, [customersQuery.data, search]);

  const customerProfileQuery = useQuery({
    queryKey: ['customer-profile', selectedCustomerId],
    queryFn: () => apiFetch<CustomerProfile>(`/api/customers/${selectedCustomerId}`),
    enabled: Boolean(selectedCustomerId)
  });

  const agingQuery = useQuery({
    queryKey: ['customers-aging'],
    queryFn: () => apiFetch<CustomerAgingRow[]>('/api/customers/aging')
  });

  const customerStatementQuery = useQuery({
    queryKey: ['customer-statement', selectedCustomerId, statementFrom, statementTo],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (statementFrom) qs.set('from', statementFrom);
      if (statementTo) qs.set('to', statementTo);
      const path = qs.toString()
        ? `/api/customers/${selectedCustomerId}/statement?${qs.toString()}`
        : `/api/customers/${selectedCustomerId}/statement`;
      return apiFetch<CustomerStatement>(path);
    },
    enabled: Boolean(selectedCustomerId)
  });

  const createCustomerMutation = useMutation({
    mutationFn: () =>
      apiFetch<Customer>('/api/customers/create', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustomerName.trim(),
          phone: newCustomerPhone.trim() || undefined,
          address: newCustomerAddress.trim() || undefined,
          notes: newCustomerNotes.trim() || undefined
        })
      }),
    onSuccess: (created) => {
      toast.success('Customer created');
      setNewCustomerName('');
      setNewCustomerPhone('');
      setNewCustomerAddress('');
      setNewCustomerNotes('');
      setSelectedCustomerId(created.id);
      queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      queryClient.invalidateQueries({ queryKey: ['customer-profile', created.id] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to create customer')
  });

  const addRecoveryMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/customers/${selectedCustomerId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(recoverAmount) || 0,
          paymentMode: recoverMode,
          reference: recoverReference.trim() || undefined,
          note: recoverNote.trim() || undefined
        })
      }),
    onSuccess: () => {
      toast.success('Recovery entry added');
      setRecoverAmount(0);
      setRecoverReference('');
      setRecoverNote('');
      queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      queryClient.invalidateQueries({ queryKey: ['customer-profile', selectedCustomerId] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to add recovery entry')
  });

  const addBillRecoveryMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/customers/${selectedCustomerId}/sales/${selectedSaleIdForRecovery}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(recoverAmount) || 0,
          paymentMode: recoverMode,
          reference: recoverReference.trim() || undefined,
          note: recoverNote.trim() || undefined
        })
      }),
    onSuccess: () => {
      toast.success('Bill recovery entry added');
      setRecoverAmount(0);
      setRecoverReference('');
      setRecoverNote('');
      setSelectedSaleIdForRecovery('');
      queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      queryClient.invalidateQueries({ queryKey: ['customer-profile', selectedCustomerId] });
      queryClient.invalidateQueries({ queryKey: ['customer-statement', selectedCustomerId] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to add bill recovery')
  });

  const reminderMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/customers/${selectedCustomerId}/reminder-log`, {
        method: 'POST',
        body: JSON.stringify({ mode: reminderMode, note: reminderNote.trim() || undefined })
      }),
    onSuccess: () => {
      toast.success('Reminder logged');
      setReminderNote('');
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to log reminder')
  });

  const canCreateCustomer = newCustomerName.trim().length >= 2 && !createCustomerMutation.isPending;
  const canAddRecovery = Boolean(selectedCustomerId) && Number(recoverAmount) > 0 && !addRecoveryMutation.isPending;
  const canAddBillRecovery =
    Boolean(selectedCustomerId) &&
    Boolean(selectedSaleIdForRecovery) &&
    Number(recoverAmount) > 0 &&
    !addBillRecoveryMutation.isPending;

  return (
    <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Customer Management</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 rounded border p-3 text-sm md:grid-cols-5">
            <div>
              <strong>0-30:</strong> {(agingQuery.data ?? []).filter((r) => r.bucket === 'DUE_1_30').length}
            </div>
            <div>
              <strong>31-60:</strong> {(agingQuery.data ?? []).filter((r) => r.bucket === 'DUE_31_60').length}
            </div>
            <div>
              <strong>61-90:</strong> {(agingQuery.data ?? []).filter((r) => r.bucket === 'DUE_61_90').length}
            </div>
            <div>
              <strong>90+:</strong> {(agingQuery.data ?? []).filter((r) => r.bucket === 'DUE_90_PLUS').length}
            </div>
            <div>
              <strong>Total Due:</strong>{' '}
              {formatInr((agingQuery.data ?? []).reduce((sum, r) => sum + Number(r.outstandingAmount || 0), 0))}
            </div>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            <Input
              placeholder="Search by name, phone, address"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="text-sm text-muted-foreground md:text-right">
              Total Customers: <strong>{customersQuery.data?.length ?? 0}</strong>
            </div>
          </div>

          <div className="rounded border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Purchases</TableHead>
                  <TableHead>Outstanding</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Aging Bucket</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCustomers.map((customer) => (
                  <TableRow
                    key={customer.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedCustomerId(customer.id)}
                  >
                    <TableCell>{customer.name}</TableCell>
                    <TableCell>{customer.phone || '-'}</TableCell>
                    <TableCell>{customer.totalSalesCount ?? 0}</TableCell>
                    <TableCell>{formatInr(Number(customer.outstandingAmount ?? 0))}</TableCell>
                    <TableCell>
                      <Badge variant={customer.isActive === false ? 'secondary' : 'default'}>
                        {customer.isActive === false ? 'Inactive' : 'Active'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {(agingQuery.data ?? []).find((x) => x.customerId === customer.id)?.bucket ?? 'CURRENT'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="space-y-3 rounded border p-3">
            <div className="text-sm font-medium">Create New Customer</div>
            <div className="grid gap-2 md:grid-cols-2">
              <Input
                placeholder="Customer name"
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
              />
              <Input
                placeholder="Phone number"
                value={newCustomerPhone}
                onChange={(e) => setNewCustomerPhone(e.target.value)}
              />
            </div>
            <Input
              placeholder="Address"
              value={newCustomerAddress}
              onChange={(e) => setNewCustomerAddress(e.target.value)}
            />
            <Textarea
              placeholder="Notes (optional)"
              value={newCustomerNotes}
              onChange={(e) => setNewCustomerNotes(e.target.value)}
            />
            <Button onClick={() => createCustomerMutation.mutate()} disabled={!canCreateCustomer}>
              {createCustomerMutation.isPending ? 'Creating...' : 'Create Customer'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Customer Profile & Ledger</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!selectedCustomerId ? (
            <div className="text-sm text-muted-foreground">
              Select a customer to view full profile, purchases, and udhaar ledger.
            </div>
          ) : null}

          {customerProfileQuery.data ? (
            <>
              <div className="grid gap-2 rounded border p-3 text-sm md:grid-cols-2">
                <div>
                  <strong>Name:</strong> {customerProfileQuery.data.name}
                </div>
                <div>
                  <strong>Phone:</strong> {customerProfileQuery.data.phone || '-'}
                </div>
                <div>
                  <strong>Total Purchase:</strong>{' '}
                  {formatInr(Number(customerProfileQuery.data.totalPurchaseAmount || 0))}
                </div>
                <div>
                  <strong>Outstanding:</strong> {formatInr(Number(customerProfileQuery.data.outstandingAmount || 0))}
                </div>
                <div>
                  <strong>Credit Sales:</strong> {formatInr(Number(customerProfileQuery.data.totalCreditSales || 0))}
                </div>
                <div>
                  <strong>Recovered:</strong> {formatInr(Number(customerProfileQuery.data.recoveredAmount || 0))}
                </div>
              </div>

              <div className="space-y-2 rounded border p-3">
                <div className="text-sm font-medium">Add Recovery Entry (Udhaar Collection)</div>
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Amount</Label>
                    <Input
                      type="number"
                      min={0}
                      value={recoverAmount || ''}
                      onChange={(e) => setRecoverAmount(Number(e.target.value) || 0)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Payment Mode</Label>
                    <Select
                      value={recoverMode}
                      onValueChange={(v) => setRecoverMode(v as 'CASH' | 'UPI' | 'CARD' | 'CREDIT')}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CASH">Cash</SelectItem>
                        <SelectItem value="UPI">UPI</SelectItem>
                        <SelectItem value="CARD">Card</SelectItem>
                        <SelectItem value="CREDIT">Credit Adj.</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Input
                  placeholder="Reference (UPI/Card txn id)"
                  value={recoverReference}
                  onChange={(e) => setRecoverReference(e.target.value)}
                />
                <Textarea placeholder="Note" value={recoverNote} onChange={(e) => setRecoverNote(e.target.value)} />
                <Button onClick={() => addRecoveryMutation.mutate()} disabled={!canAddRecovery}>
                  {addRecoveryMutation.isPending ? 'Saving...' : 'Record Recovery'}
                </Button>
              </div>

              <div className="space-y-2 rounded border p-3">
                <div className="text-sm font-medium">Add Bill-wise Recovery</div>
                <Select value={selectedSaleIdForRecovery} onValueChange={setSelectedSaleIdForRecovery}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select bill" />
                  </SelectTrigger>
                  <SelectContent>
                    {customerProfileQuery.data.sales
                      .filter((sale) => Number(sale.outstandingAmount ?? 0) > 0)
                      .map((sale) => (
                        <SelectItem key={sale.id} value={sale.id}>
                          {sale.billNumber} - Due {formatInr(Number(sale.outstandingAmount ?? 0))}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <Button onClick={() => addBillRecoveryMutation.mutate()} disabled={!canAddBillRecovery}>
                  {addBillRecoveryMutation.isPending ? 'Saving...' : 'Record Bill Recovery'}
                </Button>
              </div>

              <div className="space-y-2 rounded border p-3">
                <div className="text-sm font-medium">Reminder Log</div>
                <div className="grid gap-2 md:grid-cols-2">
                  <Select
                    value={reminderMode}
                    onValueChange={(v) => setReminderMode(v as 'CALL' | 'SMS' | 'VISIT' | 'WHATSAPP')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CALL">Call</SelectItem>
                      <SelectItem value="SMS">SMS</SelectItem>
                      <SelectItem value="VISIT">Visit</SelectItem>
                      <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={() => reminderMutation.mutate()}
                    disabled={!selectedCustomerId || reminderMutation.isPending}
                  >
                    {reminderMutation.isPending ? 'Saving...' : 'Log Reminder'}
                  </Button>
                </div>
                <Textarea
                  placeholder="Reminder note"
                  value={reminderNote}
                  onChange={(e) => setReminderNote(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium">Recent Purchases</div>
                <div className="max-h-56 overflow-auto rounded border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Bill</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Mode</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead>Due</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {customerProfileQuery.data.sales.map((sale) => (
                        <TableRow key={sale.id}>
                          <TableCell>{sale.billNumber}</TableCell>
                          <TableCell>{new Date(sale.createdAt).toLocaleDateString()}</TableCell>
                          <TableCell>{sale.paymentMode}</TableCell>
                          <TableCell>{formatInr(Number(sale.totalAmount || 0))}</TableCell>
                          <TableCell>{formatInr(Number(sale.outstandingAmount || 0))}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium">Customer Statement</div>
                  <Button variant="outline" size="sm" onClick={() => window.print()}>
                    Print
                  </Button>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <Input type="date" value={statementFrom} onChange={(e) => setStatementFrom(e.target.value)} />
                  <Input type="date" value={statementTo} onChange={(e) => setStatementTo(e.target.value)} />
                </div>
                <div className="max-h-56 overflow-auto rounded border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Ref</TableHead>
                        <TableHead>Debit</TableHead>
                        <TableHead>Credit</TableHead>
                        <TableHead>Balance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(customerStatementQuery.data?.entries ?? []).map((entry, idx) => (
                        <TableRow key={`${entry.ref}-${idx}`}>
                          <TableCell>{new Date(entry.date).toLocaleDateString()}</TableCell>
                          <TableCell>{entry.type}</TableCell>
                          <TableCell>{entry.ref}</TableCell>
                          <TableCell>{formatInr(Number(entry.debit || 0))}</TableCell>
                          <TableCell>{formatInr(Number(entry.credit || 0))}</TableCell>
                          <TableCell>{formatInr(Number(entry.runningBalance || 0))}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                <div className="text-sm font-medium">
                  Closing Balance: {formatInr(Number(customerStatementQuery.data?.closingBalance || 0))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium">Recovery Entries</div>
                <div className="max-h-56 overflow-auto rounded border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Mode</TableHead>
                        <TableHead>Amount</TableHead>
                        <TableHead>Reference</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {customerProfileQuery.data.payments.map((entry) => (
                        <TableRow key={entry.id}>
                          <TableCell>{new Date(entry.createdAt).toLocaleDateString()}</TableCell>
                          <TableCell>{entry.paymentMode}</TableCell>
                          <TableCell>{formatInr(Number(entry.amount || 0))}</TableCell>
                          <TableCell>{entry.reference || '-'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
