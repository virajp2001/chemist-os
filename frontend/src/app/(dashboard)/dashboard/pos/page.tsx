'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatInr } from '@/lib/utils/currency';
import type { MedicineItem, SaleCartItem } from '@/types';
import { apiFetch } from '@/lib/api-client';

export default function PosPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [walkIn, setWalkIn] = useState(true);
  const [customerId, setCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'CREDIT' | 'CARD'>('CASH');
  const [amountPaid, setAmountPaid] = useState(0);
  const [discountValue, setDiscountValue] = useState(0);
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>('amount');
  const [upiReference, setUpiReference] = useState('');
  const [cart, setCart] = useState<SaleCartItem[]>([]);

  const medicinesQuery = useQuery({
    queryKey: ['pos-search', search],
    queryFn: () => apiFetch<MedicineItem[]>(`/api/medicines/search?q=${encodeURIComponent(search)}`)
  });

  const customersQuery = useQuery({
    queryKey: ['customer-search', search],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; phone?: string }>>(
        `/api/customers/search?q=${encodeURIComponent(search)}`
      ),
    enabled: !walkIn && search.length > 0
  });

  const salesTodayQuery = useQuery({
    queryKey: ['sales-today'],
    queryFn: () => apiFetch<Array<{ id: string; items: SaleCartItem[] }>>('/api/sales/today')
  });

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + (Number(item.rate) || 0) * (Number(item.quantity) || 0), 0),
    [cart]
  );
  const discountAmount =
    discountType === 'percent' ? (subtotal * (Number(discountValue) || 0)) / 100 : Number(discountValue) || 0;
  const gstAmount = 0; // keep as-is; replace with actual tax calc when available
  const total = Math.max(0, subtotal - discountAmount + gstAmount);
  const effectiveAmountPaid = paymentMode === 'CASH' || paymentMode === 'CREDIT' ? Number(amountPaid) || 0 : total;
  const change = paymentMode === 'CASH' ? Math.max(0, (Number(amountPaid) || 0) - total) : 0;
  const missingUpiRef = paymentMode === 'UPI' && !upiReference.trim();
  const missingCustomer = !walkIn && !customerId;
  const insufficientPayment = paymentMode !== 'CREDIT' && effectiveAmountPaid < total;

  const saleMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/sales/create', {
        method: 'POST',
        body: JSON.stringify({
          walkInSale: walkIn,
          customerId: walkIn ? undefined : customerId,
          items: cart,
          discountValue,
          discountType,
          taxAmount: gstAmount,
          paymentMode,
          amountPaid: effectiveAmountPaid,
          upiReference
        })
      }),
    onSuccess: () => {
      toast.success('Sale completed');
      setCart([]);
      setAmountPaid(0);
      setDiscountValue(0);
      setUpiReference('');
      queryClient.invalidateQueries({ queryKey: ['sales-today'] });
      queryClient.invalidateQueries({ queryKey: ['stock-list'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed to create sale')
  });

  const createCustomerMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; name: string; phone?: string }>('/api/customers/create', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustomerName.trim(),
          phone: newCustomerPhone.trim() || undefined
        })
      }),
    onSuccess: (created) => {
      toast.success('Customer added');
      setCustomerId(created.id);
      setSearch(created.name);
      setNewCustomerName('');
      setNewCustomerPhone('');
      queryClient.invalidateQueries({ queryKey: ['customer-search'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed to add customer')
  });

  const canCreateCustomer = !walkIn && newCustomerName.trim().length >= 2 && !createCustomerMutation.isPending;
  const canCompleteSale =
    cart.length > 0 && !saleMutation.isPending && !missingUpiRef && !insufficientPayment && !missingCustomer;

  const quickAdd = useMemo(() => {
    const map = new Map<string, string>();
    for (const sale of salesTodayQuery.data ?? []) {
      for (const item of sale.items ?? []) {
        if (!map.has(item.medicineId)) map.set(item.medicineId, item.medicineName || item.medicineId);
      }
    }
    return Array.from(map.entries()).slice(0, 8);
  }, [salesTodayQuery.data]);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Cart & Billing</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center gap-3">
            <Button
              variant={walkIn ? 'default' : 'outline'}
              onClick={() => {
                setWalkIn(true);
                setCustomerId('');
              }}
            >
              Walk-in Sale
            </Button>
            <Button variant={!walkIn ? 'default' : 'outline'} onClick={() => setWalkIn(false)}>
              Customer Sale
            </Button>
          </div>

          {!walkIn ? (
            <div className="space-y-2">
              <Input
                placeholder="Search customer by name or phone"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Input
                  placeholder="New customer name"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                />
                <Input
                  placeholder="Phone (optional)"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                />
                <Button size="sm" disabled={!canCreateCustomer} onClick={() => createCustomerMutation.mutate()}>
                  {createCustomerMutation.isPending ? 'Adding...' : 'Add Customer'}
                </Button>
              </div>
              <div className="space-y-2">
                {customersQuery.data?.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="flex w-full justify-between rounded border p-2 text-left"
                    onClick={() => setCustomerId(c.id)}
                  >
                    <span>{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.phone}</span>
                  </button>
                ))}
              </div>
              {customerId ? (
                <div className="text-xs text-emerald-700">Customer selected</div>
              ) : (
                <div className="text-xs text-destructive">Select a customer to continue</div>
              )}
            </div>
          ) : null}

          <div className="space-y-3">
            {cart.length === 0 ? <div className="text-sm text-muted-foreground">Cart is empty</div> : null}
            {cart.map((item, idx) => (
              <div
                key={`${item.medicineId}-${idx}`}
                className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-2 rounded border p-2"
              >
                <div>
                  <div className="font-medium">{item.medicineName}</div>
                  {item.requiresRx ? <Badge variant="destructive">Rx</Badge> : null}
                </div>
                <Input
                  type="number"
                  className="w-20"
                  value={item.quantity}
                  onChange={(e) => {
                    const quantity = Number(e.target.value);
                    setCart((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity } : x)));
                  }}
                />
                <Select
                  value={item.unit}
                  onValueChange={(v) =>
                    setCart((prev) => prev.map((x, i) => (i === idx ? { ...x, unit: v as 'STRIP' | 'LOOSE' } : x)))
                  }
                >
                  <SelectTrigger className="w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="STRIP">Strip</SelectItem>
                    <SelectItem value="LOOSE">Loose</SelectItem>
                  </SelectContent>
                </Select>
                <div>{formatInr(item.rate * item.quantity)}</div>
                <Button variant="ghost" size="icon" onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex justify-between text-sm">
              <span>Subtotal</span>
              <span>{formatInr(subtotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>Discount</span>
              <span>{formatInr(discountAmount)}</span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="Discount"
                min={0}
                value={discountValue}
                onChange={(e) => setDiscountValue(Number(e.target.value) || 0)}
              />
              <Select value={discountType} onValueChange={(v) => setDiscountType(v as 'amount' | 'percent')}>
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amount">Amount</SelectItem>
                  <SelectItem value="percent">Percent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-between text-sm">
              <span>GST</span>
              <span>{formatInr(gstAmount)}</span>
            </div>
            <div className="flex justify-between text-lg font-semibold">
              <span>Total</span>
              <span>{formatInr(total)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Button variant={paymentMode === 'CASH' ? 'default' : 'outline'} onClick={() => setPaymentMode('CASH')}>
              Cash
            </Button>
            <Button variant={paymentMode === 'UPI' ? 'default' : 'outline'} onClick={() => setPaymentMode('UPI')}>
              UPI
            </Button>
            <Button variant={paymentMode === 'CARD' ? 'default' : 'outline'} onClick={() => setPaymentMode('CARD')}>
              Card
            </Button>
            <Button variant={paymentMode === 'CREDIT' ? 'default' : 'outline'} onClick={() => setPaymentMode('CREDIT')}>
              Udhaar
            </Button>
          </div>

          {paymentMode === 'CASH' ? (
            <div className="space-y-2">
              <Input
                type="number"
                placeholder="Amount received"
                value={amountPaid || ''}
                onChange={(e) => setAmountPaid(Number(e.target.value) || 0)}
              />
              <div className="text-sm text-muted-foreground">Change: {formatInr(change)}</div>
            </div>
          ) : null}

          {paymentMode === 'UPI' ? (
            <Input placeholder="UPI reference" value={upiReference} onChange={(e) => setUpiReference(e.target.value)} />
          ) : null}

          {paymentMode !== 'CASH' && paymentMode !== 'CREDIT' ? (
            <div className="text-sm text-muted-foreground">Amount to collect: {formatInr(total)}</div>
          ) : null}
          {insufficientPayment ? (
            <div className="text-sm text-destructive">Paid amount is less than bill total.</div>
          ) : null}
          {missingUpiRef ? (
            <div className="text-sm text-destructive">UPI reference is required for UPI payment.</div>
          ) : null}
          {missingCustomer ? (
            <div className="text-sm text-destructive">Please select a customer for customer sale.</div>
          ) : null}

          <Button
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700"
            onClick={() => saleMutation.mutate()}
            disabled={!canCompleteSale}
          >
            Complete Sale - {formatInr(total)}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Medicine Search</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              className="pl-10"
              placeholder="Search by name, salt, barcode"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="max-h-[55vh] space-y-2 overflow-auto">
            {medicinesQuery.data?.map((m) => {
              const stock = Number(m.stockQuantity ?? 0);
              const stockTone =
                stock <= 0 ? 'secondary' : stock < 5 ? 'destructive' : stock <= 20 ? 'outline' : 'secondary';
              return (
                <div key={m.id} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs text-muted-foreground">{m.genericName || 'No salt info'}</div>
                    </div>
                    <Badge variant={stockTone as 'secondary'}>{stock <= 0 ? 'Out' : stock}</Badge>
                  </div>
                  <div className="mt-2 text-sm">MRP: {formatInr(Number(m.sellingPrice ?? 0))}</div>
                  <div className="mt-2 flex items-center justify-end">
                    <Button
                      size="sm"
                      disabled={stock <= 0}
                      onClick={() =>
                        setCart((prev) => {
                          const found = prev.find((x) => x.medicineId === m.id);
                          if (found) {
                            return prev.map((x) => (x.medicineId === m.id ? { ...x, quantity: x.quantity + 1 } : x));
                          }
                          return [
                            ...prev,
                            {
                              medicineId: m.id,
                              medicineName: m.name,
                              quantity: 1,
                              unit: 'STRIP',
                              rate: Number(m.sellingPrice ?? 0),
                              requiresRx: Boolean(m.requiresRx)
                            }
                          ];
                        })
                      }
                    >
                      <Plus className="mr-1 h-4 w-4" />
                      Add
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            <div className="mb-2 text-sm font-medium">Quick Add</div>
            <div className="flex flex-wrap gap-2">
              {quickAdd.map(([id, name]) => (
                <Button
                  key={id}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const med = medicinesQuery.data?.find((m) => m.id === id);
                    if (!med) return;
                    setCart((prev) => [
                      ...prev,
                      {
                        medicineId: med.id,
                        medicineName: med.name,
                        quantity: 1,
                        unit: 'STRIP',
                        rate: Number(med.sellingPrice ?? 0)
                      }
                    ]);
                  }}
                >
                  {name}
                </Button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
