# R1-S1 Device store + shop catalogue: build spec

Status: in build on `feat/r1-s1-device-store` (branched from `main` at R0-S6; the R0-S7 app shells are not merged yet, so the chemist-app screens for this sprint follow after S7 merges). Stories: R1-01 (offline store), R1-02 (add medicines). PRD: docs/product/r1-prd.md.

## 1. Contracts (done, `packages/contracts/src/inventory.ts`)

- Sync commands: `inventory.addSku`, `inventory.addLocalItem`, `inventory.updateSku` (payload schemas in `inventory.ts`; ids are created on the device).
- Sync feed entity `shop_sku` with the device-visible columns in `shopSkuFeedRowSchema` (the trigger allow-list must match it exactly).
- Offline catalogue page (`GET /catalog/offline`), curation queue schemas (Console).

## 2. Server (apps/api)

**Migration `r1_inventory_curation`:**
- Schema `inventory`; table `inventory.shop_sku`:
  - Columns: shop_id, id (device-generated UUID), brand_product_id NULL → `catalog.brand_product`, local_name, local_manufacturer, local_pack_label, units_per_pack > 0, base_unit (`catalog.base_unit`), rack, reorder_level_base ≥ 0, active, created_by (membership), created_at, updated_at.
  - CHECK: either a brand or a local name.
  - One active row per (shop, brand); local names unique per shop, case-insensitive, among active local items.
  - RLS ENABLE + FORCE with tenant isolation; grants to `chemist_app`; change-feed trigger with the allow-list above.
- Table `catalog.curation_item` (ops queue for local items):
  - Columns: shop_id, shop_sku_id, proposed fields, unitsPerPack / baseUnit, state PROPOSED → LINK_PROPOSED → LINKED, or REJECTED; link_brand_product_id, link_proposed_by / at, decided_by / at, reject reason + note, created_at.
  - RLS: a shop may insert and read its own rows inside `withShop`; ops roles read and decide through `withOps`. Updates are guarded so state only moves forward and the decider differs from the link proposer (four-eyes, `FOUR_EYES_REQUIRED`).

**Sync command handlers** (in `sync.commands.ts`; permission `stock.in` to add and to change rack / reorder level, and `shop.manage` or verified pharmacist to change `active`):

| Command | Behaviour |
|---|---|
| `inventory.addSku` | Brand must exist and be ACTIVE. If the shop already has an active SKU for that brand, return `{ skuId: <existing>, merged: true }` (two devices adding the same item offline is normal) |
| `inventory.addLocalItem` | Creates the SKU with no brand plus a PROPOSED curation item in the same transaction. A duplicate (same local name, case and spacing folded, AND same pack: units per pack and base unit) returns the existing SKU, merged. Limits per shop: 200 open PROPOSED items and 100 new local items per IST day; beyond them `RATE_LIMITED` (the item stays a blocked, device-only item) |
| `inventory.updateSku` | Rack, reorder level, active flag. Unknown SKU id gives `NOT_FOUND`; another shop's id gives the same `NOT_FOUND` |

**Merged ids (`inventory.sku_alias`).** A merge writes `(shop_id, alias_id = device id, sku_id = existing item)` in the same transaction (PK `(shop_id, alias_id)`, FK to `shop_sku`, RLS ENABLE + FORCE, SELECT/INSERT only for `chemist_app`, not in the change feed). Every command that names a shop item resolves the id with `findShopSku` (inventory service): a direct id first, then one alias hop. This is the rule for all later commands too (R1-S2 purchases, stock, billing, returns). It makes an op pushed in the same batch as its merged add (e.g. `updateSku` with the device id) succeed; the device still re-points its rows from the push result. A `shop_sku` insert under an id that is already an alias is refused by the guard trigger.

**Sync feed entities (forward compatibility).** `syncChangeSchema.entity` is a free lower-case name on the wire (`syncEntityNameSchema`), so an older app accepts entities a newer server adds; `syncEntitySchema` is the list this version knows. The server only emits known entities (integration test against the capture triggers); devices skip and report unknown ones (`applyChanges`) and the cursor still advances.

**Ops API** (Console):

| Endpoint | Rule |
|---|---|
| `GET /ops/catalog/curation` | Keyset paging, filter by state. REGULATORY_EDITOR or REGULATORY_APPROVER |
| `POST /ops/catalog/curation/:id/propose-link` | REGULATORY_EDITOR. The brand must be ACTIVE and classified (no `UNCLASSIFIED`) |
| `POST /ops/catalog/curation/:id/approve` | REGULATORY_APPROVER, a different person from the proposer. Sets `shop_sku.brand_product_id` in the same transaction (the SKU stays blocked until then). If the shop already has an active SKU for that brand, `CONFLICT`: reject as DUPLICATE instead |
| `POST /ops/catalog/curation/:id/reject` | Either role |

Every decision is written to the audit log. The queue (list and every action) only covers items of verified (`ACTIVE`) shops, and open items only while their shop item is active (enforced by the `ops_read` / `ops_decide` policies through `catalog.curation_in_queue`; items of unverified shops are stored but invisible, a deactivated local item drops out and comes back when reactivated). The approval re-checks the brand (active, same pack, classified) inside the deciding transaction. `withOpsInShop` refuses a person without an active ops role.

