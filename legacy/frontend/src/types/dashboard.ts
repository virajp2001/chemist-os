/** Shapes returned by the backend /dashboard endpoints (via this app's /api/dashboard routes). */

export type DashboardStats = {
  todaySales: number;
  yesterdaySales: number;
  todayBills: number;
  cashTotal: number;
  upiTotal: number;
  creditTotal: number;
  todayProfit: number;
  totalStockValue: number;
  uniqueMedicines: number;
  lowStockCount: number;
  expiringSoonCount: number;
  expiredCount: number;
};

export type SalesChartPoint = {
  date: string;
  sales: number;
  profit: number;
  bills: number;
};

export type TopMedicine = {
  medicineId: string;
  name: string;
  category: string;
  quantity: number;
  revenue: number;
};

export type RecentSale = {
  id: string;
  billNumber: string;
  customerName: string;
  itemsCount: number;
  totalAmount: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  createdAt: string;
};

export type DashboardAlerts = {
  expired: Array<{
    batchId: string;
    medicineName: string;
    batchNumber?: string;
    expiryDate: string;
    quantityLeft?: number;
  }>;
  expiringSoon: Array<{
    batchId: string;
    medicineName: string;
    batchNumber?: string;
    expiryDate?: string;
    daysUntilExpiry: number;
  }>;
  lowStock: Array<{ medicineId: string; name: string; currentStock: number; minStockLevel: number }>;
};
