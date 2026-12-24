import { Redis } from 'ioredis';

export type Cache = Redis;

/**
 * One Valkey/Redis connection per process.
 *
 * - Commands fail fast while disconnected (no offline queue), so callers can fall back to
 *   PostgreSQL or fail closed instead of hanging a request.
 * - Short connect timeout and a single retry per command, as the rate-limit plugin recommends.
 */
export function createRedis(url: string): Cache {
  return new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
    maxRetriesPerRequest: 1,
    connectionName: 'chemist-api',
    retryStrategy: (attempt) => Math.min(attempt * 200, 2_000)
  });
}
