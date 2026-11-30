import { randomUUID } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { RetailSourceId, RetailCategory, RetailDiscoveryJob, RetailScheduleConfig } from '../../types/retailPrice';
import { CategoryCrawler } from './crawlers/categoryCrawler';
import type { CategoryCrawlSummary } from './crawlers/crawlerTypes';
import { ingestDiscoveredProducts } from './productDiscoveryEngine';
import { getRetailSourceConfig } from './retailSourceService';
import { getServerDb, cleanServerData } from '../serverFirestoreAdapter';
import { getAthensCurrentDateString } from '../reportingWindow';
import { DISCOVERY_RETAILERS, RetailCollectionError } from './targetedCollection';

// Default Schedule Config (Strictly disabled until manual discovery succeeds and admin approves)
let memScheduleConfig: RetailScheduleConfig = {
  id: 'retail-daily-collection',
  enabled: false,
  status: 'DISABLED_PENDING_ADMIN_APPROVAL',
  cronExpression: '0 4 * * *', // 04:00 Athens Time
  timezone: 'Europe/Athens',
  targetRetailers: ['plaisio-gr'],
  approvedByAdmin: false,
  maxPagesPerCategory: 2,
  maxProductsPerCategory: 50,
  requestDelaySeconds: 3,
};

type DiscoveryDependencies = {
  db?: Firestore;
  source?: typeof getRetailSourceConfig;
  crawl?: typeof CategoryCrawler.crawlCategory;
};

const ACTIVE_STATES = new Set<RetailDiscoveryJob['status']>(['QUEUED', 'RUNNING', 'RETRY_PENDING']);
const STEP_MS = 35_000;
const MAX_ATTEMPTS = 3;
const locks = (db: Firestore) => db.collection('retailCollectionLocks');
const queue = (db: Firestore, retailerId: RetailSourceId) => locks(db).doc('discovery-' + retailerId);
const collectionGate = (db: Firestore) => locks(db).doc('plaisio-gr');
const execution = (job: RetailDiscoveryJob): NonNullable<RetailDiscoveryJob['execution']> => job.execution ?? {
  attempts: 0, checkpoint: Math.max(0, job.categories.indexOf(job.progress.currentCategory ?? job.categories[0])),
  checkpointAttempts: 0, committedOfferIds: [],
};
async function readDiscoverySource(db: Firestore, retailerId: RetailSourceId, override?: DiscoveryDependencies['source']) {
  if (override) return override(retailerId);
  const snapshot = await db.collection('retailSources').doc(retailerId).get();
  if (!snapshot.exists || snapshot.get('enabled') !== true) return null;
  const defaults = await getRetailSourceConfig(retailerId);
  if (!defaults) return null;
  return { ...defaults, ...snapshot.data(), id: retailerId,
    categoryEndpoints: { ...defaults.categoryEndpoints, ...snapshot.get('categoryEndpoints') } } as Awaited<ReturnType<typeof getRetailSourceConfig>>;
}

const bounded = (requested: number | undefined, fallback: number, min: number, max: number) =>
  Number.isFinite(requested) ? Math.max(min, Math.min(max, Math.trunc(requested!))) : fallback;

