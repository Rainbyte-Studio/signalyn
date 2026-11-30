import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRetailProviderPreview } from '../src/server/retail/providers/types';
import { CategoryCrawler } from '../src/server/retail/crawlers/categoryCrawler';
import { CrawlerDriver } from '../src/server/retail/crawlers/crawlerDriver';
import { DEFAULT_CATEGORY_URLS, isDeprecatedBrokenCategoryUrl } from '../src/server/retail/retailSourceDefaults';

const context = {
  retailerId: 'public-gr', kind: 'OFFICIAL_API', sourceReference: 'fixture-api',
  collectedAt: '2026-11-30T10:00:00Z', enabled: true, authorized: true,
} as const;
const listing = {
  retailerSku: 'fixture-sku', title: 'Synthetic listing', url: 'https://example.invalid/product',
  currency: 'EUR', priceCents: 12345, gtin: '036000291452', mpn: 'PART-7', brand: 'Synthetic',
  offerScope: 'MARKETPLACE', sellerId: 'fixture-seller', vatTreatment: 'VAT_INCLUDED',
  condition: 'NEW', storage: '256 GB', stockStatus: 'IN_STOCK', isAvailable: true,
  observedAt: '2026-11-30T09:00:00Z',
};

test('normalizes mapped JSON API and feed fixtures without certifying price or inventing fields', () => {
  const result = normalizeRetailProviderPreview({ offers: [listing, { ...listing, sellerId: 'other-seller' }] }, context);
  assert.equal(result.status, 'PREVIEW');
  if (result.status !== 'PREVIEW') return;
  assert.deepEqual(result.offers.map(offer => offer.sellerId), ['fixture-seller', 'other-seller']);
  assert.equal(result.offers[0].ean, '00036000291452');
  assert.equal(result.offers[0].rawGtin, '036000291452');
  assert.equal(result.offers[0].mpn, 'part-7');
  assert.equal(result.offers[0].rawMpn, 'PART-7');
  assert.equal(result.offers[0].vatTreatment, 'VAT_INCLUDED');
  assert.equal(result.offers[0].isLiveVerified, false);
  assert.equal(result.offers[0].observationStatus, 'NO_DATA');
  assert.equal(result.offers[0].observedAt, listing.observedAt);
  const draft = normalizeRetailProviderPreview(JSON.stringify({ offers: [{ ...listing, gtin: '036000291453', brand: undefined,
    isAvailable: undefined, stockStatus: undefined, vatTreatment: undefined, observedAt: undefined }] }), { ...context, kind: 'MERCHANT_FEED' });
  assert.equal(draft.status, 'PREVIEW');
  if (draft.status !== 'PREVIEW') return;
  assert.equal(draft.offers[0].sourceKind, 'MERCHANT_FEED');
  for (const field of ['mpn','ean','brand','isAvailable','vatTreatment','observedAt'] as const) assert.equal(draft.offers[0][field], undefined);
  assert.equal(draft.offers[0].stockStatus, 'UNKNOWN');
});

test('distinguishes disabled, pending approval, denial, rate limits, unsupported data, and valid empty', () => {
  const parse = normalizeRetailProviderPreview;
  assert.equal(parse(null, { ...context, enabled: false }).status, 'DISABLED');
  assert.equal(parse(null, { ...context, authorized: false }).status, 'PROVIDER_APPROVAL_REQUIRED');
  for (const httpStatus of [401, 403]) assert.deepEqual(parse(null, { ...context, httpStatus }), { status: 'ACCESS_DENIED', httpStatus });
  assert.deepEqual(parse(null, { ...context, httpStatus: 429, retryAfterMs: 8000 }), { status: 'RATE_LIMITED', httpStatus: 429, retryAfterMs: 8000 });
  assert.equal(parse('<feed/>', context).status, 'UNSUPPORTED_SCHEMA');
  assert.equal(parse('{broken', context).status, 'MALFORMED');
  assert.equal(parse(null, { ...context, httpStatus: 503 }).status, 'UPSTREAM_ERROR');
  assert.equal(parse({ products: [] }, context).status, 'UNSUPPORTED_SCHEMA');
  assert.equal(parse({ offers: [] }, context).status, 'EMPTY');
  for (const changes of [{ sellerId: undefined }, { currency: 'USD' }, { priceCents: 0 }, { priceCents: 10.2 },
    { retailerSku: undefined }, { url: 'https://example.invalid/?private=fixture' }, { observedAt: '2026-11-30T11:00:00Z' }]) {
    assert.equal(parse({ offers: [{ ...listing, ...changes }] }, context).status, 'MALFORMED');
  }
  assert.equal(parse({ offers: [listing, listing] }, context).status, 'MALFORMED');
});

