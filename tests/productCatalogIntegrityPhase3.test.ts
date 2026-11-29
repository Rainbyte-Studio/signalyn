import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import type { Product, ProductVerification } from '../src/types';
import { requireStrictAdminUser } from '../src/server/authMiddleware';
import { CANONICAL_PRODUCTS_REGISTRY, generateCanonicalProductId, inspectCanonicalProductCatalog, resolveProductSafe } from '../src/services/canonicalEntities';
import { getProductCatalogStatistics, productVerificationStatus } from '../src/services/productAuditRegistry';
import {
  linkEntityReviewToExisting, promoteEntityReviewToProduct, recordProductVerification,
} from '../src/server/entityResolution/entityReviewService';

const product = (overrides: Partial<Product> = {}): Product => ({
  id: 'prod-fixture-phone', name: 'Synthetic catalog model', companyId: 'comp-huawei',
  category: 'Smartphones', aliases: [], active: true, lifecycle: 'RELEASED', ...overrides,
});
const evidence = (overrides: Partial<ProductVerification> = {}): ProductVerification => ({
  id: 'test-decision', productId: product().id, claim: 'COMMERCIAL_RELEASE', evidenceType: 'MANUFACTURER',
  scope: 'GLOBAL', source: 'Synthetic test source', sourceId: 'fixture-source',
  decision: 'VERIFIED', verifiedAt: '2026-10-01T00:00:00Z', reviewedBy: 'fixture-reviewer',
  provenance: 'Synthetic fixture', claimAttested: true, ...overrides,
});

test('dynamic release needs verified claim evidence and stays independent of Greek availability', () => {
  const legacy = product({ evidenceType: 'OFFICIAL_PRODUCT_PORTAL', evidenceRationale: 'Legacy prose cannot independently establish a verified release.' });
  assert.equal(productVerificationStatus(legacy).audited, false);
  assert.equal(getProductCatalogStatistics([legacy]).verifiedActive, 0);
  const released = product({ verificationRecords: [evidence()] });
  assert.equal(productVerificationStatus(released).audited, true);
  assert.equal(getProductCatalogStatistics([released]).verifiedActive, 1);
  assert.equal(getProductCatalogStatistics([{ ...released, active: false }]).verifiedActive, 0);
  assert.equal(productVerificationStatus(released).greekMarket, 'UNKNOWN');
  const listing = evidence({ id: 'listing', claim: 'RETAIL_LISTING', evidenceType: 'RETAILER', scope: 'GR' });
  assert.equal(productVerificationStatus(product({ verificationRecords: [listing] })).greekMarket, 'UNKNOWN');
  assert.equal(productVerificationStatus(product({ verificationRecords: [listing] })).verifiedActive, false);
  const stock = evidence({ id: 'stock', claim: 'RETAIL_STOCK', evidenceType: 'RETAILER', scope: 'GR' });
  assert.equal(productVerificationStatus(product({ verificationRecords: [stock] })).greekMarket, 'UNKNOWN');
  const greek = evidence({ id: 'market', claim: 'MARKET_AVAILABILITY', evidenceType: 'RETAILER', scope: 'GR' });
  assert.equal(productVerificationStatus(product({ verificationRecords: [greek] })).greekMarket, 'RETAIL_CONFIRMED');
  assert.equal(productVerificationStatus(product({ verificationRecords: [greek] })).verifiedActive, false);
  const rejected = evidence({ id: 'rejection', decision: 'REJECTED', verifiedAt: '2026-10-02T00:00:00Z' });
  assert.equal(productVerificationStatus(product({ verificationRecords: [evidence(), rejected] })).verifiedActive, false);
});

test('unattested, duplicate and equally timed conflicting decisions fail closed', () => {
  const approved = evidence();
  const rejected = evidence({ id: 'rejected', decision: 'REJECTED' });
  for (const decisions of [[approved, rejected], [rejected, approved], [approved, approved],
    [evidence({ claimAttested: undefined, sourceUrl: 'https://example.invalid/' })],
    [evidence({ evidenceType: 'RETAILER' })], [evidence({ scope: 'GR' })]]) {
    assert.equal(productVerificationStatus(product({ verificationRecords: decisions })).verifiedActive, false);
  }
  assert.equal(productVerificationStatus(product({ verificationRecords: [approved, approved] })).invalidRecords, 2);
});

