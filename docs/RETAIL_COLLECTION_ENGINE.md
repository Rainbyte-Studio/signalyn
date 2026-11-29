# Durable retail collection

## What changed

The previous daily route only created discovery jobs. An open browser advanced
categories, the worker mutex lived in process memory, and a worker could publish
uncommitted job progress. The legacy refresh skipped already verified offers.
Previous source summaries could infer current connectivity from historic offers.

Discovery continues to use the existing source registry, category crawlers,
matching engine, Firestore jobs, and Phase 4 observation transaction. Per-source
queue pointers and the existing shared retail writer gate are stored in
retailCollectionLocks. A job retains an ordered category checkpoint, trigger,
attempts, a lease, the last successful checkpoint, error class, skipped records,
reviews, and committed offer counts. Existing job IDs and terminal states remain
readable. RETRY_PENDING is an additional state. A scheduled submission uses an
Athens-day key, while a concurrently active equivalent scope is coalesced.
Different active scopes conflict.

## Execution and recovery

Each request advances at most one category, with at most two pages, 50 offers,
and an expiring 35-second worker lease. Configured limits can further reduce
these bounds. A worker checks the source and lease again in the same transaction
that writes an offer and Athens daily observation. That transaction also writes
the committed offer ID and advances counts, so a required retry can skip
already committed offers. The checkpoint ledger is bounded to the current
category. No worker runs after its response by design. An aborted job invalidates
the worker immediately and lets the shared lease expire before another worker
can send requests. A process interruption leaves durable state for the next
worker. Discovery jobs are the discovery run ledger.

The durable worker uses bounded static crawler extraction. Existing dynamic and
browser adapters are retained for existing uses outside this worker. They are
not automatically invoked as alternative paths after a refusal or when the
bounded worker cannot finish them safely. HTTP 401 and 403 terminate the affected
job. HTTP 429 stores the source retry window, using Retry-After when present.
Server errors, timeouts, network errors, and persistence failures can retry a
checkpoint at most three times. A valid explicit empty structured listing
completes with zero observations. Unrecognized listing schema is reported as a
failure rather than empty success. No transport or source simulation turns
into a verified price.

The explicit legacy all-source refresh checks enabled sources and refreshes
existing verified first-party offers, with bounded per-source work and a shared
expiring lease. Its run exists before transport. Offer and run counts are
checkpointed in the same observation transaction. A competing authorized
retail worker fences an expired run and records its timeout. The all-source
refresh does not automatically replay unfinished offers. A fresh explicitly
authorized refresh can retry them without duplicating the daily observation.
Targeted Plaisio keeps its existing request idempotency, bounded selection,
origin checks, and transaction behavior.

## Source health

Probe evidence, the last attempt, last successful collection, last durably
committed observation and price freshness are distinct. Historical inventory
does not establish connectivity. A probe does not advance price freshness.
An observation advances freshness only in its durable write. Unknown HTTP
status remains unknown, and a lack of comparable prices is not an unchanged
price.

## Non-executed rollout proposal

Verify the candidate in the pinned Linux release workflow and a disposable
emulator. Inventory existing source rules and endpoints read-only, and review
any pre-existing unfinished jobs. An old active job with no queue pointer can be
resumed through a deliberate administrator step by ID. Existing terminal
history remains unchanged. Validate query costs and the requested retailer
timeouts before any activation.

Keep the existing identity and scheduling policy. The authorized daily-run
route queues eligible sources and advances one due checkpoint. A separately
approved external Cloud Scheduler invocation of POST /api/retail/schedule/continue
would advance one eligible checkpoint at a time. It requires the existing
scheduler identity and persisted enabled and approved retail configuration.
Choose an interval after assessing request limits and recovery targets. There
is no timer, Cloud Tasks queue, schedule configuration change, or deployed
infrastructure in this phase. Manual users can advance one bounded checkpoint;
readers see persisted status. Disable continuation before rolling back, allow
existing leases to expire, and preserve the job and observation records.

Preserve the Phase 3 backend and Firestore Rules deployment order, 15-minute
strategic cross-instance cache, and five-attempt shared strategic identity
revision. Retail workers do not acquire that revision document. No Firestore
Rules or indexes are changed by Phase 5. Production source authorization,
merchant provider integration, and realistic throughput remain unverified.
