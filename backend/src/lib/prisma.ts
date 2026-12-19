import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { env } from '@/config/env';

const pool = new Pool({ connectionString: env.DATABASE_URL });
const adapter = new PrismaPg(pool);

/** Single shared Prisma client (one connection pool for the whole process). */
export const prisma = new PrismaClient({ adapter });

/** Transaction client type, for helpers that run inside `prisma.$transaction`. */
export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function disconnectPrisma() {
  await prisma.$disconnect();
  await pool.end();
}
