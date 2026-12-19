> S0 Discovery (pharmacy re-scope), 2026-12-19. Sources cited inline; (UNVERIFIED) marks claims still to confirm.

# Pharmacy re-scope: UX and AI research (Head of Design + AI Lead), Dec 2026

> Re-scoped for **medical stores only**. This builds on `docs/research/05-ux-and-ai.md` and does not repeat it. Facts carried over from that file: 548M rural internet users, 98% Indic-language use, low-RAM phones, Bhashini/AI4Bharat/Sarvam building blocks, PhonePe-style voice announcements, DPDP timeline, and WhatsApp per-message pricing. Its kirana conclusions (photo-to-FMCG catalogue, WhatsApp order bot, udhaar risk scoring) are **replaced** below.
>
> Source tags: **[Rule]** notified law or rule · **[Draft]** · **[Court]** · **[Guideline]** non-binding · **[News]** · **[Vendor]** company claim · **[Study]**. Anything I could not check against a primary source is marked **(UNVERIFIED)**.

---

## 0. Rules that decide the design (read this first)

| Fact | Type | What it means for us |
|---|---|---|
| Rule 65(11)/(11A), Drugs Rules 1945: no other preparation may be dispensed against a Schedule H, H1 or X prescription, **even one with the same ingredient, without the prescriber's consent** ([Telangana Pharmacy Council guideline](https://pharmacycouncil.telangana.gov.in/pdf/Regulations/Guidelines.pdf); [Indian Kanoon, Rule 65](https://future.indiankanoon.org/doc/190749773/)). The 2019 plan to allow generic substitution was limited to Jan Aushadhi Kendras and stayed a proposal ([Medical Dialogues, Mar 2019](https://business.medicaldialogues.in/coming-soon-pharmacists-may-be-allowed-to-substitute-branded-drugs-with-generics)). DTAB rejected wider chemist substitution ([Scrip](https://scrip.pharmaintelligence.informa.com/SC065425/Indias-Substitution-And-Similar-Generics-Poser), date UNVERIFIED). | Rule (secondary summary) / News | A "substitute" button cannot freely swap Rx drugs. Substitution needs a **prescriber-consent capture** step. |
| The Schedule H1 register records prescriber, patient, drug and quantity at the time of supply, and is **kept 3 years** ([Indian Kanoon](https://future.indiankanoon.org/doc/196956471/); [NTEP format](https://ntep.in/node/938)) | Rule | H1 entry must be part of the billing flow, not a separate book. |
| Pharmacy Practice Regulations 2015: the pharmacist's **name, registration number, qualification and photo** must be displayed next to the dispensing area ([Casemine text](https://www.casemine.com/act/in/5f5f13049fca195c05cd01b7)) | Rule (regulation) | Gives us a ready-made trust badge for the patient app. |
| Schedule H2: the top 300 brands must carry a barcode/QR from 1 Aug 2023 (GSR 823(E)) ([CDSCO FAQ](https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadPublic_NoticesFiles/Final%20FAQs%20on%20QR%20code%2021.07.2023.pdf)). A **June 2026 extension** covers vaccines, antimicrobials, anti-cancer and NDPS drugs, with dates in 2027–28 that sources disagree on ([Down To Earth, 2026](https://www.downtoearth.org.in/health/how-qr-codes-on-antibiotics-can-strengthen-indias-fight-against-amr); [Daily Pioneer](https://dailypioneer.com/india/qr-codes-made-mandatory-on-vaccines-antimicrobials-cancer-and-narcotic-drugs-to-curb-counterfeits)) | Rule + amendment (exact dates UNVERIFIED) | Scanning a code beats AI for identifying a product. |
| Loose/cut-strip sale: in 2011 the Centre said there was "no rule" on whole vs part strips ([Lok Sabha](https://eparlib.nic.in/bitstream/123456789/611427/1/113456.pdf)). An **Apr 2026** proposal for exact-quantity dispensing went to a DCC sub-committee formed 17 Jun 2025. AIOCD warns that cut strips lose batch and expiry and cannot be returned ([Medical Dialogues, Apr 2026](https://medicaldialogues.in/news/industry/industry-perspective/pharmacies-deny-loose-tablets-govt-mulls-exact-prescription-quantity-drug-dispensing-aiocd-raises-concerns-168463)) | Draft / News | Loose sale must be first-class, with batch and expiry printed on the loose-sale slip. |
| Doorstep delivery by licensed retailers: GSR 220(E), 26 Mar 2020, is still in force. In 2025 DTAB set up a sub-committee instead of revoking it, after AIOCD asked for revocation ([The Health Master, 2025](https://thehealthmaster.com/?p=67033)) | Rule under review | Delivery is legally fragile. Design **reserve-and-pickup first**. |
| CDSCO **final Medical Device Software guidance**, 21 Jul 2026 (CDSCO/MD/GD/MDSW/01/2026): standalone software that supports clinical decisions can be SaMD, classed A–D ([Emergo](https://www.emergobyul.com/news/india-cdsco-finalizes-guidance-medical-device-software); [Nishith Desai](https://www.nishithdesai.com/research-and-articles/hotline/pharma-healthcare-update/from-code-to-compliance-decoding-indias-medical-device-software-guidance-15623)) | Guidance | Interaction alerts and Rx-reading AI need a regulatory opinion before launch. |
| ICMR Ethical Guidelines for AI in Healthcare (2023): human oversight, accountability and liability, audits ([ICMR PDF](https://www.icmr.gov.in/icmrobject/custom_data/pdf/Ethical-guidelines/Ethical_Guidelines_AI_Healthcare_2023.pdf)) | Guideline | "AI suggests, pharmacist decides", with an audit trail. |
| DPDP Act has **no separate health category**. The SPDI Rules, which treat health data as *sensitive*, apply until §43A is omitted on about 13 May 2027 ([Taxmann](https://www.taxmann.com/post/blog/spdi-rules-vs-dpdp-act); [Mondaq](https://www.mondaq.com/india/healthcare/1722484/health-data-the-dpdp-actnavigating-indias-healthcare-privacy-frontier)) | Rule | Treat every purchase as sensitive data today. |
| The WhatsApp Commerce Policy bars promoting or transacting **prescription and OTC drugs** on WhatsApp. Sharing a doctor's prescription is allowed ([WhatsApp FAQ](https://faq.whatsapp.com/933578044281252/)) | Platform policy | A WhatsApp medicine-ordering bot is **out**. Use WhatsApp only for neutral status messages. |
| Punjab & Haryana HC (Sept 2025): prescriptions in capital letters, and prescriptions to be digitised within 2 years ([Medical Dialogues](https://medicaldialogues.in/news/health/doctors/legible-prescriptions-a-fundamental-right-punjab-and-haryana-hc-directs-doctors-to-use-capital-letters-154332)) | Court (regional) | Handwritten prescriptions will remain the rural norm for years. |
| ABDM: 94.87 crore ABHAs (Jul 2026). DHIS pays pharmacies per record linked, but pharmacies, labs and diagnostics together received only ₹2.95 Cr ([PIB, 2026](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2281466)). AIOCD wants offline options before any mandate ([Outlook](https://www.outlookindia.com/healthcare-spotlight/indias-digital-health-push-faces-pharmacy-test)) | Scheme / News | ABHA "scan & share" is a Phase-2 integration and a possible revenue line. |

---

## Part A: UX

### A1. Chemist counter workflow (main design target: under 30 s for a 3-item bill, offline)
Incumbents set the bar for speed. Marg claims it handles over 50% of pharmacy billing and already ships "AI purchase import" ([Marg, Vendor](https://margcompusoft.com/m/how-ai-is-changing-pharmacy-billing-and-inventory-management)). Village chemists will compare us with Marg's keyboard speed, not with consumer apps.

1. **Find the item.** One search box that matches brand, salt, phonetic Hinglish ("kroshin" → Crocin) and rack location. Barcode/QR scan via camera or a USB scanner for H2 brands. Show the last 10 items sold as one-tap chips. A desktop or keyboard mode must work without a mouse.
2. **Pack → strip → unit.** Our schema already has `unitsPerPack` and `loosePricePerUnit`. Add an "open strip" stock state so cut strips stay traceable. Print **batch + expiry + MRP per unit on the loose-sale slip**, which answers AIOCD's traceability objection.
3. **FEFO auto-batch** (already in our code). A near-expiry warning shows only when it matters.
4. **Substitute panel**, with two different meanings:
   - **(a) Out of stock or OTC:** "Same salt, same strength, same form" alternatives with price and stock.
   - **(b) Schedule H/H1/X on a prescription:** the panel is locked behind "Doctor consent". The pharmacist records the consent mode (phone/written), the prescriber's name and the time. This is Rule 65(11A) turned into UX.
   - **Jan Aushadhi equivalence** (2,110 generics, [Organiser, 2025](https://organiser.org/2025/11/24/327164/bharat/generic-medicine-revolution-in-india-how-jan-aushadhi-push-triggered-a-177-fold-surge-in-sales-in-11-years/), product count UNVERIFIED vs PMBI) is shown as information, not as a swap.
5. **Credit (udhaar).** One tap to charge to a customer khata. Reuse the current Customer/CustomerPayment logic.
6. **H1 / Schedule X inline form.** It opens only when an H1 or X item is added. Patient name is pre-filled from the customer. The prescriber's name and registration come from a saved doctor list (a village has about 5–20 doctors). The prescription photo is captured in one tap. The entry is written to the register automatically, kept 3 years (Schedule X prescriptions 2 years, per the earlier legal doc), and printable in the state format.
7. **Voice and announcements.** Payment confirmation is spoken aloud, PhonePe-style (from 05).
8. **Purchase entry** from the distributor bill. A photo is turned into lines that the chemist confirms (see B9).

### A2. Patient side (rural, low literacy, shared phones)
- **Four ways to search, on one screen:**
  - 🎤 voice;
  - 📷 photo of an old strip or box;
  - 📄 photo of the prescription;
  - typing in Hindi, regional script or Roman phonetic.
  - Each result shows the **pack image** so the user can confirm by sight. Brand names confuse users: there are 810 paracetamol tablet formulations ([Authorea preprint](https://authorea.com/doi/full/10.22541/au.168529864.47938129/v1)).
- **Results = nearest shops.** Each shows "In stock / Probably / Call to confirm" (stock confidence comes from sync freshness), distance, open now, and a **Call shop** button. The primary action is **"Reserve, pick up and show your prescription at the counter"**. Delivery comes only from the licensed shop itself under GSR 220(E), and only after legal sign-off.
- **Rx-required items** carry a "Parchi zaroori" badge. The patient sends the prescription image to the shop, and the shop's pharmacist approves or declines it.
- **Caregivers.** Family profiles ("Maa", "Papa"), each with its own medicine list, refills and allergies, so a son in the city can reserve medicine at the village shop. LASI found that **48% of people aged 60+ have difficulty with instrumental tasks such as managing money or medicines** ([PolicyCircle citing LASI](https://www.policycircle.org/opinion/indias-elder-care-policy/); [LASI summary](https://iipsindia.ac.in/sites/default/files/LASI_India_Executive_Summary_0.pdf)).
- **Trust signals** on every shop card:
  - drug licence number (Form 20/21), checked by our field agent;
  - pharmacist name, photo and registration (Pharmacy Practice Regulations 2015);
  - "GST bill"; "Batch & expiry shown at pickup";
  - a **"Scan to verify" QR check** for H2 brands.
  - No star ratings on medicines, only on the shop's service.
- **Privacy of health purchases.** Phones are shared, so:
  - no drug names in SMS, WhatsApp or lock-screen notifications ("Aapka order taiyaar hai");
  - a **discreet category** for sexual health, contraception, HIV, psychiatric and de-addiction drugs, hidden from history unless the app PIN is entered;
  - prescription images stored encrypted;
  - per-purpose consent.
  - This meets SPDI "sensitive" handling today and DPDP from May 2027.
- **Dosage readback.** On pickup, TTS reads the dosage aloud in the local language, with sun/moon/meal pictograms (design hypothesis, to be field-tested).
- **No drug promotions.** No discount banners on Rx drugs or antibiotics. Non-prescription antibiotic sale is already common: 66.7% of Bangalore pharmacies in a simulated-patient study ([Shet et al., 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4676185), dated). We must not make it easier.

---

## Part B: AI features

The cost basis:
- **Sarvam STT** is ₹30 per audio-hour, per-second billing, with saaras:v3 the default since Aug 2026 ([Sarvam docs, 2026](https://docs.sarvam.ai/api-reference-docs/getting-started/pricing)).
- **Gemini 3 Flash** is about $0.50 per 1M input tokens and $3 per 1M output tokens. Some rates change on 1 Jan 2027 ([Vertex pricing](https://cloud.google.com/vertex-ai/generative-ai/pricing), UNVERIFIED per model).
- Self-hosted AI4Bharat models (from 05) cost close to ₹0 per call.

| # | Feature | Value | Feasible now? | Cost per use (est.) | Legal / medical risk | When |
|---|---|---|---|---|---|---|
| B1 | **Prescription reading** (handwriting → lines) | High: fills H1 register and cart | Partly. MIRAGE (fine-tuned VLMs) reached **82%** name+dose accuracy on *simulated* Indian Rx data ([arXiv 2410.09729](https://arxiv.org/html/2410.09729v2), preprint). The same paper cites human pharmacists at **75%** median reading accuracy (South Africa). Real rural Rx will do worse (UNVERIFIED). | About ₹0.2–0.5 per Rx with Gemini Flash (my estimate) | **High.** Reading the prescription is the pharmacist's statutory duty. A misread causes a wrong drug. Likely SaMD if it makes a recommendation. | **MVP:** photo capture, attach to sale/H1, manual entry. **Phase 2:** AI pre-fill with **line-by-line confirm**, low-confidence fields blank, and accuracy measured on our own consented data first. |
| B2 | **Strip/box photo → product** | High: patient search, counter, stock onboarding | Yes for printed text. Brand, strength and batch are *printed* (an easy OCR task) and we fuzzy-match them to the catalogue. Barcode/QR first for H2 brands. Example: [IEM Kolkata 2025 strip/expiry OCR paper](https://www.bio-conferences.org/articles/bioconf/pdf/2025/55/bioconf_iem-heals2025_01021.pdf). Consumer apps make unverified claims ([Medikle](https://www.producthunt.com/posts/medikle)). | Barcode ₹0; vision call about ₹0.1–0.3 | Medium. Wrong match goes to the wrong shop, so always show the pack image for confirmation. Never used for dispensing. | **MVP:** barcode/QR. **MVP+1:** photo search. |
| B3 | **Salt-based substitutes** | Very high: availability and price, the core of "fast selling" | Yes, **without** AI. Needs a normalised composition master (salt + strength + form + release). Sources: NRCeS Drug Information Service Bundle with common drug codes and brand data ([NRCeS](https://nrces.in/download/files/pdf/DISB_Release_Note_v1.25.pdf)), Jan Aushadhi list, NPPA. | Data curation (people), not inference | High if misused (Rule 65(11A)). Equivalence needs identical strength, form and release. | **MVP**, rule-based. Consent gate for H/H1/X. Patient-side shown only as "same salt available at X". |
| B4 | **Near-expiry prediction and liquidation** | High: expiry is a direct margin loss. GS1/AHPI found many manufacturers lose about 1% of sales to expiry/pilferage ([YourStory](https://yourstory.com/2022/05/b2b-pharma-startup-saveo-medical-supply-chain-healthtech), secondary). I found **no dedicated liquidation player** (gap). | Yes: rule of days-to-expiry ÷ sales velocity. Suggested actions: return to distributor inside the return window (30–90 days, [vendor claim](https://saas.goclixy.com/blog/eliminate-drug-expiry-losses-pharmacy-india), UNVERIFIED), patient-side visibility, discount within MRP. | About ₹0 | Low. Retailer-to-retailer stock transfer may need a wholesale licence (UNVERIFIED, legal check). | **MVP:** alerts. **Phase 2:** ML plus a chemist-to-chemist exchange after legal review. |
| B5 | **Seasonal demand forecast** (monsoon, dengue) | High: stock-outs lose the "fast selling" sale | Partly. Pharmarack: acute therapies pick up from June. IPM July 2026 was ₹23,193 Cr, +12.1% value ([BioSpectrum/Pharmarack, 2026](https://www.biospectrumindia.com/public/news/16/28320/anti-bacterials-cough-and-cold-segments-gain-as-monsoon-lifts-acute-therapy-demand-pharmarack.html)). IDSP weekly outbreak data is **PDF only, no API**. About 40 outbreaks are reported per week ([NCDC](https://www.ncdc.mohfw.gov.in/includes/About/CentresAndDivision/IDSP.php)). | Low (PDF parsing + batch jobs) | Low | **MVP:** reorder rules plus seasonal templates (ORS, antipyretics, antimalarials). **Phase 2:** per-shop ML after 3–6 months of data, IDSP district signals, and platform-wide search demand. |
| B6 | **Refill reminders** (chronic patients) | High. Indian 2024 studies find **53.5–66%** low adherence in diabetes/hypertension ([Cureus, Bhopal 2024](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11271814/); [IJMS, Ahmedabad 2024](https://ijms.pitt.edu/IJMS/article/view/2598)). Recurring revenue for the shop. | Yes: rule from quantity sold × dosage | SMS/IVR about ₹0.1–0.2; WhatsApp utility about ₹0.115 (from 05) | Medium. Needs consent, and **no drug name in the message**. The WhatsApp drug-commerce ban means the reminder only says "contact your shop". | **MVP+1** (right after reserve-and-pickup). |
| B7 | **Drug-interaction alerts** | Medium-high clinically, but alert fatigue is real | **Not with LLMs alone.** A RAG LLM-only setup did worse than LLM + pharmacist, whose co-pilot arm reached 61% ([Stanford GSB](https://gsb.stanford.edu/insights/ai-copilot-can-reduce-prescription-errors-put-patients-risk)). LLMs missed metoprolol–verapamil ([ERCSP 2024](https://doaj.org/article/e4f6c91c40cc4cddb8cf5736ea04cab5)). Human+AI reached **97.2% vs 82.6%** for pharmacists alone ([JMIR Med Inform 2026](https://medinform.jmir.org/2026/1/e97520/PDF)). Needs a curated DB: DDInter 2.0 has 302,516 DDIs, but its licence may be non-commercial ([NAR 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC11701621/)). MIMS/CIMS/DrugBank are commercial. | DB licence (unknown, UNVERIFIED) | **High**, and likely SaMD under the 2026 MDSW guidance | **Later (Phase 3).** Pharmacist-facing only, major-severity only, licensed DB, and a regulatory opinion first. |
| B8 | **Voice search for medicines** | Very high for low-literacy buyers and for chemists' hands-free use | Yes, with a twist. General ASR **fails on drug names and code-mixed speech** ([ASR Under the Stethoscope, Dec 2025](https://arxiv.org/html/2512.10967v1); [MultiMed](https://arxiv.org/pdf/2409.14074)). Fix: take the ASR n-best output, run phonetic fuzzy-match against *our* catalogue plus the shop's stock, and show the top 3 with pack images. | A 5-second query costs about ₹0.04 on Sarvam | Low-medium (voice is personal data; delete after transcription) | **MVP:** Hindi + 1 regional language. Build a drug-name pronunciation lexicon from logs. |
| B9 | **Distributor bill OCR → stock-in** | High: purchase entry is a big daily chore. Parity with Marg. | Yes. Bills are mostly printed. Batch, expiry and MRP need confirmation. | About ₹0.5–2 per bill | Low (business data) | **Phase 2** (MVP+1 if pilots demand it). |

**Rules that apply to every AI feature:**
- The pharmacist confirms every suggestion, and we log who accepted what (ICMR accountability).
- Show confidence. Never auto-dispense.
- Keep a per-feature kill-switch.
- Use the AI gateway from 05, with India-hosted or self-hosted models for prescription images and voice.

---

## Implications for our product
1. **Use the existing code as the base.** It is already a pharmacy system. The kirana-era "adapt to khata" plan becomes **"harden the pharmacy core + make it multi-tenant"**. Module order:
   - R1: pharmacy POS/stock/udhaar, offline;
   - R2: compliance registers + purchase;
   - R3: patient search → reserve-and-pickup;
   - R4: refills;
   - later: delivery, interactions.
2. **Schema changes now** (the current `Medicine.genericName` is free text, and there is no schedule field):
   - `Composition` (salt, strength, unit) and a `MedicineComposition` join;
   - `schedule` enum (OTC, G, H, H1, X, NDPS);
   - `gtin/qrCode`, `isH2`, `dosageForm` and `releaseType`;
   - an `H1RegisterEntry` table;
   - `Doctor` (name, registration no.);
   - `Prescription` extended with patientId, doctorId, lines, `verifiedByPharmacistId`, `verifiedAt`, `aiExtraction` JSON plus confidence, and retention date;
   - `SubstitutionConsent`;
   - an `OpenStrip` stock state;
   - `sensitiveCategory` flag;
   - `FamilyMember` and `RefillPlan`.
3. **A master medicine catalogue is the core platform asset**, ahead of any AI. Seed it from NRCeS/CDSCO/Jan Aushadhi and enrich it from chemists' purchase bills. Substitutes, voice, photo search and nearest-shop search all depend on it.
4. **The counter UX is judged on speed.** Keyboard-first desktop/PWA plus Android, scanner support, loose-strip slips with batch and expiry, and an inline H1 form. KPI: median 3-item bill under 30 s, and H1 entry under 20 s.
5. **The legal path for hyperlocal selling:** "Find nearest shop with stock → reserve → pick up and show the prescription". Delivery is a feature flag, pending legal sign-off on GSR 220(E). Schedule X and NDPS are never orderable online. There is **no WhatsApp medicine-ordering bot** (Meta policy). WhatsApp and SMS carry neutral status messages only.
6. **Substitution is gated by law.** Rule 65(11A) consent capture applies to H/H1/X. Same-salt suggestions are free only for OTC and out-of-stock cases. Patient-side wording is "same salt available", with no "switch" CTA.
7. **Privacy model.** Discreet notifications, a sensitive category behind a PIN, encrypted prescriptions, consent per purpose, and India hosting. Data is per shop, but the patient owns cross-shop history. Design to SPDI now and DPDP in May 2027.
8. **AI roadmap:**
   - **MVP:** voice search (catalogue-constrained), barcode/QR identification, rule-based substitutes, expiry alerts, seasonal reorder rules.
   - **MVP+1:** strip-photo search, refill reminders.
   - **Phase 2:** Rx pre-fill with confirmation, bill OCR, ML forecasts, ABDM linking.
   - **Phase 3:** interaction alerts with a licensed DB.
9. **Open questions for the lawyer and regulatory consultant:**
   - Is Rx-transcription AI or an interaction alert SaMD under the July 2026 MDSW guidance?
   - Does chemist-to-chemist near-expiry transfer need a wholesale licence?
   - What is the GSR 220(E) delivery status and when is the DTAB sub-committee due?
   - Are the H2 expansion dates confirmed?
   - What licence terms apply to DDInter, NRCeS and MIMS data?
10. **Field validation** in one village and one Tier-3 town (6–8 chemists, 10 patients/caregivers each):
    - test voice recognition of the 200 most-sold drug names in local accents;
    - test that the discreet mode is understood;
    - check how often chemists see H1 prescriptions;
    - test willingness to keep stock synced (the "in stock" promise depends on it).
