import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { PrismaClient, UserRole } from '@prisma/client';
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

async function main() {
  const users = [
    { username: 'admin', role: UserRole.ADMIN },
    { username: 'pharmacist', role: UserRole.PHARMACIST },
    { username: 'cashier', role: UserRole.CASHIER },
    // additional test account
    { username: 'testuser', role: UserRole.CASHIER }
  ];

  for (const u of users) {
    const existing = await prisma.user.findUnique({ where: { username: u.username } });
    if (existing) continue;

    await prisma.user.create({
      data: {
        username: u.username,
        // default password for seeded users is 'admin123'
        // testuser gets a custom password below
        password: await hashPassword(u.username === 'testuser' ? 'test1234' : 'admin123'),
        role: u.role,
        isActive: true
      }
    });
  }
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
