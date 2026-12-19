import { parseBody, withAuth } from '@/server/api';
import { customerPaymentSchema } from '@/lib/validations/customer';
import { createSalePayment } from '@/server/services/customer.service';

export const POST = withAuth<{ id: string; saleId: string }>(
  async ({ req, token, params }) =>
    createSalePayment(token, params.id, params.saleId, await parseBody(req, customerPaymentSchema)),
  { message: 'Bill payment recorded', status: 201 }
);
