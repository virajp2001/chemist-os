import { z } from 'zod';

export const stockEntrySchema = z.object({
  medicineId: z.string().optional(),
  medicineName: z.string().min(2),
  genericName: z.string().optional(),
  manufacturer: z.string().min(2),
  category: z.enum(['TABLET', 'SYRUP', 'INJECTION', 'CAPSULE', 'CREAM', 'DROPS', 'POWDER', 'DEVICE', 'OTHER']),
  unitType: z.enum(['STRIP', 'BOTTLE', 'BOX', 'PIECE', 'VIAL', 'TUBE', 'SACHET']),
  unitsPerPack: z.number().int().positive().default(10),
  batchNumber: z.string().min(1),
  expiryDate: z.string().min(7),
  quantityReceived: z.number().int().positive(),
  purchasePrice: z.number().positive(),
  mrp: z.number().positive(),
  sellingPrice: z.number().positive(),
  supplierName: z.string().optional(),
  supplierInvoice: z.string().optional(),
  rackLocation: z.string().optional(),
  note: z.string().optional()
});

export type StockEntryInput = z.infer<typeof stockEntrySchema>;

/** Editable master-data fields of a medicine (mirrors the backend's update schema). */
export const updateMedicineSchema = z
  .object({
    name: z.string().min(2),
    genericName: z.string().optional(),
    manufacturer: z.string().optional(),
    category: stockEntrySchema.shape.category,
    unitType: stockEntrySchema.shape.unitType,
    unitsPerPack: z.number().int().positive(),
    minStockLevel: z.number().int().nonnegative(),
    rackLocation: z.string().optional(),
    requiresRx: z.boolean()
  })
  .partial();

export const stockListQuerySchema = z.object({
  search: z
    .string()
    .default('')
    .transform((s) => s.toLowerCase()),
  category: z.string().default('ALL'),
  status: z.enum(['ALL', 'LOW_STOCK', 'OUT_OF_STOCK', 'EXPIRING', 'EXPIRED']).catch('ALL'),
  sortBy: z.enum(['name', 'stock', 'expiry', 'updatedAt']).catch('name'),
  sortOrder: z.enum(['asc', 'desc']).catch('asc'),
  page: z.coerce.number().int().positive().catch(1),
  limit: z.coerce.number().int().positive().max(200).catch(20)
});

export type UpdateMedicineInput = z.infer<typeof updateMedicineSchema>;
export type StockListQuery = z.infer<typeof stockListQuerySchema>;
