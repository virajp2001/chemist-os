> Architecture proposal (scale angle). Input to the CTO review in ../architecture.md; NOT the final decision.

# Architecture Proposal: Village-First Hyperlocal Commerce Platform ("MMS" re-scope)

**Role:** Solution Architect, scale-first
**Date:** 19 Dec 2026
**Status:** Draft for the Phase 3 (Architecture & Design) gate

**Sources:** the Market, Competitive, Technology, Legal and UX/AI research packs, plus the codebase audit.
**Markers:** (ESTIMATE) is my own calculation. (UNVERIFIED) is carried over from research, or is my own claim that still needs confirming.

**Headline decision.** Build a **modular monolith** with hard bounded-context boundaries, a **transactional-outbox event backbone**, and a **cell-ready, tenant-keyed data model**, all running in AWS Mumbai.

- We extract services only when a named trigger fires (see section 10). We do not extract on day one.
- Design target: 1M+ shops and festival-spike order traffic.
- What we build first is what a 1,000-shop pilot actually needs.

---

## 1. Principles

1. **Shop OS first; the marketplace rides on it.**
   - Every stock entry or bill line creates or updates a sellable listing automatically, with zero extra effort for the shopkeeper.
   - Why: daily-use tools (billing, udhaar, stock) are the hook. A storefront with no demand fails, as Dukaan, Bikayi and ONDC retail all showed.
2. **Modular monolith; extract only on evidence.**
   - One deployable codebase with Postgres-schema-per-context and no cross-context table access.
   - Contexts talk only through module APIs (in-process) or domain events.
   - Section 10 lists the extraction triggers: QPS, team size, and different scaling or availability profiles.
3. **Tenant-, region- and cell-ready data from day one.**
   - Every shop-owned row carries `shop_id`. Every shop carries `cell_id` and `state_code`.
   - IDs are UUIDv7: globally unique, time-ordered, and safe to generate on the client.
   - Postgres RLS is the second line of defence.
   - Result: moving from one database to sharded cells is a data move, not a rewrite.
4. **The counter never stops.**
   - Billing, udhaar and stock work fully offline, with idempotent sync.
   - Performance budgets are enforced in CI: at most 170 KB of initial JS per route, at most 500 KB on first load, and time-to-interactive (TTI) of 5 s or less on a 4 GB phone over slow 4G.
3. **Asset-light and regulation-light by construction.**
   - No inventory, no dark stores, no platform fleet.
   - **We never hold customer money.** MVP orders are paid directly to the shop by UPI, cash, COD or udhaar. Prepaid orders come later, through a payment aggregator (PA) split-settlement product.
   - A category-gating engine blocks regulated categories until the shop holds the licence.
4. **Async by default, sync only where a human is waiting.**
   - Order placement, POS sync and OTP login are synchronous and kept minimal.
   - Everything else (notifications, search indexing, analytics, AI, availability fan-out) runs on events from a transactional outbox.
   - All consumers are idempotent.
5. **Operable from day one.**
   - OpenTelemetry traces cross the API, events and workers.
   - SLOs are defined per user journey.
   - **Cost per shop per month** is a first-class metric. Messaging and PA fees, not servers, decide unit economics.
6. **Vernacular, voice and assisted channels are first-class.**
   - The app, WhatsApp, a shopkeeper ordering on a customer's behalf, IVR later and ONDC later all call the **same** order and catalog APIs. The domain is channel-agnostic.
   - The UI is icon plus local label plus optional audio. Error codes are machine-readable so clients can localise them.

---

## 2. System context

```
                        ┌──────────────────────── Platform (AWS ap-south-1 Mumbai; DR ap-south-2 Hyderabad) ───────────────────────┐
 Shop owner / staff ──► │  Shop App "Dukaan"  (PWA + Capacitor Android)   modes: Dukaan | Online Orders | Delivery | Agent        │
 Shop delivery boy  ──► │                                                                                                          │
 Field agent        ──► │        │ HTTPS/JSON (delta sync, idempotent commands)                                                    │
 (Dukaan Mitra)         │        ▼                                                                                                 │
 Buyer (smartphone) ──► │  Buyer App (Next.js PWA + TWA) ──► API Gateway/ALB+WAF ──► Core API (modular monolith) ──► PostgreSQL   │
 Buyer (WhatsApp)   ──► │  WhatsApp Bot adapter ─────────────┘                        │  outbox                     +PostGIS    │
 Buyer (no phone)   ──► │  (assisted order by shopkeeper)                             ▼                                           │
 Feature phone (P3) ──► │  IVR/missed-call adapter (later)               Event relay ─► Queue/Log ─► Workers: notifications,      │
 Ops / support /    ──► │  Admin & Ops Console (Next.js, SSO+MFA)                       (BullMQ→Kafka)   search-index, analytics, │
 compliance / catalog   │                                                                               AI jobs, reminders, SLA    │
                        └──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
 Partner integrations: SMS (DLT-registered aggregator) · WhatsApp Cloud API/BSP · FCM · UPI intent/QR · Payment Aggregator split
 (Razorpay Route / Cashfree Easy Split / PhonePe, Phase 2) · Penny-drop & PAN via PA · GSTIN verification (via GSP) · Maps (static,
 behind MapProvider: Google/Ola/Mappls) · AI (Sarvam/Bhashini ASR, AI4Bharat self-host later, Gemini via India region) ·
 Later: ONDC seller node (Beckn), Google Business Profile sync, 3PL for T1, ONDC DigiDukaan / B2B wholesale.
```

**Actors**

- **Shop owner.**
- **Shop staff:** counter, manager.
- **Shop delivery person:** the shop's own employee. There is no platform fleet.
- **Buyer:** has an app, uses WhatsApp, or is assisted. An assisted buyer has no phone, as with persona Sunita, so the shopkeeper or hub shop places the order for them.
- **Hub shop:** a village kirana acting as pickup and drop point for orders from town shops.
- **Field agent (Dukaan Mitra).**
- **Platform roles:** ops, support, catalog curator, compliance and grievance officer.

**Apps**

| App | Users | Form factor | Why this form |
|---|---|---|---|
| **Shop App "Dukaan"** | Owner, staff, delivery, field agent | One codebase: React SPA built as a **PWA** and as a **Capacitor Android** app (target under 15 MB). | Offline-first needs IndexedDB and a service worker. Capacitor gives reliable FCM, Bluetooth ESC/POS thermal printing and ML Kit barcode scanning, all of which are patchy on the web. The PWA suits agent demos and trials; Capacitor is the recommended install for shops taking online orders. |
| **Buyer App** | Buyers in T1 to village | Next.js PWA, plus a TWA wrapper for the Play Store. | No install, shareable on WhatsApp, server-side-rendered (SSR) shop pages for SEO and link previews, and reuses the existing Next.js skills. |
| **WhatsApp channel** | Buyers and shopkeepers | Cloud API bot adapter. | Buyers and shops already use WhatsApp. Order intake and status. |
| **Admin & Ops Console** | Platform staff | Next.js. Reuses the existing shadcn and BFF patterns. | Desktop internal tool, so the strict mobile budget does not apply. |
| **IVR / missed-call** (Phase 3) | Feature-phone buyers | Telephony adapter. | About 400M feature-phone users; UPI 123PAY or COD. |

**Rider/delivery:** there is **no rider app or fleet** on the platform. Delivery is a **mode inside the Shop App** for the shop's own delivery person: assigned orders, navigation link, handover OTP and cash collected. A 3PL adapter comes later, for T1 only.

---

## 3. Bounded contexts / modules

Each context has its own Postgres schema, `modules/<context>/` folder, zod contracts in `packages/contracts`, and events. In the table, **Deploy @MVP** means it runs inside the monolith; **Extract when** gives the trigger for running it separately.