test('Public AUDIO uses the owner-approved URL and leaves saved AUDIO URLs alone', () => {
  const audio = DEFAULT_CATEGORY_URLS['public-gr'].AUDIO;
  assert.equal(audio, 'https://www.public.gr/cat/aksesoyar/tablet/bluetooth');
  assert.equal(isDeprecatedBrokenCategoryUrl('public-gr', 'AUDIO', audio), false);
  assert.equal(isDeprecatedBrokenCategoryUrl('public-gr', 'AUDIO', 'https://www.public.gr/cat/ihos/akoustika/akoystika-kefalis'), false);
  assert.equal(isDeprecatedBrokenCategoryUrl('public-gr', 'AUDIO', 'https://www.public.gr/cat/ixos-kai-eikona/akoustika'), false);
});

test('a mocked Public dynamic denial or rate limit stops discovery before alternate extraction', async t => {
  t.mock.method(CrawlerDriver, 'fetchPage', async () => ({
    httpStatus: 200, html: '<html><body></body></html>', serverHeader: 'Fixture', durationMs: 0, isTerminalBlocked: false,
  }));
  t.mock.method(CrawlerDriver, 'tryBrowserRender', async () => { assert.fail('Browser fallback after refusal'); });
  let status = 401;
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return new Response('', { status, headers: { 'Retry-After': '9' } });
  });
  for (status of [401, 403, 429]) {
    const result = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', DEFAULT_CATEGORY_URLS['public-gr'].AUDIO,
      { maxPages: 2, maxProducts: 10, requestDelaySeconds: 1, timeoutSeconds: 3, strategy: 'AUTO' });
    assert.equal(result.status, status === 429 ? 'FAILED' : 'ACCESS_BLOCKED');
    assert.equal(result.httpStatus, status);
    assert.equal(result.products.length, 0);
    if (status === 429) assert.equal(result.retryAfterMs, 9000);
  }
  assert.equal(requests, 3);
});

test('mocked Angular and Next.js payloads preserve pagination and unknown stock', async t => {
  const { PublicCrawlerAdapter } = await import('../src/server/retail/crawlers/publicCrawlerAdapter');
  const { KotsovolosCrawlerAdapter } = await import('../src/server/retail/crawlers/kotsovolosCrawlerAdapter');
  const angular = { products: [{ id: 'fixture-a', sku: {
    displayName: 'Synthetic headphones', url: '/product/fixture-a', priceInfoDto: { salePrice: 25 },
  }}], totalCount: 30 };
  const next = { catalogEntryView: [{ partNumber: 'fixture-b', name: 'Synthetic headphones', price_EUR: 29,
    UserData: [{ seo_url: '/product/fixture-b' }] }], recordSetTotal: 30, recordSetStartNumber: 0, recordSetCount: 1 };
  const responses = [Response.json(angular), Response.json({ rules: [] }), Response.json(next)];
  t.mock.method(globalThis, 'fetch', async () => {
    const response = responses.shift();
    assert.ok(response, 'Unexpected fixture request');
    return response;
  });
  const a = await new PublicCrawlerAdapter().extractDynamicFromPage(DEFAULT_CATEGORY_URLS['public-gr'].AUDIO, '', 'AUDIO', 1, 3);
  assert.equal(a.products[0].stockStatus, 'UNKNOWN');
  assert.equal(a.products[0].isAvailable, false);
  assert.equal(a.products[0].priceCents, 2500);
  assert.ok(a.hasNextPage && a.nextPageUrl);
  const html = '<script id="__NEXT_DATA__">{"props":{"pageProps":{"pageType":"listPage","catalogIdPLP":"fixture-cat"}}}</script>';
  const b = await new KotsovolosCrawlerAdapter().extractDynamicFromPage(DEFAULT_CATEGORY_URLS['kotsovolos-gr'].AUDIO, html, 'AUDIO', 1, 3);
  assert.equal(b.products[0].stockStatus, 'UNKNOWN');
  assert.equal(b.products[0].isAvailable, false);
  assert.equal(b.products[0].priceCents, 2900);
  assert.ok(b.hasNextPage && b.nextPageUrl);
  assert.equal(responses.length, 0);
});

