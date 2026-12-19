const { MovementType, PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set');
}
const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

(async () => {
  try {
    const med = await prisma.medicine.findFirst({ where: { name: { contains: 'Para', mode: 'insensitive' } } });
    console.log('found', med?.id, med?.name);
    if (med) {
      let batch = await prisma.batch.findFirst({ where: { medicineId: med.id }, orderBy: { createdAt: 'desc' } });
      if (!batch) {
        batch = await prisma.batch.create({
          data: { medicineId: med.id, expiryDate: '2026-12-31', mrp: 10, purchasePrice: 8, quantityLeft: 0 }
        });
      }
      const newQty = batch.quantityLeft + 5;
      await prisma.batch.update({ where: { id: batch.id }, data: { quantityLeft: newQty } });
      await prisma.stockMovement.create({
        data: { batchId: batch.id, type: MovementType.IN, quantity: 5, reason: 'added via script', userId: 'system' }
      });
      console.log('added 5, newQty', newQty);
    } else {
      console.log('no med found');
    }
  } catch (e) {
    console.error(e);
  } finally {
    await prisma.$disconnect();
  }
})();
