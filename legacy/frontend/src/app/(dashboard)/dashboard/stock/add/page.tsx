'use client';

import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow, parse } from 'date-fns';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { AlertTriangle, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@/components/ui/alert-dialog';
import { stockEntrySchema, type StockEntryInput } from '@/lib/validations/stock';
import { formatInr } from '@/lib/utils/currency';
import { marginPercent } from '@/lib/utils/stock';
import type { MedicineItem, StockEntry } from '@/types';
import { apiFetch } from '@/lib/api-client';

const categories = ['TABLET', 'SYRUP', 'INJECTION', 'CAPSULE', 'CREAM', 'DROPS', 'POWDER', 'DEVICE', 'OTHER'] as const;
const units = ['STRIP', 'BOTTLE', 'BOX', 'PIECE', 'VIAL', 'TUBE', 'SACHET'] as const;

export default function StockAddPage() {
  const queryClient = useQueryClient();
  const medicineInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [selectedMedicine, setSelectedMedicine] = useState<MedicineItem | null>(null);
  const [error, setError] = useState('');

  const form = useForm<StockEntryInput>({
    resolver: zodResolver(stockEntrySchema) as never,
    defaultValues: {
      medicineName: '',
      manufacturer: '',
      category: 'TABLET',
      unitType: 'STRIP',
      unitsPerPack: 10,
      batchNumber: '',
      expiryDate: '',
      quantityReceived: 1,
      purchasePrice: 0,
      mrp: 0,
      sellingPrice: 0,
      supplierName: '',
      supplierInvoice: '',
      rackLocation: '',
      note: ''
    }
  });

  // useWatch re-renders when these fields change (form.watch inside useMemo([form]) never recomputed).
  const [unitType, purchasePrice, sellingPrice, category] = useWatch({
    control: form.control,
    name: ['unitType', 'purchasePrice', 'sellingPrice', 'category']
  });
  const margin = marginPercent(Number(purchasePrice || 0), Number(sellingPrice || 0));

  const searchQuery = useQuery({
    queryKey: ['medicine-search', search],
    queryFn: () => apiFetch<MedicineItem[]>(`/api/medicines/search?q=${encodeURIComponent(search)}`),
    enabled: search.trim().length > 0
  });

  const todayQuery = useQuery({
    queryKey: ['stock-today'],
    queryFn: () => apiFetch<StockEntry[]>('/api/stock/today'),
    refetchInterval: 30000
  });

  const addMutation = useMutation({
    mutationFn: (payload: StockEntryInput) =>
      apiFetch<StockEntry>('/api/stock/add', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success('Stock added successfully');
      const supplierName = form.getValues('supplierName');
      form.reset({
        medicineName: '',
        manufacturer: '',
        category: 'TABLET',
        unitType: 'STRIP',
        unitsPerPack: 10,
        batchNumber: '',
        expiryDate: '',
        quantityReceived: 1,
        purchasePrice: 0,
        mrp: 0,
        sellingPrice: 0,
        supplierName,
        supplierInvoice: '',
        rackLocation: '',
        note: ''
      });
      setSelectedMedicine(null);
      setSearch('');
      medicineInputRef.current?.focus();
      queryClient.invalidateQueries({ queryKey: ['stock-today'] });
      queryClient.invalidateQueries({ queryKey: ['stock-list'] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Failed to add stock')
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch<{ id: string }>(`/api/medicines/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Entry removed');
      queryClient.invalidateQueries({ queryKey: ['stock-today'] });
    }
  });

  const onSubmit = form.handleSubmit((values) => {
    setError('');
    addMutation.mutate({
      ...values,
      medicineId: selectedMedicine?.id,
      sellingPrice: values.sellingPrice || values.mrp
    });
  });

  const expiry = useWatch({ control: form.control, name: 'expiryDate' });
  const expiryDate = expiry ? parse(expiry, 'MM/yyyy', new Date()) : null;
  const expiryDiffMonths = expiryDate
    ? (expiryDate.getFullYear() - new Date().getFullYear()) * 12 + (expiryDate.getMonth() - new Date().getMonth())
    : 999;

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card className="lg:col-span-3">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Stock Entry</CardTitle>
          <Badge className="bg-emerald-600 text-white">Live - auto saves</Badge>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-5">
            <div className="space-y-2">
              <label className="text-sm font-medium">Medicine Name</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={medicineInputRef}
                  autoFocus
                  placeholder="Search medicine by name, salt or barcode"
                  className="pl-10"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    form.setValue('medicineName', e.target.value);
                  }}
                />
              </div>

              {searchQuery.data && search.length > 0 ? (
                <div className="max-h-60 space-y-2 overflow-auto rounded-lg border p-2">
                  {searchQuery.data.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="flex w-full items-start justify-between rounded-md p-2 text-left hover:bg-muted"
                      onClick={() => {
                        setSelectedMedicine(item);
                        setSearch(item.name);
                        form.setValue('medicineName', item.name);
                        form.setValue('genericName', item.genericName ?? '');
                        form.setValue('manufacturer', item.manufacturer ?? '');
                        form.setValue('category', (item.category as StockEntryInput['category']) ?? 'TABLET');
                      }}
                    >
                      <div>
                        <div className="font-medium">{item.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {item.genericName || 'No composition'} | {item.manufacturer || 'Unknown'}
                        </div>
                      </div>
                      <Badge
                        variant={
                          Number(item.stockQuantity ?? 0) <= Number(item.minStockLevel ?? 0)
                            ? 'destructive'
                            : 'secondary'
                        }
                      >
                        {item.stockQuantity ?? 0}
                      </Badge>
                    </button>
                  ))}
                  <Button type="button" variant="outline" className="w-full">
                    + Add New Medicine
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Manufacturer</label>
                <Input {...form.register('manufacturer')} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Category</label>
                <Select
                  value={category}
                  onValueChange={(v) => form.setValue('category', v as StockEntryInput['category'])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Unit Type</label>
                <Select
                  value={unitType}
                  onValueChange={(v) => form.setValue('unitType', v as StockEntryInput['unitType'])}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {units.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {unitType === 'STRIP' || unitType === 'BOX' ? (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Units per pack</label>
                  <Input type="number" {...form.register('unitsPerPack', { valueAsNumber: true })} />
                </div>
              ) : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Batch Number</label>
                <Input {...form.register('batchNumber')} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Expiry (MM/YYYY)</label>
                <Input placeholder="MM/YYYY" {...form.register('expiryDate')} />
                {expiryDate && expiryDiffMonths < 0 ? (
                  <Alert variant="destructive">
                    <AlertDescription>Already expired - cannot add</AlertDescription>
                  </Alert>
                ) : null}
                {expiryDate && expiryDiffMonths >= 0 && expiryDiffMonths < 3 ? (
                  <Alert>
                    <AlertDescription>
                      <AlertTriangle className="mr-1 inline h-4 w-4" />
                      Expiring soon
                    </AlertDescription>
                  </Alert>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Quantity Received</label>
                <Input type="number" {...form.register('quantityReceived', { valueAsNumber: true })} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Purchase Price per unit</label>
                <Input type="number" step="0.01" {...form.register('purchasePrice', { valueAsNumber: true })} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">MRP per unit</label>
                <Input
                  type="number"
                  step="0.01"
                  {...form.register('mrp', { valueAsNumber: true })}
                  onBlur={() => form.setValue('sellingPrice', form.getValues('mrp'))}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Selling Price per unit</label>
                <Input type="number" step="0.01" {...form.register('sellingPrice', { valueAsNumber: true })} />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Profit Margin</span>
              <Badge variant={margin > 15 ? 'secondary' : margin >= 5 ? 'outline' : 'destructive'}>
                {margin.toFixed(2)}%
              </Badge>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Supplier Name</label>
                <Input {...form.register('supplierName')} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Supplier Invoice Number</label>
                <Input {...form.register('supplierInvoice')} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Rack/Shelf Location</label>
                <Input {...form.register('rackLocation')} />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Short Note</label>
              <Textarea {...form.register('note')} />
            </div>

            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Button
              type="submit"
              className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700"
              disabled={addMutation.isPending}
            >
              Add to Stock
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Added Today</CardTitle>
          <Badge>{todayQuery.data?.length ?? 0}</Badge>
        </CardHeader>
        <CardContent className="max-h-[75vh] space-y-3 overflow-auto">
          {todayQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          ) : null}
          {!todayQuery.isLoading && (todayQuery.data?.length ?? 0) === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              No stock added today
            </div>
          ) : null}

          {todayQuery.data?.map((entry) => (
            <div key={entry.id} className="rounded-xl border p-3">
              <div className="flex items-center justify-between">
                <div className="font-medium">{entry.medicineName}</div>
                <Badge variant="outline">{entry.category}</Badge>
              </div>
              <div className="mt-1 text-sm text-muted-foreground">
                {entry.quantityReceived} {entry.unitType.toLowerCase()}
              </div>
              <div className="mt-1 text-sm">
                Purchase: {formatInr(entry.purchasePrice)} | MRP: {formatInr(entry.mrp)} | Margin:{' '}
                {entry.marginPercent.toFixed(1)}%
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Batch {entry.batchNumber} | Exp {entry.expiryDate}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {entry.supplierName || 'No supplier'} |{' '}
                {formatDistanceToNow(new Date(entry.createdAt), { addSuffix: true })}
              </div>
              <div className="mt-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline">
                      <Trash2 className="mr-1 h-3 w-3" />
                      Delete
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this entry?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will soft delete the medicine record from the list.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => deleteMutation.mutate(entry.id)}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
