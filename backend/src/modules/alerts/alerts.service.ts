import { prisma } from '@/lib/prisma';
import { daysFromNow } from '@/shared/dates';
import { totalStock } from '@/modules/inventory/inventory.service';

const EXPIRY_WINDOW_DAYS = 30;

export async function listAlerts() {
  const [medicines, batches] = await Promise.all([
    prisma.medicine.findMany({ include: { batches: true } }),
    prisma.batch.findMany({ where: { quantityLeft: { gt: 0 } }, include: { medicine: true } })
  ]);

  const now = new Date();
  const expiryCutoff = daysFromNow(EXPIRY_WINDOW_DAYS);

  const lowStockAlerts = medicines
    .filter((m) => totalStock(m.batches) <= m.minStockLevel)
    .map((m) => ({
      id: `LOW-${m.id}`,
      type: 'LOW_STOCK',
      message: `${m.name} is below threshold`,
      isRead: false,
      createdAt: now
    }));

  const expiryAlerts = batches
    .filter((b) => b.expiryDate <= expiryCutoff)
    .map((b) => ({
      id: `EXP-${b.id}`,
      type: 'EXPIRY',
      message: `${b.medicine.name} batch ${b.batchNumber} nearing expiry`,
      isRead: false,
      createdAt: now
    }));

  return [...lowStockAlerts, ...expiryAlerts];
}
