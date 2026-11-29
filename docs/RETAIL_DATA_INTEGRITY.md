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