| # | Context | Owns (data) | Responsibilities | Publishes → Consumes | Deploy @MVP / Extract when |
|---|---|---|---|---|---|
| 1 | **Identity & Tenancy** | person, credential, device, session/refresh token, shop_membership, role/permission, consent_record | Phone OTP; staff PIN on shared devices; access and refresh tokens; device binding; shop-scoped RBAC. `/me` returns the effective permissions for the active shop (the **single source** of authorization). Owns tenant-context resolution and the consent ledger (DPDP). | `UserRegistered`, `MembershipChanged`, `ConsentChanged` | Monolith. Becomes a global (non-cell) service at national scale. |
| 2 | **Shop Onboarding & KYC** | shop, shop_profile, shop_location, service_area, kyc_record, licence (GSTIN / enrolment / FSSAI / drug), agent_visit | Onboarding wizard (agent-assisted, self-serve or WhatsApp); GPS pin with an accuracy check; shop photos. **Tiered KYC:** T0 for POS-only, T1 for online listing (PAN, penny-drop, GST status), T2 for regulated categories. Licence expiry tracking and auto-delist. Seller undertaking. Seller-info block. | `ShopOnboarded`, `ShopVerified`, `ShopStatusChanged`, `LicenceExpired` | Monolith. |
| 3 | **Catalog** | master_product (global: GTIN, HSN, GST rate, brand, Legal Metrology declaration fields, multi-script names), category tree, unit, shop_listing (per shop: price, MRP, online flag, custom item), category_rule | Master catalog curation. Barcode lookup. Quick-add from master ("50 items in 10 minutes"). Custom and loose items. **MRP cap** (online price must not exceed MRP). **Category gating engine** (open / needs FSSAI / offline-only Rx / permanently blocked Schedule X). Vertical extensions such as pharmacy. | `ListingChanged`, `MasterProductChanged` | Monolith. The master catalog becomes a global service at the cell stage. |
| 4 | **Inventory** | stock_item (per listing), stock_lot (optional batch/expiry), stock_movement (append-only), reservation | Stock in and out. FEFO lot allocation (ported). Race-safe decrement (guarded conditional update). Online-order reservations with TTL. **Availability bucket** (IN / LOW / OUT), published only when a threshold is crossed. Low-stock and expiry alerts. Reorder list. | `AvailabilityChanged`, `StockLow`, `LotExpiring` ← consumes `SaleRecorded`, `OrderAccepted/Cancelled` | Monolith. |
| 5 | **POS / Billing** | sale, sale_line (GST split), sale_payment (split tender), invoice_series (per shop × FY × device), held_bill, shift (optional), day_close, return/return_line | Offline-synced bills with idempotency keys. Server-side pricing checks. Role discount policy. **GST-aware invoices:** tax invoice for registered shops, bill of supply for composition or unregistered shops; FSSAI number on invoices. Returns validated against the original sale. Day-close in the shop's time zone. Receipt rendering (58/80 mm, regional fonts, UPI QR). | `SaleRecorded`, `SaleReturned`, `DayClosed` | Monolith. Highest write volume, so it is the first to get partitioning. |
| 6 | **Credit Ledger (Udhaar/Khata)** | shop_customer (per shop; optional link to a global person), ledger_entry (append-only debit/credit), balance projection, credit_policy, reminder | Running balance, bill-wise recovery, aging (ported maths). Credit limits. **Harvest-cycle due dates**. Partial payments. Reminders: free `wa.me` share from the shopkeeper's own phone by default, paid API sends optional. **Order-on-credit** for approved buyers. Shop-private risk hints (Phase 2). The platform is a **Data Processor** here. | `LedgerEntryPosted`, `CreditLimitBreached` ← `SaleRecorded`, `OrderCompleted` | Monolith. |
| 7 | **Orders** | order, order_line, order_event (state history), cart (buyer-side, short-lived) | Channel-agnostic order intake (APP / WHATSAPP / ASSISTED / IVR / ONDC). **Strict server pricing** from the listing. Beckn-aligned state machine. Acceptance SLA timer with escalation and auto-cancel/re-route. Per-shop backlog guard ("shop busy" auto-pause). Cancellations with no dark patterns. Returns. | `OrderPlaced`, `OrderAccepted`, `OrderStatusChanged`, `OrderCompleted`, `OrderCancelled` | Monolith. The write path is kept minimal for festival spikes. |
| 8 | **Hyperlocal Discovery & Search** | read models: shop_geo, listing_availability, h3 cell caches, search index | Nearest serviceable shops. "Who near me has X in stock". Adaptive radius. Pincode/village fallback. Ranking. Hindi/Hinglish/typo search with transliteration. | ← `ShopStatusChanged`, `ListingChanged`, `AvailabilityChanged`, `RatingAggregated` | Monolith on a **read replica**. **First extraction candidate:** it is the read-heavy, spiky buyer path. |
| 9 | **Payments & Settlements** | payment_intent, payment_attempt, psp_webhook_inbox, refund, commission_ledger (double-entry), settlement_report | MVP: record UPI/cash/COD at the shop. A payment is "Paid" only after **shop confirmation or a PSP webhook**, never from a screenshot. Phase 2: PA split settlement, refunds, commission accounting, reconciliation, GST TCS (GSTR-8) once we collect money. | `PaymentConfirmed`, `RefundIssued` | Monolith. Extract for PCI-style isolation at the state stage. |
| 10 | **Delivery & Fulfilment** | fulfilment, delivery_assignment, pickup_point (hub shop), village_run (scheduled batch route), handover_otp | Modes: PICKUP, SELF_DELIVERY (shop staff), **HUB_PICKUP** (town shop to village kirana hub), VILLAGE_RUN (scheduled batched delivery), 3PL (later, T1). Cash collected and reconciled. Handover OTP. | `FulfilmentStatusChanged`, `CashCollected` | Monolith. |
| 11 | **Notifications** | notification, template (i18n, DLT ID), delivery_attempt, channel_cost, preference | One router. **Escalation ladder** for new-order alerts: FCM high priority, then WhatsApp utility after N min, then SMS or IVR. Voice announcements on the device ("Naya order aaya ₹240"). DLT template registry. Cost metering per shop and channel. Opt-in for marketing. | ← almost all events | Worker in the monolith. **Second extraction candidate** (different scaling and provider-failure profile). |
| 12 | **Ratings & Trust** | rating, review, report_listing, trust_signal (verified badge, acceptance rate) | Post-order ratings only (verified purchase). Moderation queue. Listing report and takedown (IT Rules SLAs). Shop trust score feeds ranking. | `RatingSubmitted`, `ListingReported` | Monolith. |
| 13 | **Analytics & Reporting** | daily rollups per shop; event lake (Parquet on S3); ClickHouse later | Shop dashboard (correct maths: stock value = Σ qty × unit cost; COGS from movement unit cost). GSTR-1 and HSN summaries. Platform KPIs (time-to-first-bill, acceptance time, auto-cancel rate, voice-order success). Cost-per-shop dashboards. | ← all events (CDC later) | PG rollups at MVP, then a ClickHouse cluster at the state stage. |
| 14 | **AI Services (AI Gateway)** | ai_request_log (metering), feature budgets, prompt and model registry, caches | Provider abstraction (Sarvam/Bhashini/AI4Bharat self-host/Gemini-class LLMs). Per-feature and per-shop budgets. Caching. Fallbacks. PII minimisation. Features are listed in section 9. | `CatalogSuggestionReady`, `VoiceCartParsed` | In-process module at MVP. A separate service with GPU workers at the state stage. |
| 15 | **Admin, Compliance & Grievance** | admin_user, support_access_grant, grievance_ticket (SLA timers), audit_log (hash-chained), feature_flag, agent incentive | Shop verification queue. KYC review. Catalog curation. Grievance desk: 48 h / 1 month (Consumer Protection rules) and 24 h / 15 days / 72 h (IT Rules). DPDP rights centre (access, correct, erase, withdraw). Break-glass support access. Agent management. Feature flags. Kill switches. | `GrievanceOpened`, `DataErasureRequested` | Monolith. The console is a separate frontend. |

**Integration rules**

- A context **never** reads another context's tables.
- Cross-context reads use a module API in-process, or a **read model** built from events. Discovery's `listing_availability` is an example.
- Every write that must notify others writes an **outbox row in the same transaction**.
- Event envelope: CloudEvents-style `{id (UUIDv7), type, version, shopId, cellId, occurredAt, traceparent, data}`, with versioned schemas in `packages/contracts`.
- Each consumer keeps an `inbox(event_id)` table to deduplicate.

---

## 4. Tech stack

