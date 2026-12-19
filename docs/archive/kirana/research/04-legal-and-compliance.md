> Phase 0 Discovery, completed 2026-12-19. Produced by the research workflow; sources are cited inline. Claims marked (UNVERIFIED) need confirmation.

# Legal & Compliance Research: Indian hyperlocal marketplace and shop SaaS (MMS re-scope)

**Role:** Legal & Compliance Analyst | **Date:** 19 Dec 2026 | **Status:** Research input, not legal advice. Before launch, a CA (for GST) and a tech/regulatory lawyer should sign off.

---

## 1. DPDP Act 2023 and DPDP Rules 2025

**Status and dates**
- The Rules were notified on 13/14 Nov 2025 and come into force in three phases:
  - Rules 1, 2 and 17–21 applied immediately.
  - Rule 4 (Consent Managers) applies from about 13/14 Nov 2026.
  - Rules 3, 5–16, 22 and 23 apply from about 13/14 May 2027. These cover notice, security, breach, retention and children.
  - Sources: [PIB, 2025](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf), [YourStory, 2025](https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months), [Mondaq/AZB, 2025](https://www.mondaq.com/india/privacy-protection/1708314/update-indias-digital-personal-data-protection-framework-comes-into-effect).
  - Sources give dates one day apart (13 vs 14).
- The full obligations start about 5 months from today. Anything we build now must already comply.

**Key obligations**
- **Notice and consent (Rule 3):**
  - The notice must be plain-language and must list each data item and its purpose.
  - Withdrawing consent must be as easy as giving it ([DSCI brief, 2025](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf)).
  - The consent request can be in English or any of the 22 Eighth Schedule languages. This is from my reading of Act s.6(3); this search did not confirm it (UNVERIFIED).
- **Breach (Rule 7):**
  - Notify the Data Protection Board and affected users "without delay".
  - Send the Board a detailed report within **72 hours** (the Board can extend this) ([dpdpa.com Rule 7](https://www.dpdpa.com/dpdparules/rule7.html), [Legal500, 2025](https://www.legal500.com/intelligence/india/privacy/a-closer-look-at-the-dpdp-rules-2025)).
- **Logs:** Keep personal data, traffic data and processing logs for at least **1 year** (Rule 8(3)) ([Legal500, 2025](https://www.legal500.com/intelligence/india/privacy/a-closer-look-at-the-dpdp-rules-2025)).
- **Erasure:**
  - E-commerce entities with **2 crore or more registered users** must erase data of users inactive for **3 years** ([Business Standard, 2025](https://www.business-standard.com/industry/news/dpdp-act-user-data-deletion-ecommerce-gaming-social-media-rules-125111400938_1.html)).
  - No fixed period is set for smaller platforms ([EY](https://www.ey.com/en_in/insights/cybersecurity/impact-of-draft-digital-personal-rules-on-e-commerce-sector)).
  - A 48-hour warning before erasure is commonly reported (UNVERIFIED).
- **Children (Rule 10):** Verifiable parental consent is required. Tracking, behavioural monitoring and targeted ads aimed at children are banned ([dpdpa.com Rule 10](https://dpdpa.com/dpdparules/rule10.html)).
- **Penalties:**
  - Up to **₹250 crore** for failing to keep reasonable security safeguards.
  - Up to **₹200 crore** for breaching children's obligations ([BDO, 2025](https://www.bdo.in/en-gb/news/2025/digital-personal-data-protection-rules-2025-%E2%80%94-check-provisions,-implementation-plan,-penalties)).

**What this means for our design**
- **Two-role model.**
  - For customer accounts, buyer location and marketplace orders, *the platform* is the Data Fiduciary.
  - For each shop's own customer ledger (udhaar names, phone numbers, balances), the *shopkeeper* is the Fiduciary and we are the **Data Processor**. This is my analysis.
  - We need processor terms in the seller agreement, and strict tenant isolation.
- **Location is personal data.** We need clear consent for it, we should store coarse location where possible, and we must not keep raw GPS trails.
- **Consent ledger.** Store versioned consent records (purpose, notice version, language, timestamp, channel). It must support withdrawal, access, correction and erasure requests.
- **Breach runbook.** Detection, a 72-hour report template, and an audit log kept 1 year or more in tamper-evident storage.
- **Children.** No marketing profiling. Add an age declaration at sign-up and gate anything that needs parental consent.

---

## 2. IT Act 2000 and IT (Intermediary Guidelines) Rules 2021

- A marketplace is an intermediary. It keeps safe harbour under s.79 only if it follows the due-diligence rules.
- **Grievance officer:**
  - Acknowledge complaints within **24 hours** and resolve them within **15 days**.
  - The 2022 amendment cut this to **72 hours** for certain removal complaints.
  - Users can appeal to the Grievance Appellate Committee within **30 days** ([PRS, 2022](https://prsindia.org/theprsblog/explained-draft-amendments-to-the-it-rules-2021?page=349&per-page=1), [Bar & Bench, 2022](https://www.barandbench.com/view-point/amendment-to-guidelines-for-intermediaries)).
- **CERT-In Directions (28 Apr 2022):** Report cyber incidents within **6 hours** and keep ICT logs for **180 days** inside India (UNVERIFIED in this pass; from my knowledge of the Directions).

**Design impact**
- Build a published-terms and takedown workflow: report a listing, then review, then remove, with SLA timers.
- Synchronise time sources (NTP) and keep logs in an India region.

---

## 3. Consumer Protection (E-Commerce) Rules 2020 and Dark Patterns Guidelines 2023

**E-Commerce Rules 2020 (in force from 23 Jul 2020)**
- These cover both marketplace and inventory models ([Khaitan, 2020](https://khaitanco.com/thought-leaderships/Stricter-Regulations-on-E-Commerce-The-Consumer-Protection-E-Commerce-Rules-2020)).
- **Platform disclosures:**
  - The platform's legal name, office address and customer-care contacts.
  - The grievance officer's name, designation and contacts.
- **Complaint timelines:** Acknowledge within **48 hours** and resolve within **1 month** ([Legal500](https://www.legal500.com/intelligence/india/consumer-protection/e-commerce-rules-2020)).
- **Marketplace duties (Rule 5):**
  - Get an undertaking from each seller that its listings are accurate.
  - Show seller details (name, contacts) clearly. The CCPA (Central Consumer Protection Authority, India's consumer regulator) has issued an advisory on this ([Zee Biz](https://zeebiz.com/india/news-etailers-should-display-details-of-sellers-clearly-on-their-platform-ccpa-167640)).
  - Show country of origin and return, refund and warranty terms.
  - Sellers on a marketplace must also name a grievance contact.
- **Other rules:**
  - No cancellation charges on the consumer unless the platform bears similar charges when it cancels (UNVERIFIED in the search; from Rule 4 as I recall it).
  - The 2021 draft amendments (flash sales, fall-back liability) were never confirmed as final.

**Dark Patterns Guidelines (CCPA, Nov 2023)**
- The guidelines list **13 dark patterns**, such as false urgency, basket sneaking, drip pricing and pre-ticked consent.
- A **5 June 2025 CCPA advisory** reportedly asks platforms to self-audit within **3 months** and file self-declarations ([AMLegals, 2025](https://amlegals.com/?p=23895)). This comes from a single source and is otherwise UNVERIFIED.

**Design impact**
- Every shop page needs a mandatory seller-info block: legal or trade name, address, contact, grievance contact, and GSTIN, FSSAI or drug licence where applicable.
- The checkout must show the full price upfront, including delivery and packing fees.
- No fake "only 2 left" or countdown timers, and no pre-ticked add-ons.
- The ticketing system must have 48-hour and 30-day SLA timers.

---

## 4. GST for e-commerce operators (ECOs)

- **TCS under s.52:**
  - The rate was cut from 1% to **0.5%** from **10 Jul 2024** by Notification 15/2024-CT (0.25% CGST + 0.25% SGST, or 0.5% IGST) ([LookupTax, 2024](https://lookuptax.com/tax-changes/india/gst-tcs-reduction-2024), [ClearTax](https://cleartax.in/s/tcs-under-goods-and-services-tax)).
  - An ECO that must collect TCS has to **register compulsorily, whatever its turnover**, and cannot use the composition scheme.
  - Returns are filed monthly on GSTR-8 ([GimBooks](https://www.gimbooks.com/blog/tcs-under-gst/)).
- **When TCS applies:** s.52 covers supplies where *the operator collects the consideration*. Under my reading of the statute, if the buyer pays the shop directly (UPI to the shop's own UPI ID, or cash), TCS should not apply. A CA must confirm this.
- **Small sellers:**
  - From **1 Oct 2023**, Notification 34/2023-CT exempts suppliers of goods through an ECO from mandatory registration if they are under the threshold and sell only within their state ([GST Council, 2023](https://gstcouncil.gov.in/node/4389), [Taxmann](https://www.taxmann.com/post/blog/no-gst-registration-required-for-small-dealers-to-supply-goods-through-ecos-notification/)).
  - Notification 37/2023 lets the ECO accept such supplies only from sellers with an **enrolment number** on the GST portal, and only within the state ([GST Council, 2023](https://gstcouncil.gov.in/sites/default/files/2024-05/gst-ct-37-2023.pdf)).
  - Notification 29/2023 sets a special procedure for composition dealers selling through ECOs (details UNVERIFIED).
- **s.9(5):** For **restaurant services** supplied through an ECO, the ECO itself pays the GST, from 1 Jan 2022 under Notification 17/2021-CT(Rate) ([Circular 167/2021](https://www.gstcouncil.gov.in/sites/default/files/2024-06/circular-167-2021-gst.pdf)).

**Design impact**
- Most village kiranas are unregistered. If we collect payments, they will need GST enrolment numbers and can sell only within their state.
- The seller profile should therefore store GST status: registered (GSTIN), enrolled (enrolment ID) or unregistered.
- The POS billing must produce GST-compliant invoices for registered shops and a "bill of supply" for composition or unregistered shops.
- Keep cooked-food or restaurant delivery out of the MVP, because s.9(5) makes us pay the GST.

---

## 5. FSSAI (food sellers)

- An FSSAI advisory of **Dec 2024** says platforms must **not list any food seller without a valid FSSAI licence or registration** ([FSSAI, 2024](https://fssai.gov.in/upload/advisories/2024/12/674efa161d756Adobe%20Scan%203%20Dec%202024.pdf)).
- After a meeting on 8 Jul 2025, FSSAI directed that the licence or registration number appear on **every receipt, invoice and cash memo** ([Outlook Business, 2025](https://www.outlookbusiness.com/start-up/e-commerce/fssai-warns-ecommerce-platforms-over-food-safety-violations-follow-norms-or-face-action)).
- From Aug 2025, a Food Safety Connect QR code must be displayed on the licence or registration ([Business Standard, 2025](https://www.business-standard.com/india-news/fssai-qr-code-mandate-at-eateries-food-safety-connect-app-launch-125080101765_1.html)).
- **Basic registration threshold:**
  - Historically, basic registration covered turnover up to **₹12 lakh** ([FSSAI](https://fssai.gov.in/cms/registration.php)).
  - Secondary sources say this rose to **₹1.5 crore from 1 Apr 2026** (UNVERIFIED; [Chambers](https://chambers.com/articles/fssai-raises-turnover-limits-for-food-business-registration-and-licensing)).

**Design impact**
- Packaged food is a "regulated category". A shop cannot list it online until it uploads its FSSAI number and validity date.
- Track expiry and auto-delist when the licence lapses.
- Print the FSSAI number on POS and online invoices.
- Offline POS use is not gated by this.

---

## 6. Drugs & Cosmetics Act 1940 / Rules 1945: online medicine sale

- **No notified e-pharmacy law as of late 2026.**
  - The Aug 2018 draft rules (Part VI-B) were never notified ([PharmacyPro, 2026](https://pharmacypro.io/news/e-pharmacy-regulation-still-pending-despite-draft-rules-and-industry-growth), [Wikipedia](https://en.wikipedia.org/wiki/Online_pharmacy_laws_in_India)).
  - That draft would require an uploaded prescription for Schedule H and H1 drugs, and would bar narcotic, psychotropic and Schedule X drugs ([SCC Online, 2023](https://www.scconline.com/blog/post/2023/11/02/regulation-of-online-pharmacies-in-india/)).
- **Delhi High Court:**
  - **Dec 2018:** it stayed unlicensed online sale of drugs (Zaheer Ahmed PIL) ([The Quint](https://www.thequint.com/fit/online-sales-of-medicines-banned-across-india-delhi-hc)).
  - **Nov 2023:** it directed the Centre to frame a policy within 8 weeks.
  - **Sep 2025:** it reportedly paused CDSCO's prosecution of IndiaMART over drug listings. This is interim relief and is UNVERIFIED.
- **Enforcement:** In **Feb 2023**, the drug regulator (DCGI/CDSCO) issued show-cause notices to about 20 e-pharmacies, including Amazon, Flipkart and Tata 1mg ([Business Standard](https://business-standard.com/article/current-affairs/rules-to-regulate-e-pharmacies-need-some-more-time-centre-to-delhi-hc-123031501084_1.html)).
- **Industry opposition:** In **May 2026**, chemist associations held a nationwide protest that reportedly involved about 12 lakh outlets ([Herald Goa](https://www.heraldgoa.in/edit/the-e-pharmacy-debate/478105/)). Expect pushback from chemist groups.
- **Rules that apply offline:**
  - Schedule H and H1 drugs need a doctor's prescription.
  - H1 sales must be entered in a separate register (Rule 65(3)(h)). Sources disagree on this point.
  - Schedule X needs a prescription in duplicate, with the copy kept for **2 years**.
  - Sales must be under a pharmacist's supervision ([GKToday](https://www.gktoday.in/schedule-h-schedule-x-and-schedule-h1-drugs/), [Telangana Pharmacy Council](https://pharmacycouncil.telangana.gov.in/pdf/Regulations/Guidelines.pdf)).

**Design impact**
- Medical stores get **full offline SaaS**: inventory, batch and expiry tracking, an H1 register, Schedule X prescription records kept 2 years, and pharmacist details. This is where the existing MMS pharmacy code can be reused.
- **Online orders for medicines are deferred** behind a feature flag. At most, allow OTC/general items (e.g., FMCG, wellness) and "reserve and pick up in store" with no online prescription dispensing.
- Never list Schedule X or narcotic/psychotropic products online.

---

## 7. Legal Metrology (Packaged Commodities) Rules 2011

- **Rule 6(10) (2017):** E-commerce entities must display the mandatory label declarations on the listing ([Chambers](https://chambers.com/articles/lmpc-rules-amended-new-compliance-for-e-commerce)). These are:
  - manufacturer, packer or importer details
  - country of origin
  - generic name
  - net quantity
  - MRP
  - date of manufacture
  - best-before date
  - consumer care contact
- **New Rule 6(10A):** Notified **13 Feb 2026**, in force **1 Jul 2026**. Imported products need a **searchable and sortable country-of-origin filter** ([SCC Online, 2026](https://www.scconline.com/blog/post/2026/02/21/legal-metrology-packaged-commodities-amendment-rules-2026-explained/), [Mondaq, 2026](https://www.mondaq.com/india/dodd-frank-consumer-protection-act/1806934/legal-metrology-packaged-commodities-amendment-rules-2026-enhancing-transparency-and-consumer-protection-in-e-commerce)).

**Design impact**
- Build a **shared master catalog** keyed by barcode (GTIN) that carries the declaration fields. A kirana owner then picks products instead of typing labels, which also helps fast onboarding.
- Country of origin is a filterable attribute.
- Online selling price must never exceed MRP; enforce this as a validation rule.
- Loose or unbranded goods get a separate "loose item" type sold by weight.

---

## 8. RBI: payment aggregators, escrow, localisation, seller KYC

- **Payment Aggregator Directions 2025:** Issued **15 Sep 2025** and updated to Nov 2026 ([RBI MD](https://rbi.org.in/Scripts/BS_ViewMasterDirections.aspx?Id=12896), [RBI press release](https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=61218)).
  - Non-bank PAs need RBI authorisation and a net worth of **₹15 crore** at application, rising to **₹25 crore** by the end of year 3.
  - Customer funds go to an **escrow account at a scheduled bank**.
  - Merchant settlement is generally **T+1**, as reported by [Outlook Business, 2025](https://www.outlookbusiness.com/news/rbi-issues-new-master-directions-for-payment-aggregators-rules-take-effect-immediately).
  - **Cash-on-delivery may not be routed through the PA escrow.**
  - Merchant due diligence is in Chapter IV and is scaled for small merchants. The contact-point-verification details are UNVERIFIED.
- **Data localisation:**
  - RBI's 6 Apr 2018 circular requires *all* payment system data (end-to-end transaction details) to be **stored only in India**.
  - If data is processed abroad, it must be deleted there and brought back within **1 business day or 24 hours** ([RBI FAQ](https://www.rbi.org.in/scripts/faqview.aspx?id=130)).
- **Marketplaces:** The PA Directions define "marketplace" and treat it as a merchant. Holding or splitting customer funds ourselves would push us into PA authorisation. This is my analysis of the definitions; the exact marketplace carve-out is UNVERIFIED.

**Design impact**
- **Never hold customer money in our own account.**
- For the MVP, use one of these:
  - (a) Direct-to-shop payment: a UPI QR/intent to the shop's own UPI ID, plus COD/cash. This also likely avoids GST TCS.
  - (b) An RBI-authorised PA's **marketplace split-settlement** product, where the PA does merchant KYC.
- Store no card data; payment tokens only.
- Host everything in an **India cloud region** (Mumbai or Hyderabad).
- **Tiered seller KYC:**

  | Tier | Who | Checks |
  |---|---|---|
  | 0 | POS-only | Mobile OTP, shop photo, geo-pin |
  | 1 | Online listing | PAN, bank account check via penny-drop (a ₹1 test transfer) through the PA, GST status |
  | 2 | Regulated categories | FSSAI number or drug licence (Forms 20/21) |

- Do not store full Aadhaar numbers; use only authorised eKYC through the PA. This is general Aadhaar Act practice and was not searched (UNVERIFIED).

---

## Implications for our product

- **Phase the marketplace by regulatory risk:**
  - **MVP:** shop SaaS (POS, stock, udhaar, catalog) plus a hyperlocal *discovery and order* flow, paid by direct UPI to the shop or cash/COD.
  - **Later:** platform-collected payments through an authorised PA's split settlement, after a GST/TCS setup (GSTIN, GSTR-8).
- **Category gating engine as a core module.** Each category carries a rule set:
  - general/FMCG: open
  - packaged food: needs FSSAI
  - restaurant/cooked food: **deferred** (s.9(5))
  - OTC wellness: allowed
  - Rx medicines (Schedule H/H1): **offline only, online deferred**
  - Schedule X and narcotics: **permanently blocked online**
- **Medical stores:** reuse the existing MMS pharmacy module for offline compliance (batch and expiry, H1 register, Schedule X prescription kept 2 years). Do not build online medicine ordering until e-pharmacy rules are notified.
- **Seller onboarding with tiered KYC:**
  - Mandatory seller undertaking.
  - Seller-info block shown on every shop page (name, address, contact, grievance contact, GSTIN/enrolment ID, FSSAI, drug licence).
  - Licence-expiry tracking with auto-delisting.
- **GST-aware billing:** support tax invoice vs bill of supply, the seller's GST status (registered, enrolled or unregistered), MRP cap enforcement, and FSSAI number on invoices.
- **Master product catalog** keyed by barcode, with the Legal Metrology declaration fields and a country-of-origin filter. This also speeds up onboarding.
- **DPDP by design:**
  - Consent ledger and multilingual notices (Hindi plus regional languages, with icon and voice-friendly UI).
  - Rights centre for access, correction, erasure and withdrawal.
  - Coarse location storage.
  - Processor role for shop ledgers, with tenant isolation and a processor agreement in the seller terms.
  - Audit logs kept 1 year or more; breach runbook (72-hour Board report); no profiling of children.
- **Grievance and moderation module:**
  - Separate SLA timers for consumer complaints (48-hour acknowledgement, 1-month resolution) and IT-Rules complaints (24-hour acknowledgement, 15 days, 72 hours for removals).
  - Grievance officer shown in the app.
  - Listing report and takedown workflow.
- **No dark patterns:** all-inclusive price before payment, no fake scarcity or timers, no pre-ticked boxes. Add a dark-pattern checklist to the UI review gate.
- **Infrastructure:** India-region hosting only; NTP-synced logs kept 180 days or more (CERT-In); 6-hour incident reporting path. Never store card or Aadhaar data.
- **Legal artefacts for launch:** Terms of Use, Privacy Notice (multilingual), Seller Agreement (with processor clauses and accuracy undertaking), Grievance Policy, Return/Refund/Cancellation Policy, and Prohibited Items List.
- **Re-check before each phase gate:** e-pharmacy notification, FSSAI threshold, PA marketplace carve-out, DPDP May 2027 obligations, and the scope of GST TCS when we collect payments.
