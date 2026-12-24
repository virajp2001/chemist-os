import { z } from 'zod';
import { Category, UnitType } from '@prisma/client';

const medicineFields = {
  name: z.string().min(2),
  genericName: z.string().optional(),
  manufacturer: z.string().optional(),
  category: z.nativeEnum(Category),
  unitType: z.nativeEnum(UnitType),
  unitsPerPack: z.number().int().positive(),
  minStockLevel: z.number().int().nonnegative(),
  rackLocation: z.string().optional(),
  requiresRx: z.boolean().optional()
};

export const createMedicineSchema = z.object({
  ...medicineFields,
  unitsPerPack: medicineFields.unitsPerPack.default(10),
  minStockLevel: medicineFields.minStockLevel.default(10),
  // Optional opening stock: a batch is created only when all of these are present.
  batchNumber: z.string().optional(),
  expiryDate: z.string().datetime().optional(),
  quantityReceived: z.number().int().positive().optional(),
  purchasePrice: z.number().positive().optional(),
  mrp: z.number().positive().optional(),
  sellingPrice: z.number().positive().optional(),
  supplierId: z.string().optional(),
  supplierInvoice: z.string().optional(),
  note: z.string().optional()
});

/** Only master-data fields can be updated; stock changes go through adjust-stock. */
export const updateMedicineSchema = z.object(medicineFields).partial();

export const adjustStockSchema = z.object({
  medicineId: z.string().min(1),
  quantity: z.number().int(),
  reason: z.string().min(1)
});

export const medicineIdParamSchema = z.object({ medicineId: z.string().min(1) });

export type CreateMedicineInput = z.infer<typeof createMedicineSchema>;
export type UpdateMedicineInput = z.infer<typeof updateMedicineSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
