import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Local development reads .env; CI and deployments set variables directly.
if (existsSync('.env')) process.loadEnvFile('.env');

// Migrations run as the schema owner. The API itself connects as the
// restricted `chemist_app` role (DATABASE_URL), which cannot bypass Row Level Security.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL ?? ''
  }
});
