import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { daysQuerySchema, idParamSchema, validate } from '@/shared/validation';
import {
  adjustStockSchema,
  createMedicineSchema,
  medicineIdParamSchema,
  updateMedicineSchema
} from './inventory.schema';
import * as inventoryService from './inventory.service';

const cashier = { preHandler: authorize('CASHIER') };
const pharmacist = { preHandler: authorize('PHARMACIST') };

export async function inventoryRoutes(app: FastifyInstance) {
  app.get('/', cashier, async () => inventoryService.listMedicinesWithStock());

  app.get('/low-stock', pharmacist, async () => inventoryService.listLowStock());

  app.get('/near-expiry', pharmacist, async (req) => {
    const { days } = validate(daysQuerySchema, req.query);
    return inventoryService.listNearExpiry(days);
  });

  app.get('/substitute/:medicineId', cashier, async (req) => {
    const { medicineId } = validate(medicineIdParamSchema, req.params);
    return inventoryService.listSubstitutes(medicineId);
  });

  app.post('/', pharmacist, async (req, reply) => {
    const input = validate(createMedicineSchema, req.body);
    const created = await inventoryService.createMedicine(input, getActorId(req));
    return reply.code(201).send(created);
  });

  app.post('/adjust-stock', pharmacist, async (req) => {
    const input = validate(adjustStockSchema, req.body);
    return inventoryService.adjustStock(input, getActorId(req));
  });

  app.put('/:id', pharmacist, async (req) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(updateMedicineSchema, req.body);
    return inventoryService.updateMedicine(id, input, getActorId(req));
  });

  app.delete('/:id', pharmacist, async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return inventoryService.deactivateMedicine(id, getActorId(req));
  });
}
