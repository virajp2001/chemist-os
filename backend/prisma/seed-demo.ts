import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { PrismaClient, UserRole, PaymentMode, Category, UnitType } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { hashPassword } from '../src/modules/auth/password';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '..', '.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set');
}

const pool = new Pool({ connectionString: databaseUrl });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

type SeedUser = { username: string; role: UserRole; password: string; email: string };

const users: SeedUser[] = [
  { username: 'admin', role: UserRole.ADMIN, password: 'admin123', email: 'admin@example.com' },
  { username: 'pharmacist', role: UserRole.PHARMACIST, password: 'pharm1234', email: 'pharmacist@example.com' },
  { username: 'cashier', role: UserRole.CASHIER, password: 'cashier123', email: 'cashier@example.com' },
  { username: 'assistant', role: UserRole.CASHIER, password: 'assistant1234', email: 'assistant@example.com' }
];

const supplierPayload = [
  {
    name: 'Apollo Distributors',
    contact: 'Ramesh',
    phone: '9000001001',
    email: 'apollo@demo.local',
    gstNumber: '27AAPFA1111A1Z1',
    address: 'Mumbai'
  },
  {
    name: 'Zen Pharma Supply',
    contact: 'Kiran',
    phone: '9000001002',
    email: 'zen@demo.local',
    gstNumber: '27AAPFA1111A1Z2',
    address: 'Pune'
  },
  {
    name: 'HealthLine Wholesale',
    contact: 'Meera',
    phone: '9000001003',
    email: 'healthline@demo.local',
    gstNumber: '27AAPFA1111A1Z3',
    address: 'Nashik'
  }
];

const customerPayload = [
  { name: 'Walk-in Customer', phone: '9000010001', address: 'City Center', isWalkIn: true },
  { name: 'Aarav Sharma', phone: '9000010002', address: 'Sector 12', isWalkIn: false },
  { name: 'Neha Verma', phone: '9000010003', address: 'Green Park', isWalkIn: false },
  { name: 'Rahul Nair', phone: '9000010004', address: 'Lake View', isWalkIn: false },
  { name: 'Fatima Khan', phone: '9000010005', address: 'Hill Road', isWalkIn: false }
];

const medicinePayload: Array<{
  name: string;
  genericName: string;
  manufacturer: string;
  category: Category;
  unitType: UnitType;
  unitsPerPack: number;
  minStockLevel: number;
  rackLocation: string;
  requiresRx: boolean;
}> = [
  {
    name: 'Paracet 650',
    genericName: 'Paracetamol',
    manufacturer: 'MediLife',
    category: Category.TABLET,
    unitType: UnitType.STRIP,
    unitsPerPack: 15,
    minStockLevel: 20,
    rackLocation: 'A1',
    requiresRx: false
  },
  {
    name: 'AziMax 500',
    genericName: 'Azithromycin',
    manufacturer: 'HealWell',
    category: Category.TABLET,
    unitType: UnitType.STRIP,
    unitsPerPack: 3,
    minStockLevel: 10,
    rackLocation: 'A2',
    requiresRx: true
  },
  {
    name: 'CofDry Syrup',
    genericName: 'Dextromethorphan',
    manufacturer: 'NutraCare',
    category: Category.SYRUP,
    unitType: UnitType.BOTTLE,
    unitsPerPack: 1,
    minStockLevel: 12,
    rackLocation: 'B1',
    requiresRx: false
  },
  {
    name: 'VitC Plus',
    genericName: 'Ascorbic Acid',
    manufacturer: 'Wellness Co',
    category: Category.TABLET,
    unitType: UnitType.STRIP,
    unitsPerPack: 10,
    minStockLevel: 15,
    rackLocation: 'B2',
    requiresRx: false
  },
  {
    name: 'DermaCure Cream',
    genericName: 'Clotrimazole',
    manufacturer: 'SkinSafe',
    category: Category.CREAM,
    unitType: UnitType.TUBE,
    unitsPerPack: 1,
    minStockLevel: 8,
    rackLocation: 'C1',
    requiresRx: false
  },
  {
    name: 'GlucoCheck Strips',
    genericName: 'Diagnostic Strips',
    manufacturer: 'CareTech',
    category: Category.DEVICE,
    unitType: UnitType.BOX,
    unitsPerPack: 50,
    minStockLevel: 5,
    rackLocation: 'D1',
    requiresRx: false
  }
];