export async function createDiscoveryJob(
  retailerId: RetailSourceId,
  options: {
    categories?: RetailCategory[]; maxPages?: number; maxProducts?: number;
    requestDelaySeconds?: number; timeoutSeconds?: number; strategy?: RetailDiscoveryJob['strategy'];
    triggeredBy?: 'MANUAL' | 'SCHEDULED';
  } = {},
  dependencies: DiscoveryDependencies = {},
): Promise<RetailDiscoveryJob> {
  if (options.strategy && !['AUTO', 'STATIC_FETCH', 'DYNAMIC_STATE', 'BROWSER_AUTOMATION'].includes(options.strategy)) {
    throw new RetailCollectionError(400, 'Unsupported discovery strategy.');
  }
  if (!DISCOVERY_RETAILERS.includes(retailerId)) throw new RetailCollectionError(400, 'Unsupported discovery retailer.');
  const db = dependencies.db ?? getServerDb();
  const source = await readDiscoverySource(db, retailerId, dependencies.source);
  if (!source?.enabled) throw new RetailCollectionError(409, 'Retail source is disabled or unavailable.');
  const categories = [...new Set(options.categories?.length ? options.categories : source.coverageCategories
    .filter(category => source.categoryEndpoints?.[category]?.enabled !== false))];
  if (!categories.length || categories.some(category => !source.coverageCategories.includes(category) ||
      source.categoryEndpoints?.[category]?.enabled === false)) {
    throw new RetailCollectionError(400, 'Discovery requires supported, enabled categories.');
  }
  const maxPagesPerCategory = bounded(options.maxPages, 2, 1, 10);
  const key = options.triggeredBy === 'SCHEDULED' ? getAthensCurrentDateString() + '-scheduled' : randomUUID();
  const jobRef = db.collection('retailDiscoveryJobs').doc('job-' + retailerId + '-' + key);
  const queueRef = queue(db, retailerId);
  return db.runTransaction(async tx => {
    const [pointer, prior] = await tx.getAll(queueRef, jobRef);
    if (prior.exists) return prior.data() as RetailDiscoveryJob;
    const activeId = pointer.get('jobId') as string | undefined;
    if (activeId) {
      const active = (await tx.get(db.collection('retailDiscoveryJobs').doc(activeId))).data() as RetailDiscoveryJob | undefined;
      if (active && ACTIVE_STATES.has(active.status)) {
        if (JSON.stringify(active.categories) !== JSON.stringify(categories)) {
          throw new RetailCollectionError(409, 'An active discovery job has a different category scope.');
        }
        return active;
      }
    }
    const job: RetailDiscoveryJob = {
      id: jobRef.id, retailerId, categories, status: 'QUEUED', strategy: options.strategy ?? 'AUTO',
      startedAt: pointer.readTime.toDate().toISOString(), durationMs: 0, triggeredBy: options.triggeredBy ?? 'MANUAL',
      execution: { attempts: 0, checkpoint: 0, checkpointAttempts: 0, committedOfferIds: [] },
      options: {
        maxPagesPerCategory,
        maxProductsPerCategory: bounded(options.maxProducts, 50, 5, 50),
        requestDelaySeconds: bounded(options.requestDelaySeconds, 3, 1, 5),
        timeoutSeconds: bounded(options.timeoutSeconds, 8, 3, 8),
      },
      progress: { currentCategory: categories[0], currentPage: 0, maxPagesTotal: categories.length * maxPagesPerCategory,
        pagesCrawled: 0, productsDiscovered: 0, productsCreated: 0, offersUpdated: 0, pricesChanged: 0, failedPages: 0 },
      previewItems: [], errors: [],
    };
    tx.create(jobRef, job);
    tx.set(queueRef, { jobId: job.id });
    return job;
  }, { maxAttempts: 5 });
}

