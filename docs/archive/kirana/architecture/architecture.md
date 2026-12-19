> Final recommended architecture (CTO review board synthesis), 2026-12-19. Status: PROPOSED, awaiting client approval at the Phase 0 gate.

# CTO Architecture Review Board: MMS re-scope (village-first hyperlocal commerce)

**Chair:** CTO | **Date:** 19 Dec 2026 | **Status:** Decision record for the Phase 3 (Architecture & Design) gate. Nothing gets built or deleted until the client approves.

**Inputs:** five research packs (market, competition, technology, legal, UX/AI), the codebase audit, and three proposals: **Lean** (cost-first), **Scale** (scale-first) and **Offline** (Bharat-first, offline-first).

**Labels:** ESTIMATE = my own calculation. UNVERIFIED = carried over from research and still needs confirming.

I checked the audit paths against the folder. The backend has 19 modules, there are 4 migrations, `.env` files and `coverage/` exist in both apps, `.github/modernize` is empty, and `docs/company/operating-model.md` exists. Everything matches the audit.

---

## A. Score table and decision

### A.1 Scores (1–10)

| Criterion | Weight | Lean | Scale | Offline |
|---|---|---|---|---|
| Village-shop fit | 20% | 8 | 7 | **9** |
| Tier-1/2/3 coverage | 10% | 7 | **9** | 8 |
| Time-to-MVP | 10% | **9** | 5 | 7 |
| Scalability | 10% | 7 | **10** | 8 |
| Cost efficiency | 10% | **10** | 5 | 7 |
| Offline / low-bandwidth | 15% | 8 | 8 | **10** |
| Compliance safety | 10% | 9 | 9 | 9 |
| AI-readiness | 5% | 8 | **9** | 8 |
| Buildability (small AI-assisted team) | 10% | **9** | 5 | 7 |
| **Unweighted total (of 90)** | | **75** | 67 | 73 |
| **Weighted score (of 10)** | | **8.30** | 7.35 | **8.30** |

**One-line rationale per criterion:**

- **Village-shop fit.**
  - Offline adds stock-confidence states, village runs, the "Gaon ki dukaan / Shahar se mangao" split, Mitra mode, non-evictable storage and encrypted local backup.
  - Lean is solid, but it is a PWA, so browser storage can evict khata data.
  - Scale has the same ideas but is tuned for spikes, not sparse villages.
- **T1/2/3 coverage.**
  - Scale adds per-shop backpressure, festival pre-scaling and heartbeat-based "open" status, which matter most in dense T1/T2.
  - Offline and Lean cover the tiers through radius defaults only.
- **Time-to-MVP.**
  - Lean starts with one database and no Redis, search cluster or Kafka.
  - Offline adds a Capacitor build and a sync framework in M0.
  - Scale brings Redis, Unleash, self-managed LGTM and self-hosted Sentry into the pilot.
- **Scalability.**
  - Scale has the most complete path: PK `(shop_id, id)`, `cell_id`, a buyer order index, CDC, and named extraction triggers.
  - Offline has geographic cells.
  - Lean has cells too, but its pilot is single-AZ.
- **Cost efficiency (infra per shop per month at 1k shops).**
  - Lean about ₹26; Offline about ₹44; Scale about ₹73 (all ESTIMATE).
- **Offline.**
  - Offline has the most rigorous protocol: domain commands, a `row_version` pull feed, HLC, per-entity conflict table, delta stock counts, ID remap, and a per-device invoice series.
  - The other two cover the essentials.
- **Compliance.** All three map DPDP, IT Rules, CPA, GST, FSSAI, D&C, Legal Metrology and RBI controls equally well. Scale adds a hash-chained audit log and support-access grants.
- **AI-readiness.** All three use the same gateway pattern. Scale adds a prompt/model registry and constrained retrieval for voice-to-cart.
- **Buildability.**
  - Lean: fewest moving parts.
  - Offline: one shop codebase, but sync is hard engineering.
  - Scale: too much operations work for a small team at pilot.

### A.2 Decision

**The spine is the Offline (Bharat-first) proposal.** It ties Lean on the weighted score, and the tie goes to it because it scores highest on the client's primary target (village shops) and on the hardest constraint to retrofit (offline). Infra can be cut later. A sync model and storage durability cannot easily be added after the fact.

**Grafted from Lean:**
- Postgres-first infra at the pilot: pg-boss plus outbox, pg_trgm, no Redis or search cluster until a trigger fires.
- Postgres schema per module, with import boundaries enforced by dependency-cruiser.
- Discovery responses cached at the edge, keyed by H3 cell.
- Stock reserved when the shop **accepts** the order, not when the buyer places it.
- Metered cost gateways with per-shop budgets and kill switches.
- A monetisation guardrail: the online-order fee must cover messaging cost.
- An explicit "not in MVP" list.

**Grafted from Scale:**
- Shard-ready keys: PK `(shop_id, id)` plus `cell_id` and `state_code` on `shop`.
- Availability buckets: `AvailabilityChanged` is published only when IN, LOW or OUT changes.
- Two-step search: text resolves to `master_product_id`s, then a geo availability join.
- Per-shop backlog auto-pause, and heartbeat-based "open" status.
- `buyer_order_index` projection.
- CloudEvents envelope with inbox deduplication.
- Hash-chained audit log and `support_access_grant`.
- SLOs per journey, named extraction triggers, and festival pre-scaling.

**Rejected:**
- Scale's pilot-stage Kafka/ClickHouse/Unleash/self-hosted LGTM (operations load).
- Lean's single-AZ production database (orders are the "fast selling" promise, and Multi-AZ costs only about $40 a month more).
- Lean's Cloudflare-in-front (we keep the edge all-AWS: CloudFront plus AWS WAF, one vendor, and a cleaner residency story). CDN egress is minor because the master-catalog images are shared.
- Lean's "PWA only" shop app (eviction risk to khata data).

---

## B. Final architecture

### B.1 Principles (binding; any deviation needs a new ADR)

1. **The counter never stops.** Billing, khata and stock work fully offline. The device runs the shop day to day, and the server holds the final record.
2. **Shop OS first; the marketplace is a by-product.** Every product a shop bills becomes a listing with zero extra effort. Khata is the daily-use hook.
3. **Bharat-first UX.** Every action is icon + local label + optional audio. Language is chosen on the first screen. Every flow has an assisted path (Mitra, shopkeeper-on-behalf, WhatsApp).
4. **One order core for all channels:** APP, WEB, WHATSAPP, ASSISTED, and later IVR and ONDC. States are Beckn-aligned.
5. **Asset-light and money-light.** No inventory, no fleet, and no customer funds held by us.
6. **One deployable, hard module boundaries, tenant- and cell-ready data.** Extract services only when a trigger fires.
7. **Postgres-first.** New infrastructure only when a measured trigger fires.
8. **Compliance as code:** category gating, consent ledger, hash-chained audit, India-only data.
9. **Every paid call is metered.** WhatsApp, SMS, AI, maps and the payment gateway each sit behind a provider interface with budgets and a kill switch.
10. **Performance budgets enforced in CI:**
    - Buyer route: 170 KB or less of initial JS (gzip), 500 KB or less on first load, TTI of 5 s or less on a 4 GB phone over slow 4G.
    - Shop app: shell under 250 KB, cold start under 3 s on a 3 GB phone.

### B.2 System context

```
 Shopkeeper/Staff ─┐
 Delivery boy ─────┤  DUKAAN app (React+Vite, Capacitor Android + PWA, offline-first)
 Dukaan Mitra ─────┘   modes: Owner | Staff | Delivery | Mitra
 Buyer (T1..village) ─ BAZAAR (Next.js 16 PWA, SSR shop pages, TWA later)
 Buyer w/o app ─────── WhatsApp (Cloud API adapter) / assisted order via shop
 Feature phone ─────── IVR/123PAY adapter (Later)
 Ops/Support/Legal ─── OPS CONSOLE (Next.js, internal, SSO+WebAuthn)
            │
   CloudFront + AWS WAF (India edges)  ── S3 public media (WebP/AVIF ≤30 KB), PMTiles map tiles
            │
   API (Fastify 5 modular monolith)  +  WORKER (same codebase: pg-boss jobs, outbox relay, schedulers)
            │
   PostgreSQL 17 + PostGIS + pg_trgm (RDS Multi-AZ, ap-south-1)   S3 private (KYC, Rx, voice) SSE-KMS
   DR: ap-south-2 Hyderabad
 Providers (behind interfaces): OtpSender, MessageChannel (WhatsApp Cloud API, 2 DLT SMS vendors, FCM),
   PaymentProvider (UPI intent/QR to shop VPA; PA split later), MapProvider (Ola/Google/Mappls),
   AiProvider (Bhashini/Sarvam/Gemini-class; AI4Bharat self-host later), GSP (GSTIN verify), LGD+pincode data
 Later: ONDC via TSP → own node, Google Business Profile sync, DigiDukaan/B2B, 3PL (T1 only)
```