**`GET /catalog/offline?deviceId=…`** (registered sync devices only):
- Order: per-person limits first (120 pages per minute, 1,500 per IST day, Valkey only), then validation, then the device check (the login is bound to `deviceId`, and that device is registered and not removed in a shop where the member has `sync.use`; a device registers with its first sync push or pull), then the page. Page size at most 1,000.
- Pages of ACTIVE brand packs ordered by id, with classes resolved for today in Asia/Kolkata by `@chemist/catalog-core`. Partial or empty classification gives `['UNCLASSIFIED']`.
- `catalogVersion` = hash of counts and latest change times of brand packs, generics, ingredients, substances and approved assignments, plus the latest classification boundary on or before today (an approved assignment's `effective_from` or exclusive `effective_to`). It stays the same across midnight unless a dated classification starts or ends. Cached in Valkey for 60 s per generation and day; catalogue imports (`catalog:import` with `REDIS_URL`), schedule approvals and curation link approvals bump the generation.
- The version (when not cached) and the page are read in one REPEATABLE READ, READ ONLY transaction.
- Each page also carries `classesAsOf` (the server's today) and `classesValidUntil` (the next classification boundary after today, or null).
- No regional subset yet: there are no sales data. Record this as an open item.

## 3. Device store (`packages/local-store`, new, framework-free, no runtime dependencies)

- **`LocalDb` adapter interface:** `execute`, `query`, `transaction`. Adapters:
  - `node:sqlite` for tests;
  - a structural adapter for `@capacitor-community/sqlite` connections, injected by the app so the package does not import the plugin;
  - a sql.js adapter later in the app (web dev build).
- **Migrations:** `migrate(db)` with versioned SQL and `PRAGMA user_version`. Forward only; tested from an empty database and from every earlier version.
- **Tables:**
  - `meta`;
  - feed mirrors for `shop`, `membership`, `pharmacist`, `drug_licence`, `shop_sku`, each with a stored version per row;
  - `catalog_pack` cache plus its cursor and version;
  - SQLite implementations of sync-core's `OutboxStore` and `CursorStore` interfaces.
- **Per shop:** every per-shop table (`shop_sku`, `membership`, `pharmacist`, `drug_licence`, `feed_tombstone`, `sku_alias`) is keyed by `(shop_id, id)` (`shop` by its id, which is the shop id); every lookup, upsert, version read and re-point filters by shop. Migration 4 copies existing data into the new tables.
- **`applyChanges(db, shopId, changes)`:** in one transaction, apply only when the version is newer (sync-core `shouldApply`), DELETE removes the row, unknown entities are skipped and reported, not thrown, and rows that name another shop are refused as invalid.
- **Catalogue cache:**
  - `refreshCatalog(db, fetchPage, { deviceId })` pages through `GET /catalog/offline`, restarts only when `catalogVersion` changes mid-way (not when the date does), and swaps the new data in atomically. An unchanged version downloads nothing but records `classesAsOf` / `classesValidUntil`.
  - Freshness (`getClassesFreshness`): the cached classes are stale from `classesValidUntil` on, or when `classesAsOf` is more than 7 days old (IST dates). Stale classes block prescription items (H, H1, X, NDPS) with `blockedReason: 'STALE_CLASSES'` until a refresh.
  - `searchCatalog(db, q)`: normalised Roman text (lower case, punctuation and spaces folded), brand-prefix matches ranked first, then contains, then composition. Must stay ≤ 300 ms for 20k packs on the test machine (benchmark test). Use FTS5 if available, with a LIKE fallback.
- **Shop items:**
  - `listShopSkus` and `searchShopSkus` join the brand details from the cache. A local item without a brand is flagged `blocked: true`.
  - `addSku` / `addLocalItem` / `updateSku` helpers write the local row optimistically and enqueue the sync op atomically. Merge lookups skip refused (REJECTED) rows, and local items merge only with the same pack. On a `merged` result, the device re-points its local row to the server id.
  - A refused add is kept as REJECTED and inactive so the user sees it; `discardRejectedItems(db, shopId)` removes such rows and their refused outbox ops.

## 4. Gates

`pnpm check`, `pnpm test:int` (new integration tests: RLS cross-tenant on both tables, every command incl. merge and NOT_FOUND, curation four-eyes and approval effect, offline catalogue classes fail closed and paging), `pnpm run db:drift` clean, mutation checks, an independent security review.

## 5. Open items

- R1-S2 commands that reference a SKU (purchases, stock) must resolve ids with `findShopSku` (server alias table is in place since R1-S1).
- Regional catalogue subset once sales or district data exist.
- Chemist-app screens (add item, item list, sync status) after R0-S7 merges.
- **Device database encryption (required before the pilot, R1-S8):** the device database must be encrypted with SQLCipher through `@capacitor-community/sqlite`'s encryption mode, with the key kept in the Android Keystore, and the Capacitor adapter must refuse an unencrypted connection in production builds. Not implemented yet.
- The device outbox is not shop-scoped (one outbox per database). Until it is, the app must open one device database per shop (a multi-shop device must not share one database between shops); refused-op cleanup and re-pointing of pending ops match ops by SKU id only.
- Classes with `STALE_CLASSES` block only prescription classes (H, H1, X, NDPS); an OTC item that becomes Schedule H on a dated change stays sellable on a device that has not refreshed until the change shows in the next refresh.