export async function executeDiscoveryJobStep(jobId: string, dependencies: DiscoveryDependencies = {}): Promise<RetailDiscoveryJob> {
  if (!/^job-[\w-]{1,160}$/.test(jobId)) throw new RetailCollectionError(400, 'Invalid discovery job ID.');
  const db = dependencies.db ?? getServerDb();
  const jobRef = db.collection('retailDiscoveryJobs').doc(jobId);
  const gate = collectionGate(db);
  const owner = randomUUID();
  const started = Date.now();
  const claimed = await db.runTransaction(async tx => {
    const snapshot = await tx.get(jobRef);
    const job = snapshot.data() as RetailDiscoveryJob | undefined;
    if (!job) throw new RetailCollectionError(404, 'Discovery job not found.');
    const state = execution(job);
    const now = snapshot.readTime.toMillis();
    if (!ACTIVE_STATES.has(job.status) || Math.max(state.retryAt ?? 0, state.nextRequestAt ?? 0) > now) return { job, acquired: false };
    const pointer = await tx.get(queue(db, job.retailerId));
    const lock = await tx.get(gate);
    const source = await tx.get(db.collection('retailSources').doc(job.retailerId));
    if ((source.get('collectionRetryNotBefore') ?? 0) > now) return { job, acquired: false };
    if ((pointer.exists && pointer.get('jobId') !== jobId) || lock.get('kind') === 'legacy' ||
        (lock.get('expiresAt') ?? 0) > now || (state.expiresAt ?? 0) > now) return { job, acquired: false };
    const expiredId = lock.get('runId');
    const expired = expiredId ? await tx.get(db.collection('retailCollectionRuns').doc(expiredId)) : undefined;
    if (expired?.get('status') === 'RUNNING') tx.update(expired.ref, {
      status: 'TIMED_OUT', completedAt: snapshot.readTime.toDate().toISOString(),
      durationMs: Math.max(0, now - Date.parse(expired.get('startedAt'))), errorSummary: 'Collection deadline expired.',
    });
    if (state.checkpointAttempts >= MAX_ATTEMPTS) {
      const failed: RetailDiscoveryJob = { ...job, status: job.progress.offersUpdated ? 'PARTIAL' : 'FAILED',
        completedAt: snapshot.readTime.toDate().toISOString(),
        errorSummary: 'Checkpoint retry limit reached.', execution: { ...state, errorClass: 'RETRY_LIMIT' } };
      tx.set(jobRef, cleanServerData(failed));
      return { job: failed, acquired: false };
    }
    job.status = 'RUNNING';
    job.execution = { ...state, attempts: state.attempts + 1, checkpointAttempts: state.checkpointAttempts + 1,
      owner, expiresAt: now + STEP_MS, retryAt: undefined };
    tx.set(jobRef, cleanServerData(job));
    tx.set(queue(db, job.retailerId), { jobId });
    tx.set(gate, { kind: 'discovery', owner, expiresAt: job.execution.expiresAt });
    return { job, acquired: true };
  }, { maxAttempts: 5 });
  if (!claimed.acquired) return claimed.job;
  const job = claimed.job;
  const checkpoint = execution(job).checkpoint;
  const category = job.categories[checkpoint];
  const signal = AbortSignal.timeout(STEP_MS - 2_000);

  const fenced = async (tx: Transaction) => {
    const [snapshot, lock] = await tx.getAll(jobRef, gate);
    const current = snapshot.data() as RetailDiscoveryJob | undefined;
    const state = current && execution(current);
    if (!current || current.status !== 'RUNNING' || state?.owner !== owner || lock.get('owner') !== owner ||
        (state.expiresAt ?? 0) <= snapshot.readTime.toMillis() || state.checkpoint !== checkpoint) {
      throw new RetailCollectionError(409, 'Discovery checkpoint lease expired or was cancelled.');
    }
    return { current, state, now: snapshot.readTime };
  };

  let errorClass: string | undefined;
  let summary: CategoryCrawlSummary | undefined;
  let message: string | undefined;
  let skipped = 0;
  const priorCommittedCount = execution(job).committedOfferIds.length;
  let pagesLimit = job.options.maxPagesPerCategory;
  let spacingMs = 0;
  let previews: RetailDiscoveryJob['previewItems'] = [];
  try {
    const source = await readDiscoverySource(db, job.retailerId, dependencies.source);
    const endpoint = category && source?.categoryEndpoints?.[category];
    if (!source?.enabled || endpoint?.enabled === false) errorClass = 'DISABLED';
    else if (!endpoint?.url) errorClass = 'CONFIGURATION';
    else {
      pagesLimit = Math.max(1, Math.min(pagesLimit, endpoint.maxPagesPerRun ?? 10, 10));
      const delaySeconds = Math.max(job.options.requestDelaySeconds, source.requestDelaySeconds ?? 0,
        Math.ceil(60 / (source.rateLimitRpm || 20)));
      spacingMs = delaySeconds * 1000;
      summary = await (dependencies.crawl ?? CategoryCrawler.crawlCategory)(job.retailerId, category, endpoint.url, {
        maxPages: 1, cursor: execution(job).cursor,
        maxProducts: Math.min(job.options.maxProductsPerCategory, endpoint.maxProductsPerRun ?? 50, 50),
        requestDelaySeconds: delaySeconds,
        timeoutSeconds: Math.min(job.options.timeoutSeconds, 8),
        strategy: job.strategy === 'BROWSER_AUTOMATION' ? 'STATIC_FETCH' : job.strategy, signal,
      });
      errorClass = summary.failureClass;
      message = summary.errors[0];
      if (summary.status === 'ACCESS_BLOCKED') errorClass ??= 'AUTH_REQUIRED';
      if (summary.status === 'FAILED') errorClass ??= 'SCHEMA_MISMATCH';
      if (summary.status === 'PARTIAL') errorClass ??= 'PARTIAL';
      if (signal.aborted) errorClass = 'TIMEOUT';
      else if (summary.status !== 'ACCESS_BLOCKED' && summary.products.length) {
        const ingestion = await ingestDiscoveredProducts(job.retailerId, category, summary.products, db, async (tx, offerId) => {
          const { current, state } = await fenced(tx);
          signal.throwIfAborted();
          const sourceDoc = await tx.get(db.collection('retailSources').doc(job.retailerId));
          if (!sourceDoc.exists || sourceDoc.get('enabled') === false) throw new Error('Source disabled before commit.');
          if (state.committedOfferIds.includes(offerId)) return false;
          return change => {
            if (change.recordedAt > (sourceDoc.get('lastCommittedObservationAt') ?? '')) {
              tx.update(sourceDoc.ref, { lastCommittedObservationAt: change.recordedAt, lastSuccessfulCollectionAt: change.recordedAt });
            }
            tx.update(jobRef, {
              'execution.committedOfferIds': [...state.committedOfferIds, offerId],
              'execution.lastCommittedObservationAt': change.recordedAt,
              'execution.reviews': (state.reviews ?? 0) + Number(change.review),
              'progress.offersUpdated': current.progress.offersUpdated + 1,
              'progress.productsCreated': current.progress.productsCreated + Number(change.product),
              'progress.pricesChanged': current.progress.pricesChanged + Number(change.priceChanged),
            });
          };
        });
        previews = ingestion.previewItems;
        skipped = Math.max(0, ingestion.productsDiscovered - ingestion.offersUpdated);
        if (ingestion.persistenceStatus !== 'PERSISTED_TO_FIRESTORE') {
          errorClass = signal.aborted ? 'TIMEOUT' : 'PERSISTENCE';
          message = ingestion.persistenceError;
        }
      }
    }
  } catch (error) {
    errorClass = signal.aborted ? 'TIMEOUT' : 'PERSISTENCE';
    message = error instanceof Error ? error.message : 'Discovery checkpoint failed.';
  }

  return db.runTransaction(async tx => {
    const { current, state, now } = await fenced(tx);
    const time = now.toMillis();
    const nextCursor = !errorClass ? summary?.nextCursor : undefined;
    const categoryUnits = (state.categoryUnits ?? 0) + 1;
    const continueCategory = !!nextCursor && nextCursor.page <= pagesLimit && categoryUnits < 20;
    if (nextCursor && !continueCategory) {
      errorClass = 'PAGINATION_LIMIT';
      message = 'Discovery stopped at the configured category limit with listing data remaining.';
    }
    const retryable = ['RATE_LIMITED', 'SERVER_ERROR', 'TIMEOUT', 'NETWORK', 'PERSISTENCE'].includes(errorClass ?? '');
    const denied = ['AUTH_REQUIRED', 'HTTP_401', 'HTTP_403', 'DISABLED'].includes(errorClass ?? '');
    const retry = retryable && state.checkpointAttempts < MAX_ATTEMPTS;
    const nextIndex = retry || continueCategory ? checkpoint : checkpoint + 1;
    if (!retry && !state.cursor?.offset) current.progress.pagesCrawled += summary?.pagesCrawled ?? 0;
    current.progress.failedPages += Math.max(summary?.failedPages ?? 0, Number(!!errorClass));
    if (!retry) current.progress.productsDiscovered += summary?.products.length ?? 0;
    const previewBySku = new Map([...current.previewItems, ...previews].map(item => [item.retailerSku, item]));
    current.previewItems = [...previewBySku.values()].slice(-50);
    current.durationMs += Date.now() - started;
    current.execution = { ...state, owner: undefined, expiresAt: undefined, errorClass,
      retryAt: retry ? time + Math.max((summary?.retryAfterMs ?? 0), 1000 * 2 ** state.checkpointAttempts) : undefined,
      cursor: retry ? state.cursor : continueCategory ? nextCursor : undefined,
      categoryUnits: retry ? state.categoryUnits : continueCategory ? categoryUnits : 0,
      nextRequestAt: continueCategory ? time + spacingMs : undefined,
      checkpoint: nextIndex, checkpointAttempts: retry ? state.checkpointAttempts : 0,
      committedOfferIds: retry ? state.committedOfferIds : [],
      lastSuccessfulCheckpoint: !errorClass && !continueCategory ? checkpoint : state.lastSuccessfulCheckpoint,
      failedCheckpoints: (state.failedCheckpoints ?? 0) + Number(!retry && !!errorClass),
      skipped: (state.skipped ?? 0) + (retry ? 0 : Math.max(0, skipped - priorCommittedCount)),
    };
    current.errorSummary = errorClass ? (message ?? errorClass).slice(0, 500) : undefined;
    if (current.errorSummary) current.errors = [...current.errors, current.errorSummary].slice(-20);
    current.progress.currentCategory = current.categories[nextIndex];
    current.progress.currentPage = continueCategory ? nextCursor?.page ?? 0 : 0;
    current.status = denied ? (current.progress.offersUpdated ? 'PARTIAL' : 'ACCESS_BLOCKED')
      : retry ? 'RETRY_PENDING' : nextIndex < current.categories.length ? 'QUEUED'
      : current.execution.failedCheckpoints ? (current.progress.offersUpdated ? 'PARTIAL' : 'FAILED')
      : 'COMPLETED';
    if (!ACTIVE_STATES.has(current.status)) current.completedAt = now.toDate().toISOString();
    tx.set(jobRef, cleanServerData(current));
    tx.delete(gate);
    tx.set(db.collection('retailSources').doc(job.retailerId), cleanServerData({
      lastCollectionAttemptAt: now.toDate().toISOString(),
      lastCollectionErrorClass: errorClass ?? null,
      lastCollectionHttpStatus: summary?.httpStatus ?? null,
      ...(errorClass === 'RATE_LIMITED' ? { collectionRetryNotBefore:
        time + Math.max(summary?.retryAfterMs ?? 0, 1000 * 2 ** state.checkpointAttempts) } : {}),
      ...(state.committedOfferIds.length ? { lastCommittedObservationAt: state.lastCommittedObservationAt,
        lastSuccessfulCollectionAt: state.lastCommittedObservationAt } : {}),
      lastDiscoveryAt: now.toDate().toISOString(), lastDiscoveryStatus: current.status,
      lastDiscoveryStats: { pagesCrawled: current.progress.pagesCrawled, productsFound: current.progress.productsDiscovered,
        productsCreated: current.progress.productsCreated, offersUpdated: current.progress.offersUpdated,
        pricesChanged: current.progress.pricesChanged, failedPages: current.progress.failedPages,
        durationMs: current.durationMs, errors: current.errors.slice(-5) },
    }), { merge: true });
    return current;
  }, { maxAttempts: 5 });
}

