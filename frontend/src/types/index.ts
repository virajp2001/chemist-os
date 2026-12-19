export type ApiResult<T> = {
  success: boolean;
  message: string;
  data: T;
};

export type MedicineItem = {
  id: string;
  name: string;
  genericName?: string | null;
  manufacturer?: string | null;
  category?: string;
  unitType?: string;
  unitsPerPack?: number;
  stockQuantity?: number;
  minStockLevel?: number;
  sellingPrice?: number;
  purchasePrice?: number;
  expiryDate?: string;
  batchNumber?: string;
  barcode?: string | null;
  rackLocation?: string | null;
  requiresRx?: boolean;
  createdAt?: string;
};

export type StockEntry = {
  id: string;
  medicineName: string;
  category: string;
  quantityReceived: number;
  unitType: string;
  purchasePrice: number;
  mrp: number;
  sellingPrice: number;
  marginPercent: number;
  batchNumber: string;
  expiryDate: string;
  supplierName?: string;
  createdAt: string;
};

export type SaleCartItem = {
  medicineId: string;
  medicineName: string;
  quantity: number;
  unit: 'STRIP' | 'LOOSE';
  rate: number;
  requiresRx?: boolean;
  batchId?: string;
};

export type SaleRecord = {
  id: string;
  billNumber?: string;
  invoiceNumber?: string;
  totalAmount?: number;
  grandTotal?: number;
  paymentMode?: string;
  createdAt: string;
  items: SaleCartItem[];
};
