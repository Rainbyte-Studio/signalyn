import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response as ExpressResponse } from 'express';
import { requireStrictAdminUser } from '../src/server/authMiddleware';
import { readFileSync } from 'node:fs';
import { diagnoseRetailSourceReadOnly } from '../src/server/retail/retailSourceService';
import { DEFAULT_CATEGORY_URLS } from '../src/server/retail/retailSourceDefaults';
import { PILOT_RETAIL_SOURCES } from '../src/server/retail/pilotCatalog';
import { CrawlerDriver } from '../src/server/retail/crawlers/crawlerDriver';

const url = 'https://www.public.gr/cat/aksesoyar/tablet/bluetooth';
const source = PILOT_RETAIL_SOURCES.find(source => source.id === 'public-gr')!;
const approvals = (approvedUrl = url, expiresAt = '2099-01-01T00:00:00Z') =>
  JSON.stringify([{ retailerId: source.id, url: approvedUrl, evidenceId: 'fixture-approval', expiresAt }]);
const probe = (signal = new AbortController().signal) => diagnoseRetailSourceReadOnly(source, 'AUDIO', signal, approvals());
const html = (value: string) => new Response(value, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

test('strict administrator route is separate from the operational writer and scheduler', () => {
  const server = readFileSync('server.ts', 'utf8');
  assert.match(server, /app\.post\('\/api\/retail\/sources\/:id\/read-only-test', requireStrictAdminUser/);
  const route = server.split("'/api/retail/sources/:id/read-only-test'")[1].split('// Test Retailer Connection')[0];
  assert.match(route, /diagnoseRetailSourceReadOnly\(source, category, cancellation.signal\)/);
  assert.match(route, /res.once\('close', cancel\)/);
  assert.doesNotMatch(route, /withLegacyRetailWriter|testRetailSourceConnection|collectTargetedRetailer|schedule/);
  assert.match(server, /withLegacyRetailWriter\(\(\) => testRetailSourceConnection/);
});

test('missing, expired and mismatched approval or unsupported origin never touches transport', async t => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected network'));
  const signal = new AbortController().signal;
  assert.equal(DEFAULT_CATEGORY_URLS['public-gr'].AUDIO, url);
  for (const config of ['[]', '{invalid', approvals(url, '2000-01-01'), approvals(url + '?different=1')]) {
    const result = await diagnoseRetailSourceReadOnly(source, 'AUDIO', signal, config);
    assert.equal(result.failure, 'AUTHORIZATION_REQUIRED');
    assert.equal(result.httpStatus, undefined);
    assert.equal(result.sourceUrl, url);
  }
  const override = (address: string) => ({ ...source, categoryEndpoints: {
    ...source.categoryEndpoints!, AUDIO: { ...source.categoryEndpoints!.AUDIO, url: address },
  } });
  for (const invalid of ['https://public.gr.example.invalid/audio', 'https://www.public.gr:8443/audio', url + '#fragment']) {
    assert.equal((await diagnoseRetailSourceReadOnly(override(invalid), 'AUDIO', signal, approvals(invalid))).failure, 'CONFIGURATION');
  }
  assert.equal((await diagnoseRetailSourceReadOnly({ ...source, enabled: false }, 'AUDIO', signal, approvals())).failure, 'DISABLED');
});

test('approved saved override performs one bounded request, with read-only redacted evidence', async t => {
  const saved = url + '?fixture=redirected';
  const configured = { ...source, categoryEndpoints: { ...source.categoryEndpoints!,
    AUDIO: { ...source.categoryEndpoints!.AUDIO, url: saved, isManuallyConfigured: true } },
    lastCommittedObservationAt: '2026-10-26T12:00:00Z' };
  const baseline = structuredClone(configured);
  const page = '<script type="application/ld+json">' + JSON.stringify({
    '@type': 'Product', name: 'Fixture headphones', sku: 'fixture-a', url: 'https://www.public.gr/product/fixture',
    gtin12: '036000291452', offers: { '@type': 'Offer', price: '24.95', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' },
  }) + '</script>';
  const transport = t.mock.method(globalThis, 'fetch', async (target: string, init: RequestInit) => {
    assert.equal(target, saved);
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal);
    return html(page);
  });
  const result = await diagnoseRetailSourceReadOnly(configured, 'AUDIO', new AbortController().signal, approvals(saved));
  assert.equal(result.authorization, 'AUTHORIZED');
  assert.equal(result.schema, 'SUPPORTED');
  assert.equal(result.extractionMethod, 'JSON_LD');
  assert.equal(result.sourceUrl, url);
  assert.equal(result.contentType, 'text/html');
  assert.equal(result.responseBytes, Buffer.byteLength(page));
  assert.equal(result.productCount, 1);
  assert.equal(result.priceDetected, true);
  assert.equal(result.identifierDetected, true);
  assert.equal(result.availabilityDetected, true);
  assert.equal(transport.mock.callCount(), 1);
  assert.deepEqual(configured, baseline);
  assert.doesNotMatch(JSON.stringify(result), /24\.95|fixture-a|redirected|fixture-approval|liveVerified|lastCommitted/);
});

test('redirect, access refusal and rate limit remain terminal with no unsupported attribution', async t => {
  let status = 302;
  const transport = t.mock.method(globalThis, 'fetch', async () => new Response('fixture', {
    status, headers: { location: 'https://example.invalid/', server: 'UnverifiedHeader', 'retry-after': '3' },
  }));
  for (status of [302, 401, 403, 429]) {
    const result = await probe();
    assert.equal(result.httpStatus, status);
    assert.equal(result.failure, status === 302 ? 'REDIRECT_REJECTED' : status === 429 ? 'RATE_LIMITED' : 'ACCESS_DENIED');
    assert.equal(result.schema, 'UNKNOWN');
    assert.equal(result.productCount, undefined);
    assert.doesNotMatch(JSON.stringify(result), /UnverifiedHeader|example\.invalid|Akamai|WAF|IP block/i);
    if (status === 429) assert.equal(result.retryAfterMs, 3000);
  }
  assert.equal((await probe()).failure, 'RATE_LIMITED');
  assert.equal(transport.mock.callCount(), 4);
  // Advance the clock so following cases can continue without issuing a live request.
  const clock = Date.now;
  t.mock.method(Date, 'now', () => clock() + 4000);
  assert.equal((await probe()).httpStatus, 429);
  assert.equal(transport.mock.callCount(), 5);
});

test('classifies unsupported media, schema mismatch, and explicit empty HTML separately', async t => {
  const responses = [
    new Response('opaque', { headers: { 'Content-Type': 'application/octet-stream' } }),
    html('<html><body>Fixture shell</body></html>'),
    html('<script type="application/ld+json">{"@type":"ItemList","itemListElement":[],"numberOfItems":0}</script>'),
  ];
  const transport = t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  const retailer = PILOT_RETAIL_SOURCES.find(source => source.id === 'kotsovolos-gr')!;
  const run = () => diagnoseRetailSourceReadOnly(retailer, 'AUDIO', new AbortController().signal,
    JSON.stringify([{ retailerId: retailer.id, url: retailer.categoryEndpoints!.AUDIO.url, evidenceId: 'fixture', expiresAt: '2099-01-01' }]));
  assert.equal((await run()).failure, 'UNSUPPORTED_RESPONSE');
  assert.equal((await run()).failure, 'SCHEMA_MISMATCH');
  const result = await run();
  assert.equal(result.schema, 'VALID_EMPTY');
  assert.equal(result.productCount, 0);
  assert.equal(result.priceDetected, false);
  assert.equal(transport.mock.callCount(), 3);
});

test('the request deadline cancels a slow response body and preserves observed HTTP metadata', async t => {
  const timeout = AbortSignal.timeout;
  const deadline = t.mock.method(AbortSignal, 'timeout', (ms: number) => timeout(ms === 12000 ? 15 : ms));
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    cancel() { cancelled = true; },
  }), { headers: { 'Content-Type': 'text/html' } }));
  const keepAlive = setTimeout(() => {}, 100);
  try {
    const retailer = PILOT_RETAIL_SOURCES.find(source => source.id === 'plaisio-gr')!;
    const result = await diagnoseRetailSourceReadOnly(retailer, 'AUDIO', new AbortController().signal,
      JSON.stringify([{ retailerId: retailer.id, url: retailer.categoryEndpoints!.AUDIO.url, evidenceId: 'fixture', expiresAt: '2099-01-01' }]));
    assert.equal(deadline.mock.calls[0].arguments[0], 12000);
    assert.equal(result.failure, 'TIMEOUT');
    assert.equal(result.httpStatus, 200);
    assert.equal(result.contentType, 'text/html');
    assert.equal(cancelled, true);
  } finally {
    clearTimeout(keepAlive);
  }
});