- **No rider app.** Delivery is a mode in Dukaan: assigned orders, call buyer, `geo:` deep link, delivery OTP, cash collection.
- **No separate agent app.** Mitra is a mode in Dukaan, which adds geo-tagged photo, KYC-lite capture and agent attribution.

### B.3 Bounded contexts

Each context gets its own Postgres schema and a `modules/<ctx>/{routes,schema,service,repo,index.ts}` folder. Contexts talk only through public service calls or outbox events.

| # | Context | Owns | Phase |
|---|---|---|---|
| 1 | Identity & Access | person, device, session/refresh, otp_challenge, shop_membership, permissions, consent_record, dsr_request | P0 |
| 2 | Shop & Onboarding/KYC | shop (geo, tier, cell), hours, fulfilment modes, UPI VPA, kyc tier 0/1/2, licence (GST/enrolment/FSSAI/drug), seller undertaking, agent visit | P0–P1 (T0), P3 (T1), P5 (T2) |
| 3 | Sync (platform) | op_log, change feed (`row_version`), device health | P0 |
| 4 | Credit Ledger (Khata) | shop_customer, ledger_entry (append-only), balance projection, due policy, reminder_log | **P1** |
| 5 | Catalog & Category Rules | master_product, category tree + rule, shop_product, local/loose items, MRP cap, gating engine | P2 |
| 6 | Inventory | stock_item, stock_lot (optional), stock_movement (append-only), reservation, purchase_invoice, supplier | P2 (purchases P4) |
| 7 | POS / Billing | bill, bill_line (GST split), bill_payment, invoice_series (per device × FY), return, held bill, shift (optional), day_close, receipts | P2 |
| 8 | Discovery & Search | shop_public, listing_public (no PII), H3 caches, ranking | P3 |
| 9 | Orders | cart, order, order_line, order_event, buyer_order_index | P3 |
| 10 | Payments | payment_intent, webhook inbox, (later) settlement, refund, commission ledger | P3 direct / P5 PA |
| 11 | Fulfilment | delivery_task, handover OTP, cash collected; village_run and hub_point later | P3 / P4 |
| 12 | Notifications | template (i18n + DLT ID), routing and escalation, delivery_attempt, message_cost | P0 (OTP) → P3 |
| 13 | Trust & Grievance | rating, shop_reputation, listing report/takedown, grievance_ticket with legal timers | P3-lite → P4 |
| 14 | Analytics | daily_shop_rollup, GST/HSN reports, platform KPIs, cost per shop | P2-lite → P4 |
| 15 | AI Gateway | ai_call log, quotas, cache, provider registry | P2 |
| 16 | Admin/Ops | KYC queue, catalog curation, flags, agents, support_access_grant, audit viewer | P0-thin → grows |
| 17 | Vertical: Pharmacy | pharmacy_product_ext, H1 register, Schedule X Rx (2 years), pharmacist on record | P5 (offline only) |
| 18 | Integrations | ONDC adapter, GBP sync, IVR, B2B procurement | P6 |

### B.4 Tech stack

Versions are the current major at Phase 0, pinned in the lockfile.

| Layer | Choice |
|---|---|
| Repo | pnpm workspaces + Turborepo. `apps/{api,worker,dukaan,bazaar,console}`, `packages/{contracts,domain,i18n,ui,sync-core,config}`, `infra/` |
| Runtime | Node.js 24 LTS, TypeScript 5.x strict, ESM |
| Backend | Fastify 5 (kept), with @fastify/helmet, cors, rate-limit, multipart, request-id |
| ORM / SQL | Prisma 7 (multiSchema) for CRUD. TypedSQL / `$queryRaw` in reviewed repo files for PostGIS, guarded stock updates, reports and RLS |
| Database | PostgreSQL 17, PostGIS 3.5, pg_trgm, unaccent, pg_partman (from P4), on RDS Multi-AZ in ap-south-1 |
| Geo | PostGIS `geography(Point,4326)` + GiST, `ST_DWithin`, KNN `<->`, `ST_Covers`. H3 r7/r8/r9 computed in the app (h3-js) and stored as bigint. No dependency on the h3-pg extension. |
| Jobs / events | pg-boss + transactional outbox, CloudEvents envelope, consumer inbox dedupe. Redis (ElastiCache/Valkey) and BullMQ only on the P4 trigger. |
| Search | pg_trgm + tsvector over master-catalog names pre-transliterated with IndicXlit. Typesense (master-catalog text only) on the state-scale trigger. |
| Shop app | React 19 + Vite, TanStack Query/Router, Dexie (IndexedDB), Workbox. **Capacitor Android** (target under 10 MB): ML Kit barcode, Bluetooth ESC/POS, FCM, SMS auto-read, durable storage. Same build also ships as a PWA. |
| Buyer app | Next.js 16 App Router (React Server Components), PWA, ISR shop pages, TWA later |
| Ops console | Next.js 16 + shadcn. BFF pattern kept. Backend tokens held in an httpOnly cookie. No NextAuth. |
| UI / i18n | shadcn/Radix in `packages/ui`, tuned for rural phones. FormatJS ICU catalogs, one lazy bundle per language (about 20 KB). Android system Noto fonts. Backend returns stable error `code`s. |
| Contracts | zod in `packages/contracts`, generating OpenAPI and typed clients |
| Domain lib | `packages/domain`: paise money, GST maths, FEFO, aging, Indian FY and shop timezone. Runs both on device and on the server. |
| Maps | MapLibre + self-hosted Protomaps India PMTiles on CloudFront (pin drop). Static images in buyer views. `geo:` deep links for navigation. `MapProvider` for autocomplete and reverse geocode. |
| Storage / CDN | S3 ap-south-1 + CloudFront. sharp image worker producing WebP/AVIF thumbnails at 96 px (about 6 KB) and 320 px (≤30 KB). Signed URLs for private media. |
| Hosting | AWS ap-south-1 primary, ap-south-2 DR. ECS Fargate on Graviton (api ×2, worker ×1, bazaar ×1, console ×1). IaC in OpenTofu/Terraform. |
| CI/CD | GitHub Actions: lint, typecheck, Vitest unit (kept Prisma-mock harness), Testcontainers PostGIS integration (tenant isolation, oversell, geo, sync chaos), Playwright (mobile viewport, slow-4G, offline), Lighthouse CI and bundle gates, dependency-cruiser, secret scanning, CodeQL/Trivy. Blue/green on ECS. Staged APK rollout. |

### B.5 Data model

**Conventions**
- UUIDv7 IDs generated on the client.
- Money as `bigint` paise.
- Quantities in milli-units (bigint) so loose goods can be sold by weight.
- `timestamptz` plus a `business_date` derived from the shop's timezone. The Indian FY drives invoice series.
- Append-only tables: `stock_movement`, `ledger_entry`, `order_event`, `audit_log`, `consent_record`.
- Every syncable table has `row_version` (a global sequence) and `deleted_at` tombstones.
- Tenant tables use `PRIMARY KEY (shop_id, id)`, and every index leads with `shop_id`.
- Partition monthly from P4: bill, bill_line, stock_movement, ledger_entry, order, order_event, audit_log.

**Core entities (abridged)**

