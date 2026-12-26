/**
 * Load a catalog file (canonical import format, see catalogImportSchema) into the global medicine catalog.
 *
 *   pnpm --filter @chemist/api catalog:import -- path/to/catalog.json [--dry-run] [--allow-reclassify]
 *
 * Runs as the schema owner (MIGRATE_DATABASE_URL): the API role can only read the catalog. One transaction; rows are
 * upserted by code, so running the same file again changes nothing. A dry run writes everything, checks every
 * database constraint, reports the counts, then rolls back.
 *
 * Re-linking an existing brand to another generic, or changing an existing generic's composition, changes which
 * schedule assignments apply to it, so the import refuses it unless --allow-reclassify is given (each change is then
 * printed as a warning: this log is the trail). Items with approved schedule assignments are always refused: move
 * their classification through the ops maker-checker API first.
 */
import { existsSync, readFileSync } from 'node:fs';
import { Redis } from 'ioredis';
import pg from 'pg';
import type { CatalogImport } from '@chemist/contracts';
import { parseCatalogImport } from '../src/modules/catalog/catalog-import.js';
import {
  describeReclassification,
  runCatalogImport,
  type UpsertCounts
} from '../src/modules/catalog/catalog-import-db.js';
import { CATALOG_RULES } from '../src/modules/catalog/catalog.service.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const args = process.argv.slice(2).filter((a) => a !== '--');
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const allowReclassify = args.includes('--allow-reclassify');
const url = process.env.MIGRATE_DATABASE_URL;
if (!file || !url) {
  console.error(
    'usage: catalog:import -- <catalog.json> [--dry-run] [--allow-reclassify]   (needs MIGRATE_DATABASE_URL)'
  );
  process.exit(2);
}

/**
 * Make devices see the new offline catalogue version at once: bump the cache generation the API reads (REDIS_URL).
 * Without it, or if the cache is down, the cached version expires within CATALOG_RULES.offlineVersionCacheSeconds.
 */
async function bumpOfflineVersion(): Promise<void> {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.warn(
      `note: REDIS_URL not set; devices see the new catalogue within ${CATALOG_RULES.offlineVersionCacheSeconds} s`
    );
    return;
  }
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2_000 });
  try {
    await redis.connect();
    await redis.incr(CATALOG_RULES.offlineVersionGenerationKey);
  } catch (err) {
    console.warn(`note: could not bump the offline catalogue cache (${err instanceof Error ? err.message : err})`);
  } finally {
    redis.disconnect();
  }
}

const line = (label: string, c: UpsertCounts) =>
  `${label.padEnd(11)} inserted ${c.inserted}, updated ${c.updated}, unchanged ${c.unchanged}`;

function readCatalog(path: string): CatalogImport {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`catalog import: cannot read ${path} as JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  return parseCatalogImport(json);
}

let data: CatalogImport;
try {
  data = readCatalog(file);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const { counts } = await runCatalogImport(client, data, { dryRun, allowReclassify });
  for (const change of counts.reclassified) console.warn(`warning: reclassified ${describeReclassification(change)}`);
  console.log(`source ${data.source}`);
  console.log(line('substances', counts.substances));
  console.log(line('generics', counts.generics));
  console.log(line('brands', counts.brands));
  console.log(`ingredients ${counts.ingredients} rows written`);
  console.log(dryRun ? 'dry run: rolled back, nothing written' : 'imported');
  if (!dryRun) await bumpOfflineVersion();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await client.end();
}
