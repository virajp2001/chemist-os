import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { dateRangeQuerySchema, idParamSchema, validate } from '@/shared/validation';
import { customerPaymentSchema, customerSaleParamsSchema, customerSchema, reminderLogSchema } from './customers.schema';
import * as customersService from './customers.service';

export async function customersRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  app.get('/aging', async () => customersService.getAgingReport());

  app.get('/', async () => customersService.listCustomers());

  app.post('/', async (req, reply) => {
    const input = validate(customerSchema, req.body);
    const created = await customersService.createCustomer(input, getActorId(req));
    return reply.code(201).send(created);
  });

  app.get('/:id', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return customersService.getCustomer(id);
  });

  app.put('/:id', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(customerSchema, req.body);
    return customersService.updateCustomer(id, input, getActorId(req));
  });

  app.get('/:id/history', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return customersService.getPurchaseHistory(id);
  });

  app.get('/:id/payments', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return customersService.listPayments(id);
  });

  app.post('/:id/payments', async (req, reply) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(customerPaymentSchema, req.body);
    const created = await customersService.addPayment(id, input, getActorId(req) ?? 'system');
    return reply.code(201).send(created);
  });

  app.post('/:id/sales/:saleId/payments', async (req, reply) => {
    const { id, saleId } = validate(customerSaleParamsSchema, req.params);
    const input = validate(customerPaymentSchema, req.body);
    const created = await customersService.addSalePayment(id, saleId, input, getActorId(req) ?? 'system');
    return reply.code(201).send(created);
  });

  app.get('/:id/statement', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    const { from, to } = validate(dateRangeQuerySchema, req.query);
    return customersService.getStatement(id, from, to);
  });

  app.post('/:id/reminder-log', async (req, reply) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(reminderLogSchema, req.body ?? {});
    const result = await customersService.logReminder(id, input, getActorId(req) ?? 'system');
    return reply.code(201).send(result);
  });
}