| Layer | Choice | Justification |
|---|---|---|
| Repo | **pnpm workspaces + Turborepo monorepo.** apps: `api`, `worker`, `shop-app`, `buyer-web`, `admin-web`. packages: `contracts` (zod/OpenAPI), `domain` (pure functions such as FEFO, aging, GST maths), `i18n`, `ui`, `sync-client`, `config`. | One source of truth for contracts and i18n, and incremental builds. Fixes the frontend/backend zod drift found in the audit. |
| Backend | **Node 22 LTS + TypeScript + Fastify 5** (kept), ESM | The existing app factory, error model and test harness are production-grade. Fastify's throughput is ample, so a rewrite gains nothing. |
| ORM / SQL | **Prisma 7** for CRUD, plus **Prisma TypedSQL / `$queryRaw`** in small repositories for PostGIS, reporting and guarded stock updates | Prisma models `geography` only as `Unsupported`, so hot and geo paths use hand-written, typed SQL. |
| Database | **PostgreSQL 17 + PostGIS + pg_trgm + h3-pg.** RDS Multi-AZ at pilot, **Aurora PostgreSQL** from the district or state stage. | One engine for OLTP, geo and first-stage search. Aurora gives fast failover, up to 15 readers and cross-region replicas. |
| Geo | PostGIS `geography(Point,4326)` with GiST, `ST_DWithin` plus KNN `<->`, optional `ST_Covers` polygons. **H3** (res 7 for caching, res 9 for coarse buyer location). | Indexed proximity queries ran 19–24× faster in the published benchmark cited in the tech research (small dataset, so directional only). H3 provides cache keys and analytics grids. |
| Search | MVP: **pg_trgm** plus a pre-transliterated master catalog (IndicXlit at index time). State stage: **Typesense** for **master-catalog text resolution only**, kept small at about 100k SKUs. National: **OpenSearch** for custom shop items with `geo_point`. | A two-step design: text resolves to master product IDs, then a geo availability join. This avoids indexing 250M+ listing documents in an in-memory engine (see section 6). |
| Cache / queue | **Redis (ElastiCache):** cache, rate limits, OTP throttles, **BullMQ** jobs. **Amazon MSK (Kafka) + Debezium CDC** from the state stage. | BullMQ is simple and enough for the pilot and district. Kafka adds a durable log, replay, multiple consumers, and CDC into search and analytics at scale. |
| Shop app | **React + Vite SPA**, TanStack Query, **Dexie (IndexedDB)**, Workbox service worker, **Capacitor** Android shell | Offline-first is awkward with SSR frameworks. Ports the existing POS React components and shadcn UI. Capacitor provides printer, push and scanner access from the same code. |
| Buyer app | **Next.js 16 (App Router, RSC)** PWA plus TWA. ISR or edge-cached shop pages. | Shareable links, SEO and fast first paint. The research performance budget of at most 170 KB of JS is achievable with RSC and a strict client-component diet. |
| Admin | Next.js 16 plus the existing shadcn kit and BFF `withAuth` pattern | Reuses the strongest existing frontend patterns. |
| Auth | **Own auth in the Identity context.** Phone OTP (WhatsApp authentication template, or DLT SMS, whichever is cheaper that day). **15-minute JWT access token** (audience per app) plus **rotating opaque refresh tokens** (hashed, device-bound, reuse detection). `token_version` for instant revocation. 4–6 digit staff PIN on registered devices. Admin: OIDC SSO plus mandatory TOTP/WebAuthn. | Fixes the audit's auth findings (client-sent role, 8 h tokens, no revocation). NextAuth stays only as session glue in the admin console. |
| Object storage / CDN | **S3 (Mumbai)** plus **CloudFront**. Image pipeline worker (sharp) produces WebP/AVIF at 30 KB or less for thumbnails. Signed URLs for private media (prescriptions, KYC). | Data stays in India, and the image budget comes from the research. |
| Compute | **ECS Fargate** (pilot to state); revisit **EKS + KEDA** at the national cell stage. **Terraform** for all infrastructure. | Low ops for a small team. 12-factor containers keep EKS optional. |
| Hosting / regions | **AWS ap-south-1 Mumbai** primary, **ap-south-2 Hyderabad** for DR, then active cells at national scale | Meets RBI payment-data localisation and the DPDP India-residency preference. Mumbai costs about 30% more than us-east-1, which is accepted. |
| Edge / security | ALB + **AWS WAF** (rate rules, bot control on OTP), Shield Standard, Secrets Manager, KMS, GuardDuty | OTP abuse (SMS pumping) and scraping are the first real attacks we should expect. |
| Feature flags | **OpenFeature + Unleash (self-hosted in Mumbai)** | Gates for category rules, region rollouts and AI features, plus kill switches. |
| CI/CD | **GitHub Actions:** lint, typecheck, unit tests (mocked Prisma, kept), **integration tests with Testcontainers (Postgres+PostGIS, Redis)**, cross-tenant tests, contract tests, **Lighthouse CI on a throttled low-end profile** (budgets fail the build), Playwright E2E on mobile viewport with 3G and offline, k6 load tests nightly, Trivy/CodeQL. Deploy: blue/green on ECS, migrations via expand/contract. | Quality gates enforce the principles automatically. |
| Observability | **OpenTelemetry SDK** everywhere, including W3C `traceparent` propagated through outbox events. **Grafana LGTM** (Loki, Grafana, Tempo, Mimir/Prometheus) self-managed in Mumbai. Web-vitals RUM beacons to our own endpoint. Error tracking via **self-hosted Sentry/GlitchTip** (logs contain PII, so they stay in India). Grafana OnCall or PagerDuty. | SRE from day one, without sending PII-bearing telemetry abroad. |

---

## 5. Core data model

### 5.1 Data classes and tenancy

| Class | Scope | Examples | Isolation |
|---|---|---|---|
| **Global** | Platform-wide, not tenant-owned | `person` (phone as HMAC blind index plus encrypted value), `credential`, `device`, `master_product`, `category`, `locality` (LGD codes), `cell_directory` | App-level authorization. Replicated to all cells at national scale. |
| **Tenant (shop-owned)** | `shop_id NOT NULL` on **every** row | listings, stock, sales, ledger, shop_customer, orders (shop side), shifts, invoices | Prisma extension injects `shop_id` from AsyncLocalStorage request context. **Postgres RLS** with `FORCE ROW LEVEL SECURITY`, using `current_setting('app.shop_id')` set by `set_config(..., true)` **inside each transaction** (safe with PgBouncer/RDS Proxy). The app uses a non-owner database role. |
| **Buyer-owned** | `person_id` | addresses (coarse), carts, consents, buyer order-history projection | Owner-only access. |
| **Platform-ops** | internal | kyc_review, grievance, audit_log, agent | Admin RBAC, every access audited. |

**Shard readiness**

- Tenant tables use `PRIMARY KEY (shop_id, id)`, or at minimum have every unique index lead with `shop_id`.
- This makes them distributable by `shop_id` (Citus) or movable per cell without key changes.
- Money is stored as **`bigint` paise** everywhere. No Float, which also fixes the audit finding.
- Time is `timestamptz` in UTC. Each shop has `tz` (default Asia/Kolkata), and an Indian financial-year helper drives invoice series.

### 5.2 Key entities (abridged)