export async function advanceQueuedRetailDiscovery(retailers: readonly RetailSourceId[], dependencies: DiscoveryDependencies = {}) {
  const db = dependencies.db ?? getServerDb();
  if (!retailers.length) return null;
  const pointers = await db.getAll(...[...new Set(retailers)].map(id => queue(db, id)));
  for (const pointer of pointers) {
    const id = pointer.get('jobId') as string | undefined;
    if (!id) continue;
    const job = (await db.collection('retailDiscoveryJobs').doc(id).get()).data() as RetailDiscoveryJob | undefined;
    if (!job || !ACTIVE_STATES.has(job.status) || Math.max(job.execution?.retryAt ?? 0, job.execution?.nextRequestAt ?? 0) > Date.now() ||
        (job.execution?.expiresAt ?? 0) > Date.now()) continue;
    const source = await db.collection('retailSources').doc(job.retailerId).get();
    if ((source.get('collectionRetryNotBefore') ?? 0) > Date.now()) continue;
    return executeDiscoveryJobStep(id, { ...dependencies, db });
  }
  return null;
}

export async function getDiscoveryJob(jobId: string, _requirePersisted = false): Promise<RetailDiscoveryJob | null> {
  const doc = await getServerDb().collection('retailDiscoveryJobs').doc(jobId).get();
  return (doc.data() as RetailDiscoveryJob | undefined) ?? null;
}

