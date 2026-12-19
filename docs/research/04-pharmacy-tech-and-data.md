> S0 Discovery (pharmacy re-scope), 2026-12-19. Sources cited inline; (UNVERIFIED) marks claims still to confirm.

# Pharmacy tech and data research: medical-store platform (India), Dec 2026

**Author:** Principal Engineer (Research). **Date:** 19 Dec 2026.
**Scope:** medicine master data, pack codes, data model, FEFO and loose sale, purchase import, compliance registers and Rx, ABDM, interactions, cold chain, expiry returns. It also re-checks the earlier kirana-era tech research (`docs/research/03-technology.md`) against the pharmacy scope.

**How to read this:**
- Labels: **[LAW]** = notified rule, **[DRAFT]** = draft or proposal, **[COURT]** = court order, **[NEWS]** = press or secondary source, **[VENDOR]** = vendor claim. (UNVERIFIED) = not confirmed from a primary source.
- Legal points are flagged for the legal researcher to confirm. They are not legal advice.

---

## 1. Medicine master data sources

| Source | What it gives | Access / licence | Use for us |
|---|---|---|---|
| **National Drug Registry** (CDSCO + NRCeS, launched 29 Jun 2026 under ABDM) | >1.23 lakh branded medicines, >10,000 generics, ~29,000 substances. Uses SNOMED CT. Press says it has "open APIs" for HMIS and e-prescription apps. | API terms not published (UNVERIFIED). [NEWS] https://medicaldialogues.in/news/industry/pharma/health-ministry-launches-drug-registry-to-standardise-medicine-data-174015 (2026); https://www.outlookindia.com/healthcare-spotlight/india-launches-national-drug-registry-to-standardise-medicine-data (2026) | Target canonical ID. Apply for API access early. |
| **Common Drug Codes for India (CDCI)**, NRCeS, the data underneath the registry | Substances, generic (clinical) drugs, branded medicines. Aug 2026 edition: 3,283 substances, 10,303 generics, 93,905 medicines. Model is ingredient + basis of strength + dose form + strength. | **Flat Files Package**: tab-separated, terms in the bundled `License.txt`. A third-party browser says CC BY 4.0 (UNVERIFIED). The full SNOMED-integrated package needs an MLDS affiliate licence. https://nrces.in/download/files/pdf/CommonDrugCodesForIndia_ReleaseNotes_20260831.pdf ; https://nrces.in/download/files/pdf/DISB_Release_Note_v1.25.pdf (2026) | **Best seed for the global catalogue and for generic matching.** Read `License.txt` before using it commercially. |
| **NPPA** ceiling and retail prices | 935 scheduled formulations under a ceiling price as of 1 Dec 2025. Prices revised each 1 April by WPI. Manufacturer Form-V price lists are filed through IPDMS. "Pharma Sahi Daam" app for consumers. | Notifications are public PDFs. There is no consolidated all-MRP dataset. [LAW, DPCO 2013] https://pib.gov.in/PressReleasePage.aspx?PRID=2200935 (2025) | Ceiling-price check at billing for DPCO drugs. Run an ingestion job each April. |
| **Jan Aushadhi (PMBJP)** | 2,110 medicines + 315 surgicals and devices (Aug 2026). 17,990 Kendras (Feb 2026). | List on janaushadhi.gov.in. https://pib.gov.in/PressReleasePage.aspx?PRID=2311044 (2026) ; https://ehealth.eletsonline.com/2026/02/pmbjp-scales-generic-drug-access-17990-jan-aushadhi-kendras-operational-target-25000-by-2027/ | Low-cost generic option in substitute suggestions. Jan Aushadhi Kendras are also potential customers. |
| **GS1 India DataKart** | National product repository and GTIN (prefix 890) issuer. Brand owners publish product data there. | Commercial membership. Pharma field coverage unknown (UNVERIFIED). https://www.gs1india.org/wp-content/uploads/Implementation-Guide-1.pdf | Barcode → product lookup, if the licensing works out. |
| **Commercial** (CIMS/MIMS India, Tata 1mg-style data) | Monographs, interactions, substitutes | No public API or pricing found (UNVERIFIED). Contact vendors. | Phase-2 clinical content, if we buy it. |
| **Open scraped datasets** (Kaggle "A-Z Medicine Dataset of India" ~250k; GitHub junioralive ~253,973 rows with composition; HF datasets) | Brand, price, manufacturer, pack, composition | Scraped from e-pharmacies. Licence and accuracy unknown. https://www.github.com/junioralive/Indian-Medicine-Dataset | **Do not ship in production** (IP and accuracy risk). Use only for internal testing of search and matching. |

