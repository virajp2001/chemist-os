# R0 Foundation: sprint plan (S3)

> 📦 Project Manager, 2026-12-24. Each sprint ends with all quality gates green and a short demo note.

| Sprint | Scope | Stories | Status |
|---|---|---|---|
| **R0-S1 Platform skeleton** | pnpm + Turborepo monorepo; root TS/ESLint/Prettier config; `packages/domain` (paise, GST split, units, FY, business date, expiry); `packages/contracts` (error codes, error schema); `apps/api` (Fastify 5, env, helmet/CORS/rate-limit, request IDs, error handler with codes, health/ready); Docker Compose (PostGIS 17); GitHub Actions CI | R0-01..05 | **Done** (2026-12-24) |
| R0-S2 Data + tenancy | Prisma baseline (identity, shop, licence, membership, audit, outbox schemas); `withShop()` + RLS FORCE; Testcontainers PostGIS tier; cross-tenant suite; hash-chained audit | R0-07 (data), R0-09, R0-10 | **Done** (2026-12-24) |
| R0-S3 Identity | Phone OTP (provider interface, dev sender (never logs codes)), rate limits, access + refresh tokens with rotation and reuse detection, `token_version`, staff PIN, server-side permissions, `/me` | R0-06, R0-08 | **Done** (2026-12-24) |
| R0-S4 Shop onboarding | Shop + licence + pharmacist + GPS pin API; ops verification queue API; LGD district reference data | R0-07 | **Done** (2026-12-24) |
| R0-S5 Sync engine | `op_log`, `/sync/push`, `/sync/pull` with safe high-water mark, chaos tests; `packages/sync-core` | R0-11 | **Done** (2026-12-24) |
| R0-S6 Catalog + policy | Medicine master schema, effective-dated schedule/tax tables, seed ETL v0, `channel_policy` + kill switches, `packages/catalog-core` | R0-12, R0-13 | Done (feat/r0-s6-catalog-policy) |
| R0-S7 App shells | `apps/dukaan` (React + Vite + Capacitor Android shell, OTP login, i18n Hindi/English, UI tokens); `apps/console` (Next.js shell) | R0-06 (UI), R0-14 | Planned |

**R0 exit gate:**
- OTP login works in Hindi on a ₹8–9k Android phone.
- Cross-tenant and sync chaos suites are green.
- APK under 15 MB.
- No secrets in the repo.
- Catalog seed licence cleared.
