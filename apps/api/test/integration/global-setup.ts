import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';

const API_ROOT = join(import.meta.dirname, '..', '..');
const REPO_ROOT = join(API_ROOT, '..', '..');

/**
 * Start a throwaway PostgreSQL 17 + PostGIS and a Valkey cache, create the restricted app role exactly as local
 * development does, and apply every migration in order as the schema owner.
 */
export default async function setup(project: TestProject) {
  const [container, cache] = await Promise.all([
    new PostgreSqlContainer('postgis/postgis:17-3.5')
      .withDatabase('chemist')
      .withUsername('chemist')
      .withPassword('chemist')
      .start(),
    new GenericContainer('valkey/valkey:8-alpine')
      .withCommand(['valkey-server', '--save', '', '--appendonly', 'no', '--maxmemory-policy', 'noeviction'])
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
      .start()
  ]);

  const ownerUrl = container.getConnectionUri();
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(await readFile(join(REPO_ROOT, 'infra', 'postgres', 'init', '02-roles.sql'), 'utf8'));
    const migrationsDir = join(API_ROOT, 'prisma', 'migrations');
    const folders = (await readdir(migrationsDir, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const folder of folders) {
      await client.query(await readFile(join(migrationsDir, folder, 'migration.sql'), 'utf8'));
    }
    // Synthetic districts for tests only (real ones come from the LGD import script).
    await client.query(`INSERT INTO ref.district (lgd_code, state_code, name) VALUES
      (170, 'UP', 'Test District A'), (171, 'UP', 'Test District B'), (990001, 'BR', 'Test District C')`);
  } finally {
    await client.end();
  }

  const appUrl = new URL(ownerUrl);
  appUrl.username = 'chemist_app';
  appUrl.password = 'chemist_app';

  project.provide('ownerUrl', ownerUrl);
  project.provide('appUrl', appUrl.toString());
  project.provide('redisUrl', `redis://${cache.getHost()}:${cache.getMappedPort(6379)}`);

  return async () => {
    await Promise.all([container.stop(), cache.stop()]);
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** Superuser connection: setup, tampering simulations and catalog checks only. */
    ownerUrl: string;
    /** Restricted application role: what the API uses. */
    appUrl: string;
    /** Throwaway Valkey (Redis-compatible) cache. */
    redisUrl: string;
  }
}