```
person(id, phone_hash UNIQUE, phone_enc, name, preferred_lang, age_band, created_at)
shop(id, cell_id, state_code, owner_person_id, trade_name, legal_name, vertical[], status{DRAFT,LIVE,PAUSED,SUSPENDED},
     online_enabled, gst_status{REGISTERED,ENROLLED,UNREGISTERED}, gstin, enrolment_id, tz, tier{T1,T2,T3,RURAL},
     locality_lgd_code, pincode, location geography(Point,4326), location_accuracy_m, h3_r7, h3_r9,
     delivery_radius_m, search_visibility_radius_m, service_area geography(Polygon) NULL, fulfilment_modes[],
     open_hours jsonb, is_open_now, last_heartbeat_at, accept_sla_sec, kyc_tier)
shop_membership(shop_id, person_id, role{OWNER,MANAGER,STAFF,DELIVERY,AGENT_TEMP}, pin_hash, active)  PK(shop_id, person_id)
licence(shop_id, id, type{FSSAI,DRUG_20,DRUG_21,GST,...}, number, valid_to, verified_at)
locality(lgd_code, name_i18n, type{VILLAGE,TOWN,CITY_WARD}, tier, district_code, state_code, centroid geography, pincodes[])

master_product(id, gtin NULL, hsn, gst_rate_bp, brand, names{hi,en,latn,...}, synonyms[], unit, pack_size,
               lm_declarations jsonb, country_of_origin, category_id, regulated_class, images[])
category(id, parent_id, names_i18n, rule{OPEN,NEEDS_FSSAI,OFFLINE_ONLY_RX,BLOCKED_ONLINE})
shop_listing(shop_id, id, master_product_id NULL, custom_name_i18n NULL, price_paise, mrp_paise, online bool,
             availability{IN,LOW,OUT}, version)  PK(shop_id,id); INDEX(master_product_id, shop_id) INCLUDE(price_paise, availability)
stock_item(shop_id, listing_id, qty_on_hand numeric, qty_reserved, reorder_level)
stock_lot(shop_id, id, listing_id, batch_no, expiry, unit_cost_paise, qty_left)        -- optional per vertical
stock_movement(shop_id, id, listing_id, lot_id, type{IN,OUT,ADJ,RETURN,RESERVE,RELEASE}, qty, unit_cost_paise,
               ref_type{SALE,ORDER,PURCHASE,RETURN,ADJUSTMENT}, ref_id, actor_person_id, device_id, occurred_at)  -- append-only, partitioned monthly

sale(shop_id, id, invoice_no, series_id, channel{POS,ONLINE_ORDER}, shop_customer_id NULL, totals..., device_id,
     client_created_at, idempotency_key UNIQUE(shop_id, idempotency_key), flags{NEG_STOCK,PRICE_DRIFT,OVER_CREDIT})
sale_line(shop_id, sale_id, listing_id, qty, unit_price_paise, discount_paise, hsn, gst_rate_bp, cgst, sgst, igst)
invoice_series(shop_id, id, fy, prefix /* e.g. "D3/2627/" per device */, next_no)       -- gapless per series

shop_customer(shop_id, id, person_id NULL, display_name, phone_hash NULL, credit_limit_paise, due_policy{DAYS,HARVEST}, balance_paise)
ledger_entry(shop_id, id, shop_customer_id, kind{CREDIT_SALE,PAYMENT,ADJUSTMENT,OPENING}, amount_paise, ref, occurred_at)  -- append-only

order(shop_id, id, buyer_person_id NULL, assisted_by NULL, channel{APP,WHATSAPP,ASSISTED,IVR,ONDC}, state, fulfilment_mode,
      pickup_point_shop_id NULL, delivery_point geography NULL, delivery_h3_r9, address_enc, payment_mode{UPI_AT_SHOP,CASH,COD,UDHAAR,PREPAID},
      totals..., placed_at, accept_by, idempotency_key)
order_line(shop_id, order_id, listing_id, qty, unit_price_paise /* server-priced */, ...)
fulfilment(shop_id, id, order_id, mode, assignee_person_id, handover_otp_hash, cash_collected_paise, village_run_id NULL)
pickup_point(hub_shop_id, served_locality_lgd_codes[], partner_shop_ids[], fee_paise)
payment_intent(shop_id, id, order_id, provider, status, psp_ref)   psp_webhook_inbox(provider, event_id UNIQUE, payload, processed_at)
rating(shop_id, id, order_id UNIQUE, buyer_person_id, stars, text, status)
consent_record(person_id, purpose, notice_version, lang, channel, granted_at, withdrawn_at)
outbox(id, aggregate, type, payload, created_at, published_at)      inbox(consumer, event_id) PK
audit_log(id, shop_id NULL, actor, action, entity, before, after, request_id, ip, device_id, prev_hash, hash)  -- hash-chained
buyer_order_index(person_id, order_id, shop_id, cell_id, state, placed_at)   -- projection; avoids cross-shard scans for "My orders"
```

**Relationships that matter**

- A person can be a member of many shops, a buyer at many shops, and a khata customer at many shops. This fixes the global `Customer.phone @unique` problem.
- A `shop_customer` can link to a `person`, so offline khata and the online buyer merge once the phone OTP matches.
- An order belongs to the shop (tenant) and references the buyer. The buyer's cross-shop history comes from `buyer_order_index`, built from events. This matters once shops are sharded by cell.

### 5.3 How geo is modelled

- **Shop:** precise GPS pin captured on site.
  - Reject a pin whose accuracy is worse than 50 m.
  - Require a geotagged photo for verification.
  - Store `h3_r7` and `h3_r9` as generated columns.
- **Locality:** LGD village or town codes with centroids and **tier** (from Census town classification, with a per-shop override). Tier drives default radii and is the fallback when GPS is denied.
- **Buyer:** location is stored **coarse** (`h3_r9`, about 0.1 km², plus pincode or LGD code) for discovery and personalisation. The precise delivery point lives only on the order, and is coarsened 180 days after completion (DPDP minimisation).

---

## 6. Hyperlocal discovery and serviceability

### 6.1 Serviceability defaults

Defaults reconcile the market and tech research. Each shop can edit them in the app with a slider; tier sets only the starting value.

| Tier | Delivery radius (default) | Search visibility (pickup) | Max adaptive radius |
|---|---|---|---|
| T1 metro | 2 km | 3 km | 5 km |
| T2/T3 town | 4 km | 8 km | 15 km |
| Village / rural | 6 km (own delivery) | 15 km | **25 km**, plus hub pickup |

Optional polygon `service_area` overrides the radius (checked with `ST_Covers`).

### 6.2 Query path

There are two steps, so text search never indexes a quarter-billion listing documents.

**Step A: candidate shops (geo).**
- Served from a Redis cache keyed `disc:v2:{h3_r7}:{vertical}` (TTL 60 s, invalidated by `ShopStatusChanged`).
- On a cache miss it runs on a **read replica**:

```sql
SELECT s.id, ST_Distance(s.location, :pt) AS dist_m, s.fulfilment_modes, s.is_open_now
FROM shop.shop s
WHERE s.status = 'LIVE' AND s.online_enabled
  AND ST_DWithin(s.location, :pt, :max_radius_m)          -- constant radius => GiST index used
  AND (ST_DWithin(s.location, :pt, s.search_visibility_radius_m)
       AND (s.service_area IS NULL OR ST_Covers(s.service_area, :pt)))  -- per-shop recheck
ORDER BY s.location <-> :pt
LIMIT 60;
```

A per-row radius cannot use the index. Index on the tier maximum, then recheck per shop.

**Step B: what is in stock.**
1. Resolve text or voice to `master_product_id`s through pg_trgm, or Typesense later, over the transliterated master catalog (Devanagari, Roman and English synonyms, so "chini", "cheeni" and "चीनी" all resolve).
2. Run an index-only availability join:

```sql
SELECT shop_id, master_product_id, price_paise, availability
FROM catalog.shop_listing
WHERE master_product_id = ANY(:pids) AND shop_id = ANY(:candidate_shop_ids) AND online AND availability <> 'OUT';
```

3. Custom items (non-master) use a per-shop pg_trgm search over candidate shops at MVP, and OpenSearch with a `geo_point` filter at national scale.

**Step C: rank.**
- Weighted score of distance, availability (IN > LOW), open-now, delivery vs pickup fit, trust (rating, acceptance rate, verified badge), price, and an **"your khata shop" boost** for an existing relationship.
- Sponsored listings, when introduced, are clearly labelled and capped per page (Dark Patterns Guidelines).

### 6.3 Adaptive radius and sparse density

- If fewer than K results (K=5 shops, or 3 with stock) fall inside the tier default, expand in steps (×1.5) up to the tier maximum.
- In villages, also add a **hub-pickup offer**: a town shop with stock delivers to the village kirana hub on its next village run, and the buyer collects there. This is the Frendy pattern and serves personas Sunita and Baldev.
- If GPS is denied or poor, the buyer picks a village or ward from a localized LGD list (cached offline), and its centroid is used.

### 6.4 Availability freshness

- POS sales change stock thousands of times per second at scale, but the network only needs **buckets**.
- Inventory publishes `AvailabilityChanged` only when IN, LOW or OUT changes, with LOW at or below the reorder level. That cuts event fan-out by 1–2 orders of magnitude (ESTIMATE).
- When the order is accepted, the shop confirms real stock. Partial fills are offered to the buyer as substitutes or removals, never silently.

### 6.5 Reliability of "open"

- `is_open_now` is set by the shop's toggle and schedule, combined with a **heartbeat**.
- If the shop app has not been seen for 2 h during open hours and an order alert went unacknowledged, the shop drops to "pickup unconfirmed" and is ranked lower.
- This protects the fast-selling promise: a buyer should not order from a shop that is effectively offline.

### 6.6 Spike handling (festivals, harvest, evening peak)

