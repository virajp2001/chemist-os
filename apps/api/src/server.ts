import { existsSync } from 'node:fs';
import { parseConfig } from './config.js';
import { buildApp } from './app.js';
import { createDb } from './db/client.js';

// Local development reads .env; in deployed environments variables come from the platform.
if (existsSync('.env')) process.loadEnvFile('.env');

const config = parseConfig(process.env);
const db = createDb(config.DATABASE_URL);

const app = await buildApp(config, {
  readinessChecks: { database: () => db.$queryRaw`SELECT 1` }
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    await db.$disconnect();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'error during shutdown');
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error({ err }, 'failed to start');
  await db.$disconnect();
  process.exit(1);
}
