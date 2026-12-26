# R1 Dawa Counter: PRD (S1 Requirements)

> 📋 Product Manager + 🧭 Business Analyst, 2026-12-26. Status: **DRAFT, awaiting client approval**. Sources: architecture §A (decisions), §B.5 (data model), §B.7 (sync and conflict rules), §G (capability map), ADR-007/008/012/013, docs/research/02 and 05.

## 1. Goal

A village chemist **replaces the notebook and memory** with the app for stock, expiry, udhaar and billing, fully offline, on a ₹8–9k Android phone, and stays inspection-ready (H1 register, batch + expiry on every bill).

R1 ships in **two field drops** so the pilot shops get value early:

| Drop | Promise to the chemist | Why this order |
|---|---|---|
| **Drop 1: Stock + Khata** | "Aapko pata rahega kya stock mein hai, kya expire hone wala hai, aur kisne kitna udhaar dena hai." | No legal risk; daily use; fills the batch stock that billing needs; proves offline sync in real villages |
| **Drop 2: Counter billing** | "Bill 30 second mein, sahi MRP, sahi GST, H1 register apne-aap." | Builds on real stock; carries the pharmacy rules (Rx gate, MRP ceiling, expired never sold) |

**Success metrics (pilot, 20–50 shops, 8 weeks after each drop):**

| Metric | Target |
|---|---|
| Shops using the app 5+ days a week | ≥ 60% |
| Purchase bills entered per active shop per week | ≥ 3 |
| Khata balance entries per active shop per week | ≥ 10 |
| (Drop 2) Bills per active shop per day | ≥ 15 |
| (Drop 2) Median time to bill a 3-line sale | ≤ 45 s |
| Bills or ledger entries lost in sync | **0** |
| Expired batch sold without a flag | **0** |

## 2. Users

| User | Needs in R1 |
|---|---|
| **Owner** (often also the pharmacist) | Stock and expiry at a glance, udhaar control, purchase entry, day close, staff control |
| **Pharmacist** | Rx check and PIN sign-off for Schedule H / H1, H1 register |
| **Staff / helper** | Fast billing and khata entries; cannot change prices, delete, or sign off Rx |
| **Dukaan Mitra** (our field agent, AGENT_TEMP) | Assisted setup: first items, opening stock, opening khata balances |
| **Inspector** (indirect) | Printable H1 register; batch, expiry and MRP on every bill |

## 3. User stories: Drop 1 (Stock + Khata)

| ID | Story | Acceptance criteria |
|---|---|---|
| R1-01 | As a chemist, the app works without internet | Device database (SQLite on Android) holds the shop's items, batches, patients and ledger; every write is a sync command (`opId`) queued in the outbox; sync status visible; nothing lost if the app is killed mid-sync (chaos test) |
| R1-02 | As a chemist, I add medicines to my shop from the master catalogue | Search by brand / salt with ≥ 3 characters (online), Hindi or Roman spelling tolerated; add creates a `shop_sku` linked to the brand pack (schedule badge shown); a regional subset of the catalogue is cached for offline search; "not found" creates a **local item** that is **blocked from sale until classified** (fail closed) |
| R1-03 | As a chemist, I enter a distributor's purchase bill | Distributor (name, GSTIN optional, DL no.), invoice no. + date (unique per distributor); lines: item, batch no., expiry (MM/YY), pack size, qty, free qty, MRP, PTR, discount, GST rate; validation: MRP ≥ PTR, expiry in the future, GST rate in the allowed set; saving creates **batches** and `PURCHASE` / `FREE_QTY` stock movements in base units |
| R1-04 | As a chemist, I see stock by item and batch | Item list with total stock (packs + loose), batches sorted by expiry (FEFO order), MRP per batch, rack location; search; low-stock filter |
| R1-05 | As a chemist, I correct stock | Adjust by batch with reason: breakage, count correction, expiry write-off, lost; owner or pharmacist only; each adjustment is an append-only movement with actor and time; audit logged |
| R1-06 | As a chemist, I am warned before medicines expire | Alerts at 180 / 90 / 60 / 30 days and on expiry; expiry = end of the expiry month in the shop's timezone; expired batches are locked (status `EXPIRED`) and can never be sold; "expiry-at-risk value" (at PTR) on the Aaj home; list exportable for supplier returns |
| R1-07 | As a chemist, I know what to reorder | Reorder level per item (base units); reorder list = items at or below level; shareable as text (no patient data) |
| R1-08 | As a chemist, I keep udhaar (khata) for my customers | Customer (name, phone, village/address optional) stored **encrypted**; entries: opening balance, credit sale, payment, adjustment (owner only); balance always = sum of entries (append-only, no edits; corrections are new entries); credit limit with a warning (not a hard block) |
| R1-09 | As a chemist, I see who owes how much and for how long | Khata list sorted by balance and age (0–30 / 31–60 / 61–90 / 90+ days); customer statement view; total udhaar on the Aaj home |
| R1-10 | As a chemist, I remind a customer to pay | `wa.me` share or SMS intent from the phone with the amount due and shop name, **no medicine names**; language of the customer chosen per message |
| R1-11 | As a Dukaan Mitra, I help a shop start | Bulk "opening stock" entry by hand or through the R1-14 import (item, batch, expiry, MRP, qty) and opening khata balances, marked as opening entries; Mitra actions logged under the Mitra's own identity |
| R1-12 | As an owner, the Aaj home shows my day | Cards: expiring soon, expired (locked), low stock, total udhaar, last sync; each card opens its list |
| R1-13 | As an owner, I set how my shop works | Shop settings (owner only, audit logged, synced to all devices): discount policy (on / off, default %, max % for staff, owner may override at sale time), UPI VPA (optional; QR shown only when set), printer (none / Bluetooth 58 mm / 80 mm), receipt options (show GSTIN, footer text), H1 register print format (national default or a state template), opening-stock method (manual or Excel/CSV import) |
| R1-14 | As an owner, I import opening stock from a spreadsheet | Our Excel/CSV template (item name or GTIN, batch, expiry MM/YY, MRP, PTR, qty, pack size); preview with row-level errors before import; matched items link to the master, unmatched become local items (blocked from sale until classified); import is one batch of opening movements that can be reversed as a whole before the first sale |

