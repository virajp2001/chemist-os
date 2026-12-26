> Revised architecture for the PHARMACY-ONLY platform (CTO synthesis), 2026-12-19. Status: PROPOSED, awaiting client approval at the S0 gate. Supersedes docs/archive/kirana/architecture/architecture.md.

> Revised architecture (CTO), 19 Dec 2026. **Status: PROPOSED.** This document supersedes the kirana-first version of `docs/architecture/architecture.md`. It is input to the S0 re-scope gate and to S1 Requirements. Nothing is built or deleted until the client approves.

# MMS re-scope: platform for medical stores only (CTO architecture)

**Chair:** CTO | **Date:** 19 Dec 2026 | **Scope:** retail chemists (medical stores) only. Primary target: village and tehsil chemists. Tier-1, 2 and 3 town chemists must also be served.

**Inputs:**
- The pharmacy research packs (market, legal plus fact-check, competitors, tech, UX/AI).
- The pharmacy re-audit of the legacy MMS code.
- The previous kirana-first architecture and its critique (`docs/research/06-critique.md`).

**Rules followed:**
- Where the legal report and the fact-check differ, the fact-check's CONFIRMED and PARTLY_TRUE corrections win.
- **ESTIMATE** marks my own calculation. **UNVERIFIED** marks a claim still unconfirmed.
- None of this is legal advice. A pharma-regulatory lawyer must sign off every item in sections A and I.

---

## 0. What changed vs the kirana version

| Area | Before (kirana-first) | After (pharmacy-only) | Why |
|---|---|---|---|
| Target customer | Kirana/general stores; pharmacy a late "vertical" (P5, offline only) | Retail chemists only: about 9–10 lakh standalone stores, village/tehsil first | Client correction 19 Dec 2026. Standalone chemists hold 54% of pharma retail value (IPA 2024) |
| What we are | Hyperlocal goods marketplace with a shop OS | **SaaS for chemists plus a discovery layer.** The licensed chemist is always the seller of record | Delhi HC Dec 2018 injunction (unlicensed online sale); Madras HC Jun 2024 status quo (licensed chemists only); no notified e-pharmacy rules |
| Buyer transaction | Cart → order → pickup/delivery, prepaid UPI after acceptance | **Find → reserve (stock hold) → pick up and pay at the counter**, with the prescription checked there. Delivery only later, behind GSR 220(E) and a kill switch | Lowest-risk legal shape (legal (a)/(b)); GSR 220(E) is in force but revocable |
| First business module | Digital Khata | **Dawa Counter**: batch/expiry stock, offline billing (FEFO, strip/loose, MRP ceiling), udhaar, expiry alerts, inline H1 register | A chemist's core pain is expiry, udhaar and inspector fear. The legacy code is already about 70% of a pharmacy POS |
| Catalog | FMCG master (GTIN, Legal Metrology), 5–10k SKUs, no source | **Global medicine master**: substance → generic product (composition key) → brand pack. Seeded from CDCI flat files and enriched from NPPA, Jan Aushadhi and distributor invoices | Substitutes, salt search and nearest-store discovery all depend on composition, not on names |
| Regulatory engine | Category rules: OPEN / NEEDS_FSSAI / OFFLINE_ONLY / BLOCKED_ONLINE | **Effective-dated schedule classification** (OTC, G, H, H1, X, NDPS, C/C1, licensed-seller-only, banned FDC) plus a **channel policy table** (counter / reserve / delivery / public search / ads) with per-state kill switches | Schedules change by gazette: pregabalin moved to H1 (in force about 16 Nov 2026), the Schedule K syrup change (Jun 2026), high-alcohol orals moving to H1 (about Jan 2027) |
| Stock model | Optional lots; milli-unit quantities | **Batch is mandatory.** MRP is per batch. Quantities are integer **base units** (tablet/ml/unit) with pack conversion and an opened-pack state | Loose/cut-strip sale is universal; the legacy bug bills one strip per loose tablet |
| Roles | OWNER / MANAGER / STAFF / DELIVERY / AGENT | OWNER / **PHARMACIST** (registration no.) / STAFF / AGENT_TEMP; pharmacist PIN sign-off | Rule 65(2) and Pharmacy Act s.42 require dispensing under pharmacist supervision |
| Compliance records | Not core | H1 register, Schedule X ledger and Rx archive are **generated inside the sale transaction**, immutable and hash-chained, with retention by class | Rule 65 (H1 kept 3 years, X prescription 2 years); drug-inspector audits; Punjab & Haryana HC 2026 licence cancellation |
| Privacy class | General PII; khata data | **Health data.** Rx images and patient identifiers have field-level encryption; discreet notifications; sensitive-category PIN | SPDI Rules treat medical records as sensitive until about May 2027; DPDP should be planned for at launch (MeitY may shorten the timeline) |
| Messaging | WhatsApp order bot in V1, item names in messages | **No WhatsApp ordering or drug catalogue.** Neutral status and reminders only; no drug names | WhatsApp Commerce Policy bars transacting Rx and OTC drugs |
| Monetisation | About 1% commission on online GMV | **SaaS subscription** (freemium plus paid tier). **No per-order commission on medicine sales** in MVP | A cut of drug sales makes us look like a seller, AIOCD treats it as an attack on chemists, and commission leaks (critique) |
| Discounts/ads | Offers V1, sponsored listings V2 | No platform-funded discounts, no "sponsored" Rx listings, no discount banners on Rx drugs; MRP display is required | Draft GSR 861(E); DMR Act; Kerala HC Jun 2026; NPPA OM Feb 2025; AIOCD grievance #1 |
| Delivery | Shop delivery in MVP, village runs V1 | Shop's own staff only, same revenue district, Rx checked before dispatch, no H1/X/NDPS/cold chain: **R5, gated** | GSR 220(E) conditions (CONFIRMED verbatim) |
| KYC | PAN, penny-drop, FSSAI | **Drug licence** (Form 20/21, plus Schedule X licence where held) verified on ONDLS or the state portal; pharmacist registration; GSTIN if registered; optional HFR/HPR | Trust layer for patients; the app must block SKUs the licence does not cover |
| FSSAI | Central gate | Only for food/nutraceutical SKUs listed in public search | Chemists sell baby food and nutraceuticals too (up to 45% of turnover is FMCG/OTC, dated survey) |
| B2B | DigiDukaan procurement "Later" | **Integrate with existing distributors** (bill import, order forwarding); never disintermediate | Udaan, Retailio and Saveo failed or shrank; Pharmarack survives by digitising the existing relationship |
| AI MVP | Photo-to-catalog, voice-to-cart | Catalogue-constrained voice search, barcode/H2 QR parser, rule-based salt substitutes, expiry alerts. **AI never reads Rx or approves anything in MVP** | CDSCO MDSW guidance Jul 2026 (SaMD risk); ICMR AI ethics; Rule 65 |
| Legacy code | Mostly reference; pharmacy pieces parked until P5 | The **primary port source** for the R1 domain (FEFO, batches, POS, returns, udhaar, Rx model) | Re-audit: KEEP 9, ADAPT 37, REMOVE 13 |
| Apps | Dukaan (shop), Bazaar (buyer), Console | Same codenames (brand TBD): **Dukaan** = Chemist app, **Bazaar** = Patient/Buyer app, **Console** = Ops | Trademark clearance is still a client decision |

---

## A. Legal operating envelope (this drives everything else)

**Position as of 19 Dec 2026:**
- India has **no notified e-pharmacy law**. G.S.R. 817(E) of 2018 is still a draft (CONFIRMED).
- The Delhi HC stay on **unlicensed** online sale, in place since Dec 2018, still applies. Its 2025–26 status is UNVERIFIED, so check the case status before launch.
- The Madras HC (Jun 2024) ordered status quo: online sale only through licensed chemists. That case was disposed of, so the **Delhi HC is the controlling forum** (CONFIRMED).
- The only notified remote-supply route is **G.S.R. 220(E)** (doorstep delivery, 2020). It is in force but **revocable at any time**. The DTAB sub-committee's recommendation to keep it rests on secondary press reports only (PARTLY_TRUE).

**Our model:** we provide SaaS plus discovery. The **licensed chemist is the seller of record**: their licence, their pharmacist, their invoice. We never stock, price, sell or deliver drugs.

**Risk levels:** LOW / LOW-MED / MED / HIGH / BLOCK.

### A.1 Allowed now (build in MVP)

| # | Feature | Risk | Safe design (binding) | Source |
|---|---|---|---|---|
| 1 | Chemist shop software: billing, stock, udhaar, purchases, registers | LOW | Chemist is the data fiduciary for its patients; we are the processor (DPA in contract) | D&C Rules r.65; DPDP |
| 2 | **Availability search** ("which verified store near me has X"), by brand or salt | LOW | Verified licensees only. Show availability band, distance, open-now and **MRP**. Rx items carry a "Parchi zaroori" badge. **H1, X and NDPS are hidden** from public search ("ask at counter"). No discount banners, no sponsored placement | Legal (a); NPPA OM 4 Feb 2025 (price display online, CONFIRMED); Kerala HC 19 Jun 2026; draft GSR 861(E) |
| 3 | Shop trust card: licence no. and validity, pharmacist name, photo and registration no., GSTIN | LOW | Licence verified on ONDLS or state portal with a manual fallback; expiry auto-hides the shop | Pharmacy Practice Regulations 2015 (display of pharmacist details) |
| 4 | **Reserve-and-pickup, non-Rx items** | LOW | Stock hold of 4–24 h; pay at counter | Sale completes at the licensed premises |
| 5 | **Reserve-and-pickup, Schedule H** | LOW-MED | A hold, not a sale. **No prepayment** (pay at counter). Rx photo optional for pre-check. The pharmacist checks the **original** Rx at the counter, stamps it and bills from the POS | Legal (b); Rule 65 still applies on top (fact-check) |
| 6 | "Arrange for me" request (*Mangwa do*): the chemist sources the item from their distributor for pickup | LOW | Same as row 4 or 5 at pickup | The chemist buys from a licensed wholesaler as usual |
| 7 | Chemist-to-chemist **referral** (my shop sees which nearby verified shop has stock and refers the patient) | LOW | Availability lookup only, **no stock transfer** | Discovery only |
| 8 | Same-salt information for patients ("same salt available at X") | LOW-MED | Information only, **no "switch" CTA**. Composition-key match (identical strength, form and release). Jan Aushadhi equivalents shown as information | Rule 65(11)/(11A) (secondary summary) |
| 9 | Counter substitution for **OTC or out-of-stock** items | LOW | Pharmacist action, logged | — |
| 10 | Neutral notifications ("Your request is ready") with **no drug names** | LOW | Utility templates; DLT registered | WhatsApp Commerce Policy; SPDI |
| 11 | Expiry and near-expiry alerts; supplier expiry returns and LBE claim tracking | LOW | Trade practice, not law (AIOCD circulars) | — |
| 12 | Price ceiling checks: never above MRP; DPCO ceiling check | LOW | Block above-MRP sales | DPCO 2013 para 23 |
| 13 | Optional HFR/HPR IDs on the shop profile | LOW | Voluntary | ABDM |

### A.2 Gated (build behind a flag, enable only after the gate in section I)

