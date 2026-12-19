import type { FastifyInstance } from 'fastify';
import { authRoutes } from '@/modules/auth/auth.routes';
import { usersRoutes } from '@/modules/users/users.routes';
import { inventoryRoutes } from '@/modules/inventory/inventory.routes';
import { alertsRoutes } from '@/modules/alerts/alerts.routes';
import { salesRoutes } from '@/modules/sales/sales.routes';
import { paymentsRoutes } from '@/modules/payments/payments.routes';
import { returnsRoutes } from '@/modules/returns/returns.routes';
import { customersRoutes } from '@/modules/customers/customers.routes';
import { prescriptionsRoutes } from '@/modules/prescriptions/prescriptions.routes';
import { suppliersRoutes } from '@/modules/suppliers/suppliers.routes';
import { purchasesRoutes } from '@/modules/purchases/purchases.routes';
import { reportsRoutes } from '@/modules/reports/reports.routes';
import { dashboardRoutes } from '@/modules/dashboard/dashboard.routes';
import { settingsRoutes } from '@/modules/settings/settings.routes';
import { expensesRoutes } from '@/modules/expenses/expenses.routes';
import { shiftsRoutes } from '@/modules/shifts/shifts.routes';
import { heldBillsRoutes } from '@/modules/held-bills/held-bills.routes';
import { dayCloseRoutes } from '@/modules/day-close/day-close.routes';

export async function registerV1Routes(app: FastifyInstance) {
  // Auth & Users
  app.register(authRoutes, { prefix: '/auth' });
  app.register(usersRoutes, { prefix: '/users' });

  // Inventory & Stock
  app.register(inventoryRoutes, { prefix: '/medicines' });
  app.register(alertsRoutes, { prefix: '/alerts' });

  // Sales & Billing
  app.register(salesRoutes, { prefix: '/sales' });
  app.register(paymentsRoutes, { prefix: '/payments' });
  app.register(returnsRoutes, { prefix: '/returns' });

  // POS: cash drawer shifts, parked bills, end-of-day
  app.register(shiftsRoutes, { prefix: '/shifts' });
  app.register(heldBillsRoutes, { prefix: '/held-bills' });
  app.register(dayCloseRoutes, { prefix: '/day-close' });

  // Customers & Prescriptions
  app.register(customersRoutes, { prefix: '/customers' });
  app.register(prescriptionsRoutes, { prefix: '/prescriptions' });

  // Suppliers & Purchases
  app.register(suppliersRoutes, { prefix: '/suppliers' });
  app.register(purchasesRoutes, { prefix: '/purchase-orders' });

  // Reports & Dashboard
  app.register(reportsRoutes, { prefix: '/reports' });
  app.register(dashboardRoutes, { prefix: '/dashboard' });

  // Settings & Expenses
  app.register(settingsRoutes, { prefix: '/settings' });
  app.register(expensesRoutes, { prefix: '/expenses' });
}
