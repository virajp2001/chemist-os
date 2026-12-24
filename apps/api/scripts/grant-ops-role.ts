/**
 * Grant or revoke a platform ops role for a person who has logged in at least once.
 *
 *   pnpm --filter @chemist/api ops:grant -- <phone> <LICENCE_REVIEWER|LICENCE_APPROVER|REGULATORY_EDITOR|REGULATORY_APPROVER> [--revoke] [--by "name"]
 *
 * Runs as the schema owner (MIGRATE_DATABASE_URL). There is deliberately no API for this.
 */
import { existsSync } from 'node:fs';
import pg from 'pg';
import { maskPhone, normalizeIndianMobile } from '@chemist/domain';
import { parseConfig } from '../src/config.js';
import { createPiiCrypto } from '../src/shared/pii-crypto.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const args = process.argv.slice(2).filter((a) => a !== '--');
const byIdx = args.indexOf('--by');
const grantedBy = byIdx >= 0 ? (args[byIdx + 1] ?? '').slice(0, 80) : 'cli';
const positional = args.filter((a, i) => !a.startsWith('--') && (byIdx < 0 || i !== byIdx + 1));
const [phoneInput, role] = positional;
const revoke = args.includes('--revoke');
const phone = normalizeIndianMobile(phoneInput ?? '');
const url = process.env.MIGRATE_DATABASE_URL;

if (
  !phone ||
  !['LICENCE_REVIEWER', 'LICENCE_APPROVER', 'REGULATORY_EDITOR', 'REGULATORY_APPROVER'].includes(role ?? '') ||
  !url
) {
  console.error(
    'usage: ops:grant -- <phone> <LICENCE_REVIEWER|LICENCE_APPROVER|REGULATORY_EDITOR|REGULATORY_APPROVER> [--revoke] [--by "name"]'
  );
  process.exit(2);
}

const config = parseConfig(process.env);
const crypto = createPiiCrypto({ blindIndexKey: config.PHONE_HASH_KEY, encryptionKey: config.PII_ENCRYPTION_KEY });
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const person = await client.query<{ id: string }>('SELECT id FROM identity.person WHERE phone_hash = $1', [
    Buffer.from(crypto.blindIndex(phone))
  ]);
  const personId = person.rows[0]?.id;
  if (!personId) throw new Error(`${maskPhone(phone)} has never logged in; ask them to log in once first`);
  if (revoke) {
    await client.query(
      'UPDATE identity.ops_role_grant SET revoked_at = now() WHERE person_id = $1 AND role = $2 AND revoked_at IS NULL',
      [personId, role]
    );
    console.log(`revoked ${role} from ${maskPhone(phone)}`);
  } else {
    await client.query(
      `INSERT INTO identity.ops_role_grant (person_id, role, granted_by) VALUES ($1, $2, $3)
       ON CONFLICT (person_id, role) DO UPDATE SET revoked_at = NULL, granted_at = now(), granted_by = EXCLUDED.granted_by`,
      [personId, role, grantedBy]
    );
    console.log(`granted ${role} to ${maskPhone(phone)}`);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await client.end();
}
