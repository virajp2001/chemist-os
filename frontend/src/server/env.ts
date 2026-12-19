import 'server-only';
import { z } from 'zod';

/**
 * Server-side environment, validated once on first import.
 * Never import this from a client component: `server-only` makes the build fail if you do.
 */
const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_URL: z.string().url('BACKEND_URL must be a URL, e.g. http://localhost:3001')
});

const parsed = serverEnvSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid frontend server environment:\n${issues}`);
}

export const serverEnv = parsed.data;