test('bounded driver cuts off oversized streamed bodies and responds to external cancellation', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    pull(controller) { reads++; controller.enqueue(new Uint8Array(1024 * 1024)); },
  }, { highWaterMark: 0 }), { headers: { 'Content-Type': 'text/html' } }));
  const large = await CrawlerDriver.fetchPage(url, 'STATIC_FETCH', 12, new AbortController().signal, true);
  assert.equal(large.failureClass, 'MALFORMED_RESPONSE');
  assert.equal(large.html, undefined);
  assert.equal(reads, 5);
  const cancel = new AbortController();
  cancel.abort();
  const stopped = await CrawlerDriver.fetchPage(url, 'STATIC_FETCH', 12, cancel.signal, true);
  assert.equal(stopped.failureClass, 'TIMEOUT');
  assert.equal(reads, 5);
});

test('strict middleware rejects anonymous access and service admin keys before executing the probe', async () => {
  const originalKey = process.env.ANALYSIS_ADMIN_KEY;
  process.env.ANALYSIS_ADMIN_KEY = 'fixture-service-key';
  try {
    for (const [authorization, expected] of [[undefined, 401], ['Bearer fixture-service-key', 403]] as const) {
      let status: number | undefined;
      const req = { headers: { authorization }, ip: 'fixture-diagnostic-admin-test' } as unknown as Request;
      const res = { status(code: number) { status = code; return this; }, json() {} } as unknown as ExpressResponse;
      await requireStrictAdminUser(req, res, () => assert.fail('Probe ran without a Firebase administrator session'));
      assert.equal(status, expected);
    }
  } finally {
    if (originalKey === undefined) delete process.env.ANALYSIS_ADMIN_KEY;
    else process.env.ANALYSIS_ADMIN_KEY = originalKey;
  }
});

