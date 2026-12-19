import { parseBody, withAuth } from '@/server/api';
import { customerPaymentSchema } from '@/lib/validations/customer';
import { createCustomerPayment, getCustomerPayments } from '@/server/services/customer.service';

export const GET = withAuth<{ id: string }>(({ token, params }) => getCustomerPayments(token, params.id), {
  message: 'Customer payments loaded'
});

export const POST = withAuth<{ id: string }>(
  async ({ req, token, params }) =>
    createCustomerPayment(token, params.id, await parseBody(req, customerPaymentSchema)),
  { message: 'Customer payment recorded', status: 201 }
);
