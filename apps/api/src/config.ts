import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

/** A 32-byte key given as base64 (generate with: openssl rand -base64 32). */
const key32 = (name: string) =>
  z
    .string()
    .transform((v) => Buffer.from(v, 'base64'))
    .refine((b) => b.length === 32, `${name} must be 32 bytes, base64-encoded (openssl rand -base64 32)`);

/**
 * Secrets published in apps/api/.env.example. They are fine on a laptop and refused in production,
 * so a copied example file can never reach a real server.
 */
export const EXAMPLE_SECRETS = new Set([
  'dev-only-access-token-secret-change-me-0123456789',
  'ZGV2LW9ubHktcGhvbmUtaGFzaC1rZXktMzJieXRlcyE=',
  'ZGV2LW9ubHktcGlpLWVuY3J5cHRpb24ta2V5LTMyYnk='
]);

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'DATABASE_URL must be a postgres:// URL' }),
  /** Valkey/Redis for short-lived state: OTP codes, rate-limit counters, revocations, caches. */
  REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'REDIS_URL must be a redis:// or rediss:// URL' }),
  /** Comma-separated browser origins allowed by CORS. Empty = no cross-origin browser access. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    ),
  /** Requests per minute per client IP, across all routes. */
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /**
   * OTP requests per hour per client IP. Kept generous because village users often share one
   * carrier IP (CGNAT); the per-phone limits (3 per 15 min, 10 per day) are the real protection.
   */
  OTP_IP_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(60),
  /** OTP verify attempts per 15 minutes per client IP (wrong codes also burn the code after 5 tries per phone). */
  OTP_VERIFY_IP_LIMIT_PER_15_MIN: z.coerce.number().int().positive().default(60),
  /** Set true behind a load balancer so client IPs come from X-Forwarded-For. */
  TRUST_PROXY: booleanString,
  APP_VERSION: z.string().default('dev'),

  // ── Identity secrets ──
  /** HMAC key for access tokens. At least 32 characters of random data. */
  AUTH_TOKEN_SECRET: z.string().min(32, 'AUTH_TOKEN_SECRET must be at least 32 characters'),
  /** Key for the phone-number blind index (lookup without storing the number in clear). */
  PHONE_HASH_KEY: key32('PHONE_HASH_KEY'),
  /** AES-256-GCM key for personal data stored encrypted (phone numbers now; prescriptions later). */
  PII_ENCRYPTION_KEY: key32('PII_ENCRYPTION_KEY'),
  /** OTP delivery. Only "dev" exists until the DLT-registered SMS/WhatsApp provider is contracted. */
  OTP_PROVIDER: z.enum(['dev']).default('dev'),
  /** Development only: return the OTP in the API response instead of sending it. */
  OTP_DEV_ECHO: booleanString
});

export type Config = z.infer<typeof configSchema>;

/**
 * Validate configuration once at startup. Fails fast with every problem listed,
 * instead of crashing later on the first request that needs a missing value.
 */
export function parseConfig(source: Record<string, string | undefined>): Config {
  const result = configSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join('.') || 'config'}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const config = result.data;
  if (config.NODE_ENV === 'production') {
    const problems: string[] = [];
    if (config.CORS_ORIGINS.includes('*')) problems.push('CORS_ORIGINS: "*" is not allowed in production');
    if (config.OTP_DEV_ECHO) problems.push('OTP_DEV_ECHO must be false in production');
    if (config.OTP_PROVIDER === 'dev') problems.push('OTP_PROVIDER "dev" cannot send real messages');
    for (const name of ['AUTH_TOKEN_SECRET', 'PHONE_HASH_KEY', 'PII_ENCRYPTION_KEY'] as const) {
      if (EXAMPLE_SECRETS.has(source[name] ?? '')) problems.push(`${name} is the published example value`);
    }
    if (problems.length > 0) throw new Error(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  return config;
}