test('emulator retains source freshness and creates no operational documents during a read-only diagnostic',
  { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async t => {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST!, /^127\.0\.0\.1:\d+$/);
    const { initializeApp, deleteApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = initializeApp({ projectId: 'demo-signalyn' }, 'read-only-diagnostic-fixture');
    const store = getFirestore(app);
    const sourceRef = store.collection('retailSources').doc('read-only-diagnostic-fixture');
    const fixture = { ...source, lastCommittedObservationAt: '2026-10-26T12:00:00Z' };
    try {
      await sourceRef.set(fixture);
      const snapshot = async () => {
        const collections = (await store.listCollections()).sort((a, b) => a.id.localeCompare(b.id));
        return Promise.all(collections.map(async collection => [
          collection.id, (await collection.get()).docs.map(doc => [doc.id, doc.updateTime.toMillis()]),
        ]));
      };
      const before = await snapshot();
      t.mock.method(globalThis, 'fetch', async () => html('<html><body>Fixture shell</body></html>'));
      // Use a different retailer from the rate-limit case so no wall clock wait is required.
      const retailer = PILOT_RETAIL_SOURCES.find(source => source.id === 'plaisio-gr')!;
      const permitted = JSON.stringify([{ retailerId: retailer.id, url: retailer.categoryEndpoints!.AUDIO.url,
        evidenceId: 'fixture', expiresAt: '2099-01-01' }]);
      assert.equal((await diagnoseRetailSourceReadOnly(retailer, 'AUDIO', new AbortController().signal, permitted)).failure, 'SCHEMA_MISMATCH');
      assert.deepEqual(await snapshot(), before);
      assert.equal((await sourceRef.get()).data()?.lastCommittedObservationAt, fixture.lastCommittedObservationAt);
    } finally {
      await sourceRef.delete();
      await deleteApp(app);
    }
  });