**Conclusion.** No single free, authoritative, API-ready source exists yet.
- **Seed** the catalogue from the CDCI flat files.
- **Enrich** prices from NPPA notifications and Jan Aushadhi data.
- **Grow** it from distributor invoices: every invoice line a shop imports adds or confirms a SKU, MRP and pack.
- **Normalise** everything to CDCI and National Drug Registry codes.

## 2. Barcodes and QR codes on packs

- **Timeline of the rule:**
  - **[LAW]** G.S.R. 823(E) of 17 Nov 2022 created **Schedule H2** (top ~300 brands, e.g. Dolo, Allegra, Saridon). QR or barcode required on batches made from **1 Aug 2023**. https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadPublic_NoticesFiles/Final%20FAQs%20on%20QR%20code%2021.07.2023.pdf
  - **[LAW]** G.S.R. 506(E) of 22 Jun 2026 adds Table 2. **All vaccines, NDPS drugs and anti-cancer drugs from 1 Jul 2027. All antimicrobials from 1 Jul 2028.** The code goes on the primary pack, or the secondary pack if there is no space. https://newsonair.gov.in/health-ministry-expands-qr-code-based-track-and-trace-framework-for-medicines/ (2026)
- **Data in the code:** nine elements under Rule 96 after G.S.R. 554(E) of Aug 2025:
  1. unique product identification code
  2. generic name
  3. brand name
  4. manufacturer name and address
  5. batch number
  6. manufacturing date
  7. expiry date
  8. manufacturing licence number
  9. excipients

  Source: https://www.zelthy.com/blog/schedule-h2-expanded-drug-categories ([VENDOR] summary, 2026; check against the gazette text).
