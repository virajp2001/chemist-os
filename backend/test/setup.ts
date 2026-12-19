import { vi } from 'vitest';

// Every test uses the in-memory Prisma mock; no test can reach a real database.
vi.mock('@/lib/prisma', async () => {
  const { prismaMock } = await import('./helpers/prisma-mock');
  return { prisma: prismaMock, disconnectPrisma: vi.fn() };
});