| # | Feature | Risk | Gate and design |
|---|---|---|---|
| 14 | Reserve-and-pickup for **Schedule H1** | MED | Off until counsel approves. Then: the pharmacist must pre-verify the Rx, and the H1 register entry is written at the counter sale |
| 15 | **Home delivery by the chemist's own staff** (non-scheduled and Schedule H) | MED | All GSR 220(E) conditions enforced in code:<br>- Form 20/21 holder<br>- shop email **registered with the licensing authority** (stored, with evidence)<br>- **same revenue district** (LGD district match) and default radius 5–10 km<br>- Rx uploaded or emailed and pharmacist-verified **before dispatch**<br>- Rx age ≤30 days (chronic) or ≤7 days (acute)<br>- e-bill sent by return email/WhatsApp, records kept<br>- original-Rx and stamping duties per Rule 65 (fact-check: an emailed copy is not permanently enough)<br>**Excluded:** H1, X, NDPS, cold chain, injectables. **Kill switch per state and nationwide.** No "10-minute" marketing |
| 16 | OTC online ordering (pickup or delivery) | LOW-MED | A **curated whitelist** driven by ingredient schedules, never "everything not marked H". There is no notified OTC list (DTAB's 27–30 drugs are not gazetted). Quantity caps. The Schedule K syrup change means **licensed-seller-only is not the same as Rx-required** (fact-check) |
| 17 | Prepayment (UPI) for non-Rx reservations | LOW-MED | Only after the shop confirms the final total; R5 with lawyer and CA review |
| 18 | Substitution of **H/H1/X** items at the counter | MED | Allowed only with **prescriber consent captured** (mode, prescriber, time), per Rule 65(11)/(11A). Counsel must confirm the reading (sources conflict) |
| 19 | AI prescription pre-fill (handwriting → lines) | HIGH→MED | Needs a regulatory opinion on SaMD status (CDSCO MDSW guidance 21 Jul 2026). Line-by-line pharmacist confirmation; low-confidence fields left blank |
| 20 | Drug-interaction alerts | HIGH | Licensed DB plus SaMD opinion; pharmacist-facing only; advisory |
| 21 | Chemist-to-chemist **stock transfer** (near-expiry exchange) | MED | May need a wholesale licence (UNVERIFIED); counsel |
| 22 | ABDM HIP (dispensation records, Scan & Share) | LOW-MED | ABDM certification; consent artefacts |
| 23 | ONDC seller channel | MED | TSP agreement; ONDC pharmacy handbook; Rx still verified by the pharmacist |
| 24 | Sponsored or promoted listings for OTC/FMCG | MED | Prior-sanction regime if GSR 861(E) is finalised; "Sponsored" label; **never for Rx** |
| 25 | Refill reminders | LOW-MED | Explicit consent per patient, no drug names. Consent capture (R1) must exist first |

### A.3 Blocked (hard-coded policy; data-driven lists so a gazette change is a data update)

| Feature | Reason |
|---|---|
| Any online reserve, delivery or listing of **Schedule X** and **NDPS** narcotics/psychotropics (codeine syrups, tramadol, alprazolam-type drugs) | GSR 220(E) exclusions; 2018 draft; Telemedicine Practice Guidelines 2020; NDPS Act |
| Delivery of **H1** (incl. pregabalin, **in force** since about 16 Nov 2026; high-alcohol orals from the gazette date, about 8–10 Jan 2027), cold-chain items, injectables, banned FDCs, MTP pills | GSR 220(E); FDC bans S.O. 4595(E); scope of MTP Act UNVERIFIED (block by default) |
| Platform-held inventory, dark stores, platform delivery fleet | Unlicensed premises; Delhi HC; AIOCD grievance #4 |
| In-house "doctor-on-call" or AI-generated prescriptions | TPG 2020 scrutiny; AIOCD letters; Telangana Today Aug 2026 |
| Symptom → drug suggestions to buyers | Clinical and legal risk |
| WhatsApp medicine ordering bot or Rx catalogue | Meta Commerce Policy |
| Platform-funded discounts, misleading discount boards, Rx ads | DMR Act; Kerala HC; draft GSR 861(E); AIOCD |
| Cross-district delivery | GSR 220(E) |
| Per-order commission on medicine sales (policy decision, see ADR-012) | Keeps us clearly a SaaS provider, not a seller |

**Re-check triggers** (each re-opens this section):
- withdrawal of GSR 220(E)
- any Delhi HC order
- DMDC Bill introduced in Parliament (online-mode licensing could then reach the platform)
- final versions of GSR 791(E) (CCTV) and GSR 861(E) (ads)
- final e-pharmacy rules
- a DPDP timeline compression notification
- new schedule notifications (gabapentin, zopiclone, flupentixol and carisoprodol are proposed for H1)

---

## B. Final architecture

### B.1 Principles (binding; any deviation needs an ADR)

1. **The counter never stops.** Billing, stock, udhaar and register entries work fully offline. The device runs the shop; the server keeps the final record.
2. **The chemist is the seller; we are the software.** No inventory, fleet, funds or prescriptions of our own.
3. **Compliance is a feature and lives in code and data.** Schedules, channel policies, retention and kill switches are effective-dated data, not `if` statements.
4. **Catalogue first, AI second.** The composition-keyed master catalogue is the core platform asset.
5. **Shop OS first; discovery is a by-product.** Every batch a chemist stocks becomes availability data at zero extra effort.
6. **Health data by default.** Encrypt, minimise, use no drug names in channels, and never use data for ads.
7. **Speed at the counter is the bar.** Median 3-item bill under 30 s; H1 entry under 20 s (Marg keyboard speed is the comparison).
8. **Bharat-first UX:** icon plus local label plus audio, voice search, assisted onboarding (Mitra), low-end Android.
9. **One deployable, hard module boundaries, tenant- and cell-ready data.**
10. **Postgres-first.** Every paid call is metered behind a provider interface with budgets and kill switches.
11. **For the local chemist, not against them.** No feature that undercuts chemists on price or routes their customers elsewhere for our gain.

### B.2 System context

```
 Owner / Pharmacist / Staff ─┐
 Dukaan Mitra (field agent) ─┘  DUKAAN chemist app (React+Vite; Capacitor Android + PWA trial; desktop/keyboard mode)
 Patient / caregiver ────────── BAZAAR patient app (Next.js 16 PWA; SSR shop + medicine pages)
 Ops / Catalog / Legal ──────── CONSOLE (Next.js; SSO + WebAuthn; maker-checker)
                │
      CloudFront + AWS WAF (India)   S3 public: catalog pack images (shared)
                │
      API (Fastify 5 modular monolith) + WORKER (pg-boss jobs, outbox relay, schedulers, catalog ETL)
                │
      PostgreSQL 17 + PostGIS + pg_trgm (RDS Multi-AZ, ap-south-1)
      S3 private (Rx images, licences, purchase-bill images) SSE-KMS + field-level envelope encryption
      Backups: cross-region snapshot copy to ap-south-2 (pilot); warm standby on trigger
 Providers (interfaces): OtpSender, MessageChannel (WhatsApp utility, 2 DLT SMS vendors, FCM),
   PaymentProvider (UPI intent/QR to shop VPA), MapProvider, AiProvider (India-hosted ASR/vision),
   LicenceVerifier (ONDLS / state portals / manual), GstinVerifier (GSP), CatalogSources (CDCI, NDR API, NPPA, JA)
 Later: ABDM HIP gateway, ONDC via TSP, GST e-invoice G2B import, Pharmarack/distributor connectors, OPD-insurance partners
```

- **Delivery** is a mode inside Dukaan (R5, gated).
- **Mitra** is a mode inside Dukaan (onboarding: licence photo, geo-tagged shop photo, pin).
- **Desktop mode:** the same React build runs as an installed PWA or Capacitor window on a Windows PC, with full keyboard shortcuts, for town chemists moving off Marg.

### B.3 Bounded contexts

Each context gets its own Postgres schema and a `modules/<ctx>/` folder. Contexts talk only through service calls or outbox events.

| # | Context | Owns | Release |
|---|---|---|---|
| 1 | Identity & Access | person, device, session, otp, shop_membership (OWNER/PHARMACIST/STAFF/AGENT_TEMP), PIN, permissions, consent_record, dsr_request, ops roles | R0 |
| 2 | Shop & Licensing | shop (geo, tier, district LGD, tz), drug_licence (form, number, state, validity, verification), pharmacist (council reg no., HPR), licensing_email (GSR 220(E)), GSTIN/composition status, HFR id | R0 |
| 3 | Sync (platform) | op_log, change feed, device health, Rx image upload queue | R0 |
| 4 | **Medicine Catalog (global)** | substance, generic_product (composition key), brand_product (pack, GTIN, storage, class), schedule_assignment (effective-dated), tax_rate (effective-dated), NPPA ceiling, Jan Aushadhi map, curation queue | R0 (seed) → R1 |
| 5 | **Regulatory Rules** | channel_policy (schedule × channel × state → action), feature kill switches, licence-scope rules, retention_policy | R0 |
| 6 | Inventory | shop_sku, batch (base units, MRP per batch), stock_movement (append-only), opened pack, availability bucket | R1 |
| 7 | Purchasing | distributor, purchase_invoice and lines, supplier_item_map, payables ledger, supplier_return (expiry/breakage/recall, LBE claim lifecycle) | R1 (manual entry) → R2 |
| 8 | **Dispensing / POS** | bill, bill_line (batch snapshot, GST), payments, invoice series, returns, held bills, day close, Rx gate, pharmacist sign-off, substitution record | R1 |
| 9 | **Compliance Registers** | h1_entry, schedule_x_ledger, ndps_ledger (R2), register corrections, exports in state formats | R1 (H1) → R2 |
| 10 | Prescriptions | prescriber list, prescription (images, source, verification, validity), prescription_item with dispensed counters | R1 (capture) → R3 (patient upload) |
| 11 | Patients & Khata | shop_patient (encrypted), ledger_entry (append-only), balance, aging, reminders, refill_plan (R4) | R1 |
| 12 | Discovery | shop_public, availability_public (policy-filtered, no PII), H3 caches, ranking | R3 |
| 13 | Reservations | reservation, lines, holds, events, arrange_request, reservation_issue | R3 |
| 14 | Fulfilment | delivery task with GSR 220(E) checklist, OTP handover, e-bill | R5 (gated) |
| 15 | Payments | UPI intent/QR to the shop VPA, confirmation source; SaaS subscription billing (our own invoices) | R1 (counter UPI) / R2 (subscriptions) |
| 16 | Notifications | templates (i18n, DLT ID, **no drug names**), routing, cost metering | R0 (OTP) → R3 |
| 17 | Trust, Grievance & Support | shop rating (service only), reports, grievance with timers, support_ticket with diagnostics bundle | R1 (support) → R3 |
| 18 | Analytics | product events (consent-aware), daily_shop_rollup, GSTR-1/HSN, expiry-at-risk value, platform KPIs | R0 (events) → R2 |
| 19 | AI Gateway | ai_call log, quotas, cache, provider registry, per-feature kill switch | R1 (voice) |
| 20 | Admin/Ops | KYC/licence queue, catalog curation and schedule assignment (maker-checker), flags, Mitra management, audit viewer, support_access_grant | R0-thin → grows |
| 21 | Integrations | ABDM HIP, ONDC, e-invoice JSON import, distributor connectors, OPD insurance | R5–R6 |

### B.4 Tech stack

The stack is unchanged from the kirana version except where marked.

| Layer | Choice |
|---|---|
| Repo | pnpm + Turborepo: `apps/{api,worker,dukaan,bazaar,console}`, `packages/{contracts,domain,i18n,ui,sync-core,catalog-core,config}`, `infra/`. **New:** `catalog-core` holds composition-key normalisation, schedule evaluation and the scan parser, shared by device and server |
| Runtime / backend | Node 24 LTS, TypeScript strict, Fastify 5 (kept) with helmet, cors, rate-limit, multipart, request-id |
| ORM / SQL | Prisma 7 multiSchema for CRUD; reviewed raw SQL for RLS, PostGIS, guarded stock updates, registers and reports |
| Database | PostgreSQL 17, PostGIS 3.5, pg_trgm, unaccent; pg_partman from R4 |
| Geo | PostGIS geography plus GiST/KNN; H3 r7/r8/r9 computed in the app; LGD district codes (needed for the GSR 220(E) same-district rule) |
| Jobs / events | pg-boss plus transactional outbox, CloudEvents, inbox dedupe. Durable jobs stay in Postgres |
| Cache / short-lived state | **Valkey 8 (Redis-compatible) from R0** (ADR-011, revised R0-S3): OTP codes and send limits, shared API rate limits, PIN lockouts, session revocations, token-version and membership caches. Never the only copy of business data |
| Search | pg_trgm plus tsvector over brand, salt, Devanagari and Roman transliterations (IndicXlit offline at ETL) and a phonetic key (e.g. "kroshin" → Crocin). Typesense on the state-scale trigger |
| Chemist app | React 19 + Vite, TanStack Query/Router. **Local store (changed):** SQLite via a Capacitor plugin on Android (app-private, durable), behind a `LocalStore` interface in `sync-core`. Dexie/IndexedDB only for the PWA trial build. Capacitor plugins: ML Kit barcode (EAN-13, DataMatrix, QR), camera, Bluetooth ESC/POS, FCM, SMS auto-read, Android Keystore. Desktop keyboard mode |
| Patient app | Next.js 16 PWA, RSC, ISR shop and medicine pages, TWA later |
| Console | Next.js 16 + shadcn, BFF with httpOnly cookie, no NextAuth |
| UI / i18n | `packages/ui` (shadcn/Radix retuned); FormatJS; stable backend error codes such as `RX_REQUIRED`, `BATCH_EXPIRED`, `ABOVE_MRP`, `SCHEDULE_BLOCKED`, `LICENCE_SCOPE` |
| Contracts | zod in `packages/contracts`, generating OpenAPI and typed clients |
| Domain lib | `packages/domain`: paise money, MRP-inclusive GST back-calculation, FEFO allocation, pack↔base-unit conversion, expiry-month rule, aging, Indian FY, shop timezone |
| Storage | S3 ap-south-1. Rx images compressed on device (target ≤250 KB, ESTIMATE), stored encrypted, moved to S3 IA after 90 days |
| Hosting / CI | AWS ap-south-1, ECS Fargate Graviton, OpenTofu. GitHub Actions gates as before **plus**: a pharmacy rule test suite (Rx gate, loose conversion, MRP ceiling, expired batch never sold, H1 written atomically), cross-tenant suite, sync chaos suite |

### B.5 Data model

**Conventions**
- UUIDv7 client IDs; `bigint` paise.
- **Quantities are integer base units** (tablet, capsule, ml, g or unit) with `units_per_pack` and `divisible`.
- `timestamptz` plus `business_date` in the shop's timezone; Indian FY.
- Append-only tables: `stock_movement`, `ledger_entry`, `payable_entry`, `h1_entry`, `schedule_x_ledger`, `audit_log`, `consent_record`, `reservation_event`.
- `row_version` plus tombstones on syncable tables.
- Tenant tables: PK `(shop_id, id)`, and every index leads with `shop_id`.

**Expiry convention (ADR-008):**
- Stored as `expiry_month` (a date on the 1st of the month).
- The batch is **legally expired after the last day of that month** in the shop's timezone.
- The sale block applies from the 1st day after the expiry month.
- A shop-configurable "do not sell within N days" warning defaults to 30.
- This replaces the legacy "1st of month, server time" rule. A pharmacist adviser must confirm the convention.

**Global, platform-owned tables (readable by every shop, written only by catalog ops and ETL)**

```
catalog.substance(id, cdci_code, inn_name, names{hi,en,latn,..}, synonyms[], ndps_class NONE|NARCOTIC|PSYCHOTROPIC)
catalog.generic_product(id, cdci_code, ndr_code, dose_form, release_type IR|SR|ER|MR|DR, route,
        composition_key UNIQUE  -- sorted substance codes + normalised strength + form + release
        , nti_flag)              -- narrow therapeutic index → substitution warning
catalog.generic_ingredient(generic_product_id, substance_id, strength_num, strength_unit, basis)
catalog.brand_product(id, ndr_code, generic_product_id NULL, brand_name, manufacturer, marketer,
        product_class DRUG|DEVICE|COSMETIC|FOOD_NUTRA|AYUSH|FMCG, pack_type STRIP|BOTTLE|TUBE|VIAL|BOX|UNIT,
        units_per_pack, base_unit TAB|CAP|ML|G|UNIT, divisible, volume_ml, ethanol_pct NULL,
        gtins[], storage ROOM|COOL|FRIDGE_2_8|FROZEN, jan_aushadhi, names{..}, search_terms, images[],
        source CDCI|NDR|NPPA|JA|SHOP_INVOICE|CURATOR, status DRAFT|ACTIVE|DISCONTINUED|BANNED)
catalog.schedule_assignment(id, target SUBSTANCE|GENERIC|BRAND, target_id,
        class OTC|G|H|H1|X|NDPS|C|C1|H2_QR|LICENSED_SELLER_ONLY|BANNED_FDC|RESTRICTED_FDC,
        effective_from, effective_to, notification_ref, maker_id, checker_id)       -- maker-checker
catalog.brand_regulatory (materialised per brand, recomputed by ETL when an assignment changes):
        rx_required, register NONE|H1|X|NDPS, licence_forms_required[], public_search SHOW|RX_BADGE|HIDE,
        reserve ALLOW|RX_PHARMACIST|BLOCK, delivery ALLOW|RX_PHARMACIST|BLOCK, ads BLOCK|SANCTION, banned
catalog.tax_rate(id, brand_product_id NULL, hsn, gst_rate_bp, effective_from, effective_to, notification_ref)
        -- nil-rated list is per product name; default 5% for HSN 3003/3004
catalog.price_ceiling(generic_product_id, pack_spec, ceiling_paise_per_unit, effective_from, so_ref)  -- NPPA
catalog.ja_equivalent(generic_product_id, pmbi_code, ja_mrp_paise)
catalog.curation_item(id, proposed_by_shop_id, payload, evidence (invoice line), state, reviewer)
regulatory.channel_policy(id, rule_key, channel COUNTER|RESERVE|DELIVERY|PUBLIC_SEARCH|REMINDER|ADS,
        action ALLOW|ALLOW_RX_CHECK|HIDE|BLOCK, state_code NULL, effective_from, effective_to, flag_key, reason)
regulatory.retention_policy(data_class, retain, legal_basis, action DELETE|PSEUDONYMISE|ARCHIVE, approved_by)
ref.admin_area(lgd_code, level, parent, name_i18n, centroid, tier)   ref.pincode(code, centroid, district_lgd)
```

**Shop and identity**

```
shop.shop(id, cell_id, state_code, district_lgd, name_i18n, slug, tier VILLAGE|T3|T2|T1, location, accuracy_m,
          h3_r7, h3_r9, tz, hours, upi_vpa, gst_status REGISTERED|COMPOSITION|UNREGISTERED, gstin,
          licensing_email, licensing_email_registered_evidence, hfr_id, status, reserve_enabled,
          delivery_enabled (default false), last_heartbeat_at, subscription_plan)
shop.drug_licence(shop_id, id, form FORM_20|FORM_21|SCHEDULE_X_RETAIL|FORM_20A_RESTRICTED|FORM_20B|FORM_21B,
          number, issuing_state, valid_from, valid_to, doc_s3, verified_via ONDLS|STATE_PORTAL|MANUAL,
          verified_by, verified_at)      -- the Schedule X form pairing per state is UNVERIFIED; stored as data
shop.pharmacist(shop_id, id, person_id, council_state, reg_no, qualification, hpr_id, photo_s3, verified_at, active)
identity.shop_membership(shop_id, person_id, role OWNER|PHARMACIST|STAFF|AGENT_TEMP, pharmacist_id NULL, pin_hash, active)
```

**Inventory and purchasing (tenant)**

```
inventory.shop_sku(shop_id, id, brand_product_id NULL, local_name, rack, reorder_level_base,
          price_policy MRP|DISCOUNT_BP, discount_bp, is_discoverable, row_version)
inventory.batch(shop_id, id, shop_sku_id, batch_no, expiry_month, mfg_month, mrp_paise_per_pack,
          ptr_paise, pts_paise, qty_in_base, qty_left_base, opened_pack_left_base, supplier_id,
          purchase_line_id, status SELLABLE|QUARANTINE|EXPIRED|RECALLED|RETURN_BASKET,
          UNIQUE(shop_id, shop_sku_id, batch_no, expiry_month))
inventory.stock_movement(shop_id, id, batch_id, type SALE|PURCHASE|FREE_QTY|CUSTOMER_RETURN|SUPPLIER_RETURN|
          EXPIRY_WRITE_OFF|BREAKAGE|RECALL|COUNT_ADJUST|OPEN_PACK|HOLD|RELEASE, qty_delta_base,
          unit_cost_paise, ref_type, ref_id, actor_membership_id, op_id, device_id, hlc)
purchasing.distributor(shop_id, id, global_distributor_id NULL, name, gstin, dl_numbers[], state_code,
          credit_days, return_window_days, lbe_terms)
purchasing.purchase_invoice(shop_id, id, distributor_id, invoice_no, invoice_date, source MANUAL|CSV|EINVOICE_JSON|OCR,
          totals, due_date, image_s3, UNIQUE(shop_id, distributor_id, invoice_no))
purchasing.purchase_line(shop_id, id, invoice_id, shop_sku_id, batch_no, expiry_month, qty_packs, free_packs,
          mrp_paise, ptr_paise, discount_bp, gst_rate_bp, hsn)   -- CHECK mrp >= ptr
purchasing.supplier_item_map(shop_id, distributor_id, supplier_code_or_name, brand_product_id, confirmations)
purchasing.payable_entry(shop_id, id, distributor_id, kind INVOICE|PAYMENT|DEBIT_NOTE|CREDIT_NOTE|ADJUST, amount_paise, ref, op_id)
purchasing.supplier_return(shop_id, id, distributor_id, kind EXPIRY|NEAR_EXPIRY|BREAKAGE|RECALL, challan_no,
          state DRAFT|SENT|ACKNOWLEDGED|CREDITED|SHORT_PAID|REJECTED, claimed_paise, credited_paise) + lines(batch_id, qty_base)
```

**Dispensing, compliance and Rx (tenant)**

```
billing.invoice_series(shop_id, device_id, fy, doc_type, prefix, next_no)
billing.bill(shop_id, id, series, number, doc_type TAX_INVOICE|BILL_OF_SUPPLY|CASH_MEMO, channel COUNTER|RESERVATION|DELIVERY,
          shop_patient_id NULL, reservation_id NULL, dispensed_by, pharmacist_signoff NULL, totals, client_totals,
          flags {NEG_STOCK, PRICE_DRIFT, OVER_CREDIT, RX_MISSING, PHARMACIST_ABSENT, CLOCK_SKEW},
          device_time, server_time, op_id UNIQUE(shop_id, op_id))
billing.bill_line(shop_id, id, bill_id, shop_sku_id, batch_id,
          snapshot{brand, manufacturer, batch_no, expiry_month, mrp_per_pack, schedule_classes, hsn},
          sold_as PACK|LOOSE, qty_base, unit_price_paise, mrp_ceiling_paise CHECK(unit_price <= ceiling),
          discount_paise, gst_rate_bp, taxable_paise, cgst, sgst, igst, prescription_id NULL, substitution_id NULL)
billing.bill_payment(mode CASH|UPI_DIRECT|KHATA|CARD, amount, ref, confirmation_source)
billing.return/return_line(bill_line_id FK, qty_base <= sold - returned, disposition RESTOCK|WRITE_OFF|SUPPLIER_RETURN)
compliance.h1_entry(shop_id, id, bill_line_id, entry_date, patient_name_enc, patient_address_enc,
          prescriber_name, prescriber_address_or_reg, drug_name, brand_product_id, batch_no, qty_base,
          dispensed_by, pharmacist_signoff, prev_hash, hash, retain_until)          -- written in the bill transaction
compliance.schedule_x_ledger(shop_id, id, brand_product_id, batch_id, kind RECEIPT|ISSUE|RETURN|DESTROY, qty_base,
          counterparty, prescription_id, balance_after_base, prev_hash, hash, retain_until)
compliance.register_correction(shop_id, id, register, target_id, reason, delta, by, at)   -- no UPDATE/DELETE on entries
rx.prescriber(shop_id, id, name, reg_no NULL, council, kind MBBS|SPECIALIST|DENTAL|AYUSH|UNREGISTERED, clinic, phone_enc)
rx.prescription(shop_id, id, shop_patient_id, prescriber_id, rx_date, kind ACUTE|CHRONIC, source COUNTER_PHOTO|PATIENT_APP|EMAIL|ABDM,
          images[{s3_key, sha256, dek_ref}], decision PENDING|APPROVED|DECLINED|NEED_ORIGINAL,
          verified_by_pharmacist, verified_at, original_seen_at, stamped, retain_until)
rx.prescription_item(prescription_id, generic_product_id|brand_product_id, qty_prescribed_base, qty_dispensed_base)
rx.substitution(shop_id, id, bill_line_id, from_brand, to_brand, reason OUT_OF_STOCK|PATIENT_REQUEST|PRICE,
          consent_mode NOT_REQUIRED_OTC|PRESCRIBER_PHONE|PRESCRIBER_WRITTEN, prescriber_id, patient_consent, recorded_by)
patient.shop_patient(shop_id, id, person_id NULL, name_enc, phone_hash, phone_enc, age, gender, address_enc,
          regular_prescriber_id, sensitive_flag, consent_record_id, credit_limit_paise, balance_paise)
khata.ledger_entry(shop_id, id, shop_patient_id, kind OPENING|CREDIT_SALE|PAYMENT|ADJUST, amount_paise, bill_id, due_date, op_id)
patient.refill_plan(shop_id, id, shop_patient_id, generic_product_id, qty_per_day, next_due, consent_record_id)   -- R4
```

**Patient side and discovery (the platform is fiduciary for buyer accounts)**

```
buyer.profile(person_id, lang, h3_r8, discreet_mode, app_pin_hash)   buyer.family_member(person_id, id, label, age_band)  -- R4
buyer.saved_rx(person_id, id, s3_key, dek_ref, retain_until)
discovery.shop_public(shop_id, name_i18n, location, h3_r7, h3_r8, tier, district_lgd, licence_verified_until,
          pharmacist_display{name, reg_no, photo}, hours, open_now, last_heartbeat_at, services{reserve, delivery})
discovery.availability_public(shop_id, brand_product_id, generic_product_id, bucket IN|LOW|OUT, mrp_paise,
          stock_fresh_at, h3_r7, public_policy SHOW|RX_BADGE)    -- HIDE rows are never projected
reservations.reservation(shop_id, id, person_id, family_member_id NULL, state REQUESTED|CONFIRMED_HELD|READY|COLLECTED|
          EXPIRED|DECLINED|CANCELLED, hold_until, pickup_code, rx_required, prescription_id NULL,
          payment PAY_AT_COUNTER, idempotency_key)
reservations.reservation_line(brand_product_id | generic_product_id (any brand, same composition), qty_base,
          held_batch_id, held_qty_base, line_state)
reservations.arrange_request(shop_id, id, person_id, product_ref, qty_base, promised_by, state)
reservations.reservation_issue(shop_id, id, reservation_id, reason, resolution, escalated)
fulfilment.delivery(shop_id, id, reservation_id, gsr220_checklist jsonb, district_match, rx_age_days, delivered_by,
          otp_hash, e_bill_sent_at, state)          -- R5, gated
platform.outbox, inbox, feature_flag, audit_log(shop_id, .., prev_hash, hash)   ops.grievance, support_ticket, support_access_grant
```

**Tenancy (kept from ADR-003, with pharmacy additions)**
- `withShop()` plus RLS FORCE through a non-owner role. Discovery reads public projections through `app_public`.
- **Global catalog tables have no `shop_id`.** Shops read them through a read-only role. Shop proposals go to `curation_item` and stay shop-local (`shop_sku.local_name`) until approved.
- **Licence-scope enforcement:** a sale or purchase of a SKU whose `licence_forms_required` the shop lacks is blocked (code `LICENCE_SCOPE`). Example: Schedule X without the X licence.
- **Patient data never crosses shops.** `shop_patient.person_id` is set **only** when the buyer logs in and explicitly links ("link my record at Shop X"), with a consent record (critique fix).
- Audit hash chains are **per shop**, with a daily global Merkle anchor (critique fix).
- Multi-outlet owners get a `shop_group` in V2. Every outlet keeps its own licence, so each outlet is still its own tenant.

**R1-S1 notes (shop items and curation, server side).** Migration `20261226000000_r1_inventory_curation` adds `inventory.shop_sku` (PK `(shop_id, id)`, device-generated ids, RLS ENABLE + FORCE, change capture with the `shopSkuFeedRowSchema` allow-list) and `catalog.curation_item` (shop-owned: the shop inserts and reads its own rows; ops editors and approvers read the queue and decide). Partial unique indexes keep one active item per (shop, brand) and per case-insensitive local name among unlinked items. The sync commands `inventory.addSku`, `inventory.addLocalItem` and `inventory.updateSku` merge a duplicate add onto the existing item (`merged: true`), also when two pushes race; `active` changes need `shop.manage` or a verified pharmacist. A master pack's size is always copied from the catalogue by a trigger. A local item gets its brand only when a regulatory approver, who is not the link proposer, approves the curation link; the guard triggers re-check role, state order and four-eyes in the database (same trust model as S6: they trust `app.ops_person_id`). Decisions go to the shop's audit chain. `GET /catalog/offline` pages active brand packs by id with classes resolved for today (Asia/Kolkata); partial or missing classification is `['UNCLASSIFIED']`. `catalogVersion` is a hash of counts and latest change times of brand packs, generics, ingredients, substances and approved assignments plus the latest classification boundary on or before today (so it does not turn over at midnight unless a dated classification starts or ends; it does not watch tax rates). It is cached in Valkey for 60 s per generation and day (imports, schedule approvals and curation link approvals bump the generation), computed together with the page in one REPEATABLE READ, READ ONLY transaction, and each page also returns `classesValidUntil` (next boundary) so devices know when cached classes go stale (stale classes block prescription items, `STALE_CLASSES`). `GET /catalog/offline` serves only registered, non-revoked sync devices bound to the login (`deviceId` query parameter), at most 1,000 packs per page, 120 pages per person per minute and 1,500 per IST day, with the limits checked before any database work. The curation queue only covers items of verified (ACTIVE) shops, and open items only while their shop item is active (RLS through `catalog.curation_in_queue`); local items are capped at 200 open proposals and 100 new items per shop per IST day (`RATE_LIMITED`), and merge only with the same pack (the partial unique index includes units per pack and base unit). `withOpsInShop` checks an active ops role inside its transaction. On the device every per-shop table is keyed by `(shop_id, id)` (device migration 4) and feed pages are applied per shop. Device database encryption (SQLCipher through the Capacitor plugin's encryption mode, key in the Android Keystore, adapter refusing unencrypted connections in production builds) is required before the pilot (R1-S8) and not implemented yet. Limitations: a link needs the same base unit and pack size as the local item (otherwise reject it and the shop adds the master pack); a rejected local item stays blocked and cannot be re-proposed; no regional catalogue subset yet (no sales data); a merge also writes the device's id to `inventory.sku_alias` (shop-owned, RLS ENABLE + FORCE, append-only, not in the change feed) in the same transaction, so later ops in the same push batch that still carry the device's id resolve to the real item; every command that names a shop item must resolve it through `findShopSku` (inventory service), including the R1-S2 purchase and stock commands, and the device still re-points its rows when it sees the result (it never rewrites ops the server has already recorded, because their payload hash is stored). Sync feed forward compatibility: on the wire `entity` is any lower-case name (`syncEntityNameSchema`); `syncEntitySchema` lists the entities this contract version knows and the server emits (an integration test matches it against the capture triggers), and devices skip and report entities they do not know, so a newer server never breaks an older app's pull.

### B.6 Discovery and geo

**Query path:**
1. Text or voice → `brand_product_id`s **and** `generic_product_id`s, via trigram and phonetic match over brand, salt and transliterations.
2. Candidate shops via `ST_DWithin` at the tier-max radius (GiST), KNN order, LIMIT 60.
3. Index-only join on `availability_public`.
4. Results are grouped "this brand" first, then "same salt" (information only).

**Policy filter at projection time:** H1, X, NDPS, banned and licensed-seller-only-without-licence rows are never projected. Rx rows carry `RX_BADGE`. This keeps policy out of the hot read path.

**Radius defaults** (hypotheses to field-validate; sources disagree):

| Tier | Start | Adaptive cap |
|---|---|---|
| Village | 10 km | 25 km |
| T3 | 5 km | 15 km |
| T2 | 3 km | 8 km |
| T1 | 2 km | 5 km |

- Adaptive steps continue until there are at least 3 shops with stock.
- Village results come in two sections: "Gaon/paas ki dukaan" and "Tehsil/shahar".

**Stock confidence** (same mechanism as before, re-labelled):

| Last sync | Label |
|---|---|
| Under 15 min and above the safety buffer | "In stock" |
| Under 24 h | "Probably available, call to confirm" |
| Older | "Ask shop" |

- No heartbeat for 24 h: the shop is dropped from reservation results.

**Ranking:**
- Inputs: distance, stock confidence, open-now, reservation reliability (confirm rate, ready time) and verified pharmacist present.
- **No paid placement and no price ranking for Rx drugs.** MRP is shown; a shop's lower price is shown only for non-Rx items and never as a banner.

**Fast selling (legal forms only):**
- Reserve with voice alert to the shop; auto-confirm for connected shops when stock is live.
- WhatsApp utility button "Confirm / Not available" after 3 min.
- Auto-expire unconfirmed requests (urban 15 min, village 45 min; hypotheses) and offer the next shop. Each new shop is a **fresh request** the buyer confirms.
- *Mangwa do* arrange requests.
- Chemist-to-chemist referral lookup inside Dukaan.
- Refill reminders (R4).

**Caching:**
- No-PII responses are cached for 60 s at CloudFront, keyed by `(h3_r8, query, lang)`.
- Shop pages use ISR. **Medicine info pages** (salt, pack image, availability CTA) carry **no promotional content**.

**Locating the buyer and storing location:** as before (GPS, then LGD/pincode picker, then the shop link). The profile keeps only H3 r8.

### B.7 Offline and sync

ADR-007 is kept, with the fixes below.

**Device data:**

| Data | Contents and size |
|---|---|
| Catalog | Regional subset of the master (top about 20–30k brand packs by regional sales, about 8–12 MB compressed, ESTIMATE). Search on a miss is an online lookup, with an "add from master" pull |
| Shop data | Shop SKUs, batches, patients, ledger, 90 days of bills, registers for the last 30 days, prescriber list |
| Queues | Outbox, plus an **Rx image queue** encrypted with an Android Keystore key |

**Commands:**
- `CreateBill` (with lines, batch allocations, register entries, Rx links)
- `RecordPurchase`, `AdjustStock(batch, reason)`, `OpenPack`
- `RecordPayment`, `AddLedgerEntry`, `CreatePatient`
- `CapturePrescription` (metadata; the image uploads separately and resumably)
- `ConfirmReservation` / `MarkReady` / `Collect` (online-required states fall back to the WhatsApp button)

**Safe pull cursor (critique fix):**
- The change feed returns only rows with `row_version` below the **safe high-water mark**, derived from `pg_snapshot_xmin(pg_current_snapshot())`, tracked through an xid8 column per row.
- It re-reads a small overlap window, and the client upserts idempotently.
- A chaos test runs concurrent long transactions.
- **Built in R0-S5:** feed rows are written by triggers (`sync.change_log`, cursor = (txid, id)). Ordering by transaction id alone can put two writes to the same row in the wrong order (an older transaction can write after a newer one commits), so every change carries a `version` (the feed row id, which grows with each write to a row) and the device applies a change only if its version is newer. With the xmin filter no overlap re-read is needed.
- **R0-S5 security review, fixed in the sprint:** hostile payloads (deep nesting, NUL bytes, control characters) are refused per op instead of returning 500 or jamming the queue; database "bad data" errors (SQLSTATE 22/23) are rejected, not retried forever; a stored outcome is replayed only to the device that sent it and never to a member without the command's permission; feed columns are an allow-list; the app role cannot choose a feed position or un-revoke a device; the feed seed works under a non-superuser owner; cursors from beyond the database's transaction counter (after a restore elsewhere) force a resync; sync auth runs before the request body is read.
- **Open items before the R1 pilot:**
  - *Device control:* revoking a device must also revoke the sessions bound to it, and new devices should need owner approval (a member can otherwise log in again with a new device id). Belongs with device management in the Console.
  - *Feed retention:* `sync.change_log` is never compacted yet. Add compaction (latest row per entity), snapshot bootstrap for new devices, and purge the data of deleted rows (DPDP data minimisation).
  - *Operations:* a long-running write transaction anywhere in the cluster pauses pulls for every shop (correct, but a stall). Set `idle_in_transaction_session_timeout`, run ETL in chunks, alert on the oldest running transaction's age. After a logical restore or a logical-replication upgrade, truncate and re-seed the feed (devices resync automatically).
  - *Temporary rules:* a command refused by a temporary state (e.g. edits locked during verification) is recorded as rejected; the app shows the reason and the user redoes it. Revisit if R1 commands need automatic re-queueing.
  - *Abuse limits:* add a per-member sync rate limit (village shops share carrier IPs, so the per-IP limit is generous).

**Pharmacy conflict rules:**

| Data | Rule |
|---|---|
| Offline bills | Always accepted. The FEFO allocation from the device is honoured if the batch exists; otherwise the server re-allocates and flags it |
| Expired batch sold (clock skew) | Accepted, flagged `CLOCK_SKEW`; owner alert |
| Rx gate | Enforced **on the device** (pharmacist PIN verified locally). The server cannot reject a completed sale, so violations become flags (`RX_MISSING`, `PHARMACIST_ABSENT`) shown to the owner and pharmacist. The register is never back-filled silently |
| Register entries | Append-only and generated from bill lines, so there are no conflicts. Corrections are separate entries |
| Stock | Deltas per batch; negative stock is flagged |
| Reservation holds | **Server-authoritative**: a guarded `UPDATE ... WHERE qty_left - held >= :n` at confirm. The device mirrors holds so the counter cannot sell held units without a warning |
| Price / SKU fields | Per-field LWW by HLC; OWNER beats STAFF |
| Patients | Server merges duplicate phone hashes per shop and returns an ID remap |

**Durability:**
- SQLite on Android (app-private).
- An encrypted daily backup to app storage **plus** server sync as the source of truth.
- The backup key is wrapped by a per-shop key held on the server and unlocked after login on a new device. No user-held key that a lost phone would take with it.
- An "unsynced data" warning blocks logout and uninstall flows in the app.

### B.8 Security and health-data privacy

**Authentication:**
- Phone OTP (WhatsApp template, then SMS).
- 15-minute JWT per audience; rotating, device-bound refresh tokens; `token_version`.
- 4-digit staff PIN; **pharmacist sign-off PIN** (separate, locally verifiable) for H1/X lines and Rx verification.
- **Rx sign-off comes only from an ops-verified pharmacist registration** linked to the member (decided R0-S4), never from a role the owner can assign. A village owner who is the registered pharmacist gets the duty on top of OWNER; a PHARMACIST-role member without a verified registration does not.
- **Ops roles** (LICENCE_REVIEWER = maker, LICENCE_APPROVER = checker) are granted only by an owner-run script. The approver must differ from the reviewer, the submitter and any member of the shop. The database re-checks the grant in the queue RLS policy, so setting the ops context alone shows nothing.
- Ops console: SSO + WebAuthn, with roles (licence reviewer, catalog curator, regulatory editor, grievance officer, support, finance, super-admin) and **maker-checker** for licence approval, schedule assignment, channel-policy changes and kill switches.

**Authorization:**
- Server-side only, shop-scoped.
- Dispensing an H1 or X line requires a PHARMACIST membership's sign-off on the device. The software never auto-fills a pharmacist who did not sign.
- Schedule H counter sales without a pharmacist present are allowed, recorded truthfully and flagged. This policy needs lawyer review.

**Encryption:**
- KMS at rest, plus envelope (field-level) encryption for patient name, phone, address, H1 patient fields and Rx images (per-shop DEK).
- Phone numbers stored as an HMAC blind index.
- Signed, short-lived URLs for Rx images, viewable only by that shop's members and the buyer who uploaded them.

**Privacy UX:**
- No drug names in SMS, WhatsApp, push or lock-screen text.
- A `sensitive_flag` category (sexual health, contraception, HIV, psychiatric, de-addiction) is hidden from history without the app PIN.
- Discreet mode in the patient app.
- No ads use of any health data, ever.

**Roles under DPDP and SPDI:**
- The chemist is the fiduciary for counter patients; we are the processor (DPA in the SaaS contract).
- The platform is the fiduciary for buyer accounts.
- Treat as **SPDI "sensitive" now** and **DPDP-compliant at launch**: consent ledger, notices in each language, rights centre, 72-hour breach runbook, verifiable parental consent (users under 18 need an adult account).

**Retention matrix** (compliance-as-code `retention_policy`; working defaults until the lawyer and CA sign off):

| Data class | Retention | After the period |
|---|---|---|
| H1 register | ≥3 years | Pseudonymise patient fields after the GST retention ends |
| Schedule X Rx copy | ≥2 years | Delete |
| Other Rule 65 records | ≥2 years | Delete |
| Tax invoices | About 72 months (CA to confirm) | Delete |
| Rx images not tied to an H1/X sale | 2 years | Delete |
| Voice clips | Until transcription completes | Delete |
| Buyer location | H3 r8 only | — |
| Logs | 400 days in India | Delete |

**Audit:**
- Hash-chained per shop and written inside the business transaction.
- Inspector export: a signed PDF/CSV of registers with a chain proof.
- Timestamps NTP-synced, for the CCTV linkage proposed by draft GSR 791(E).

**Mobile security:**
- OWASP MASVS-L1, Play App Signing (key custody documented), root detection as a warning, no screenshots on Rx screens (Android `FLAG_SECURE`).
- VAPT before the R3 public launch.

### B.9 AI

**Gateway** (unchanged): budget, cache, provider routing, PII minimisation, zod-validated output, metering and a kill switch per feature.
- Rx images and voice go **only to India-hosted or self-hosted models**.
- Every suggestion is confirmed by a human; we log who accepted what (ICMR 2023).

| Feature | Release | Notes |
|---|---|---|
| Voice search (Hindi + 1 regional) | MVP (R1 counter, R3 patient) | ASR n-best → phonetic match **constrained to our catalogue and the shop's stock** → top 3 with pack images; never free-text. A pronunciation lexicon is built from logs. About ₹0.04 per query (Sarvam pricing, UNVERIFIED) |
| Scan parser: EAN/GTIN, GS1 DataMatrix, H2 QR (URL or text regex) | R1 (keyboard-wedge USB) → R2 (camera) | A convenience, not a compliance duty (H2 binds manufacturers). Test a 200-pack sample in R0 |
| Rule-based same-salt substitutes | R1 (counter, OTC/out-of-stock) → R3 (patient info) | No AI needed; composition key; NTI and release-type warnings |
| Expiry alerts and return-window reminders | R1 | Rules |
| Seasonal reorder templates (monsoon: ORS, antipyretics, antimalarials) | R2 | Rules |
| Distributor bill photo/PDF → purchase lines | R2 (CSV/JSON) → R4 (vision OCR) | Validated in code (expiry format, MRP ≥ PTR, tax maths). Accuracy measured on 200 real bills first |
| Strip/box photo search | R4 | Printed-text OCR plus catalogue match, confirmed by pack image |
| Refill prediction (quantity × dosage) | R4 | Rules |
| Per-shop demand forecast, IDSP district signals | R5 | After 3–6 months of data |
| Rx handwriting pre-fill | R5, **gated** (SaMD opinion) | Line-by-line confirmation; never auto-dispense |
| Drug-interaction alerts | R6, **gated** | Licensed DB (DDInter terms unclear; MIMS/DrugBank commercial); pharmacist-only; major severity only |

### B.10 Observability, operations and costs

**Observability** (kept): OpenTelemetry, CloudWatch plus a 400-day S3 archive, GlitchTip **deferred to R2** (it needs Redis; use CloudWatch and a Sentry-compatible SaaS hosted in India, or none, until then: critique contradiction resolved), client telemetry, and a product analytics event table in Postgres from R0 with consent purpose "service improvement".

**SLOs:**
- Bill sync success ≥99.9%.
- **Register-entry integrity 100%** (nightly reconciliation of H1 entries against H1 bill lines).
- Rx image upload within 24 h ≥99%.
- Discovery p95 ≤300 ms.
- Reservation confirm within SLA ≥80%.
- OTP within 30 s ≥98%.

**NFRs** (critique fix):
- Pilot RPO ≤5 min, RTO ≤4 h; quarterly restore drill.
- k6 load test at 3× the projected peak before R3.
- Monsoon/dengue season is the pharmacy peak, not festivals.

**Scaling triggers:** as in the kirana version (replica, Redis, partitioning, Typesense, cells), plus **catalog ETL extraction** when NDR API sync volume demands it.

**Cost (ESTIMATE):**

| Item | Estimate |
|---|---|
| Pilot infra | About $400–550/month, of which Multi-AZ is about $60+/month (critique correction) |
| Rx image storage | 1k shops × 15 Rx/day × 200 KB ≈ 1.1 TB/year → about $25–30/month in year 1, growing linearly; S3 IA after 90 days |
| Messaging | Lower than kirana: no order-status storms, reminders mostly free `wa.me` share; paid utility only for reservations and refills |
| Catalog ops | 1–2 curators plus a pharmacist reviewer (people cost, ESTIMATE) |

- **Revenue:** freemium chemist app (billing, stock, khata free up to a cap), paid tier at about ₹1,500–2,500/year (UNVERIFIED willingness to pay; validate in the pilot; under eVitalRx at about ₹3,300 and Marg at ₹8–26k).
- Later revenue lines: association white-label, DHIS pass-through, OPD-insurance partnerships.

**Build estimate (ESTIMATE; team of 4–6 engineers plus AI assist):**
- R0: 6–8 weeks.
- R1: 8–10 weeks, split into two field drops.
- R2: 8 weeks. R3: 10–12 weeks.
- Build cost is reported separately from infra cost at each gate.

---

## C. Architecture Decision Records

**ADR-001: Modular monolith plus worker (kept)**
- **Decision:** Fastify API plus a worker from one codebase; one schema per context; dependency-cruiser boundaries.
- **Context:** small AI-assisted team; module-by-module delivery.
- **Alternatives:** microservices; a shapeless monolith.
- **Consequences:** simple operations. Extraction happens only on the B.10 triggers.

**ADR-002: Fresh monorepo and schema, with the legacy pharmacy code as the primary port source (revised)**
- **Decision:**
  - Purge secrets, run `git init` and tag `legacy-snapshot`.
  - Remove the REMOVE list; move the rest to `legacy/`.
  - Port module by module into the new monorepo with one new baseline migration.
  - `legacy/` is deleted at **R2 exit**, once every ADAPT item is ported.
- **Context:** the legacy app is already a pharmacy system (FEFO, batches, POS, returns, udhaar, Rx model) but single-tenant, Float money, with the loose-sale bug, no Rx enforcement and no registers.
- **Alternatives:** patch the existing schema; full rewrite ignoring legacy.
- **Consequences:** fastest path to R1. Every re-audit bug becomes a regression test.

**ADR-003: Shared-schema multi-tenancy with RLS FORCE, global catalog outside tenancy (revised)**
- **Decision:**
  - `shop_id` plus PK `(shop_id, id)` and RLS on every tenant table.
  - Global catalog and regulatory tables are platform-owned and read-only to shops.
  - Per-shop audit hash chain with a daily global anchor.
  - `cell_id`, `state_code` and `district_lgd` on `shop`.
- **Context:** scale to lakhs of chemists; health-data leaks carry the highest penalties; the master catalog must be shared.
- **Alternatives:** schema-per-tenant; a per-shop catalog (the legacy model, which kills cross-shop discovery).
- **Consequences:** defence in depth; discovery and substitutes work across shops; cross-tenant tests are mandatory.

**ADR-004: Phone-OTP identity with pharmacist-aware membership (revised)**
- **Decision:**
  - Global `person`; `shop_membership` roles OWNER/PHARMACIST/STAFF/AGENT_TEMP.
  - The PHARMACIST role is linked to a verified council registration.
  - Separate pharmacist sign-off PIN; own token service; NextAuth dropped.
- **Context:** Rule 65(2) and Pharmacy Act s.42; shared counter devices; the legacy code took the role from the client.
- **Alternatives:** keep the legacy roles ADMIN/PHARMACIST/CASHIER; a vendor auth service.
- **Consequences:** truthful dispenser records and a statutory pharmacist on Rx lines. We own OTP abuse protection.

**ADR-005: Chemist app is React+Vite on Capacitor Android with a native SQLite local store; PWA for trials; desktop keyboard mode (revised)**
- **Decision:** one codebase. A `LocalStore` interface with an SQLite implementation on Android and Dexie on the PWA. ML Kit scanning, ESC/POS, Keystore.
- **Context:** registers and bills are legal records; WebView IndexedDB durability is not designed (critique); town chemists use desktop keyboards.
- **Alternatives:** PWA only; React Native or Flutter; ship a Windows desktop app separately.
- **Consequences:** durable offline records. The R0 spike must measure APK size (target under 15 MB) and SQLite performance on a 3 GB phone.

**ADR-006: Patient app is a Next.js 16 PWA (revised)**
- **Decision:** SSR/ISR shop and medicine pages, discreet mode, no login to search, OTP to reserve.
- **Context:** low-end phones, link sharing, page-weight budget.
- **Alternatives:** native app; SPA.
- **Consequences:** fast first paint. Medicine pages must pass a "no promotion" content lint.

**ADR-007: Sync = command push, change-feed pull with a safe high-water mark, pharmacy conflict policy (revised)**
- **Decision:** as in B.7: xmin-based HWM; device-enforced Rx gate with server flags; register entries derived from bill lines; resumable Rx image queue; per-device invoice series.
- **Context:** the counter never stops; the critique found the cursor could skip rows.
- **Alternatives:** row-level LWW; PowerSync or ElectricSQL (re-evaluated in the R0 spike against the same chaos suite; adopt only if it passes and supports the command model).
- **Consequences:** no lost bills or register entries. The hardest engineering in the platform.

**ADR-008: Paise, integer base units, expiry-month rule, UUIDv7, shop timezone and FY (revised)**
- **Decision:**
  - `bigint` paise.
  - Integer base-unit quantities with pack conversion and an opened-pack state.
  - Expiry stored by month and expired after month-end in the shop's timezone.
  - Loose price = MRP ÷ units_per_pack, rounded half-up to the paisa, and never above the pro-rata MRP.
- **Context:** the legacy loose-sale bug and the 1st-of-month server-time expiry.
- **Alternatives:** milli-units (not needed for medicines); Decimal types.
- **Consequences:** exact maths, identical on device and server.

**ADR-009: Geo on PostGIS plus app-computed H3, LGD districts, hypothesis radii (kept, revised)**
- **Decision:** as in B.6, plus `district_lgd` for the GSR 220(E) same-district rule.
- **Context:** sparse rural chemists.
- **Alternatives:** geohash; vendor maps everywhere.
- **Consequences:** near-zero maps spend. Radii are tuned from pilot data. Map tiles must show GoI-compliant boundaries (gate I).

**ADR-010: Discovery through a policy-filtered public availability index (revised)**
- **Decision:**
  - `availability_public` is projected from batches, with the schedule policy applied at projection.
  - Two-step search (text → brand/generic IDs → geo join).
  - Buckets IN/LOW/OUT; MRP only; stock confidence.
- **Context:** legal (a); H1/X/NDPS must never appear; reads far outnumber writes.
- **Alternatives:** query tenant tables; filter at read time.
- **Consequences:** buyers never touch PII or hidden schedules. A gazette change triggers re-projection.

**ADR-011: Postgres-first infrastructure (kept)**
- **Revised at R0-S3 (client direction):** a Valkey/Redis cache is part of the platform from R0, sized small (a few MB in the pilot; one small ElastiCache node or a container on the API host). Rules:
  - It holds only short-lived state: OTP codes and send counters, API rate-limit counters shared across API instances, PIN lockout counters, session revocations, and short caches (token version, shop membership).
  - PostgreSQL stays the source of truth. Losing the cache must never lose a bill, stock entry or register line.
  - If the cache is down, logged-in chemists keep working (session checks fall back to PostgreSQL), while OTP and PIN checks fail closed (no unlimited guessing).
  - `noeviction`: security counters are never silently dropped.
  - Valkey (BSD licence, Linux Foundation) is chosen over Redis 8 for licence clarity; it is wire-compatible and supported by AWS ElastiCache.
- **Decision (original):** pg-boss, outbox, pg_trgm; Typesense and ClickHouse only on triggers. Durable background jobs stay on pg-boss (transactional with the outbox), not on Redis queues.
- **Context:** pilot of 50–1k shops; small team.
- **Alternatives:** Redis, BullMQ and a search cluster from day one.
- **Consequences:** one extra small moving part from R0, in exchange for multi-instance-safe rate limits, instant logout and fast OTP handling. WAF limits remain the outer layer.

**ADR-012: Payments and monetisation: never hold funds, no prepayment for Rx, no commission on medicine sales (revised)**
- **Decision:**
  - Counter: cash, UPI QR to the shop's VPA, khata.
  - Reservations: **pay at counter**.
  - Prepaid non-Rx only in R5, after shop confirmation.
  - Revenue = SaaS subscription invoiced by us, with 18% GST on our own invoices.
- **Context:** prepayment for Rx would make a reservation look like an online sale; commission leaks and draws AIOCD hostility (critique).
- **Alternatives:** per-order commission; a PA split from day one.
- **Consequences:** almost no refund disputes, no PA licence, no TCS exposure (CA to confirm). Revenue depends on willingness to pay, validated in the pilot.

**ADR-013: Discreet notifications (revised)**
- **Decision:**
  - Push, then WhatsApp utility, then SMS, with no drug names.
  - No WhatsApp ordering or catalogue.
  - Khata and refill reminders by free `wa.me` share by default.
  - DLT templates per language; cost metering.
- **Context:** Meta Commerce Policy; SPDI; shared phones.
- **Alternatives:** a WhatsApp bot (blocked).
- **Consequences:** lower messaging cost, privacy by default.

**ADR-014: AI gateway with pharmacist-in-the-loop; no clinical AI in MVP (revised)**
- **Decision:** the B.9 table. Catalogue-constrained outputs only. Rx pre-fill and interaction alerts wait for a SaMD opinion.
- **Context:** CDSCO MDSW guidance Jul 2026; ICMR ethics; AIOCD stance on AI prescriptions.
- **Alternatives:** LLM Rx reading in MVP.
- **Consequences:** low regulatory risk. AI value comes first from search and data entry.

**ADR-015: Compliance as code: effective-dated schedules, channel policy, per-state kill switches, retention matrix (replaces the category gating engine)**
- **Decision:**
  - `schedule_assignment` with notification references and maker-checker.
  - Materialised `brand_regulatory`.
  - `channel_policy` per state; `retention_policy`.
  - Kill switches for reserve, delivery, OTC-online and AI features, per state and nationwide, effective without a release.
- **Context:** pregabalin, Schedule K syrups and high-alcohol orals changed in 2026; GSR 220(E) is revocable; state variations exist.
- **Alternatives:** hard-coded rules; a category tree.
- **Consequences:** a gazette change becomes a data change plus re-projection. Requires a regulatory-watch owner and weekly gazette review.

**ADR-016: Two-level medicine catalog keyed on composition (new)**
- **Decision:**
  - Global substance → generic_product (composition key) → brand_product; per-shop `shop_sku`.
  - **Seed:** CDCI flat files (after review of `License.txt`).
  - **Enrich:** NPPA ceilings, Jan Aushadhi.
  - **Grow:** confirmed distributor invoice lines through `supplier_item_map` and curation.
  - Normalise to CDCI and National Drug Registry codes; apply for NDR API access now.
  - **Never ship scraped e-pharmacy datasets** (testing only).
- **Context:** no single free authoritative API; legacy `genericName` equality matches every null to every null.
- **Alternatives:** a licensed commercial DB (CIMS/MIMS); a per-shop free-text catalog.
- **Consequences:** substitutes, salt search, discovery and scanning all work. Needs curators and a pharmacist reviewer.
- **Built in R0-S6 (ADR-015 and ADR-016):**
  - Schemas `catalog` (substance, generic_product, generic_ingredient, brand_product, schedule_assignment, tax_rate) and `regulatory` (channel_policy, kill_switch). The catalog is global (no shop_id); the API role can only read it, and the schema owner loads it with `catalog:import` (idempotent upsert by code, composition key from `packages/catalog-core`).
  - Classification: the most specific level in force wins (brand over generic over substance); classes within a level are united. Nothing in force means UNCLASSIFIED, which has its own channel rules (blocked or hidden everywhere). A missing rule means BLOCK. Fail-closed exceptions: BANNED, NDPS and X at any level are never removed by a more specific assignment; a substance the catalog marks as narcotic or psychotropic counts as NDPS; a combination where only some ingredients are classified is also treated as unclassified.
  - Channel rules: a state can tighten national law, never relax it (the most restrictive of the national and state rows wins; no national row means BLOCK). Kill switches (`channel:<CHANNEL>` or the flag key on a rule, national or per state) override everything. Seeded: 72 conservative default rules (pending sign-off, client question 14) and national switches keeping reserve, public search, delivery and ads off.
  - Maker-checker: REGULATORY_EDITOR proposes, a different REGULATORY_APPROVER decides. Approved rules never change, except that a successor proposal (`supersedesId`, same key, starting inside the old rule) ends the old one when it is approved. Overlapping approved windows are refused (exclusion constraints, `RULE_OVERLAP`). Kill switches: one person stops; restarting needs a request and a different person who is a REGULATORY_APPROVER. Changes take effect today or later (no back-dating); dates must lie between 2000 and 2100.
  - Enforced three times: API role checks, RLS by ops role, and BEFORE triggers that allow only the legal transitions (the decider must be the current ops person; content never changes; an approved rule ends only when the same person has just approved its successor; timestamps come from the database clock; no deletes). Limit: the triggers trust `app.ops_person_id`, which the API role sets, so they stop API bugs, not an attacker running arbitrary SQL as the API role. Binding the ops identity cryptographically (a signed token checked by a SECURITY DEFINER function) is an open item before the Console ships.
  - Devices read `/regulatory/snapshot` (ETag/304). The server caches it in Valkey for at most 30 s under a generation number that every approval or kill switch bumps, so a stop applies on the next read and a slow reader cannot put a stale copy back.
  - Search: two trigram-indexed branches (brand name, salt name), at least 3 characters, a 1.5 s statement timeout and 60 searches per person per minute. Measured on 200k synthetic brands: about 0.3 s, 0.8 s worst case.
  - Catalog import refuses changes that would reclassify an existing item (brand re-linked to another generic, generic composition changed) unless `--allow-reclassify` is given, and always refuses them for items with approved assignments; duplicate GTINs are refused.
  - Open items: a rule tying product class to generic; an audit trail for catalog loads (today the operator log of the import script is the trail); brand detail takes the state from the caller, so any server-side enforcement in R1+ must take it from the shop; one regulatory person can stop counter sales nationwide by design (add alerting before go-live).

**ADR-017: The licensed chemist is the seller of record; the platform is SaaS plus discovery (new)**
- **Decision:** no platform inventory, dark stores, fleet, teleconsult, prescriptions or pricing. All invoices are issued by the chemist from their licence and GSTIN.
- **Context:** Delhi HC; Madras HC; draft DMDC Bill; AIOCD grievances; PharmEasy, Flipkart and Udaan failures.
- **Alternatives:** an inventory e-pharmacy or quick-commerce model.
- **Consequences:** a defensible legal position, association-friendly positioning, slower GMV-led growth.

**ADR-018: Reserve-and-pickup is the default buyer transaction; delivery sits behind a GSR 220(E) gate (new)**
- **Decision:**
  - Reservation = stock hold (4–24 h) with a pickup code and pay at counter.
  - Rx verification by the shop's pharmacist; the original Rx is seen at the counter.
  - H1 reservations are off until counsel approves; X and NDPS never.
  - Delivery is in R5 with the full GSR 220(E) checklist in code, plus kill switches.
- **Context:** legal (b) and (c); the fact-check.
- **Alternatives:** delivery-first (quick commerce).
- **Consequences:** rural "know before you travel" value without delivery risk. Holds are server-authoritative.

**ADR-019: Compliance registers are immutable projections written in the sale transaction (new)**
- **Decision:**
  - H1 and Schedule X entries are created atomically with the bill (and on device offline); NDPS ledger in R2.
  - No update or delete, only correction entries; hash-chained.
  - State-format exports; retention from `retention_policy`.
- **Context:** Rule 65; inspector audits; the legacy app has no registers.
- **Alternatives:** separate manual register screens.
- **Consequences:** zero extra entry work for chemists and audit-ready records. A register bug is a P1 incident.

**ADR-020: Prescription and patient data handling (new)**
- **Decision:**
  - Per-shop DEK envelope encryption for Rx images and patient identifiers.
  - Signed short-lived URLs; `FLAG_SECURE`; sensitive category plus PIN; no drug names in channels.
  - A dispensed-quantity counter per Rx to stop endless reuse.
  - Buyer ↔ shop patient link only by explicit buyer consent.
- **Context:** SPDI and DPDP; shared phones; the critique's processor/fiduciary conflict.
- **Alternatives:** plain S3 SSE only.
- **Consequences:** strong privacy; key management adds complexity.

**ADR-021: Substitution policy (new)**
- **Decision:**
  - Matching only on the composition key (same strength, form and release); warnings for NTI drugs.
  - OTC and out-of-stock: pharmacist action, logged.
  - H/H1/X: locked behind **prescriber-consent capture**.
  - Patient side: information only.
- **Context:** Rule 65(11)/(11A) (secondary summary; counsel to confirm).
- **Alternatives:** a free "swap to cheaper" button (Truemeds-style).
- **Consequences:** lawful savings; Jan Aushadhi shown as information.

**ADR-022: Integrate with distributors; do not disintermediate (new)**
- **Decision:**
  - R1: manual purchase entry.
  - R2: CSV/XLS mapping (Marg, DAVA, Allied formats), GST e-invoice JSON import, payables, expiry returns and LBE claims.
  - R4: order forwarding to the chemist's own distributor (PDF/WhatsApp/CSV).
  - Later: Pharmarack-style connectors and a distributor view.
  - Never a B2B marketplace or credit book of our own.
- **Context:** Pharmarack survives; Udaan, Retailio and Saveo did not.
- **Alternatives:** a B2B marketplace.
- **Consequences:** distributors become allies and a data source for the catalogue.

**ADR-023: Release order: Counter (R1) before Discovery (R3) (new)**
- **Decision:** as in sections F and G.
- **Context:** availability data only exists once chemists bill and stock digitally (market implication 1).
- **Alternatives:** Khata-only R1; patient app first.
- **Consequences:** the patient value proposition arrives later but is honest ("in stock" means in stock).

---

## D. Capability map

**Tags:** MVP = R1–R3 · V1 = R4 · V2 = R5 · Later = R6. A † marks a gated item (see section I).

### D.1 Chemist app (Dukaan)

| Area | Feature | Tag |
|---|---|---|
| Onboarding | Phone OTP, language, shop details, GPS pin + photo, Mitra mode | MVP (R1) |
| Onboarding | Drug licence capture + ONDLS/state verification, pharmacist registration, GSTIN/composition status, UPI VPA | MVP (R1) |
| Onboarding | HFR/HPR IDs | MVP (optional) |
| Onboarding | Opening stock import (Excel/Marg/Vyapar export); khata import | V1 (R2 for Excel) |
| Catalog | Add from master by search (brand, salt, Hindi/Roman phonetic), USB scanner | MVP (R1) |
| Catalog | Camera scan (EAN, DataMatrix, H2 QR) | MVP (R2) |
| Catalog | Local item + curation proposal; rack location; schedule badges | MVP (R1) |
| Stock | Batch stock in base units, strip/loose, opened pack, FEFO | MVP (R1) |
| Stock | Adjust by batch with reason (breakage, count, expiry write-off) | MVP (R1) |
| Stock | Expiry alerts at 180/90/60/30 days, expired lock, expiry-at-risk value | MVP (R1) |
| Stock | Low stock / reorder list | MVP (R1) |
| Stock | Seasonal reorder templates | MVP (R2) |
| Stock | ML forecast | V2 |
| Purchases | Manual purchase-bill entry (batch, expiry, MRP, PTR, free qty, GST) | MVP (R1) |
| Purchases | Distributors with payables ledger and due dates | MVP (R2) |
| Purchases | CSV/XLS mapping, e-invoice JSON import | MVP (R2) |
| Purchases | Bill photo OCR | V1 |
| Purchases | Order forwarding to distributor | V1 |
| Supplier returns | Return basket, challan, LBE claim lifecycle, aging | MVP (R2) |
| Billing | Offline bill: search/voice/scan, FEFO, strip/loose, MRP ceiling, GST 5%/nil MRP-inclusive, doc types (tax invoice / bill of supply / cash memo), per-device series | MVP (R1) |
| Billing | Payments: cash, UPI QR, khata, split | MVP (R1) |
| Billing | Receipt with licence no., GSTIN, batch + expiry + MRP per line, pharmacist reg no. on Rx bills; WhatsApp share; Bluetooth 58/80 mm | MVP (R1) |
| Billing | Returns validated against the bill with disposition; held bills; day close | MVP (R1) |
| Billing | Multi-counter, shifts | V1 |
| Billing | GST e-invoice (IRP) for large shops | Later |
| Rx & registers | Rx photo capture linked to bill; prescriber list; pharmacist PIN sign-off | MVP (R1) |
| Rx & registers | **H1 register, auto-generated, printable** | MVP (R1) |
| Rx & registers | Schedule X ledger (licensed shops), NDPS psychotropic ledger, inspector export pack | MVP (R2) |
| Rx & registers | CCTV timestamp linkage | Later (if GSR 791(E) is final) |
| Substitutes | Same-salt panel for OTC/out-of-stock | MVP (R1) |
| Substitutes | Prescriber-consent capture for H/H1/X † | MVP (R2) |
| Substitutes | Jan Aushadhi info | MVP (R2) |
| Khata | Patients, udhaar entries, balance, statement, aging, credit limit, `wa.me` reminders, voice readout | MVP (R1) |
| Khata | Patient profile (regular doctor, consented chronic list) | MVP (R2) |
| Reservations | Request inbox with voice alert, confirm/hold, Rx review (approve/decline/need original), ready, collect via pickup code → bill | MVP (R3) |
| Reservations | *Mangwa do* arrange requests; chemist-to-chemist referral lookup | MVP (R3) |
| Reservations | H1 reservations † | V2 |
| Refills | Refill plans and reminders (consented) | V1 |
| Delivery | Own-staff delivery with GSR 220(E) checklist † | V2 |
| Reports | Aaj home, sales, GSTR-1/HSN, purchase register, expiry/dump report | MVP (R2) |
| Reports | Jan Aushadhi/PMBI reports | V2 |
| Reports | ABDM HIP / DHIS † | V2 |
| Settings | Staff by phone, roles and PINs, licences, hours, radius, discoverability toggle per SKU | MVP |
| Settings | Paid tier | MVP (R2) |
| Settings | Multi-outlet | V2 |
| Settings | Association white-label | V2 |
| Settings | ONDC † | Later |

### D.2 Patient/Buyer app (Bazaar)

| Feature | Tag |
|---|---|
| Language-first entry; location (GPS / village picker / shop link); browse without login | MVP (R3) |
| Search by brand or salt in Hindi/Roman/regional script, voice (Hindi + 1); results with pack image | MVP (R3) |
| Nearby verified chemists with stock confidence, distance, open-now, call shop; "same salt" info | MVP (R3) |
| Shop trust card (licence, pharmacist name/photo/reg no., GSTIN) | MVP (R3) |
| Reserve and pick up (pay at counter); Rx photo upload for pharmacist pre-check; pickup code | MVP (R3) |
| *Mangwa do* request; reservation status; cancel; service rating (shop only, not medicines) | MVP (R3) |
| Discreet mode, app PIN, privacy and rights centre, grievance | MVP (R3) |
| Khata/patient-record link with explicit consent | V1 |
| Strip/box photo search; Rx photo search assist | V1 |
| Family profiles (Maa/Papa), caregiver remote reservation | V1 |
| Refill reminders (voice, no drug names) | V1 |
| Dosage readback (TTS + pictograms) at pickup | V1 |
| OTC whitelist ordering; prepaid non-Rx after confirmation † | V2 |
| Delivery from the chemist (GSR 220(E)) † | V2 |
| ABHA Scan & Share | V2 |
| OPD-insurance cashless at partner chemists | Later |
| ONDC buyer interop | Later |

### D.3 Ops console

| Feature | Tag |
|---|---|
| Licence and pharmacist verification queue (ONDLS/manual), expiry monitor, auto-hide | MVP (R1) |
| Catalog curation: merge shop proposals, composition keys, pack images | MVP (R1) |
| Schedule assignment with notification reference (maker-checker) | MVP (R1) |
| Regulatory console: channel policy, per-state kill switches, gazette watch log | MVP (R1 thin → R3) |
| Mitra management, visit audit | MVP (R1) |
| Support tickets with device diagnostics; support access grants | MVP (R1) |
| Subscription billing | MVP (R2) |
| Grievance with timers, takedowns | MVP (R3) |
| DSR and consent reports | MVP (R3) |
| Cost dashboards | MVP |
| Association partner admin | V2 |
| Analytics warehouse | V2 |

### D.4 Platform

| Service | Tag |
|---|---|
| Identity, tenancy/RLS, audit chain, outbox, sync engine (safe HWM), i18n, flags, product events | MVP (R0) |
| Catalog ETL (CDCI, NPPA, Jan Aushadhi), schedule engine, regulatory projection | MVP (R0–R1) |
| NDR API sync | V1 |
| Notifications (OTP → reservations) | MVP |
| AI gateway (voice, scan parser) | MVP |
| Vision OCR | V1 |
| Self-hosted ASR | V2 |
| Discovery index + edge cache | MVP (R3) |
| Typesense | V2 |
| Read replica / Redis / partitioning | V1 (on trigger) |
| ABDM gateway | V2 |
| ONDC, distributor connectors, insurance | Later |
| Cells | Later |

---

## E. UI structure and MVP screens

### E.1 Apps and modes

**Dukaan** has role modes decided by server membership:
- **Owner:** everything.
- **Pharmacist:** billing, Rx review, registers, sign-off.
- **Staff:** billing (H1/X lines need pharmacist sign-off), stock-in, khata entry.
- **Mitra:** onboarding only.

The phone layout uses bottom tabs. **Desktop mode** uses the same screens with a keyboard-first layout (F-key shortcuts, no mouse needed).

### E.2 Chemist app MVP screens

**Tabs:** **Aaj · Bill · Dawa (Stock) · Khata · Requests (R3)**. A badge shows sync status.

| Screen | Contents |
|---|---|
| Onboarding | Language, phone, OTP, shop name, GPS pin + photo, **licence photo + number + validity**, pharmacist (name, council, reg no., photo), GST status, UPI. "Add your top medicines" (search/scan). Mitra variant adds agent ID |
| Aaj | Tiles: New bill · Add purchase · Expiring soon (₹ at risk) · Khata due · Requests. Today's sales; sync state; licence-expiry warning |
| Bill | One search box (brand, salt, phonetic, rack; scan; voice; last-10 chips) → result rows showing brand, salt line, pack, stock colour, schedule badge, nearest batch + expiry → Strip/Loose buttons. Cart line shows batch, expiry, MRP and price (never above MRP). When an H1/X item is added, an **inline register sheet** opens (patient pre-filled, prescriber from saved list, Rx photo one tap, pharmacist PIN). Payment sheet: cash with change, UPI QR, khata, split. Success: print / WhatsApp. Also: held bills, returns from bill, day close |
| Dawa | Medicine list (stock in packs + loose, expiry bucket colour, discoverable toggle), batch detail, add purchase bill (header + lines with MM/YY expiry, MRP blur fills price, free qty, inline expired/<3-month warnings), adjust batch, expiry view (by month, return-window badge), low-stock list |
| Khata | Patient list (balance, overdue icon), detail (statement, "Udhaar diya / Paisa mila", reminder share, voice readout), add patient with a consent line |
| Registers | H1 register by date range (print/export), Rx library (search by patient/date), corrections log |
| Requests (R3) | New (voice alert): items, qty, Rx thumbnail → Confirm & hold / Not available / Need original Rx. Then Ready, Collected (opens a pre-filled bill), Expired. Also arrange requests and the referral lookup |
| More | Shop profile and licences, pharmacist(s), staff and PINs, hours, radius, discoverability, language, subscription, support (ticket + diagnostics), privacy |

### E.3 Patient app MVP screens

| Screen | Contents |
|---|---|
| Entry | Language, location chip |
| Home | Big search bar with 🎤 and 📷 (scan barcode), recent searches; discreet-mode toggle |
| Results | Medicine card (pack image, salt, Rx badge "Parchi zaroori") → nearby shops: stock confidence, distance, open-now, MRP, **Call shop**, **Reserve**. A "Same salt available" expander (information only). H1/X/NDPS searches show "Ask at your chemist's counter", with no shop list |
| Shop page | Trust card (licence, pharmacist, GSTIN), hours, call, directions (`geo:` link), service rating |
| Reserve | Qty → optional Rx photo → "Pay at the shop. Show your original prescription." → confirm → pickup code (large digits + audio) |
| My requests | Status timeline (no drug names in notifications), cancel |
| Account | Language, privacy centre, discreet PIN, grievance |

### E.4 Console MVP screens

Licence and pharmacist queue · Catalog curation · Schedule assignments (maker-checker) · Regulatory policies and kill switches · Mitras · Support tickets · Grievance and DSR (R3) · Cost dashboard · Audit viewer.

### E.5 Design-system notes for pharmacy

**Speed at the counter:**
- One search field with focus always returned to it.
- Enter adds the top hit; +/− keys step quantity; L toggles loose; F-keys switch payment mode.
- Last-10 chips; never more than one modal at a time.
- KPIs: median 3-item bill under 30 s; H1 sheet under 20 s; 60 fps lists on a 3 GB phone.

**Schedule badges** (always colour + text + icon, never colour alone; `ScheduleBadge`):
- **OTC:** no badge.
- **G:** grey "G".
- **H:** blue "Rx".
- **H1:** red "H1" with a register icon.
- **X:** black "X" with a lock.
- **NDPS:** black "NDPS" with a lock.
- **Licensed-seller-only:** small "Lic" tag.
- **Banned:** red strike with "Sale blocked".

**Expiry colours** (`ExpiryChip`, MM/YY with words, e.g. "2 mahine"):
- **Expired:** grey, struck-through, lock icon, not sellable.
- **≤1 month:** red.
- **≤3 months:** amber.
- **≤6 months:** yellow outline.
- **OK:** none.

**Other components:**
- `BatchPicker` shows the FEFO batch by default; overriding it requires a reason.
- `PackLooseToggle`, `MrpGuard` (inline error when price > MRP), `RegisterSheet`, `PharmacistPinSheet`.
- `RxThumb` (blurred until tapped), `TrustCard`, `StockConfidenceBadge`, `PickupCode`, `SyncStatus`.
- From the kirana design system: `MoneyText`, `VoiceButton`, `ConfirmReadback`.

**Privacy:**
- Patient names are shown small on the counter screen, and Rx images are blurred by default (the counter faces queues).
- `FLAG_SECURE` on Rx and register screens.
- No drug names in any notification.
- Discreet categories are hidden behind the PIN.
- Receipts shared on WhatsApp are sent by the chemist, not by us.

**Vernacular and accessibility:**
- 48 dp targets, 16–18 sp base font.
- Brand names stay in Latin script with a Devanagari transliteration line; salt names in both.
- Native-speaker ICU catalogs; TalkBack labels; phrase packs for readouts and pickup codes.

**No dark patterns and no promotion:** no strike-through MRP theatre on Rx items, no scarcity copy, no ratings on medicines.

**Field tests:** 6–8 chemists and 10 patients/caregivers in one village and one T3 town, before each module's UI freeze. Include voice recognition of the top 200 drug names in local accents.

---

## F. Release roadmap (R0–R6)

Each release passes SDLC S1–S8 with a client gate.

**R0: Foundation (no end-user feature)**
- **Goal:** a safe, enforced skeleton plus the catalogue seed.
- **Modules:**
  - Repo hygiene (purge `.env`, git init, snapshot, REMOVE list, `legacy/`); monorepo and CI gates.
  - Identity (OTP, tokens, PINs, pharmacist role); Shop & Licensing core; RLS harness; outbox/pg-boss.
  - Sync skeleton with **safe HWM**; SQLite LocalStore spike; per-shop audit chain; consent ledger; retention_policy table; product events.
  - **Catalog ETL v0:** CDCI import after licence review, composition keys, schedule assignments for the top 2,000 generics with notification refs, effective-dated tax rates, Jan Aushadhi map.
  - Regulatory policy table and kill-switch plumbing; i18n and UI tokens; Capacitor and PWA shells.
  - Spikes: 200-pack scan sample; voice top-200 test.
- **Exit criteria:**
  - OTP login in Hindi on a ₹8–9k phone.
  - Cross-tenant and sync chaos suites green (incl. concurrent long transactions).
  - Catalog search returns the correct salt for 95% of a 500-name test list (ESTIMATE threshold).
  - APK under 15 MB; no secrets in the repo; CDCI licence cleared.

**R1: Dawa Counter (smallest valuable slice for a village chemist)**
- **Goal:** Ramesh replaces his notebook and his memory: knows what expires, who owes what, bills correctly and has an H1 register ready for the inspector, all offline.
- **Field drop 1 (about week 4):**
  - Onboarding with licence and pharmacist verification; add medicines from master.
  - **Manual purchase entry** (batch, expiry, MRP, PTR, free qty) creating stock; batch stock in base units.
  - **Expiry alerts** and the ₹-at-risk tile.
  - **Udhaar khata** (patients, entries, balance, aging, `wa.me` reminders).
  - Aaj home; support tickets.
- **Field drop 2:**
  - **Offline billing**: FEFO, strip/loose, MRP ceiling, GST 5%/nil MRP-inclusive, three doc types, per-device series, cash/UPI QR/khata.
  - Receipt with licence, batch and expiry; Bluetooth print.
  - Returns with disposition; held bills; day close.
  - **Rx photo capture plus inline H1 register** with pharmacist PIN; H1 register print.
  - OTC/out-of-stock same-salt panel; voice search (Hindi); USB scanner.
- **Not in R1:** CSV/OCR import, payables, supplier returns, Schedule X/NDPS ledgers, camera scan, reports beyond Aaj, patient app, reservations, delivery, refills, subscriptions.
- **Exit criteria:**
  - 15–25 chemists (mostly village, 3–5 T3) in one pilot district.
  - At least 60% bill digitally on 5 of 7 days for 2 weeks.
  - Median 3-item bill ≤30 s; H1 entry ≤20 s.
  - 8 h offline with zero lost bills or register entries; nightly register-integrity check at 100%.
  - Invoice and register formats signed off by a CA and the lawyer.
  - Loose, MRP and expired-batch regression tests green.

**R2: Compliance and Purchase depth**
- **Goal:** the chemist trusts us for purchases, returns and inspections, and town chemists can switch from Marg.
- **Modules:**
  - Distributors and payables; CSV/XLS and e-invoice JSON import with supplier_item_map.
  - Supplier returns, LBE claims and challans.
  - Schedule X ledger; NDPS psychotropic ledger; inspector export pack.
  - Prescriber-consent substitution; Jan Aushadhi info; camera scan (EAN/DataMatrix/H2 QR).
  - GSTR-1/HSN, purchase register, expiry/dump report; seasonal reorder.
  - Multi-user roles; desktop keyboard mode; paid tier and subscription billing; Excel opening-stock import.
  - Port complete, then delete `legacy/`.
- **Exit criteria:**
  - 50+ chemists, including ≥10 T2/T3.
  - ≥70% of purchase lines entered by import, not typing, at import-enabled shops.
  - First paid conversions (target set at gate).
  - VAPT scheduled.

**R3: Dawa Khojo (patient discovery and reserve-and-pickup)**
- **Goal:** a patient knows **before travelling** which nearby chemist has the medicine, and reserves it. Fast selling for chemists.
- **Modules:**
  - Availability projection with policy filter; discovery and edge cache; Bazaar PWA.
  - Reservations (non-Rx + Schedule H, pay at counter, Rx pre-check, pickup code); arrange requests; referral lookup.
  - Notification escalation (no drug names); trust card; service ratings; grievance with timers; DSR/rights centre.
  - Legal artefacts: Terms, Privacy, Chemist Agreement with DPA, Grievance policy, Prohibited/Blocked list.
- **Exit criteria:**
  - Lawyer sign-off on section A rows 2–8 and the artefacts.
  - DLT templates live; VAPT passed.
  - PostGIS 100k-shop benchmark passed; buyer P75 TTI ≤5 s.
  - ≥80% of reservations confirmed within SLA.
  - "In stock" accuracy ≥90% on mystery-shopper checks.
  - ≥5 collected reservations per active shop per week (target set at gate).

**R4 (V1): Refill and retention; district scale**
- **Modules:**
  - Refill plans and consented voice reminders; family/caregiver profiles; khata-to-buyer link with consent.
  - Strip-photo search; bill OCR; order forwarding to distributors.
  - Second regional language; shifts/multi-counter.
  - Infra triggers (replica, Redis, partitions); NDR API sync.
- **Exit criteria:** 3+ districts; D30 chemist retention ≥60%; SLO 99.5%; cost per active shop below subscription revenue per shop.

**R5 (V2): Gated online and ecosystem-lite**
- **Modules** (each enabled only after its gate in section I):
  - Chemist delivery under GSR 220(E)†; OTC whitelist ordering and prepaid non-Rx†; H1 reservations†.
  - ABDM HIP and Scan & Share†; AI Rx pre-fill†.
  - Association white-label; Jan Aushadhi/PACS reports; multi-outlet; ML forecast.
- **Exit criteria:** per-feature legal and CA sign-off; kill switches drilled; SLO 99.9%.

**R6 (Later)**
- ONDC via TSP†; interaction alerts†; OPD-insurance cashless; chemist-to-chemist exchange†.
- Distributor app/connectors; cold-chain logger; CCTV linkage; national cells; 22 languages.

---

## G. First business module and why

**Build R0 tightly, then R1 "Dawa Counter". Inside R1, ship field drop 1 (stock-in, expiry alerts, khata) before field drop 2 (billing plus H1).**

1. **It hits the top village pains directly** (persona P1): expired stock found too late, not knowing who owes what, and fear of H1 inspections. Khata alone (the kirana answer) solves only one of these.
2. **It has the highest reuse.** The legacy code already has FEFO allocation, batches, the POS flow, udhaar ledger maths and the Rx model. R1 is mostly a port with the re-audit's fixes, not new invention.
3. **It is the supply side of discovery.** Real batch stock is what makes "nearest store has it" honest in R3. Without counter adoption, the patient app would show fiction.
4. **It proves sync safely in order.** Drop 1 uses append-only stock movements and ledger entries (the easiest conflict model) on real phones. Billing and registers, which are money- and law-critical, follow once sync is proven.
5. **It is low legal risk.** It is chemist-side software only: no online sale, no buyer data. The DPDP processor role is clean.
6. **Compliance is the wedge.** An auto-generated H1 register is a reason to adopt that no generic billing app (Vyapar, myBillBook) offers. It also positions us with associations as "raising compliance".

---

## H. Existing code: KEEP / ADAPT / REMOVE (pharmacy-adjusted)

All paths are relative to `c:\Users\pmsexe.viraj\Downloads\mms\mms`.

**Order of operations:**
1. Delete secrets and generated artefacts.
2. `git init` and tag `legacy-snapshot`.
3. Delete the REMOVE list (with client approval).
4. Move the rest to `legacy/`.
5. Scaffold the monorepo.
6. Port each item in its release.
7. Delete `legacy/` at R2 exit.

### KEEP (move with small additions)

| Path | Addition |
|---|---|
| `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/env.ts` | helmet, CORS, rate-limit, request-id, multipart (Rx), S3/maps/SMS env |
| `backend/src/plugins/error-handler.ts`, `backend/src/shared/errors.ts`, `backend/src/shared/validation.ts` | Stable codes `RX_REQUIRED`, `BATCH_EXPIRED`, `ABOVE_MRP`, `SCHEDULE_BLOCKED`, `LICENCE_SCOPE` |
| `backend/src/modules/health/health.routes.ts` | — |
| `backend/test/setup.ts`, `backend/test/helpers/prisma-mock.ts`, `backend/test/helpers/app.ts`, `backend/vitest.config.mts` | shopId in `authHeader`; Testcontainers tier |
| `backend/src/modules/auth/password.ts` | Staff and pharmacist PIN hashing |
| `backend/eslint.config.mjs`, `backend/tsconfig.json`, `backend/tsconfig.test.json`, `frontend/eslint.config.mjs`, `frontend/tsconfig.json`, `.editorconfig`, `.prettierrc.json`, `.gitignore` | Root config package |
| `frontend/src/lib/api-client.ts`, `frontend/src/lib/query-keys.ts`, `frontend/src/lib/utils.ts`, `frontend/src/lib/utils/currency.ts` | shopId-first keys; paise input; drop `apiFetch` |
| `frontend/src/components/ui/`, `frontend/components.json`, `frontend/vitest.config.mts`, `frontend/test/helpers/fetch.ts`, `frontend/test/helpers/empty.ts`, `frontend/test/server/with-auth.test.ts`, `frontend/test/unit/api-client.test.ts` | `packages/ui`, retuned |
| **`frontend/src/lib/utils/stock.ts`** (flipped from ADAPT) | Into `packages/domain`: `expiryStatus`/`stockStatus`/`marginPercent` on paise, the month-end rule and configurable windows |

### ADAPT (port the logic, fix the re-audit bugs)

| Path | Becomes | Release |
|---|---|---|
| `backend/prisma/schema.prisma` | B.5 schema. Medicine → global brand_product + shop_sku. Batch → batch in base units with MRP per batch. Prescription → rx.* (one Rx to many sales). Sale/SaleItem → bill/bill_line with snapshots, GST, Rx links. StockMovement typed. Supplier → distributor. Customer → shop_patient. Return → with FKs and disposition. User → membership with PHARMACIST. ActivityLog → audit chain. Category/UnitType/ReturnReason → seed data for data-driven lookups | R0 |
| `backend/src/lib/prisma.ts` | `withShop()` + RLS; replica option | R0 |
| `backend/src/plugins/auth.ts`, `backend/src/shared/jwt.ts`, `backend/src/types/fastify.d.ts`, `backend/src/modules/auth/auth.{routes,schema,service}.ts` | OTP, audiences, refresh, `token_version`; client role removed; chemist onboarding | R0 |
| `backend/src/shared/authz.ts` | Shop-scoped permissions; pharmacist sign-off rules; server-side discount limits | R0 |
| `backend/src/shared/audit.ts` | Transactional, per-shop hash chain | R0 |
| `backend/src/shared/dates.ts` | Shop tz, FY, expiry-month helper (`packages/domain`) | R0 |
| `backend/src/routes/index.ts` | `/v1/shop/:shopId/*`, `/patient/*`, `/public/*`, `/admin/*`, `/sync/*`; keep "medicines" naming | R0 |
| `backend/src/modules/users/*` | Membership by phone, pharmacist reg no. | R0 |
| `backend/src/modules/inventory/inventory.{routes,schema,service}.ts` | Catalog + Inventory. Keep the transactional opening batch, soft delete, `listNearExpiry` shape. Rewrite `listSubstitutes` on the composition key (fixes the null-matches-all bug); paginate; price from the FEFO batch, not the nearest expired one; `adjustStock` takes an explicit batch and reason; MRP ≥ price validation | R1 |
| `backend/src/modules/purchases/purchases.{routes,schema,service}.ts` | Purchasing: `receiveStock` becomes the per-line step of purchase_invoice (batch and expiry mandatory); payables/import in R2 | R1 → R2 |
| `backend/src/modules/suppliers/suppliers.{routes,schema,service}.ts` | Distributor with DL no., GSTIN, credit days | R1 → R2 |
| `backend/src/modules/sales/sales.{routes,schema,service}.ts` | Dispensing. `allocateStock` FEFO becomes a pure function with a guarded decrement and base units. Server pricing ≤ MRP; loose conversion; Rx/schedule gate; H1 entry in the same transaction; GST lines; `op_id`; series. Keep the `getSale` id-or-number lookup | R1 |
| `backend/src/modules/returns/returns.{routes,schema,service}.ts` | Validated against the sale; disposition (no restock of expired, cold-chain or opened items); original batch only | R1 |
| `backend/src/modules/customers/customers.{routes,schema,service}.ts` | Patients & Khata. Keep the ledger maths (`getLedgerSummary`, `getStatement`, `addSalePayment`, `agingBucket`, `logReminder`); fix N+1; paise; persist doctor and notes as consented, encrypted patient fields | R1 |
| `backend/src/modules/alerts/alerts.{routes,service}.ts` | pg-boss per-shop job + notification table; month windows; return-window reminders | R1 |
| `backend/src/modules/held-bills/*`, `backend/src/modules/day-close/*`, `backend/src/modules/shifts/*` | Shop/device/tz scoped; shifts in R4 | R1 / R4 |
| `backend/test/api/*.ts`, `backend/test/unit/*.ts` | Rewritten per port, plus pharmacy rule, cross-tenant and concurrency tests | Per release |
| `frontend/src/app/(dashboard)/dashboard/pos/page.tsx` | `apps/dukaan/features/bill`. Fix GST hard-coded to 0, the loose strip-rate bug, the "MRP" label showing selling price, the missing Rx gate and client totals | R1 |
| `frontend/src/app/(dashboard)/dashboard/pos/components/{index.ts,CartItem.tsx,MedicineSearch.tsx,PaymentPanel.tsx,HeldBillsPanel.tsx,ShiftStartModal.tsx,EndShiftModal.tsx,SaleSuccessModal.tsx,ReturnModal.tsx,DiscountApprovalDialog.tsx}` | Orphaned today; port as designs. Keep the MedicineSearch name; align UDHAAR↔CREDIT to `KHATA`; server-enforced discount approval | R1 (shifts R4) |
| `frontend/src/app/(dashboard)/dashboard/pos/components/PrescriptionUpload.tsx`, `frontend/src/app/api/prescription/upload/route.ts` | Camera capture, compression, encrypted offline queue, presigned S3; the route becomes an API endpoint | R1 |
| `frontend/src/app/(dashboard)/dashboard/stock/page.tsx`, `frontend/src/app/(dashboard)/dashboard/stock/add/page.tsx` | Dawa list + purchase-bill entry (keep MM/YY parsing, warnings, MRP-blur); fix the dropped `supplierId`, the impossible `requiresRx`, the unit ambiguity | R1 |
| `frontend/src/app/(dashboard)/customers/page.tsx`, `frontend/src/lib/utils/whatsapp.ts` | Khata screens, mobile-first, localised; reminders without drug names | R1 |
| `frontend/src/lib/utils/print.ts` | Shop-profile receipt: licence nos., GSTIN, batch, expiry, MRP, HSN, GST, pharmacist reg no.; 58/80 mm; ESC/POS; no hard-coded header | R1 |
| `frontend/src/lib/validations/{common,customer,return,sale,shift,stock}.ts` | `packages/contracts`; fix the sale.ts drift | R0+ |
| `frontend/src/hooks/{useShift,useHeldBills,useDashboard,useNotifications,useCountUp}.ts` | Shop-aware, persisted | Per release |
| `frontend/src/components/shared/{Sidebar,Topbar,KpiCard}.tsx`, `frontend/src/lib/navigation.ts`, `frontend/src/app/layout.tsx`, `frontend/src/app/providers.tsx`, `frontend/src/app/(dashboard)/layout.tsx`, `frontend/src/app/globals.css`, `frontend/next.config.mjs` | Bottom-tab and desktop shells, i18n, PWA, offline indicator; Tailwind v4 theme; env-driven origins | R0 |
| `frontend/src/app/(auth)/login/page.tsx` | Phone + OTP + PIN | R0 |
| `frontend/src/app/(dashboard)/page.tsx`, `frontend/src/app/(dashboard)/dashboard/page.tsx`, `frontend/src/app/(dashboard)/sales/page.tsx`, `frontend/src/app/(dashboard)/alerts/page.tsx`, `frontend/src/types/dashboard.ts`, `frontend/src/types/index.ts` | One Aaj home + console views | R1–R2 |
| `frontend/src/server/api.ts`, `frontend/src/server/backend.ts`, `frontend/src/server/env.ts` | BFF for Console and Bazaar only | R0 / R3 |
| `README.md`, `backend/scripts/smoke-api.ts` | Rewritten | R0 |

### REMOVE

| Path | Reason |
|---|---|
| `backend/.env`, `frontend/.env`, demo credentials in `backend/.env.example`, `frontend/.env.example` (NextAuth vars) | Secrets; **before `git init`**; rotate anything real |
| `backend/coverage/`, `frontend/coverage/`, `backend/dist/`, `frontend/.next/`, `frontend/tsconfig.tsbuildinfo`, both `node_modules/`, `backend/package-lock.json`, `frontend/package-lock.json` | Generated artefacts; moving to pnpm (critique low gap) |
| `backend/prisma/migrations/` (4 folders + `migration_lock.toml`) | Fresh baseline. Confirm with the client that no real pharmacy data exists; if it does, write a one-shot import |
| `backend/prisma/seed.ts`, `backend/prisma/seed-demo.ts`, `backend/scripts/addUser.js`, `backend/scripts/addStock.js` | Replaced by multi-chemist geo fixtures and a catalog seed |
| `backend/src/modules/dashboard/*`, `backend/src/modules/reports/*` | Wrong maths; keep the endpoint lists as specs for R2 reports |
| `backend/src/modules/prescriptions/prescriptions.routes.ts` | Stub. Rx becomes core and is built new |
| `backend/src/modules/settings/settings.routes.ts`, `backend/src/modules/expenses/expenses.routes.ts`, `backend/src/modules/payments/payments.{routes,service}.ts` | Stubs. The settings field list seeds the shop-profile spec |
| `frontend/src/lib/permissions.ts`, `frontend/src/app/api/pos/discount/approve/route.ts`, `frontend/src/types/navigation.ts`, `frontend/test/unit/permissions.test.ts` | Bypassable client RBAC. Carry `pos.rx_override` and `prescription.upload` into the server permission catalog |
| `frontend/src/app/api/**/route.ts` (36 non-auth proxy routes; the prescription-upload route is ported, see ADAPT), `frontend/src/server/services/{stock,sales,customer,pos,dashboard,supplier}.service.ts`, `frontend/src/server/paginate.ts` | Business logic belongs on the server (ADR-004/005) |
| `frontend/src/auth.ts`, `frontend/src/proxy.ts`, `frontend/src/types/next-auth.d.ts`, `frontend/src/app/api/auth/[...nextauth]/route.ts` | NextAuth dropped |
| `frontend/src/components/shared/module-page.tsx`, `frontend/src/app/(dashboard)/{expenses,inventory,payments,prescriptions,purchases,reports,settings,suppliers,users}/page.tsx` | Fake metrics. Prescriptions, purchases and suppliers are rebuilt as real screens |
| `frontend/src/app/page.tsx`, `frontend/src/app/(auth)/signup/page.tsx` | Fabricated stats; signup with no handler |
| `frontend/tailwind.config.ts`; deps `uploadthing`, `@uploadthing/react`, `@react-pdf/renderer`, `@zxing/library`, `react-barcode`, `numeral`, `next-auth` | Dead or unused. Scanning returns deliberately via ML Kit on Capacitor |
| `.github/modernize` | Empty; replaced by real workflows |

---

## I. Compliance gates

| Feature | Gate (must be true before enabling) | Owner | Earliest |
|---|---|---|---|
| Any chemist onboarding (R1) | Chemist Agreement with DPA (we are processor), multilingual privacy notice, consent capture for patient data, retention matrix approved | Lawyer | R1 |
| Licence verification flow | Per-state ONDLS coverage mapped; manual fallback SOP; licence-expiry auto-hide | Ops + lawyer | R1 |
| Bill formats (tax invoice / bill of supply / cash memo, per-device series, MRP-inclusive GST) | CA sign-off on series format (≤16 characters) and on the nil-rated product list mapping | CA | R1 |
| H1 register and Rx records | Lawyer confirms the fields, retention (H1 3 years, X 2 years, general 2 years) and the printable format per pilot state | Lawyer | R1 |
| Expiry-month convention | Pharmacist adviser confirms "expired after month-end" | Pharmacist adviser | R1 |
| Pharmacist-absent policy for Schedule H counter sales | Lawyer approves "record truthfully + flag" vs a hard block | Lawyer | R1 |
| Schedule X / NDPS ledgers | Lawyer confirms the formats per state (state NDPS rules UNVERIFIED); licence-scope blocking tested | Lawyer | R2 |
| Prescriber-consent substitution (H/H1/X) | Counsel confirms the Rule 65(11)/(11A) reading | Lawyer | R2 |
| CDCI / NRCeS data use | `License.txt` commercial terms reviewed; NDR API terms | Lawyer | R0 |
| Patient app, availability search, reserve-and-pickup (non-Rx + H) | Terms, Privacy, Grievance and Blocked-items policies; grievance officer named; Delhi HC case status checked; DPDP-ready (consent, rights, breach runbook); VAPT | Lawyer + CTO | R3 |
| H1 reservations | Explicit counsel approval | Lawyer | R5 |
| Chemist home delivery | GSR 220(E) still in force (re-checked at enable time and monthly); shop's licensing email registered (evidence on file); district geofence tested; kill switches drilled; state-specific conditions mapped (UNVERIFIED) | Lawyer + Ops | R5 |
| OTC whitelist online / prepaid non-Rx | Whitelist reviewed against schedules; PA/TCS position from CA if we ever collect money | Lawyer + CA | R5 |
| AI Rx pre-fill, interaction alerts | Regulatory opinion on SaMD class under CDSCO MDSW guidance (Jul 2026); licensed interaction DB | Regulatory consultant | R5 / R6 |
| ABDM HIP | ABDM sandbox and certification; consent artefacts | CTO | R5 |
| Chemist-to-chemist stock transfer | Wholesale licence requirement clarified | Lawyer | R6 |
| Any promotion or ads | Final GSR 861(E) position; never for Rx | Lawyer | R6 |
| ONDC | TSP agreement; ONDC pharmacy handbook compliance | BD + lawyer | R6 |
| Messaging (OTP onward) | DLT entity + templates per language; Meta Business verification; neutral template wording reviewed | Ops | R0 |
| Maps | Government-of-India-compliant boundary depiction in tiles | Lawyer + CTO | R0 exit |
| Platform company readiness | Legal entity, PAN, **GSTIN** (we invoice subscriptions at 18%), DLT, Meta, Play Console (organisation), domain, lawyer + CA engaged, trademark search for the brand | Client | R0 entry |
| FSSAI-regulated SKUs in public search (infant food, nutraceuticals) | Shop's FSSAI number on file, or those SKUs are hidden from public search | Ops | R3 |
| DPCO 13th Amendment retailer-liability logic | **Do not build** until the S.O. 3516(E) gazette text is pulled (UNVERIFIABLE) | Lawyer | — |

**Dates to watch:**
- Pregabalin H1: **in force** (about 16 Nov 2026).
- High-alcohol oral liquids → H1: use the gazette date (about 8–10 Jan 2027). The catalog ETL must ship this **before R1 go-live**.
- H2 QR expansion: Jul 2027 / Jul 2028 (majority reading).
- DPDP core obligations: about 13 May 2027, possibly earlier. **Be compliant at launch.**

---

## J. Resolutions for the critique's high-severity gaps that still apply

| # | Critique gap (high) | Status after re-scope | Resolution |
|---|---|---|---|
| 1 | No single reference file; deletions deferred | Resolved | A project reference file exists and is updated every session. Deletion runs after the git snapshot with client approval (section H); `legacy/` goes at R2 exit, not later |
| 2 | "Service based" ambiguous | Resolved by the client correction | "Service based" = **SaaS for medical stores** plus patient discovery. Local services (repair, salon, recharge) are out of scope. No booking model |
| 3 | SDLC order violated; Phase vs SDLC naming | Resolved | Releases are R0–R6; SDLC stages are S0–S9. This document is the S0 re-scope output. Sections D and F are presented as **draft PRD scope** for S1 approval before S2 freezes the design |
| 4 | Khata data used for platform purposes (processor vs fiduciary) | Resolved | Shop patient data never crosses shops; no ranking boost from khata; the link to a buyer account happens only by the buyer's explicit consent (ADR-020); no "cold start via khata" claim |
| 5 | No dispute/refund flow | Largely removed | Pay at counter means no platform-side refunds. `reservation_issue` covers no-shows, wrong stock and declined Rx. Delivery (R5) adds a full dispute entity before enablement |
| 6 | Payment timing vs auto-cancel and re-routing | Resolved | No prepayment in MVP. Each re-routed request is a new request the buyer confirms (ADR-012/018) |
| 7 | Commission leakage and collection | Resolved by design | No per-order commission on medicines; SaaS subscription (ADR-012). Willingness to pay is validated in R1–R2 |
| 8 | Platform's own GST registration | Applies | In the company-readiness gate (section I, R0 entry) |
| 9 | Trademark risk of Dukaan/Bazaar | Applies | Codenames only; brand plus trademark search is a client decision before the first Play Store listing |
| 10 | Category gating missed regulated categories | Replaced | Effective-dated schedule plus channel-policy engine covering OTC, G, H, H1, X, NDPS, C/C1, licensed-seller-only, banned/restricted FDC, cold chain and FSSAI SKUs, with state overrides (ADR-015) |
| 11 | Sync cursor could skip rows | Resolved | xmin-based safe high-water mark plus overlap re-read plus a chaos test (ADR-007) |
| 12 | Master catalogue sourcing and GST effective dating | Resolved (subject to licence review) | CDCI seed + NPPA + Jan Aushadhi + distributor-invoice growth, NDR API later; curators plus pharmacist reviewer; `tax_rate` and `schedule_assignment` effective-dated (ADR-016) |

**Medium gaps carried forward:**
- **Support model:** support_ticket plus diagnostics plus Mitra L1 in R1.
- **Retention matrix:** B.8, as code.
- **NFRs:** RPO/RTO, VAPT, MASVS, k6 (B.8/B.10).
- **Fraud:** licence-based shop dedupe (licence no. + GSTIN + geo + photo hash); per-buyer open-reservation caps; staff-edit audit on khata and registers with owner alerts; Mitra visit geo/time validation.
- **Analytics events:** from R0.
- **Device lifecycle:** phone change via ops-assisted verification; owner transfer; shop closure export; backup key wrapped by the server.
- **Map boundaries:** a gate in section I.
- **Inter-state supply:** discovery is not restricted, because pickup is an intra-state sale at the counter; delivery is limited to the same revenue district.
- **Unit model:** base units plus pack conversion.
- **Estimates:** B.10.
- **Messaging cost:** lower without order storms; re-estimate after DLT/Meta rate confirmation.
- **Phase 0 scope:** GlitchTip deferred and OpenTofu staging kept minimal, so R0 stays at 6–8 weeks (ESTIMATE).

**Client decisions needed at this gate:**
1. Approve this pharmacy-only architecture and ADR-001 to ADR-023.
2. Approve R1 = Dawa Counter (two field drops) as the first module.
3. Pilot district (Hindi belt, UP/Bihar default) plus its one regional language.
4. Approve the monetisation stance (SaaS subscription, no commission on medicines).
5. Company readiness (entity, GSTIN, DLT, Meta, Play, AWS Mumbai), plus engaging a **pharma-regulatory lawyer, a CA and a pharmacist adviser**.
6. Has the legacy MMS ever run at a real pharmacy with real data?
7. Approve deletion per section H after the git snapshot.

---

## K. Review-board addendum: critique resolutions (binding until the client decides otherwise)

The independent critique (`docs/research/06-critique.md`) found 5 high-severity gaps and 12 contradictions. Where this addendum conflicts with sections A–J above, **this addendum wins**.

### K.1 High-severity gaps

| # | Gap | Resolution |
|---|---|---|
| 1 | Patients could reserve "any brand, same salt" of an Rx drug, which is substitution without prescriber consent (Rule 65(11)/(11A)) | For any item that needs an Rx, `reservation_line` takes **`brand_product_id` only**. The patient app shows same-salt shop lists **for non-Rx items only**. For Rx items it shows the exact brand and a neutral "ask your doctor/pharmacist about alternatives" line. A.1 row 8 is amended accordingly. |
| 2 | Schedule H sales with no pharmacist present contradict "pharmacist on Rx lines" | **Default:** H1/X/NDPS lines are **hard-blocked** without pharmacist sign-off. Schedule H sales with no pharmacist are allowed only as a truthful record: no pharmacist is printed or attributed, and the flag is visible to the owner. Sign-off binds to the pharmacist's own PIN on their own membership. **The lawyer confirms before R1** (client question 1). |
| 3 | Schedule X / NDPS registers only in R2, while R1 bills everything | **R1 blocks X and NDPS lines at the counter** (`SCHEDULE_BLOCKED`) with a "record in your paper register" prompt. The ledgers ship in R2. NDPS licence types are added to `drug_licence`. |
| 4 | Regulatory catalog classification has no source or owner | **Authoritative inputs:** the Drugs Rules Schedule H/H1/X text, the NDPS Act schedules and the FDC-ban S.O.s, mapped at **substance** level. A **regulatory pharmacist** (client hire, from R0) runs a two-person maker-checker. **Fail-closed:** an unclassified brand is treated as Rx at the counter and is hidden from public search. |
| 5 | No drug recall / NSQ workflow | Add a **Recall & NSQ** capability to R2 (R1 if cheap): ingest CDSCO monthly NSQ/spurious alerts (PDF parse plus a curator check), match on (brand, manufacturer, batch_no), **block the batch at the counter**, alert the owner, draft a supplier return, and list affected patients from `bill_line` snapshots. |

### K.2 Contradictions fixed

| Contradiction | Resolution |
|---|---|
| A.1 "Allowed now" vs lawyer sign-off required | A.1 means **"allowed subject to counsel sign-off at R3"**, not "allowed today". |
| Desktop mode on a "Capacitor window on Windows" (Capacitor has no Windows target) | Desktop is **deferred to the R3 gate**. Until then, Android plus a USB keyboard/scanner. Legal records are never kept only in a PWA store. |
| Loose price "rounded half-up, never above pro-rata MRP" | Round **down** to the paisa, so the price never exceeds pro-rata MRP. |
| One immutable per-shop register chain vs multi-device offline writes | The chain is per **(shop, device)** on the device. The server seals a per-shop daily chain over the accepted entries (Merkle root per business date). |
| "No prescriptions of our own" vs `buyer.saved_rx` | `saved_rx` is the patient's own document locker, stored under the patient's consent and never shared with a shop without a per-reservation consent. Principle B.1-2 is reworded: "we never issue, approve or dispense against prescriptions". |
| Principle "for the chemist" vs sponsored OTC listings and lower-price display | **No sponsored listings** (A.2 row 24 removed; client question 8). Discovery ranks by distance, stock confidence and open-now. Price is shown as MRP, with no "cheaper at X" comparison. |
| GST "5%/nil" only | Tax is per SKU from the effective-dated `tax_rate` table: **0 / 5 / 18 %** (OTC, FMCG and cosmetics included). |
| Distributors as a second side vs "never a B2B marketplace" | Distributors are **integration only** through R4 (bill import, order forwarding). Re-decided at the R4 gate (client question 9). |
| Register retention 2 years vs the 2-vs-3-year source conflict | Keep all registers and Rx records **≥ 5 years** until the lawyer confirms the per-class periods. |
| 24 h heartbeat drop vs "Probably available" label | Shops that sync at least daily stay eligible. Reservation eligibility needs a heartbeat **within 36 h**, and the label degrades to "Shop will confirm". |
| WhatsApp templates "no drug names" vs Rx reminders | Unchanged and binding: no drug names in any channel. |
| Statutory registers behind a paywall | **Registers, the Rx archive and the inspector export are never paywalled.** A read-only archive stays for the retention period after a shop downgrades or leaves, plus a signed export on exit (client question 5). |

### K.3 Scope cut accepted for the critical path

Voice search, desktop mode and subscription billing move **off the R1/R2 critical path** and are re-planned after the R0 sync spike. Team and timeline (about 4–6 engineers, about 9 months to R3, ESTIMATE) are re-estimated with ranges at the R0 exit.
