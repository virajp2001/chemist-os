import { startOfDay, endOfDay, subDays, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { daysFromNow } from '@/shared/dates';
import { totalStock } from '@/modules/inventory/inventory.service';

export async function getTodayStats() {
  const today = new Date();
  const todayStart = startOfDay(today);
  const todayEnd = endOfDay(today);
  const yesterdayStart = startOfDay(subDays(today, 1));
  const yesterdayEnd = endOfDay(subDays(today, 1));

  // Today's sales
  const todaySalesResult = await prisma.sale.aggregate({
    _sum: { totalAmount: true },
    where: { createdAt: { gte: todayStart, lte: todayEnd } }
  });
  const todaySales = todaySalesResult._sum.totalAmount || 0;

  // Yesterday's sales
  const yesterdaySalesResult = await prisma.sale.aggregate({
    _sum: { totalAmount: true },
    where: { createdAt: { gte: yesterdayStart, lte: yesterdayEnd } }
  });
  const yesterdaySales = yesterdaySalesResult._sum.totalAmount || 0;

  // Today's bills
  const todayBills = await prisma.sale.count({
    where: { createdAt: { gte: todayStart, lte: todayEnd } }
  });

  // Payment mode totals
  const paymentTotals = await prisma.sale.groupBy({
    by: ['paymentMode'],
    _sum: { totalAmount: true },
    where: { createdAt: { gte: todayStart, lte: todayEnd } }
  });

  const cashTotal = paymentTotals.find((p) => p.paymentMode === 'CASH')?._sum.totalAmount || 0;
  const upiTotal = paymentTotals.find((p) => p.paymentMode === 'UPI')?._sum.totalAmount || 0;
  const creditTotal = paymentTotals.find((p) => p.paymentMode === 'CREDIT')?._sum.totalAmount || 0;

  // Today's profit
  const todayProfitResult = await prisma.saleItem.aggregate({
    _sum: {
      totalPrice: true
    },
    where: {
      sale: { createdAt: { gte: todayStart, lte: todayEnd } }
    }
  });
  // Note: This is simplified, actual profit calculation needs purchase price
  // For now, using total sales as proxy
  const todayProfit = todayProfitResult._sum.totalPrice || 0;

  // Total stock value
  const stockValueResult = await prisma.batch.aggregate({
    _sum: {
      quantityLeft: true,
      purchasePrice: true
    }
  });
  const totalStockValue = (stockValueResult._sum.quantityLeft || 0) * (stockValueResult._sum.purchasePrice || 0);

  // Unique medicines
  const uniqueMedicines = await prisma.medicine.count({
    where: { isActive: true }
  });

  // Low stock count
  const lowStockMedicines = await prisma.medicine.findMany({
    select: { id: true, minStockLevel: true }
  });

  let lowStockCount = 0;
  for (const med of lowStockMedicines) {
    const totalStock = await prisma.batch.aggregate({
      _sum: { quantityLeft: true },
      where: { medicineId: med.id }
    });
    if ((totalStock._sum.quantityLeft || 0) < med.minStockLevel) {
      lowStockCount++;
    }
  }

  // Expiring soon and expired
  const thirtyDaysFromNow = new Date();
  thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

  const expiringSoonCount = await prisma.batch.count({
    where: {
      expiryDate: { lte: thirtyDaysFromNow, gte: today },
      quantityLeft: { gt: 0 }
    }
  });

  const expiredCount = await prisma.batch.count({
    where: {
      expiryDate: { lt: today },
      quantityLeft: { gt: 0 }
    }
  });

  return {
    todaySales,
    yesterdaySales,
    todayBills,
    cashTotal,
    upiTotal,
    creditTotal,
    todayProfit,
    totalStockValue,
    uniqueMedicines,
    lowStockCount,
    expiringSoonCount,
    expiredCount
  };
}

type DailySalesRow = { date: Date; sales: unknown; bills: unknown };
type DailyProfitRow = { date: Date; profit: unknown };

/** Postgres DATE values arrive as Date objects; compare by calendar day, not by reference. */
const dayKey = (d: Date) => new Date(d).toISOString().slice(0, 10);

export async function getSalesChartData(period: '7d' | '30d' | '3m') {
  let startDate: Date;
  const endDate = new Date();

  switch (period) {
    case '7d':
      startDate = subDays(endDate, 7);
      break;
    case '30d':
      startDate = subDays(endDate, 30);
      break;
    case '3m':
      startDate = subMonths(endDate, 3);
      break;
  }

  // Use raw query for date grouping
  const salesData = await prisma.$queryRaw<DailySalesRow[]>`
    SELECT
      DATE(s."createdAt") as date,
      SUM(s."totalAmount") as sales,
      COUNT(s.id) as bills
    FROM "Sale" s
    WHERE s."createdAt" >= ${startDate} AND s."createdAt" <= ${endDate}
    GROUP BY DATE(s."createdAt")
    ORDER BY date
  `;

  // For profit, we need to calculate from sale items
  const profitData = await prisma.$queryRaw<DailyProfitRow[]>`
    SELECT
      DATE(s."createdAt") as date,
      SUM((si."pricePerUnit" - b."purchasePrice") * si.quantity) as profit
    FROM "SaleItem" si
    JOIN "Batch" b ON si."batchId" = b.id
    JOIN "Sale" s ON si."saleId" = s.id
    WHERE s."createdAt" >= ${startDate} AND s."createdAt" <= ${endDate}
    GROUP BY DATE(s."createdAt")
    ORDER BY date
  `;

  // Combine the data
  const profitByDay = new Map(profitData.map((p) => [dayKey(p.date), p.profit]));
  const combined = salesData.map((sale) => {
    const profit = profitByDay.get(dayKey(sale.date));
    return {
      date: sale.date,
      sales: Number(sale.sales) || 0,
      profit: Number(profit) || 0,
      bills: Number(sale.bills) || 0
    };
  });

  return combined;
}

/** Top sellers for the current calendar month. */
export async function getTopMedicines() {
  const startDate = startOfMonth(new Date());
  const endDate = endOfMonth(new Date());

  const topMedicines = await prisma.saleItem.groupBy({
    by: ['medicineId'],
    _sum: {
      quantity: true,
      totalPrice: true
    },
    where: {
      sale: {
        createdAt: { gte: startDate, lte: endDate }
      }
    },
    orderBy: {
      _sum: {
        quantity: 'desc'
      }
    },
    take: 8
  });

  const medicines = await prisma.medicine.findMany({
    where: {
      id: { in: topMedicines.map((t) => t.medicineId) }
    },
    select: {
      id: true,
      name: true,
      category: true
    }
  });

  return topMedicines.map((tm) => {
    const medicine = medicines.find((m) => m.id === tm.medicineId);
    return {
      medicineId: tm.medicineId,
      name: medicine?.name || '',
      category: medicine?.category || 'OTHER',
      quantity: tm._sum.quantity || 0,
      revenue: tm._sum.totalPrice || 0
    };
  });
}

export async function getAlerts() {
  const today = new Date();
  const thirtyDaysFromNow = new Date();
  thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);

  const expired = await prisma.batch.findMany({
    where: {
      expiryDate: { lt: today },
      quantityLeft: { gt: 0 }
    },
    include: {
      medicine: { select: { name: true } }
    }
  });

  const expiringSoon = await prisma.batch.findMany({
    where: {
      expiryDate: { gte: today, lte: thirtyDaysFromNow },
      quantityLeft: { gt: 0 }
    },
    include: {
      medicine: { select: { name: true } }
    }
  });

  const lowStockMedicines = await prisma.medicine.findMany({
    where: { isActive: true },
    select: { id: true, name: true, minStockLevel: true }
  });

  const lowStock = [];
  for (const med of lowStockMedicines) {
    const totalStock = await prisma.batch.aggregate({
      _sum: { quantityLeft: true },
      where: { medicineId: med.id }
    });
    const currentStock = totalStock._sum.quantityLeft || 0;
    if (currentStock < med.minStockLevel) {
      lowStock.push({
        medicineId: med.id,
        name: med.name,
        currentStock,
        minStockLevel: med.minStockLevel
      });
    }
  }

  return {
    expired: expired.map((b) => ({
      batchId: b.id,
      medicineName: b.medicine.name,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      quantityLeft: b.quantityLeft
    })),
    expiringSoon: expiringSoon.map((b) => ({
      batchId: b.id,
      medicineName: b.medicine.name,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      quantityLeft: b.quantityLeft,
      daysUntilExpiry: Math.ceil((b.expiryDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
    })),
    lowStock
  };
}

export async function getRecentSales(limit: number = 10) {
  const sales = await prisma.sale.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    include: {
      customer: { select: { name: true, isWalkIn: true } },
      saleItems: { select: { id: true } }
    }
  });

  return sales.map((sale) => ({
    id: sale.id,
    billNumber: sale.billNumber,
    customerName: sale.customer?.isWalkIn ? 'Walk-in' : sale.customer?.name || 'Unknown',
    itemsCount: sale.saleItems.length,
    totalAmount: sale.totalAmount,
    paymentMode: sale.paymentMode,
    createdAt: sale.createdAt
  }));
}

