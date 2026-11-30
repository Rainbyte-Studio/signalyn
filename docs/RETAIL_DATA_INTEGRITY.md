# Retail data integrity and canonical variants

## Identity and evidence

Retail variant IDs remain the keys used by retail offers, observations and Service Intelligence. Strategic product IDs remain in the Product Catalog. An administrator can associate a retained retail variant with a strategic model through the strategic-link route. The transaction verifies the strategic model's Phase 3 Verified Active eligibility, normalized canonical model name, and manufacturer. It writes the relationship, actor and timestamp only to the retail variant. It does not write strategic records, use the strategic identity revision document, establish Greek availability or certify prices. Treat the link as a recorded association. A consumer requiring current strategic verification must evaluate the strategic record again.

GTIN-8, UPC-A, EAN-13 and GTIN-14 are checksum validated and normalized to 14 digits. MPNs are manufacturer scoped. Conflicting identifiers, equally plausible variants, and contradictory storage, RAM, color, generation and connectivity evidence can hold an offer for review. A manually approved link is recorded as high confidence with review provenance. It is not represented as an exact barcode match.

## Persistence and access

Existing Firestore collections remain in use. Administrators resolve pending decisions with a transaction over the review and offer. An identical retry by the same actor reads the prior decision. Conflicting decisions are rejected. Observations retain their recorded associations. Later observations retain a manual link or rejection, including when legacy review documents use alternative IDs. Failed transactions do not publish in-memory success.

Discovery groups offer, daily observation and any new variant or pending review in one transaction. A valid observation is positive integer EUR cents and has explicit live provenance. The newest observation wins for an offer and Athens calendar day. The collection run itself can be partial when individual observations fail. Targeted Plaisio collection retains its existing source lease and revision fence.

First-party offer IDs retain their existing shape. Marketplace identity requires an explicit seller ID and uses a separate key namespace derived from retailer, seller and retailer SKU. Seller-ambiguous declared marketplace records are excluded. Existing first-party refresh adapters do not refresh marketplace offers. An authorized provider with stable seller identity is still required.

The duplicate audit excludes identifier conflicts. The existing consolidation endpoint requires an explicit candidate list for a mutation and validates current Firestore references. Records carrying strategic links, manually reviewed offers or Service Intelligence references block removal. No consolidation was executed in this phase.

Production reads refresh existing persisted records rather than relying on a once-per-process hydration. Existing development pilot behavior remains outside the production read path. Daily history comparisons require an offer ID. Current cross-retailer comparison requires fresh, active, in-stock, linked offers with live provenance and spans distinct retailers. Pilot data stays available as separately labeled reference data. HTTP result, source configuration and historical observation freshness are reported independently.

## Rollout and limitations

Retain the Phase 3 coordinated rollout order. Validate Product Catalog routes and move active clients away from protected direct writes before enforcing its revised Firestore Rules. The strategic cache can remain stale on other instances for up to 15 minutes. Strategic identity operations share a revision document and use five transaction attempts. Retail review, observation and bridge transactions operate on retail documents and do not update that revision document.

Production counts, existing seller attribution, provider authorization and realistic collection throughput are unverified. Legacy rows are readable without migration and gain no new verification automatically. The project did not execute an import, seed, migration, consolidation, collection, deployment or scheduler change. Frontend clients sending the old review request shape need the accompanying frontend update.

## Phase 4.1 acceptance and rollout

Automatic matching requires compatible manufacturer, model and category, with
confirmed material variant values for capacity, RAM, color, connectivity,
region, hardware revision, bundle and condition. Omitted values remain
unknown. Legacy classifications and identifiers are not backfilled.
JSON-LD crawlers forward string MPN and GTIN values when present. The bridge
requires a retained retail identifier and an administrator's evidence
reference or rationale. It does not verify the retailer's source automatically.

A reassignment records the previous variant, clears current price and verified
freshness on the offer, and preserves existing daily observations with their
original attribution. The offer history endpoint exposes bounded history by
offer ID even for observations that were unlinked when recorded. A refresh
cannot replace the earlier day's snapshot with a different attribution. The
next successful Athens reporting day can record the new identity. There is no
automatic historical rewrite or reconciliation queue.

Cross-retailer comparisons require EUR, explicitly VAT-inclusive first-party
pricing, new standalone products, current available stock, and an eligible
linked variant. Ambiguous marketplace and legacy tax or offer scope are
excluded. A legacy price-only refresh cannot reaffirm unknown VAT or seller
scope. History movements require compatible snapshots and coverage gaps do
not count as unchanged. Service Intelligence retains its retail variant IDs.

For destructive duplicate consolidation the request must identify one audited
duplicate and its intended survivor. Both identities and references are
re-read in a transaction. Existing historical observations block removal.
Original JSON-LD parser coverage now runs offline. Its seed and all-source
collection scenarios were removed from the automated test; targeted collection
and persistence use fixtures.

Rollout requires a read-only inventory of identifier validity, missing variant
and tax evidence, unattributed marketplace offers, legacy review multiplicity,
and links consumed by Service Intelligence. Check the active Firestore
single-field indexes for offerId and canonicalProductId, including the existing
variant/retailer history query. No index change is proposed by this patch.
Measure full catalog hydration reads and transaction retries on representative
volumes before enabling additional ingestion. Individual observations and
their review dependencies are transactional. Runs can be partial across
offers. The history endpoint reads at most 101 documents and reports truncation.
A consolidation transaction handles one explicitly approved pair and at most
100 offers. Strategic transactions and their revision document remain separate.

Roll out the backend and frontend together for the new bridge evidence and
duplicate approval controls. The server continues accepting the old review
resolution field when supplied alone. Phase 4.1 leaves Firestore Rules unchanged.
If rolling back, preserve recorded history and review decisions, disable legacy
mutations that would ignore the new protections, and keep the Phase 3 coordinated
backend and Rules deployment sequence. No migration or production rollout is
authorized by these notes.

Phase 5 adds durable job execution around these unchanged observation and identity contracts. See [Durable retail collection](RETAIL_COLLECTION_ENGINE.md).

Phase 6.1 retains the existing matching, seller isolation, review and daily observation contracts for Public, Kotsovolos and Plaisio. Provider preview normalization remains transport-independent and outside the live write path. Additional providers, APIs and merchant feeds are deferred.
