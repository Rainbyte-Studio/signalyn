import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
import { abortDiscoveryJob, advanceQueuedRetailDiscovery, createDiscoveryJob, executeDiscoveryJobStep } from '../src/server/retail/discoveryJobService';
import { parseRetailRetryAfter, CrawlerDriver } from '../src/server/retail/crawlers/crawlerDriver';
import type { CategoryCrawlSummary } from '../src/server/retail/crawlers/crawlerTypes';
import { executeRetailCollection } from '../src/server/retail/retailPipelineService';
import { resolveRetailerOperationalStatus } from '../src/utils/dataIntegrityContracts';
import type { RetailOffer, RetailSource } from '../src/types/retailPrice';

const host = process.env.FIRESTORE_EMULATOR_HOST;
const connect = () => {
  assert.match(host ?? '', /^127\.0\.0\.1:\d+$/);
  return new Firestore({ projectId: 'demo-signalyn', databaseId: 'phase5-' + randomUUID() });
};

const source = {
  id: 'plaisio-gr', name: 'Fixture retailer', enabled: true, coverageCategories: ['SMARTPHONES', 'WEARABLES'],
  categoryEndpoints: { SMARTPHONES: { enabled: true, url: 'https://example.invalid/phones' },
    WEARABLES: { enabled: true, url: 'https://example.invalid/watches' } },
} as RetailSource;

function summary(status: CategoryCrawlSummary['status'] = 'COMPLETED', changes: Partial<CategoryCrawlSummary> = {}): CategoryCrawlSummary {
  return { retailerId: source.id, category: 'SMARTPHONES', startUrl: source.categoryEndpoints!.SMARTPHONES!.url!,
    strategy: 'STATIC_FETCH', status, pagesCrawled: 1, totalProductsExtracted: 0, uniqueSkusExtracted: 0,
    failedPages: 0, durationMs: 1, products: [], errors: [], ...changes };
}

test('offline driver classifies denied, rate limited, server failures and timeout without transport', async () => {
  const original = globalThis.fetch;
  try {
    for (const [status, failure] of [[401,'HTTP_401'],[403,'HTTP_403'],[429,'RATE_LIMITED'],[503,'SERVER_ERROR']] as const) {
      globalThis.fetch = async () => new Response('', { status, headers: { 'Retry-After': '8' } });
      const result = await CrawlerDriver.fetchPage('https://example.invalid', 'STATIC_FETCH');
      assert.equal(result.failureClass, failure);
      assert.equal(result.isTerminalBlocked, status === 401 || status === 403);
      if (status === 429) assert.equal(result.retryAfterMs, 8000);
    }
    globalThis.fetch = async (_input, init) => {
      init?.signal?.throwIfAborted();
      throw new Error('Unexpected un-aborted fixture');
    };
    const controller = new AbortController();
    controller.abort();
    assert.equal((await CrawlerDriver.fetchPage('https://example.invalid', 'STATIC_FETCH', 3, controller.signal)).failureClass, 'TIMEOUT');
    assert.equal(parseRetailRetryAfter('Sun, 29 Nov 2026 12:01:00 GMT', Date.parse('2026-11-29T12:00:00Z')), 60000);
  } finally { globalThis.fetch = original; }
});

test('historical observations and probes keep three tracked, two blocked, one stale, and zero current distinct', () => {
  const nowMs = Date.parse('2026-11-29T12:00:00Z');
  const configured = { ...source, lastHttpStatus: 200, lastCheckedAt: '2026-11-29T11:00:00Z' };
  const rows = [
    { ...configured, lastHttpStatus: 401 },
    { ...configured, lastHttpStatus: 403 },
    { ...configured, lastCommittedObservationAt: '2026-10-26T10:00:00Z', lastSuccessfulCollectionAt: '2026-10-26T10:00:00Z' },
  ].map(row => resolveRetailerOperationalStatus({ source: row, referenceTimeMs: nowMs }));
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(row => row.connectivityDimension === 'BLOCKED').length, 2);
  assert.equal(rows.filter(row => row.freshnessDimension === 'STALE').length, 1);
  assert.equal(rows.filter(row => row.isCurrentlyLiveActive).length, 0);
});

