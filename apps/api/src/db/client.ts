import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';

export type Db = PrismaClient;
/** Client available inside an interactive transaction. */
export type Tx = Prisma.TransactionClient;

/**
 * One Prisma client (one connection pool) per process. `connectionString` must use the
 * restricted application role so Row Level Security always applies.
 */
export function createDb(connectionString: string, poolSize = 10): Db {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: poolSize }) });
}
