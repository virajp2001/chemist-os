> Phase 0 Discovery, completed 2026-12-19. Produced by the research workflow; sources are cited inline. Claims marked (UNVERIFIED) need confirmation.

# Technology research: hyperlocal village-shop commerce platform (India), Dec 2026

**Author:** Principal Engineer (Research)
**Scope:** geo-search, maps, client platform, performance, multi-tenancy, search, payments, messaging, ONDC, push, hosting and data residency, and infra cost.
**Sources:** Web sources from 2024–2026 are cited inline. Anything marked (UNVERIFIED) could not be confirmed from a primary or reliable source. Anything marked (ESTIMATE) is my own calculation.

---

## 1. User and device reality (this drives everything else)

- **Internet users are mostly rural and use Indian languages.**
  - India had about **958M active internet users in 2025**. **57% were rural (about 548M)** (IAMAI–Kantar 2025 edition, reported Jan 2026: https://www.businesstoday.in/technology/news/story/indias-internet-user-base-tops-950-million-as-rural-growth-ai-drive-adoption-513353-2026-01-29).
  - In 2024, **98% of internet users (about 870M)** accessed content in Indian languages (IAMAI–Kantar 2024: https://www.businesstoday.in/technology/news/story/indias-internet-revolution-key-insights-from-kantar-and-iamai-report-461043-2025-01-16).
- **Many people still have no internet-capable device.** About **423M people** have none, and rural people and women are less likely to own one (GSMA, 2025: https://www.gsma.com/solutions-and-impact/connectivity-for-good/mobile-for-development/country/india/how-jio-is-improving-handset-affordability-and-access-for-the-underserved-in-india/). For us this means:
  - Some customers will order by **phone call or WhatsApp**, not through an app.
  - The shopkeeper must be able to enter orders on the customer's behalf.
- **Budget phones are getting worse, not better.**
  - India shipped **152M smartphones in 2025, about flat year on year**, and the affordable Android segment is shrinking (IDC, Feb 2026: https://m.gsmarena.com/indian_smartphone_market_remains_flat_in_2025_signals_structural_changes-amp-71575.php).
  - Rising memory prices are pushing low-end configurations back to **4GB RAM / 64GB storage** (https://www.business-standard.com/technology/tech-news/india-smartphone-market-2025-5g-demand-cmr-report-126020900233_1.html).
  - Storage is scarce, so a large app install is a real barrier.

## 2. Performance budgets

- **Alex Russell's 2024 baseline.** For a page to load in **3 s at the 75th-percentile device and network**, the whole budget is about **730 KiB**, with no more than **about 365 KiB of compressed JavaScript** (https://infrequently.org/2024 series, summarised at https://www.infrequently.org/page/2/). His earlier 2017 model assumed a 400 Kbps link with 400 ms round trips and allowed only **130–170 KB** on the critical path (https://infrequently.org/2017/10/can-you-afford-it-real-world-web-performance-budgets).
- **Proposed budgets for village users** (tighter than the P75 baseline, because rural connections are weaker):

| Item | Budget |
|---|---|
| Initial JavaScript per route | ≤170 KB gzipped |
| Total first load | ≤500 KB |
| Time to Interactive on a 4GB-RAM phone over "slow 4G" (≈400 Kbps, 400 ms RTT) | ≤5 s |
| Product images (WebP/AVIF, thumbnail size) | ≤30 KB each |
| Typical API response | ≤20 KB |

  These figures are our engineering targets, derived from Russell (ESTIMATE). Every pull request should be checked against them with Lighthouse CI on a throttled profile.

## 3. PWA or native Android?

- **No reliable 2025 benchmark exists.** I found no trustworthy India-specific data on cold start or app size across PWA, React Native and Flutter. The startup-time tables circulating online have no stated method, so I did not use them (https://dev.to/sajan_kumarsingh_b556129/cross-platform-mobile-development-react-native-vs-flutter-vs-progressive-web-apps-in-2025-50am). The decision should come from our own measurements on a ₹7–9k Android phone.
- **Recommendation: split by user type.**
  - **Customer app: PWA first.** It needs no install, takes almost no storage, can be shared as a link on WhatsApp, and our existing Next.js code is reusable. A Trusted Web Activity (TWA) wrapper can then put the same app on the Play Store.
  - **Shopkeeper app: offline-first.** It needs IndexedDB plus a background sync queue for billing and udhaar (customer credit), because a shop counter cannot stop selling when the network drops.
  - **When to go native.** Add a thin Kotlin or React Native shell only if field tests show we need any of these:
    - Bluetooth thermal-printer support. Web Bluetooth support on Android is patchy (UNVERIFIED for our printer models).
    - Reading payment SMS.
    - More reliable push notifications (see section 10).

## 4. Hyperlocal geo-search

- **Primary approach: PostGIS.**
  - Store each shop's location as a `geography(Point,4326)` column with a GiST index.
  - Use `ST_DWithin(shop.loc, :user, :radius_m)` to filter shops within range.
  - Order results with the KNN operator `<->` to get "nearest first".
  - Published tests show a **19–24× speedup** from spatial indexing for store-proximity queries (PeerJ CS, 2025: https://peerj.com/articles/cs-3220). The dataset was small, so treat this as a directional result.
- **H3 and geohash are secondary tools, not the primary index.**
  - Use them as a coarse prefilter, a cache key and an analytics grid.
  - Suggested resolution: **H3 res 7 for searches of about 5 km, res 10 for precise "nearest store" matching** (StarTree guidance: https://docs.startree.ai/corecapabilities/manage-data/indexes/geospatial-performance.md).
  - Cache "shops in this cell" in Redis, keyed by H3 cell.
- **Serviceability (which customers a shop can serve).**
  - Every shop gets a delivery radius by default.
  - A shop can optionally draw a polygon instead. Containment is then checked with PostGIS `ST_Covers`.
  - Default radius by area type (product decisions, not sourced):

| Area type | Default radius |
|---|---|
| Tier 1 city | 1–3 km |
| Tier 2/3 town | 3–5 km |
| Village | 5–15 km |

  - The radius should grow automatically when too few shops fall inside it.
  - I found no benchmark of PostGIS combined with H3 on delivery polygons, so we should benchmark this on seeded data with 100k shops.
- **Fit with the current code.**
  - Prisma does not model PostGIS types natively. Declare the column as `Unsupported("geography")` and write the geo queries in `$queryRaw`, inside a small repository module.
  - Fastify, Prisma and PostgreSQL can all stay.

## 5. Maps for India

| Provider | Free tier | Paid price | Notes |
|---|---|---|---|
| Google Maps Platform (India pricing) | **70,000 calls per Essentials SKU per month**. Replaced the US$200 monthly credit from 1 March 2025. | Per 1,000 calls: Dynamic Maps **$2.10**, Static Maps **$0.60**, Geocoding **$1.50**, Places Autocomplete **$0.85** (sessions unlimited), Place Details Essentials **$1.50**, Compute Routes / Route Matrix Essentials **$1.50**. Nearby Search is a Pro SKU: 35k free, then **$9.60** per 1,000. | Best data quality. https://developers.google.com/maps/billing-and-pricing/pricing-india ; https://developers.google.com/maps/billing-and-pricing/march-2025 . One Google table lists Dynamic Maps with a 700k free cap, which conflicts with the 70k above (UNVERIFIED which is current). |
| Ola Maps (Krutrim) | Official page shows a **100K-request free tier**. The 2024 launch promised 5M free calls per month and **3 years free for ONDC startups and SMBs**. | Tiered INR pricing, e.g. Geocoding ₹0.099 per request (100K–5M) and ₹0.025 per request (5M+). **Moves to prepaid credits from 1 Sep 2026.** | Pricing has changed several times, so we must not depend on it alone. https://maps.olakrutrim.com/pricing ; https://maps.olakrutrim.com/pricing/update-2026 ; https://businessworld.in/article/ola-maps-vs-google-maps-ola-krutrim-offers-3-year-free-ola-maps-to-startups-smbs-on-ondc-526548 |
| Mappls (MapmyIndia) | No public free tier found. | AWS Marketplace contract: **$220/month for 100k requests**. Otherwise sales-led. | Strong Indian address data, Hindi input and output, government acceptance. https://aws.amazon.com/marketplace/pp/prodview-m44tpbnb6ftai |
| OpenStreetMap | Data is free. | Self-hosted vector tiles cost only server and CDN time. | Coverage of village shops is probably sparse (UNVERIFIED). No good geocoder for rural Indian addresses. |

**Recommendation:**
- Shopkeepers drop a GPS pin once when registering, so we need no geocoding for shops.
- Distances are computed in PostGIS, so we need no routing or distance-matrix API calls.
- Customer-facing maps should be optional and lazy-loaded, using static map images by default.
- Put every map provider behind a `MapProvider` interface so we can switch between Google, Ola and Mappls by cost.

## 6. Multi-tenant SaaS on PostgreSQL

- **Model:** one shared database and schema, with a `shop_id` (tenant) column on every table that belongs to a shop.
- **Enforcement: PostgreSQL row-level security (RLS) as a second layer of defence.**
  - Enable RLS on each tenant table and add `FORCE ROW LEVEL SECURITY`.
  - The application connects with a non-owner database role.
  - The current tenant is set per transaction with `set_config('app.shop_id', $1, true)` inside a Prisma `$transaction`. The `true` flag scopes the value to that transaction, so it cannot leak between pooled connections.
  - PgBouncer in transaction mode drops session-level variables, so the tenant must be set inside the same transaction as the query.
  - Sources: https://www.prisma.io/docs/orm/contract-authoring/advanced-postgresql ; https://docs.aws.amazon.com/prescriptive-guidance/latest/saas-multitenant-managed-postgresql/rls.html .
  - Prisma's RLS client-extension example is "not production-ready", so we write our own wrapper (https://www.answeroverflow.com/m/1468652383277023252).
- **Customers are global, not per tenant.** A buyer can order from many shops, so the customer identity lives outside any one shop's data. Orders link a customer to a shop.
- **Scaling path:**
  1. Partition the large tables (orders, ledger entries) by time or hash.
  2. Use Citus, or shard by region, if we pass about 100k active shops (ESTIMATE).

## 7. Product search (Hindi, Hinglish, typos)

- **Neither Meilisearch nor Typesense handles transliteration well.**
  - Both offer typo tolerance by default. Meilisearch detects language automatically; Typesense needs a locale set on each field (https://www.meilisearch.com/docs/resources/comparisons/typesense.md ; https://typesense.org/typesense-vs-meilisearch/).
  - I found no evidence that either one maps romanized Hindi ("chini", "cheeni") to Devanagari ("चीनी").
- **Solution: transliterate when we index products.**
  - Use **AI4Bharat IndicXlit**, an MIT-licensed model of about 11M parameters covering 21 languages. It converts Roman script to native script and back, and can return several candidate spellings (https://pypi.org/project/ai4bharat-transliteration ; https://aikosh.indiaai.gov.in/home/models/details/indicxlit.html).
  - Store each product name in Devanagari, in Roman form, and with its English synonyms.
- **Phasing:**
  - **MVP:** PostgreSQL `pg_trgm` plus a master catalogue that is already transliterated. A shared catalogue of common kirana items also speeds up shop onboarding.
  - **Scale:** Typesense or Meilisearch, both of which also support geo filters, fed by a change-data-capture (CDC) stream. We should first run a relevance test on our own Hindi and Hinglish queries.
- **Voice search.** Voice is an important input method for users with low literacy. It belongs to the later AI phase (Bhashini or IndicASR, not researched here).

## 8. Payments

- **UPI basics:**
  - Normal UPI payments to merchants (P2M) have had **zero MDR (merchant discount rate) since 2020**.
  - Razorpay blog posts mention a **0.4% MDR on P2M transactions above ₹2,000 from 15 Oct 2026**, but another post on the same blog says MDR is still zero. (UNVERIFIED, so check RBI or NPCI directly.) https://razorpay.com/blog/upi-charges-explained-mdr-vs-platform-fees/
- **Payment-gateway fees on top of UPI:**
  - Razorpay's standard platform fee is **2% + GST**, unless negotiated. Instant settlement costs **from 0.20%**.
  - Split payments through Razorpay Route are custom-priced.
  - Source: https://razorpay.com/blog/razorpay-payment-gateway-pricing-explained/
- **Collect requests are being phased out.**
  - NPCI stopped **P2P collect from 1 Oct 2025** (https://www.businesstoday.in/personal-finance/banking/story/npci-to-tighten-upi-rules-peer-to-peer-collect-feature-to-end-in-october-489244-2025-08-13).
  - Cashfree says P2M collect is also being phased out, with **UPI Intent on mobile and QR on desktop** as the main methods. iOS is exempt for now (https://www.cashfree.com/docs/payments/manage/payment-methods/upi-collect).
  - **Do not build on "collect".**
- **UPI Lite:** **₹1,000 per transaction and ₹5,000 wallet balance** (NPCI circular, 27 Feb 2025: https://paytm.com/blog/payments/upi/rbi-increases-upi-lite-limits). Good for small kirana baskets, and handled by the customer's UPI app with no work on our side.
- **Marketplace split settlement options:**

| Provider | Product | Known terms |
|---|---|---|
| Razorpay | Route | Custom pricing |
| Cashfree | Easy Split | Settles vendors T+2, custom pricing (https://cashfree.com/docs/help/easy-split/faqs/faqs) |
| PhonePe PG | Split settlements | **1.99% limited-period offer** (https://business.phonepe.com/marketplace-payment-gateway) |

- **Design rule: never hold customer money ourselves.**
  - **Online orders:** take payment through an RBI-authorised payment aggregator's split product, so the shop's share settles straight to the shop and our commission is deducted.
  - **In-store and cash-on-delivery:** the shop's own static or dynamic UPI QR, paid directly into the shop's bank. This costs nothing and needs no payment-aggregator role from us. We only record the payment.

## 9. Messaging

- **WhatsApp Business Platform** has charged **per message since 1 Jul 2025**. Approximate India rates:

| Message type | Rate |
|---|---|
| Marketing | about **₹0.86** (raised from ₹0.78 in 2026) |
| Utility | about **₹0.115** |
| Authentication | about **₹0.115** |
| Replies within the 24-hour service window | free since Nov 2024 |

  - All rates exclude 18% GST.
  - One report says service messages start being charged from 1 Oct 2026 (UNVERIFIED).
  - Sources: https://developers.facebook.com/docs/whatsapp/pricing ; https://myoperator.com/blog/whatsapp-business-api-pricing-india-2026 . Check Meta's INR rate card before finalising.
- **SMS:**
  - Every sender must register on DLT (TRAI's Distributed Ledger Technology registry). Entity ID and template ID must be sent with every message.
  - URLs and callback numbers had to be whitelisted from Oct 2024. Messages with non-whitelisted URLs are blocked by the carriers.
  - A Nov 2025 TRAI direction requires each variable in a template to be tagged by type (`#number#`, `#url#`) (https://trai.gov.in/sites/default/files/2025-11/Directions_18112025_0.PDF ; https://docs.webengage.com/docs/trai-sms-dlt-regulations-india).
  - Price is about **₹0.11–0.25 per SMS** (Fast2SMS official: https://fast2sms.com/pricing). Template approval takes 24–48 hours.
- **Cost warning:** messaging, not servers, is the largest per-shop running cost.
  - Example: 300 online orders × 3 utility WhatsApp messages = **about ₹104 per shop per month** (ESTIMATE).
  - Mitigations:
    - Use push or in-app notifications first.
    - Send WhatsApp only for order confirmed, ready and delivered.
    - Send OTPs over WhatsApp authentication messages or SMS, whichever is cheaper on the day.
    - Let customers start the conversation (a click-to-chat link) so replies fall inside the free service window.

## 10. Push notifications on low-end Android

- **Firebase Cloud Messaging (FCM) is unreliable on budget phones.**
  - Firebase says notifications can be **batched or delayed by Doze** (Android's battery saver), and that overusing "high priority" delays urgent messages (https://firebase.blog/posts/2025/04/fcm-on-android).
  - Xiaomi, Vivo and Oppo add extra battery restrictions. Oppo needs "auto start" turned on by the user (https://xckevin.github.io/en/blog/android-push-service-fcm-vendor-channels/ — single source, UNVERIFIED).
- **For new-order alerts to shopkeepers, use escalation:**
  1. FCM high-priority notification message (not data-only).
  2. If not acknowledged within N minutes, send WhatsApp utility template.
  3. If still not acknowledged, send SMS or an automated IVR call.
- Onboarding should walk the shopkeeper through the phone's battery-optimisation settings.

## 11. ONDC integration

- **How it works.** ONDC uses the **Beckn protocol**: buyer apps and seller apps (Seller Network Participants, SNPs) exchange asynchronous API calls (`search`, `select`, `init`, `confirm`, `status`, `cancel` and their `on_*` callbacks) through gateways (https://indiapost.org/understanding-ondc-indias-open-network-digital-commerce).
- **Three ways to join:**
  - Through an aggregator SNP.
  - Directly, with our own technology.
  - Directly, through a certified technology service provider (TSP) (https://eodb.nagaland.gov.in/wp-content/uploads/2025/03/ONDC-Procedure-Checklist-for-MSME-and-Small-traders.pdf).
- **Requirements for running our own seller node:**
  - An SSL-secured domain, which becomes our subscriber ID and URL.
  - Testing on **Pramaan**, ONDC's integration test bench (https://pramaan.ondc.org/).
  - Staging, then pre-production, then production certification.
  - ONDC publishes a reference seller-app SDK (https://github.com/ONDC-Official).
- **Effort:** about **3–6 engineer-months** for a retail (grocery) seller node with catalogue sync, order lifecycle, issue and grievance management (IGM), and reconciliation (ESTIMATE, UNVERIFIED).
- **Commission:** there is no single network rate. Published estimates range from **2–10%**, set by network policy and each seller app's own agreement (https://base.com/en-IN/blog/ondc-for-sellers/).
- **Recommendation:** make our domain model Beckn-compatible from day one (catalogue item, fulfilment and order states). Build the ONDC adapter after product-market fit, or launch through a certified TSP first.

## 12. Hosting and data residency

- **RBI rule:** payment-system data must be **stored only in India** (RBI directive, 6 Apr 2018).
- **DPDP Rules:** notified **13–14 Nov 2025**, rolled out over about 18 months, with the main obligations applying from about **May 2027**.
  - Cross-border transfers are allowed unless a country is blacklisted.
  - Sector rules (RBI) still override (https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html/ ; https://www.taxmann.com/post/blog/data-localisation-cross-border-transfer-dpdp).
- **Decision:** keep all personal and payment data in India.
  - **Primary region:** AWS ap-south-1 (Mumbai).
  - **Disaster recovery:** ap-south-2 (Hyderabad), or the equivalent GCP or Azure India regions.
  - Build consent records, data deletion and breach logging into the core system.
- **Cost:** Mumbai prices run about 30% above us-east-1. For example, RDS PostgreSQL db.t4g.medium costs **$0.084/hour in Mumbai vs $0.065/hour in N. Virginia** (https://sparecores.com/database/aws/db.t4g.medium ; https://cloudprice.net/aws/rds/instances/db.t4g.medium).

## 13. Rough infrastructure cost per shop (ESTIMATE)

| Item | 1k shops | 100k shops |
|---|---|---|
| PostgreSQL + PostGIS | Multi-AZ small instance, ~$120 | Large primary + 2 read replicas + partitioning, ~$2,500 |
| App/API containers (Fastify, Next.js) | ~$60 | ~$1,500 |
| Redis (cache, queues) | ~$25 | ~$500 |
| Search (pg_trgm, then Typesense) | $0–30 | ~$1,000 |
| Object storage + CDN (images) | ~$20 | ~$800 |
| Observability, backups, WAF | ~$60 | ~$1,200 |
| **Infra total / month** | **~$300** | **~$7,500** |
| **Infra per shop / month** | **~$0.30 (~₹25)** | **~$0.075 (~₹6)** |
| Messaging per active online shop | ₹30–120 (varies) | ₹30–120 (varies) |
| Maps | ~₹0 (free tiers) | low; pin-based design avoids per-request spend |
| Payment-gateway fees | passed through or folded into commission | same |

Main conclusion: **servers are cheap; messaging and payment-gateway fees decide unit economics.**

---

## Implications for our product

- **Keep the backend stack and extend it.** Fastify 5, Prisma 7, PostgreSQL and Vitest stay. Add PostGIS (`geography` column with a GiST index, `ST_DWithin` and KNN ordering, queried through raw SQL in a geo repository) and Redis with H3-cell caching.
- **Multi-tenant from day one.** Add `shop_id` to every shop table. Enforce RLS through `set_config(..., true)` inside each transaction, with a non-owner database role and `FORCE RLS`. Customer identity is global across shops.
- **Customer app as a PWA, shopkeeper app offline-first.** Reuse the Next.js code. The customer app is a PWA, with a TWA wrapper for the Play Store later. The shopkeeper app uses an IndexedDB outbox for billing, stock and udhaar. Go native only for printer or push gaps proven in field tests.
- **Enforce the performance budgets in CI.** At most 170 KB of initial JavaScript per route and at most 5 s to interactive on a 4GB phone over slow 4G. Use static map images by default and lazy-load interactive maps.
- **Make shop discovery radius-based and adaptive.** Defaults: Tier 1 at 1–3 km, Tier 2/3 at 3–5 km, villages at 5–15 km. Shops may optionally draw a polygon. The radius grows automatically when too few shops are found.
- **Capture shop locations as a GPS pin.** Do not geocode shops. Put Google, Ola and Mappls behind a `MapProvider` interface and stay within free tiers.
- **Build a shared master catalogue in Devanagari, Roman and English**, transliterated at index time with IndicXlit. Start search on `pg_trgm` and move to Typesense or Meilisearch once relevance tests pass.
- **Payments:**
  - UPI Intent and dynamic QR only, no collect requests.
  - Online orders go through a payment aggregator's split product (Razorpay Route, Cashfree Easy Split or PhonePe split). We never hold customer funds.
  - In-store payments go to the shop's own UPI QR directly.
  - Udhaar is a ledger with payment reminders.
- **Notifications through one routing service:** push first, then WhatsApp utility, then SMS or IVR for unacknowledged orders. Register DLT templates early. Track the cost of each message.
- **Use Beckn-compatible order and fulfilment states now.** Build the ONDC seller adapter (or go through a TSP) as a later module.
- **Host all data in India** (Mumbai primary, Hyderabad for disaster recovery). Build DPDP consent records, deletion and breach logging into the identity and audit modules.
- **Plan for assisted commerce.** The shopkeeper can create orders for phone-call and WhatsApp customers, and the interface must support voice and pictures for low-literacy users. This serves the roughly 423M people without an internet-capable device.
- **Price for unit economics.** Infra is about ₹6–25 per shop per month. Messaging and payment fees dominate, so the subscription or commission model must cover WhatsApp and payment-gateway costs, and those features need usage caps.
- **Confirm before launch:**
  - Meta's INR rate card and whether service messages become paid from Oct 2026.
  - The UPI MDR change from Oct 2026.
  - Ola Maps pricing after Sep 2026.
  - Mappls pricing.
  - An ONDC commission and TSP quote.
  - A PostGIS benchmark with 100k shops.
