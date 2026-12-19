import { MovementType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { daysFromNow } from '@/shared/dates';
import { badRequest, notFound } from '@/shared/errors';
import type { AdjustStockInput, CreateMedicineInput, UpdateMedicineInput } from './inventory.schema';

/** Stock on hand = sum of quantity left across all batches. */
export function totalStock(batches: Array<{ quantityLeft: number }>): number {
  return batches.reduce((sum, b) => sum + b.quantityLeft, 0);
}

export async function listMedicinesWithStock() {
  const medicines = await prisma.medicine.findMany({ include: { batches: true }, orderBy: { createdAt: 'desc' } });
  return medicines.map((m) => {
    const nearestBatch = [...m.batches].sort((a, b) => +a.expiryDate - +b.expiryDate)[0];
    return {
      ...m,
      stockQuantity: totalStock(m.batches),
      batchNumber: nearestBatch?.batchNumber,
      expiryDate: nearestBatch?.expiryDate,
      purchasePrice: nearestBatch?.purchasePrice,
      sellingPrice: nearestBatch?.sellingPrice,
      mrp: nearestBatch?.mrp
    };
  });
}

export async function listLowStock() {
  const rows = await listMedicinesWithStock();
  return rows.filter((m) => m.stockQuantity <= m.minStockLevel);
}

export function listNearExpiry(days: number) {
  return prisma.batch.findMany({
    where: { expiryDate: { gte: new Date(), lte: daysFromNow(days) }, quantityLeft: { gt: 0 } },
    include: { medicine: true },
    orderBy: { expiryDate: 'asc' }
  });
}

export async function listSubstitutes(medicineId: string) {
  const medicine = await prisma.medicine.findUnique({ where: { id: medicineId } });
  if (!medicine) throw notFound('Medicine not found');

  const rows = await prisma.medicine.findMany({
    where: { id: { not: medicineId }, genericName: medicine.genericName },
    include: { batches: true }
  });
  return rows.filter((m) => totalStock(m.batches) > 0);
}

export async function createMedicine(data: CreateMedicineInput, actorId?: string) {
  const created = await prisma.$transaction(async (tx) => {
    const medicine = await tx.medicine.create({
      data: {
        name: data.name,
        genericName: data.genericName,
        manufacturer: data.manufacturer,
        category: data.category,
        unitType: data.unitType,
        unitsPerPack: data.unitsPerPack,
        minStockLevel: data.minStockLevel,
        rackLocation: data.rackLocation,
        requiresRx: data.requiresRx ?? false
      }
    });

    const hasOpeningStock =
      data.batchNumber &&
      data.expiryDate &&
      data.quantityReceived &&
      data.purchasePrice &&
      data.mrp &&
      data.sellingPrice;

    if (hasOpeningStock) {
      const batch = await tx.batch.create({
        data: {
          medicineId: medicine.id,
          supplierId: data.supplierId,
          batchNumber: data.batchNumber!,
          expiryDate: new Date(data.expiryDate!),
          quantityIn: data.quantityReceived!,
          quantityLeft: data.quantityReceived!,
          purchasePrice: data.purchasePrice!,
          mrp: data.mrp!,
          sellingPrice: data.sellingPrice!,
          supplierInvoice: data.supplierInvoice,
          note: data.note
        }
      });
      await tx.stockMovement.create({
        data: {
          batchId: batch.id,
          type: MovementType.IN,
          quantity: data.quantityReceived!,
          reason: 'Opening stock',
          userId: actorId ?? 'system'
        }
      });
    }

    return medicine;
  });

  await logActivity({ userId: actorId, action: 'CREATE', entity: 'MEDICINE', entityId: created.id });
  return created;
}

export async function adjustStock(input: AdjustStockInput, actorId?: string) {
  const result = await prisma.$transaction(async (tx) => {
    const targetBatch = await tx.batch.findFirst({
      where: { medicineId: input.medicineId },
      orderBy: { createdAt: 'desc' }
    });
    if (!targetBatch) throw notFound('No batch found for medicine');

    const nextQty = targetBatch.quantityLeft + input.quantity;
    if (nextQty < 0) throw badRequest('Insufficient stock');

    const updatedBatch = await tx.batch.update({
      where: { id: targetBatch.id },
      data: { quantityLeft: nextQty }
    });

    await tx.stockMovement.create({
      data: {
        batchId: targetBatch.id,
        type: MovementType.ADJUSTMENT,
        quantity: input.quantity,
        reason: input.reason,
        userId: actorId ?? 'system'
      }
    });

    return updatedBatch;
  });

  await logActivity({ userId: actorId, action: 'ADJUST', entity: 'STOCK', entityId: input.medicineId });
  return result;
}

export async function updateMedicine(id: string, input: UpdateMedicineInput, actorId?: string) {
  const updated = await prisma.medicine.update({ where: { id }, data: input });
  await logActivity({ userId: actorId, action: 'UPDATE', entity: 'MEDICINE', entityId: id });
  return updated;
}

/** Soft delete: keeps sales history intact. */
export async function deactivateMedicine(id: string, actorId?: string) {
  await prisma.medicine.update({ where: { id }, data: { isActive: false } });
  await logActivity({ userId: actorId, action: 'DELETE', entity: 'MEDICINE', entityId: id });
  return { id };
}
