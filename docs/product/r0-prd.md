# R0 Foundation: PRD (S1 Requirements)

> 📋 PM + 🧭 BA, 2026-12-24. Status: **APPROVED TO START** by the client ("start R0"). Open client questions are taken at their recommended defaults (see the end) and can be changed at the R0 exit gate.

## 1. Goal

A safe, enforced platform skeleton that every later release builds on. R0 has **no end-user feature**. Its value is that R1 (Dawa Counter) can be built fast without re-doing identity, tenancy, sync, compliance plumbing or the medicine catalog.

## 2. Users of R0

| User | Need in R0 |
|---|---|
| Engineering team | Monorepo, CI gates, local stack in one command, shared domain maths |
| Chemist owner (first touch) | Log in with phone OTP in Hindi on a low-end Android phone; create a shop with licence details and a GPS pin |
| Ops (internal) | See shops pending licence verification |

## 3. User stories

| ID | Story | Acceptance criteria |
|---|---|---|
| R0-01 | As an engineer, I clone the repo and run the whole stack with one command | `pnpm install` + `docker compose up` + `pnpm dev` works on Windows and Linux; README documents it |
| R0-02 | As an engineer, every push is checked automatically | CI runs lint (0 warnings), typecheck, tests, build and Prettier on every push and PR |
| R0-03 | As an engineer, money, units, GST and dates are computed the same way on device and server | `packages/domain`: integer paise, MRP-inclusive GST split, base-unit/pack conversion, Indian FY, shop-timezone business date, expiry-month rule; 100% unit-tested |
| R0-04 | As a client app, I get stable machine-readable error codes | Every error response is `{ error, code, details? }`; codes live in `packages/contracts` |
| R0-05 | As ops, I can tell if the API and database are healthy | `/health` (liveness) and `/health/ready` (database reachable, else 503) |
| R0-06 | As a chemist, I log in with my phone number and an OTP | OTP sent (provider behind an interface; console sender in dev); rate limits 3/15 min and 10/day per phone; 15-minute access token + rotating refresh token; reuse detection; `token_version` revocation |
| R0-07 | As a chemist owner, I create my shop | Name, address, district (LGD), GPS pin with accuracy, drug licence (form, number, state, validity), pharmacist name + council registration no.; shop starts `PENDING_VERIFICATION` |
| R0-08 | As an owner, I add staff by phone with a role | Roles OWNER / PHARMACIST / STAFF; staff PIN (hashed); permissions resolved on the server only |
| R0-09 | As the platform, one shop can never read another shop's data | `shop_id` on every tenant table, `withShop()` wrapper, Postgres RLS FORCE through a non-owner role; cross-tenant test suite in CI |
| R0-10 | As the platform, every sensitive change is auditable | Append-only audit log, hash-chained per shop, written in the same transaction |
| R0-11 | As a device, I sync offline work safely | `/sync/push` (idempotent commands by `opId`) and `/sync/pull` (change feed with a safe high-water mark); chaos tests: duplicate push, kill mid-sync, concurrent long transactions |
| R0-12 | As the catalog team, we have a first medicine master | Substance → generic (composition key) → brand pack; effective-dated schedule and tax tables; seed import of an initial list; **unclassified = fail closed** |
| R0-13 | As compliance, channel rules are data | `channel_policy` (schedule × channel × state → allow/gate/block) and kill switches, read by a single policy service |
| R0-14 | As a chemist, the app speaks my language | i18n catalogs (Hindi, English) with ICU messages; UI tokens for large touch targets and high contrast |

## 4. Non-functional requirements

- **Security:** no secrets in the repo; helmet headers; CORS allowlist; global rate limit; request IDs; logs redact tokens, OTPs, phone numbers and passwords.
- **Data:** PostgreSQL 17 + PostGIS; money as `bigint` paise; UUIDv7 IDs; `timestamptz` + shop timezone.
- **Quality:** Definition of Done in `docs/company/operating-model.md`.
- **Performance targets** (verified from R1 on devices): API p95 < 300 ms for simple reads.

## 5. Out of scope for R0

Billing, stock, khata, registers (R1); patient app (R3); payments; AI features; production cloud deployment (staging only at R0 exit).

## 6. Defaults taken for open client questions

| Question | Default used |
|---|---|
| Pilot district and language | One UP district; Hindi first (English as fallback). The UI is built for more languages |
| Pharmacist-absent policy | H1/X/NDPS hard-blocked without pharmacist sign-off; Schedule H allowed with a truthful record (lawyer to confirm before R1) |
| Catalog classification owner | Client hires a regulatory pharmacist; until then the seed list is marked unverified and fails closed |
| Team and budget | Re-estimated at the R0 exit gate |
| Legacy data | No real pharmacy data exists; fresh database |
