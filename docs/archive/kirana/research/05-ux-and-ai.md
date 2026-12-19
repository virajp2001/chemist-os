> Phase 0 Discovery, completed 2026-12-19. Produced by the research workflow; sources are cited inline. Claims marked (UNVERIFIED) need confirmation.

# MMS re-scope: UX and AI research report (Head of Design + AI Lead), Dec 2026

## 0. Context and source quality
- The searches covered 2021–2026 sources. Company-reported figures are marked as such. Anything I could not check against a primary source is marked **(UNVERIFIED)**.
- **Market size.** India had 958M active internet users in 2025, and about 548M of them are rural, which is more than half. That comes from the IAMAI–Kantar 2025 edition, published Jan 2026: https://www.businesstoday.in/amp/technology/news/story/indias-internet-user-base-tops-950-million-as-rural-growth-ai-drive-adoption-513353-2026-01-29
- **Language.** In the 2024 edition, 98% of users (870M) used the internet in Indic languages: https://www.businesstoday.in/technology/news/story/indias-internet-revolution-key-insights-from-kantar-and-iamai-report-461043-2025-01-16 (2025).
- **What this means.** Most of our village buyers and shopkeepers are rural users who prefer Indic languages. Vernacular is the default experience, not an add-on.
- **Devices.** Entry phones (under ₹15k) are under pressure from rising memory costs. IDC expects shipments to contract in 2026 (https://www.gsmarena.com/counterpoint_1_in_5_smartphones_shipped_in_india_in_2025_were_premium_models-news-71366.php, https://m.gsmarena.com/indian_smartphone_market_remains_flat_in_2025_signals_structural_changes-amp-71575.php, 2026). Village users will therefore keep using old, low-RAM phones longer. About 400M feature-phone users remain (https://www.angelone.in/news/share-market/indian-overseas-bank-to-roll-out-voice-based-upi-123pay-for-850-million-non-upi-users, Nov 2025).

---

## Part A: UX for first-time and low-literacy users

### A1. What the research says
- **Text does not work for first-time low-literacy users.**
  - Medhi et al. compared text, audio and graphical interfaces and found text-only interfaces unusable for this group (https://courses.cs.washington.edu/courses/cse490c/18au/readings/medhi-thies-2015.pdf; older work, but still the foundation).
  - The SARAL framework (IIIT-Delhi, CSCW 2021) sets out practical smartphone UI guidelines for low-literate users. It was checked with 20 practitioners: https://api.crossref.org/works/10.1145%2F3449210 (2021).
- **Icons must fit local culture.** Generic icons that are not culturally adapted caused usability failures, and illiterate users value audio support. Source: "Text is not the enemy" (https://vbn.aau.dk/ws/files/309756266/TextIsNotTheEnemy_NUI_Workshop.pdf).
  - Practical rule: always pair an icon with a short local-language label and an optional audio prompt. Never use an icon alone.
- **Voice works, but uptake is slow.**
  - A 2025 HCI+NLP paper on a voice-first welfare assistant found it improved access and trust for low-literate users, but adoption stayed low: https://preview.aclanthology.org/ingest-emnlp/2025.hcinlp-1.6.pdf (2025).
  - About 18 crore low-literate people struggle to read even their own language. Navana.ai says solutions for them must be "image-based, text-independent, voice-dependent": https://theprint.in/ground-reports/voice-based-banking-for-low-literate-indians/2610584 (2025, figure cited secondhand).
- **Translation is not enough.** ShareChat's team learned that many English words are not understood. They spent field time in Tier II–IV towns to match copy to how users think, and they designed around consumption habits rather than social graphs:
  - https://yourstory.com/2020/02/future-of-work-2020-regional-social-networks-bharat-sharechat (2020)
  - https://cases.iima.ac.in/index.php/sharechat-and-moj-building-india-s-social-media-company.html
  - One ShareChat PM claims localization cut language drop-off from 38% to 11% **(UNVERIFIED, self-reported)**.
- **Vernacular onboarding raises completion.** A blog citing a 2025 BCG report claims 2.6x higher onboarding completion among new-to-digital users: https://www.billcut.com/blogs/multilingual-onboarding-drop-offs-reduced **(UNVERIFIED, secondary)**.

### A2. Case studies
- **Meesho: voice shopping assistant (Vaani, Mar 2026).**
  - It is built because Tier-2+ users find text search and filters unintuitive. It handles Hindi and English, with 6 more languages in rollout.
  - It is tuned for basic phones and noisy places.
  - Company-reported results: 1.5M users in the first month and +22% conversion among adopters: https://cio.eletsonline.com/?p=75843, https://entrackr.com/snippets/meesho-launches-gen-ai-voice-shopping-assistant-vaani-11259155 (2026).
  - About 80% of Meesho users come from Tier-2 and smaller towns. Earlier, vernacular adoption grew 162% and voice search grew 40%: https://meesho.io/blog/from-gen-z-to-gen-ai-four-key-trends-that-powered-meeshos-growth-in-2024 (2024).
  - Lesson: let users find products by talking ("do kilo aata, Aashirvaad"), with follow-up questions to narrow it down, instead of filter panels.
- **PhonePe SmartSpeaker.**
  - It speaks payment confirmations aloud, with the amount, in up to 21 languages.
  - It reached 2M units within 6 months and later more than 4M. It validates about 75 crore transactions per month:
    - https://yourstory.com/2023/02/phonepe-deploys-20-lakh-smartspeakers-six-months (2023)
    - https://zeebiz.com/startups/news-phonepe-smartspeakers-hit-record-high-deployment-of-over-4-million-devices-253188
    - https://www.indiatvnews.com/technology/news/phonepe-speaker-now-smarter-with-4g-long-battery-and-multilingual-support-all-you-need-to-know-real-time-upi-alerts-2025-05-12-989899 (2025)
  - Lesson: a busy shopkeeper does not look at the screen. New orders and payments should be **announced by voice**.
- **Google Pay (Tez).**
  - It auto-detects Hindi or English, offers Hinglish (about 350M speakers), and lets users fill payment details by voice.
  - It had more than 10M merchants by 2021, and "My Shop" gave them quick storefronts: https://techcrunch.com/2021/11/17/google-pay-to-add-hinglish-support-in-india-enable-merchants-to-create-digital-storefronts/ (2021).
  - It linked ratings to Maps listings so small merchants could be discovered and trusted: https://archive.factordaily.com/digital-wallets-india-google-tez-paytm-competition/
  - Lesson: support Hinglish, input by voice, and build trust with Maps-style local ratings.
- **Kutumb.**
  - It is a community app (May 2020) used mainly by Tier-2 and Tier-3 users. It started from problems in small towns, found through field engagement: https://seedtoscale.com/blog/how-kutumb-is-shaping-new-standards-of-community-engagement-across-bharat, https://wellfound.com/company/kutumb
  - I found no published teardown of its onboarding (gap).
  - Lesson: communities form around existing local groups (caste, town, trade). The equivalent for us is a "village/mohalla" grouping of shops and buyers.
- **ONDC Saarthi (with Bhashini).**
  - It is a reference buyer app, voice-first and multilingual. It launched with 5 languages (Hindi, English, Marathi, Bangla, Tamil) and plans to reach 22: https://cxotoday.com/media-coverage/ondc-introduces-saarthi-a-multilingual-reference-application-powered-by-bhashini-with-voice-first-approach/ (2024).
  - This is the government-backed pattern we should stay compatible with.

### A3. Assisted onboarding of shopkeepers
- **Gap in the market.** Redseer estimates 3 of 4 kiranas have no exposure to tech platforms: https://inc42.com/features/the-battle-for-indias-kirana-stores-has-begun/ (2024–25). Self-serve signup alone will not reach them.
- **Field agents are standard practice.** Fintechs use offline agents with light vernacular apps and QR devices: https://www.billcut.com/blogs/fintech-merchant-onboarding/ (weak vendor source). PhonePe built its merchant base the same way, claiming 25M merchants by 2021: https://business-standard.com/article/companies/walmart-owned-phonepe-digitises-25-mn-merchants-kirana-stores-across-india-121121300488_1.html
- **Government B2B push.** ONDC DigiDukaan targets digitising about 1.4 crore kiranas' procurement: https://www.tribuneindia.com/news/business/india-prepares-for-digidukaan-expansion-to-digitise-1-4-crore-kirana-stores/ (2025).
- **Shops already use WhatsApp for orders.** Grocers take orders and schedule delivery on WhatsApp: https://www.outlookbusiness.com/corporate/kiranas-embrace-tech-to-counter-quick-commerce-threat
- **Ledger apps came first.** Khatabook and OkCredit digitised the paper khata first and planned to add credit later: https://www.bloombergquint.com/business/kirana-tech-the-next-stop-in-indias-tech-journey
- **Takeaway: give the shopkeeper three ways in, which are:**
  - (a) A field-agent app: the agent onboards the shop in under 10 minutes, with GPS pin, shop photo, KYC-lite and a starter catalog.
  - (b) WhatsApp self-onboarding: send "Hi" and answer questions by voice note.
  - (c) An Android app or PWA for daily use.
  - Udhaar (khata) should be the hook that wins the shop over. Selling online comes second.

### A4. Accessibility and trust
- **Fake payment screenshots.** Shopkeepers are being defrauded with edited UPI screenshots (TOI cases in 2025, summarised at https://scamdekho.in/blog/fake-upi-payment-screenshot-scam-how-shopkeepers-are-getting-fooled).
  - UPI fraud totalled ₹805 crore across 10.64 lakh incidents in 8 months of FY26 **(UNVERIFIED, secondary citing a Lok Sabha reply)**.
  - Guidance: verify payments in your own records, never trust a screenshot: https://razorpay.com/learn/fake-payment-screenshot-scam/
  - Design rule: "Paid" is only shown from a server-confirmed PSP webhook and is announced by voice.
- **Feature-phone payments.** UPI 123PAY lets feature-phone users pay by IVR or missed call. Adoption is held back by technical problems (dual OTP on IVR), not lack of demand. The per-transaction limit was raised to ₹10,000 in Nov 2024:
  - https://3ieimpact.org/node/24711
  - https://business.phonepe.com/articles/what-are-ivr-payments-a-simple-guide-for-business-owners
  - Feature-phone buyers should be able to order via IVR or missed call and pay with 123PAY or COD.

---

## Part B: AI features for village shops and buyers

### Available building blocks (2025–26)
- **Bhashini (government).**
  - More than 20 NLP services, such as language detection, diarization and keyword spotting, across 36 text and 23 voice languages: https://pib.gov.in/PressReleasePage.aspx?PRID=2239132 (2025–26).
  - Described as free to connect to **(UNVERIFIED: terms and SLA not checked)**.
  - The VoicERA open-source voice stack was released in 2026: https://analyticsindiamag.com/ai-news/bhashini-unveils-voicera-open-source-multilingual-voice-ai-stack
- **AI4Bharat (open source).**
  - IndicConformer 600M speech recognition covers all 22 scheduled languages, MIT license: https://huggingface.co/ai4bharat/indic-conformer-600m-multilingual
  - IndicTrans2 translation covers 22 languages, with MIT-licensed checkpoints: https://github.com/AI4Bharat/IndicTrans2
  - These can be self-hosted, so voice data stays in India.
- **Sarvam Saarika (commercial speech recognition).**
  - About ₹30 per audio hour, or ₹45 per hour with diarization: https://smallest.ai/blog/sarvam-ai-speech-to-text-pricing (2026, third-party **(UNVERIFIED)** against Sarvam's own rate card).
  - At that rate a 15-second voice order costs about ₹0.13.
- **Multimodal LLM.**
  - Gemini 2.5 Flash costs about $0.30 per 1M input tokens and $2.50 per 1M output tokens: https://openrouter.ai/blog/gemini-25-flash-api-pricing-quickstart-provider-comparison (2025).
  - One photo plus a short JSON reply works out to well under ₹0.5 per call. That is my estimate from token pricing **(UNVERIFIED per-image token count)**.
- **WhatsApp Cloud API, India (per-message pricing since 1 Jul 2025).**
  - Utility messages cost about ₹0.115 and marketing messages about ₹0.86 each. Service replies within 24 hours are free (**changes from Oct 2026 UNVERIFIED**).
  - Sources: https://www.interakt.shop/whatsapp-business-api/whatsapp-business-api-pricing/, https://montymobile.com/blogs/whatsapp-business-api-pricing-in-india-inr-rates-gst-and-the-2026-currency-migration-deadline (2025–26).
  - The INR-billing migration deadline of 31 Dec 2026 is **(UNVERIFIED)**.

### Feature matrix
Cost is per unit, rough. Privacy rating is L/M/H.

| # | Feature | Value | Feasible now? | Rough cost | Privacy risk | Build when |
|---|---|---|---|---|---|---|
| 1 | **Voice search and voice ordering (buyer)** in Hindi + 2–3 regional languages, with an LLM turning speech into a cart | Very high. Meesho reports +22% conversion with voice (company-reported) | Yes. IndicConformer, Bhashini or Saarika, then an LLM for the cart | ₹0.1–0.3 per order; self-hosted is close to ₹0 per call | M (voice is personal data) | **MVP (limited)**: Hindi + 1 regional language, push-to-talk, and the cart is always confirmed on screen and by audio |
| 2 | **Voice/audio readout (TTS)** of orders, payments and udhaar balance, like SmartSpeaker | High, plus accessibility and trust | Yes (Bhashini/AI4Bharat TTS, cached phrases) | Close to ₹0 when pre-recorded and cached | L | **MVP** |
| 3 | **Catalog from photo or barcode**: shopkeeper snaps the shelf or pack; we detect name, brand, size and MRP, then match a master SKU catalog | Very high. Catalog creation is the biggest barrier to selling online. Amazon pre-fills up to 70% of a listing from one image (https://yourstory.com/2026/06/amazon-india-unveils-new-ai-powered-seller-tools, 2026) | Yes. Barcode lookup against our own FMCG master catalog first, then a vision LLM as fallback | Under ₹0.5 per photo; barcode is about ₹0 | L (product data only) | **MVP**. The master catalog (top 5–10k FMCG SKUs with images) is the real asset |
| 4 | **OCR of wholesale/distributor bills** into automatic stock-in | High. Removes data entry | Medium. Handwritten and regional bills are hard. Needs a confirm screen | About ₹0.5–2 per bill (multi-page) | M (supplier prices are business-confidential) | **Phase 2**, after the stock module is stable |
| 5 | **Demand forecasting and smart reorder** ("Parle-G will run out in 3 days, order 2 cartons") | High for stock-outs. SnapBizz already offers kirana demand forecasting (https://analyticsindiamag.com/deep-tech/how-bangalore-based-snapbizz-is-helping-kirana-stores-to-turn-smart) | Simple rules (moving average, festival calendar) work now. ML needs 3–6 months of sales history per shop | About ₹0 (batch job) | L | **Phase 2** with rules; **Phase 3** with ML across shops. Can later link to ONDC DigiDukaan B2B ordering |
| 6 | **Udhaar credit-risk hints**: private signals to the shopkeeper such as "customer is 45 days overdue, usually pays after the 10th" | Medium-high. Udhaar is common and losses hurt | Yes, as rules on the shop's own ledger | About ₹0 | **H**: financial profiling. Scores must **not** be shared across shops. Any lending partnership falls under the RBI Digital Lending Directions 2025 (https://www.rbi.org.in/Scripts/FS_Notification.aspx?Id=12848, May 2025) | **Phase 2**, shop-private only. Cross-shop scoring or lender tie-ups come **later**, after legal review |
| 7 | **WhatsApp chatbot ordering**: buyer sends a voice note or text to the shop's number; bot builds the cart; shopkeeper accepts with one tap | Very high. This is where buyers and shops already are | Yes (Cloud API + speech recognition + LLM) | Inbound service messages free; order-status utility about ₹0.115 each; promotions about ₹0.86 each | M | **MVP for order intake + status**. Marketing broadcasts come later, and only with opt-in |
| 8 | **Recommendations** ("frequently bought together", reorder last basket, nearby shops with stock) | Medium-high for basket size | Last-basket reorder is trivial. Collaborative filtering needs scale | About ₹0 | L–M | **MVP: "Reorder last basket"**; ML recommendations **Phase 3** |
| 9 | **Fraud detection**: fake payment proof, fake orders or COD abuse, fake shops, review spam | High for trust | Server-confirmed payments are the key control, not AI. Anomaly rules come later | About ₹0 | M | **MVP: never trust screenshots, only PSP webhooks**; ML anomaly detection **Phase 3** |
| 10 | **AI shop assistant/insights** ("aaj kitni bikri hui?" answered by voice) | Medium | Yes (LLM over the shop's own data) | ₹0.1–0.5 per query | M | **Later (Phase 3)** |

### Privacy and compliance notes
- **DPDP Rules 2025 (notified 13–14 Nov 2025).** Consent-manager rules apply from Nov 2026. Most obligations (consent, notice, breach reporting, erasure) apply from **13 May 2027**:
  - https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months
  - https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/
  - Our launch window falls in this transition, so we build consent and erasure flows now.
- **Voice recordings and udhaar ledgers are the riskiest data we hold.** Keep them short-lived and in India; self-hosted AI4Bharat models make this easier.
- **Udhaar is the shopkeeper's own record, not lending.** If we add financing partners, the RBI 2025 Directions require minimal data, CIC reporting, and lender accountability for its service providers (see the RBI link above and https://www.mondaq.com/india/fin-tech/1636908/digital-lending-directions-2025).

---

## Implications for our product
- **Design for the voice-first village user, then scale up to Tier 1/2.** Language choice on the first screen (no English default). Hindi, Hinglish and English plus 2–3 regional languages at launch, using an i18n architecture built for 22.
- **No text-only screens.** Every action is icon + local label + optional audio, with locally tested icons. Tap targets of at least 48dp, one main action per screen, and numbers shown big.
- **Two shopkeeper modes.** "Dukaan" (billing, udhaar, stock) is the hook, and "Online bikri" (orders) is the upsell. Udhaar is the first module to get daily use.
- **Three onboarding channels from day one:**
  - field-agent app (GPS pin, photo, KYC-lite, starter catalog in under 10 minutes);
  - WhatsApp self-onboarding;
  - PWA/Android app.
  - Agent-assisted onboarding is a core module with agent IDs, incentives and audit trails.
- **Low-end, poor-network first.** Lightweight PWA or Android app, offline-first billing and udhaar with background sync, compressed images, SMS/IVR fallback, and a performance budget tested on 2–3GB RAM phones.
- **Voice announcements everywhere,** SmartSpeaker style: "Naya order aaya ₹240", "₹500 payment mila". Payment status comes only from server-confirmed PSP webhooks. The UI never accepts screenshots as proof.
- **Hyperlocal discovery by location.** Nearest open shops with stock, distance, delivery or pickup, and local ratings (Maps-style trust). Group shops by village/mohalla.
- **A master product catalog (FMCG + medicines) is a platform asset.** Barcode scan and photo-to-SKU matching let a shopkeeper go live with 100+ items in minutes. This is an MVP AI feature.
- **WhatsApp is a first-class channel.** Order intake bot, order-status messages (utility pricing), and the store link as a WhatsApp catalog. Marketing messages only with opt-in, because of the cost.
- **MVP AI scope:**
  - voice search and order (Hindi + 1 regional language);
  - TTS announcements;
  - catalog from barcode/photo;
  - WhatsApp order bot;
  - "reorder last basket".
- **Phase 2 AI:** bill OCR into stock-in, rule-based smart reorder, shop-private udhaar risk hints.
- **Phase 3 AI:** ML forecasting, recommendations, fraud anomaly models, voice business-insights assistant, lender tie-ups (only after RBI/DPDP legal review).
- **AI provider abstraction layer.** One AI gateway in the backend with pluggable providers (AI4Bharat self-hosted, Bhashini, Sarvam, Gemini-class LLMs). It handles per-feature cost metering, caching and fallbacks, so we can switch providers on price or quality without changing modules.
- **Privacy by design now** for DPDP enforcement in May 2027:
  - consent records per purpose;
  - data minimisation;
  - voice clips deleted after transcription by default;
  - India data residency;
  - per-shop data isolation (udhaar never shared across shops);
  - erasure and export endpoints.
- **Feature-phone buyers are not excluded.** IVR or missed-call ordering and UPI 123PAY/COD are on the Phase 2–3 roadmap. Keep the order API channel-agnostic so IVR, WhatsApp, app and ONDC (Saarthi/Bhashini-compatible) all use the same order service.
- **Research operations.** Before each module's UI is frozen, test it in the field (5–8 shopkeepers + 5–8 buyers in one village and one Tier-3 town). Track language drop-off, time-to-first-bill and voice-order success rate as KPIs.