## 4. User stories: Drop 2 (Counter billing)

| ID | Story | Acceptance criteria |
|---|---|---|
| R1-20 | As a chemist, I bill a sale offline | Search / scan (USB keyboard-wedge) → item → batch auto-picked by **FEFO** (override allowed for non-expired batches); sell as pack or loose; quantity in packs or units; bill saved locally as `CreateBill`; per-device invoice series per FY and document type; works with no network |
| R1-21 | As a chemist, the price can never exceed MRP | Unit price ≤ MRP of the batch; loose price = MRP ÷ units per pack, rounded half-up to the paisa, never above pro-rata MRP; discount follows the shop's discount policy (R1-13): staff up to the shop's max %, owner / pharmacist can change it per bill or line at sale time; never a price above MRP (`ABOVE_MRP`); enforced on the device and in the database (CHECK) |
| R1-22 | As a chemist, GST is right | MRP-inclusive GST back-calculated per line (CGST + SGST within the state); document type by GST status: tax invoice (regular), bill of supply (composition), cash memo (unregistered); rates come from the effective-dated tax table |
| R1-23 | As a chemist, I take payment | Cash, UPI (QR of the shop's own VPA, only if the owner has set one; we never hold money), khata (credit sale posts a ledger entry), or split; change calculation for cash; works fully without UPI |
| R1-24 | As a pharmacist, prescription medicines need my sign-off | Schedule H / H1 line → "Rx seen?" prompt + pharmacist PIN (verified on the device); without a pharmacist the H1 sale is **blocked**, an H sale needs the PIN; X and NDPS are **blocked** in R1 (`SCHEDULE_BLOCKED`); unclassified items are blocked; licence scope checked (`LICENCE_SCOPE`); violations that reach the server become flags (`RX_MISSING`, `PHARMACIST_ABSENT`) shown to the owner |
| R1-25 | As a pharmacist, the H1 register writes itself | For every H1 line, the H1 entry (patient name + address, prescriber name + reg/address, drug, batch, qty, date, dispensed by, sign-off) is written **in the same transaction** as the bill; patient fields encrypted; append-only and hash-chained; corrections are separate entries; printable / PDF and Excel export; one data model holding every Rule 65 field, with print templates as data: a national default (Rule 65 columns) ships first and state templates are added without code changes; retained ≥ 3 years |
| R1-26 | As a pharmacist, I attach the prescription photo | Camera capture linked to the bill; image encrypted at rest on the device (Keystore key) and uploaded resumably to private storage; screen protected (FLAG_SECURE paused only during capture); prescriber picked from the shop's list or added |
| R1-27 | As a chemist, I give a proper receipt | Shows licence no., GSTIN (if any), batch + expiry + MRP per line, pharmacist reg. no. on Rx bills; printing is optional: Bluetooth 58 / 80 mm if the shop has a printer, otherwise share as image/PDF via the phone or show on screen; **no medicine names in any automatic message** |
| R1-28 | As a chemist, I take returns | Return only against the original bill and line, qty ≤ sold − already returned; disposition: restock (if not expired), write-off, supplier return basket; refund mode cash / khata credit; register correction entry for H1 lines |
| R1-29 | As a chemist, I park a bill | Hold a bill and resume it later (e.g. customer fetching money); held bills do not move stock |
| R1-30 | As an owner, I close the day | Day close: totals by payment mode, bills count, returns, udhaar given and collected, cash expected vs counted (difference recorded); report shareable; no edits to closed-day bills (returns only) |
| R1-31 | As a chemist, I see same-salt alternatives | For out-of-stock or OTC items: same composition key, in-stock brands with MRP; for prescription items the substitution is recorded with the reason and consent mode; NTI / release-type warnings |

## 5. Non-functional requirements

- **Offline:** every Drop 1 and Drop 2 action works with no network; only catalogue search on a cache miss, OTP login and Rx image upload need the network. Sync follows ADR-007 and the conflict table in architecture §B.7.
- **Devices:** any Android phone from **Android 8.0** (Capacitor 9 minimum, API 26) with an up-to-date Android System WebView; the app checks the WebView version at start and, if it is too old, shows how to update it from the Play Store. Tested on 2–3 low-end reference phones.
- **Performance on a ₹8–9k phone (2–3 GB RAM):** item search ≤ 300 ms on 20k cached items; bill save ≤ 500 ms; cold start ≤ 4 s; APK ≤ 15 MB, catalogue cache ≤ 12 MB compressed.
- **Correctness:** pharmacy rule test suite in CI (Rx gate, loose conversion, MRP ceiling, expired never sold, H1 written atomically, khata balance = sum of entries, stock = sum of movements); identical money and expiry maths on device and server (`packages/domain`).
- **Security and privacy:** patient name / phone / address and Rx images encrypted (field-level); staff cannot see full patient phone numbers; no drug names in notifications, logs or analytics; every sensitive change in the audit chain; RLS + cross-tenant tests for every new tenant table.
- **Language:** Hindi and English for every screen, error and receipt; Latin digits; spoken-Hindi copy reviewed by a native speaker and the regulatory pharmacist before the pilot.
- **Accessibility:** 48 dp targets, contrast ≥ 4.5:1, colour never the only signal, works at 200% font scale.

## 6. Out of scope for R1

Distributor payables ledger and CSV / e-invoice import (R2); supplier returns lifecycle and LBE claims (R2); Schedule X / NDPS ledgers and sales (R2, blocked in R1); GSTR-1 export and paid tier (R2); patient app, availability search, reservations (R3); bill OCR, refill reminders, voice search (R4 / later); desktop layout (R3).

## 7. Client decisions (2026-12-26)

The client decided that shop-level choices are **settings the shop owner (admin) controls** (R1-13), not fixed by us.

| Question | Decision |
|---|---|
| Pilot phones | Any Android phone; we support Android 8.0+ with an updatable WebView and test on low-end reference phones |
| Thermal printer | May or may not exist: printing is optional (Bluetooth 58 / 80 mm when present; share / on-screen otherwise) |
| Shop UPI QR | May or may not exist: optional UPI VPA in settings; QR shown only when set; cash and khata always work |
| Discounts | Owner decides in settings (default %, staff max %), and owner / pharmacist can also decide at sale time; never above MRP |
| H1 register format | Our decision: one complete Rule 65 data model, national default print format first, state templates added as data (no code change); PDF + Excel export |
| Opening stock | Owner chooses: manual entry or our Excel/CSV template import (R1-14). Marg / Vyapar export mapping comes in R2 |

## 8. Defaults still in place (change any time)

| Question | Default |
|---|---|
| Pharmacist absent at the counter | H1 blocked; H needs the pharmacist PIN; X / NDPS blocked anyway |
| Credit limit on khata | Warning only, owner can override |
| Rounding | Bill total rounded to the nearest rupee as a separate "round off" line (CA to confirm) |
| Who classifies local items | Our catalogue team via the Console curation queue (Drop 1 adds the queue) |