test('Phase 1 fixture produces 13 findings, eight unaudited entries and no inflated KPI', () => {
  const fixtures = Array.from({ length: 8 }, (_, i) => product({
    id: 'prod-fixture-' + i, name: 'Synthetic model ' + i, lifecycle: i < 5 ? 'RELEASED' : 'UNKNOWN',
  }));
  const { report } = inspectCanonicalProductCatalog(fixtures);
  const baseline = inspectCanonicalProductCatalog([]).report;
  assert.equal(report.findings.length - baseline.findings.length, 13);
  assert.equal(report.affectedRecordCount - baseline.affectedRecordCount, 8);
  assert.equal(report.totalProducts - report.auditedProductsCount, 8);
  assert.equal(report.verifiedActiveCount, baseline.verifiedActiveCount);
});

test('pre-merge inspection distinguishes compatible overlays, duplicate records and conflicting identities', () => {
  const original = CANONICAL_PRODUCTS_REGISTRY[0];
  const together = inspectCanonicalProductCatalog([{ ...original, aliases: [...original.aliases, 'Synthetic overlay alias'] }]);
  assert.ok(together.products.find(p => p.id === original.id)?.aliases.includes('Synthetic overlay alias'));
  assert.ok(!together.report.findings.some(f => f.productId === original.id));
  const conflicting = inspectCanonicalProductCatalog([
    { ...original, companyId: 'comp-apple' }, { ...original, category: 'Laptops' },
    product({ id: 'bad-id', catalogDocumentId: 'another-key' }),
  ]);
  for (const rule of ['MANUFACTURER_CONFLICT', 'CATEGORY_CONFLICT', 'RAW_DUPLICATE_ID', 'INVALID_RAW_ID']) {
    assert.ok(conflicting.report.findings.some(f => f.rule === rule), rule);
  }
  assert.equal(conflicting.products.find(p => p.id === original.id)?.companyId, original.companyId);
  assert.ok(!conflicting.products.some(p => p.id === 'bad-id'));
});

test('shared exact alias stays ambiguous until manufacturer context disambiguates', () => {
  const first = product({ aliases: ['Synthetic Shared'] });
  const second = product({ id: 'prod-fixture-other', name: 'Another synthetic model', companyId: 'comp-apple', aliases: ['synthetic-shared'] });
  const result = resolveProductSafe('Synthetic Shared', 'Smartphones', [first, second]);
  assert.deepEqual(result.ambiguousProductIds, [first.id, second.id].sort());
  assert.equal(result.matchedProduct, undefined);
  assert.equal(resolveProductSafe('Synthetic Shared', 'Smartphones', [first, second], first.companyId).matchedProduct?.id, first.id);
  assert.ok(inspectCanonicalProductCatalog([first, second]).report.findings.some(f => f.rule === 'AMBIGUOUS_ALIAS'));
  assert.ok(inspectCanonicalProductCatalog([first, { ...second, companyId: first.companyId }]).report.findings.some(f => f.rule === 'ALIAS_COLLISION'));
});

test('hierarchy accepts a family parent and flags a reversed relationship', () => {
  const family = product({ id: 'prod-fixture-family', name: 'Synthetic Family', entityLevel: 'PRODUCT_FAMILY' });
  const series = product({ id: 'prod-fixture-series', name: 'Synthetic Series', entityLevel: 'PRODUCT_SERIES', parentProductId: family.id });
  const report = inspectCanonicalProductCatalog([{ ...family, parentProductId: series.id }, series]);
  assert.equal(report.products.find(p => p.id === series.id)?.entryType, 'PRODUCT_SERIES');
  assert.deepEqual(report.report.findings.filter(f => f.rule === 'INVALID_HIERARCHY').map(f => f.productId), [family.id]);
});

