import 'server-only';
import type { StockEntryInput } from '@/lib/validations/stock';
import type { MedicineItem, StockEntry } from '@/types';
import { backendRequest } from '@/server/backend';
import { expiryStatus, marginPercent, stockStatus } from '@/lib/utils/stock';
import type { StockListQuery, UpdateMedicineInput } from '@/lib/validations/stock';

export async function searchMedicines(token: string, query: string): Promise<MedicineItem[]> {
  const list = await backendRequest<MedicineItem[]>({ path: '/api/v1/medicines', token });
  const q = query.trim().toLowerCase();
  if (!q) return list.slice(0, 20);
  return list
    .filter((m) =>
      [m.name, m.genericName ?? '', m.manufacturer ?? '', m.barcode ?? ''].join(' ').toLowerCase().includes(q)
    )
    .slice(0, 20);
}

export async function createMedicine(token: string, input: StockEntryInput): Promise<MedicineItem> {
  return backendRequest<MedicineItem>({
    path: '/api/v1/medicines',
    token,
    method: 'POST',
    body: {
      name: input.medicineName,
      genericName: input.genericName,
      manufacturer: input.manufacturer,
      category: input.category,
      unitType: input.unitType,
      unitsPerPack: input.unitsPerPack,
      minStockLevel: 10,
      rackLocation: input.rackLocation,
      requiresRx: false
    }
  });
}

export async function addBatchToMedicine(token: string, medicineId: string, input: StockEntryInput): Promise<void> {
  const [month, year] = input.expiryDate.split('/').map((v) => Number(v));
  const expiryDate = new Date(year, month - 1, 1).toISOString();
  await backendRequest({
    path: '/api/v1/purchase-orders',
    token,
    method: 'POST',
    body: {
      medicineId,
      batchNumber: input.batchNumber,
      expiryDate,
      quantityIn: input.quantityReceived,
      purchasePrice: input.purchasePrice,
      mrp: input.mrp,
      sellingPrice: input.sellingPrice,
      supplierInvoice: input.supplierInvoice,
      note: input.note
    }
  });
}

export async function addStockEntry(token: string, input: StockEntryInput): Promise<StockEntry> {
  const medicine = input.medicineId
    ? await getMedicineById(token, input.medicineId)
    : await createMedicine(token, input);
  if (!medicine) throw new Error('Medicine not found');
  await addBatchToMedicine(token, medicine.id, input);

  return {
    id: medicine.id,
    medicineName: medicine.name,
    category: input.category,
    quantityReceived: input.quantityReceived,
    unitType: input.unitType,
    purchasePrice: input.purchasePrice,
    mrp: input.mrp,
    sellingPrice: input.sellingPrice,
    marginPercent: marginPercent(input.purchasePrice, input.sellingPrice),
    batchNumber: input.batchNumber,
    expiryDate: input.expiryDate,
    supplierName: input.supplierName,
    createdAt: new Date().toISOString()
  };
}

export async function listStock(token: string): Promise<MedicineItem[]> {
  return backendRequest<MedicineItem[]>({ path: '/api/v1/medicines', token });
}

export async function listTodayStockEntries(token: string): Promise<StockEntry[]> {
  const batches = await backendRequest<
    Array<{
      id: string;
      createdAt: string;
      batchNumber: string;
      expiryDate: string;
      quantityIn: number;
      purchasePrice: number;
      mrp: number;
      sellingPrice: number;
      supplier?: { name?: string };
      medicine: { id: string; name: string; category: string; unitType: string };
    }>
  >({ path: '/api/v1/purchase-orders', token });
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  return batches
    .filter((b) => new Date(b.createdAt) >= start)
    .map((b) => ({
      id: b.id,
      medicineName: b.medicine.name,
      category: b.medicine.category ?? 'OTHER',
      quantityReceived: b.quantityIn,
      unitType: b.medicine.unitType ?? 'UNIT',
      purchasePrice: Number(b.purchasePrice ?? 0),
      mrp: Number(b.mrp ?? 0),
      sellingPrice: Number(b.sellingPrice ?? 0),
      marginPercent: marginPercent(Number(b.purchasePrice ?? 0), Number(b.sellingPrice ?? 0)),
      batchNumber: b.batchNumber ?? '-',
      expiryDate: b.expiryDate ?? '-',
      supplierName: b.supplier?.name,
      createdAt: b.createdAt ?? new Date().toISOString()
    }))
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
}

export async function getMedicineById(token: string, id: string): Promise<MedicineItem | null> {
  const list = await backendRequest<MedicineItem[]>({ path: '/api/v1/medicines', token });
  return list.find((m) => m.id === id) ?? null;
}

export async function updateMedicine(token: string, id: string, payload: UpdateMedicineInput): Promise<MedicineItem> {
  return backendRequest<MedicineItem>({
    path: `/api/v1/medicines/${id}`,
    token,
    method: 'PUT',
    body: payload
  });
}

export async function softDeleteMedicine(token: string, id: string): Promise<{ id: string }> {
  return backendRequest<{ id: string }>({
    path: `/api/v1/medicines/${id}`,
    token,
    method: 'DELETE'
  });
}

/** Filters and sorts the stock list for the stock dashboard table. */
export function filterAndSortStock(rows: MedicineItem[], query: StockListQuery): MedicineItem[] {
  const { search, category, status, sortBy, sortOrder } = query;

  const filtered = rows.filter((m) => {
    if (search && ![m.name, m.genericName ?? '', m.manufacturer ?? ''].join(' ').toLowerCase().includes(search)) {
      return false;
    }
    if (category !== 'ALL' && (m.category ?? 'OTHER') !== category) return false;

    if (status !== 'ALL') {
      const s = stockStatus(Number(m.stockQuantity ?? 0), Number(m.minStockLevel ?? 0));
      const e = m.expiryDate ? expiryStatus(new Date(m.expiryDate)) : 'ok';
      if (status === 'LOW_STOCK' && s !== 'low') return false;
      if (status === 'OUT_OF_STOCK' && s !== 'out') return false;
      if (status === 'EXPIRING' && e !== 'soon') return false;
      if (status === 'EXPIRED' && e !== 'expired') return false;
    }
    return true;
  });

  const dir = sortOrder === 'asc' ? 1 : -1;
  const time = (value?: string) => (value ? +new Date(value) : 0);

  return filtered.sort((a, b) => {
    if (sortBy === 'stock') return (Number(a.stockQuantity ?? 0) - Number(b.stockQuantity ?? 0)) * dir;
    if (sortBy === 'expiry') return (time(a.expiryDate) - time(b.expiryDate)) * dir;
    if (sortBy === 'updatedAt') return (time(a.createdAt) - time(b.createdAt)) * dir;
    return (a.name ?? '').localeCompare(b.name ?? '') * dir;
  });
}