test('emulator coalesces triggers and recovers a fenced checkpoint outside the browser', { skip: !host }, async () => {
  const db = connect();
  const other = new Firestore({ projectId: 'demo-signalyn', databaseId: db.databaseId });
  try {
    await db.collection('retailSources').doc(source.id).set(source);
    const d = { db, source: async () => source };
    const [first, second] = await Promise.all([createDiscoveryJob(source.id, {}, d),
      createDiscoveryJob(source.id, { triggeredBy: 'SCHEDULED' }, { ...d, db: other })]);
    assert.equal(first.id, second.id);
    assert.equal(first.status, 'QUEUED');
    let selected!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>(resolve => { selected = resolve; });
    const hold = new Promise<void>(resolve => { finish = resolve; });
    const worker = executeDiscoveryJobStep(first.id, { ...d, crawl: async (_id, _cat, _url, options) => {
      assert.ok(options.signal);
      assert.ok(options.maxPages <= 2);
      selected();
      await hold;
      return summary();
    } });
    await entered;
    const competitor = await executeDiscoveryJobStep(first.id, { ...d, db: other, crawl: async () => {
      assert.fail('competing worker crawled');
    } });
    assert.equal(competitor.status, 'RUNNING');
    const ref = other.collection('retailDiscoveryJobs').doc(first.id);
    await ref.update({ 'execution.expiresAt': 1 });
    await other.collection('retailCollectionLocks').doc('plaisio-gr').update({ expiresAt: 1 });
    const step = await advanceQueuedRetailDiscovery([source.id], { ...d, db: other, crawl: async () => summary() });
    assert.equal(step?.status, 'QUEUED');
    assert.equal(step?.execution?.checkpoint, 1);
    assert.equal(step?.execution?.attempts, 2);
    finish();
    await assert.rejects(worker, /expired or was cancelled/);
    const retry = await advanceQueuedRetailDiscovery([source.id], { ...d, db: other,
      crawl: async () => summary('FAILED', { failureClass: 'RATE_LIMITED', retryAfterMs: 60_000 }) });
    assert.equal(retry?.status, 'RETRY_PENDING');
    assert.ok((retry?.execution?.retryAt ?? 0) > Date.now() + 30_000);
    assert.equal(await advanceQueuedRetailDiscovery([source.id], d), null);
    await ref.update({ 'execution.retryAt': 1 });
    await db.collection('retailSources').doc(source.id).update({ collectionRetryNotBefore: 1 });
    const denied = await advanceQueuedRetailDiscovery([source.id], { ...d, crawl: async () => summary('ACCESS_BLOCKED', {
      failureClass: 'HTTP_403', httpStatus: 403,
    }) });
    assert.equal(denied?.status, 'ACCESS_BLOCKED');
    assert.equal((await ref.get()).get('execution.errorClass'), 'HTTP_403');
    const cancel = await createDiscoveryJob(source.id, { categories: ['SMARTPHONES'] }, d);
    assert.equal((await abortDiscoveryJob(cancel.id, other))?.status, 'ABORTED');
    assert.equal((await executeDiscoveryJobStep(cancel.id, { ...d, crawl: async () => {
      assert.fail('cancelled job contacted a retailer');
    } })).status, 'ABORTED');
  } finally { await Promise.all([db.terminate(), other.terminate()]); }
});

test('emulator refreshes an existing verified offer with mocked legacy adapters', { skip: !host }, async () => {
  const db = connect();
  const offer: RetailOffer = {
    id: 'plaisio-gr__fixture', retailerId: 'plaisio-gr', retailerName: source.name, retailerSku: 'fixture', title: 'Fixture',
    brand: 'Fixture', url: 'https://example.invalid/fixture', canonicalProductId: 'retail-fixture',
    matchConfidence: 'EXACT', priceSourceType: 'LIVE_SCRAPED', observationStatus: 'LIVE_VERIFIED',
    isLiveVerified: true, currentPriceCents: 200, lastObservedAt: '2026-10-26T10:00:00Z',
    status: 'ACTIVE', currency: 'EUR', isAvailable: true, stockStatus: 'IN_STOCK', extractedAt: '2026-10-26T10:00:00Z',
  };
  try {
    await db.collection('retailOffers').doc(offer.id).set(offer);
    let calls = 0;
    const run = await executeRetailCollection('MANUAL', {
      db, sources: [source, { ...source, id: 'public-gr', enabled: false }], offers: [offer],
      fetchOffer: async id => {
        assert.equal(id, source.id);
        calls++;
        return { retailerId: id, success: true, status: 'ACTIVE', httpStatus: 200,
          offers: [{ ...offer, priceCents: 185 }] };
      },
    });
    assert.equal(calls, 1);
    assert.equal(run.totalCollected, 1);
    assert.equal((await db.collection('retailCollectionRuns').doc(run.id).get()).get('totalCollected'), 1);
    assert.equal((await db.collection('retailOffers').doc(offer.id).get()).get('currentPriceCents'), 185);
    assert.equal((await db.collection('retailPriceHistory').where('offerId', '==', offer.id).get()).size, 1);
  } finally { await db.terminate(); }
});

