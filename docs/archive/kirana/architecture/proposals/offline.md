> Architecture proposal (offline angle). Input to the CTO review in ../architecture.md; NOT the final decision.

# MMS Re-scope: Architecture Proposal (Bharat-first, offline-first)

**Role:** Solution Architect | **Date:** 19 Dec 2026 | **Status:** Draft for the Phase 3 (Architecture & Design) gate
**Design stance:** We design for a village kirana owner on a ₹9k Android phone with 3 GB RAM, a weak 2G/3G signal in the evening and Hindi voice notes. Tier-1 and Tier-2 users get the same system with a larger radius setting and faster networks. Rural-first does not hold back urban users, but urban-first would shut out villages.
**Labels:** **ESTIMATE** marks my own calculation. **UNVERIFIED** comes from the research inputs.

---

## 1. Principles

1. **Billing never stops.** The shop app keeps working with no signal. The device runs the shop day to day, and the server holds the final record. Sync is a core feature built in from the start, not added later.
2. **Shop OS first; the marketplace grows out of it.** Billing, stock and khata (credit book) bring the shop in. Every item a shop bills automatically becomes an online listing at no extra effort. This is why Bikayi and Dukaan failed (a storefront nobody visits is worthless) and why ONDC retail stalled (poor catalogue quality).
3. **Built for Bharat users: voice, icons, local language and assisted use.** Every action is an icon plus a local-language label plus optional audio. Text-only screens are not allowed. Every flow also has an assisted path: a field agent onboards the shop, or the shopkeeper orders on a buyer's behalf, or the buyer orders through WhatsApp. Performance limits are checked in CI.
4. **One order core serving every channel.** One order service and one catalog serve the app, web, WhatsApp, assisted orders and, later, IVR and ONDC. Order and fulfilment states follow Beckn from day one, so joining ONDC later means building an adapter, not redesigning.
5. **We hold no assets and no money.** No inventory, no dark stores and no delivery fleet of our own. Payments go straight to the shop's UPI or through an RBI-authorised payment aggregator's split product. We never hold customer funds, which avoids PA licensing and most likely GST TCS (a CA must confirm).
6. **One deployable app with strict module boundaries, isolated by shop and divided by geography.** A modular monolith with enforced boundaries. Postgres row-level security (RLS) acts as a second wall between shops. Geography is the natural way to shard later, because about 99% of queries are local.
7. **Compliance and privacy by design.** A category-rules engine (FSSAI, drugs, GST) decides what may be sold online. DPDP consent, data-subject rights and audit logging are core modules. All data stays in India.
8. **Cost-aware by default.** Every paid call (WhatsApp, SMS, AI, maps, payment gateway) sits behind a provider interface. Each call is metered, has a quota and can be switched off with a flag. Servers are cheap; messaging and payment-gateway fees decide whether the unit economics work (technology research §13).

---

## 2. System context

```
                        ┌──────────────────────── Platform (AWS Mumbai, DR Hyderabad) ───────────────────────┐
 Shopkeeper / Staff ──► │  Dukaan App (Capacitor Android + PWA, offline-first)  ─┐                            │
 Delivery boy (role) ─► │     "Delivery mode" inside Dukaan App                  │                            │
 Dukaan Mitra agent ──► │     "Mitra mode" inside Dukaan App                     ├──► API (Fastify modular    │
 Buyer (T1..village) ─► │  Bazaar App (Next.js PWA, SSR shop pages, TWA later)   │     monolith) + Workers    │
 Buyer w/o app ───────► │  WhatsApp bot  /  shopkeeper "assisted order"          │     (BullMQ)               │
 Feature-phone buyer ─► │  IVR / missed call (Phase 3)                           │          │                 │
 Ops / Support / Legal► │  Ops Console (Next.js, internal, SSO+MFA)             ─┘   Postgres+PostGIS, Redis, │
                        │                                                             S3/CloudFront, Typesense │
                        └─────────────────────────────────────────────────────────────────────────────────────┘
   Integrations: WhatsApp Cloud API · SMS (2 DLT providers) · FCM · UPI intent/QR · PA split (Razorpay Route /
   Cashfree Easy Split / PhonePe) · Maps (MapProvider: Ola/Google/Mappls) + self-hosted MapLibre tiles ·
   Bhashini / AI4Bharat / Sarvam / LLM (via AI gateway) · GSTIN verify (GSP) · LGD + pincode datasets ·
   Later: ONDC (via TSP, then own seller node) · Google Business Profile sync · DigiDukaan B2B · 3PL for T1
```

**Decisions**
- **No separate rider app.** Delivery is done by the shop's own boy, so it becomes a role inside the Dukaan App. The delivery mode shows assigned orders, call buyer, navigate (a free Google Maps intent link), collect cash and delivery OTP. A rider app is only justified if third-party logistics for Tier-1 needs one.
- **Field agents work inside the Dukaan App in Mitra mode, not a separate app.** Agents use the same onboarding screens a shopkeeper would use themselves, plus agent-only steps: geo-tagged shop photo, KYC-lite capture and an agent ID for incentives and audit. One codebase means one set of offline behaviour to test.
- **The buyer web app doubles as the public storefront.** Shop and product pages are server-rendered with link previews, so a shop link shared on WhatsApp opens instantly with no install.