```
identity.person(id, phone_hash UNIQUE, phone_enc, name, lang, age_band, status, token_version)
identity.shop_membership(shop_id, person_id, role OWNER|MANAGER|STAFF|DELIVERY|AGENT_TEMP, pin_hash, active)
identity.consent_record(person_id, purpose, notice_version, lang, channel, granted_at, withdrawn_at)
shop.shop(id, cell_id, state_code, name_i18n, slug, verticals[], status, tier VILLAGE|T3|T2|T1,
          location geography(Point), location_accuracy_m, h3_r7, h3_r9, lgd_code, pincode,
          pickup_radius_m, delivery_radius_m, service_polygon NULL, run_villages[], hours, tz,
          upi_vpa, gst_status REGISTERED|ENROLLED|UNREGISTERED, gstin|enrolment_id, kyc_tier,
          online_enabled, accept_sla_sec, max_backlog, last_heartbeat_at)
shop.licence(shop_id, id, type FSSAI|DRUG_20|DRUG_21|GST, number, valid_to, verified_at)
ref.admin_area(lgd_code, level, parent, name_i18n, centroid, tier)   ref.pincode(code, centroid)
catalog.category(id, parent_id, names_i18n, rule OPEN|NEEDS_FSSAI|OFFLINE_ONLY|BLOCKED_ONLINE)
catalog.master_product(id, gtin, hsn, gst_rate_bp, brand, names{hi,en,latn,..}, search_terms,
          unit, pack_size, lm_declarations, country_of_origin, regulatory_class, images[])
catalog.shop_product(shop_id, id, master_product_id NULL, local_name, price_paise, mrp_paise
          CHECK(price<=mrp), is_loose, track_lots, stock_qty_milli, reorder_level, listed_online,
          availability IN|LOW|OUT, row_version)
inventory.stock_lot / stock_movement(type, qty_delta_milli, unit_cost_paise, ref_type, ref_id, op_id, device_id)
billing.invoice_series(shop_id, device_id, fy, prefix "A1/26-27/", next_no)
billing.bill(shop_id, id, series, number, doc_type TAX_INVOICE|BILL_OF_SUPPLY, channel POS|ONLINE|ASSISTED,
          shop_customer_id, order_id, totals, client_totals, flags NEG_STOCK|PRICE_DRIFT|OVER_CREDIT,
          device_time, server_time, op_id UNIQUE(shop_id, op_id))
billing.bill_line(.., hsn, gst_rate_bp, cgst, sgst, igst, lot allocations)
billing.bill_payment(mode CASH|UPI_DIRECT|KHATA|PA|CARD, amount, ref, confirmation_source SHOPKEEPER|PSP_WEBHOOK)
billing.return/return_line(bill_line_id FK, qty <= sold - returned)   day_close UNIQUE(shop_id, business_date)
khata.shop_customer(shop_id, id, person_id NULL, name, phone_hash, credit_limit_paise,
          due_policy MONTHLY|HARVEST|CUSTOM, balance_paise (projection))
khata.ledger_entry(shop_id, id, shop_customer_id, kind OPENING|CREDIT_SALE|PAYMENT|ADJUST, amount_paise, bill_id, due_date, op_id)
discovery.shop_public / listing_public(shop_id, master_product_id, price, availability, stock_fresh_at, location, h3_r7, regulatory_class)
orders.order(shop_id, id, buyer_person_id|shop_customer_id, channel, state, fulfilment_type
          PICKUP|DELIVERY|VILLAGE_RUN|HUB_PICKUP, delivery_point_enc, delivery_h3_r9,
          payment_mode COD|UPI_DIRECT|KHATA|PA, totals, accept_by, idempotency_key)
orders.order_line (server-priced snapshot), order_event, buyer_order_index(person_id, order_id, shop_id, cell_id, state)
payments.payment_intent(status CREATED|SHOP_CONFIRMED|PSP_CONFIRMED|FAILED), webhook_inbox(provider, event_id UNIQUE)
notify.message(.., channel, template, status, cost_paise)   ai.ai_call(feature, provider, units, cost_paise, cache_hit)
platform.outbox, inbox, feature_flag, audit_log(.., prev_hash, hash)   ops.grievance_ticket, takedown, support_access_grant
```

**Tenancy**
- Layer 1 is `withShop(shopId, fn)`: a Prisma `$transaction` that runs `set_config('app.shop_id', $1, true)`.
- Layer 2 is RLS `ENABLE` + `FORCE` with `USING` and `WITH CHECK`, accessed through a non-owner database role.
- Orders carry a second policy that lets the buyer see their own orders.
- Discovery reads only the public projections, through an `app_public` role.
- A cross-tenant test suite is mandatory for every route.

### B.6 Discovery and geo

- **Locating the buyer, in fallback order:**
  1. GPS, if accuracy is 500 m or better.
  2. Village/ward picker (LGD + pincode, cached offline).
  3. The shop link the buyer came from.
  4. The last location used.
- **Storing buyer location:** the profile keeps only H3 r8. A precise point exists only on the order (encrypted) and is coarsened 180 days after completion.
- **Shop pin:** captured on site. Accuracy worse than 50 m is rejected. A geo-tagged photo is required.
- **Serviceability defaults by tier.** Each shop can change them with a slider.

  | Tier | Own delivery | Pickup / visibility | Adaptive cap |
  |---|---|---|---|
  | T1 | 2 km | 3 km | 5 km |
  | T2/T3 | 4 km | 8 km | 15 km |
  | Village | 8 km | 15 km | 25 km + village run / hub |

  - An optional polygon is checked with `ST_Covers`.
  - Village runs match on `buyer_lgd ∈ run_villages`.
- **Query path:**
  1. Candidate shops: `ST_DWithin` with a constant tier-max radius (so the GiST index is used), per-shop radius as a recheck, KNN order, LIMIT 60.
  2. Text or voice resolves to `master_product_id`s through pg_trgm over Devanagari, Roman and English terms.
  3. Index-only availability join on `listing_public`.
  4. Local (non-master) items use trigram match within the candidate shops only.
- **Adaptive radius:** step ×1.5–2 until there are at least 5 shops, or at least 3 with stock. In villages, results come in two sections: "Gaon ki dukaan" and "Shahar se mangao".
- **Stock confidence:**
  - Live (synced under 15 min ago and above the safety buffer): "In stock".
  - Recent (under 24 h): "Likely available".
  - Stale: "Shop will confirm".
  - No heartbeat for 2 h: "may respond slowly". For 24 h: dropped from delivery results.
- **Ranking:** proximity + stock confidence + open-now + reliability (acceptance %, prep time) + Bayesian rating + fulfilment fit + a "your khata shop" boost. Weights are set per tier. There is no paid placement in the MVP; when it arrives it is labelled.
- **Caching:** discovery responses carry no personal data and are cached at CloudFront for 60 s, keyed by `(h3_r8, query, category, lang)`. Shop pages use ISR (5 min), purged on `ListingChanged`.
- **Fast selling:**
  - Auto-accept for connected shops.
  - Voice announcement of new orders.
  - Escalation ladder: push, then WhatsApp interactive Accept/Reject button after 3 min, then SMS/IVR after 8 min.
  - Auto-cancel on SLA (15 min urban, 45 min village) and offer the next-nearest shop with stock.
  - Per-shop backlog auto-pause (default 5 unaccepted in villages).
  - Reorder last basket; pre-order before a trip.
- **ETA:** straight-line distance × road factor (1.3 urban, 1.5 rural) + measured prep time. No routing API.

### B.7 Offline and sync

- **On the device (Dexie):**
  - catalog, stock, customers and balances, recent ledger entries, 90 days of bills, the outbox, sync meta, and voice phrase packs.
  - Budget: under 50 MB for a 600-SKU shop (ESTIMATE).
  - Capacitor storage is durable. The PWA build calls `navigator.storage.persist()`.
  - An encrypted daily local backup is written to the device.
- **Push:** `POST /sync/push`, with batches of up to 50 domain commands:
  - Commands: `CreateBill`, `RecordPayment`, `AddLedgerEntry`, `AdjustStockDelta`, `UpsertProductFields`, `CreateCustomer`.
  - Each carries `opId` (UUIDv7), `deviceTime` and an HLC.
  - Each is applied in order, in its own transaction, idempotently via `op_log`.
  - Each returns `applied`, `rejected(code)` or `transformed`.
- **Pull:** `GET /sync/pull?cursor=row_version`, pages of 500 or fewer, Brotli, ETag.
- **Sync triggers:** app start, reconnect, every 10 queued ops, an FCM nudge, and every 5 minutes while online. Backoff with jitter. 30 s timeout.
- **Conflict policy:**

  | Data | Rule |
  |---|---|
  | Offline bills | Always accepted. Stock may go negative, flagged `NEG_STOCK`. |
  | Invoice numbers | Per-device series, so no collisions. |
  | Ledger entries | Append-only and commutative. |
  | Over-limit credit | Accepted and flagged `OVER_CREDIT`. |
  | Price / listing fields | Per-field last-writer-wins by HLC; OWNER beats STAFF. |
  | Stock counts | Sent as deltas, not absolute values. |
  | Duplicate customer phone | Server merges and returns an ID remap. |
  | Online-order accept, settings, staff, KYC | Server-authoritative, network required. Fallback: the WhatsApp button. |
  | Online stock | Guarded `UPDATE ... WHERE qty - reserved >= :n` at **accept**. |

- **Server trust while offline:** the server re-prices every op from `shop_product` and the role discount policy. It stores both the client and server totals, accepts small drift with a `PRICE_DRIFT` flag, and flags violations. This fixes audit bugs (a) and (b) without blocking the counter.
- **Buyer app:** light, not offline-first. Local cart, offline-queued submit with an idempotency key, data-saver mode on 2G/`saveData`, text-first lists.

### B.8 Security and compliance

- **Authentication:**
  - Phone OTP: WhatsApp authentication template first, SMS after 30 s, Android auto-read.
  - OTP limits: 3 per 15 min and 10 per day per phone, plus limits per IP and device. WAF bot rules guard against SMS pumping.
  - 15-minute JWT with an audience per app. Rotating, device-bound refresh tokens (90-day sliding) with reuse detection.
  - `token_version` for instant revocation. 4-digit staff PIN, verified locally offline (PBKDF2).
  - Ops: SSO + WebAuthn and step-up auth.
  - **No role ever comes from the client.**
- **Authorization:** shop-scoped permissions on the server only. `/me` returns the effective permissions, and the frontend `permissions.ts` is deleted.
- **Data protection:**
  - KMS encryption at rest. Phone numbers stored as an HMAC blind index plus an encrypted value. Envelope encryption for PAN, licences and addresses.
  - No card data and no Aadhaar.
  - Voice clips are deleted after transcription.
  - Logs are redacted (existing redaction kept).