test('emulator retries a partially committed checkpoint without counting the same offer twice', { skip: !host }, async () => {
  const db = connect();
  const sourceRef = db.collection('retailSources').doc(source.id);
  try {
    await sourceRef.set(source);
    const d = { db, source: async () => source };
    const job = await createDiscoveryJob(source.id, { categories: ['SMARTPHONES'] }, d);
    const base = {
      retailerId: source.id, sourceUrl: 'https://example.invalid/fixture', title: 'Synthetic fixture model',
      brand: 'Synthetic', category: 'SMARTPHONES' as const, priceCents: 100, currency: 'EUR' as const,
      isAvailable: true, stockStatus: 'IN_STOCK' as const, extractedAt: new Date().toISOString(),
      isLiveVerified: true, pageNumber: 1,
    };
    const a = { ...base, retailerSku: 'a' };
    const b = { ...base, retailerSku: 'b' };
    const corrupt = db.collection('retailOffers').doc('plaisio-gr__b');
    await corrupt.set({ retailerId: 'other-fixture', retailerSku: 'b' });
    const crawl = async () => summary('COMPLETED', { products: [a, b], totalProductsExtracted: 2 });
    const failed = await executeDiscoveryJobStep(job.id, { ...d, crawl });
    assert.equal(failed.status, 'RETRY_PENDING');
    assert.equal(failed.execution?.errorClass, 'PERSISTENCE');
    assert.equal(failed.progress.offersUpdated, 1);
    const checkpoint = db.collection('retailDiscoveryJobs').doc(job.id);
    assert.deepEqual((await checkpoint.get()).get('execution.committedOfferIds'), ['plaisio-gr__a']);
    const firstRecord = await db.collection('retailPriceHistory').where('offerId', '==', 'plaisio-gr__a').get();
    assert.equal(firstRecord.size, 1);
    await corrupt.delete();
    await checkpoint.update({ 'execution.retryAt': 1 });
    const recovered = await advanceQueuedRetailDiscovery([source.id], { ...d, crawl });
    assert.equal(recovered?.status, 'COMPLETED');
    assert.equal(recovered?.progress.offersUpdated, 2);
    assert.equal(recovered?.execution?.lastSuccessfulCheckpoint, 0);
    const afterRecovery = await firstRecord.docs[0].ref.get();
    assert.ok(afterRecovery.updateTime?.isEqual(firstRecord.docs[0].updateTime!));
    assert.ok((await sourceRef.get()).get('lastCommittedObservationAt'));
  } finally { await db.terminate(); }
});

test('emulator stops transient retries at the configured checkpoint limit', { skip: !host }, async () => {
  const db = connect();
  try {
    await db.collection('retailSources').doc(source.id).set(source);
    const deps = { db, source: async () => source, crawl: async () => summary('FAILED', { failureClass: 'SERVER_ERROR' }) };
    const job = await createDiscoveryJob(source.id, { categories: ['SMARTPHONES'] }, deps);
    const ref = db.collection('retailDiscoveryJobs').doc(job.id);
    for (let expected = 1; expected <= 3; expected++) {
      const result = await executeDiscoveryJobStep(job.id, deps);
      assert.equal(result.execution?.attempts, expected);
      assert.equal(result.status, expected < 3 ? 'RETRY_PENDING' : 'FAILED');
      if (expected < 3) await ref.update({ 'execution.retryAt': 1 });
    }
    assert.equal(await advanceQueuedRetailDiscovery([source.id], deps), null);
    assert.equal((await db.collection('retailPriceHistory').get()).size, 0);
    assert.equal((await db.collection('retailSources').doc(source.id).get()).get('lastCommittedObservationAt'), undefined);
  } finally { await db.terminate(); }
});

