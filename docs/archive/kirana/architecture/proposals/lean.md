> Architecture proposal (lean angle). Input to the CTO review in ../architecture.md; NOT the final decision.

# MMS Re-scope: Architecture Proposal (lean and cost-first)

**Role:** Solution Architect | **Date:** 19 Dec 2026 | **Status:** Proposal for the Phase 3 (Architecture and Design) gate. Nothing is built or deleted until the client approves.

**Summary**
- Build **one modular monolith** (Fastify + Prisma + PostgreSQL/PostGIS) in Mumbai, with **three thin clients**:
  - Dukaan: the shopkeeper's offline-first PWA.
  - Bazaar: the buyer's PWA.
  - Ops: the internal console.
- **Postgres does almost everything at first:** OLTP, geo, search, job queue and the public read model. Redis, Typesense, a message bus and GPUs are added only when a measured trigger fires.
- **The platform never touches money in the MVP.** Buyers pay by direct UPI to the shop's own UPI ID (VPA), by cash/COD, or on udhaar. There is no inventory and no delivery fleet: the shop's own delivery boy or customer pickup.
- **The counter never stops.** Billing, stock and khata work offline. Because of this, a backend outage only slows online orders, which lets the pilot run on cheap single-AZ infrastructure.
- **Infra is about ₹26/shop/month at 1k shops and ₹6–7 at scale.** Messaging and AI cost more than servers, so every paid call goes through a metered, capped gateway.

---

## 1. Principles