- **Audit:** append-only, hash-chained, written **inside** the business transaction. `support_access_grant` for break-glass access.
- **Compliance mapping:**
  - **DPDP:** consent ledger, multilingual notices, rights centre, breach runbook (72 h), logs kept 1 year or more, no profiling of minors. The platform is fiduciary for buyer data; it is **processor** for khata data, which never crosses shops.
  - **IT Rules / CERT-In:** grievance officer, 24 h / 15 d / 72 h timers, 6-hour incident path, NTP-synced logs kept 180 days or more in India.
  - **CPA E-Commerce Rules and Dark Patterns:** seller-info block, all-inclusive price, no fake scarcity, dark-pattern checklist in the PR template.
  - **GST:** tax invoice vs bill of supply, per-device FY series, HSN. TCS only when we collect payments.
  - **FSSAI / D&C / Legal Metrology:** handled by the category gating engine.
  - **RBI:** India-only hosting, and we never hold funds.

### B.9 AI

- `ai.invoke(feature, input, {shopId})` runs, in order: budget check, cache, cheapest-first provider routing with fallback, PII minimisation, zod-validated JSON output, and metering.
- Every feature has a kill switch. AI never mutates money or stock without a human confirming.
- **MVP AI:**
  - Barcode to master product (on device).
  - Photo to catalog (vision LLM, confirm screen, one call per new GTIN platform-wide, cached; at most 300 photos per shop during onboarding).
  - Pre-recorded TTS phrase packs (offline, ₹0).
  - Push-to-talk voice search in Hindi + 1 regional language (Bhashini or Sarvam, clips of 8 s or less; the LLM may only pick from retrieved candidate SKU IDs; the cart is always read back).
  - Reorder last basket (SQL).
- **V1:** WhatsApp voice-note to cart, rule-based smart reorder, shop-private khata hints, support bot.
- **V2:** bill OCR to stock-in.
- **Later:** ML forecasting, recommendations, fraud anomaly models, voice insights assistant.
- **Self-hosting:** move to AI4Bharat IndicConformer/IndicXlit when ASR API spend exceeds about 2× the cost of a Mumbai GPU node, expected at state scale (ESTIMATE).

### B.10 Observability and operations

- OpenTelemetry SDK across API, worker and the outbox (`traceparent` in the event envelope).
- **Pilot:**
  - CloudWatch logs (30 days hot) plus an S3 archive kept 400 days, which covers CERT-In and DPDP.
  - CloudWatch metrics and ADOT/X-Ray traces, all in region.
  - Self-hosted GlitchTip with PII scrubbing.
- **District onward:** self-managed Grafana LGTM in Mumbai.
- **Client telemetry** to our own endpoint: web-vitals, sync lag, outbox depth, failed ops, app version, storage-persist status.
- **SLOs per journey:**
  - Bill sync success ≥99.9%.
  - Discovery p95 ≤300 ms at origin.
  - Order accept within SLA ≥85%.
  - OTP delivered within 30 s ≥98%.
- **Unit-economics metrics:** cost per shop and cost per order, broken down by messaging, AI and infra.
- **Scaling triggers:**

  | Stage | Change | Trigger |
  |---|---|---|
  | Pilot (50–1k shops) | Monolith; RDS Multi-AZ small; pg-boss; no Redis | — |
  | District (1k–10k) | Read replica for discovery, Redis for rate limits and hot H3 cells, partitioning, Hyderabad warm standby | DB CPU above 60% at peak, discovery p95 above 300 ms, or outbox lag above 30 s |
  | State (10k–100k) | Typesense, ClickHouse or S3+Athena analytics, extract `discovery-read`/`notifications`/`ai-gateway`, GPU ASR | Discovery read rate about 10× the write rate, or GPU needs |
  | National | Geographic cells, with a global plane for identity, master catalog, cell directory and buyer order index | Writer above 60% at festival peak, or blast-radius policy |

- **Infra cost at the pilot:** about $400–500 a month (about ₹35–45k), about ₹40 per shop at 1k shops, falling to about ₹15–18 at 50k (ESTIMATE). Messaging, not servers, is the main variable cost, so the online-order fee (about 1% of online GMV, or a capped flat fee) must cover it. Core POS and khata stay free.

---

## C. Architecture Decision Records

