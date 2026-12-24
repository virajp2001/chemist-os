# legacy/: earlier single-shop pharmacy app (reference only)

This is the previous single-shop pharmacy management system (Fastify + Prisma backend, Next.js frontend). It is **not part of the new platform build**. Its domain logic (FEFO batch allocation, POS flow, returns, udhaar ledger, held bills, day close) is ported module by module into the new monorepo, then this folder is deleted at the end of R2.

- The fully working original is the git tag **`legacy-snapshot`**.
- Items on the audit's REMOVE list have been deleted here (old migrations and seeds, dashboard/reports maths, stub modules, the Next.js proxy routes and NextAuth, placeholder pages, unused dependencies).
- `legacy/backend` still type-checks, lints, builds and passes its tests.
- `legacy/frontend` is **reference only**: its login and API proxy layer were removed on purpose, so it no longer runs. Use it for screens and UI flows.
- Paths in [`docs/audit/current-codebase-fit.md`](../docs/audit/current-codebase-fit.md) and the architecture doc were written before the move: `backend/...` now lives at `legacy/backend/...`, and `frontend/...` at `legacy/frontend/...`.
