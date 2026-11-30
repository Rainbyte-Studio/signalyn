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

## Phase 5.1 acceptance

### Bounded pagination and refresh continuation

The durable crawler fetches one page per invocation. It persists a same-origin
URL and page number, or an offset and fingerprint for a listing larger than the
offer slice. An unchanged listing resumes from that offset. A changed listing
or invalid pagination fails the checkpoint without skipping forward. The
configured page ceiling is capped at ten, with at most 20 work units per
category. Hitting a ceiling with data outstanding records PAGINATION_LIMIT and
never reports category completion. Source spacing also applies between
continuations of the same category. The 35-second lease leaves a two-second
margin after the cancellable work deadline.

An all-source refresh records its bounded plan of at most five offers per
retailer in the existing collection run. Committed offer IDs are recorded in
the same transaction as the price. The existing admin refresh route accepts
scope all and an optional resumeRunId. It can continue a timed-out, failed or
partial run, using only unfinished offers in its recorded plan. The continuation
is linked to the original run and claims it once. The old run retains its
partial counts and, if applicable, the TIMED_OUT outcome. Runs predating the
plan fields remain readable and require a new authorized refresh. Disabled,
removed or unavailable offers are never fetched merely because they were once
in a plan.

### Adapter compatibility

| Retailer | Existing capabilities | Durable worker |
| --- | --- | --- |
| Public | Direct offer and HTML or JSON-LD category extraction. Existing Angular dynamic-state extraction. | Bounded static requests. Dynamic-only payloads without a recognized static listing remain unresolved. |
| Kotsovolos | Direct offer and HTML or JSON-LD category extraction. Existing Next.js dynamic-state extraction. | Bounded static requests. Dynamic-only payloads without recognized static listing data remain unresolved. |
| Plaisio | Direct offer, Pricelog structured category listings, and the existing targeted price refresh. | Bounded static discovery. Targeted price refresh retains its separate origin, deadline, and observation fences. |

The shared browser-rendering path requires an installed Playwright browser,
sufficient runtime resources and authorized source access. Existing dynamic
and browser code is retained outside the durable path. It is never an
alternative after an authorization denial. A durable request uses a bounded
static fetch, refuses redirects, and distinguishes an explicit empty JSON-LD
ItemList from an unknown schema. No merchant capability or access was tested
live. Dynamic or browser expansion needs separately verified cancellation,
resource bounds and source authorization.

### Authorization, rollout, and limits

The retail automation routes require the configured scheduler OIDC identity,
audience and persisted enabled administrator approval. Administrator refresh and
discovery routes keep their separate authorization. Verify both retail route
audiences can use the configured audience before any separately approved
activation. The rate-limit window already coordinates discovery and price
refresh. Additional circuit-breaker policy can be evaluated with provider
telemetry. Access-denied paths stop without attempting alternate transport.

Deploying code and activating collection are separate decisions. First verify
the exact Linux candidate and perform approved read-only inspection of legacy
jobs, locks, source settings, and storage costs. A legacy nonexpiring writer
lock requires explicit ownership verification before any recovery action.
Estimate throughput from one checkpoint per authorized invocation and the
retailer cooldown. Test a conservative continuation interval in a disposable
environment before requesting activation. No new Firestore index is proposed.
Check the existing latest-job retailer and startedAt query index, and measure
catalog hydration and per-observation transaction costs.

Cancel active discovery work and let leases expire before rollback. Retain
historical prices, plan IDs, and checkpoints. Preserve Phase 3 coordinated
backend and Firestore Rules rollout, the 15-minute strategic cache window and
five-attempt shared strategic revision transaction limit.

Pilot seed construction is covered with persistence explicitly disabled.
Production seed writes and the guarded historical manifest test remain outside
the acceptance run. Fixture concurrency uses randomized named databases or
IDs. A prior catalog emulator transaction-closed error is tracked separately
from competing-worker assertions inside the fixtures.

The parallel local run reproduced the catalog failure. The emulator logged
Transaction lock timeout and then Transaction is invalid or closed. Fixture
files run in separate Node workers, the catalog uses a unique named database,
and the failure did not require shared cleanup or shared application state.
The release workflow runs suites serially on one emulator. Explicit competing
worker and concurrent transaction assertions remain active inside the suites.
This evidence establishes a shared emulator lock failure. It does not measure
production Firestore contention.

Phase 6 retains the durable worker and records provider access and fixture results in [Authorized retail source integration assessment](RETAIL_SOURCE_INTEGRATIONS.md).

Phase 6.1 keeps Public, Kotsovolos and Plaisio as the supported scraper scope. The durable worker accepts supported structured page state from the existing response. Secondary dynamic requests and browser rendering remain standalone capabilities. A rate-limited response stops standalone pagination, and an empty listing cannot complete a partially consumed durable checkpoint.