**ADR-001: Modular monolith plus worker, one codebase**
- **Decision:** Fastify 5 API and a worker process from the same repo. Each context has its own Postgres schema. Boundaries are enforced by dependency-cruiser.
- **Context:** small AI-assisted team; one-module-at-a-time delivery; scale needs come later.
- **Alternatives:** microservices from day one (Scale's long-term shape); a shapeless monolith.
- **Consequences:** fast delivery and simple operations. Services are extracted only on the triggers in B.10. Requires discipline on outbox events and no cross-schema joins.

**ADR-002: Fresh monorepo and fresh schema; legacy code is reference only**
- **Decision:** pnpm + Turborepo monorepo with one new Prisma baseline migration (PostGIS, pg_trgm, RLS). The current code is frozen under a `legacy-snapshot` tag and `legacy/` folder, ported module by module, and `legacy/` is deleted after Phase 2.
- **Context:** none of the 16 models has `shop_id`; money is Float; enums are pharmacy-only; there is no production data.
- **Alternatives:** patching tenancy into the existing schema.
- **Consequences:** clean foundations. The audit bugs (a)–(i) are fixed during the port, each with a regression test. The client gives up nothing usable.

**ADR-003: Multi-tenancy with shared schema, `shop_id`, and RLS FORCE**
- **Decision:**
  - `shop_id` NOT NULL on every tenant table, with PK `(shop_id, id)`.
  - `withShop()` sets a transaction-local `app.shop_id`.
  - RLS ENABLE + FORCE, accessed by a non-owner role.
  - Public projections for cross-shop reads.
  - `cell_id` and `state_code` on `shop`.
- **Context:** must scale to 500k+ shops; DPDP penalties for leaks.
- **Alternatives:** schema-per-tenant; database-per-tenant; application-only scoping.
- **Consequences:** defence in depth, safe with PgBouncer, and shard- and cell-ready. Raw SQL is needed for the RLS wrapper. Cross-tenant tests are mandatory in CI.

**ADR-004: Global identity, phone OTP, own token service; drop NextAuth**
- **Decision:**
  - A global `person` record, with shop roles held through `shop_membership`.
  - OTP via WhatsApp auth template or SMS (two DLT vendors).
  - 15-minute JWT per audience plus rotating refresh tokens; `token_version`; local staff PIN.
  - Ops console: SSO + WebAuthn.
- **Context:** villagers have no email; staff share devices; offline apps need long sessions; the audit found a client-supplied role, no revocation, and a NextAuth beta dependency.
- **Alternatives:** NextAuth credentials; a paid auth vendor (per-MAU fees).
- **Consequences:** one auth system across three apps, no per-user vendor fee, and the auth bugs fixed. We own OTP abuse protection.

**ADR-005: Shop app as React+Vite SPA shipped as Capacitor Android plus PWA**
- **Decision:** one codebase. Capacitor is the recommended install for shops; the PWA is for trials and Mitra demos.
- **Context:**
  - Browser-evictable IndexedDB could lose khata data.
  - Bluetooth ESC/POS printing, ML Kit scanning, reliable FCM and SMS auto-read are patchy on the web.
  - Offline SPAs are simpler than SSR frameworks.
- **Alternatives:** PWA only (Lean); React Native or Flutter (two UI stacks, larger APKs); Next.js.
- **Consequences:** the POS and khata UI ports directly. We take on Play Store release work and a staged APK rollout. Size target is under 10 MB.

**ADR-006: Buyer app as Next.js 16 PWA with SSR/ISR; ops console in Next.js**
- **Decision:** server components, ISR shop pages shared on WhatsApp, a TWA later. The console reuses the BFF and shadcn patterns.
- **Context:** link previews, SEO, the 170 KB JS budget, existing team skills.
- **Alternatives:** an SPA buyer app; a native buyer app.
- **Consequences:** fast first paint and shareable links. Client-component use needs strict discipline, checked by Lighthouse CI.

**ADR-007: Sync protocol: command push, change-feed pull, per-entity conflict policy, per-device invoice series**
- **Decision:** as described in B.7.
- **Context:** the counter must never stop; GST permits multiple consecutive series per FY (a CA must confirm the format and the 16-character limit).
- **Alternatives:** generic row-level last-writer-wins; a CRDT library; server-issued invoice numbers.
- **Consequences:** no lost bills and no number collisions, with variance made auditable. This is the hardest engineering in the platform and needs chaos tests and sync telemetry.

**ADR-008: Integer paise, UUIDv7 client IDs, shop timezone and Indian FY**
- **Decision:** `bigint` paise; milli-unit quantities; UUIDv7; `business_date` from the shop's `tz`; shared `packages/domain` maths.
- **Context:** the audit found Float money and server-timezone day boundaries; offline devices create rows.
- **Alternatives:** Decimal types; server-generated IDs.
- **Consequences:** exact, identical maths on device and server, no ID round trips, and correct day close and FY.

**ADR-009: Geo on PostGIS with app-computed H3; tier-driven adaptive radius; pin-based maps**
- **Decision:**
  - PostGIS geography with GiST/KNN and `ST_Covers` polygons.
  - H3 r7/r8/r9 stored as bigint.
  - LGD and pincode fallback.
  - Self-hosted MapLibre/Protomaps tiles, static images, `geo:` deep links, and a `MapProvider` interface.
- **Context:** sparse rural density; GPS often denied; maps vendor pricing is volatile (Ola changes in Sep 2026; Google caps conflict).
- **Alternatives:** geohash only; a vendor maps SDK everywhere; Elasticsearch geo.
- **Consequences:** close to zero maps spend. A 100k-shop PostGIS benchmark is required before Phase 3 exit.

**ADR-010: Discovery through public read models, two-step search, availability buckets**
- **Decision:**
  - `shop_public` and `listing_public` (no personal data) are fed by outbox events.
  - Text resolves to master IDs, then a geo availability join.
  - `AvailabilityChanged` is published only when the IN/LOW/OUT bucket changes.
  - Stock-confidence states and heartbeat.
  - H3-keyed edge cache.
- **Context:** stale kirana stock is the main trust risk; buyer reads far outnumber writes.
- **Alternatives:** buyers querying tenant tables; indexing every listing in a search engine.
- **Consequences:** buyer traffic is isolated from tenant personal data, and the read model is the future extraction seam. Small eventual-consistency lag, about 1 s.

**ADR-011: Postgres-first infrastructure**
- **Decision:** pg-boss + outbox for jobs, pg_trgm for search, Postgres OTP throttling plus AWS WAF rate rules. Redis, Typesense, ClickHouse and Kafka are added only on the B.10 triggers.
- **Context:** a pilot of 50–1k shops; small team; cost per shop.
- **Alternatives:** Redis/BullMQ and a search cluster from day one (Scale/Offline).
- **Consequences:** fewer moving parts. In-memory per-task rate limits are weaker until Redis arrives, which the WAF mitigates.

**ADR-012: Payments: never hold customer funds**
- **Decision:**
  - MVP: UPI intent or dynamic QR to the shop's own VPA, plus cash/COD and khata.
  - "Paid" only from shopkeeper confirmation or a signature-verified PSP webhook. Never screenshots. No UPI collect.
  - Phase 5: an RBI-authorised PA's split-settlement product behind `PaymentProvider`, with GST TCS registration and GSTR-8 first.
- **Context:** PA authorisation needs ₹15 Cr net worth; TCS under s.52; the fake-screenshot fraud pattern.
- **Alternatives:** platform-collected payments from day one.
- **Consequences:** no PA licence and most likely no TCS in the MVP (a CA must confirm). Commission is invoiced monthly and collected through UPI AutoPay.

**ADR-013: Notification router with escalation ladder and cost metering**
- **Decision:**
  - Push, then WhatsApp utility (with an interactive Accept/Reject button), then SMS/IVR.
  - Per-shop budgets.
  - Khata reminders by free `wa.me` share by default.
  - Voice announcements on the device.
  - DLT template registry; two SMS vendors.
- **Context:** FCM is unreliable on Xiaomi/Vivo/Oppo; messaging dominates unit cost.
- **Alternatives:** WhatsApp for every event; a single SMS vendor.
- **Consequences:** fast order acceptance at roughly ₹0.14–0.3 per order (ESTIMATE). DLT templates must be registered before Phase 3.

**ADR-014: AI gateway with a fixed MVP scope and India-hosted voice**
- **Decision:** as described in B.9.
- **Context:** voice and vernacular input are essential; cost and privacy risk; vendor volatility.
- **Alternatives:** calling providers directly from modules; self-hosted GPUs from day one.
- **Consequences:** providers can be swapped and costs capped. The billing hot path never depends on AI. Self-hosting comes on its trigger.

**ADR-015: Compliance as code and India-only hosting**
- **Decision:**
  - Category gating engine (OPEN / NEEDS_FSSAI / OFFLINE_ONLY / BLOCKED_ONLINE) plus licence expiry auto-delist.
  - Consent ledger and DSR workflow.
  - Hash-chained audit.
  - Grievance timers.
  - AWS ap-south-1 primary with ap-south-2 DR, on ECS Fargate, managed with OpenTofu.
- **Context:** DPDP main obligations apply from about May 2027; FSSAI listing rule; e-pharmacy rules not notified; RBI localisation.
- **Alternatives:** manual compliance; Cloudflare in front of the API; Kubernetes.
- **Consequences:** regulatory changes become rule and flag changes. Legal and CA sign-off is a gate at each phase.

---

## D. Product capability map

**Tags:**
- **MVP** = Phases 1–3 (pilot cluster, marketplace live)
- **V1** = Phase 4 (district)
- **V2** = Phase 5 (state, regulated categories and money)
- **Later** = Phase 6 (national and ecosystem)

### D.1 Shopkeeper app (Dukaan)

| Area | Feature | Tag |
|---|---|---|
| Onboarding | Phone OTP, language picker, shop name, GPS pin + photo, UPI VPA, tier auto-detect | MVP |
| Onboarding | Mitra-assisted mode, agent attribution | MVP |
| Onboarding | KYC T1 (PAN, penny-drop, GST status), seller undertaking | MVP (before going online) |
| Onboarding | WhatsApp self-onboarding by voice note | V1 |
| Onboarding | KYC T2 (FSSAI, drug licence upload and expiry) | MVP for FSSAI; V2 for drugs |
| Khata | Customers, credit/payment entries offline, running balance, statement | MVP |
| Khata | Credit limit, harvest/monthly due dates, partial and bill-wise recovery, aging | MVP |
| Khata | `wa.me` reminders and statement share, voice readout of balance | MVP |
| Khata | Automated paid reminders | V1 (paid tier) |
| Khata | Shop-private risk hints | V1 |
| Khata | Lender tie-ups | Later (after legal review) |
| Catalog | Quick-add from master catalog by search or barcode; local and loose items | MVP |
| Catalog | Photo to catalog (AI), MRP cap, listed-online toggle | MVP |
| Catalog | Bulk price update | V1 |
| Stock | Stock levels, simple stock-in, adjustments by delta, low-stock list | MVP |
| Stock | Lots and expiry (FEFO) | MVP for FMCG where needed; V2 for pharmacy |
| Stock | Purchase invoices and suppliers, supplier payables | V1 |
| Stock | Rule-based smart reorder | V1 |
| Stock | Bill OCR to stock-in | V2 |
| Stock | ML reorder; B2B procurement (DigiDukaan/wholesalers) | Later |
| Billing / POS | Offline bill, scan/voice/favourites grid, cash/UPI QR/khata/split payment | MVP |
| Billing / POS | GST tax invoice / bill of supply, per-device series | MVP |
| Billing / POS | Receipt via WhatsApp/share, Bluetooth 58/80 mm printing | MVP |
| Billing / POS | Returns validated against the bill, held bills, day close | MVP |
| Billing / POS | Optional shifts with cash reconciliation, multi-counter | V1 |
| Billing / POS | GST e-invoice (IRP) for larger shops | Later |
| Online orders | New-order voice alert, accept/edit/reject, substitutions, auto-accept, busy pause | MVP |
| Online orders | Assisted order for phone/WhatsApp buyers (incl. on khata) | MVP |
| Online orders | Pickup and own delivery; Delivery mode (OTP, COD capture) | MVP |
| Online orders | Village runs, hub pickup (host or sender) | V1 |
| Online orders | 3PL for T1 | Later |
| Home / insights | Today's sales, khata due, orders, low stock (big numbers) | MVP |
| Home / insights | Correct rollup reports, GSTR-1/HSN export | V1 |
| Home / insights | Voice insights assistant | Later |
| Shop settings | Profile, hours, radius slider, staff by phone with roles and PIN, language | MVP |
| Shop settings | Multi-outlet business | V2 |
| Pharmacy vertical | Rx-class products, H1 register, Schedule X records kept 2 years, pharmacist on record, substitutes (offline only) | V2 |
| Growth | Shop link/QR share, WhatsApp catalog share | MVP |
| Growth | GBP/Maps sync; ONDC listing | Later |

### D.2 Buyer app (Bazaar)

| Feature | Tag |
|---|---|
| Language-first entry, OTP login (browse without login) | MVP |
| Location by GPS, village/pincode picker or shop link | MVP |
| Nearby shops (Gaon ki dukaan / Shahar se mangao), stock confidence, distance, open status | MVP |
| Item-first search "who has X near me", Hindi/Hinglish/typo-tolerant | MVP |
| Voice search (Hindi + 1 regional language) | MVP |
| Voice search in more languages | V1+ |
| Shop page with seller-info block, catalog, ratings | MVP |
| Cart and checkout: all-inclusive price, pickup or delivery, COD / UPI direct / khata (approved customers) | MVP |
| Order tracking, cancellation, reorder last basket | MVP |
| Pre-order before a trip | MVP |
| Ratings (order-gated), report listing, grievance | MVP-lite |
| Grievance with full timers | V1 |
| Khata statement view via link, privacy and rights centre | MVP |
| Data-saver mode, offline cart | MVP |
| Village-run and hub pickup ordering | V1 |
| WhatsApp ordering bot (text) | V1 |
| WhatsApp ordering by voice note | V1 |
| Scheduled delivery slots (T1) | V1 |
| Prepaid via PA split, refunds | V2 |
| Recommendations | Later |
| IVR / missed-call + UPI 123PAY | Later |
| ONDC buyer interop | Later |

### D.3 Ops / Admin console

| Feature | Tag |
|---|---|
| Shop verification and KYC queue, licence expiry monitor | MVP |
| Master catalog curation and AI-suggestion moderation | MVP |
| Category rules and flags (per category, state, cluster, shop) | MVP |
| Mitra management: agent IDs, visits, audit trail | MVP |
| Agent incentives | V1 |
| Grievance desk with CPA and IT-Rules timers, takedowns | MVP-lite |
| Grievance desk full | V1 |
| DSR (access/erase) workflow, consent reports | MVP |
| Cost dashboards (messaging, AI, infra per shop and order) | MVP |
| Support access grants, audited impersonation | MVP |
| Platform KPIs and cluster rollout dashboard | MVP-lite |
| Platform KPIs on warehouse | V2 |
| Commission invoicing and AutoPay | V1 |
| Settlement reconciliation (PA), GSTR-8 | V2 |

### D.4 Platform services

| Service | Tag |
|---|---|
| Identity, tenancy, RLS, audit, outbox, sync engine, i18n, feature flags | MVP (Phase 0) |
| Notifications router (push, WhatsApp, SMS), DLT registry | MVP |
| IVR channel | V1 |
| AI gateway (barcode, photo, ASR, phrase TTS) | MVP |
| Self-hosted ASR | V2 |
| Discovery read models and edge cache | MVP |
| Typesense | V2 |
| Payments: direct UPI intent/QR and confirmation | MVP |
| Payments: PA split | V2 |
| Analytics rollups | MVP-lite |
| ClickHouse or Athena analytics | V2 |
| Read replica, Redis, partitioning | V1 (on trigger) |
| Cells | Later |
| Integrations (ONDC via TSP, GBP, DigiDukaan, 3PL, IRP) | Later |

---

## E. UI structure

### E.1 How the UI is divided

1. **Dukaan** (shop app). One app with role modes:
   - **Owner/Manager:** everything.
   - **Staff:** Bill, Khata entry, Orders. No price or staff settings.
   - **Delivery:** assigned orders only.
   - **Mitra:** onboarding flows only.
   - Mode is decided by the server-side membership role.
2. **Bazaar** (buyer web/PWA): public browsing, login only at checkout.
3. **Console** (internal, desktop-first).
4. **Shared packages:** `packages/ui` (design system), `packages/i18n` (catalogs plus audio phrase packs), `packages/contracts` (shared API contracts).

### E.2 MVP screens: Dukaan

Bottom tabs: **Aaj (Home) · Bill · Khata · Saman (Stock) · Orders**. A badge shows the sync status.

| Screen | Contents |
|---|---|
| Onboarding | Language, Phone, OTP, Shop name + category icons, GPS pin (map + accuracy meter) + shop photo, UPI ID, "Add first 20 items" (scan/search/photo), done. Mitra variant adds agent ID, geo-tagged photo and KYC-lite. |
| Aaj | Four large action tiles (New bill, Khata entry, Add stock, Orders), today's sales, khata due, pending orders, low-stock count, sync indicator |
| Bill | Product search (scan, voice, favourites grid, loose weight entry), cart, payment sheet (Cash with change, UPI QR on screen with shop-confirm, Khata picking a customer, split), success (share on WhatsApp / print), held bills drawer, returns from bill, day close |
| Khata | Customer list (balance, overdue colour + icon), customer detail (running statement, big balance, "Udhaar diya" / "Paisa mila" buttons, voice readout, WhatsApp reminder/statement), add customer, aging view |
| Saman | Product list (stock, price, online toggle), add from master (scan/search/photo with confirm), edit price/MRP, stock-in (quantity delta), low-stock/reorder list |
| Orders | New (voice alert, accept/edit/reject, substitutions), In progress, Ready/Out for delivery, Done; assisted order creation; delivery handover (OTP, cash) |
| More | Shop profile and seller info, hours, delivery radius slider, staff and PINs, language, licences, help/support, privacy |

### E.3 MVP screens: Bazaar

| Screen | Contents |
|---|---|
| Entry | Language, location chip (GPS / pick village / from link) |
| Home | Voice + text search bar, nearby shops in two sections, reorder last basket, categories |
| Search results | Item-first, grouped by shop: price, stock confidence, distance, pickup/delivery |
| Shop page | Seller-info block, rating, hours, catalog, share |
| Cart and checkout | All-inclusive price, fulfilment choice, payment (COD / UPI to shop / khata), confirm |
| Order tracking | Timeline, call shop, cancel, rate |
| Account | My orders, my khata statements (by link), language, privacy and rights centre, grievance |

### E.4 MVP screens: Console

Shops & KYC queue · Catalog curation · Category rules & flags · Agents · Grievance & takedowns · DSR requests · Cost dashboard · Audit viewer.

### E.5 Design system approach

- **Tokens:**
  - 48dp minimum touch targets, base font 16–18 sp, with numbers at 24–40 sp.
  - A high-contrast, outdoor-readable theme meeting WCAG AA or better. Colour is never the only signal: always add an icon and a word.
  - A new brand, not the pharmacy teal. Tailwind v4 CSS theme only.
- **Signature components:**
  - `ActionTile` (icon + local label + audio)
  - `MoneyText` (Indian grouping, ₹1,23,456)
  - `BigNumber`, `VoiceButton` (push-to-talk with waveform), `QtyStepper` (also for loose weight), `StockConfidenceBadge`, `SyncStatus` / `OfflineBanner`, `ConfirmReadback` (screen + audio)
  - `SellerInfoBlock`, `PriceBreakdown` (all-inclusive)
- **Vernacular:**
  - ICU catalogs written by native speakers, not machine-only translation.
  - Hindi + Hinglish + English + 1 regional language at the pilot, structured for 22.
  - System Noto fonts. Number format follows the locale.
  - Error messages come from stable backend codes.
- **Voice:**
  - Pre-recorded phrase packs per language (about 200 KB) with digits concatenated on the device for announcements and readouts.
  - Push-to-talk search on the main search surfaces.
- **Accessibility:** TalkBack labels everywhere, one primary action per screen, minimal typing (pickers, steppers, voice), no dropdown-heavy or calendar-heavy patterns on phones, and lists virtualised.
- **Process:**
  - Field test (5–8 shopkeepers + 5–8 buyers in one village and one Tier-3 town) before each module's UI is frozen.
  - KPIs: language drop-off, time to first bill or khata entry, voice success rate.
  - Dark-pattern checklist in the UI review gate.

---

## F. Phased roadmap

Each phase passes the SDLC gates in `docs/company/operating-model.md`, with client approval between phases.

**Phase 0: Foundation (no end-user feature)**
- **Goal:** a safe, enforced platform skeleton.
- **Modules:**
  - Repo hygiene (purge `.env` files and demo credentials, `git init`, legacy snapshot tag).
  - Monorepo and CI gates; Docker Compose (PostGIS); OpenTofu for dev and staging.
  - Identity (OTP, tokens, PIN, devices); Shop core (create shop, membership, geo pin); RLS harness; outbox and pg-boss.
  - Sync engine skeleton (push/pull, op_log, row_version); hash-chained audit; consent ledger.
  - i18n and audio phrase-pack pipeline; `packages/ui` tokens; Capacitor and PWA shells; Notifications (OTP only).
- **Exit criteria:**
  - OTP login works on a ₹8–9k Android phone in Hindi.
  - The cross-tenant suite and Lighthouse/bundle gates are green.
  - A sync round trip survives kill-mid-sync and duplicate-push chaos tests.
  - APK under 10 MB.
  - No secrets in the repo.

**Phase 1: Digital Khata (smallest valuable slice)**
- **Goal:** a village shopkeeper replaces the paper udhaar notebook.
- **Modules:**
  - Onboarding-lite (KYC T0, Mitra mode).
  - Khata: customers, credit/payment entries offline, running balance, statement, aging, credit limit, harvest due dates, `wa.me` reminder and statement share, voice balance readout.
  - Aaj home (khata due); DPDP processor clauses and privacy notice.
- **Exit criteria:**
  - 15–25 pilot shops in one cluster.
  - Time to first khata entry under 3 min.
  - At least 60% of shops log entries on at least 5 of 7 days for 2 consecutive weeks.
  - Zero balance discrepancies across sync chaos tests and reconciliation.
  - Language drop-off under 15%.

**Phase 2: Dukaan OS (catalog, stock and billing)**
- **Goal:** every sale is billed digitally, which also builds the sellable catalog.
- **Modules:**
  - Master catalog seed (top 5–10k FMCG SKUs, transliterated); barcode/search/photo quick-add (AI gateway); local and loose items.
  - Category rules engine; inventory (stock, deltas, optional lots, FEFO); offline POS (payments incl. UPI QR and khata tender, GST doc types, per-device series, returns, held bills, day close, receipts and Bluetooth print).
  - Rollups-lite.
- **Exit criteria:**
  - 50 items added in 10 minutes or less.
  - Median bill time 20 s or less.
  - 8 hours offline with zero lost bills.
  - Invoice format signed off by a CA.
  - Oversell and return regression tests pass.
  - 40% or more of pilot shops bill daily.

**Phase 3: Online Dukaan (marketplace live in the pilot cluster)**
- **Goal:** nearby buyers find and order from the nearest shops; fast selling.
- **Modules:**
  - KYC T1 and the FSSAI gate; listing projections; discovery and search (incl. voice); Bazaar PWA; orders (all channels incl. assisted); direct payments.
  - Fulfilment (pickup, own delivery, Delivery mode); notification escalation with the WhatsApp accept button; seller-info block; ratings-lite; grievance-lite.
  - Commission invoicing set up; legal artefacts published.
- **Exit criteria:**
  - Terms, Privacy, Seller Agreement, Grievance and Refund policies and Prohibited Items list signed off by a lawyer and a CA.
  - DLT templates live.
  - PostGIS 100k-shop benchmark passed.
  - Buyer P75 TTI 5 s or less.
  - At least 85% of orders accepted within SLA; auto-cancel rate under 10%.
  - At least 10 online/assisted orders per active shop per week (target set at the gate).

**Phase 4 (V1): Bharat depth and district scale**
- **Goal:** serve the village-to-town pattern and scale to 1k–10k shops.
- **Modules:**
  - Village runs and hub pickup.
  - WhatsApp bot (text and voice-note); voice search in a second regional language.
  - Full trust and grievance; purchases and suppliers; smart reorder rules; khata risk hints; optional shifts.
  - GSTR-1/HSN reports; paid tier (automated reminders, multi-user, GST); Mitra incentives.
  - Infra on its triggers: read replica, Redis, partitioning, Hyderabad warm standby.
- **Exit criteria:**
  - 3 or more districts live.
  - SLO 99.5%.
  - Cost per active online shop under the fee revenue per shop.
  - Shop D30 retention at least 60%.

**Phase 5 (V2): Regulated categories and money**
- **Goal:** pharmacies (offline), prepaid orders, state scale.
- **Modules:**
  - Pharmacy vertical (offline only); KYC T2 drug licence.
  - PA split payments with refunds and reconciliation; GST registration for TCS and GSTR-8.
  - Bill OCR; multi-outlet business.
  - Typesense, analytics warehouse, extracted discovery/notifications/AI services, self-hosted ASR.
- **Exit criteria:**
  - Legal and CA sign-off on PA, TCS and pharmacy.
  - Reconciliation error rate 0.1% or less.
  - SLO 99.9%.

**Phase 6 (Later): Ecosystem and national scale**
- ONDC (via TSP, then our own seller node), GBP sync, IVR/123PAY, B2B procurement, ML forecasting and recommendations, fraud models, voice insights, lender tie-ups (after legal review), geographic cells, 22 languages.

---

## G. First module to build

**Build Phase 0 Foundation immediately, scoped tightly. The first business module is Digital Khata (Phase 1).**

Why Khata first:
1. **Daily-use hook with zero dependencies.** It is valuable to a shop with no buyers and no catalog. Research names khata as the module that gets daily use first, and Khatabook and OkCredit grew on it. The Dukaan, Bikayi and ONDC failures show that daily value must come before the marketplace.
2. **Easiest offline proof.** Append-only, commutative ledger entries are the simplest conflict model. They prove the sync engine, durable Capacitor storage and backup on real village phones before money-critical billing depends on them.
3. **Highest reuse with lowest risk.** `backend/src/modules/customers` holds the best domain logic in the codebase: running balance, bill-wise recovery, `agingBucket()`. The customers page already has the complete UX flow.
4. **Regulation-light.** No FSSAI, GST, payments or e-pharmacy exposure. We act only as DPDP processor.
5. **It seeds demand and geo data.** Onboarding captures the GPS pin and tier now. Khata customers, linked through their phone number, become Phase 3 buyers via the statement link, which is a cold-start answer.
6. **It is small.** One field-testable slice for one pilot cluster, and it validates the i18n/voice UI system early.

---

## H. Existing code: KEEP / ADAPT / REMOVE

All paths are relative to `c:\Users\pmsexe.viraj\Downloads\mms\mms`.

**Order of operations:**
1. Purge secrets.
2. `git init` and tag `legacy-snapshot`.
3. Move the code to `legacy/`.
4. Scaffold the monorepo.
5. Port each item when its phase comes.
6. Delete `legacy/` after Phase 2. The pharmacy pieces stay on the tag until Phase 5.

### KEEP (move into the monorepo with small additions)

| Path | Addition |
|---|---|
| `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/env.ts` | helmet, CORS, rate-limit, request-id, OTel, new env vars |
| `backend/src/shared/errors.ts`, `backend/src/plugins/error-handler.ts`, `backend/src/shared/validation.ts` | Stable error `code` |
| `backend/src/modules/health/` | No change |
| `backend/test/setup.ts`, `backend/test/helpers/prisma-mock.ts`, `backend/test/helpers/app.ts`, `backend/vitest.config.mts` | `authHeader` gains shopId; add the Testcontainers tier |
| `backend/src/modules/auth/password.ts` | Used for PIN, admin and fallback hashing |
| `backend/eslint.config.mjs`, `backend/tsconfig*.json`, `frontend/eslint.config.mjs`, `frontend/tsconfig.json`, `.editorconfig`, `.prettierrc.json`, `.gitignore` | Move to the root config package |
| `frontend/src/lib/api-client.ts`, `frontend/src/lib/query-keys.ts`, `frontend/src/lib/utils.ts`, `frontend/src/lib/utils/currency.ts` | shopId as the first query key; drop `apiFetch` |
| `frontend/src/components/ui/`, `frontend/components.json` | Becomes `packages/ui`, retuned |
| `frontend/vitest.config.mts`, `frontend/test/helpers/`, `frontend/test/server/with-auth.test.ts`, `frontend/test/unit/api-client.test.ts` | No change |
| `docs/company/operating-model.md` | Company SDLC reference |

### ADAPT (port the logic into a new shape, fixing the audit bugs)

| Path | Becomes | Phase |
|---|---|---|
| `backend/prisma/schema.prisma` | New schema (B.5): concepts only | P0 |
| `backend/src/lib/prisma.ts` | `withShop` + RLS + replica option | P0 |
| `backend/src/plugins/auth.ts`, `backend/src/shared/jwt.ts`, `backend/src/types/fastify.d.ts`, `backend/src/modules/auth/*` | OTP, audiences, refresh rotation, `token_version`; client role removed | P0 |
| `backend/src/shared/authz.ts` | Shop-scoped permissions | P0 |
| `backend/src/shared/audit.ts` | Transactional + hash chain | P0 |
| `backend/src/shared/dates.ts` | Shop tz + FY helpers in `packages/domain` | P0 |
| `backend/src/routes/index.ts` | `/v1/shop/:shopId/*`, `/buyer/*`, `/public/*`, `/admin/*`, `/sync/*` | P0 |
| `backend/src/modules/users/*` | Membership by phone | P0 |
| **`backend/src/modules/customers/*`** + `frontend/src/app/(dashboard)/customers/page.tsx` + `frontend/src/lib/utils/whatsapp.ts` | **Khata**: ledger maths, N+1 fixed, doctorName/medicalNotes dropped, mobile split, localised | **P1** |
| `backend/src/modules/inventory/*`, `backend/src/modules/purchases/*`, `backend/src/modules/suppliers/*` | Catalog + Inventory (substitutes go to pharmacy) | P2 / P4 |
| `backend/src/modules/sales/*` | POS engine: FEFO as a pure function, server pricing/drift flags, guarded decrement, credit limit, op_id, GST lines, series | P2 |
| `backend/src/modules/returns/*` | Rewrite: validated against the sale, writes return rows, server refund | P2 |
| `backend/src/modules/held-bills/*`, `backend/src/modules/day-close/*`, `backend/src/modules/shifts/*` | Shop/device scoped, shop tz; shifts optional | P2 / P4 |
| `backend/src/modules/alerts/*` | pg-boss scheduled job + Notifications | P2 |
| `backend/test/api/*.ts`, `backend/test/unit/*.ts` | Rewritten per ported module, plus cross-tenant tests | Per phase |
| `frontend/src/app/(dashboard)/dashboard/pos/page.tsx` + `pos/components/*` (CartItem, PaymentPanel, HeldBillsPanel, ShiftStartModal, EndShiftModal, SaleSuccessModal, ReturnModal, DiscountApprovalDialog, MedicineSearch → ProductSearch) | `apps/dukaan/features/pos` | P2 |
| `frontend/src/app/(dashboard)/dashboard/pos/components/PrescriptionUpload.tsx` | Pharmacy vertical (with real storage) | P5 |
| `frontend/src/app/(dashboard)/dashboard/stock/page.tsx`, `stock/add/page.tsx` | "Add from master" flow | P2 |
| `frontend/src/lib/utils/print.ts`, `frontend/src/lib/utils/stock.ts` | Shop-profile receipt (GSTIN, FSSAI, UPI QR, 58/80 mm, ESC/POS), vertical-aware helpers | P2 |
| `frontend/src/hooks/*` | Shop-aware, persisted cache, backend notifications | Per phase |
| `frontend/src/components/shared/Sidebar.tsx`, `Topbar.tsx`, `KpiCard.tsx`, `frontend/src/lib/navigation.ts`, `frontend/src/app/layout.tsx`, `frontend/src/app/providers.tsx`, `frontend/src/app/(dashboard)/layout.tsx` | Bottom-tab mobile shell (Dukaan) and console shell | P0 |
| `frontend/src/app/(dashboard)/page.tsx`, `dashboard/page.tsx`, `sales/page.tsx`, `alerts/page.tsx`, `frontend/src/types/*` | One "Aaj" home + console views | P1–P2 |
| `frontend/src/app/(auth)/login/page.tsx` | Phone + OTP + PIN | P0 |
| `frontend/src/server/api.ts`, `frontend/src/server/backend.ts`, `frontend/src/server/env.ts` | Console and Bazaar server-side only | P0 / P3 |
| `frontend/src/lib/validations/*` | `packages/contracts` | P0+ |
| `frontend/src/app/globals.css` | Tailwind v4 theme, new brand | P0 |
| `frontend/next.config.mjs` | Env-driven dev origins, security headers, images, i18n | P0 |
| `README.md`, `backend/scripts/smoke-api.ts` | Rewritten | P0 |

### REMOVE

| Path | Reason |
|---|---|
| `backend/.env`, `frontend/.env`, demo credentials in `backend/.env.example`, `backend/coverage/`, `frontend/coverage/`, `frontend/tsconfig.tsbuildinfo` | Must go **before `git init`**. Rotate anything that was real. |
| `backend/prisma/migrations/*` (4 folders + `migration_lock.toml`) | Fresh baseline |
| `backend/prisma/seed.ts`, `backend/prisma/seed-demo.ts`, `backend/scripts/addUser.js`, `backend/scripts/addStock.js` | Replaced by multi-shop geo fixtures (village, T3, T1) |
| `backend/src/modules/dashboard/*`, `backend/src/modules/reports/*` | Wrong maths; keep the endpoint list as a spec only |
| `backend/src/modules/payments/*`, `prescriptions/*`, `expenses/*`, `settings/*` | Stubs |
| `frontend/src/lib/permissions.ts`, `frontend/src/app/api/pos/discount/approve/route.ts`, `frontend/src/types/navigation.ts`, `frontend/test/unit/permissions.test.ts` | Client-side RBAC that can be bypassed |
| `frontend/src/app/api/**/route.ts` (37 proxy routes), `frontend/src/server/services/*`, `frontend/src/server/paginate.ts` | Logic moves to the backend; typed clients replace them |
| `frontend/src/auth.ts`, `frontend/src/proxy.ts`, `frontend/src/types/next-auth.d.ts`, `frontend/src/app/api/auth/[...nextauth]/route.ts` | NextAuth dropped (ADR-004) |
| `frontend/src/components/shared/module-page.tsx` + 9 placeholder pages: `(dashboard)/{expenses,inventory,payments,prescriptions,purchases,reports,settings,suppliers,users}/page.tsx` | Fake metrics |
| `frontend/src/app/page.tsx`, `frontend/src/app/(auth)/signup/page.tsx` | Pharmacy marketing with fabricated stats; non-functional signup |
| `frontend/tailwind.config.ts` | Dead v3 config |
| Dependencies in `frontend/package.json`: uploadthing, @uploadthing/react, @react-pdf/renderer, @zxing/library, react-barcode, numeral, next-auth; recharts on shop screens | Unused or too heavy |
| `.github/modernize` (empty) | Replaced by real workflows |

---

## I. Compliance gates

Features that must wait for a legal or licence step. Gates are re-checked at every phase gate.

| Feature | Gate (must be true before enabling) | Owner | Earliest phase |
|---|---|---|---|
| Any public launch / buyer sign-up | Terms, multilingual Privacy Notice, Seller Agreement (processor and accuracy clauses), Grievance, Return/Refund/Cancellation policies, Prohibited Items list; grievance officer named; consent ledger live | Lawyer | P3 (khata-only P1 needs the privacy notice + processor terms) |
| DPDP full obligations (about 13 May 2027) | Rights centre, breach runbook (72 h), 1-year logs, children safeguards in production | Lawyer + CTO | P1–P3 (built ahead of the date) |
| Online listing of **packaged food** (most kirana SKUs) | Valid FSSAI registration/licence number + expiry on file; auto-delist on lapse; FSSAI number on invoices. **Business risk:** many village shops lack FSSAI basic registration. Mitras should help with registration (UNVERIFIED threshold change to ₹1.5 Cr from Apr 2026). Non-food FMCG is listable without it. | Ops + shop | P3 |
| Restaurant / cooked food | **Blocked:** s.9(5) makes the platform liable for GST | CA | Not planned |
| Online selling at all (KYC T1) | PAN + penny-drop + GST status; seller undertaking | Ops | P3 |
| Unregistered sellers once **we** collect payments | GST enrolment ID, intra-state only (Notif. 34/37 of 2023) | CA | P5 |
| Platform-collected / prepaid payments | RBI-authorised PA split product contracted; our GST registration for TCS (0.5%) and GSTR-8 filing; COD kept outside PA escrow; counsel opinion on the PA marketplace carve-out | CA + lawyer | P5 |
| Direct-to-shop UPI in MVP without TCS | CA confirms s.52 does not apply when we never collect consideration | CA | Before P3 exit |
| Per-device GST invoice series | CA confirms the series format (16 characters or fewer) and retention (about 72 months) | CA | P2 |
| Pharmacy vertical (offline SaaS) | Drug licence (Forms 20/21) verified (KYC T2); H1 register and Schedule X 2-year retention reviewed by counsel | Lawyer | P5 |
| **Online Rx medicines (Schedule H/H1)** | **Blocked** until e-pharmacy rules are notified and counsel approves. At most OTC wellness plus reserve-and-pickup without Rx dispensing. | Lawyer | Not before rules |
| Schedule X / narcotics / psychotropics online | **Permanently blocked** in the category rules | — | Never |
| Legal Metrology on listings | Declaration fields filled for master products; country-of-origin filter; MRP cap validated | Catalog ops | P3 |
| Paid WhatsApp/SMS sends (OTP, order status, reminders) | DLT entity + templates registered with typed variables and whitelisted URLs; Meta INR rate card confirmed | Ops | P0 (OTP) / P3 |
| Marketing broadcasts | Explicit opt-in consent; no dark patterns | Lawyer | V1 |
| Sponsored listings / ads | "Sponsored" labelling; dark-patterns self-audit | Lawyer | V2 |
| Khata risk hints | Shop-private only; no cross-shop scoring | CTO | V1 |
| Lender tie-ups / credit scoring | RBI Digital Lending Directions 2025 + DPDP review | Lawyer | Later |
| Voice data retention for model training | Explicit opt-in; India-hosted providers | Lawyer | V1+ |
| ONDC seller node | TSP agreement or Pramaan certification; ONDC commission terms | BD + CTO | Later |
| GST e-invoice (IRP) for larger shops | Turnover threshold check; GSP integration | CA | Later |

**Open confirmations before freezing the design:**
- UPI MDR change from Oct 2026 (UNVERIFIED).
- WhatsApp service-message charging from Oct 2026 (UNVERIFIED).
- Ola Maps pricing after Sep 2026.
- India-region availability of the chosen LLM and ASR endpoints.
- PWA vs Capacitor measurements, and Bluetooth printer models, on ₹7–9k test devices.
- PostGIS 100k-shop benchmark.

**Client decisions needed at this gate:**
1. Approve this architecture and the ADRs.
2. Choose the pilot cluster (one village belt plus its tehsil town) and the one regional language.
3. Approve the Phase 0 → Phase 1 (Khata) order.
4. Provide the AWS (Mumbai) account, WhatsApp Business account, DLT registration, and a lawyer and CA engagement.
