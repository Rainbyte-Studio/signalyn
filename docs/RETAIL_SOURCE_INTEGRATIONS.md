# Authorized retail source integration assessment

## Verified baseline and scope

Phase 6 starts from merged PR #22, commit
ac2ba4c6500a699da69c4310ab560a13facb8197. Its tree matches the tested candidate
51fd7cd7e4d7593a770c2f89a96a69b92dfdf83f. The five PR workflows passed.
This assessment uses source review, search-indexed retailer documentation,
vendor documentation, local fixtures and the disposable emulator. It does not
establish current connectivity or permission for automated access.

## Existing adapter audit

| Retailer | Code present and exercised | Unsupported or unverified |
| --- | --- | --- |
| Public | Direct offer HTML, JSON-LD, category extraction, and Angular listing plus stock enrichment. Mocked dynamic price, pagination and denial were verified. JSON-LD accepts text GTIN variants and MPN. Phase 6.1 restores the owner-approved AUDIO URL and preserves saved URLs. | Client-side state routes are implementation details. No authorized tenant, read entitlement, contractual usage terms, guaranteed stock or seller fields, production accessibility or rate limit was verified. |
| Kotsovolos | Direct HTML including metadata and JSON-LD, category extraction, Next.js listing metadata and catalog payload parsing. JSON-LD accepts text GTIN variants and MPN. Mocked dynamic prices, pagination and unknown-stock semantics were verified. Existing defaults preserve four categories. | Observed client-side payloads are not documented partner APIs. Authorization, alternate schema support, production endpoints, and seller or VAT coverage remain unknown. |
| Plaisio | Direct-offer JSON-LD/HTML, structured Pricelog discovery for smartphones, wearables, audio and tablets, and the existing bounded targeted refresh. Phase 5 tests cover origin restrictions, redirect rejection, leases, and transactional observation commits. | A browser-only category or a format outside recognized static listings requires a separately approved implementation. No authorized feed or provider account is available. |

The historical HTTP 403 outcomes remain historical evidence. Phase 6 does not
convert them into current retailer health claims. Public and Kotsovolos
dynamic 401, 403 and 429 outcomes now stop the crawler rather than falling
through to browser extraction. Public stock-enrichment denial or backoff
also stops that path. Missing stock evidence in heuristic cards and dynamic
payloads is unknown. The existing availability boolean remains false for
unknown web stock, paired with the explicit UNKNOWN stock status.

The owner-approved Public AUDIO default is https://www.public.gr/cat/aksesoyar/tablet/bluetooth. Phase 6 briefly proposed the indexed headphones URL. The owner superseded that decision. Reachability and listing suitability are UNKNOWN.

## Historical provider research

The current scope is the existing Web Scraping Engine for Public, Kotsovolos and Plaisio. Skroutz, BestPrice, DataWeave, new APIs and merchant feeds are deferred. Price extraction has no Gemini or other LLM dependency.