- **Order write path:** a single transaction inserts the order and lines, makes a guarded stock reservation (`UPDATE ... SET qty_reserved = qty_reserved + :q WHERE qty_on_hand - qty_reserved >= :q`), and writes the outbox row. Target p95 under 50 ms in the database. Everything else is async.
- **Per-shop backpressure:** if a shop's unaccepted backlog exceeds N (default 5 for villages), it auto-pauses with a "busy" badge. This keeps village shops from being swamped and keeps cancellation rates low.
- **Acceptance SLA:** escalate push, then WhatsApp, then SMS or IVR. On timeout, auto-cancel and **offer the buyer the next nearest shop that has the items**.
- **Capacity:** the read path is served by CDN and ISR for shop pages, Redis H3 caches and replicas.
- **Degradation:** non-critical features (recommendations, rating refresh, AI suggestions) shed load first under feature flags.
- **Pre-scaling:** scheduled from a festival calendar (Diwali, Chhath, Eid, Pongal, harvest months). Load tests target 10× the normal evening peak.

---

## 7. Offline and low-bandwidth strategy

### 7.1 Shop app (local-first)

- **Local store:** Dexie/IndexedDB holds the shop's listings (200–2,500), stock, khata customers and balances, open orders, the last 90 days of bills, and settings and policy (discount limits, credit limits), signed by the server.
- **Write model:** all mutations are **commands** in an outbox `{commandId (UUIDv7), type, payload, deviceId, clientTs, baseVersion}`. The UI updates optimistically.
- **Sync protocol:**
  - **Push:** batched command upload (gzip, up to 50 per request), each idempotent by `(shop_id, idempotency_key)`.
  - **Pull:** a per-shop **change feed** (`shop_change_log` with a monotonically increasing sequence number) fetched by cursor. These are deltas only, with ETags.
  - **Triggers:** on reconnect, every 60 s while online, and through Background Sync where available.
- **Invoice numbering offline:** each device holds its own GST invoice series (for example `D3/2627/000123`). GST allows multiple series per FY, provided each is consecutive and unique (UNVERIFIED: a CA must confirm the format and 16-character limit). Result: no number collisions with no network.

**Conflict policy (decided per entity, not generic last-writer-wins)**

| Entity | Policy | Why |
|---|---|---|
| POS sale / return | Append-only. The server **always accepts** a valid offline sale, even if stock goes negative, and sets `NEG_STOCK` for reconciliation. | The goods have already left the shop, so rejecting the sale corrupts the books. |
| Stock adjustments | Delta commands, which commute. | No lost updates. |
| Udhaar entries | Append-only. The balance is a projection. An offline over-limit sale is accepted and flagged `OVER_CREDIT`, and the owner is notified. | Same reason: the credit was given in the real world. |
| Prices / listing fields | Field-level last-writer-wins with server version. OWNER beats STAFF. Offline POS uses the cached price. The server records `PRICE_DRIFT` if the cached price is older than the current listing version, but does not reject. | Keeps the counter running while making abuse visible. The audit bug (client-trusted price) is closed for **online** orders, which are strictly server-priced, and becomes **auditable** for POS. |
| Online orders | **Server-authoritative.** Accepting requires connectivity; an offline device sees "reconnect to accept". | Reservations must be race-safe. |
| Discounts | The role policy is cached signed and enforced locally. The server re-validates and flags violations. | Fixes "limits only in frontend" while remaining usable offline. |

### 7.2 Buyer app (light, not offline-first)

- **Size:** app shell plus last results cached by the service worker. Data-saver mode is on by default on 2G/3G (detected via the Network Information API, with RTT probes as fallback): no images until tapped, text-first lists.
- **Carts:** persist locally. Orders submitted while offline queue with a visible "will send when online" state, and use an idempotency key so retries never double-order.
- **Maps:** static map images by default; interactive maps are lazy-loaded only on tap (cost and bytes).

### 7.3 Budgets and payload discipline

- JS per route at most 170 KB gzipped. First load at most 500 KB. Thumbnails at most 30 KB (AVIF/WebP via the CDN). Typical API response at most 20 KB, using cursor pagination, sparse fieldsets and Brotli.
- **Fonts:** system fonts plus subsetted Noto for the active script only, lazy-loaded per language.
- **i18n packs:** one language per download, about 20–40 KB each (ESTIMATE).
- **Voice clips:** Opus at 16 kHz, about 10 KB per 5 s.
- **TTS announcements:** stitched on the device from a pre-downloaded phrase pack per language. This works offline at zero cost.

### 7.4 Channel fallbacks

- If the app is unreachable, order alerts fall back to WhatsApp, then SMS or IVR.
- A buyer without data can order on WhatsApp or by phone, and the shop enters it as an ASSISTED order.
- Khata reminders are free by default, sent as a `wa.me` share from the shopkeeper's own WhatsApp (zero platform message cost). Paid API reminders are opt-in.

---

## 8. Security, privacy and compliance design

| Requirement (research) | Design control |
|---|---|
| **DPDP Act/Rules:** notice and consent per purpose, easy withdrawal, rights, 72 h breach report, logs kept at least 1 year, children (most obligations from about May 2027) | `consent_record` ledger (purpose, notice version, language, channel, timestamp). Multilingual notices with an audio option. A rights centre in both apps (access/export, correct, erase, withdraw) backed by an erasure workflow across contexts via a `DataErasureRequested` event. Age declaration at signup; no profiling or targeted marketing for minors. Breach runbook and template. Hash-chained `audit_log` kept for at least 1 year. |
| **Platform is Processor for shop ledgers** | Seller Agreement processor clauses. Strict RLS tenant isolation. **Udhaar data never crosses shops.** Risk hints are computed per shop only. Support access to a shop's data needs a time-boxed `support_access_grant` (owner OTP or ticket) and is fully audited. |
| **Location is personal data** | Coarse storage (H3 r9 or pincode). Precise point only on the order, coarsened after 180 days. No GPS trails; the delivery person's location is shared only while out for delivery and is not stored. |
| **RBI localisation and PA Directions** | Everything in AWS India regions, cross-region DR inside India. **No customer funds held by us.** MVP uses direct-to-shop UPI, cash or COD. Phase 2 uses an RBI-authorised PA's marketplace split, so the PA does merchant KYC and escrow. No card data or Aadhaar numbers stored; tokens only; eKYC only through the PA. |
| **GST: TCS s.52, small-seller enrolment, s.9(5)** | `gst_status` on the shop. Tax invoice vs bill of supply. Per-FY series. GSTR-1/HSN reports. TCS/GSTR-8 module switched on only when platform-collected payments start (Phase 2, after CA sign-off). **No restaurant or cooked-food category** (blocked in the category rules). Enrolment ID required for unregistered sellers once we collect payments (in-state only). |
| **FSSAI** | Category rule `NEEDS_FSSAI`: packaged food cannot be listed online until a licence number and validity are on file. Auto-delist on expiry (`LicenceExpired`). FSSAI number printed on invoices. Offline POS is not gated. |
| **Drugs & Cosmetics** | Pharmacy vertical: full **offline** compliance (batch and expiry, FEFO, H1 register, Schedule X prescriptions kept 2 years, pharmacist details). **Online Rx medicines off behind a flag**, with only reserve-and-pickup for OTC. **Schedule X, narcotics and psychotropics permanently blocked online.** |
| **Legal Metrology** | Declaration fields on `master_product`, shown on listings. Country-of-origin filter (Rule 6(10A), from 1 Jul 2026). MRP cap validated server-side. Loose goods typed as LOOSE with weight units. |
| **Consumer Protection E-Com Rules and Dark Patterns 2023** | Seller-info block on every shop page. Grievance officer published. All-inclusive price before confirm. No fake scarcity, timers or pre-ticked add-ons. A **dark-pattern checklist** is part of the UI review gate in the PR template. Ticket SLA timers of 48 h and 1 month. |
| **IT Rules 2021 / CERT-In** | Report-listing → review → takedown workflow, with 24 h / 15 days / 72 h timers. Amazon Time Sync (NTP) everywhere. ICT logs kept for at least 180 days in India. A 6-hour incident-reporting path is in the on-call runbook. |
| **App security** | OWASP ASVS L2 target. Short-lived JWTs with an audience per app. Rotating refresh tokens with reuse detection. `token_version` revocation (deactivated staff lose access at once). Role never accepted from the client. Server-side RBAC only. Rate limits: OTP per phone, IP, device and ASN, with daily SMS-pumping caps. Helmet, CORS allowlist, CSP. Zod validation on every input. Idempotency keys. Guarded stock updates (oversell fix). Returns validated against the original sale (fix). Phone numbers stored as HMAC blind index plus KMS-encrypted value. Secrets in Secrets Manager. Dependency and container scanning in CI. |
| **Payment fraud (fake screenshots)** | The status "Paid" comes only from a **PSP webhook** (signature-verified, deduplicated in `psp_webhook_inbox`) or from **explicit shopkeeper confirmation**, announced by voice. The UI never accepts a screenshot as proof. |
| **Seller KYC tiers** | T0 POS-only: OTP, photo, pin. T1 online: PAN, penny-drop via PA, GST status. T2 regulated: FSSAI or drug licence. |
| **Hygiene (audit)** | Real `.env` files and demo credentials are removed before `git init`. Any credential that was ever used is rotated. Secret-scanning runs in CI. |