test('static HTTP 429 stops before requesting another category page', async t => {
  const fetchPage = t.mock.method(CrawlerDriver, 'fetchPage', async () => ({
    httpStatus: 429, retryAfterMs: 9000, failureClass: 'RATE_LIMITED', isTerminalBlocked: false,
  }));
  const result = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', DEFAULT_CATEGORY_URLS['public-gr'].AUDIO,
    { maxPages: 2, maxProducts: 10, requestDelaySeconds: 1, timeoutSeconds: 3, strategy: 'AUTO' });
  assert.equal(fetchPage.mock.callCount(), 1);
  assert.equal(result.status, 'FAILED');
  assert.equal(result.failureClass, 'RATE_LIMITED');
  assert.equal(result.retryAfterMs, 9000);
});

test('durable Public page checkpoints consume a structured payload without extra transport', async t => {
  let response: () => Response;
  t.mock.method(globalThis, 'fetch', async () => response());
  const url = DEFAULT_CATEGORY_URLS['public-gr'].AUDIO;
  const products = Array.from({ length: 7 }, (_, i) => ({ id: 'fixture-' + i, sku: {
    displayName: 'Synthetic audio item ' + i, url: '/product/fixture-' + i, priceInfoDto: { salePrice: 25 },
  }}));
  const options = { signal: new AbortController().signal, maxPages: 2, maxProducts: 5,
    requestDelaySeconds: 1, timeoutSeconds: 3, strategy: 'AUTO' as const,
  };
  response = () => Response.json({ products, totalCount: 30 });
  const first = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', url, options);
  assert.equal(first.products.length, 5);
  assert.equal(first.nextCursor?.offset, 5);
  assert.ok(first.nextCursor?.signature);
  const resumed = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', url, { ...options, cursor: first.nextCursor });
  assert.deepEqual(resumed.products.map(product => product.retailerSku), ['fixture-5', 'fixture-6']);
  assert.equal(resumed.nextCursor?.page, 2);
  const empty = '<script type="application/ld+json">{"@type":"ItemList","itemListElement":[],"numberOfItems":0}</script>';
  response = () => new Response(empty, { headers: { 'Content-Type': 'text/html' } });
  const changed = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', url,
    { ...options, cursor: first.nextCursor });
  assert.equal(changed.status, 'FAILED');
  assert.equal(changed.failureClass, 'SCHEMA_MISMATCH');
  const explicitlyEmpty = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', url,
    options);
  assert.equal(explicitlyEmpty.status, 'COMPLETED');
  assert.equal(explicitlyEmpty.products.length, 0);
  response = () => new Response(' '.repeat(4 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'text/html' } });
  const oversized = await CategoryCrawler.crawlCategory('public-gr', 'AUDIO', url, options);
  assert.equal(oversized.status, 'FAILED');
  assert.equal(oversized.failureClass, 'MALFORMED_RESPONSE');
});

test('all three category parsers forward explicit JSON-LD identity and price fields', () => {
  const roots = { 'public-gr': 'https://www.public.gr', 'kotsovolos-gr': 'https://www.kotsovolos.gr', 'plaisio-gr': 'https://www.plaisio.gr' } as const;
  for (const retailerId of ['public-gr', 'kotsovolos-gr', 'plaisio-gr'] as const) {
    const productUrl = roots[retailerId] + '/product/fixture';
    const html = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'Product', name: 'Fixture headphones', sku: 'fixture-a', url: productUrl,
      brand: { name: 'Fixture' }, gtin12: '036000291452', mpn: 'FIXTURE-MPN',
      offers: { '@type': 'Offer', price: '24.95', priceCurrency: 'EUR' },
    }) + '</script>';
    const result = CategoryCrawler.getAdapter(retailerId).extractFromHtml(DEFAULT_CATEGORY_URLS[retailerId].AUDIO, html, 'AUDIO', 1);
    assert.equal(result.products.length, 1, retailerId);
    const item = result.products[0];
    assert.equal(item.retailerSku, 'fixture-a');
    assert.equal(item.sourceUrl, productUrl);
    assert.equal(item.priceCents, 2495);
    assert.equal(item.ean, '036000291452');
    assert.equal(item.mpn, 'FIXTURE-MPN');
    assert.equal(item.stockStatus, 'UNKNOWN');
  }
});