export async function getTodayStockEntries() {
  const todayStart = startOfDay(new Date());
  const todayEnd = endOfDay(new Date());

  const batches = await prisma.batch.findMany({
    where: {
      createdAt: { gte: todayStart, lte: todayEnd }
    },
    include: {
      medicine: { select: { name: true } },
      supplier: { select: { name: true } }
    },
    orderBy: { createdAt: 'desc' }
  });

  return batches.map((batch) => ({
    id: batch.id,
    medicineName: batch.medicine.name,
    quantityReceived: batch.quantityIn,
    supplierName: batch.supplier?.name || 'Unknown',
    createdAt: batch.createdAt
  }));
}
/** Compact KPI summary used by the dashboard header. */
export async function getSummary() {
  const todayStart = startOfDay(new Date());
  const now = new Date();

  const [todaySales, billsToday, medicines, expirySoon] = await Promise.all([
    prisma.sale.aggregate({ _sum: { totalAmount: true }, where: { createdAt: { gte: todayStart } } }),
    prisma.sale.count({ where: { createdAt: { gte: todayStart } } }),
    prisma.medicine.findMany({ include: { batches: true } }),
    prisma.batch.count({ where: { expiryDate: { gte: now, lte: daysFromNow(30) }, quantityLeft: { gt: 0 } } })
  ]);

  const lowStock = medicines.filter((m) => totalStock(m.batches) <= m.minStockLevel).length;

  return {
    todaySales: todaySales._sum.totalAmount ?? 0,
    billsToday,
    lowStock,
    expirySoon,
    pendingPO: 0,
    salesTrend30d: []
  };
}