Legal artefacts for launch: Terms, a multilingual Privacy Notice, Seller Agreement, Grievance Policy, Returns/Refunds, and a Prohibited Items list. The architecture assumes all of these exist; their content is for counsel.

---

## 9. AI architecture

**AI Gateway (one module, later one service).**

- Every AI call goes through `ai.invoke(feature, input, {shopId})`.
- It applies, in order: budget check (per feature, per shop per day, global monthly), cache lookup (keyed by input hash, image perceptual hash or barcode), provider routing with cheap-first cascade and fallback, PII minimisation, metering into `ai_request_log` (cost, latency, outcome), and response validation against a zod schema.
- Prompts and models are versioned in a registry. Every feature has a kill-switch flag.

| Feature | Phase | Where it runs | Provider (primary → fallback) | Cost control | Privacy |
|---|---|---|---|---|---|
| Barcode → master SKU | MVP | **On device** (ML Kit via Capacitor; `BarcodeDetector`/zxing-wasm in the PWA), then a DB lookup | None | Free | Product data only |
| **Photo → catalog** (name, brand, size, MRP → match master) | MVP | Async worker job | Embedding match against master images (CPU), then vision LLM (Gemini Flash-class through an India-region endpoint if available, UNVERIFIED) | Barcode first; phash cache; at most 300 photos per shop per day; confirm screen | Low |
| **Voice search / voice cart** (Hindi plus 1 regional) | MVP (limited) | Push-to-talk on device. Opus upload, then ASR, then LLM parse **constrained to retrieved master SKU candidates**, then cart **always confirmed** on screen and by audio | Sarvam Saarika or Bhashini (India) → self-hosted IndicConformer at state scale | About ₹0.13 per 15 s clip (Sarvam, UNVERIFIED rate card); clips **deleted after transcription** by default | Voice is personal data; kept in India |
| TTS announcements ("Naya order ₹240") | MVP | **On device**, from pre-recorded phrase packs | None | Free, works offline | None |
| WhatsApp order bot | MVP | Notifications/Orders adapter plus the gateway for free-text and voice parsing | Same ASR plus LLM | Replies inside the 24 h service window; utility templates only for status | Medium |
| "Reorder last basket" | MVP | SQL | None | Free | Low |
| Bill OCR → stock-in | Phase 2 | Worker | Vision LLM, with a human confirm screen | Per-bill cap; cache by supplier template | Supplier prices are business-confidential |
| Smart reorder (rules: moving average plus festival and harvest calendar) | Phase 2 | Nightly batch | None | Free | Low |
| Udhaar risk hints (shop-private) | Phase 2 | Batch, per shop only | Rules | Free | **High:** never shared across shops; any lender tie-up needs RBI Digital Lending and DPDP review first |
| ML demand forecasting, recommendations, fraud anomalies | Phase 3 | ClickHouse/S3 features, batch training, model served by a worker | Self-hosted (LightGBM-class) | Batch only | Aggregated |
| Voice business assistant ("aaj kitni bikri?") | Phase 3 | Gateway; LLM over the shop's own aggregates through tool calls | LLM | Per-shop daily cap | Medium |
| Support bot (lowers support cost, the Dukaan lesson) | Phase 2 | Gateway; retrieval over the help base | LLM | Deflection metric; human handoff | Low |

**Self-hosting break-even (ESTIMATE)**

- One GPU node in Mumbai (g5/g6.xlarge class, about $1.2/h) costs about ₹77k a month always-on.
- At about ₹30 per audio-hour for managed ASR, self-hosting breaks even at about 2,500 audio-hours a month, which is about 600k 15-second voice queries a month.
- Expect to cross that at the **state stage**. Switch ASR to self-hosted IndicConformer on autoscaled GPU workers then, and keep a managed provider as fallback.
- Constraints:
  - LLM calls must return structured JSON validated by schema.
  - AI never directly mutates money or stock; humans confirm.
  - Prefer India-hosted endpoints for voice and personal data.

---

## 10. Scaling path

**Rule.** Every stage change is driven by **SLO breach or utilisation triggers**, not by calendar. The table lists the default triggers.

| Stage | Footprint | Architecture at this stage | What changes vs previous | SLO / DR |
|---|---|---|---|---|
| **0. Village pilot** | 1 district; 1 village cluster plus 1 Tier-3 town; 50–1,000 shops; up to about 3k orders/day | Modular monolith on ECS Fargate (API ×2, worker ×1). Buyer web and admin. RDS PostgreSQL Multi-AZ (PostGIS, pg_trgm). Redis plus BullMQ. Outbox relay. S3 and CloudFront. LGTM observability. Unleash. Daily snapshots copied to Hyderabad. | Baseline. Field-agent ops. Two pilot languages chosen for the pilot district. Measure on real ₹7–9k phones (PWA vs Capacitor decision for buyers, printer support). | 99.5%. RPO 15 min (PITR). RTO 4 h. |
| **1. District / multi-district** | 1k–10k shops, 3–10 districts | Read replica serves Discovery. H3 Redis caches. ISR shop pages. RDS Proxy. Monthly **partitioning** of sale, sale_line, stock_movement, ledger_entry, order and outbox. Archive partitions older than 13 months to S3 Parquet (queryable via Athena; GST retention of at least 72 months is on S3, to be confirmed by a CA). Autoscaling on queue depth. | Triggers: primary CPU above 60% at peak, discovery p95 above 300 ms, or replica lag affecting UX. Field ops tooling; agent incentives. | 99.9%. RPO 5 min. RTO 1 h. |
| **2. State / multi-state** | 10k–100k shops, 2–4 states | **Aurora PostgreSQL** (writer plus 2–3 readers). **MSK Kafka plus Debezium CDC**, with search and analytics fed from CDC. **ClickHouse** for analytics. **Typesense** for master-catalog search. **Extract** three deployables from the same repo: `discovery-read`, `notifications`, `ai-gateway` (GPU workers). Warm-standby DR in Hyderabad (Aurora Global Database). PA split payments and GST TCS module. ONDC seller adapter (own node or via a certified TSP). | Triggers to extract: independent scaling (discovery about 10× the write QPS), different failure domain (messaging providers), different hardware (GPU), or more than about 3 teams in one deployable. | 99.9% (orders 99.95%). RPO under 1 min. RTO 30 min. |
| **3. National (cells)** | 100k–1M+ shops | **Cell-based architecture:** each cell is a full shop-plane stack (API, workers, Aurora cluster, Redis, Kafka topics) serving a group of states. Cells are homed in Mumbai or Hyderabad, each with a cross-region standby, giving active-active **across cells**. **Global plane:** Identity, master catalog, `cell_directory` (shop to cell, locality to cell), buyer profile, and `buyer_order_index`, all globally replicated. A cell router at the edge resolves `shop_id` to a cell. Discovery near state borders fans out to the cells owning the nearby H3 cells (directory lookup). OpenSearch for custom items. EKS plus KEDA considered. Citus is the alternative if cell operations prove heavy. | Trigger: a single Aurora writer above about 60% at festival peak, or blast-radius policy (no single failure should take out more than 25% of shops). Shops move between cells with a logical-replication runbook, which works because `shop_id` leads every key. | 99.95%. Per-cell RPO in seconds. RTO 15 min. A cell failure affects only its states. |

**Rough throughput assumptions behind the stages (ESTIMATE)**

- 60 digitised bills per shop per day, 2.5 lines each.
- Online orders: 3 per shop per day at pilot, 5 at state, 8 at national.
- Evening and festival peak: 10× the hourly average.

