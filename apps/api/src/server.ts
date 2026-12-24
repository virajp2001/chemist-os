import { existsSync } from 'node:fs';
import { parseConfig } from './config.js';
import { buildApp } from './app.js';
import { createDb } from './db/client.js';
import { createRedis } from './infra/redis.js';
import { DevOtpSender } from './modules/identity/index.js';

// Local development reads .env; in deployed environments variables come from the platform.
if (existsSync('.env')) process.loadEnvFile('.env');

const config = parseConfig(process.env);
const db = createDb(config.DATABASE_URL);
const redis = createRedis(config.REDIS_URL);

async function closeClients(): Promise<void> {
  await Promise.allSettled([db.$disconnect(), redis.quit()]);
}

try {
  await redis.connect();
} catch (err) {
  console.error('failed to connect to the cache (REDIS_URL)', err);
  await closeClients();
  process.exit(1);
}

const app = await buildApp(config, {
  readinessChecks: {
    database: () => db.$queryRaw`SELECT 1`,
    cache: () => redis.ping()
  },
  identity: { db, redis, otpSender: new DevOtpSender() }
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    await closeClients();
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
  await closeClients();
  process.exit(1);
}
