# Product catalog integrity and verification

## Status

Phase 3 is implemented locally from the PR #19 merge
`2b7b827eeb59f5db913c5db961035bc5c69edc91`. No production catalog records
have been read or changed. The Phase 1 count of 13 findings across eight
unaudited rows was reproduced with synthetic records. It is historical
test evidence and does not identify the production rows.

## Catalog inspection

`inspectCanonicalProductCatalog` checks the frozen registry, existing seed
definitions, and raw persisted overlays. It reports source rows with bad
IDs, disagreement between a stored ID and its Firestore document key,
duplicates within a source, unknown manufacturers, invalid categories or
aliases, conflicting entity levels, and unsupported lifecycle overrides.
Manufacturer or category conflicts cannot replace a static identity.
Ambiguous duplicate overlays do not win by iteration order. The resolver
uses stored canonical IDs and follows normalized names and aliases.
Equal-ranked candidates are reported as ambiguous and remain unresolved.

After safe merging, inspection also checks claim evidence, Greek-market
assertions and same-manufacturer, same-category parent relationships.
Findings include an affected product ID, source record, rule, severity,
and remediation. The Products workspace exposes the full findings and
individual product findings read-only. A compatible persisted record may
overlay its matching static ID. The seed definitions are inspected as
legacy inputs and are not added as another catalog registry.

## Evidence and metrics

A durable `ProductVerification` record carries a decision ID, canonical
product ID, claim, evidence type, source name, HTTPS URL or stable source
identifier, geographic scope, provenance, decision, verification time,
and reviewer identity. The server sets the reviewer and time. Decision
IDs support retries. New records append and never replace earlier evidence.
An explicit lifecycle transition is committed with its supporting decision.
The latest applicable decision determines verification of that claim and
scope.

Existence, announcement, commercial release, discontinuation, Greek
availability, retail listing, and stock are separate claims. Manufacturer
evidence is required for official global lifecycle decisions. Retail listing
or stock evidence does not establish Greek market availability by itself.
An unverified Greek claim remains unknown. The separate company-level
Greek evidence registry does not verify an individual product.

Verified Active counts distinct accepted strategic products that are active
and have applicable evidence for their released or announced lifecycle.
Archived, ungrounded commercial, rumored, and prototype rows are excluded.
Rumored counts the declared rumored lifecycle. Unaudited means a product
has neither a bundled audit entry nor a structurally valid review decision.
Affected records and total findings are independent counts. A product can
have audit metadata and still have a finding. The bundled baseline retains
56 entries. The Xiaomi 15 Ultra announcement has historical audit metadata
without a source URL and is excluded from Verified Active. No source or
verification date was invented. Catalog audit data are not a fresh source
verification.

## Review and persistence

The existing Product Review UI calls strict administrator routes for link,
promotion, and evidence decisions. Product links and promotions use
transactions. The shared catalog revision document serializes competing
identity and alias decisions. Transactions honor the historical cleanup
lease and article tombstones before resolving reviews. Static-only alias
writes create a compatible durable overlay. The selected model, series,
or family type is carried into the product and approval provenance is
kept with the review. Authoritative verification is a separate decision.
Direct client writes cannot inject or alter structured verification, change
existing product aliases, or resolve product links and promotions through
the legacy review collections.

Older data remain readable. An explicit, later migration proposal would
first export and inspect approved raw catalog records, retain original
document and canonical IDs in the report, and seek a reviewer decision
for each ambiguous or incomplete claim. No automated repair, merge, seed
or production write is part of this phase.

## Roadmap

Review matching, legacy rule compatibility, and evidence visibility before
authorizing rollout. Validate a sanitized production export separately if
the owners wish to identify the previously reported rows. Phase 4 Retail
Price Intelligence is a separate scope and has not started.

## Rollout and operational limits

Verified decisions require the administrator to inspect the source and
attest to the exact claim and scope. The service validates the record and
claim compatibility without fetching or authenticating source contents.
Duplicate decision IDs are excluded from eligibility. At equal timestamps
a rejection wins over an approval for the same claim and scope.

Deploy the backend with the new routes before enforcing the revised rules.
The updated frontend uses those routes with either rule version because
the backend uses the Admin SDK. After confirming the routes and refreshing
active frontend clients, enforce the rules in a coordinated release.
Stale frontend clients then lose direct product link, promotion and alias
writes until refreshed. Existing reads remain compatible. A rollback
requiring the old frontend write paths must restore the earlier rules
before restoring that frontend. Keep stored evidence and product IDs
intact. No configuration or data migration is planned. Inspect an
authorized read-only catalog export before any corrective data work.

The global identity revision document and full catalog read serialize
promotion and alias decisions. Retries are limited to five attempts.
This is a scaling constraint for concurrent administrative or bulk writes.
Use low-volume manual operations and observe contention before authorizing
bulk use. Cross-instance reads may remain stale for up to the existing
15-minute cache TTL under normal operation. Successful mutations invalidate
the writer instance, and identity decisions read the database in their
transactions. There is no cross-instance cache broadcast.