**Key journeys** (each becomes one module's acceptance flow)
1. **Shop onboarding in about 10 minutes:** OTP, then shop name, then GPS pin, then category, then UPI ID, then 50 or more items from the master catalog by barcode or photo.
2. **Offline counter bill:** scan or voice-search, cart, cash/UPI/khata, receipt printed or sent on WhatsApp, then queued for sync.
3. **Buyer order:** location, nearby shops or "who has this item", cart, COD/UPI/khata, shop accepts (in the app, by WhatsApp button, or automatically), then ready or delivered, then rating.
4. **Village hub order (Phase 2):** a villager orders from a town shop and collects it at the village kirana on the town shop's next supply run.
5. **Assisted order:** a buyer phones or sends a voice note, and the shopkeeper creates the order for them against their khata.

---

## 3. Bounded contexts / modules

Rules for every module:
- Each module owns its tables. No module reads another module's tables.
- Modules talk through in-process service interfaces plus **transactional outbox events** consumed by workers.
- Boundaries are enforced in CI with dependency-cruiser.

| # | Context | Responsibilities | Key entities | Build phase |
|---|---|---|---|---|
| 1 | **Identity & Access** | Phone OTP, refresh tokens, devices, staff PIN, platform roles, shop memberships, permission resolution per active shop. The `/me` endpoint returns effective permissions. | user, device, refresh_token, shop_membership | **M1** |
| 2 | **Tenancy & Shop Profile (onboarding/KYC)** | Shop creation wizard, Mitra-assisted onboarding, geo pin, hours, fulfilment modes, UPI ID, tiered KYC (0/1/2), licence documents and expiry, seller info block | business, shop, onboarding_case, kyc_record, licence | **M1** |
| 3 | **Compliance & Category Rules** | Rule set per category (open / needs FSSAI / offline-only / blocked). Decides whether an item can be listed online, enforces the MRP cap, auto-delists items when a licence lapses. | category_rule, regulatory_class | **M2** (with catalog) |
| 4 | **Catalog** | Global master catalog (GTIN, multilingual names, transliterated search terms, HSN/GST, Legal Metrology fields, images), shop listings, local and loose items, barcode and photo quick-add | master_product, category, shop_product | **M2** |
| 5 | **Inventory** | Stock levels, optional lots (batch/expiry per vertical), append-only movements, purchase/stock-in, suppliers, low-stock and expiry jobs | stock_lot, stock_movement, purchase_invoice, supplier | **M3** |
| 6 | **POS / Billing** | Offline billing, GST tax invoice vs bill of supply, invoice series per device and financial year, split payments, returns tied to the original lines, held bills, optional shifts, day close, receipts (58/80 mm, Bluetooth ESC/POS, WhatsApp) | bill, bill_line, bill_payment, invoice_series, return, shift, day_close | **M3** |
| 7 | **Credit Ledger (Khata)** | Per-shop customers, append-only ledger, credit limits, harvest/monthly due dates, partial and bill-wise recovery, aging, reminders (free deep link by default, paid automated on paid tier), statement link to the buyer | shop_customer, ledger_entry, reminder_log | **M4** (the hook; may run in parallel with M3) |
| 8 | **Orders** | Order intake from any channel, Beckn-aligned state machine, accept/reject service levels, auto-accept, reorder of last basket, assisted orders, conversion of a fulfilled order into a bill | order, order_line, order_event | **M5** |
| 9 | **Hyperlocal Discovery & Search** | Nearby shops, "who has this item", serviceability, ranking, stock confidence, public read model, transliterated search | shop_public, listing_public (read models), admin_area, pincode | **M5** |
| 10 | **Payments & Settlements** | UPI intent/QR to the shop's own UPI ID (Phase 1). PA split settlement with webhooks only (Phase 2). Refunds, reconciliation, commission ledger. | payment_intent, webhook_event, settlement, commission_entry | **M5** (direct) / **P2** (PA) |
| 11 | **Fulfilment & Delivery** | Pickup, own delivery, scheduled village run, hub pickup, delivery OTP and proof, cash collection reconciliation; third-party logistics plugin later | delivery_task, village_run, hub_point, handover | **M6** |
| 12 | **Notifications** | Routing engine (push, then WhatsApp utility, then SMS/IVR escalation), templates per language, DLT registration, cost log, voice announcements on device | notification, delivery_attempt, template, message_cost | **M5** (core earlier for OTP) |
| 13 | **Ratings & Trust** | Order-gated ratings, moderation, shop reputation (acceptance rate, preparation time, cancellation rate), verified badge | rating, shop_reputation | **M7** |
| 14 | **Analytics & Reporting** | Daily rollups per shop (sales, margin from actual costs, GST summary/HSN), platform KPIs, exports; warehouse later | daily_shop_rollup, report_job | **M7** |
| 15 | **AI Services (gateway)** | Provider abstraction, metering, quotas, caching, fallbacks. Features: voice search and voice-to-cart, catalog from photo, readouts, reorder suggestions, khata hints. | ai_request_log, ai_quota | **M2+** (on demand) |
| 16 | **Admin / Ops / Grievance** | Shop verification queue, catalog moderation, takedowns, grievance tickets with legal deadline timers, data-subject requests, feature flags, Mitra management and incentives | grievance_ticket, takedown, dsr_request, agent, feature_flag | **M1 (thin), grows** |
| 17 | **Sync** (platform service) | Device registration, command push, change pull, conflict rules, operation log for idempotency, device health telemetry | op_log, row_version sequences | **M1–M3** |
| 18 | **Vertical: Pharmacy** | Drug details, schedule class, H1 register, Schedule X prescriptions kept 2 years, pharmacist on record, substitutes. **Offline only; online medicine sales are switched off.** | pharmacy_product_ext, prescription, h1_register | **P2** |
| 19 | **Integrations** (later) | ONDC adapter (through a technology service provider first), Google Business Profile sync, DigiDukaan/B2B procurement, IVR | adapters | **P3** |

**Build order (one module at a time, each with a working vertical slice):**

| Step | What gets built |
|---|---|
| M0 | Platform skeleton: monorepo, CI, Docker, RLS harness, i18n, design system, sync framework |
| M1 | Identity, tenancy and onboarding |
| M2 | Catalog and category rules |
| M3 | Inventory and POS, offline |
| M4 | Khata |
| M5 | Discovery, orders, direct payments and notifications. **The marketplace goes live here.** |
| M6 | Fulfilment and village runs |
| M7 | Ratings and analytics |
| P2 | PA split payments, pharmacy vertical, WhatsApp bot, bill OCR |
| P3 | ONDC, IVR, procurement, ML |

---

## 4. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Repo | **pnpm + Turborepo monorepo**: `apps/api`, `apps/worker`, `apps/dukaan`, `apps/bazaar`, `apps/console`; `packages/contracts` (zod), `i18n`, `ui`, `sync-core`, `money`, `geo` | One set of contracts shared by server and clients. This ends the zod schema drift the audit found. |
| Shop app | **React + Vite SPA, Dexie (IndexedDB), TanStack Query/Router, Workbox**, shipped as an **installable PWA and a Capacitor Android app (under 10 MB)** | An SPA with no server-rendering dependency is the simplest way to run offline. Capacitor gives what a PWA cannot do reliably: Bluetooth ESC/POS printing, ML Kit barcode scanning, reliable FCM and foreground order alerts, auto-reading OTP SMS, and **storage the browser cannot evict**. A PWA's IndexedDB can be cleared when a low-storage phone fills up, which would lose khata data. It is one codebase, not a native rewrite. React Native/Flutter were rejected: two UI stacks, larger APKs, no web reuse. |
| Buyer app | **Next.js 16 (App Router, React Server Components) PWA**, TWA (Trusted Web Activity) wrapper for the Play Store later | Needs SEO and link previews for shop pages shared on WhatsApp. Server components keep client JavaScript within the 170 KB limit. Reuses the existing Next.js skills. |
| Ops console | **Next.js + existing shadcn kit**, desktop-first, internal only | The existing BFF pattern (withAuth/backendRequest) fits a server-rendered internal tool. |
| Design system | **shadcn/Radix tuned for rural phones**: 48dp touch targets, larger type, high-contrast outdoor theme, icon+label+audio component, **system Noto fonts (no web-font download)** | Accessible primitives we already have. Indic fonts ship with Android, which saves 100 KB or more per script. |
| i18n | Compiled ICU message catalogs, one lazy-loaded bundle per language (about 20 KB); backend returns **stable error codes**, not English text | Hindi, Hinglish, English and 1–2 regional languages at the pilot; the structure is built for 22. |
| Backend | **Fastify 5 + TypeScript modular monolith**, plus a separate **worker** process from the same codebase | Kept from the existing code. A small team should not run microservices. Module boundaries let us split out a service later (search indexer, AI gateway) when load proves it is needed. |
| ORM / DB | **Prisma 7 on PostgreSQL 16+** (RDS Multi-AZ). Geo and hot paths use `$queryRaw` in repository modules. | Kept from the existing code. Prisma maps PostGIS columns as `Unsupported`, so geo queries go through raw SQL in a small repository. |
| Money / IDs | **Integer paise** (bigint for aggregates); **UUIDv7 generated on the client** | Paise are exact and safe in JavaScript, and offline devices need no decimal library. UUIDv7 lets an offline device create rows with no ID collisions while keeping them roughly time-ordered for indexing. |
| Tenancy | Shared schema, `shop_id` on every shop table, **RLS with FORCE**, a non-owner DB role, `set_config('app.shop_id', $1, true)` inside each transaction | This is the only tenancy model that works across 500k shops. Schema-per-tenant does not scale that far. The transaction-local setting stays safe with PgBouncer in transaction mode. |
| Geo | **PostGIS `geography(Point,4326)` + GiST + KNN**; **H3 (res 7 and res 9) stored as bigint** for cache keys and analytics; LGD (Local Government Directory) admin hierarchy and pincode centroids | PostGIS gives exact distance and serviceability checks. H3 gives cheap cacheable prefilters (technology research §4). |
| Maps | **MapLibre + a self-hosted Protomaps India extract (PMTiles on CloudFront)** for the pin-drop map; **static map images** in buyer views; a `MapProvider` interface for reverse geocoding and autocomplete (Ola, Google or Mappls) | Tiles cost only CDN time, with no per-request vendor fee and no exposure to Ola's price changes. Distance comes from PostGIS, so no routing API is needed. |
| Search | **MVP: Postgres `pg_trgm` + `tsvector` on transliterated name columns** (IndicXlit run at index time). **District/state stage: Typesense cluster** fed from the outbox. | Neither engine transliterates on its own, so we do it ourselves. Typesense over Meilisearch: built-in geo sorting, open-source HA clustering, in-memory speed. Re-test relevance on our own Hindi/Hinglish queries before switching. |
| Cache / queue | **Redis (ElastiCache/Valkey) + BullMQ** | OTP state, rate limits, H3 cell cache, job queues (alerts, reminders, notifications, indexing, rollups). |
| Storage | **S3 ap-south-1 + CloudFront**, image pipeline with sharp: WebP/AVIF thumbnails at 96 px (about 6 KB) and 320 px (30 KB or less), immutable URLs | Master-catalog images are shared across shops, so the CDN hit rate is very high. |
| Auth | **Our own OTP service** (WhatsApp authentication template first, SMS after 30 s, Android SMS auto-read). **15-minute access JWT** with an audience per app; **rotating refresh tokens** bound to the device, with reuse detection; `token_version` for instant revocation; **4-digit staff PIN** for switching users on a shared device; ops console uses SSO + WebAuthn/TOTP | NextAuth credentials does not fit offline apps or phone-first users. A self-built OTP service avoids per-user fees from an auth vendor. |
| Payments | UPI intent and dynamic QR to the **shop's own UPI ID** (MVP); **Razorpay Route / Cashfree Easy Split / PhonePe split** behind a `PaymentProvider` interface (P2); **no UPI collect requests** | Never hold funds. Collect requests are being phased out (technology research §8). |
| Messaging | **Meta WhatsApp Cloud API directly** (a BSP as fallback), **two DLT SMS providers**, FCM | Going direct avoids BSP markup. Two SMS providers mean one outage cannot block OTPs. |
| AI | **AI gateway module**: Bhashini or Sarvam for speech recognition at first, self-hosted AI4Bharat IndicConformer/IndicXlit later; a small multimodal LLM for structured extraction | See §9. |
| Hosting | **AWS ap-south-1 (Mumbai) primary, ap-south-2 (Hyderabad) for DR**. **ECS Fargate** for API and workers. **Terraform** for infrastructure. | Meets RBI payment-data localisation and DPDP. ECS needs less operations work than Kubernetes; move to EKS only at the cell stage if it is needed. |
| CI/CD | **GitHub Actions**: lint, typecheck, unit tests (existing Prisma-mock harness), **integration tests on Testcontainers PostGIS** (tenant isolation, oversell, geo), Playwright on a mobile viewport with 2G/3G throttling and offline mode, **Lighthouse CI budget gate**, bundle-size gate, dependency audit; blue/green deploys on ECS; staged APK rollout | Performance limits and tenant isolation are checked mechanically on every PR, not left to manual review. |
| Observability | **OpenTelemetry → self-hosted Grafana stack (Prometheus/Loki/Tempo) in Mumbai**; CloudWatch for infrastructure; client telemetry (web-vitals, **sync lag, outbox depth, failed operations, app version**) sent to our own endpoint; error tracking with PII scrubbing (self-hosted GlitchTip/Sentry) | Logs contain personal data, and CERT-In requires 180-day logs kept in India. Field health of offline devices is a key metric. |

---

## 5. Core data model

### 5.1 Tenancy model
- **Global (no shop_id):** `user`, `device`, `master_product`, `category`, `category_rule`, `admin_area`, `pincode`, buyer `address`.
- **Shop-scoped (shop_id + RLS):** everything a shop owns, including catalog listings, stock, bills, khata, staff and settings.
- **Shared by two parties:** `order`. Its policy is `shop_id = app.shop_id OR buyer_user_id = app.user_id`.
- **Public read models:** `shop_public` and `listing_public` carry **no personal data**. They are kept current through the outbox, read through an `app_public` DB role on read replicas (later Typesense), and have no RLS. This puts buyer discovery traffic on a separate path from tenant personal data.
- **Optional `business` above `shop`** covers Tier-1 owners with several outlets. Rollups run through membership; the tenant key stays `shop_id`.

```sql
ALTER TABLE shop_product ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_product FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON shop_product
  USING (shop_id = current_setting('app.shop_id', true)::uuid)
  WITH CHECK (shop_id = current_setting('app.shop_id', true)::uuid);
-- App code: withShop(shopId, tx => ...) = prisma.$transaction(async tx => {
--   await tx.$executeRaw`SELECT set_config('app.shop_id', ${shopId}, true)`; return fn(tx); })
```

The application layer also scopes every repository call by shopId. RLS is the second layer, so missing a `where` clause cannot leak data.

### 5.2 Entities (key fields only)

**Identity**
- `user`: phone_e164 (unique), name, preferred_lang, platform_roles[], status, token_version
- `device`: user_id, shop_id, platform, push_token, app_version, last_sync_at
- `shop_membership`: (user_id, shop_id) unique, role OWNER/MANAGER/STAFF/DELIVERY, pin_hash, status
- `consent_record`: user_id, purpose, notice_version, lang, channel, granted_at, withdrawn_at

**Shop**
- `shop`: business_id?, name_i18n, slug, verticals[], status, kyc_tier (0/1/2), gst_status (REGISTERED/ENROLLED/UNREGISTERED), gstin or enrolment_id, fssai_no and expiry, drug_licence, timezone (Asia/Kolkata), default_lang, upi_vpa, online_enabled
- Location fields on `shop`: **location geography(Point)**, h3_r7, h3_r9, lgd_village_code, pincode, **area_tier (VILLAGE/T3/T2/T1)**
- Service fields on `shop`: pickup_radius_m, delivery_radius_m, **service_polygon geography(Polygon)?**, hours jsonb, auto_accept

**Geo reference**
- `admin_area`: LGD code, level (state/district/sub-district/village/town), parent, name_i18n, centroid, boundary?, tier
- `pincode`: centroid
- `cluster`: rollout unit, a set of admin_areas

**Catalog**
- `category`: tree, name_i18n, rule_id
- `master_product`: gtin, name_i18n, **search_terms** (Devanagari + Roman + synonyms), brand, pack_qty and unit, hsn, gst_rate_bp, mrp_ref, Legal Metrology declarations jsonb, country_of_origin, images, **regulatory_class** (GENERAL/FSSAI_FOOD/OTC/RX_H/RX_H1/SCHEDULE_X/NARCOTIC)
- `shop_product`: shop_id, master_product_id? (null for local items), local_name, price_paise, mrp_paise (**check: price ≤ MRP**), unit, is_loose, track_lots, stock_qty_milli (denormalised), reorder_level, **listed_online**, availability_override, row_version
- `pharmacy_product_ext` (vertical): generic_name, schedule, units_per_pack

**Inventory**
- `stock_lot`: shop_id, shop_product_id, batch_no?, expiry?, qty_left_milli, unit_cost_paise
- `stock_movement` (append-only): shop_id, shop_product_id, lot_id?, type (IN/OUT/ADJUST/RETURN/ORDER), ref_type, ref_id, qty_delta_milli, unit_cost_paise, device_id, op_id, user_id FK
- `purchase_invoice` + lines, `supplier` (shop-scoped)

**POS**
- `invoice_series`: shop_id, device_id, prefix, fy, next_no. Example number `A1/26-27/000123`. GST allows several series that are each unique and consecutive within a financial year, so **each device gets its own series and offline invoice numbers never collide**.
- `bill`: shop_id, series_id + number, doc_type (TAX_INVOICE/BILL_OF_SUPPLY), channel (POS/ONLINE/ASSISTED), shop_customer_id?, order_id?, subtotal, tax_total, cgst/sgst/igst, discount, total, device_time, server_time, op_id (unique)
- `bill_line`: price snapshot, hsn, gst_rate, tax amounts, lot allocations
- `bill_payment`: mode CASH/UPI_DIRECT/KHATA/PA/CARD, amount, reference, **confirmation_source** (SHOPKEEPER/PSP_WEBHOOK)
- `return` + `return_line`: FK to bill_line; quantity at most sold minus already returned
- `shift` (optional), `day_close` (unique on shop_id + date)

**Khata**
- `shop_customer`: shop_id, user_id? (links to a buyer account), name, phone, credit_limit_paise, due_policy (MONTHLY/HARVEST/CUSTOM), opening_balance, **balance_paise (projection)**
- `ledger_entry` (append-only): type DEBIT/CREDIT/ADJUST, amount, bill_id?, due_date?, op_id
- `reminder_log`

**Orders**
- `order`: shop_id, buyer_user_id or shop_customer_id (assisted), channel (APP/WEB/WHATSAPP/ASSISTED/IVR/ONDC), state, fulfilment_type (PICKUP/DELIVERY/VILLAGE_RUN/HUB_PICKUP), slot, address snapshot with precise point (purged N days after completion), payment_mode (COD/UPI_DIRECT/KHATA/PA), totals, bill_id
- `order_line` (snapshot), `order_event` (state, actor, timestamp)
- States are Beckn-aligned: `CREATED → ACCEPTED → IN_PROGRESS → READY | OUT_FOR_DELIVERY → COMPLETED`, plus `REJECTED / CANCELLED`

**Payments**
- `payment_intent`: provider, status set **only from a webhook**
- `webhook_event`: idempotent
- `settlement`, `refund`, `commission_entry`

**Fulfilment**
- `delivery_task`: assignee membership, OTP proof, cash collected
- `village_run`: villages (LGD), weekdays, cut-off time
- `hub_point`: shop acting as a pickup point
- `handover`

**Trust & compliance**
- `rating` (unique per order), `shop_reputation`, `grievance_ticket` (timers), `takedown`, `dsr_request`, `licence_document`
- `audit_log`: append-only with a hash chain, partitioned by month

**Platform**
- `outbox_event`, `op_log` (unique op_id → result), `feature_flag`, `ai_usage`, `message_cost`

### 5.3 Scale hygiene
- Every shop-scoped index leads with `shop_id`.
- `stock_movement`, `ledger_entry`, `bill`, `order` and `audit_log` are **partitioned by month** (pg_partman) from the district stage.
- Timestamps are `timestamptz`. The shop day and financial year are always computed in the **shop's timezone**, which fixes audit bug (h).

---

## 6. Hyperlocal discovery & serviceability

### 6.1 Locating the buyer, in fallback order
1. **GPS**, accepted if accuracy is 500 m or better.
2. **Village picker:** pincode, then the LGD village or ward list, then its centroid.
3. **Last-used location.**

The buyer profile stores location only as **H3 res 8 (coarse, about 0.7 km²)**, as DPDP data minimisation requires. A precise pin is stored only on an order's delivery snapshot and is purged after the retention period.

### 6.2 How a shop declares where it serves
Serviceability is true if **any** of these modes covers the buyer:

| Mode | Default (by `area_tier`) | Check |
|---|---|---|
| Pickup | T1 3 km · T2/T3 8 km · Village 25 km | `ST_DWithin(shop.location, buyer, pickup_radius_m)` |
| Own delivery | T1 2 km · T2/T3 4 km · Village 8 km | radius, or `ST_Covers(service_polygon, buyer)` if a polygon is drawn |
| Village run | List of LGD villages + weekdays + cut-off | buyer's village ∈ list |
| Hub pickup (P2) | Town shop → partner village kirana | buyer's village has an active hub_point linked to the shop |

These defaults are product decisions, consistent with the market and technology research ranges, and each shop can change them.

### 6.3 Query path
```sql
-- 1) candidate cells: H3 k-ring around buyer at res 7 (cached in Redis: "cell -> shop ids", TTL 5 min)
-- 2) exact filter + KNN on read replica (index-friendly: fixed max search radius, per-shop radius as post-filter)
SELECT s.id, ST_Distance(s.location, :pt) AS d
FROM shop_public s
WHERE s.online_enabled
  AND ST_DWithin(s.location, :pt, :max_search_m)
  AND ( ST_Distance(s.location, :pt) <= GREATEST(s.pickup_radius_m, s.delivery_radius_m)
        OR (s.service_polygon IS NOT NULL AND ST_Covers(s.service_polygon, :pt))
        OR :buyer_lgd = ANY(s.run_villages) )
ORDER BY s.location <-> :pt
LIMIT 50;
```

### 6.4 Adaptive radius
- `max_search_m` steps through 2 km, 5 km, 10 km, then 25 km until at least 5 serviceable shops are found or the cap is reached.
- The starting step comes from the buyer's area tier: T1 starts at 2 km and a village starts at 10 km.
- In villages the results come in two groups, each its own UI section:
  - **"Gaon ki dukaan":** shops in the buyer's own village.
  - **"Shahar se mangao":** town shops serving the village by village run or pickup.

### 6.5 Item-first search ("who has Parle-G near me")
1. Find master_product IDs by transliterated search.
2. Join to `listing_public` restricted to the candidate shops.
3. Rank and group by shop.

Local items with no master ID match on text within the candidate shops only.

### 6.6 Ranking
`score = w1·proximity + w2·stock_confidence + w3·open_now + w4·reliability (acceptance %, prep time) + w5·rating (Bayesian) + w6·fulfilment_fit (delivery/pickup preference)`

The weights are configurable per tier. Sponsored slots, when added, are **labelled** to comply with the dark-patterns rules.

### 6.7 Stock confidence, critical for shops that are often offline
- **Live:** stock synced under 15 minutes ago and quantity above the buffer. Shown as "In stock".
- **Recent:** synced in the last 24 hours. Shown as "Likely available".
- **Stale:** older than 24 hours, or the shop has never tracked stock. Shown as "Shop will confirm".
- A configurable safety buffer (for example, hide at 1 or fewer units) cuts down rejected orders.
- Shops get a **heartbeat** from their last sync. A shop with no heartbeat for 2 hours is shown as "may respond slowly". A shop with no heartbeat for 24 hours **drops out of delivery results** but stays in pickup and browse.

### 6.8 ETA without a routing API
Straight-line distance × a road factor (1.3 in T1, 1.5 rural; tune with delivery data) plus the shop's measured prep time. This costs nothing per request.

### 6.9 Features for fast selling
- Auto-accept for connected shops.
- One-tap reorder of the last basket.
- Accept or reject by **WhatsApp interactive button**, which works on 2G with the app closed.
- Voice announcement of new orders on the shop phone.
- The shop link and catalog as a WhatsApp share.
- **Pre-order before the trip**, for farmers like the Baldev persona.
- Automatic escalation if an order is not accepted within N minutes (§10 of the technology research).

### 6.10 Scale behaviour
Discovery never touches tenant tables. It reads public read models on replicas, behind an H3 cell cache. At state scale it moves to Typesense geo-search, and Postgres remains the source of truth.

---

## 7. Offline / low-bandwidth strategy

### 7.1 Data on the device (Dukaan App)
- Dexie stores:

  | Store | Contents |
  |---|---|
  | `catalog` | The shop's listings plus the master-catalog subset they use |
  | `stock` | Stock levels |
  | `customers` | Khata customers with balances |
  | `ledger_recent` | Recent ledger entries |
  | `bills_recent` | 90 days of bills |
  | `outbox` | Queued commands |
  | `sync_meta` | Sync cursors and state |
  | `assets` | Voice phrase pack, logo |

- Storage budget: **under 50 MB for a 600-SKU shop** (ESTIMATE).
- Thumbnails are cached on demand only.
- Older history is fetched online on request.
- In the PWA build, `navigator.storage.persist()` is requested. **The Capacitor build is recommended for shops that run khata**, because its storage is not evicted.
- An **encrypted daily local backup export** goes to the device's file system. It lets a shop recover if the phone is reset before a sync.

### 7.2 Sync protocol
Command-based push, state-based pull.

- **Push:** `POST /sync/push {deviceId, ops:[{opId(uuidv7), type, payload, deviceTime, hlc}]}`
  - Ops are applied **in order, each in its own transaction, idempotently** (unique `op_log.op_id`).
  - Each op returns `applied | rejected(code) | transformed(newData)`.
  - Op types are domain commands, not raw row writes: `CreateBill`, `RecordPayment`, `AddLedgerEntry`, `UpsertProductFields`, `AdjustStockDelta`, `CreateCustomer`.
- **Pull:** `GET /sync/pull?cursor=<row_version>&tables=...`
  - Every syncable table has `row_version bigint` from one global sequence and `deleted_at` tombstones.
  - Pull returns changed rows per shop, paginated in pages of 500 or fewer, as brotli-compressed JSON.
- **Triggers:** app start, regaining network, after every 10 queued operations, an FCM data nudge, and every 5 minutes while online. Retries use exponential backoff with jitter. Requests time out after 30 seconds, tuned for 2G.
- **Clock handling:**
  - Hybrid logical clocks are used for last-write-wins edits.
  - The server records both `device_time` and `server_time`.
  - Clock skew over 10 minutes is flagged.
  - Business-day assignment uses device time, because the bill happened at the counter.

### 7.3 Conflict rules

| Data | Rule | Why |
|---|---|---|
| Bill created offline | **Always accept**; deduct stock even if it goes **negative**; create a `stock_discrepancy` task | The goods have already left the shop. Rejecting the bill would corrupt the books. |
| Invoice number | Per-device series, so there is no conflict | GST allows multiple series |
| Khata ledger entries | Append-only and commutative; balance = sum; duplicates prevented by opId | Like a CRDT: no merge needed |
| Recovery larger than the amount due | Accept as an advance (negative balance), flagged | The cash has really been received |
| Credit limit breach offline | Allowed with a warning on the device and flagged to the owner on sync | Do not block a sale over a missing network |
| Product price, name or listing | **Last write wins per field** (hybrid logical clock); owner role wins ties; price history kept | Low contention; editors can be audited |
| Stock count | Device sends a **delta** (counted minus what the device believed), not an absolute value | Concurrent sales on other devices stay correct |
| New customer with the same phone on 2 devices | Server merges on (shop_id, phone); returns an ID remap op | A common case at a multi-device counter |
| Online order accept/reject, settings, staff, KYC | **Server-authoritative; requires network**. Fallback: WhatsApp button or SMS | These have effects outside the device |
| Online-sale stock deduction | Server-side conditional update (`qty_left >= take`) or `SELECT … FOR UPDATE` | Fixes audit bug (b); only the server path can be made race-free |

### 7.4 Server-side trust while offline
- The server **re-prices every op** from `shop_product` and role discount limits.
- A difference from the client's figure within a tolerance is accepted and logged, because a price may have changed during the offline window. A larger difference is flagged.
- Discount limits are enforced by the server and validated again at sync time. This fixes audit bug (a).

### 7.5 Network efficiency
- **Delta sync only.**
- ETag/304 on catalog pulls.
- Field projection on list endpoints.
- Batch endpoints, so one round trip carries many operations.
- No GraphQL. No polling: FCM sends a nudge and the app pulls.
- **Typical response 20 KB or less.**
- HTTP/3 through CloudFront for the static assets and API edge.

### 7.6 Images
- Lists are text-first.
- Thumbnails are about 6 KB, using immutable master-catalog URLs shared across shops, so the CDN and device cache hit rate is high.
- **Data-saver mode turns on automatically** when `effectiveType` is 2g or slow-2g, and hides images until tapped.

### 7.7 Performance limits (checked in CI)

| App | Limit |
|---|---|
| Buyer | Initial JavaScript 170 KB gzipped or less per route; total first load 500 KB or less; time to interactive 5 s or less on a 4 GB phone on slow 4G |
| Dukaan App | Shell under 250 KB, precached once; cold start under 3 s on a 3 GB device |

Heavy charting libraries are kept off mobile routes. Long lists are virtualised.

### 7.8 Buyer side
- The cart persists locally.
- An order submitted offline is queued and the buyer sees "will be sent when online".
- An SMS fallback confirms orders for buyers without push.
- The last-viewed shop catalogs are cached for offline browsing.

### 7.9 Voice prompts work offline
Pre-recorded **phrase packs per language** (about 200 KB) plus **number concatenation on the device** produce announcements like "Naya order aaya ₹240" or "₹500 payment mila" at zero cost and with no network.

### 7.10 Low connectivity is a channel, not only a failure mode
WhatsApp orders, orders the shopkeeper enters for a buyer, village runs, and later IVR all enter the same Orders service.

---

## 8. Security, privacy & compliance design

### 8.1 Platform security controls
- **Tenant isolation:** repository scoping plus RLS (FORCE, non-owner role). **A mandatory cross-tenant test suite** checks that a shop A token gets 404 on shop B's resources, for every route.
- **Authentication hardening:**
  - OTP rate limits: 3 per 15 minutes and 10 per day per phone, plus limits per IP and device. Lockout after failures.
  - No role is accepted from the client (fixes audit bug g).
  - Refresh tokens rotate, with reuse detection.
  - `token_version` revokes deactivated users immediately.
  - Device binding, and a remote device wipe flag.
- **API protection:** @fastify/helmet, CORS allowlist, rate limits, request-ID propagation, input validation with zod everywhere, an idempotency key on every mutation.
- **Business integrity:**
  - Pricing, discounts, credit limits, stock and returns are validated **only on the server**. This fixes audit bugs (a), (b) and (c).
  - "Paid" is shown only from a PSP webhook or explicit shopkeeper confirmation. **Screenshots are never proof.**
- **Data protection:**
  - KMS encryption at rest.
  - Phone numbers stored with a hashed lookup index; khata notes and voice clips encrypted per field.
  - Secrets in AWS Secrets Manager.
  - No card data, no full Aadhaar.
  - The existing `.env` files and demo credentials are purged before the repo is created.
- **Audit:** append-only `audit_log` with a hash chain, written **in the same transaction** as money and stock events. This fixes the audit helper's fire-and-forget gap.
- **Ops console:** SSO + WebAuthn, least-privilege roles, every view of personal data logged, break-glass access with approval.

### 8.2 Compliance mapping

| Requirement (from the legal research) | Design control | Module |
|---|---|---|
| **DPDP** notice and consent (Rule 3), from about May 2027 | Versioned multilingual notices; `consent_record` per purpose; withdrawing is one tap, as easy as granting | Identity |
| DPDP fiduciary vs processor | Platform is fiduciary for buyer accounts, location and orders. **The shop is fiduciary for its khata; we are processor** (processor clauses in the seller agreement). Khata data never leaves the shop's RLS scope and is **never used across shops**. | Tenancy, Khata |
| DPDP location minimisation | Coarse H3 location on profiles; precise pin only on order snapshots, purged after the retention period; no GPS trails | Discovery, Orders |
| DPDP breach (72-hour report), logs kept 1 year | Breach runbook and report template; logs and audit kept 1 year or more in India | Ops |
| DPDP rights and erasure | Rights centre (access, correct, erase, export); `dsr_request` workflow; erasure job (bills and ledgers keep legally required records with personal fields pseudonymised) | Admin |
| DPDP children | Age declaration at signup; no profiling, targeted marketing or recommendations for minors | Identity, AI |
| **IT Rules 2021** grievance (24 h / 15 days / 72 h for removals) | Grievance officer shown in the app; `grievance_ticket` with legal deadline timers; report-listing and takedown workflow | Admin |
| **CERT-In** (6-hour reporting, 180-day logs in India) | NTP-synced logs; incident pager path; log retention 180 days or more in ap-south-1 | Observability |
| **Consumer Protection E-Commerce Rules 2020** | Mandatory **seller info block** on every shop page (name, address, contact, grievance contact, GSTIN/enrolment, FSSAI, drug licence); seller accuracy undertaking at onboarding; complaints acknowledged in 48 h and resolved in 1 month | Shop Profile, Admin |
| **Dark Patterns 2023** | Full price including delivery and packing shown before confirming; no fake scarcity or timers; no pre-ticked add-ons; "Sponsored" labels; a dark-pattern checklist in the UI review gate | Orders, Discovery |
| **GST** | Seller gst_status; tax invoice vs bill of supply; per-device consecutive series per financial year; HSN/GST on lines; GSTR-1 HSN summary report. **MVP payments are direct to the shop, so we most likely do not collect TCS under s.52 (a CA must confirm).** We register for GST and file GSTR-8 before PA split goes live. Restaurant food is excluded (s.9(5)). | POS, Payments |
| **FSSAI** | Packaged food is listed online only with a valid FSSAI number and expiry; auto-delist on expiry; FSSAI number printed on invoices. Offline POS is never gated. | Category Rules |
| **Drugs & Cosmetics** | Pharmacy is **offline SaaS only** (batch and expiry, H1 register, Schedule X prescriptions kept 2 years, pharmacist on record). Online medicines are behind a feature flag set to OFF. Schedule X and narcotics are **permanently blocked** online. OTC wellness is allowed. | Pharmacy vertical, Category Rules |
| **Legal Metrology** | Declarations stored on master_product and shown on listings; database constraint price ≤ MRP; country-of-origin filter (Rule 6(10A)); loose items sold by weight | Catalog |
| **RBI PA / localisation** | We never hold funds (direct UPI or an authorised PA's split product); COD kept outside PA escrow; all payment data in India; webhook-only confirmation | Payments, Hosting |
| **RBI Digital Lending** (future) | Udhaar hints stay private to each shop; any lender tie-up waits for legal review | AI, Khata |
| Seller KYC tiers | Tier 0: OTP, photo, geo pin (POS only). Tier 1: PAN + penny-drop through the PA + GST status (online selling). Tier 2: FSSAI or drug licence (regulated categories). | Onboarding |

Before each phase gate we re-check: e-pharmacy notification status, the FSSAI threshold, the PA marketplace carve-out, the DPDP May 2027 scope, the UPI MDR change, and Meta's WhatsApp rate card.

---

## 9. AI architecture

### 9.1 The gateway
An **AI gateway module** in the API: `AiProvider` interfaces for ASR, TTS, transliteration, translation, vision, LLM and embeddings. Around them it handles:
- metering per feature, per shop and per day (`ai_usage`)
- quotas and kill-switch flags
- response caching (text hash to result)
- model routing (cheapest provider that meets quality)
- fallback chains
- personal-data redaction before any call to a non-India provider

The billing hot path never depends on AI. Every AI feature has a manual path.

### 9.2 Features

| Feature | Phase | Where it runs | Pipeline | Cost control |
|---|---|---|---|---|
| **Voice readouts** (orders, payments, khata balance) | MVP | **On the device**: phrase packs plus number concatenation | none | ₹0 |
| **Catalog from barcode / photo** | MVP | Barcode on the device (ML Kit / BarcodeDetector), then master-catalog lookup on the server, then a **vision LLM fallback** only if there is no match, then an ops moderation queue that grows the master catalog | Structured JSON output (name, brand, pack size, MRP); the shopkeeper confirms | Barcode first; one vision call per new GTIN across the whole platform, cached; under ₹0.5 per photo (UNVERIFIED) |
| **Voice search / voice-to-cart** (Hindi + 1 regional language) | MVP (limited) | Push-to-talk on the device, recorded as Opus at 16 kbps (about 30 KB per 15 s), then ASR (Bhashini or Sarvam, later **self-hosted IndicConformer** in Mumbai), then normalisation + IndicXlit, then **retrieval restricted to the shop's own listings**, then a small LLM with **structured output that may only use candidate SKU IDs** | Cart is always confirmed on screen **and read back aloud** | ₹0.1–0.3 per order (research); per-shop daily quota; cached ASR for repeated phrases |
| **WhatsApp order bot** | P2 | Inbound voice note or text goes through the same voice-to-cart pipeline; the shop accepts with one tap | Replies inside the free 24-hour service window | Buyer starts the conversation, so most of it is free; only utility templates are paid |
| **Reorder last basket** | MVP | SQL | none | ₹0 |
| **Smart reorder** ("Parle-G runs out in 3 days") | P2 rules, P3 ML | Nightly batch: moving average + festival/harvest calendar | none | Batch jobs on spot instances |
| **Khata risk hints** | P2 | Rules **inside the shop's tenant scope only** | none | ₹0; **no scoring across shops** |
| **Bill OCR to stock-in** | P2 | Vision LLM + confirmation screen | none | Quota per shop |
| Insights assistant ("aaj kitni bikri?"), recommendations, fraud anomaly detection | P3 | LLM over the shop's own rollups; ML models in batch | none | Paid tier only |

### 9.3 Privacy for AI
- Voice is personal data, so voice goes to **India-hosted** providers (Bhashini, Sarvam, self-hosted).
- Clips are **deleted after transcription by default**. They are kept for model improvement only with explicit opt-in consent.
- LLM calls carry only product text and candidate IDs: no names, phone numbers, khata data or payment data.

### 9.4 Self-hosting trigger
Move ASR in-house when the monthly API spend exceeds the cost of about 2 GPU instances in Mumbai, which I expect around the state stage (ESTIMATE).

---

## 10. Scaling path

| Stage | Size | What changes: product | What changes: tech | What changes: ops |
|---|---|---|---|---|
| **0. Village pilot** | 1 tehsil cluster: 1–2 villages + 1 Tier-3 town; **50–200 shops, 2–5k buyers** | M1–M5: shop OS, khata, catalog, nearby discovery, orders, direct UPI/COD; Hindi + 1 regional language | 1 API + 1 worker on Fargate; RDS Postgres + PostGIS Multi-AZ (small); Redis; pg_trgm; S3/CloudFront; no replicas | 2–3 Dukaan Mitras; weekly field tests with 5–8 shops and 5–8 buyers; KPIs: time to first bill, daily active shops, khata adoption, order acceptance rate, sync failure rate, language drop-off |
| **1. District** | **1k–5k shops**, 50–200k buyers | Village runs, hub pickup, ratings, WhatsApp bot, PA split pilot, pharmacy vertical (offline) | Read replica + H3 cell cache for discovery; monthly partitioning of ledger/movement/bill/order; outbox to indexer; Hyderabad warm standby (RPO 5 min or less, RTO 1 h or less); autoscaling; SLO 99.5% | Mitra incentive system and agent dashboards; support bot; DLT templates for all languages |
| **2. State** | **20k–100k shops**, 1–5M buyers | ONDC seller access through a technology service provider; GBP sync; 4–6 languages; paid tiers (GST, multiple users, automated reminders) | **Typesense cluster** for discovery and search; ClickHouse in Mumbai for analytics; self-hosted ASR on GPU; PgBouncer; primary scaled vertically + 2–3 replicas; SLO 99.9%; per-cluster rollout flags | 24×7 on-call; a compliance officer; grievance desk with legal timers |
| **3. National** | **500k+ shops**, 20M+ buyers | IVR / 123PAY ordering; B2B procurement; lender tie-ups (after legal review); own ONDC seller node; 22 languages | **Cell architecture by geography**: 5–8 regional cells (each its own Postgres primary + replicas, Redis, workers, Typesense) holding about 50–100k shops each. **Global services**: identity, master catalog (replicated read-only into cells), payments, notifications. A routing layer maps H3 cell to regional cell. Ops console reads from the analytics warehouse. Citus was considered and rejected; geographic cells contain the blast radius of a failure and match the local query pattern. | Regional ops hubs; operational state partner programmes |

**Why geographic cells work:** buyers search within 25 km, and a shop's data never crosses regions. Cross-cell traffic is limited to identity (global), a buyer travelling (routing by current H3 cell) and platform analytics (warehouse). The data model is cell-ready from day one: UUIDs everywhere, no cross-shop joins in transactional paths, and `shop_id` as the tenant key.

---

## 11. Rough monthly running cost (ESTIMATE)

**Assumptions:**
- ₹88 = $1.
- 70% of registered shops are active.
- 40 digitised counter bills per shop per day (village-heavy average).
- Online orders per active shop per day: 3 at the 1k and 50k stages, 2 at 500k (longer tail).
- **Push notifications first**, about 1 billed WhatsApp utility message per online order at ₹0.115 + 18% GST ≈ ₹0.136.
- **Khata reminders go by default through the shopkeeper's own WhatsApp deep link (free).** Automated reminders are paid-tier only, so they are excluded here.
- OTP and SMS fallback assumed at about 25% of messaging spend.
- New-shop catalog setup: 300 items per shop; 30% need a vision call at the pilot and district stages, 20% at national (the master catalog grows); ₹0.4 per call.
- Voice orders are 10% of online orders: ₹0.2 each via API, about ₹0.1 once self-hosted.
- Excluded: people, field agents, payment-gateway fees (passed through or covered by commission).

| Line item | 1k shops (district pilot) | 50k shops (state) | 500k shops (national, cells) |
|---|---|---|---|
| Online orders per month | 63k | 3.15M | 21M |
| Postgres (primary, replicas, storage) | $150 (Multi-AZ small) | $3,500 (r-class 2xl Multi-AZ + 2 replicas + 2 TB) | $30,000 (6 cells) |
| API + workers (Fargate) | $120 | $1,500 | $12,000 |
| Redis | $30 | $400 | $3,000 |
| Search | $0 (pg_trgm) | $1,200 (Typesense 3 nodes) | $6,000 |
| S3 + CDN + map tiles | $30 | $700 | $5,000 |
| Observability, WAF, backups | $70 | $1,000 | $6,000 |
| DR (Hyderabad) + staging | $100 | $1,400 | $8,000 |
| Analytics warehouse | $0 | $500 | $4,000 |
| **Infra subtotal** | **≈ $500** | **≈ $10,200** | **≈ $74,000** |
| Messaging (WhatsApp + OTP + SMS) | ≈ $200 | ≈ $6,000 | ≈ $41,000 |
| AI (APIs / GPU) | ≈ $60 | ≈ $2,800 | ≈ $16,000 |
| Maps | ≈ $0 (self-hosted tiles, pin-based) | ≈ $100 | ≈ $1,000 |
| **Total per month** | **≈ $760 (≈ ₹67k)** | **≈ $19,000 (≈ ₹17L)** | **≈ $132,000 (≈ ₹1.16 Cr)** |
| **Per registered shop per month** | ≈ ₹67 | ≈ ₹33 | ≈ ₹23 |
| Infra only, per shop | ≈ ₹44 | ≈ ₹18 | ≈ ₹13 |

**Reading the numbers:**
- At the pilot stage, fixed costs (Multi-AZ, DR, staging) dominate.
- From 50k shops up, **messaging is the largest variable cost**, as the technology research predicted.
- If online baskets average about ₹250 (UNVERIFIED), messaging costs about 0.07% of order value. A take rate of 1% or more on online orders, or a small paid tier, covers the whole platform at state scale and above.
- Main sensitivities: per-message WhatsApp pricing (Meta may start charging for service messages), and whether automated reminders become a free feature. Keep them paid-tier or capped.

---

## 12. Top risks and mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | **Not enough buyers or shops in the early stages.** The Bikayi/Dukaan pattern: storefronts nobody visits. | Shops churn | Shop OS is valuable with zero buyers (khata, billing). **The khata statement link turns existing khata customers into buyers**: a customer views their balance, then their shop's catalog. Roll out cluster by cluster to reach density. No discount-led acquisition (the ONDC and DealShare lessons). |
| 2 | **Offline sync bugs or data loss** | Loss of trust, wrong khata balances | Command log + append-only ledgers; idempotent operations; durable storage in the Capacitor build; daily encrypted local backup; server reconciliation reports; fault-injection tests (kill the app mid-sync, clock skew, duplicate pushes); sync health telemetry per device |
| 3 | **Stock accuracy:** offline shops show items they no longer have | Rejected orders, buyers churn | Stock confidence states; safety buffer; mandatory accept step (WhatsApp button fallback); rejection rate feeds ranking; shops with high rejection rates are paused automatically |
| 4 | **Low-end device performance and language quality** | Shopkeepers don't adopt | Performance limits checked in CI; a device lab (₹7–9k phones, 2/3 GB RAM); native speakers review copy; field tests before each module's UI is frozen; icon+label+audio component required |
| 5 | **Messaging and payment fees break unit economics** | Burn grows faster than revenue | Push first; shop-initiated free deep links; customer-initiated WhatsApp chats; per-shop caps; cost per order tracked as a metric; provider interfaces so we can switch providers |
| 6 | **Regulatory change** (e-pharmacy rules, PA carve-out, GST TCS, DPDP May 2027) | Feature freeze or penalties | Category-rules engine + feature flags per category and state; MVP payments direct to the shop; legal check at every phase gate; DPDP controls built now |
| 7 | **Fraud:** fake shops, COD abuse, fake payment screenshots, review spam | Loss of trust | Tiered KYC; geo-tagged agent verification photos; payments confirmed by webhook or shopkeeper only; order-gated ratings; COD limits for new buyers; anomaly rules (P2) |
| 8 | **Unreliable push on Xiaomi/Vivo/Oppo phones** | Missed orders | Escalation from FCM high priority to WhatsApp utility to SMS/IVR; Capacitor foreground service; onboarding walks through battery-optimisation settings |
| 9 | **Competition** from JioMart Partner, or Khatabook/OkCredit adding a buyer side | Price and distribution pressure | Neutrality (the shop keeps its own identity and suppliers); village-depth features no urban player builds (village runs, hubs, ordering on khata); ONDC interoperability as extra demand |
| 10 | **Scope creep and team overload** ("every functionality") | Delays, low quality | Modular monolith; one module at a time with a working vertical slice; phase gates; enforced module boundaries; MVP AI scope fixed (§9) |
| 11 | **Tenant data leak** | DPDP penalties up to ₹250 Cr | RLS FORCE + scoped repositories + cross-tenant test suite in CI + separate public read models with no personal data |
| 12 | **Vendor price or policy changes** (Ola Maps, Meta, PA, Bhashini terms) | Sudden cost spikes | Self-hosted map tiles; provider interfaces; two SMS providers; plan to self-host AI models; re-check vendor contracts quarterly |

---

## 13. Existing code: KEEP / ADAPT / REMOVE (from the audit)

**Approach:**
1. Remove the `.env` files and demo credentials.
2. `git init` and commit the current tree as a tagged `legacy-snapshot`.
3. Scaffold the new monorepo.
4. **Port module by module** into a **fresh Prisma schema with one new baseline migration** (PostGIS, pg_trgm, RLS). Legacy files are deleted as each module is ported, and `legacy/` is gone after M4.

We do not extend the single-shop schema in place. None of the 16 models has a `shop_id`, money is stored as Float, and the enums are pharmacy-only.

### KEEP (move as-is, small additions)

| Item | Path | Addition |
|---|---|---|
| App factory, server lifecycle, zod env, log redaction | `backend/src/app.ts`, `server.ts`, `config/env.ts` | helmet, CORS, rate-limit, request ID, multipart; env vars for Redis, SMS, S3, maps |
| AppError + global error handler + `validate()` | `backend/src/shared/errors.ts`, `plugins/error-handler.ts`, `shared/validation.ts` | Stable machine-readable error `code` for i18n |
| Health and readiness probes | `backend/src/modules/health/` | Redis and queue checks |
| Backend test harness (Proxy Prisma mock, inject, authHeader) | `backend/test/setup.ts`, `test/helpers/*`, `vitest.config.mts` | shopId claim; plus a Testcontainers PostGIS integration tier |
| Tooling | eslint, tsconfig, `.prettierrc.json`, `.editorconfig`, `.gitignore` | Move into the monorepo root |
| Frontend client utilities | `frontend/src/lib/api-client.ts`, `query-keys.ts` (shopId added as first key segment), `utils.ts`, `utils/currency.ts` | Drop `apiFetch` |
| UI kit | `frontend/src/components/ui/`, `components.json` | Rural-mobile tuning; becomes `packages/ui` |
| Frontend test harness | `frontend/vitest.config.mts`, `test/helpers/*`, withAuth tests | Plus Playwright with mobile viewport, throttling and offline mode |

### ADAPT (port the logic, re-found the data)

| Item | What to carry | What must change |
|---|---|---|
| `schema.prisma` | Concepts: StockMovement ledger, CustomerPayment, HeldBill, Shift, DayClose, Return | New schema (§5): shop_id + RLS, paise, UUIDv7, global master_product + shop_product, optional stock_lot, invoice_series, global user + shop_membership, shop_customer, per-shop unique constraints |
| `lib/prisma.ts` | pg Pool + PrismaPg adapter + `Tx` type | `withShop()` RLS transaction wrapper; read-replica client; `$queryRaw` geo repository |
| Auth plugin / JWT / authz | onRequest guard + public-route allowlist; `authorize()` preHandler shape; `password.ts` (for ops and PIN hashing) | Phone OTP, refresh rotation, token_version, audience per app, permissions scoped to the shop; **remove the client-sent `role`** |
| `shared/audit.ts`, `shared/dates.ts` | Helpers | Transactional audit + hash chain; shop timezone and financial year |
| `routes/index.ts` | `/api/v1` prefix registration | Re-organise by audience: `/shop/:shopId/*`, `/buyer/*`, `/public/*`, `/admin/*`, `/sync/*` |
| `modules/sales` | **FEFO `allocateStock`**, single-transaction sale + movements | Server-side pricing and discount limits, credit-limit check, oversell guard, idempotency op_id, GST lines, invoice series, shared engine for order-to-bill |
| `modules/customers` | **Ledger maths**: running-balance statement, bill-wise recovery capped at the amount due, `agingBucket()`, reminder log | Append-only ledger_entry + balance projection; fix the N+1 queries with GROUP BY; remove doctorName/medicalNotes; harvest due policy; statement link |
| `modules/inventory`, `purchases`, `suppliers` | Atomic product + opening stock; soft delete; batch + IN movement | Becomes Catalog + Inventory; cursor pagination; barcode and quick-add from master; real PurchaseInvoice; substitutes move to the pharmacy vertical |
| `modules/shifts`, `held-bills`, `day-close` | `sumByPaymentMode`, aggregation logic, UX concepts | shop_id + device; shifts optional; held bills mostly on the device; day close keyed by (shop, date) in the shop timezone |
| `modules/returns` | Only the transactional restock + RETURN movement idea | Rewrite: validate against bill_line minus prior returns; write Return/ReturnLine; refund and khata adjustment on the server |
| `modules/alerts` | Low-stock and expiry rules | BullMQ scheduled job, Notification table, push/WhatsApp routing, new-order alerts |
| `modules/users`, `auth` routes | `/me`, user CRUD shape | Staff invites by phone, membership roles; `/me` returns effective permissions for the active shop |
| BFF layer | `withAuth`, `backendRequest`, envelope, server-only env (keep **only in the ops console and buyer web**) | Drop the 37 hand-written proxy routes; typed client generated from `packages/contracts`; offline apps call the API directly |
| BFF services | none (logic moves to the backend) | Remove in-memory filtering, pagination, totals and refund maths |
| Frontend auth (NextAuth) | Keep for the ops console only | Buyer and shop apps use our own OTP and refresh tokens |
| POS screen + components | CartItem, PaymentPanel (cash/UPI/khata, change calculation), HeldBills, shift modals, success/print | Becomes the Dukaan App POS feature folder: ProductSearch (barcode, voice, favourites grid), IndexedDB outbox, UPI QR on screen, server-enforced discount approval; PrescriptionUpload moves to the pharmacy vertical |
| Customers (khata) page (568 lines) | Full khata UI flow | Split into components, mobile-first, localised, WhatsApp statement share |
| Stock pages | List concept | "Add from master catalog" (search/scan, then price and quantity); batch and expiry only for verticals that need them |
| Print / WhatsApp / stock helpers | 80 mm receipt layout, wa.me reminder builder, expiry and margin helpers | Receipt rendered from the shop profile (GSTIN, FSSAI, UPI QR), 58/80 mm, Indic fonts, Bluetooth ESC/POS |
| Hooks, app shell, dashboards, theme, `next.config.mjs` | React Query patterns, KpiCard | Bottom-tab mobile shell, i18n, shop switcher, PWA manifest, offline indicator, QueryClient per provider instance; one simple home ("New bill, Add stock, Khata, Online orders" + today's totals); consolidate the theme in CSS; dev IP moves to env |
| Frontend validations | Schemas as a starting point | Move into `packages/contracts` (single source of truth) |
| Backend test suites | Behavioural style, FEFO and aging tests | Rewrite alongside each ported module + mandatory cross-tenant tests |
| `README.md` | none | Rewrite for the new platform |

### REMOVE

| Item | Path | Why |
|---|---|---|
| Old migrations | `backend/prisma/migrations/*` (4) | Single-tenant pharmacy history; no production data; fresh baseline |
| Seeds and legacy scripts | `prisma/seed.ts`, `seed-demo.ts`, `scripts/addUser.js`, `addStock.js` (rewrite `smoke-api.ts` later) | Global pharmacy users, hard-coded "Para"; replace with multi-shop geo fixtures (village, T3, T1) |
| Stub modules | `payments`, `prescriptions`, `expenses`, `settings` routes and services | Placeholders (501, hard-coded "MediDukan"); replaced by Payments, ShopProfile/Settings, pharmacy vertical, optional Expenses |
| Dashboard and reports services | `modules/dashboard`, `modules/reports` | Wrong numbers (stock value, profit, cost of goods), N+1 queries, unscoped; keep only the endpoint list as a specification; rebuild on rollups |
| Frontend permissions and discount approval | `lib/permissions.ts`, `api/pos/discount/approve/route.ts`, `permissions.test.ts` | A second RBAC that can be bypassed; the backend becomes the single source of truth |
| Placeholder pages | `components/shared/module-page.tsx` + 9 `(dashboard)/*/page.tsx` | Fake metrics mislead users and testers |
| Landing and signup | `app/page.tsx`, `(auth)/signup/page.tsx` | Pharmacy marketing with fabricated stats; replaced by the buyer home and a real onboarding wizard |
| Login role picker | `(auth)/login/page.tsx` (replace) | Becomes phone + OTP + staff PIN |
| Unused dependencies | uploadthing, @uploadthing/react, @react-pdf/renderer, @zxing/library, react-barcode, numeral | Bundle and install weight; add a scanner deliberately when it is needed |
| Secrets and build artefacts | `backend/.env`, `frontend/.env`, demo credentials in `.env.example`, `coverage/`, `tsconfig.tsbuildinfo` | **Must be purged before `git init`**; rotate any real secrets |
| Dead Tailwind v3 config | `frontend/tailwind.config.ts` | Conflicts with the Tailwind v4 CSS theme; points to a folder that does not exist |

**Audit bugs to fix during the port (never copy them):**
- (a) prices and discounts trusted from the client
- (b) oversell race
- (c) returns not checked against the sale, enabling stock inflation
- (d) wrong stock value and cost-of-goods maths
- (e) N+1 queries
- (f) no backend pagination
- (g) client-sent role, no revocation, no rate limit, CORS or headers
- (h) server-timezone day boundaries
- (i) schema drift (Prescription, barcode field, dropped customer fields)

Each fix gets a regression test in the module that ports the code.

---

**Next step (Phase 4, needs client approval):** approve this architecture, then the M0 platform skeleton sprint. M0 covers the monorepo, CI with performance-limit and tenant-isolation gates, Docker Compose with PostGIS and Redis, the RLS harness, i18n scaffolding, the design-system tokens and the sync framework. After that, M1 (Identity, Tenancy and Onboarding) is the first vertical slice.
