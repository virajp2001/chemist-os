import type { FastifyInstance } from 'fastify';

// Placeholder: settings are not persisted yet (no Settings model in the schema).
const DEFAULT_SETTINGS = {
  shopName: 'MediDukan',
  gstin: '',
  drugLicense: '',
  lowStockThreshold: 10,
  returnPolicyDays: 7
};

export async function settingsRoutes(app: FastifyInstance) {
  app.get('/', async () => DEFAULT_SETTINGS);

  app.put('/', async (req) => req.body);
}