async function ensureUsers() {
  for (const user of users) {
    const hashed = await hashPassword(user.password);
    await prisma.user.upsert({
      where: { username: user.username },
      update: {
        role: user.role,
        email: user.email,
        isActive: true,
        password: hashed
      },
      create: {
        username: user.username,
        role: user.role,
        email: user.email,
        isActive: true,
        password: hashed
      }
    });
  }
}

async function ensureSuppliers() {
  const suppliers = [] as Awaited<ReturnType<typeof prisma.supplier.create>>[];
  for (const s of supplierPayload) {
    const existing = await prisma.supplier.findFirst({ where: { name: s.name } });
    if (existing) {
      suppliers.push(existing as Awaited<ReturnType<typeof prisma.supplier.create>>);
      continue;
    }
    suppliers.push(await prisma.supplier.create({ data: s }));
  }
  return suppliers;
}

async function ensureCustomers() {
  const customers = [] as Awaited<ReturnType<typeof prisma.customer.create>>[];
  for (const c of customerPayload) {
    const row = await prisma.customer.upsert({
      where: { phone: c.phone },
      update: { name: c.name, address: c.address, isWalkIn: c.isWalkIn },
      create: c
    });
    customers.push(row);
  }
  return customers;
}

async function ensureMedicinesAndBatches(supplierIds: string[]) {
  const medicines = [] as Awaited<ReturnType<typeof prisma.medicine.create>>[];
  const batches = [] as Awaited<ReturnType<typeof prisma.batch.create>>[];

  for (let i = 0; i < medicinePayload.length; i += 1) {
    const m = medicinePayload[i];
    const existingMedicine = await prisma.medicine.findFirst({ where: { name: m.name } });
    const medicine =
      existingMedicine ??
      (await prisma.medicine.create({
        data: m
      }));

    medicines.push(medicine as Awaited<ReturnType<typeof prisma.medicine.create>>);

    const demoBatchNumber = `DEMO-BATCH-${String(i + 1).padStart(3, '0')}`;
    let batch = await prisma.batch.findFirst({ where: { medicineId: medicine.id, batchNumber: demoBatchNumber } });
    if (!batch) {
      const expiry = new Date();
      expiry.setMonth(expiry.getMonth() + 12 + i);
      batch = await prisma.batch.create({
        data: {
          medicineId: medicine.id,
          supplierId: supplierIds[i % supplierIds.length],
          batchNumber: demoBatchNumber,
          expiryDate: expiry,
          quantityIn: 120,
          quantityLeft: 120,
          purchasePrice: 25 + i * 4,
          mrp: 40 + i * 5,
          sellingPrice: 36 + i * 5,
          supplierInvoice: `INV-DEMO-${i + 1}`,
          note: 'Demo stock'
        }
      });
    }
    batches.push(batch as Awaited<ReturnType<typeof prisma.batch.create>>);
  }

  return { medicines, batches };
}

