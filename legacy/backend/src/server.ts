import { env } from '@/config/env';
import { buildApp } from './app';
import { disconnectPrisma } from '@/lib/prisma';

const app = buildApp();

async function shutdown(signal: string) {
  app.log.info(`${signal} received, shutting down`);
  try {
    await app.close();
    await disconnectPrisma();
    process.exit(0);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

app.listen({ port: env.PORT, host: env.HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