test('product mutation routes require strict administrator identity', async () => {
  const server = readFileSync('server.ts', 'utf8');
  for (const path of ['product-reviews/:id/link', 'product-reviews/:id/promote', 'products/:id/verification']) {
    assert.ok(server.includes("app.post('/api/catalog/" + path + "', requireStrictAdminUser"));
  }
  let status: number | undefined;
  const response = {
    status(value: number) { status = value; return this; },
    json() { return this; },
  };
  await requireStrictAdminUser({ headers: {}, ip: '127.0.0.101' } as Request,
    response as unknown as Response, () => assert.fail('Unauthenticated product mutation reached handler'));
  assert.equal(status, 401);
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('emulator verifies atomic catalog decisions, race protection and idempotent evidence', {
  skip: !/^127\.0\.0\.1:\d+$/.test(emulator || ''),
}, async () => {
  const { initializeApp, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const dbName = 'catalogphase3-' + randomUUID();
  const app = initializeApp({ projectId: 'demo-signalyn' }, dbName);
  const db = getFirestore(app, dbName);
  const reviews = db.collection('entityReview');
  const products = db.collection('products');
  const base = CANONICAL_PRODUCTS_REGISTRY[0];
  const data = {
    type: 'PRODUCT', detectedName: 'Synthetic fixture only alias', category: base.category,
    articleId: 'fixture-article', articleTitle: 'Synthetic', status: 'PENDING',
    createdAt: new Date().toISOString(), confidence: 0.7,
  };
  const createReview = (id: string, fields = {}) => reviews.doc(id).set({ ...data, ...fields, id });
  try {
    await createReview('link');
    const link = { entityType: 'PRODUCT', canonicalId: base.id, canonicalName: 'ignored client label', addAlias: true } as const;
    const linked = await linkEntityReviewToExisting('link', link, 'fixture-reviewer', db);
    const replay = await linkEntityReviewToExisting('link', link, 'fixture-reviewer', db);
    assert.equal(replay.review.resolvedAt, linked.review.resolvedAt);
    assert.equal((await reviews.doc('link').get()).get('canonicalId'), base.id);
    assert.equal((await reviews.doc('link').get()).get('resolvedBy'), 'fixture-reviewer');
    assert.deepEqual((await products.doc(base.id).get()).get('aliases'), [...base.aliases, data.detectedName]);

    await createReview('invalid', { category: 'Laptops' });
    await assert.rejects(linkEntityReviewToExisting('invalid', link, 'fixture-reviewer', db), /category/);
    assert.equal((await reviews.doc('invalid').get()).get('status'), 'PENDING');
    assert.deepEqual((await products.doc(base.id).get()).get('aliases'), [...base.aliases, data.detectedName]);

    const promotion = {
      name: 'Synthetic promotion fixture family', companyId: base.companyId, category: base.category,
      lifecycle: 'RELEASED', entityLevel: 'PRODUCT_FAMILY', aliases: ['Synthetic promotion fixture alias'],
    } as const;
    const input = { ...promotion, aliases: [...promotion.aliases] };
    await Promise.all([createReview('race-a'), createReview('race-b')]);
    const attempts = await Promise.allSettled(['race-a', 'race-b'].map(id =>
      promoteEntityReviewToProduct(id, input, 'fixture-reviewer', db)));
    assert.equal(attempts.filter(attempt => attempt.status === 'fulfilled').length, 1);
    assert.equal(attempts.filter(attempt => attempt.status === 'rejected').length, 1);
    const winner = attempts[0].status === 'fulfilled' ? 'race-a' : 'race-b';
    const loser = winner === 'race-a' ? 'race-b' : 'race-a';
    const promoted = await promoteEntityReviewToProduct(winner, input, 'fixture-reviewer', db);
    assert.equal(promoted.product.entryType, 'PRODUCT_FAMILY');
    assert.equal((await reviews.doc(loser).get()).get('status'), 'PENDING');
    assert.equal(productVerificationStatus(promoted.product).verifiedActive, false);

    await createReview('series');
    const series = await promoteEntityReviewToProduct('series', {
      ...input, aliases: [], name: 'Synthetic promotion fixture series', entityLevel: 'PRODUCT_SERIES',
    }, 'fixture-reviewer', db);
    assert.equal(series.product.entryType, 'PRODUCT_SERIES');

    await createReview('persist-failure');
    const blockedName = 'Synthetic occupied persistence fixture';
    const occupiedId = generateCanonicalProductId(base.companyId, blockedName);
    await products.doc(occupiedId).set({ id: 'prod-fixture-mismatched-field' });
    await assert.rejects(promoteEntityReviewToProduct('persist-failure', { ...input, aliases: [], name: blockedName },
      'fixture-reviewer', db));
    assert.equal((await reviews.doc('persist-failure').get()).get('status'), 'PENDING');
    assert.equal((await products.doc(occupiedId).get()).get('id'), 'prod-fixture-mismatched-field');

    const aliasNames = ['Synthetic concurrent alias one', 'Synthetic concurrent alias two'];
    await Promise.all(aliasNames.map((detectedName, index) => createReview('alias-' + index, { detectedName })));
    await Promise.all(aliasNames.map((_, index) => linkEntityReviewToExisting('alias-' + index, link, 'fixture-reviewer', db)));
    const updatedAliases = (await products.doc(base.id).get()).get('aliases') as string[];
    assert.ok(aliasNames.every(alias => updatedAliases.includes(alias)));

    const release = evidence({ productId: promoted.product.id });
    await assert.rejects(recordProductVerification(promoted.product.id, { ...release, claimAttested: undefined }, 'fixture-reviewer', db));
    const expected = await recordProductVerification(promoted.product.id, release, 'fixture-reviewer', db);
    assert.deepEqual(await recordProductVerification(promoted.product.id, release, 'fixture-reviewer', db), expected);
    assert.equal(expected.reviewedBy, 'fixture-reviewer');
    assert.notEqual(expected.verifiedAt, release.verifiedAt);
    await assert.rejects(recordProductVerification(promoted.product.id, { ...release, source: 'different' }, 'fixture-reviewer', db), /already in use/);
    const stored = (await products.doc(promoted.product.id).get()).data() as Product;
    assert.equal(stored.verificationRecords?.length, 1);
    assert.equal(productVerificationStatus(stored).verifiedActive, true);

    const discontinued = evidence({
      id: 'discontinued', productId: promoted.product.id, claim: 'DISCONTINUATION',
    });
    await assert.rejects(recordProductVerification(promoted.product.id,
      { ...discontinued, lifecycle: 'RELEASED' }, 'fixture-reviewer', db), /compatible claim/);
    const transition = { ...discontinued, lifecycle: 'DISCONTINUED' } as const;
    const transitionRecord = await recordProductVerification(promoted.product.id, transition, 'fixture-reviewer', db);
    assert.deepEqual(await recordProductVerification(promoted.product.id, transition, 'fixture-reviewer', db), transitionRecord);
    const ended = (await products.doc(promoted.product.id).get()).data() as Product;
    assert.equal(ended.lifecycle, 'DISCONTINUED');
    assert.equal(ended.verificationRecords?.length, 2);
    assert.equal(productVerificationStatus(ended).verifiedActive, false);

    const anonymousStatus = await new Promise<number | undefined>((resolve, reject) => {
      const body = JSON.stringify({ fields: { id: { stringValue: 'prod-fixture-unauthorized' },
        name: { stringValue: 'Fixture' }, companyId: { stringValue: 'comp-huawei' } } });
      const req = request('http://' + emulator + '/v1/projects/demo-signalyn/databases/(default)/documents/products?documentId=prod-fixture-unauthorized',
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
        res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(body);
    });
    assert.equal(anonymousStatus, 403);

    await createReview('tombstoned', { articleId: 'deleted-catalog-fixture' });
    await db.doc('system/deletedArticleTombstones/items/deleted-catalog-fixture').set({ deletedAt: new Date().toISOString() });
    await assert.rejects(linkEntityReviewToExisting('tombstoned', link, 'fixture-reviewer', db), /ARTICLE_DELETED/);
    assert.equal((await reviews.doc('tombstoned').get()).get('status'), 'PENDING');

    const { initializeApp: initClient, deleteApp: deleteClient } = await import('firebase/app');
    const { connectFirestoreEmulator, getFirestore: getClientDb, doc, setDoc, updateDoc, terminate } = await import('firebase/firestore');
    const clients = ['analyst', 'admin'].map(role => {
      const clientApp = initClient({ projectId: 'demo-signalyn' }, role + dbName);
      const client = getClientDb(clientApp);
      connectFirestoreEmulator(client, '127.0.0.1', Number(emulator!.split(':')[1]), {
        mockUserToken: { sub: 'fixture-' + role, email: 'fixture@example.invalid', email_verified: true,
          admin: role === 'admin', analyst: role === 'analyst' },
      });
      return { clientApp, client, role };
    });
    try {
      for (const { client, role } of clients) {
        const reviewId = 'fixture-rules-' + role + '-' + randomUUID();
        const reviewRef = doc(client, 'entityReview', reviewId);
        const productId = 'prod-fixture-' + randomUUID();
        const productRef = doc(client, 'products', productId);
        await setDoc(reviewRef, { ...data, id: reviewId });
        await assert.rejects(updateDoc(reviewRef, { status: 'PROMOTED_NEW', canonicalId: productId }), { code: 'permission-denied' });
        await updateDoc(reviewRef, { status: 'DISMISSED_NON_STRATEGIC' });
        await setDoc(productRef, { id: productId, name: 'Rules fixture', companyId: base.companyId });
        await assert.rejects(updateDoc(productRef, { aliases: ['Unauthorized alias'] }), { code: 'permission-denied' });
        await assert.rejects(updateDoc(productRef, { verificationRecords: [release] }), { code: 'permission-denied' });
      }
    } finally {
      await Promise.all(clients.map(async ({ client, clientApp }) => { await terminate(client); await deleteClient(clientApp); }));
    }

    await createReview('blocked');
    await db.doc('system/historicalCleanupLease').set({ status: 'ACTIVE', expiresAtMs: Date.now() + 60_000 });
    await assert.rejects(linkEntityReviewToExisting('blocked', link, 'fixture-reviewer', db), /cleanup is active/);
    assert.equal((await reviews.doc('blocked').get()).get('status'), 'PENDING');
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
});