export async function getLatestDiscoveryJobForRetailer(retailerId: RetailSourceId): Promise<RetailDiscoveryJob | null> {
  const db = getServerDb();
  const pointer = await queue(db, retailerId).get();
  if (pointer.get('jobId')) return getDiscoveryJob(pointer.get('jobId'));
  const snapshot = await db.collection('retailDiscoveryJobs').where('retailerId', '==', retailerId)
    .orderBy('startedAt', 'desc').limit(1).get();
  return (snapshot.docs[0]?.data() as RetailDiscoveryJob | undefined) ?? null;
}

export async function abortDiscoveryJob(jobId: string, db = getServerDb()): Promise<RetailDiscoveryJob | null> {
  const ref = db.collection('retailDiscoveryJobs').doc(jobId);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    const job = snapshot.data() as RetailDiscoveryJob | undefined;
    if (!job || !ACTIVE_STATES.has(job.status)) return job ?? null;
    const state = execution(job);
    const result: RetailDiscoveryJob = { ...job, status: 'ABORTED', completedAt: snapshot.readTime.toDate().toISOString(),
      execution: { ...state, owner: undefined, expiresAt: undefined, retryAt: undefined } };
    tx.set(ref, cleanServerData(result));
    // Keep the shared lease until expiry while an aborted worker may still be unwinding.
    return result;
  }, { maxAttempts: 5 });
}