test('durable crawler slices a full page, then advances to a validated next page', async t => {
  const { CategoryCrawler } = await import('../src/server/retail/crawlers/categoryCrawler');
  const parse = { extractFromHtml: () => ({ products: Array.from({ length: 53 }, (_, i) => ({
    retailerSku: String(i).padStart(3, '0'),
  })), hasNextPage: true, nextPageUrl: '/phones?page=2' }) };
  t.mock.method(CategoryCrawler as unknown as { getAdapter: () => unknown }, 'getAdapter', () => parse);
  const startUrl = 'https://example.invalid/phones';
  const opts = { simulatedPages: { 1: '<html></html>' }, signal: new AbortController().signal, maxPages: 1, maxProducts: 50, requestDelaySeconds: 1, timeoutSeconds: 3, strategy: 'STATIC_FETCH' as const };
  const first = await CategoryCrawler.crawlCategory(source.id, 'SMARTPHONES', startUrl, opts);
  assert.equal(first.products.length, 50);
  assert.equal(first.nextCursor?.offset, 50);
  const second = await CategoryCrawler.crawlCategory(source.id, 'SMARTPHONES', startUrl, { ...opts, cursor: first.nextCursor });
  assert.deepEqual(second.products.map(item => item.retailerSku), ['050', '051', '052']);
  assert.deepEqual(second.nextCursor, { url: 'https://example.invalid/phones?page=2', page: 2, offset: 0 });
  parse.extractFromHtml = () => ({ products: [{ retailerSku: '050' }], hasNextPage: true, nextPageUrl: '/phones?page=2' });
  assert.equal((await CategoryCrawler.crawlCategory(source.id, 'SMARTPHONES', startUrl, { ...opts, cursor: first.nextCursor })).failureClass, 'SCHEMA_MISMATCH');
  parse.extractFromHtml = () => ({ products: [], hasNextPage: false, nextPageUrl: '' });
  const empty = await CategoryCrawler.crawlCategory(source.id, 'SMARTPHONES', startUrl, { ...opts, simulatedPages: {
    1: '<script type="application/ld+json">{"@type":"ItemList","itemListElement":[]}</script>',
  } });
  assert.equal(empty.status, 'COMPLETED');
  assert.equal((await CategoryCrawler.crawlCategory(source.id, 'SMARTPHONES', startUrl, opts)).failureClass, 'SCHEMA_MISMATCH');
});

test('emulator persists pagination progress, and reports unfinished coverage at the configured cap', { skip: !host }, async () => {
  const db = connect();
  try {
    await db.collection('retailSources').doc(source.id).set(source);
    const firstCursor = { url: 'https://example.invalid/phones?page=2', page: 2, offset: 0 };
    const deps = { db, source: async () => source };
    const job = await createDiscoveryJob(source.id, { categories: ['SMARTPHONES'], maxPages: 2 }, deps);
    const first = await executeDiscoveryJobStep(job.id, { ...deps, crawl: async () => summary('COMPLETED', { nextCursor: firstCursor }) });
    assert.equal(first.status, 'QUEUED');
    assert.equal(first.execution?.checkpoint, 0);
    assert.deepEqual(first.execution?.cursor, firstCursor);
    await db.collection('retailDiscoveryJobs').doc(job.id).update({ 'execution.nextRequestAt': 1 });
    const capped = await advanceQueuedRetailDiscovery([source.id], { ...deps, crawl: async (_id, _cat, _url, opts) => {
      assert.deepEqual(opts.cursor, firstCursor);
      return summary('COMPLETED', { nextCursor: { ...firstCursor, page: 3 } });
    } });
    assert.equal(capped?.execution?.errorClass, 'PAGINATION_LIMIT');
    assert.notEqual(capped?.status, 'COMPLETED');
  } finally { await db.terminate(); }
});

