# R1 Dawa Counter: sprint plan (S3)

> 📦 Project Manager, 2026-12-26. Status: **DRAFT, awaiting client approval of docs/product/r1-prd.md**. Each sprint ends with all quality gates green (lint, typecheck, unit, integration, e2e, drift), an independent security review for anything touching money, stock, registers or patient data, and a short demo note. Estimate: 8–10 weeks with 4–6 engineers (architecture §J); dates are set after the client confirms the team.

| Sprint | Scope | Stories | Status |
|---|---|---|---|
| **R1-S1 Device store + shop catalogue** | `LocalStore` on SQLite (Capacitor; in-memory / IndexedDB fallback for the web dev build and tests); sync-core wired into the app (outbox, pull, HLC); schema migrations on the device; inventory schema on the server (`shop_sku`, RLS, change-feed allow-list); add item from master search; regional catalogue cache; local items blocked until classified; Console curation queue (read + classify proposal) | R1-01, R1-02 | Done (feat/r1-s1-device-store); app screens follow the R0-S7 merge |
| R1-S2 Purchases → batch stock | `purchasing.distributor`, `purchase_invoice`, `purchase_line`; `inventory.batch`, `stock_movement` (append-only); `RecordPurchase` command with validation (MRP ≥ PTR, expiry, GST set); stock views by item and batch; `AdjustStock` with reasons; shop settings (discount policy, UPI VPA, printer, receipt, H1 format, opening-stock method); opening stock by hand and Excel/CSV template import with preview | R1-03, R1-04, R1-05, R1-11 (stock), R1-13, R1-14 | Planned |
| R1-S3 Expiry + reorder + Aaj | Expiry engine (end of month, shop timezone) shared by device and server; alert thresholds 180/90/60/30; expired lock; at-risk value; reorder levels and list; Aaj home cards | R1-06, R1-07, R1-12 | Planned |
| R1-S4 Khata | `patient.shop_patient` (field-level encryption, phone blind index), `khata.ledger_entry` (append-only), balance + aging, credit limit warning, statement, `wa.me` / SMS reminder without drug names, opening balances (Mitra) | R1-08, R1-09, R1-10, R1-11 (khata) | Planned |
| **Drop 1 field release** | Pilot build to 5–10 shops: APK, Mitra onboarding script, support channel, crash + sync health dashboard | — | Planned |
| R1-S5 Billing core | `billing.bill`, `bill_line` (snapshot, MRP ceiling CHECK), `bill_payment`, per-device `invoice_series`; `CreateBill` command; FEFO allocation, pack / loose, GST back-calculation, document types, payments (cash, UPI QR, khata, split), round-off line; server conflict rules (re-allocation, `NEG_STOCK`, `CLOCK_SKEW` flags) | R1-20, R1-21, R1-22, R1-23 | Planned |
| R1-S6 Rx gate + H1 register | Pharmacist PIN sign-off on the device; Rx gate per channel policy (COUNTER); X / NDPS / unclassified blocked; licence scope; `compliance.h1_entry` written in the bill transaction (encrypted, hash-chained, retention); register corrections; H1 register print templates as data (national default first) + PDF / Excel export; prescriber list; Rx photo capture with encrypted resumable upload | R1-24, R1-25, R1-26 | Planned |
| R1-S7 Receipts, returns, day close | Receipt layout; optional Bluetooth 58/80 mm printing; share / on-screen receipt when there is no printer; returns against bill lines with dispositions; held bills; day close with cash count; same-salt alternatives panel with substitution record | R1-27, R1-28, R1-29, R1-30, R1-31 | Planned |
| R1-S8 Hardening + pilot readiness | Pharmacy rule suite complete; sync chaos suite on real data volumes; device control (revoke device = revoke its sessions, owner approves new devices); change-feed compaction + snapshot bootstrap; per-member sync rate limit; performance on a low-end phone; full security review; Hindi copy review sign-off | NFRs, §B.7 open items | Planned |
| **Drop 2 field release** | Billing to pilot shops; H1 register checked with the regulatory pharmacist | — | Planned |

**R1 exit gate:**
- Pilot shops bill and keep khata offline for 2 weeks with zero lost bills or ledger entries.
- The pharmacy rule suite and the cross-tenant suite are green.
- A regulatory pharmacist approves the H1 register output and the bill / receipt format.
- APK ≤ 15 MB; search ≤ 300 ms and bill save ≤ 500 ms on the reference low-end phone.
- An independent security review is closed with no open critical or high findings.

**Dependencies on the client:**
- PRD approval (the client answered the six R1 questions on 2026-12-26; see PRD §7).
- Pilot district and shop list.
- Reference test phones (2–3 low-end models).
- A regulatory pharmacist for the H1 format.
- A CA for the invoice / round-off rules.
- The brand name and `appId` before the first APK goes to shops.