| | 1k shops | 50k shops | 500k shops |
|---|---|---|---|
| Bills per day | 60k | 3M | 30M |
| Peak sync write rate | about 7 commands/s | about 350/s | about 3.5k/s |
| Online orders per day | 3k | 250k | 4M |
| Peak order rate | about 1/s | about 30/s | about 500/s |
| Hot OLTP growth per year | about 40 GB | about 2 TB (with partitioning and archive) | about 20 TB, split across cells |

---

## 11. Rough monthly infrastructure cost (ESTIMATE, ±50%)

**Assumptions**

- AWS India on-demand pricing. Mumbai runs about 30% above us-east-1 (research: db.t4g.medium costs $0.084/h in Mumbai).
- ₹88 = $1.
- Each stage includes staging and DR.
- Volumes come from section 10.
- Savings Plans or reserved instances would cut 25–35% from the 50k stage onward.

| Line item | 1k shops (pilot) | 50k shops (state) | 500k shops (national, 4 cells) |
|---|---|---|---|
| Compute (API, workers, web SSR, admin) | $150 | $2,000 | $15,000 |
| PostgreSQL / Aurora (+storage, I/O, backups) | $175 (t4g.medium Multi-AZ, 100 GB) | $3,400 (r6g.2xl writer + 2 readers) | $30,000 (4 × r6g.4xl clusters) |
| Redis | $60 | $600 | $4,000 |
| Queue / log (BullMQ, then MSK) | incl. in Redis | $700 | $5,000 |
| Search (pg_trgm, then Typesense, then +OpenSearch) | $0 | $400 | $8,000 |
| Analytics (PG rollups, then ClickHouse + S3/Athena) | $0 | $800 | $6,000 |
| S3 + CloudFront + image pipeline | $25 | $1,000 | $8,000 |
| Observability (self-managed LGTM, Sentry) | $80 | $1,500 | $10,000 |
| Networking (NAT, ALB, inter-AZ/region transfer) | $80 | $800 | $5,000 |
| Security (WAF, GuardDuty, KMS, Secrets) | $40 | $500 | $3,000 |
| DR (snapshots, then warm standby, then per-cell standby) | $20 | $1,500 | $12,000 |
| Staging, perf and load environments | $100 | $1,000 | $5,000 |
| AI inference (managed, then self-hosted GPU at state+) | $100 | $1,500 | $8,000 |
| **Infra total / month** | **about $830 (about ₹73k)** | **about $16k (about ₹14 lakh)** | **about $119k (about ₹1.05 Cr); about $80–90k with commitments** |
| **Infra per shop / month** | about ₹73 | about ₹28 | about ₹21 (about ₹15 committed) |

My figures are higher than the tech research's (about $7.5k at 100k shops). The difference comes from the scale-first additions: Kafka, ClickHouse, warm DR, staging and perf environments, and self-hosted observability. Without DR and analytics, the 50k figure falls to about $10k.

**Messaging is the real cost driver.** These figures assume WhatsApp utility at ₹0.115 + 18% GST, 1 WhatsApp message per order (push first), and 2 for 20% of orders through escalation.

| | 1k shops | 50k shops | 500k shops |
|---|---|---|---|
| Messaging per month | about ₹13k | about ₹1.1 lakh/day, about ₹32 lakh/month | about ₹5 Cr/month |

- At 3 WhatsApp messages per order, those numbers triple, which would exceed total infra cost.
- **Policy:** push first; WhatsApp only for confirmed, ready, delivered, or escalation; khata reminders through the shopkeeper's own `wa.me` share (free).
- On a ₹300 average order, 1% commission is ₹3 and the messaging cost is about ₹0.17, which is viable.
- PA fees (about 2% on prepaid orders) are passed through or folded into commission.
- **Cost per shop and cost per order are tracked as SLO-like metrics.**

---

