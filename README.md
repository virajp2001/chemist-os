# chemist-os

A village-first, hyperlocal platform for India's retail chemists (medical stores), delivered as a service.

- **Chemist app:** offline-first shop software: medicine catalog, batch/expiry stock, GST billing with MRP rules, udhaar khata, distributor purchases, Schedule H1/X/NDPS registers, prescriptions.
- **Patient app:** find which verified chemist nearby has a medicine and reserve it for pickup (pay at the counter).
- **Ops console:** chemist verification, catalog curation, compliance rules.

The licensed chemist is always the seller of record; the platform is the software and the discovery layer.

## Status

R0 Foundation is in progress (sprint R0-S1 done: monorepo, shared domain maths, API skeleton, CI). See [docs/delivery/r0-plan.md](docs/delivery/r0-plan.md).

| Folder                                      | What it is                                                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`apps/api`](apps/api/)                     | HTTP API (Fastify 5 modular monolith)                                                                     |
| [`packages/domain`](packages/domain/)       | Shared pharmacy maths: paise money, MRP-inclusive GST, pack/base units, Indian FY, expiry rules           |
| [`packages/contracts`](packages/contracts/) | API contracts shared by server and apps: stable error codes, zod schemas                                  |
| [`infra/`](infra/)                          | Local Docker Compose stack (PostgreSQL 17 + PostGIS)                                                      |
| [`docs/`](docs/)                            | Research, architecture and ADRs, PRDs, sprint plans, operating model                                      |
| [`legacy/`](legacy/)                        | The earlier single-shop pharmacy app, kept as reference while its logic is ported. Not part of the build. |

Start with [docs/architecture/architecture.md](docs/architecture/architecture.md); its section K overrides earlier sections where they conflict.

## Local development

Requirements: Node 24, pnpm 12, Docker.

```bash
pnpm install
pnpm db:up                              # PostgreSQL 17 + PostGIS on localhost:5433
cp apps/api/.env.example apps/api/.env
pnpm db:migrate                         # apply migrations as the schema owner (MIGRATE_DATABASE_URL)
pnpm dev                                # API on http://localhost:3001 (GET /health, /health/ready)
```

Quality gates (same as CI): `pnpm check` runs lint (0 warnings), typecheck, tests, build and the Prettier check. `pnpm test:int` runs the database tests (tenant isolation, RLS, audit chain) against a throwaway PostGIS container; Docker must be running.

The API connects as `chemist_app`, a role that cannot bypass row-level security. Every shop-owned query must go through `withShop()` (apps/api/src/db/tenancy.ts); without it, tenant tables return no rows.

## Roadmap

| Release                  | Goal                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| R0 Foundation            | Monorepo, CI, phone-OTP identity, shop + licence, multi-tenancy, offline sync, medicine catalog seed |
| R1 Dawa Counter          | Purchase entry, batch stock, expiry alerts, udhaar, offline billing, returns, H1 register            |
| R2 Compliance & Purchase | Distributor bill import, payables, expiry returns, X/NDPS ledgers, recalls, GST reports              |
| R3 Dawa Khojo            | Patient availability search and reserve-and-pickup                                                   |
| R4–R6                    | Refills, district scale, gated delivery, ecosystem integrations                                      |