- **No central verification database is mandated yet** for retailers. There are no retailer scan or report obligations either.
- **The payload is not standardised.** Some packs carry a URL, some embedded text, some a GS1 DataMatrix. GS1 itself argues against QR for product identification (https://www.gs1.org/docs/healthcare/position-papers/paper-gs1-hc-india-oct2023.pdf). (UNVERIFIED: real-world payload mix on Indian packs. We should collect 200 packs and test.)
- **Implication:** build a scan parser that handles:
  - EAN-13 / GTIN → catalogue lookup
  - GS1 DataMatrix → GTIN, batch, expiry and serial filled in automatically
  - H2 QR (URL or text) → regex extraction of batch, expiry and MRP

  Scanning removes typing errors in batch and expiry, the most common error at stock inward. Coverage will grow sharply in 2027–28 because antimicrobials make up a large share of chemist volume.

## 3. Modelling medicines

Current code (`backend/prisma/schema.prisma`): `Medicine` has a free-text `genericName`, no schedule flags, no GST rate and no tenant. Money is stored as `Float`.

**Target model**, with a global catalogue and per-shop stock:

- **Substance**: CDCI substance code and name, plus synonyms (Hindi and Roman spellings).
- **GenericProduct** (clinical drug):
  - set of {substance, strength value, unit}
  - dose form (tablet, capsule, syrup, injection…)
  - release type (IR, SR, ER, MR)
  - route
  - a canonical **composition key**: sorted ingredient codes + normalised strengths + form + release type
- **BrandProduct**:
  - brand name, manufacturer and marketer, GenericProduct link
  - pack: units per pack, pack type (strip, bottle, vial), volume
  - GTIN(s)
  - schedule flags as a set: OTC, G, H, H1, H2-QR, X, NDPS, C/C1
  - storage condition (room, 2–8°C, frozen)
  - HSN, GST rate
  - DPCO ceiling price per unit
  - Jan Aushadhi flag
- **ShopSKU** (tenant): shop alias, rack, reorder level, selling-price policy.
- **Batch** (tenant):
  - batch number, manufacturing date, expiry (month precision, stored as the last day of the month)
  - **MRP per batch**: MRP changes between batches, for example after GST 2.0
  - PTR and PTS, scheme or free quantity, supplier invoice link
  - quantity in base units
- **Money:** integer paise everywhere. Replace `Float`.

**GST.** From **22 Sep 2025** most medicines (HSN 3003/3004) moved **12% → 5%**, and a notified list of life-saving drugs is **nil** (~36 items; sources differ on the count). Notification 10/2025-CT(R) is cited. MRP already includes GST.
- Sources: [NEWS/VENDOR] https://www.gimbooks.com/blog/medicine-hsn-code-3004-gst-rate (2026) ; https://www.registerkaro.in/post/gst-on-medicine
- Store the GST rate on each product **with an effective date**, not as a constant.

**Generic substitution.**
- Match on the composition key. Never on name similarity.
- Show substitutes sorted by price, with Jan Aushadhi first.
- The law is unclear:
  - **[LAW/REG]** NMC's 2023 generic-prescribing regulations were **held in abeyance** in Aug 2023. https://theprint.in/india/amid-row-over-generic-drug-prescription-rule-nmc-puts-new-conduct-norms-for-doctors-on-hold/1729315
  - I found no Drugs Rules provision that clearly authorises pharmacist substitution (UNVERIFIED; legal to confirm).
- So substitution must be an explicit pharmacist action, logged, with the patient's consent.
- Block or warn on narrow-therapeutic-index drugs (digoxin, warfarin, phenytoin, carbamazepine) and on differing release types. https://pmc.ncbi.nlm.nih.gov/articles/PMC6094511

## 4. Batch, expiry, FEFO and loose sale

- **FEFO:** auto-pick the earliest-expiry batch that is still sellable. Block sale of expired stock. Flag stock below a configurable shelf-life floor.
  - The existing code has FEFO and expiry indexes: **keep and adapt** it.
- **Loose and cut-strip sale:**
  - **[LAW]** No rule mandates or forbids part-strip sale (Lok Sabha answer, 2011: https://eparlib.nic.in/bitstream/123456789/674916/1/2830.pdf).
  - **[DRAFT/PROPOSAL]** The DCC is considering **mandatory exact-quantity dispensing** and sent labelling to a sub-committee (66th DCC, 17 Jun 2025). AIOCD objects: cut strips lose batch and expiry, and cannot be returned. https://medicaldialogues.in/news/industry/industry-perspective/pharmacies-deny-loose-tablets-govt-mulls-exact-prescription-quantity-drug-dispensing-aiocd-raises-concerns-168463 (Apr 2026)
- **Design:**
  - Keep stock in **base units** (tablets or ml) with a pack→unit conversion.
  - Track "opened pack" remainders per batch.
  - Price loose units as MRP ÷ units per pack, rounded half-up to paise.
  - **Print batch and expiry on every bill line.** This answers the traceability concern and is cheap to do.
  - Track cut-strip leftovers as a separate "non-returnable" loss bucket.

## 5. Distributor purchase import

Purchase entry is the chemist's biggest data-entry burden and our largest onboarding lever.

| Path | Notes |
|---|---|
| **Supplier CSV/XLS** | Marg supports Excel/CSV/PDF/"GST Standard"/Marg-to-Marg/email import. Each supplier needs a one-time column mapping. https://care.margcompusoft.com/margerp/transaction-import/156/1/standard . Other stockist formats: Allied, **DAVA (.DAV)**, MicroPro (GoFrugal FAQ: https://community.gofrugal.com/portal/en/kb/articles/faqs-purchase-import). |
| **GST e-invoice JSON** | Distributors with turnover above **₹5 cr** must e-invoice. A recipient can download signed JSON of invoices received for up to 6 months, and G2B APIs exist. https://comtax.wb.gov.in/GST/e-invoicing/FAQs%20&%20Manual%20for%20e-Invoice%20JSON%20download%20functionality.pdf . The JSON has HSN, quantity, rate and tax, and **often batch and expiry in the item batch details (UNVERIFIED for pharma distributors)**. |
| **Photo or PDF of the bill** | Vision-LLM extraction with an explicit pharma column schema: item, pack, batch, expiry, quantity, free quantity, MRP, PTR, discount, GST. Validate in code (expiry format, MRP ≥ PTR, tax maths). Startups exist (Innokrit "IDEA", Marg's photo route). We need our own accuracy test on 200 real bills. https://invoicedataextraction.com/blog/india-pharma-distributor-invoice-batch-expiry-extraction [VENDOR] |

Core piece: a per-shop **supplier item → BrandProduct mapping table** that learns from each confirmed line. Unknown lines go to a "map or create" queue.

## 6. Compliance registers and Rx capture

**Schedule H1 register** [LAW, Rule 65(9)(b)]. Separate register at the time of supply with:
- prescriber name and address
- patient name
- drug name
- quantity

Retention is cited as **3 years** in some sources and 2 years in others. https://www.nhsrcindia.org/sites/default/files/2021-07/Attachment%20A%2C%20Schedule%20H1%20register%20and%20NDPS%20Forms.pdf

**Schedule X** [LAW, Rule 65]:
- Separate register: date, supplier, quantity received and sold, batch, patient, prescriber.
- Prescription must be retained.
- Needs a separate licence (Form 20F/21F per Delhi guidance).
- Source: https://pharmacycouncil.telangana.gov.in/pdf/Regulations/Guidelines.pdf

**Licence checks at sale time:**
- Form 20 = general retail. Form 21 = Schedule C/C1 (biologicals, injectables, etc.). https://drugs.delhi.gov.in/drugs/procedures-obtaining-licences
- The app must block SKUs the shop's licence does not cover.
- At onboarding, verify the licence on **ONDLS** (statedrugs.gov.in "Verify License"). Not all states are on ONDLS, so keep a manual fallback. https://echai.ventures/startingup/sector-health/what-is-a-drug-licence-number-and-how-do-i-check-one-online

**Design:**
- Registers are **generated views** over sale lines, not separate data entry.
- They are immutable once printed, with a correction trail.
- Default retention: **≥5 years** to cover the 2/3-year conflicts. GST record-keeping is ~6 years under CGST s.36 (UNVERIFIED in this pass).
- Rx capture:
  - photo (compressed, encrypted at rest)
  - prescriber name and registration number
  - date
  - links to the sale lines
  - a "dispensed quantity against this Rx" counter, so one Rx cannot be reused without limit. Repeat uploads are a known abuse: https://ijme.in/wp-content/uploads/2025/05/COMMENTARY-Haripriya-1.pdf

## 7. ABDM and e-prescription

**Registries:**
- **HFR** (Health Facility Registry) includes pharmacies, with 5.36 lakh facilities registered as of Jul 2026. A Gurugram pharmacy enrolled in about 2 hours and earns **DHIS** incentives per health record linked. https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/jul/doc202676912801.pdf
- **HPR** (Healthcare Professional Registry): PCI asked state councils in Jul 2025 to push pharmacists into HPR. https://www.magzter.com/hi/stories/health/Chronicle-Pharmabiz/PCI-ASKS-STATE-COUNCILS-TO-SUBMIT-DATA-OF-PHARMACISTS-FOR-HPR
- **ABHA:** 94.87 crore IDs as of 20 Jul 2026 (same PIB document). Active use is much lower.

**Workflows:**
- **Scan & Share** is live at public-hospital pharmacy counters.
- Some UTs (A&N Islands) ask pharmacies to run ABDM-enabled software that records Rx and transactions against ABHA. https://www.digitalhealthnews.com/abdm-implementation-gains-momentum-in-a-n-islands-pharmacies-asked-to-deploy-abdm-enabled-mis
- Outlook flags that real-time-only connectivity is a risk for dispensing. That supports our offline design. https://www.outlookindia.com/healthcare-spotlight/indias-digital-health-push-faces-pharmacy-test

**E-prescriptions:**
- The Telemedicine Practice Guidelines (2020) allow digitally signed e-Rx and exclude Schedule X and NDPS. https://covid19dashboard.mohfw.gov.in/pdf/Telemedicine.pdf
- AIOCD contests the validity of photo or scanned Rx for buying medicines. https://medicaldialogues.in/news/industry/pharma/chemist-body-aiocd-up-against-mci-telemedicine-guidelines-writes-to-pm-modi-68435
- Quick-commerce "30-second doctor call" e-Rx is under public criticism. https://telanganatoday.com/10-minutes-delivery-and-30-second-rx-quick-commerce-platforms-deliver-medicines-triggering-prescription-on-demand-debate (Aug 2026)

**Plan:**
1. Phase 1: store an HFR ID and pharmacist HPR ID per shop.
2. Phase 2: ABDM **HIP** integration, sharing dispensation records as FHIR bundles using the NRCeS medicine-codes value set (https://nrces.in/ndhm/fhir/r4/ValueSet-ndhm-medicine-codes.html), plus Scan & Share. This also unlocks DHIS income for shops.

## 8. Drug-interaction data

- **DDInter 2.0:** 302,516 drug-drug interactions, 2,310 drugs. Free and open access, but **reuse terms are not stated**. Get written permission before commercial use. https://academic.oup.com/nar/article/53/D1/D1356/7740584 (2025)
- **DrugBank:** a commercial licence is required for embedding, and India availability is unclear. https://www.drugbank.ca/faqs
- **CIMS India:** no public API or pricing found (UNVERIFIED).
- Any source maps to us through substance codes (CDCI ↔ INN ↔ DrugBank IDs).
- **Phase-later feature.** Advisory only, shown to the pharmacist and never auto-blocking. Clinical-liability review needed.

## 9. Cold-chain items

- Insulin, vaccines and anti-rabies products need **2–8°C**.
- A Haryana FDA order required Form 20-B/21-B licensees to fit a **digital thermometer with a data logger** in refrigerators (date UNVERIFIED). https://thehealthmaster.com/?p=47585
- Central retail Good Distribution Practice (GDP) for pharmacies is not clearly finalised. The 2018 GDP is a draft. https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadPublic_NoticesFiles/Notice-25.09.2018_Draft%20Guidelines%20on%20Good%20Distribution%20Practices%20for%20Pharmaceutical%20Products.pdf
- **Design:**
  - Store a `storageCondition` on each product.
  - Optional fridge temperature log, manual or via a Bluetooth logger later.
  - **Exclude cold-chain SKUs from delivery** in the first online release: pickup only.
  - Show a "fridge item" badge at billing.

## 10. Near-expiry and breakage returns to distributors

- **AIOCD loss/breakage/expiry (LBE) circular** [trade-body rule, not law]:
  - credit note including tax, within **60 days** of receiving the goods
  - expiry stock sent **on challan**
  - LBE credit notes not uploaded to the GST portal
  - Source: https://medicaldialogues.in/pdf_upload/issues-causing-concerns-to-trade-members-146429.pdf
- A new AIOCD circular of Dec 2025 enforces strict LBE settlement ("MRP minus 25%" per headline; terms UNVERIFIED). https://www.magzter.com/ar/stories/health/Chronicle-Pharmabiz/AIOCD-ENFORCES-MANDATORY-MRP-MINUS-25-RULE-FOR-LBE-CLAIMS
- Distributor return windows are typically **3–6 months before expiry** (secondary source; varies by distributor).
- **Module:**
  - expiry alerts at 180/90/60/30 days
  - per-supplier return-window settings
  - "return basket", then generate the challan
  - claim lifecycle: sent → acknowledged → credit-note received / short-paid / rejected
  - aging report

  This is real money for a small chemist, so it is a strong sales point.

## 11. Hyperlocal medicine discovery: what changes and the legal edge

- **Status:**
  - **[DRAFT]** The e-pharmacy rules (2018 draft) are **still not final**.
  - **[COURT]** The Delhi HC's Dec 2018 stay on unlicensed online sale continues "till rules are framed". The Centre kept asking for more time through 2024. https://theprint.in/governance/stay-on-online-sale-of-drugs-to-continue-till-rules-are-framed-says-delhi-high-court/165662 ; https://inc42.com/buzz/delhi-hc-grants-centre-6-more-weeks-to-finalise-stance-on-draft-epharmacy-rules
  - I found no 2025–26 final notification (UNVERIFIED; legal to confirm).
- **Market:**
  - Quick-commerce players deliver medicines through licensed pharmacy partners (Instamart–PharmEasy) or their own pharmacy (Zepto Pharmacy). https://yourstory.com/2025/08/zepto-10-minute-medicine-delivery-mumbai-bangalore-hyderabad
  - Chemists protested online sales in May 2026. https://businesstoday.in/industry/pharma/story/chemists-protest-online-medicine-sales-seek-tighter-regulation-of-e-pharmacies-532550-2026-05-20
  - AIOCD claims ~12.4 lakh chemist and distributor members.
- **ONDC already has a pharmacy path:**
  - The pharma ERP eVitalRx onboarded pharmacies to Pincode.
  - ONDC's legal handbook requires Pharmacy Act and PPR 2015 compliance, including the Rx register. https://ondc.org/legal-compliance-handbook/Pharmacy-and-Healthcare-Products.1089601583.html ; https://inc42.com/buzz/phonepes-pincode-pilots-10-minute-medicine-delivery
- **Lowest-risk product shape** (legal to confirm):
  1. "Which nearby licensed store has medicine X": **availability discovery**, with no price promotion for Rx drugs.
  2. **Reserve-for-pickup**, with the pharmacist verifying the Rx at the counter.
  3. Optional **delivery by the licensed shop itself** from its licensed premises. For H/H1 drugs, only after the pharmacist has verified an Rx photo.
  4. Schedule X, NDPS and cold-chain items: pickup only.

  We act as a technology intermediary. The licensed chemist is the seller of record.

## 12. Earlier tech research (03-technology.md): what holds, what changes

| Area | Verdict | Pharmacy change |
|---|---|---|
| PostGIS `ST_DWithin` + KNN, H3 cache | **Holds** | The query is now *medicine × location*. Add a published **availability index** per shop: (BrandProduct or GenericProduct, in-stock flag, quantity band, `updated_at`), keyed by H3 cell. It is pushed from the offline POS on sync, and stale results (>24 h) are down-ranked. Search by brand or by composition ("paracetamol 650" returns all brands). Rural chemists are sparser than kirana shops, so start the village radius at about 10–25 km (ESTIMATE). |
| Search (pg_trgm, IndicXlit, Typesense later) | **Holds, re-weighted** | Brand names are mostly Latin script with phonetic typos ("dolo", "crosin"). Index brand + salt + Devanagari transliteration. Never give symptom → drug suggestions to buyers (clinical and legal risk). Voice: ASR mangles Indian brand names (HealthPlix/Sarvam [VENDOR]: https://www.sarvam.ai/stories/healthplix), so voice results must be confirmed from a picklist. |
| Offline-first shop app | **Holds, more critical** | Billing must work without network: FEFO allocation, H1 entries, Rx photo queue. Model stock as an append-only **movement ledger** (the existing `StockMovement` fits), not mutable counters, so offline edits merge. Pick the sync engine (PowerSync, ElectricSQL, custom outbox) by our own spike. Vendor comparisons are marketing. |
| Payments (UPI Intent and QR, PA split, never hold funds) | **Holds** | Bills are larger and udhaar (credit) is common for chronic patients. GST is mostly 5% or nil. |
| Messaging (WhatsApp utility, DLT SMS) | **Holds, with a policy risk** | Refill reminders are a natural utility template. Meta's Commerce Policy restricts selling prescription drugs on WhatsApp (UNVERIFIED). Use WhatsApp for reminders and order status only, never as a sales catalogue for Rx drugs. |
| Hosting in India, DPDP | **Holds, stricter** | Prescriptions and patient names are health data. Use field-level encryption for Rx images and patient identifiers, consent records, and keep ABDM data under the ABDM health-data policy. |
| ONDC adapter later | **Holds** | Use the ONDC pharma path through a TSP or eVitalRx-style integration after pilot. |
| Device realities (4 GB phones, PWA customer, Bluetooth printers) | **Holds** | Add camera barcode/QR scanning (EAN, DataMatrix, H2 QR) to the shop app. Needs a native or Capacitor plugin if web scanning is too slow on budget phones (UNVERIFIED). |

---

## Implications for our product

1. **Global catalogue, tenant stock.** Build a global `Substance → GenericProduct → BrandProduct` catalogue seeded from the **CDCI flat files** after a `License.txt` review. Add NPPA ceiling prices and the Jan Aushadhi list. Shops keep `ShopSKU` and `Batch` rows. Apply for National Drug Registry API access now.
2. **Fix the existing schema.**
   - Money in integer paise.
   - Schedule flag set (H, H1, H2, X, NDPS, C/C1, OTC).
   - GST rate with an effective date (5% or nil).
   - MRP stored per batch.
   - Stock in base units, with pack conversion.
   - `storageCondition`.
   - `shop_id` on every table.
   - Keep the FEFO, batch, returns and shift logic.
3. **First modules, in order:**
   - **R1 Billing/POS + FEFO + loose sale + H1/X registers + Rx capture**, all offline-first. Registers are generated from sales, and batch and expiry print on every bill line.
   - **R2 Purchase import:** CSV/XLS mapping (Marg, DAVA, Allied formats), GST e-invoice JSON, then photo/PDF vision extraction with code validation. Includes the supplier-item mapping table.
   - **R3 Expiry and returns:** alerts, return baskets, challans, claim tracking.
   - Udhaar (credit) carries over from the earlier plan inside billing.
4. **Scanner.** Build one parser for EAN/GTIN, GS1 DataMatrix and Schedule H2 QR. Coverage jumps at the Jul 2027 and Jul 2028 deadlines.
5. **Generic substitution.** Match on the composition key, with the pharmacist confirming and the action logged. Show Jan Aushadhi alternatives. Warn on narrow-therapeutic-index drugs and on release-type mismatches.
6. **Hyperlocal for buyers:** availability discovery + reserve-for-pickup first. Delivery by the licensed shop comes after legal sign-off. Rx drugs need pharmacist Rx verification. Schedule X, NDPS and cold-chain items are pickup only. No price advertising of Rx drugs and no symptom-based suggestions.
7. **Trust layer:** onboard every shop with a verified drug licence (ONDLS or state portal), the pharmacist's registration, and optionally HFR and HPR IDs. Block SKUs the shop's licence form does not cover.
8. **ABDM in Phase 2:** HIP integration for dispensation records (FHIR, NRCeS codes) and Scan & Share. This also brings DHIS incentive income to shops.
9. **Defer:** drug-interaction checks until a licensed data source is in place, cold-chain IoT, and ONDC. The model should be ready for all three from day one.
10. **Open items to verify before we build:**
    - CDCI `License.txt` terms
    - National Drug Registry API terms
    - whether e-pharmacy rules changed in 2025–26
    - Schedule H1 and X retention periods (2 or 3 years)
    - whether pharmacist substitution is legal
    - Meta's policy on medicines on WhatsApp
    - the real payload mix of pack QR codes, from a sample of 200 Indian packs
    - batch and expiry fields in distributor e-invoice JSON