## 12. Top risks and mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | **Cold-start demand**: shops go live but buyers don't come (Dukaan/Bikayi/ONDC pattern) | Churn; marketplace dies | Shop OS has stand-alone value (billing, khata) before any demand. Cluster-by-cluster launch (density over breadth). Shop-to-customer referral (the shop's own khata customers become app buyers). Assisted orders count. GBP sync and WhatsApp catalog sharing for free discovery. **No discount-funded demand.** |
| 2 | Shops don't accept orders fast enough (phone in pocket, Doze kills push) | Cancellations; trust loss | Capacitor app with high-priority FCM, battery-optimisation walkthrough, push → WhatsApp → SMS/IVR escalation, voice announcements, heartbeat-based "open" status, per-shop backlog auto-pause, auto re-route to the next shop. |
| 3 | Offline sync bugs corrupt money or stock | Lost trust, which is fatal for khata | Append-only commands, idempotency keys, per-entity conflict policy, server accepts and flags rather than rejects, Testcontainers chaos tests (dropped and duplicated batches, clock skew), sync-health SLI and dashboards. |
| 4 | Cross-tenant data leak | DPDP penalties up to ₹250 Cr; trust | Prisma tenant extension plus **RLS FORCE**, non-owner DB role, mandatory cross-tenant integration tests in CI, audited break-glass access. |
| 5 | Messaging and AI costs scale faster than revenue | Negative unit economics | Cost metering per shop, per order and per feature; budgets and caps in the AI gateway; push-first policy; free `wa.me` reminders; live provider price switching (WhatsApp auth vs SMS OTP). |
| 6 | Regulatory change (e-pharmacy rules, PA marketplace carve-out, TCS scope, DPDP May 2027, UPI MDR from Oct 2026 UNVERIFIED) | Forced redesign | Category-gating engine and feature flags. Payments phased so we never hold funds. Re-check before each phase gate (Legal checklist). Pharmacy online stays off. |
| 7 | Poor geo data (wrong pins, GPS denied, rural addresses) | Wrong serviceability; failed deliveries | On-site agent pin with an accuracy threshold and geotagged photo; LGD village picker fallback; hub-pickup model removes the need for doorstep addresses in villages; buyer "landmark" free text plus voice note. |
| 8 | Low-end device performance regresses as features grow | Adoption loss in villages | Budgets enforced by Lighthouse CI; monthly device-lab runs on ₹7–9k phones; RUM TTI SLO; code-splitting per role mode. |
| 9 | Premature microservices or ops overload for a small team | Slow delivery; outages | Monolith with enforced module boundaries (eslint import rules plus schema ownership); extract only on the triggers in section 10; ECS Fargate over Kubernetes until national scale. |
| 10 | Catalog quality (ONDC's failure mode) | Bad search; returns | Curated master catalog (barcode, multi-script names, Legal Metrology fields) as a platform asset; photo-to-catalog with a confirm step; curation queue in admin. |
| 11 | Competitive response (JioMart Partner, Khatabook adding a consumer side) | Share loss | Lean into what they can't copy cheaply: shop identity, udhaar-based ordering, hub pickup, non-GST shops welcome, vernacular voice. ONDC compatibility for extra demand. |
| 12 | Festival-spike outage | Revenue and trust loss at peak | Festival-calendar pre-scaling, 10× load tests, load shedding of non-critical features, cell isolation at national scale, game days before Diwali. |

---

## 13. Existing code: KEEP / ADAPT / REMOVE (from the audit)

**Approach.** Start a **fresh monorepo and a fresh Prisma schema with one baseline migration** (enabling PostGIS, pg_trgm and h3). Then port the items below **module by module**, each with its bug fixes and tenant tests. Do not extend the current schema in place. There is no production data to preserve.

| Existing | Verdict | Destination / action |
|---|---|---|
| `backend/src/app.ts`, `server.ts`, `config/env.ts` | **KEEP** | `apps/api`. Add helmet, CORS, rate-limit, request ID, multipart, OTel; new env vars (Redis, S3, SMS, WhatsApp, PA, maps). |
| `plugins/error-handler.ts`, `shared/errors.ts`, `shared/validation.ts` | **KEEP** | Add a stable machine-readable `code` for i18n. |
| `modules/health` | **KEEP** | Extend readiness to Redis and queue. |
| Test harness (`test/setup.ts`, `prisma-mock.ts`, `helpers/app.ts`, vitest config) | **KEEP** | Add a Testcontainers integration tier (tenant isolation, oversell race, geo, sync); `authHeader` gains `shopId`. |
| Tooling (strict TS, eslint, prettier, editorconfig) | **KEEP** | Moves to the monorepo root; add import-boundary lint rules per context. |
| Frontend `api-client.ts`, `query-keys.ts` (add `shopId` as the first segment), `utils.ts`, `currency.ts` | **KEEP** | `packages/ui`, `packages/sync-client`. |
| shadcn/Radix UI kit | **KEEP** | `packages/ui`. Retune for 48 dp targets, larger type, outdoor high contrast, icon plus label. |
| Frontend test harness (server-only alias, fetch stub, withAuth tests) | **KEEP** | Add Playwright mobile, 3G and offline. |
| `lib/prisma.ts` | **ADAPT** | Add tenant extension (AsyncLocalStorage), RLS `set_config` per transaction, read-replica client. |
| `plugins/auth.ts`, `shared/jwt.ts`, `modules/auth` | **ADAPT** | Phone OTP, staff PIN, 15-minute access plus rotating refresh, audiences, `token_version`, **remove client-supplied role**. Keep bcrypt `password.ts` for the PIN and admin. |
| `shared/authz.ts` | **ADAPT** | Permission-based, shop-scoped RBAC as the single source; `/me` returns effective permissions. |
| `shared/audit.ts` | **ADAPT** | Transactional (takes `Tx`), carries shopId and requestId, hash-chained, failures logged; feeds the outbox. |
| `shared/dates.ts` | **ADAPT** | Shop time zone (Asia/Kolkata default) and Indian FY helpers into `packages/domain`. |
| `routes/index.ts` | **ADAPT** | Audience prefixes: `/v1/shop/:shopId/*`, `/v1/buyer/*`, `/v1/public/*`, `/v1/admin/*`. |
| `modules/sales` (FEFO `allocateStock`, transactional sale) | **ADAPT** | POS/Billing context. **Fix:** server pricing or drift flags, guarded decrement, credit limit, idempotency, GST lines, per-device invoice series, pagination. FEFO becomes a pure function in `packages/domain`. |
| `modules/customers` (ledger maths, aging, bill-wise recovery) | **ADAPT (high value)** | Credit Ledger context. Global person plus per-shop `shop_customer`; append-only entries plus balance projection (fixes N+1); harvest due dates; reminders. Drop doctorName/medicalNotes. |
| `modules/inventory`, `modules/purchases`, `modules/suppliers` | **ADAPT** | Catalog plus Inventory contexts. Master catalog, `shop_listing`, optional `stock_lot`; real `PurchaseInvoice`; paginated, shop-scoped. Substitutes move to the pharmacy vertical. |
| `modules/shifts`, `held-bills`, `day-close` | **ADAPT** | Shop- and device-scoped; shop time zone; shifts optional (off for single-person shops); held bills mostly on device. |
| `modules/returns` | **ADAPT (rewrite)** | Validate against the original sale and prior returns; write Return/ReturnItem; compute refund on the server; adjust ledger and shift. |
| `modules/alerts` | **ADAPT** | Scheduled worker writing per-shop notifications through the Notifications router. |
| `modules/users` | **ADAPT** | Shop staff/membership management (invite by phone). |
| Prisma models (16) | **ADAPT (redesign)** | New schema per section 5: shop_id everywhere, paise `bigint`, per-shop composite uniques, UUIDv7, generic product and lots; pharmacy-only fields go to the vertical extension. |
| BFF (`server/api.ts`, `backend.ts`, `env.ts`) | **ADAPT** | Admin console only. Shop and buyer apps call the API directly with typed clients generated from `packages/contracts`. Retire the 37 ad-hoc proxy routes. |
| BFF services and `paginate.ts` (business logic in the BFF) | **ADAPT → move server-side** | Totals, refunds and search move to the backend with cursor pagination and search. |
| `auth.ts` / `proxy.ts` (NextAuth) | **ADAPT** | Admin only (OIDC plus MFA). The buyer app has public routes; the shop app uses its own token storage. |
| POS screen and components (CartItem, PaymentPanel, HeldBills, Shift modals, SaleSuccess, Return) | **ADAPT (best UI asset)** | `apps/shop-app/features/pos`. ProductSearch with scan, voice and favourites grid; UPI QR on screen; IndexedDB queue; split the 419-line page. PrescriptionUpload moves to the pharmacy vertical only. |
| Customers (khata) page | **ADAPT** | Split into components, mobile-first, localised, WhatsApp statement share. |
| Stock pages | **ADAPT** | "Add from master catalog" (scan or search, then price and qty); vertical-aware fields. |
| `print.ts`, `whatsapp.ts`, `stock.ts` helpers | **ADAPT** | Receipt rendered from the shop profile (GSTIN, FSSAI, 58/80 mm, regional fonts, ESC/POS via Capacitor, UPI QR); `wa.me` reminders kept. |
| Hooks (`useShift`, `useHeldBills`, etc.) | **ADAPT** | shopId-aware; persisted query cache; notifications from the backend instead of localStorage. |
| App shell (Sidebar, Topbar, layouts, providers) | **ADAPT** | Mobile bottom-tab shell, i18n, shop switcher, offline indicator, per-instance QueryClient with 2G/3G-friendly retry. KpiCard kept. |
| Dashboard, sales and alerts pages | **ADAPT** | One simplified shopkeeper home: New bill, Add stock, Khata, Online orders, today's totals. |
| Theming / Tailwind | **ADAPT** | Single Tailwind v4 CSS theme; new brand. Delete the dead `tailwind.config.ts`. |
| `next.config.mjs` | **ADAPT** | Dev origins from env; security headers; image optimisation; i18n. |
| Frontend validations | **ADAPT** | Become `packages/contracts` shared with the API. |
| Old migrations | **REMOVE** | Replaced by a fresh baseline. |
| Seeds and scripts (`seed*.ts`, `addUser.js`, `addStock.js`, `smoke-api.ts`) | **REMOVE** | New tenant-aware fixtures: shops at village, T3 and T1 geo points, multi-vertical master catalog. Rewrite the smoke test. |
| `modules/dashboard`, `modules/reports` | **REMOVE** | Wrong maths. Rebuild on rollups and ClickHouse with correct stock value and COGS, plus GSTR-1/HSN. Keep the endpoint list as the spec. |
| Stub modules: `payments`, `prescriptions`, `expenses`, `settings` | **REMOVE** | Replaced by Payments context, pharmacy vertical, an optional expenses ledger, and ShopProfile/Settings. |
| `lib/permissions.ts`, discount-approve route, `types/navigation.ts` | **REMOVE** | Permissions come from the backend `/me`; discount approval enforced on the server. |
| 9 placeholder `ModulePageTemplate` pages; pharmacy landing and signup | **REMOVE** | New buyer home (nearby shops) and a real onboarding wizard (OTP, shop details, map pin, category, optional KYC). |
| Unused deps (uploadthing ×2, @react-pdf/renderer, @zxing/library, react-barcode, numeral) | **REMOVE** | Re-add a scanner deliberately (ML Kit or zxing-wasm). Pin or track next-auth beta. Reassess recharts and react-table for low-end phones. |
| `backend/.env`, `frontend/.env`, `.env.example` demo credentials, `coverage/`, `tsbuildinfo` | **REMOVE before `git init`** | Rotate anything that was real. Add secret scanning and a `.gitignore` audit. |
| `login/page.tsx` | **ADAPT** | Phone plus OTP, optional staff PIN, large localised inputs. |
| README | **ADAPT** | Rewrite for the new platform. |

**Recommended build order**

Each step is one module, shipped end to end with tests, and gated for approval.

1. Foundation: monorepo, CI, infra-as-code, observability, Identity & Tenancy with OTP, RLS and outbox.
2. Shop Onboarding plus master Catalog.
3. Inventory plus POS/Billing (offline).
4. Credit Ledger (khata).
5. Discovery plus Orders plus Fulfilment (pickup, self-delivery, hub).
6. Notifications escalation plus voice announcements.
7. Ratings and Grievance.
8. Buyer PWA.
9. AI MVP: photo-to-catalog, voice search, WhatsApp bot.
10. Phase 2: PA payments, TCS, bill OCR, ONDC.

This order makes the shop OS useful on its own before the marketplace depends on it, in line with principle 1.

---

*Open items to confirm before freezing the design:*
- A CA on GST: per-device invoice series format, TCS scope for direct-to-shop UPI, and record retention.
- Counsel on the PA marketplace carve-out.
- India-region availability of the chosen LLM endpoints.
- Meta's INR rate card and any change to service-message charges from Oct 2026.
- The UPI MDR change from Oct 2026.
- A PostGIS plus H3 benchmark on 100k seeded shops.
- Measured PWA vs Capacitor performance and printer support on target devices.
