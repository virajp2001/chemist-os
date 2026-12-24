# chemist-os

A village-first, hyperlocal platform for India's retail chemists (medical stores), delivered as a service.

- **Chemist app:** offline-first shop software: medicine catalog, batch/expiry stock, GST billing with MRP rules, udhaar khata, distributor purchases, Schedule H1/X/NDPS registers, prescriptions.
- **Patient app:** find which verified chemist nearby has a medicine and reserve it for pickup (pay at the counter).
- **Ops console:** chemist verification, catalog curation, compliance rules.

The licensed chemist is always the seller of record; the platform is the software and the discovery layer.

## Status

R0 Foundation is in progress (sprints R0-S1 to R0-S5 done: monorepo, data and tenancy, identity, shop onboarding, offline sync). See [docs/delivery/r0-plan.md](docs/delivery/r0-plan.md).

| Folder                                      | What it is                                                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`apps/api`](apps/api/)                     | HTTP API (Fastify 5 modular monolith)                                                                     |
| [`packages/domain`](packages/domain/)       | Shared pharmacy maths: paise money, MRP-inclusive GST, pack/base units, Indian FY, expiry rules           |
| [`packages/contracts`](packages/contracts/) | API contracts shared by server and apps: stable error codes, zod schemas                                  |
| [`packages/sync-core`](packages/sync-core/) | Offline sync client for the apps: hybrid logical clock, outbox, push/pull engine with backoff             |
| [`infra/`](infra/)                          | Local Docker Compose stack (PostgreSQL 17 + PostGIS, Valkey cache)                                        |
| [`docs/`](docs/)                            | Research, architecture and ADRs, PRDs, sprint plans, operating model                                      |
| [`legacy/`](legacy/)                        | The earlier single-shop pharmacy app, kept as reference while its logic is ported. Not part of the build. |

Start with [docs/architecture/architecture.md](docs/architecture/architecture.md); its section K overrides earlier sections where they conflict.

## Local development

Requirements: Node 24, pnpm 12, Docker.

```bash
pnpm install
pnpm db:up                              # PostgreSQL 17 + PostGIS on :5433, Valkey (Redis-compatible) on :6380
cp apps/api/.env.example apps/api/.env
pnpm db:migrate                         # apply migrations as the schema owner (MIGRATE_DATABASE_URL)
pnpm dev                                # API on http://localhost:3001 (GET /health, /health/ready)
```

Log in locally: `POST /auth/otp/request {"phone":"98765 43210"}` returns the code as `devCode` (local only, `OTP_DEV_ECHO=true`; nothing is sent and codes are never logged). Then `POST /auth/otp/verify {"phone","code"}` returns an access token (15 min) and a rotating refresh token. Use `Authorization: Bearer <accessToken>` for `GET /me`.

```text
Identity API (R0-S3)
POST /auth/otp/request | /auth/otp/verify | /auth/refresh | /auth/logout | /auth/logout-all
GET|PATCH /me
GET|POST /shops/:shopId/staff      PATCH /shops/:shopId/staff/:membershipId   (owner)
PUT /shops/:shopId/me/pin          POST /shops/:shopId/me/pin/verify          (any member)

Shop onboarding and verification (R0-S4)
GET  /ref/states                   GET /ref/states/:code/districts            (public)
POST /shops                        GET|PATCH /shops/:shopId                   (create: any signed-in person)
PUT  /shops/:shopId/location       POST|DELETE /shops/:shopId/licences[/:id]  (owner)
POST /shops/:shopId/pharmacists    PATCH /shops/:shopId/pharmacists/:id       (owner)
POST /shops/:shopId/verification   POST /shops/:shopId/verification/withdraw  (owner)
GET  /ops/verifications[/:id]      POST /ops/verifications/:id/review|approve|reject   (ops, maker-checker)

Offline sync (R0-S5, ADR-007)
POST /shops/:shopId/sync/push      idempotent commands by opId, applied in order   (owner, pharmacist, staff)
GET  /shops/:shopId/sync/pull      change feed below the safe high-water mark      (same; login must be bound to the device)
```

Reference data and ops roles are loaded by the schema owner, never through the API:

```bash
# Districts: download "All Districts" (CSV) from https://lgdirectory.gov.in, check with --dry-run first.
pnpm --filter @chemist/api ref:import-districts -- path/to/districts.csv --dry-run
# Ops staff (the person must have logged in once):
pnpm --filter @chemist/api ops:grant -- 98765 43210 LICENCE_REVIEWER --by "Your name"
```

Quality gates (same as CI): `pnpm check` runs lint (0 warnings), typecheck, tests, build and the Prettier check. `pnpm test:int` runs the database tests (tenant isolation, RLS, audit chain, OTP login, sessions, staff and PINs, onboarding, sync chaos tests) against throwaway PostGIS and Valkey containers; Docker must be running.

The API connects as `chemist_app`, a role that cannot bypass row-level security. Every shop-owned query must go through `withShop()` (apps/api/src/db/tenancy.ts); without it, tenant tables return no rows.

The cache holds only short-lived state (OTP codes, rate limits, revocations, small caches). PostgreSQL is the source of truth; if the cache is down, logged-in users keep working and OTP/PIN checks fail closed.

## Roadmap

| Release                  | Goal                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| R0 Foundation            | Monorepo, CI, phone-OTP identity, shop + licence, multi-tenancy, offline sync, medicine catalog seed |
| R1 Dawa Counter          | Purchase entry, batch stock, expiry alerts, udhaar, offline billing, returns, H1 register            |
| R2 Compliance & Purchase | Distributor bill import, payables, expiry returns, X/NDPS ledgers, recalls, GST reports              |
| R3 Dawa Khojo            | Patient availability search and reserve-and-pickup                                                   |
| R4–R6                    | Refills, district scale, gated delivery, ecosystem integrations                                      |