| Option | Public evidence and direction | Requirements, gaps and recommendation |
| --- | --- | --- |
| Public Marketplace | Public documents seller onboarding, and its terms distinguish third-party sellers. Mirakl publishes seller-specific APIs. | Confirm the Public tenant, account, approved authentication and precise read entitlement with written permission before implementation. Seller-side integration does not establish competitor-data access. Ask for an authorized retailer or merchant feed if the intended use is price intelligence. Verify EUR/VAT, seller identity, GTIN/MPN, stock, update latency and quotas from a permitted sample. Medium complexity after access. [Official onboarding](https://www.youtube.com/watch?v=jmjiQGcpet8) · [Public terms](https://media.public.gr/oroi/2025/perithorio-allagon.pdf) · [Mirakl](https://developer.mirakl.com/content/product/mmp) |
| Kotsovolos | K2B describes a business purchasing portal and personalized pricing. AdPoints markets retailer data and insights. | Establish a written retail price export or data agreement. K2B pricing, tax exemptions and personalized offers are not comparable consumer observations by default. Feed format, seller and product identifiers, stock, freshness, geographic scope and quotas are unknown. Medium to high complexity. [K2B announcement](https://corporate.kotsovolos.gr/2026/08/07/kotsovolos-enischyei-to-k2b-me-neo-b2b-portal-kai-olokliromenes-lyseis-gia-epicheiriseis/) · [AdPoints](https://adpoints.gr/data-insights/) |
| Plaisio | Its official sustainability report describes retail and B2B online channels in Greece and operations in Bulgaria. | Seek a Greek consumer-price export with written downstream use rights and sample fields. No suitable public read API, credential contract, refresh SLA, rate limit, or VAT and seller field guarantees were established. Preserve targeted refresh but leave live access unverified. Medium complexity after access. [Plaisio report](https://csr.plaisio.gr/assets/pdfs/Sustainability_Report_2024.pdf) |
| Skroutz | Official XML specification describes merchant-to-platform feed data, EUR price including VAT, availability, variation identifiers and quantities. Products API uses a merchant bearer token and updates inventory in batches of up to 500 items. | Merchant-owned feed data can be considered with the merchant's permission. The inventory API is a write interface and should not be used for acquisition. Competitor read rights, regional entitlement and observation latency require separate evidence. Low to medium complexity for a permitted merchant file. [XML feed](https://developer.skroutz.gr/products/xml_feed/) · [Products API](https://developer.skroutz.gr/products/api/) |
| BestPrice | Official documentation describes mapping merchant-submitted XML or CSV using EAN, MPN, title and manufacturer. | Obtain a merchant-approved feed sample or separately licensed read service. Public competitor read rights, seller IDs in an export, exact VAT and stock semantics, delivery cadence and quotas were not confirmed. Low to medium complexity after schema access. [BestPrice mapping](https://www.bestprice.gr/faq/3582/pos-ginetai-i-antistoichisi-ton-proionton.html) · [Merchant shipping configuration](https://www.bestprice.gr/faq/2637/pos-mporo-na-oriso-to-kostos-apostolis-gia-ta-proionta-mou.html) |
| Direct merchant file | The documented Skroutz and BestPrice submission schemas show examples of merchant-owned product feeds. | Prefer a narrowly scoped merchant-authorized export that explicitly permits internal price analysis and retention. Request stable seller and SKU, GTIN/MPN, variant, condition, country, timestamp, EUR price, VAT and availability. File, auth, cadence and rate limit depend on the merchant agreement. Low complexity once a sample and permission exist. |
| Licensed provider | DataWeave publicly markets competitive pricing and assortment analytics. | Validate precise Greek retailer and category coverage, historical retention and export rights, SKU and seller granularity, VAT, stock, freshness SLA, API/export credentials, and contractual limits before purchase or implementation. Do not convert a market aggregate into an individual price observation. Medium complexity after entitlement and delivery specification. [DataWeave product](https://dataweave.com/) · [Pricing datasheet](https://dataweave.com/downloads/dataweave-datasheet-pricing-intelligence-aag-2021.pdf) |

## Safe implementation and next verification

The existing provider contract now includes a transport-independent preview
normalizer for mapped JSON API and feed payloads. It accepts web, official API,
merchant feed and licensed-provider source kinds and separates disabled,
approval required, denied, rate limited, upstream error, malformed, unsupported,
empty and preview outcomes. Preview preserves raw identifiers, validates GTIN,
normalizes MPN only with a manufacturer, isolates marketplace seller identity,
and records explicitly supplied EUR price, VAT, variant, availability and times.
Missing evidence stays unknown. A preview is never a live observation and has
no persistence timestamp. The production persistence path remains unchanged.

No vendor wire schema or endpoint was added. XML/CSV conversion needs an
authorized sample and mapping. No provider is activated or registered for
collection. The durable worker continues using bounded static extraction and
existing leases, pagination and observation fences. Dynamic and browser
execution inside it needs an agreement covering the source, a safely
cancellable request budget, hard resource limits, and fixture-backed
pagination and failure contracts. Preserve terminal access denial and use
neither alternate transport nor enrichment after a refusal.

For a separately authorized production pilot, first establish documented
rights and an attributable sample. Verify retailer, seller, SKU and VAT
semantics offline, then select a small disabled-by-default scope and obtain
explicit activation approval. Measure freshness, access failures, checkpoint
recovery and observation integrity without treating missing rows as stability.
Keep scheduler activation separate from a code deployment. Preserve the
Phase 3 coordinated backend and Rules rollout, 15-minute strategic cache and
shared revision with five attempts. Phase 7 remains unstarted.

## Phase 6.1 worker compatibility and external limits

The fenced worker parses a single bounded category response or offer slice using the existing crawler. It accepts HTML and JSON under the same request deadline and caps the response body at 4 MiB. Public Angular product payloads and embedded Kotsovolos Next.js listings can be parsed from the response already in hand. Shell pages that require secondary state requests still need a supported standalone extraction path. The worker does not perform those requests or start a browser. Plaisio retains Pricelog discovery and the targeted transaction path. No production access is verified.

The standalone crawler stops on an HTTP 429 before advancing to another category page. A durable checkpoint with a consumed offset cannot complete against a newly empty listing. It fails schema validation so the remaining offers are not treated as collected. Existing listing fingerprints, fences, and daily observation writes retain their original authority.

## Proposed Phase 6.2 connectivity checks

Obtain separate authorization for scripted read access, permitted scope, retention and request limits for each retailer. Record the actual enabled category URL from the approved configuration before any request. Use the existing crawler and direct-offer adapters.

| Retailer | Initial category scope | Expected formats |
| --- | --- | --- |
| Public | Owner-approved AUDIO at https://www.public.gr/cat/aksesoyar/tablet/bluetooth | Structured or HTML listing, Angular state where explicitly authorized |
| Kotsovolos | Saved AUDIO override or the configured default in the source registry | Structured or HTML listing, embedded Next.js catalog data |
| Plaisio | One saved enabled category from its source configuration | Structured HTML or authorized Pricelog response |

Budget one category request per authorized retailer, with one optional same-origin product request after an eligible response. Use a 12-second request deadline and one request at a time. Keep redirects disabled for diagnostics. Stop on 401 or 403. Record 429 and Retry-After and end that run. Record schema mismatches, timeouts and explicit empty listings separately. A usable listing must supply an attributable source URL, retailer SKU, title and positive EUR price. Record identifiers and stock only where present. Retain only redacted timing, status, schema, field presence and aggregate counts for the approved retention period. No product or price writes are part of this proposed check.

## Proposed Phase 6.3 limited collection pilot

Use the first retailer with documented permission and successful Phase 6.2 checks. Obtain separate approval for collection and data writes. Limit the pilot to one enabled category, at most two requests and five observations, using existing durable checkpoints and Phase 4 persistence. Stop at the earlier limit and report any outstanding scope. Verify retailer, seller where required, SKU, URL, source provenance and Athens reporting day. Send ambiguous matches to the existing review queue. Read back committed observations and their run metadata from a fresh process. Compare durable counts, freshness and measured coverage against the bounded scope. Cancel using the existing job controls. Preserve prior history and retain committed pilot records with pilot provenance under the approved retention policy.

## Phase 6.2 connectivity assessment, 2026-11-30

PR #23 merged at `bce12e221971e4e38989fad3a8370a2ed7591bd7`. Its source tree
matches tested candidate `ade3a8aaf0b4619ffa5a723e1f92598bf81dd4c7`.
All five candidate workflows passed, including Linux archive, image and
network-disabled startup verification. The five workflows are configured for
pull request events. No separate post-merge run was observed.

| Retailer | Authorization outcome | Evidence |
| --- | --- | --- |
| Public | AUTHORIZATION_REQUIRED | Indexed store terms condition use of site content on prior written consent. No applicable consent was available. [Public terms](https://www.public.gr/page/oroi-xrisis) |
| Kotsovolos | UNKNOWN | Indexed store terms describe site use. The reviewed material and repository records did not establish permission for automated diagnostics. [Kotsovolos terms](https://www.kotsovolos.gr/pages/oroi-xrhshs) |
| Plaisio | UNKNOWN | Indexed store terms describe browsing and use. No permission evidence specific to the proposed automated category or Pricelog request was available. [Plaisio terms](https://www.plaisio.gr/help/generalinformation/legalframework/termsofuse/general-terms) |

No live category, product, dynamic or browser diagnostic was executed. No HTTP
status, media type, body size, timing, extracted fields or live compatibility
was observed. Prior access denials are historical. Current production
overrides were outside the inspection. The Public AUDIO source default still
uses the owner-approved URL, and manual overrides remain protected in source.

The existing settings probe is unsuitable for this read-only diagnostic.
`testRetailSourceConnection` in `retailSourceService.ts` follows redirects,
clears its timer before reading the complete response, truncates text after
buffering, allows secondary requests, and calls `applyDiagnosticToSource` to
persist the result. `CrawlerDriver.fetchWithStatic` provides bounded reads
in the worker, but its 401/403 message infers an edge or authorization cause
from insufficient evidence.

Proposed follow-up after permission and explicit approval: use the existing
bounded fetch and parser primitives in a read-only diagnostic mode. Reject
redirects, share one 12-second deadline and one request budget, and retain only
allowlisted measurements and field-presence flags. Report 401/403 as HTTP
access refusal and identify an intermediary only with attributable evidence.
Add mocked regression cases for no writes, redirect rejection, streaming size
and deadline, no secondary request after denial or rate limiting, and absence
of vendor attribution without supporting headers.

Phase 6.3 remains blocked for all three retailers pending permission,
explicit diagnostic approval, and successful permitted evidence. Pilot
collection and any production writes require separate approval.

## Phase 6.2.1 read-only connection test

The new administrator-only route is `POST /api/retail/sources/:id/read-only-test`.
It selects one enabled saved category URL. The optional request field is
`category`. The route never accepts a URL or permission assertion from the
client. It has no writer lease or Firestore write path. The separate legacy
operational probe remains available and continues updating source status.

The read-only mode is disabled for network use by default. The server-only
`RETAIL_READ_ONLY_DIAGNOSTIC_APPROVALS` setting is a JSON array with retailer
ID, exact saved URL, evidence ID and expiration fields named `retailerId`,
`url`, `evidenceId` and `expiresAt`. Provision entries only after the operator
has documented both retailer permission and separate diagnostic approval.
No entries were provisioned for Phase 6.2.1. The exact URL and HTTPS origin
must both match, and query parameters are excluded from response evidence.

The test sends one request using the existing static driver and category parser.
Redirects are rejected and no fallback is attempted. Cancellation or the
12-second deadline interrupts the body read. The body is streamed with a 4 MiB
cap. HTTP denial and rate limiting stop immediately. Retry-After is returned
and enforced in the current process, with no persisted or cross-instance
backoff claim. HTTP status, schema, and field detection remain independent.
The route returns redacted metadata and counts, with no raw remote headers,
products, prices or body content. The test never establishes freshness or
creates a committed observation.

Phase 6.2 permission outcomes remain unchanged. Phase 6.3 remains blocked
for Public, Kotsovolos and Plaisio.
