import type { FastifyInstance } from 'fastify';
import { authorize } from '@/shared/authz';
import { dateRangeQuerySchema, daysQuerySchema, validate } from '@/shared/validation';
import * as reportsService from './reports.service';

const pharmacist = { preHandler: authorize('PHARMACIST') };
const admin = { preHandler: authorize('ADMIN') };

export async function reportsRoutes(app: FastifyInstance) {
  app.get('/sales', pharmacist, async (req) => reportsService.salesReport(validate(dateRangeQuerySchema, req.query)));

  app.get('/purchases', pharmacist, async (req) =>
    reportsService.purchasesReport(validate(dateRangeQuerySchema, req.query))
  );

  app.get('/profit-loss', admin, async (req) =>
    reportsService.profitLossReport(validate(dateRangeQuerySchema, req.query))
  );

  app.get('/expiry', pharmacist, async (req) => {
    const { days } = validate(daysQuerySchema, req.query);
    return reportsService.expiryReport(days);
  });

  app.get('/stock', pharmacist, async () => reportsService.stockReport());

  app.get('/top-selling', pharmacist, async () => reportsService.topSellingReport());

  app.get('/gst', admin, async (req) => reportsService.gstReport(validate(dateRangeQuerySchema, req.query)));

  app.get('/customers', pharmacist, async () => reportsService.customersReport());

  app.get('/user-activity', admin, async (req) =>
    reportsService.userActivityReport(validate(dateRangeQuerySchema, req.query))
  );
}