/**
 * Retrieves Schedule Configuration
 */
export async function getRetailScheduleConfig(requirePersisted = false): Promise<RetailScheduleConfig> {
  try {
    const db = getServerDb();
    const doc = await db.collection('settings').doc('retailScheduleConfig').get();
    if (!doc.exists && requirePersisted) return { ...memScheduleConfig, enabled: false, approvedByAdmin: false, status: 'DISABLED_PENDING_ADMIN_APPROVAL' };
    if (doc.exists && requirePersisted) {
      const stored = doc.data() as Partial<RetailScheduleConfig>;
      return { ...memScheduleConfig, ...stored, enabled: stored.enabled === true, approvedByAdmin: stored.approvedByAdmin === true,
        status: stored.status ?? 'DISABLED_PENDING_ADMIN_APPROVAL', targetRetailers: Array.isArray(stored.targetRetailers) ? stored.targetRetailers : [] };
    }
    if (doc.exists) {
      memScheduleConfig = {
        ...memScheduleConfig,
        ...(doc.data() as Partial<RetailScheduleConfig>),
      };
    }
  } catch (error) {
    if (requirePersisted) throw error;
    // Use memory defaults
  }

  return memScheduleConfig;
}

/**
 * Updates Schedule Configuration.
 * Constraint: Schedule CANNOT be enabled without explicit admin approval.
 */
export async function updateRetailScheduleConfig(
  updates: Partial<RetailScheduleConfig>,
  adminEmail?: string
): Promise<RetailScheduleConfig> {
  const isApproving = updates.approvedByAdmin === true;

  const merged: RetailScheduleConfig = {
    ...memScheduleConfig,
    ...updates,
    id: 'retail-daily-collection',
    timezone: 'Europe/Athens',
    approvedByAdmin: isApproving ? true : memScheduleConfig.approvedByAdmin,
    approvedAt: isApproving ? new Date().toISOString() : memScheduleConfig.approvedAt,
    approvedByEmail: isApproving ? adminEmail || 'admin' : memScheduleConfig.approvedByEmail,
  };

  // If not approved, enforce disabled state
  if (!merged.approvedByAdmin) {
    merged.enabled = false;
    merged.status = 'DISABLED_PENDING_ADMIN_APPROVAL';
  } else if (merged.enabled) {
    merged.status = 'ENABLED_ACTIVE';
  } else {
    merged.status = 'PAUSED';
  }

  memScheduleConfig = merged;

  try {
    const db = getServerDb();
    await db.collection('settings').doc('retailScheduleConfig').set(cleanServerData(merged), { merge: true });
  } catch (err) {
    console.warn('[DiscoveryJobService] Schedule config write skipped:', err instanceof Error ? err.message : String(err));
  }

  return merged;
}