async function ensureSales(params: {
  customers: Awaited<ReturnType<typeof prisma.customer.findMany>>;
  medicines: Awaited<ReturnType<typeof prisma.medicine.findMany>>;
  batches: Awaited<ReturnType<typeof prisma.batch.findMany>>;
  cashierId: string;
}) {
  const salesBlueprint = [
    { billNumber: 'DEMO-BILL-001', paymentMode: PaymentMode.CASH, customerIndex: 1 },
    { billNumber: 'DEMO-BILL-002', paymentMode: PaymentMode.UPI, customerIndex: 2 },
    { billNumber: 'DEMO-BILL-003', paymentMode: PaymentMode.CARD, customerIndex: 3 }
  ];

  const sales = [] as Awaited<ReturnType<typeof prisma.sale.create>>[];

  for (let i = 0; i < salesBlueprint.length; i += 1) {
    const b = salesBlueprint[i];
    const existing = await prisma.sale.findUnique({ where: { billNumber: b.billNumber } });
    if (existing) {
      sales.push(existing as Awaited<ReturnType<typeof prisma.sale.create>>);
      continue;
    }

    const m1 = params.medicines[(i * 2) % params.medicines.length];
    const m2 = params.medicines[(i * 2 + 1) % params.medicines.length];
    const batch1 = params.batches.find((bt) => bt.medicineId === m1.id)!;
    const batch2 = params.batches.find((bt) => bt.medicineId === m2.id)!;

    const qty1 = 2 + i;
    const qty2 = 1 + i;

    const unit1 = batch1.sellingPrice;
    const unit2 = batch2.sellingPrice;

    const subtotal = qty1 * unit1 + qty2 * unit2;
    const discountAmount = i;
    const taxAmount = Number((subtotal * 0.05).toFixed(2));
    const totalAmount = Number((subtotal - discountAmount + taxAmount).toFixed(2));

    const sale = await prisma.sale.create({
      data: {
        billNumber: b.billNumber,
        customerId: params.customers[b.customerIndex]?.id,
        subtotal,
        discountAmount,
        taxAmount,
        totalAmount,
        paymentMode: b.paymentMode,
        amountPaid: totalAmount,
        changeReturned: 0,
        upiReference: b.paymentMode === PaymentMode.UPI ? `UPI-DEMO-${i + 1}` : undefined,
        isCredit: false,
        userId: params.cashierId,
        saleItems: {
          create: [
            {
              medicineId: m1.id,
              batchId: batch1.id,
              quantity: qty1,
              isLoose: false,
              pricePerUnit: unit1,
              totalPrice: qty1 * unit1
            },
            {
              medicineId: m2.id,
              batchId: batch2.id,
              quantity: qty2,
              isLoose: false,
              pricePerUnit: unit2,
              totalPrice: qty2 * unit2
            }
          ]
        }
      }
    });

    await prisma.batch.update({ where: { id: batch1.id }, data: { quantityLeft: { decrement: qty1 } } });
    await prisma.batch.update({ where: { id: batch2.id }, data: { quantityLeft: { decrement: qty2 } } });

    await prisma.stockMovement.createMany({
      data: [
        {
          batchId: batch1.id,
          type: 'OUT',
          quantity: -qty1,
          reason: 'DEMO SALE',
          saleId: sale.id,
          userId: params.cashierId
        },
        {
          batchId: batch2.id,
          type: 'OUT',
          quantity: -qty2,
          reason: 'DEMO SALE',
          saleId: sale.id,
          userId: params.cashierId
        }
      ]
    });

    sales.push(sale as Awaited<ReturnType<typeof prisma.sale.create>>);
  }

  return sales;
}

async function ensureReturn(saleId: string, batchId: string, cashierId: string) {
  const returnNumber = 'DEMO-RET-001';
  const existing = await prisma.return.findUnique({ where: { returnNumber } });
  if (existing) return existing;

  const row = await prisma.return.create({
    data: {
      returnNumber,
      originalSaleId: saleId,
      reason: 'Damaged strip',
      refundAmount: 36,
      refundMode: PaymentMode.CASH,
      processedBy: cashierId,
      items: {
        create: [
          {
            saleItemId: `${saleId}-demo-item`,
            medicineId: (await prisma.batch.findUnique({ where: { id: batchId } }))!.medicineId,
            batchId,
            quantity: 1,
            pricePerUnit: 36,
            totalPrice: 36
          }
        ]
      }
    }
  });

  await prisma.batch.update({ where: { id: batchId }, data: { quantityLeft: { increment: 1 } } });
  await prisma.stockMovement.create({
    data: {
      batchId,
      type: 'RETURN',
      quantity: 1,
      reason: 'DEMO RETURN',
      saleId,
      userId: cashierId
    }
  });

  return row;
}

