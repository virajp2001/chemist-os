import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

const API_ROOT = join(import.meta.dirname, '..', '..');
const REPO_ROOT = join(API_ROOT, '..', '..');

/**
 * Start a throwaway PostgreSQL 17 + PostGIS, create the restricted app role exactly as local
 * development does, and apply every migration in order as the schema owner.
 */
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgis/postgis:17-3.5')
    .withDatabase('chemist')
    .withUsername('chemist')
    .withPassword('chemist')
    .start();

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
  } finally {
    await client.end();
  }

  const appUrl = new URL(ownerUrl);
  appUrl.username = 'chemist_app';
  appUrl.password = 'chemist_app';

  project.provide('ownerUrl', ownerUrl);
  project.provide('appUrl', appUrl.toString());

  return async () => {
    await container.stop();
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    /** Superuser connection: setup, tampering simulations and catalog checks only. */
    ownerUrl: string;
    /** Restricted application role: what the API uses. */
    appUrl: string;
  }
}
