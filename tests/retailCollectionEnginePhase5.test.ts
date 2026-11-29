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
