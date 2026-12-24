/**
 * Load districts from the official LGD export into ref.district (insert new, update names).
 *
 *   pnpm --filter @chemist/api ref:import-districts -- path/to/districts.csv [--dry-run]
 *
 * Runs as the schema owner (MIGRATE_DATABASE_URL): the API role cannot write reference data.
 * Get the file from https://lgdirectory.gov.in → Download Directory → All Districts (CSV).
 */
import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { parseLgdDistricts, resolveStates } from '../src/modules/ref/lgd-import.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const args = process.argv.slice(2).filter((a) => a !== '--');
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
const url = process.env.MIGRATE_DATABASE_URL;
if (!file || !url) {
  console.error('usage: ref:import-districts -- <districts.csv> [--dry-run]   (needs MIGRATE_DATABASE_URL)');
  process.exit(2);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const states = (await client.query<{ code: string; name: string }>('SELECT code, name FROM ref.state')).rows;
  const districts = resolveStates(parseLgdDistricts(readFileSync(file, 'utf8')), states);
  const perState = new Map<string, number>();
  for (const d of districts) perState.set(d.stateCode, (perState.get(d.stateCode) ?? 0) + 1);
  console.log(`${districts.length} districts in ${perState.size} states/UTs`);
  if (dryRun) {
    console.log('dry run: nothing written');
  } else {
    await client.query('BEGIN');
    for (const d of districts) {
      await client.query(
        `INSERT INTO ref.district (lgd_code, state_code, name) VALUES ($1, $2, $3)
         ON CONFLICT (lgd_code) DO UPDATE SET state_code = EXCLUDED.state_code, name = EXCLUDED.name, imported_at = now()`,
        [d.lgdCode, d.stateCode, d.name]
      );
    }
    await client.query('COMMIT');
    console.log('imported');
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined);
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await client.end();
}