1. **The shop OS is the hook, and the marketplace is a by-product.** Every bill, stock-in or price change updates the shop's online listing automatically. Keeping a catalog costs the shopkeeper no extra effort. The ONDC catalog failure and the Dukaan/Bikayi storefront failures both show that a store with no daily-use value and no demand gets abandoned.
2. **Asset-light and money-light.** No inventory, no dark stores, no platform fleet, and no buyer funds held by us in the MVP (direct UPI to the shop's VPA, cash/COD, udhaar). This keeps us out of RBI payment-aggregator authorisation (₹15 Cr net worth) and probably out of GST TCS under s.52, which a CA must confirm. Dunzo, JioMart Express and the Instamart Tier-2/3 exits all failed on capital-heavy models.
3. **One deployable, one database, until a measurement says otherwise.** Modules have hard boundaries inside the monolith: one Postgres schema per module and lint-enforced imports. Any new infrastructure component must replace a bottleneck we have measured.
4. **The counter never stops.** Billing, khata and stock work fully offline and sync with idempotency keys. The backend is the system of record for online commerce and the backup and aggregator for the shop.
5. **Built for an ₹8–9k Android phone on about 400 Kbps, in Hindi.** Per route: 170 KB or less of initial JS (gzip) and 5 s or less to interactive on "slow 4G". Every action is icon + local label + optional audio. We use system Indic fonts (no font download) and show no interactive map by default.
6. **Every paid external call is metered and capped.** WhatsApp, SMS, AI, maps and payment-gateway fees go through gateway modules that have per-shop budgets, per-feature kill switches and cost logs.
7. **Compliance as code, from Module 0.** This covers category gating, the consent ledger, India-only data, append-only audit, grievance SLA timers and DPDP rights. The main DPDP obligations apply from about May 2027, roughly when we launch.
8. **Interfaces at the edges, so vendors can be swapped.** These are `MapProvider`, `MessageChannel`, `AiProvider`, `PaymentProvider`, `LogisticsProvider` and `OtpSender`. The order and fulfilment state machine follows Beckn/ONDC from day one.

---

## 2. System context

### Actors
| Actor | Description | Primary app |
|---|---|---|
| Shop owner / manager / staff | Runs billing, stock, khata and online orders | Dukaan app |
| Shop delivery member | The shop's own "delivery boy". A role inside a shop, not a platform rider | Dukaan app, Delivery mode |
| Buyer (self-serve) | Village, Tier-3 or Tier-1 buyer looking for the nearest shop that has the item | Bazaar PWA |
| Assisted buyer | Has no phone of their own (P2 Sunita) or only a feature phone. Orders through the village shop, a phone call or WhatsApp | Shop enters the order in Dukaan, or the WhatsApp channel |
| Field agent ("Dukaan Mitra") | Onboards shops: GPS pin, photos, KYC-lite, starter catalog in under 10 minutes | Dukaan app, Agent mode |
| Platform ops / support / grievance officer | KYC review, category gating, takedowns, grievance SLAs, cost monitoring | Ops console |

### Deployables
| Deployable | Tech | Notes |
|---|---|---|
| **Dukaan** (shopkeeper) | React + Vite PWA, offline-first (Workbox + Dexie/IndexedDB) | Modes: Billing, Khata, Stock, Online Orders, Delivery, Agent. Later a TWA on the Play Store. A thin native shell only if field tests prove gaps in Bluetooth printing or push. |
| **Bazaar** (buyer) | Next.js (App Router) PWA | Server-rendered shop and product pages that can be shared as WhatsApp links and cached at the CDN. |
| **Ops console** | React + Vite SPA | Internal. SSO plus IP allowlist. |
| **Platform API + Worker** | Fastify 5 modular monolith. One codebase with two entrypoints (`http`, `worker`) | Worker runs jobs, the outbox relay, scheduled jobs and notification escalation. |
| **WhatsApp channel** | Adapter module, not an app | Buyer messages the shop's or our number, a draft order is created, and the shop accepts with one tap. |

There is **no separate rider app.** Delivery is a role plus a mode in Dukaan: an assigned-orders list, call buyer, navigate via a `geo:`/Google Maps deep link (free, no API cost), and a delivery OTP with COD capture. A third-party logistics adapter for Tier-1 comes later, behind `LogisticsProvider`.

### Context diagram
```
 Buyer (PWA) ----HTTPS---->  Cloudflare (CDN/WAF, edge cache of public discovery)
 Assisted buyer --call/WA--> Shop (Dukaan PWA, offline) --sync--> 
 Field agent  ------------>  Dukaan (Agent mode)                     \
 Ops staff  -------------->  Ops console                             v
                                     +-------------------------------------------+
                                     | Platform API (Fastify modular monolith)   |
                                     |  + Worker (pg-boss jobs, outbox relay)    |
                                     +----------+-------------------------+------+
                                                |                         |
                         PostgreSQL 17 + PostGIS + pg_trgm (RDS Mumbai)   Object storage
                                                                          (R2 public, S3 private)
 External (behind interfaces):
  UPI intent/QR to shop VPA | PA split settlement (Phase 2) | WhatsApp Cloud API (BSP)
  SMS DLT provider | FCM / Web Push | Map provider (static maps) | AI providers
  (Bhashini/Sarvam/Gemini; AI4Bharat self-host later) | LGD + pincode open data
  Later: ONDC via TSP, Google Business Profile sync, GST IRP e-invoice
```

---

## 3. Bounded contexts and modules

**Module rules:**
- Each module lives in `apps/api/src/modules/<name>/` with `routes`, `schema`, `service` and `repo` layers, and exposes one public `index.ts`.
- Each module owns its own Postgres schema (Prisma `multiSchema`).
- Modules interact only through public service calls or domain events written to a transactional **outbox** table.
- `dependency-cruiser` in CI blocks any deep import into another module.
- Because of these rules, any module can later be extracted into its own service without a rewrite.

| # | Module (schema) | Responsibilities | Key events | Phase |
|---|---|---|---|---|
| M0 | **identity** | Phone OTP login and staff PIN; sessions and refresh tokens with rotation; devices; global person record; platform roles (BUYER, AGENT, OPS, ADMIN); consent ledger; DPDP rights requests (access, correction, erasure, withdrawal) | `UserRegistered`, `ConsentChanged` | MVP |
| M0 | **tenancy** (`shop`) | Shop record, membership (OWNER/MANAGER/STAFF/DELIVERY), permissions per role, settings, feature flags, timezone, settlement type, service area | `ShopCreated`, `MemberChanged` | MVP |
| M1 | **onboarding & KYC** | Wizard (self, agent or WhatsApp); KYC tiers 0/1/2; GST status (registered/enrolled/unregistered); FSSAI and drug licence with expiry tracking; seller undertaking; agent attribution and incentives | `ShopVerified`, `LicenceExpired` | MVP (Tier 0/1), Tier 2 with pharmacy |
| M1 | **catalog** | Global master catalog (GTIN, HSN, GST rate, names in Devanagari, Roman and English, Legal Metrology fields, country of origin, regulatory class); data-driven category tree with gating rules; shop products (price, MRP cap, loose/weighted items, listed-online flag) | `ShopProductChanged` | MVP |
| M2 | **inventory** | Stock quantity, optional lots (batch/expiry, FEFO), append-only stock movements with unit cost, purchases (stock-in with supplier invoice header), suppliers, low-stock/expiry rules | `StockChanged` | MVP (lots for pharmacy/FMCG) |
| M2 | **billing / POS** | Offline-capable sales, split payments, per-device GST invoice series, tax invoice vs bill of supply, returns validated against the original sale, held bills, optional shifts, day close, receipts (58/80 mm) | `SaleCompleted`, `ReturnRecorded` | MVP |
| M3 | **credit ledger (khata)** | Shop customers, credit limits, harvest-cycle due dates, append-only ledger entries, running balance, bill-wise recovery, aging, reminders, WhatsApp statement share | `LedgerPosted` | MVP |
| M4 | **discovery** | Public read model (listing projection), nearest serviceable shops, "who has X near me", radius/polygon serviceability, ranking, edge-cacheable responses | (consumes `StockChanged`/`ShopProductChanged`) | MVP |
| M4 | **orders** | Cart and checkout, Beckn-aligned order and fulfilment state machine, shop accept/edit/reject, substitutions, pickup or own delivery, village hub pickup (Phase 2), channel-agnostic intake (app, WhatsApp, assisted, later IVR/ONDC) | `OrderPlaced`, `OrderStateChanged` | MVP |
| M4 | **payments** | UPI intent/QR to the shop's VPA with order reference, shop-confirmed receipt, COD recording, udhaar tender into the ledger; later a PA split adapter, webhooks, refunds, platform-fee invoicing via UPI AutoPay | `PaymentRecorded` | MVP direct; PA in Phase 2 |
| M4 | **fulfilment** | Assignment to a delivery member, delivery OTP, COD collection and reconciliation into day close, pickup codes, SLA timers | `Delivered` | MVP |
| M5 | **notifications** | Templates (i18n), routing and escalation (push, then WhatsApp utility, then SMS/IVR), per-shop budget, cost ledger, DLT template registry, voice-announce payloads | n/a | MVP |
| M6 | **ratings & trust** | Order-bound reviews (one per order), verified-shop badge, mandatory seller-info block, listing reports | `ReviewPosted` | MVP-lite |
| M6 | **grievance & moderation** | Tickets with dual SLA clocks (consumer: 48 h acknowledgement / 1 month resolution; IT Rules: 24 h / 15 days / 72 h removal), takedown workflow | n/a | MVP-lite |
| M7 | **analytics** | Per-shop daily rollups (sales, margin, top items), platform metrics exported nightly to S3 Parquet and queried with Athena/DuckDB | n/a | MVP rollups; warehouse later |
| M8 | **AI gateway** | Provider abstraction, metering, quotas, caching, fallbacks; features in §9 | n/a | MVP (barcode/photo/voice-lite) |
| M9 | **admin** | Ops console APIs: KYC queue, category rules, flags, agent management, cost dashboards, impersonation with audit | n/a | MVP |
| V1 | **pharmacy vertical** | Rx-class products, H1 register, Schedule X prescription retention (2 years), pharmacist on record, substitutes by generic, expiry alerts. Offline only; online Rx blocked by gating | n/a | After the kirana MVP |
| L1 | **ONDC adapter / GBP sync / IRP** | Seller node via TSP, Maps listing sync, e-invoice for larger shops | n/a | Phase 2–3 |

**Build order (one module at a time, each through the SDLC gates):**
1. M0 Foundation (monorepo, CI, identity, tenancy, RLS, audit, i18n shell).
2. M1 Onboarding + Catalog.
3. M2 POS + Inventory (offline).
4. M3 Khata.
5. M4 Discovery + Orders + Payments-direct + Fulfilment, together with M5 Notifications.
6. M6 Trust/Grievance.
7. V1 Pharmacy.
8. Phase 2: hub pickup, PA payments, bill OCR, rule-based reorder, ONDC.

---

## 4. Tech stack

| Area | Choice | Why (one line) |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | One repo for small-team velocity: shared contracts, UI, i18n and domain code, with cached builds. |
| Shop app | React 19 + Vite + Workbox + Dexie (IndexedDB) + TanStack Query (persisted) | Offline-first is much simpler in a client SPA than in Next.js App Router. Existing shadcn/POS components port directly. |
| Buyer app | Next.js (current major) PWA, mostly server components, minimal client JS | Server-rendered, CDN-cacheable shop pages load fast on 2G/3G and unfurl in WhatsApp. Reuses the team's Next.js skills. |
| Ops console | React + Vite SPA | Internal and low-traffic. Same UI kit, no SSR needed. |
| Mobile | PWA first, then TWA for Play Store; native shell (Kotlin or Capacitor) only for proven printer/push gaps | No install friction or storage cost on 64 GB phones. One codebase. |
| UI kit | shadcn/Radix (kept), tuned: 48dp targets, large numerals, high-contrast outdoor theme, icon + label + audio | Keeps the existing accessible primitives. |
| i18n | ICU MessageFormat (FormatJS) in `packages/i18n`; stable backend error `code`s localized client-side; system Noto fonts | Hindi + Hinglish + English at launch; architecture ready for all 22 languages; zero font bytes. |
| Contracts | zod schemas in `packages/contracts` → OpenAPI → typed client | Ends front/back schema drift (audit finding). |
| Shared domain | `packages/domain`: money (integer paise), GST calc, FEFO, aging, invoice numbering | The same maths runs offline on the device and authoritatively on the server. |
| Backend | Fastify 5 + TypeScript, modular monolith (kept) | Proven and fast; the existing layered pattern and test harness carry over. |
| ORM / SQL | Prisma 7 (multiSchema) + TypedSQL / `$queryRaw` for geo, RLS and partitioned tables | Keeps team skills. Raw SQL where Prisma cannot model PostGIS or partitions. |
| Database | PostgreSQL 17 on Amazon RDS (ap-south-1), PostGIS, pg_trgm, unaccent | One engine for OLTP, geo and search; managed backups and point-in-time recovery (PITR). |
| Geo | PostGIS `geography(Point,4326)` + GiST, `ST_DWithin`, KNN `<->`; H3 (h3-js) cell IDs as bigint columns for cache keys and analytics | Peer-reviewed 19–24x speed-up from spatial indexing. H3 makes discovery responses edge-cacheable. |
| Search | MVP: pg_trgm + `simple` tsvector over pre-transliterated name columns (IndicXlit run offline on the master catalog). State scale: self-hosted Typesense fed from the outbox | Avoids a search cluster until relevance or latency requires one. |
| Jobs / queue | **pg-boss** (Postgres-backed) + transactional outbox | No Redis to run or pay for at pilot. Jobs commit atomically with business data. |
| Cache | MVP: Cloudflare edge cache + in-process LRU. District+: ElastiCache Redis (rate limits, hot H3 cells, sessions) | Add Redis only when the instance count makes in-memory limits unsafe. |
| Object storage | **Public** media (catalog and shop photos): Cloudflare R2 (zero egress), resized WebP/AVIF ≤30 KB thumbnails. **Private** (KYC, prescriptions, voice): S3 ap-south-1, SSE-KMS, signed URLs | Egress is the image cost trap. Personal documents stay in India. |
| Auth | Backend-owned: phone OTP (WhatsApp auth template or SMS, whichever is cheaper that day) → 15-minute JWT access token + 90-day sliding rotating refresh token (httpOnly cookie on web) with reuse detection; `tokenVersion` for instant revocation; 4–6 digit staff PIN on shared devices; separate audiences for buyer and shop | Works offline and on mobile; removes the NextAuth beta dependency; fixes the audit's revocation and role-injection bugs. |
| Edge | Cloudflare (DNS, WAF, DDoS, CDN, image resizing) | Cheapest strong edge with many India points of presence. Caches only public, non-personal data. |
| Hosting | AWS ap-south-1 (Mumbai) primary; ap-south-2 (Hyderabad) for disaster recovery; ECS Fargate on ARM (Graviton); no NAT gateway at pilot (public subnets + security groups, or a fck-nat instance) | India data residency (RBI, DPDP). Graviton and avoiding NAT gateways cut 20–40% off the bill. |
| IaC | OpenTofu (Terraform-compatible) | Reproducible environments; makes regional cells cheap later. |
| CI/CD | GitHub Actions: lint, typecheck, unit tests (Prisma mock), integration tests (Testcontainers Postgres+PostGIS: tenant isolation, oversell races, geo), Playwright on a throttled Android viewport, Lighthouse CI budgets, image build to ECR, blue/green deploy to ECS | Quality gates that a small team can run cheaply. |
| Observability | OpenTelemetry SDK. Logs: CloudWatch (30 days hot) + S3 archive 400 days (CERT-In 180 days, DPDP 1 year). Metrics/traces: Grafana Cloud (confirm an India region; otherwise self-host Prometheus/Tempo at district scale). Errors: Sentry with PII scrubbing. Synthetic checks from Indian points of presence | Covers compliance retention at low cost; logs stay in India. |
| Secrets / keys | AWS Secrets Manager + KMS; app-level envelope encryption for PAN and licence numbers | Least privilege; no secrets in the repo (the audit found `.env` files). |
| Feature flags | DB-backed flags per shop, region and cohort in the tenancy module | Free; supports a village-by-village rollout. |

---

## 5. Core data model

### Conventions
- **IDs:** UUIDv7 generated on the client. They are time-sortable and index-friendly, and offline devices can create records without asking the server.
- **Money:** `bigint` paise everywhere, never Float or Decimal in JS. Fixes the audit's Float money columns.
- **Time:** `timestamptz` plus a `business_date` column computed from the shop's timezone (Asia/Kolkata by default) at write time. Fixes the audit's server-timezone bug.
- **Append-only ledgers:** `stock_movement`, `ledger_entry`, `order_event`, `audit_log` and `consent` are insert-only. Balances are denormalised caches that can be rebuilt from the ledgers.
- **Partitioning** (native, monthly, via SQL migrations): `sale`, `sale_line`, `stock_movement`, `ledger_entry`, `order`, `order_event` and `audit_log`, from district scale onward. Hot data is 13 months; older partitions are detached and archived. GST records are kept 72 months (CA to confirm).

### Entities by schema
```
identity:   person(id, phone_e164 UNIQUE, name, lang, status, token_version)
            session(id, person_id, device_id, refresh_hash, audience, expires_at)
            otp_challenge(phone_hmac, attempts, expires_at)   -- throttling in Postgres
            consent(person_id, purpose, notice_version, lang, channel, granted_at, withdrawn_at)
            data_request(person_id, type ACCESS|CORRECT|ERASE, status, due_at)

shop:       shop(id, trade_name, legal_name, verticals[], settlement_type VILLAGE|SMALL_TOWN|CITY|METRO,
                 location geography(Point), h3_r7 bigint, h3_r8 bigint, lgd_village_code, pincode,
                 service_radius_m, service_area geography(Polygon) NULL, pickup_enabled, delivery_enabled,
                 hours jsonb, timezone, upi_vpa, gst_status, gstin, gst_enrolment_id,
                 fssai_no, fssai_expiry, drug_licence, kyc_tier, status, online_enabled)
            shop_member(shop_id, person_id, role OWNER|MANAGER|STAFF|DELIVERY, pin_hash, active)
            shop_device(id, shop_id, invoice_series_code, last_sync_at)
            feature_flag(scope, key, value)

catalog:    category(id, parent_id, names jsonb, regulatory_rule)          -- gating rules live here
            master_product(id, gtin, hsn, gst_rate_bp, brand, names jsonb, name_deva, name_roman,
                           search_text, unit, net_qty, mrp_hint, country_of_origin,
                           regulatory_class GENERAL|PACKAGED_FOOD|OTC|RX_H|RX_H1|SCHEDULE_X,
                           lm_declarations jsonb, images[])
            shop_product(id, shop_id, master_product_id NULL, local_name, sell_price_paise,
                         mrp_paise, is_loose, track_lots, reorder_level, stock_qty (cache),
                         listed_online, updated_at)   -- CHECK sell_price <= mrp

inventory:  stock_lot(id, shop_id, shop_product_id, batch_no, expiry, qty_left, unit_cost_paise)
            stock_movement(id, shop_id, shop_product_id, lot_id, qty, type, ref_type, ref_id,
                           unit_cost_paise, actor_id, at)
            supplier(id, shop_id, ...), purchase(id, shop_id, supplier_id, invoice_no, total, ...),
            purchase_line(...)

billing:    invoice_series(shop_id, device_code, fy, next_no)    -- e.g. "A1/2627/000123" (<=16 chars)
            sale(id, shop_id, client_txn_id, device_id, series, invoice_no, fy, business_date,
                 channel POS|ONLINE|ASSISTED, doc_type TAX_INVOICE|BILL_OF_SUPPLY,
                 shop_customer_id NULL, totals_paise..., client_totals_paise..., variance_flag,
                 created_offline_at, synced_at)  UNIQUE(shop_id, client_txn_id)
            sale_line(sale_id, shop_id, shop_product_id, lot_id, qty, unit_price, hsn, gst_rate,
                      cgst, sgst, igst)
            sale_payment(sale_id, shop_id, mode CASH|UPI|CREDIT|CARD|OTHER, amount_paise, ref)
            sale_return(id, shop_id, sale_id, ...), return_line(sale_line_id FK, qty <= sold - returned)
            shift(...optional), day_close(shop_id, business_date) UNIQUE(shop_id, business_date)

ledger:     shop_customer(id, shop_id, person_id NULL, name, phone, credit_limit_paise,
                          due_cycle MONTHLY|HARVEST|CUSTOM, balance_paise (cache))
            ledger_entry(id, shop_id, shop_customer_id, type DEBIT|CREDIT|ADJUST,
                         amount_paise, ref_type, ref_id, due_date, at)
            reminder(id, shop_id, shop_customer_id, channel, sent_at, cost_paise)

discovery:  listing(shop_id, shop_product_id, master_product_id, name_search, category_id,
                    price_paise, mrp_paise, in_stock, stock_fresh_at, location geography,
                    h3_r7, regulatory_class)   -- public projection, NO personal data, no RLS

orders:     order(id, shop_id, buyer_person_id, channel APP|WHATSAPP|ASSISTED|IVR|ONDC,
                  state, fulfilment_type DELIVERY|PICKUP|HUB_PICKUP, hub_shop_id NULL,
                  delivery_point geography NULL, address_enc, payment_method COD|UPI_DIRECT|UDHAAR|PA,
                  totals, idempotency_key, sla_due_at)
            order_line(order_id, shop_id, shop_product_id, qty, price, status, substitute_of)
            order_event(order_id, shop_id, from_state, to_state, actor, at)
            fulfilment(order_id, shop_id, assignee_member_id, otp_hash, cod_collected_paise, ...)

payments:   payment_intent(id, shop_id, order_id, method, upi_uri, ref, status
                           CREATED|SHOP_CONFIRMED|PSP_CONFIRMED|FAILED)

notify:     message(id, shop_id NULL, person_id, channel, template, status, cost_paise, at)
trust:      review(order_id UNIQUE, shop_id, rating, text, status), listing_report(...)
grievance:  ticket(id, kind CONSUMER|IT_RULES, ack_due_at, resolve_due_at, status, ...)
ai:         ai_call(id, shop_id, feature, provider, units, cost_paise, cache_hit, at)
platform:   outbox(id, aggregate, event, payload, published_at), audit_log(... partitioned)
```

### Multi-tenancy
- Every tenant table carries `shop_id` NOT NULL. Uniqueness is composite, for example `(shop_id, client_txn_id)` and `(shop_id, business_date)`. Every index starts with `shop_id`.
- **Layer 1 (application):** a `withShop(shopId, fn)` repository wrapper opens a Prisma `$transaction` and runs `set_config('app.shop_id', $1, true)`. The `true` flag scopes the value to the transaction, which is safe with PgBouncer and pooling. Membership and permissions are resolved per request from the route's `:shopId`, never from client claims.
- **Layer 2 (database):** row-level security as defence in depth.
  ```sql
  ALTER TABLE billing.sale ENABLE ROW LEVEL SECURITY;
  ALTER TABLE billing.sale FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant ON billing.sale
    USING (shop_id = current_setting('app.shop_id', true)::uuid);  -- unset => no rows
  ```
  The app connects as a non-owner role.
- Orders get a second policy for buyers: `buyer_person_id = current_setting('app.person_id', true)::uuid`.
- **The buyer side never reads tenant tables directly.** It reads the `discovery.listing` projection, which is updated from `StockChanged` and `ShopProductChanged` outbox events. This removes cross-tenant read paths, gives us a ready read-replica and cache target, and is the future seam for extracting a search service.
- **Identity is global** (`person`). A khata `shop_customer` can be linked to a `person` once that customer verifies their phone. This merges the offline khata customer with the online buyer and fixes the audit's global `Customer.phone @unique` bug.
- A mandatory integration test suite checks that a shop A token gets 404 on every shop B resource, through both the app layer and the RLS layer.

### Geo
- Shop: one GPS pin captured at onboarding, with a photo and agent verification. No geocoding cost.
- `h3_r7` (about 5 km²) and `h3_r8` (about 0.7 km²) are computed on write for caching and analytics.
- Buyer: we store only a **home cell (H3 r8)** for personalisation. Precise coordinates are stored only on a delivery order, encrypted, and coarsened after the grievance window (180 days). This is DPDP data minimisation.
- Villages and pincodes come from LGD (Local Government Directory) codes and India Post pincode open data (data.gov.in), for the no-GPS fallback.

---

## 6. Hyperlocal discovery and serviceability

**Settlement type** is set at onboarding from LGD/Census classification, with an agent override. It drives the defaults below (product decisions informed by the research; tune them in the pilot):

| Settlement | Delivery radius (default) | Discovery/pickup search radius | Rationale |
|---|---|---|---|
| METRO (Tier 1) | 2 km | 3 km | Dense; speed matters. |
| CITY (Tier 2) | 4 km | 8 km | |
| SMALL_TOWN (Tier 3) | 5 km | 15 km | Serves the surrounding villages. |
| VILLAGE | 8 km | 25 km | Village-to-tehsil trips (P6 Baldev, P3 Mahesh). |

**Serviceability rule.** A shop can deliver to point P if `ST_DWithin(shop.location, P, shop.service_radius_m)` or `ST_Covers(shop.service_area, P)`. The polygon is optional and drawn on a static-map editor in Ops or Dukaan. Pickup is allowed within the discovery radius. HUB_PICKUP (Phase 2) lets a town shop serve a village by sending the order with the village kirana's next supply run, so the buyer collects it from a shop they know (the Frendy pattern).

**Query flow**
1. **Location:** GPS (coarsened), or a village/pincode picker when GPS is poor or denied, or the shop link the buyer came from (a WhatsApp share).
2. **Nearest shops**, capped candidate set:
   ```sql
   SELECT s.id, ST_Distance(s.location, :p) AS dist_m
   FROM shop.shop s
   WHERE s.online_enabled AND s.status = 'LIVE'
     AND ST_DWithin(s.location, :p, :search_radius_m)
   ORDER BY s.location <-> :p
   LIMIT 200;
   ```
3. **Product search over those shops:** `discovery.listing JOIN near USING (shop_id)`, filtered by `in_stock` and `search_text % :q` (trigram; romanised and Devanagari variants are indexed), ranked by a score.
4. **Adaptive radius:** if fewer than 5 shops are found, double the radius up to the settlement cap. In villages with no shop, show the nearest town shops with pickup/hub options.
5. **Gating:** regulatory classes that are not allowed online (RX_H/H1, SCHEDULE_X) never enter the listing projection. Packaged food is listed only when the shop's FSSAI record is valid.

**Ranking (transparent and auditable, no paid placement in the MVP)**

`score = w1·distance_decay + w2·open_now + w3·stock_freshness + w4·acceptance_rate + w5·rating + w6·delivery_available`

- Stock freshness counts heavily: a shop that bills on POS has live stock, while a shop that only toggles items as available decays after 72 hours. This is the main trust signal for "is it actually there?".
- Sponsored placement comes later, clearly labelled to comply with the dark-patterns guidelines.

**"Fast selling" mechanics**
- A new order produces a voice announcement in the shop ("Naya order, do sau chalis rupaye") and goes through the escalation ladder: push, then WhatsApp after 3 minutes, then SMS/IVR after 8 minutes.
- The shop accepts or edits with one tap. Out-of-stock lines get a substitution prompt, and the buyer approves changes in the app or by a WhatsApp reply.
- Orders are auto-cancelled if not accepted within the SLA (default 15 min urban, 45 min village, configurable), and the buyer is shown the next-nearest shops. Acceptance rate feeds the ranking.
- **Stock is reserved when the shop accepts, not when the buyer places the order.** Kirana stock counts are approximate, and the shop's confirmation is the real check. The reservation is a conditional decrement (`UPDATE ... WHERE qty >= :n`), which fixes the audit's oversell race.
- "Reorder last basket" is shown on the home screen.

**Cost-first caching.** Discovery responses contain no personal data. They are keyed by `(h3_r8 of query point, query, category, lang, mode)` and cached at the Cloudflare edge for 60 seconds. Quantising location to a cell makes responses shareable across nearby buyers, so most buyer read traffic never reaches the origin. Shop pages are ISR-cached for 5 minutes and purged on `ShopProductChanged`.

**Maps.** No interactive map by default: distance is shown as text ("1.2 km") plus a static map image, which is cacheable and fits Google's free tier. Navigation uses a deep link to the user's Maps app at zero API cost. Provider choice sits behind `MapProvider` because Ola Maps pricing changes in Sep 2026 and Google's free caps conflict.

---

## 7. Offline and low-bandwidth strategy

### Dukaan (shop) app: offline-first
- **App shell:** precached by the service worker. Updates are downloaded in the background and applied at the next idle moment, never mid-bill.
- **Local data (Dexie/IndexedDB):**
  - shop products (400–2,500 SKUs is about 1–3 MB of JSON);
  - prices and a permission snapshot;
  - shop customers with balances;
  - recent sales;
  - thumbnails for about the top 100 favourites only.
- **Command outbox:** each mutation (sale, payment, ledger entry, stock-in, product edit) is written locally with a UUIDv7 `client_txn_id`, then pushed in batches. The server applies each command idempotently (`UNIQUE(shop_id, client_txn_id)`).
- **Sync triggers:** Background Sync where the browser supports it, otherwise retry on app open, on reconnect and every 60 seconds while online.
- **Delta pull:** per collection by `updated_at` cursor, gzip/brotli JSON, with field projection.
- **Conflict policy:**
  - Append-only facts (sales, payments, ledger entries, stock movements) never conflict; they merge.
  - Master data (price, product name) is last-writer-wins by server-received time, with the device shown a "price changed" notice.
  - Stock quantity is always recomputed on the server from movements.
- **Offline invoice numbering:** each device has its own GST invoice series (`<device_code>/<FY>/<n>`). GST permits multiple series, so offline bills are legally consecutive without asking the server.
- **Offline pricing and permissions:** `packages/domain` computes totals on the device from the synced price list, and discount limits are enforced from the synced role permissions. The server recomputes authoritatively, stores both values, and flags any variance for the owner. This fixes the "client sets the price" bug without blocking offline sales.
- **Offline overselling at the counter is allowed** (the item is physically in hand): stock goes negative and is flagged for reconciliation. **Online orders are never accepted against offline data.** Accepting requires a server reservation.
- **Staff login offline:** PIN verified locally (PBKDF2 via WebCrypto). The refresh token lasts 90 days on a sliding window, so a day without network never locks the counter.
- **Voice announcements and audio prompts:** pre-recorded clips per language for fixed phrases plus digits, concatenated on the device. This works offline at zero marginal cost.

### Bazaar (buyer) app: light, not offline-first
- **Performance targets:** under 170 KB of initial JS, server components, no client-side map, system fonts, WebP/AVIF thumbnails of 30 KB or less via Cloudflare resizing.
- **Data-saver mode:** text-only lists, auto-enabled when `navigator.connection.saveData` is set or the connection is 2G.
- **Resilience:** the cart is kept locally, order submission carries an idempotency key and is retried, and recently viewed shops are cached.
- **Status updates:** push first; WhatsApp/SMS fallback for the order-confirmed, ready and delivered states.

### Network hygiene (both apps)
- Typical API response is 20 KB or less.
- Cursor pagination everywhere, replacing the audit's in-memory pagination.
- HTTP/2 + brotli; ETag/304 on catalog pulls.
- Timeouts tuned for 400 ms RTT.
- TanStack Query `retry` with backoff, and the query cache persisted to IndexedDB.

### Enforcement
- Lighthouse CI and bundle-size checks on every PR, fail on regression.
- A real-device lab of two ₹7–9k Android phones (3–4 GB RAM) for each release gate.
- Playwright runs with a throttled "slow 4G" profile and an offline toggle.

---

## 8. Security, privacy and compliance design

| Requirement (source) | Design control |
|---|---|
| **DPDP Act/Rules**: notice and consent, easy withdrawal, rights, 72-hour breach report, 1-year logs, children (main obligations from about May 2027) | `identity.consent` ledger (versioned purpose, language, channel). Multilingual plain-language notices with an audio option. Rights centre (access/export, correction, erasure, withdrawal) with due-date timers. Age declaration at sign-up and no profiling of minors. Breach runbook with a 72-hour Board-report template. Audit log append-only and archived 400 days. |
| **DPDP roles** | The platform is the fiduciary for buyer accounts, location and marketplace orders. The shop is the fiduciary and we are the **processor** for the shop's khata data, set out in processor clauses in the Seller Agreement. Khata data is never used across shops, never used for scoring across shops, and never sent to external LLMs. |
| **Location minimisation** | Buyer home stored as an H3 r8 cell only. Precise drop points only on delivery orders, encrypted, coarsened after 180 days. No GPS trails, and no rider tracking in the MVP. |
| **RBI localisation + PA Directions 2025** | All data in ap-south-1/ap-south-2. No buyer funds held: direct UPI intent/QR to the shop's VPA, COD and udhaar are only *recorded*. The Phase 2 PA split goes through an RBI-authorised PA that does merchant KYC. No card data. Aadhaar is never stored; only PA eKYC references are kept. |
| **Payment fraud** (fake screenshots) | "Paid" is never set from a buyer claim. Direct-UPI orders become `SHOP_CONFIRMED` only when the shop confirms receipt (its own speaker or bank). With the PA, only HMAC-verified webhooks set `PSP_CONFIRMED`. UPI collect requests are not used (being phased out); only intent and QR. |
| **GST** | Seller GST status: registered (GSTIN), enrolled (enrolment ID, intra-state only) or unregistered. Tax invoice vs bill of supply. Per-device series of 16 characters or fewer, reset each financial year. HSN and rate from the master catalog. MRP cap enforced. Restaurant/cooked food excluded (s.9(5)). TCS/GSTR-8 work deferred until we collect payments (CA sign-off). |
| **FSSAI** | Category gate: packaged food cannot be listed online without a valid FSSAI number and expiry. Nightly job auto-delists on expiry. FSSAI number printed on every invoice. Offline POS is not gated. |
| **Drugs & Cosmetics** | Pharmacy is offline SaaS only: H1 register, Schedule X records kept 2 years, pharmacist on record. RX_H/H1 never appear in the listing projection, and SCHEDULE_X/narcotics are permanently blocked online. Online Rx is behind a flag until e-pharmacy rules are notified. |
| **Legal Metrology** | Declaration fields on master products, shown on the listing. Country-of-origin filter (Rule 6(10A)). Loose/weighed item type. MRP validation. |
| **E-Commerce Rules 2020 + Dark Patterns 2023** | Mandatory seller-info block on every shop page. All-inclusive price before confirmation. No fake scarcity, countdowns or pre-ticked boxes; a dark-pattern checklist in the UI review gate. Consumer grievance clocks (48 h / 1 month). Seller accuracy undertaking at onboarding. |
| **IT Rules 2021 / CERT-In** | Grievance officer shown in-app. IT Rules ticket clocks (24 h / 15 days / 72 h removal). Listing report and takedown workflow. NTP-synced logs kept in India for 180+ days. 6-hour incident-reporting runbook. |
| **AuthN/AuthZ** | OTP throttled per phone, IP and device, with lockout, stored in Postgres. Short access tokens + rotating refresh with reuse detection. `tokenVersion` for instant revocation (fixes the stale-token bug). No client-supplied role. Permission checks per shop on the server only (the frontend permission tables are deleted). Separate token audiences for buyer, shop and ops. Ops behind SSO, IP allowlist, step-up auth and audited impersonation. |
| **App security** | @fastify/helmet, CORS allowlist, rate limiting (in-memory per instance at pilot, Redis later, Cloudflare WAF throughout). zod on every input. Prisma parameterised SQL; raw SQL only in reviewed repo files. Signed short-lived URLs for private media. Uploads MIME-sniffed and size-capped. Secrets in Secrets Manager. SAST and dependency scanning in CI. Audit records written inside the business transaction (fixes fire-and-forget audit). |
| **Tenant isolation** | App-layer `withShop` + Postgres RLS with FORCE + a non-owner role + a public projection for cross-shop reads + mandatory cross-tenant integration tests. |
| **Encryption** | RDS/S3 encrypted at rest with KMS. TLS 1.2+ everywhere. App-level envelope encryption for PAN, licence numbers and delivery addresses. Phones masked in logs; the existing log redaction is kept and extended. |

**Legal artefacts gate before the pilot launch:** Terms, multilingual Privacy Notice, Seller Agreement (processor and accuracy clauses), Grievance Policy, Return/Refund/Cancellation Policy, Prohibited Items List. A lawyer and a CA sign off.

---

## 9. AI architecture

**Single AI gateway module.** All AI calls go through `ai.gateway.invoke(feature, shopId, input)`. It provides:
- a provider registry (Bhashini, Sarvam, Gemini-class vision/LLM, later self-hosted AI4Bharat);
- a per-feature primary provider plus fallbacks;
- a response cache keyed by input hash;
- per-shop monthly quotas and per-feature kill switches (feature flags);
- a cost ledger in `ai.ai_call`;
- PII rules: only product images and search utterances leave the system, never khata data or names.

| Feature | Phase | How it runs | Marginal cost (research basis) | Cost controls |
|---|---|---|---|---|
| Barcode → master product | MVP | Camera scan in the PWA (BarcodeDetector API with a small JS fallback, lazy-loaded), then GTIN lookup in our own catalog | ≈ ₹0 | The master catalog (top 5–10k FMCG + 5k common OTC/medicine SKUs) is the real asset, built once by the catalog team and IndicXlit-transliterated offline. |
| Photo → product (shelf or pack) | MVP | Vision LLM returns structured JSON (name, brand, size, MRP), matched to master products. Always on a confirm screen | < ₹0.5 per photo | Barcode first, photo only as fallback. Onboarding quota (for example 300 photos per shop). Cache by perceptual hash. Matched results are added to the master catalog so the next shop pays nothing. |
| Voice announcements (TTS) | MVP | Pre-recorded phrase and digit clips per language, on the device | ≈ ₹0, works offline | No runtime TTS for fixed phrases; runtime TTS only for rare free text. |
| Voice search (buyer and shop) | MVP-lite (Hindi + 1 regional language) | Push-to-talk ≤ 8 s Opus at 16 kbps (about 16 KB), then ASR (Bhashini; Sarvam as fallback), then transliteration normalisation, then the normal search API | About ₹0.07–0.13 per query (Sarvam ₹30/audio-hour, UNVERIFIED) | Short clip cap. Clips deleted right after transcription. Per-buyer daily cap. Text-query cache. |
| WhatsApp order intake | MVP (simple structured flow), Phase 1.5 (voice-note → cart) | Cloud API webhook into the orders module. For voice notes: ASR, then a small LLM with a JSON schema producing a cart draft that the shop accepts | Inbound free; ₹0.1–0.3 per voice order | Buyer-initiated conversations keep replies in the free service window. LLM only for unstructured input. |
| Reorder last basket | MVP | SQL | ₹0 | n/a |
| Bill OCR → stock-in | Phase 2 | Vision LLM on the supplier invoice, with a confirm screen | ₹0.5–2 per bill | Per-shop quota; runs async on the worker. |
| Smart reorder | Phase 2 rules / Phase 3 ML | Nightly batch: moving average + festival/harvest calendar per shop, then cross-shop ML at scale | ≈ ₹0 (batch on the worker) | Batch only, no per-request inference. |
| Udhaar risk hints | Phase 2 | Rules on the shop's own ledger only, shown only to that shop | ₹0 | No cross-shop scoring and no lender sharing until RBI Digital Lending and DPDP legal review. |
| AI support bot, voice business insights | Phase 3 | LLM over docs or the shop's own rollups | ₹0.1–0.5 per query | Monthly cap; cuts the support-cost problem that hit Dukaan. |
| Fraud anomalies, recommendations | Phase 3 | Batch models over the analytics store | Low | n/a |

**Where it runs.**
- **MVP:** hosted APIs only, with no GPUs; a g5-class GPU in Mumbai costs about $750+/month (ESTIMATE).
- **Switch to self-hosted** AI4Bharat IndicConformer (ASR), IndicXlit and IndicTrans2 on a small Mumbai GPU pool when the monthly ASR/translit API bill exceeds about 2x the GPU cost. This is expected around state scale. It also keeps voice data in India.
- Transliteration of the master catalog runs once offline on CPU at zero runtime cost.

---

## 10. Scaling path

| Stage | Shops / geography | Architecture changes | Trigger to move on |
|---|---|---|---|
| **0. Village pilot** | 100–1,000 shops in 1 district cluster (about 20 villages + 1 tehsil town), plus 50 shops in one Tier-1 neighbourhood to validate urban fit | 1 API service (2 small Fargate tasks), 1 worker, 1 Next.js task. RDS single-AZ with PITR (RPO about 5 min). Offline POS makes a backend RTO of about 1 h tolerable. No Redis, no NAT, no search cluster. Cloudflare edge cache. Hindi + Hinglish + English | Product-market fit (KPIs: time to first bill, shop D30 retention, khata entries per shop per day, online orders per shop per week, order acceptance within SLA) and more than 1k shops |
| **1. District → multi-district** | 1k–10k shops, 3–10 districts | Multi-AZ RDS. Redis (rate limits, hot cells). API autoscaling. Monthly partitions on ledgers. Hyderabad cross-region snapshot copies. On-call rota. Second regional language. WhatsApp order bot with voice | DB CPU above 60% sustained, p95 discovery latency above 300 ms at origin, or outbox/queue lag above 30 s |
| **2. State** | 10k–100k shops, 1–3 states | Read replica(s) for the discovery and analytics schemas. Typesense (self-hosted, 3 nodes) for search when pg_trgm relevance or latency fails. Worker fleet split by queue (notifications, sync, AI). Warm-standby disaster recovery in Hyderabad. Self-hosted ASR/translit GPUs. Pharmacy vertical, PA split payments, hub pickup, ONDC via TSP. Platform analytics on S3 Parquet + Athena | Write throughput approaching a single primary's comfort zone (about 2–3k tx/s), or regulatory or regional-latency needs |
| **3. National** | 100k–1M+ shops | **Cell architecture by region.** Hyperlocal commerce rarely crosses state lines, so each cell (a group of states) is a full stack: API, worker, Postgres primary + replicas, Redis, search. A thin global layer handles identity, cell routing (shop → cell map), catalog master replication and admin. The outbox relay moves to SQS/SNS or managed Kafka for cross-cell analytics. Extract services only where scaling profiles diverge: discovery/search, notifications, AI gateway. 22-language support | n/a |

**What does not change across stages:** module boundaries, schemas, contracts, the client apps and the offline protocol. Scaling is an infrastructure change, not a rewrite. Per-schema module ownership plus the outbox are the extraction seams.

---

## 11. Rough monthly infra cost (ESTIMATE)

**Assumptions:**
- About 60% of shops are active daily, each issuing about 65 digital bills a day (half of the HSIE ~130/day, because not every sale gets billed).
- Online orders are about 5 per shop per day in the pilot and 5–8 at scale.
- About 2 KB of storage per bill including lines, movements and indexes.
- AWS Mumbai on-demand list prices, reduced about 20% by Savings Plans from Stage 1.
- ₹86 = US$1.
- To be verified in the AWS calculator before budgeting.

| Line item (USD/month) | **1k shops** (pilot) | **50k shops** (state) | **500k shops** (national, 5 cells) |
|---|---|---|---|
| PostgreSQL (RDS + storage + backups) | ~$80 (t4g.medium single-AZ, 100 GB) | ~$1,350 (r7g.xlarge Multi-AZ + r7g.large replica, 1.5 TB) | ~$15,000 (5 × r7g.2xlarge Multi-AZ + replica, ~3 TB hot each) |
| Compute: API, worker, buyer SSR (Fargate ARM) | ~$75 | ~$550 | ~$3,000 |
| Load balancer | ~$30 | ~$60 | ~$300 |
| Redis | $0 | ~$110 | ~$1,500 |
| Search | $0 (pg_trgm) | $0–200 | ~$1,200 (Typesense clusters) |
| Edge/CDN + R2 media + S3 private | ~$30 | ~$250 | ~$1,500 |
| Events/queue | $0 (pg-boss) | $0 | ~$800 (SQS/Kafka) |
| Observability (logs, metrics, Sentry, archive) | ~$45 | ~$600 | ~$4,000 (with log sampling) |
| Security (WAF, GuardDuty, KMS, secrets) | ~$15 | ~$100 | ~$800 |
| DR (Hyderabad) | ~$5 (snapshot copies) | ~$150 | ~$4,000 (warm standby) |
| Self-hosted AI GPUs | $0 | $0–750 | ~$2,500 |
| Analytics (S3 Parquet + Athena/DuckDB) | ~$0 | ~$100 | ~$1,000 |
| Misc (DNS, ECR, egress, NAT alternative) | ~$20 | ~$100 | ~$600 |
| **Infra total** | **≈ $300 (≈ ₹26k)** | **≈ $3,300–4,300 (≈ ₹2.8–3.7L)** | **≈ $36,000 (≈ ₹31L)** |
| **Infra per shop** | **≈ ₹26** | **≈ ₹6–7** | **≈ ₹6** |

Per-shop cost stops falling at 500k shops because disaster recovery, observability and the cell overhead grow with scale.

**Variable costs per active online shop per month** (these dominate, and are budgeted separately):

| Item | Cost | Policy |
|---|---|---|
| WhatsApp utility messages (₹0.115 + GST) and SMS (₹0.11–0.25) | ₹30–120 | Push first. WhatsApp only for confirmed, ready and delivered. Buyer-initiated conversations for free replies. Per-shop cap. |
| OTP | ₹2–5 | Kept low by 90-day refresh tokens and staff PINs. |
| AI | ₹1–10 | Quotas, plus a one-off onboarding cost of about ₹50–150 per shop for photo cataloguing. |
| Payment-gateway fees | Pass-through | Phase 2 only. |

**Unit-economics guardrail.** These costs must be covered by the online-order fee: for example 1% of online GMV, so 300 orders × ₹200 ≈ ₹600, or a capped flat fee. The fee is invoiced monthly and collected through UPI AutoPay. The core POS and khata stay free, in line with the freemium market norm.

---

## 12. Top risks and mitigations

| # | Risk | Mitigation |
|---|---|---|
| 1 | **Shops adopt, then churn** (the Dukaan/Bikayi pattern) | Daily-use hook first (billing + khata + reminders). Field-agent onboarding in under 10 minutes. Starter catalog from barcode/photo. D30 retention KPI gates the move to the next district. |
| 2 | **Demand cold start** (a storefront with no buyers) | Launch cluster by cluster for density. WhatsApp-shareable shop links. Assisted ordering by the shop. Village hub pickup (Phase 2). The khata customer becomes an app buyer through a linked identity. No discount-funded demand (ONDC lesson). |
| 3 | **Stale stock leads to failed orders and lost trust** | Shop-accept step with substitution. A freshness signal in ranking. Auto-cancel SLA with the next-nearest shop offered. Acceptance rate shown and used in ranking. |
| 4 | **Messaging and AI cost blowout** | Gateways with per-shop budgets, kill switches and a cost dashboard. Push first. Free service windows. Pre-recorded TTS. Alerts at 80% of budget. |
| 5 | **Cross-tenant data leak** | App-layer scoping + Postgres RLS FORCE + non-owner role + public projection + mandatory cross-tenant tests in CI. |
| 6 | **Offline sync defects** (double bills, lost bills, stock drift) | UUIDv7 idempotency keys, append-only facts, per-device invoice series, server recomputation with variance flags, sync-health telemetry per device, a chaos test suite (offline, replay, duplicate). |
| 7 | **Regulatory change or misstep** (e-pharmacy, TCS, PA rules, FSSAI, DPDP May 2027) | Category gating engine. Direct-to-shop payments in the MVP. Legal and CA sign-off at each phase gate. Consent and rights built in Module 0. Compliance re-check list per release. |
| 8 | **Payment fraud** (fake UPI screenshots, COD abuse) | No "paid" state from buyer claims. Shop or PSP confirmation only. COD limits for new buyers. Order-bound reviews only. |
| 9 | **Low-end device or network performance** | CI-enforced budgets, a real-device lab, data-saver mode, system fonts, no maps by default, a lazy-loaded scanner. |
| 10 | **Push unreliability on Xiaomi, Vivo and Oppo** | Escalation ladder (push, WhatsApp, SMS/IVR). Battery-optimisation walkthrough at onboarding. In-app sound alert while the app is open. |
| 11 | **Vendor price volatility** (maps, WhatsApp, AI, UPI MDR) | Provider interfaces, a multi-vendor fallback per capability, static maps and pin-based design, quarterly price review. |
| 12 | **Small team over-reaching** | One monolith, one database, one module at a time through the SDLC gates. Buy rather than build OTP, messaging and AI. Explicit "not in MVP" list: rider app, PA payments, ONDC, ML, Rx online. |
| 13 | **Competitive move by JioMart Partner or Khatabook adding a buyer side** | Position on the shop's own identity and udhaar-on-order, which neither offers. Stay asset-light to outlast funded competitors. ONDC and GBP as extra distribution. |

---

## 13. Existing code: KEEP / ADAPT / REMOVE

**Repository plan**
- Create a new pnpm monorepo (`apps/api`, `apps/dukaan`, `apps/bazaar`, `apps/ops`, `packages/{contracts,domain,ui,i18n,offline}`, `infra/`).
- Move the current code to `legacy/` as a read-only reference. Port module by module, then delete `legacy/` once the pharmacy vertical is ported.
- Start a fresh Prisma schema and one baseline migration that enables PostGIS, pg_trgm and RLS.
- **Before `git init`:** delete `backend/.env`, `frontend/.env`, the demo credentials in `.env.example`, `coverage/` and `tsbuildinfo`.

| Verdict | Items | Notes |
|---|---|---|
| **KEEP** | `backend/src/app.ts` buildApp factory, `server.ts` graceful shutdown, `config/env.ts` zod env; `shared/errors.ts` + `plugins/error-handler.ts` (adding a stable `code` for i18n); `shared/validation.ts`; health/readiness module; log redaction; backend test harness (Proxy Prisma mock, `app.inject`, `authHeader` gaining shopId); tooling (strict TS, eslint, prettier, editorconfig); frontend `api-client.ts`, `query-keys.ts` (shopId as the first segment), `cn()`, INR formatter; shadcn/Radix UI kit (re-tuned for rural mobile); frontend test patterns (server-only alias, fetch stub) | Move into the new monorepo largely unchanged. |
| **ADAPT (port logic, new shape)** | `lib/prisma.ts` → `withShop` + RLS + read-replica option; auth plugin and JWT → OTP, refresh rotation, `tokenVersion`, audiences; `authz.ts` → shop-scoped permissions; `audit.ts` → transactional + outbox; `dates.ts` → shop timezone + Indian FY; route registry → `/shop/:shopId/*`, `/buyer/*`, `/public/*`, `/ops/*`; users → shop membership; inventory → catalog + inventory (paginated, barcode, master catalog); purchases → real purchase header and lines; suppliers (scoped); **sales** → keep FEFO and the single-transaction write, fix server pricing, discount and credit limits, the oversell guard, idempotency and GST lines; **customers** → khata ledger maths (running balance, bill-wise recovery, aging), fixing N+1 with SQL aggregates or the cached balance; shifts (optional), held bills (mostly on the device), day close (per shop + timezone + channel split); returns (rewrite, keeping only the transactional restock idea); alerts → scheduled job + notifications; prescriptions → pharmacy vertical with real storage; POS UI (CartItem, PaymentPanel, HeldBills, Shift modals, SaleSuccess) → Dukaan feature folder, offline, with UPI QR and voice search; Customers page → split, mobile-first, localized; Stock pages → "add from master catalog" flow; print.ts → shop-profile receipt, 58/80 mm, ESC/POS, UPI QR, FSSAI/GSTIN; whatsapp.ts → khata reminders; hooks → shop-aware, persisted; app shell → mobile bottom tabs, i18n, shop switcher, PWA; theming consolidated into the Tailwind v4 CSS theme; next.config → env-driven, security headers; backend tests rewritten with each module plus Testcontainers integration tests | Port only when that module's turn comes in the build order. Fix the audit's bugs (a)–(i) during the port, never copy them. |
| **ADAPT, narrowed (deviates from the audit)** | BFF `withAuth`/`backendRequest`/envelope: **kept only inside Bazaar's server-side data fetching**. The Dukaan SPA and Ops call the API directly with tokens. | Offline SPAs and future native shells cannot depend on a Next.js proxy hop. |
| **REMOVE** | Old migrations; `seed.ts`, `seed-demo.ts`, `addUser.js`, `addStock.js` (replaced by multi-shop geo fixtures across village, T3 and T1); dashboard and reports services (wrong maths; kept only as a spec list); payments, expenses, settings and prescriptions stub routes; the 9 ModulePageTemplate placeholder pages; pharmacy landing and non-functional signup pages; `frontend/src/lib/permissions.ts` + discount-approve route (client-only RBAC); **the 37 hand-written BFF proxy routes and in-memory BFF services/paginate** (logic moves to the backend); **NextAuth credentials setup** (replaced by backend-owned OTP auth: the audit said ADAPT, but I decided to drop it because of the beta dependency and the offline/mobile needs); 6 unused npm dependencies (uploadthing ×2, @react-pdf/renderer, @zxing/library, react-barcode, numeral); recharts on shop screens (too heavy for low-end phones; use simple CSS bars); `tailwind.config.ts` (dead v3 config); committed `.env` files, coverage and tsbuildinfo; the pharmacy README (rewritten) | Delete during M0. Business logic worth keeping from these files is already captured in the ADAPT row. |

---

### Decisions needed from the client at this gate
1. Approve the modular-monolith + Postgres-first stack and the Dukaan (Vite PWA) / Bazaar (Next.js PWA) split.
2. Choose the pilot district cluster (one village belt + its tehsil town) and the one Tier-1 neighbourhood.
3. Choose the launch languages: Hindi + Hinglish + English + **one** regional language (which one?).
4. Confirm the MVP payment model: direct UPI to the shop, COD and udhaar only; PA split payments in Phase 2.
5. Provide the AWS (Mumbai) and Cloudflare accounts, a WhatsApp Business (BSP) account, an SMS DLT entity registration, and a legal/CA engagement for the launch artefacts.
6. Approve M0 (Foundation) as the first module to start, after cleaning up the existing code.

Existing code referenced: `c:\Users\pmsexe.viraj\Downloads\mms\mms` (backend and frontend as audited). No files were changed in this step.