test('emulator resumes an expired all-source run without repeating committed offers', { skip: !host }, async () => {
  const db = connect();
  const old = 'run-interrupted';
  const completeId = 'plaisio-gr__done', pendingId = 'plaisio-gr__pending';
  const makeOffer = (id: string): RetailOffer => ({
    id, retailerId: source.id, retailerName: source.name, retailerSku: id.split('__')[1], title: 'Fixture',
    brand: 'Fixture', url: 'https://example.invalid/item', canonicalProductId: 'retail-fixture',
    matchConfidence: 'EXACT', priceSourceType: 'LIVE_SCRAPED', observationStatus: 'LIVE_VERIFIED',
    isLiveVerified: true, currentPriceCents: 200, lastObservedAt: '2026-10-26T10:00:00Z', status: 'ACTIVE',
    currency: 'EUR', isAvailable: true, stockStatus: 'IN_STOCK', extractedAt: '2026-10-26T10:00:00Z',
  });
  const offers = [makeOffer(completeId), makeOffer(pendingId)];
  const calls: string[] = [];
  const fixture = { db, sources: [source], offers, fetchOffer: async (id: RetailOffer['retailerId'], offer: RetailOffer) => {
    calls.push(offer.id);
    return { retailerId: id, status: 'ACTIVE' as const, success: true, offers: [{ ...offer, priceCents: 185 }] };
  } };
  try {
    await db.collection('retailSources').doc(source.id).set(source);
    await Promise.all(offers.map(offer => db.collection('retailOffers').doc(offer.id).set(offer)));
    await db.collection('retailCollectionRuns').doc(old).set({
      scope: 'ALL_SOURCES_PRICE_REFRESH', status: 'RUNNING', id: old,
      startedAt: '2026-10-26T10:00:00Z', refreshOfferIds: [completeId, pendingId], finishedOfferIds: [completeId], totalCollected: 1,
    });
    await db.collection('retailCollectionLocks').doc('plaisio-gr').set({ kind: 'refresh', runId: old, expiresAt: 1 });
    const resumed = await executeRetailCollection('MANUAL', fixture, old);
    assert.deepEqual(calls, [pendingId]);
    assert.deepEqual(resumed.finishedOfferIds, [pendingId]);
    const original = await db.collection('retailCollectionRuns').doc(old).get();
    assert.equal(original.get('status'), 'TIMED_OUT');
    assert.equal(original.get('continuedBy'), resumed.id);
    assert.equal(original.get('totalCollected'), 1);
    await assert.rejects(executeRetailCollection('MANUAL', fixture, old), /no available continuation/i);
  } finally { await db.terminate(); }
});

test('pilot seed builds idempotent, historical non-live fixtures with persistence explicitly disabled', async () => {
  const { seedPilotCatalog, getMemOffers, getMemPriceHistory } = await import('../src/server/retail/retailPipelineService');
  const initial = await seedPilotCatalog(true, { inMemoryOnly: true });
  const replay = await seedPilotCatalog(true, { inMemoryOnly: true });
  assert.deepEqual(initial, replay);
  assert.ok(initial.offersCount > 0 && initial.historyCount > 0);
  for (const offer of getMemOffers().values()) {
    assert.equal(offer.priceSourceType, 'SEEDED_PILOT');
    assert.equal(offer.isLiveVerified, false);
  }
  for (const history of getMemPriceHistory().values()) {
    assert.equal(history.isLiveVerified, false);
    assert.match(history.dateAthens, /^2025-/);
  }
});

test('retail automation accepts only verified scheduler OIDC, even when an admin key is configured', async () => {
  const { requireRetailSchedulerAuth, setCustomTokenVerifierForTesting } = await import('../src/server/schedulerAuth');
  const names = ['SCHEDULER_SERVICE_ACCOUNT_EMAIL', 'SCHEDULER_TARGET_AUDIENCE', 'ANALYSIS_ADMIN_KEY'] as const;
  const saved = names.map(name => process.env[name]);
  process.env.SCHEDULER_SERVICE_ACCOUNT_EMAIL = 'fixture-scheduler@example.invalid';
  process.env.SCHEDULER_TARGET_AUDIENCE = 'https://example.invalid/scheduler';
  process.env.ANALYSIS_ADMIN_KEY = 'fixture-admin-key';
  setCustomTokenVerifierForTesting(async (token, audience) => ({
    sub: 'fixture-scheduler', iss: 'https://accounts.google.com', aud: audience,
    email: token === 'valid-oidc' ? 'fixture-scheduler@example.invalid' : 'other-account@example.invalid',
    email_verified: true, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 60,
  }));
  try {
    for (const [authorization, expected] of [[undefined, 401], ['Bearer fixture-admin-key', 403], ['Bearer valid-oidc', 200]] as const) {
      let status = 200;
      let authorized = false;
      const response = { status(value: number) { status = value; return this; }, json() {} };
      await requireRetailSchedulerAuth({ headers: { authorization } } as import('express').Request,
        response as unknown as import('express').Response, () => { authorized = true; });
      assert.equal(status, expected);
      assert.equal(authorized, expected === 200);
    }
  } finally {
    setCustomTokenVerifierForTesting(null);
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});