async function ensureHeldBill(customerId: string) {
  const holdNumber = 'HOLD-DEMO-001';
  const existing = await prisma.heldBill.findUnique({ where: { holdNumber } });
  if (existing) return existing;

  return prisma.heldBill.create({
    data: {
      holdNumber,
      customerId,
      items: [{ medicineName: 'Paracet 650', quantity: 2, unitPrice: 36 }],
      subtotal: 72,
      discount: 2,
      heldBy: 'cashier',
      note: 'Demo held bill'
    }
  });
}

async function ensurePrescription(customerId: string, uploadedBy: string) {
  const existing = await prisma.prescription.findFirst({
    where: { imageUrl: 'https://demo.local/prescriptions/rx-001.jpg' }
  });
  if (existing) return existing;

  return prisma.prescription.create({
    data: {
      customerId,
      imageUrl: 'https://demo.local/prescriptions/rx-001.jpg',
      doctorName: 'Dr. Ananya Rao',
      isVerified: true,
      uploadedBy
    }
  });
}

async function ensureShiftAndDayClose(cashierId: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  await prisma.shift.create({
    data: {
      userId: cashierId,
      openingCash: 2500,
      closingCash: 4300,
      expectedCash: 4250,
      difference: 50,
      endedAt: new Date(),
      isActive: false,
      cashSales: 1800,
      upiSales: 900,
      cardSales: 700,
      creditSales: 0,
      totalReturns: 36,
      totalBills: 8,
      notes: 'Demo shift close'
    }
  });

  await prisma.dayClose.upsert({
    where: { date: today },
    update: {
      totalSales: 3400,
      cashSales: 1800,
      upiSales: 900,
      cardSales: 700,
      creditSales: 0,
      totalReturns: 36,
      totalBills: 8,
      openingCash: 2500,
      closingCash: 4300,
      expectedCash: 4250,
      difference: 50,
      closedBy: cashierId
    },
    create: {
      date: today,
      totalSales: 3400,
      cashSales: 1800,
      upiSales: 900,
      cardSales: 700,
      creditSales: 0,
      totalReturns: 36,
      totalBills: 8,
      openingCash: 2500,
      closingCash: 4300,
      expectedCash: 4250,
      difference: 50,
      closedBy: cashierId
    }
  });
}

async function main() {
  await ensureUsers();

  const [allUsers, suppliers, customers] = await Promise.all([
    prisma.user.findMany(),
    ensureSuppliers(),
    ensureCustomers()
  ]);

  const { medicines, batches } = await ensureMedicinesAndBatches(suppliers.map((s) => s.id));

  const cashier = allUsers.find((u) => u.role === UserRole.CASHIER) ?? allUsers[0];
  if (!cashier) throw new Error('No users available for demo seed');

  const sales = await ensureSales({ customers, medicines, batches, cashierId: cashier.id });

  if (sales[0] && batches[0]) {
    await ensureReturn(sales[0].id, batches[0].id, cashier.id);
  }

  if (customers[0]) {
    await ensureHeldBill(customers[0].id);
    await ensurePrescription(customers[0].id, cashier.id);
  }

  await ensureShiftAndDayClose(cashier.id);

  const counts = await Promise.all([
    prisma.user.count(),
    prisma.supplier.count(),
    prisma.customer.count(),
    prisma.medicine.count(),
    prisma.batch.count(),
    prisma.sale.count(),
    prisma.return.count(),
    prisma.heldBill.count(),
    prisma.prescription.count()
  ]);

  console.log('Demo seed completed');
  console.log({
    users: counts[0],
    suppliers: counts[1],
    customers: counts[2],
    medicines: counts[3],
    batches: counts[4],
    sales: counts[5],
    returns: counts[6],
    heldBills: counts[7],
    prescriptions: counts[8]
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
