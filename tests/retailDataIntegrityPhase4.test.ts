import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Firestore } from '@google-cloud/firestore';
import { matchOfferToCatalog, normalizeGtin } from '../src/server/retail/productMatcher';
import { getRetailOfferHistory, linkRetailVariantToStrategicProduct, persistRetailObservation, resolveMatchReview, retailDailyObservationId } from '../src/server/retail/retailPipelineService';
import { auditProductDuplicates } from '../src/server/retail/productDeduplicationService';
import { ingestDiscoveredProducts } from '../src/server/retail/productDiscoveryEngine';
import { isComparableRetailHistory, isComparableRetailOffer, retailDateDaysEarlier } from '../src/utils/dataIntegrityContracts';
import type { RetailOffer, RetailMatchReview, RetailPriceHistoryEntry, RetailProduct } from '../src/types/retailPrice';

const variant: RetailProduct = {
  id: 'retail-fixture', name: 'Huawei Fixture 70 Pro 256GB', brand: 'Huawei', category: 'SMARTPHONES',
  modelFamily: 'Fixture 70 Pro', storage: '256GB', ean: '4006381333931', mpn: 'FIX-256',
  ram: '8GB', color: 'Black', connectivity: '5G', regionalEdition: 'EU', hardwareRevision: 'A', bundle: 'STANDALONE', condition: 'NEW',
  isPilot: false, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z',
};

test('validates barcode checksums, scopes MPN and refuses ambiguous identifiers', () => {
  assert.equal(normalizeGtin('96385074'), '00000096385074');
  assert.equal(normalizeGtin('036000291452'), '00036000291452');
  assert.equal(normalizeGtin('4006381333931'), '04006381333931');
  assert.equal(normalizeGtin('04006381333931'), '04006381333931');
  assert.equal(normalizeGtin('4006381333932'), undefined);
  assert.equal(normalizeGtin('00000000'), undefined);
  const input = { ...variant, title: variant.name, model: variant.modelFamily, brand: 'Huawei', mpn: ' fix-256 ' };
  assert.equal(matchOfferToCatalog(input, [variant]).confidence, 'EXACT');
  assert.notEqual(matchOfferToCatalog({ ...input, brand: 'Samsung' }, [variant]).confidence, 'EXACT');
  assert.equal(matchOfferToCatalog({ ...input, title: 'Huawei Fixture 70 Pro 512GB' }, [variant]).productId, undefined);
  const conflicts = { brand: 'Samsung', category: 'AUDIO', model: 'Fixture 80 Pro', storage: '512GB',
    ram: '16GB', color: 'Blue', connectivity: '4G', regionalEdition: 'US', hardwareRevision: 'B',
    bundle: 'BUNDLE', condition: 'REFURBISHED', ean: '036000291452', mpn: 'OTHER' } as const;
  for (const [field, value] of Object.entries(conflicts)) {
    const actual = matchOfferToCatalog({ ...input, [field]: value }, [variant]);
    assert.notEqual(actual.confidence, 'EXACT', field);
    assert.notEqual(actual.confidence, 'HIGH_CONFIDENCE', field);
  }
  assert.equal(matchOfferToCatalog({ ...input, regionalEdition: undefined }, [variant]).confidence, 'NEEDS_REVIEW');
  assert.equal(matchOfferToCatalog({ ...input, mpn: 'OTHER' }, [variant]).conflictDetected, true);
  const duplicate = { ...variant, id: 'retail-duplicate' };
  const nameOnly = { ...duplicate, ean: undefined };
  assert.equal(auditProductDuplicates([variant, nameOnly], []).candidates[0]?.consolidationSafe, false);
  assert.equal(auditProductDuplicates([variant, duplicate], []).candidates[0]?.consolidationSafe, true);
  for (const order of [[variant, duplicate], [duplicate, variant]]) {
    const result = matchOfferToCatalog(input, order);
    assert.equal(result.confidence, 'NEEDS_REVIEW');
    assert.equal(result.productId, undefined);
  }
});

test('retail identity writes require a strict administrator and collection rules deny client writes', () => {
  const server = readFileSync('server.ts', 'utf8');
  assert.ok(server.includes("'/api/retail/reviews/:id/resolve', requireStrictAdminUser"));
  assert.ok(server.includes("'/api/retail/variants/:id/strategic-link', requireStrictAdminUser"));
  const rules = readFileSync('firestore.rules', 'utf8');
  for (const collection of ['retailProducts', 'retailOffers', 'retailPriceHistory', 'retailMatchReviews']) {
    const rule = rules.split('match /' + collection + '/')[1]?.split('match /')[0];
    assert.ok(rule?.includes('allow write: if false;'), collection);
  }
});

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
test('emulator commits offer, review and observations atomically across independent clients', {
  skip: !emulator,
}, async () => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const db = new Firestore({ projectId: 'demo-signalyn' });
  const second = new Firestore({ projectId: 'demo-signalyn' });
  const suffix = randomUUID();
  const retail = { ...variant, id: 'retail-' + suffix };
  const strategicId = 'prod-fixture-' + suffix;
  const offer: RetailOffer = {
    id: 'plaisio-gr__' + suffix, retailerId: 'plaisio-gr', retailerName: 'Plaisio', retailerSku: suffix,
    matchConfidence: 'NEEDS_REVIEW', title: retail.name, brand: 'Huawei', url: 'https://example.invalid/item',
    currentPriceCents: 50000, currency: 'EUR', isAvailable: true, stockStatus: 'IN_STOCK',
    priceSourceType: 'LIVE_SCRAPED', observationStatus: 'LIVE_VERIFIED', isLiveVerified: true,
    extractedAt: '2026-11-01T10:00:00Z', lastObservedAt: '2026-11-01T10:00:00Z', status: 'ACTIVE',
  };
  const review: RetailMatchReview = {
    id: 'rev-' + suffix, offerId: offer.id, retailerId: offer.retailerId, sourceTitle: offer.title,
    sourceBrand: offer.brand, sourceUrl: offer.url, candidateProductId: retail.id, confidenceScore: 0.7,
    suggestedConfidence: 'NEEDS_REVIEW', matchReasons: [], status: 'PENDING', createdAt: offer.extractedAt,
  };
  const observation: RetailPriceHistoryEntry = {
    id: retailDailyObservationId(offer, '2026-11-01'), offerId: offer.id, retailerId: offer.retailerId,
    dateAthens: '2026-11-01', recordedAt: '2026-11-01T10:01:00Z', priceCents: 50000, currency: 'EUR',
    isAvailable: true, stockStatus: 'IN_STOCK', priceSourceType: 'LIVE_SCRAPED',
    observationStatus: 'LIVE_VERIFIED', isLiveVerified: true,
  };
  assert.equal(isComparableRetailHistory(observation), false);
  assert.equal(isComparableRetailHistory({ ...observation, comparisonScope: 'FIRST_PARTY_NEW_STANDALONE_VAT_INCLUDED' }), true);
  assert.equal(retailDateDaysEarlier('2026-11-01', 1), '2026-10-31');
  assert.equal(retailDateDaysEarlier('2026-11-01', 7), '2026-10-25');
  const comparable = { ...offer, vatTreatment: 'VAT_INCLUDED' as const, offerScope: 'FIRST_PARTY' as const, condition: 'NEW', bundle: 'STANDALONE', canonicalProductId: retail.id, matchConfidence: 'EXACT' as const };
  const now = Date.parse('2026-11-02T10:00:00Z');
  assert.equal(isComparableRetailOffer(comparable, now), true);
  for (const details of [{vatTreatment: undefined}, {condition: 'USED'}, {bundle: 'BUNDLE'}, {sellerId: 's'}, {offerScope: undefined}, {isAvailable: false}] ) {
    assert.equal(isComparableRetailOffer({ ...comparable, ...details }, now), false);
  }
  assert.equal(isComparableRetailOffer({ ...comparable, priceSourceType: 'SEEDED_PILOT' }, now), false);
  assert.equal(isComparableRetailOffer({ ...comparable, matchConfidence: 'NEEDS_REVIEW' }, now), false);
  assert.equal(isComparableRetailOffer(comparable, Date.parse('2026-11-04T10:00:00Z')), false);
  try {
    assert.equal((await persistRetailObservation(offer, observation, { product: retail, review }, db))?.created, true);
    assert.equal(await persistRetailObservation(offer, observation, { product: retail, review }, second), null);
    await assert.rejects(resolveMatchReview(review.id, 'MANUALLY_LINKED', strategicId, 'admin-id', second), /variant not found/);
    assert.equal((await db.collection('retailMatchReviews').doc(review.id).get()).get('status'), 'PENDING');
    assert.equal((await db.collection('retailOffers').doc(offer.id).get()).get('matchReviewId'), undefined);

    const rollback = Object.create(db) as Firestore;
    rollback.runTransaction = (callback, options) => db.runTransaction(async tx => {
      await callback(tx);
      throw new Error('Injected pre-commit failure');
    }, options);
    await assert.rejects(resolveMatchReview(review.id, 'APPROVED', undefined, 'admin-id', rollback), /Injected/);
    await assert.rejects(persistRetailObservation(offer,
      { ...observation, priceCents: 44000, recordedAt: '2026-11-01T10:03:00Z' }, undefined, rollback), /Injected/);
    assert.equal((await second.collection('retailPriceHistory').doc(observation.id).get()).get('priceCents'), 50000);
    assert.equal((await second.collection('retailMatchReviews').doc(review.id).get()).get('status'), 'PENDING');
    assert.equal((await second.collection('retailOffers').doc(offer.id).get()).get('matchReviewId'), undefined);

    const concurrent = await Promise.allSettled([
      resolveMatchReview(review.id, 'APPROVED', undefined, 'admin-id', db),
      resolveMatchReview(review.id, 'MANUALLY_LINKED', retail.id, 'admin-id', second),
    ]);
    assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
    const resolved = (await second.collection('retailMatchReviews').doc(review.id).get()).data() as RetailMatchReview;
    assert.deepEqual(await resolveMatchReview(review.id, resolved.status as 'APPROVED', retail.id, 'admin-id', second), resolved);
    assert.equal((await second.collection('retailOffers').doc(offer.id).get()).get('canonicalProductId'), retail.id);

    assert.equal((await second.collection('retailOffers').doc(offer.id).get()).get('currentPriceCents'), null);
    assert.equal(await persistRetailObservation(offer, { ...observation, recordedAt: '2026-11-01T10:02:00Z' }, { review }, second), null);
    const original = await second.collection('retailPriceHistory').doc(observation.id).get();
    assert.equal(original.get('canonicalProductId'), undefined);
    assert.equal(original.get('priceCents'), 50000);
    assert.equal((await getRetailOfferHistory(offer.id, second)).history[0]?.priceCents, 50000);
    const later = { ...observation, id: retailDailyObservationId(offer, '2026-11-02'),
      dateAthens: '2026-11-02', recordedAt: '2026-11-01T22:02:00Z', priceCents: 49000 };
    await Promise.all([
      persistRetailObservation(offer, later, { review }, second),
      persistRetailObservation(offer, { ...later, priceCents: 49500, recordedAt: '2026-11-01T22:01:30Z' }, { review }, db),
    ]);
    const latest = await second.collection('retailOffers').doc(offer.id).get();
    assert.equal(latest.get('currentPriceCents'), 49000);
    assert.equal(latest.get('canonicalProductId'), retail.id);
    assert.equal(latest.get('matchReviewId'), review.id);
    await assert.rejects(persistRetailObservation({ ...offer, sellerId: 'another-seller' },
      { ...later, recordedAt: '2026-11-01T22:03:00Z' }, {}, second), /identity changed/);
    const child = execFileSync(process.execPath, [...process.execArgv.filter(arg => arg !== '--test'),
      '-e', [
        "const { Firestore } = require('@google-cloud/firestore');",
        "const db = new Firestore({ projectId: 'demo-signalyn' });",
        "Promise.all([db.collection('retailOffers').doc(process.argv[1]).get(),",
        "db.collection('retailPriceHistory').doc(process.argv[2]).get()])",
        ".then(rows => console.log(JSON.stringify([rows[0].get('currentPriceCents'), rows[1].get('priceCents')]))).finally(() => db.terminate());",
      ].join(' '), offer.id, later.id], { encoding: 'utf8', timeout: 15000 });
    assert.deepEqual(JSON.parse(child), [49000, 49000]);

    await assert.rejects(linkRetailVariantToStrategicProduct(retail.id, strategicId, 'admin-id', 'Synthetic manufacturer cross-reference', db), /verified model/);
    await db.collection('products').doc(strategicId).set({
      id: strategicId, name: 'Fixture 70 Pro', companyId: 'comp-huawei', category: 'Smartphones',
      entityLevel: 'PRODUCT_MODEL', lifecycle: 'RELEASED', active: true, aliases: [],
      verificationRecords: [{
        id: 'fixture', productId: strategicId, claim: 'COMMERCIAL_RELEASE', evidenceType: 'MANUFACTURER',
        scope: 'GLOBAL', source: 'Synthetic fixture', sourceId: 'fixture-source', decision: 'VERIFIED',
        verifiedAt: '2026-11-01T10:00:00Z', reviewedBy: 'fixture-admin', claimAttested: true, provenance: 'Synthetic fixture',
      }],
    });
    await db.collection('products').doc(strategicId).update({ name: 'Huawei Fixture 70 Ultra', aliases: ['Fixture 70 Pro'] });
    await assert.rejects(linkRetailVariantToStrategicProduct(retail.id, strategicId, 'admin-id', 'Synthetic manufacturer cross-reference', db), /verified model/);
    await db.collection('products').doc(strategicId).update({ name: 'Huawei Fixture 70 Pro', aliases: [] });
    const link = await linkRetailVariantToStrategicProduct(retail.id, strategicId, 'admin-id', 'Synthetic manufacturer cross-reference', db);
    assert.equal(link.productId, strategicId);
    assert.deepEqual((await second.collection('retailProducts').doc(retail.id).get()).get('strategicLink'), link);
    assert.equal((await second.collection('products').doc(strategicId).get()).get('strategicLink'), undefined);
  } finally {
    await Promise.all([db.terminate(), second.terminate()]);
  }
});

test('emulator isolates marketplace sellers and deduplicates repeated retailer records', { skip: !emulator }, async () => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const db = new Firestore({ projectId: 'demo-signalyn' });
  const sku = randomUUID();
  const listing = {
    retailerId: 'public-gr' as const, retailerSku: sku, marketplace: true,
    sourceUrl: 'https://example.invalid/synthetic', title: 'Huawei Synthetic Seller Fixture ' + sku,
    brand: 'Huawei', category: 'SMARTPHONES' as const, priceCents: 49000, currency: 'EUR' as const,
    isAvailable: true, stockStatus: 'IN_STOCK' as const, extractedAt: new Date().toISOString(),
    isLiveVerified: true, pageNumber: 1,
  };
  try {
    const sellerA = { ...listing, sellerId: 'seller-a' };
    const sellerB = { ...listing, sellerId: 'seller-b', priceCents: 51000 };
    const result = await ingestDiscoveredProducts('public-gr', 'SMARTPHONES', [listing, sellerA, sellerA, sellerB], db);
    assert.equal(result.persistenceStatus, 'PERSISTED_TO_FIRESTORE');
    assert.equal(result.offersUpdated, 2);
    const offers = await db.collection('retailOffers').where('retailerSku', '==', sku).get();
    assert.deepEqual(offers.docs.map(doc => doc.get('sellerId')).sort(), ['seller-a', 'seller-b']);
    const history = await Promise.all(offers.docs.map(doc => db.collection('retailPriceHistory').where('offerId', '==', doc.id).get()));
    assert.deepEqual(history.map(rows => rows.docs[0].get('priceCents')).sort(), [49000, 51000]);
  } finally { await db.terminate(); }
});

test('emulator denies direct retail writes, including clients with administrator claims', { skip: !emulator }, async () => {
  assert.match(emulator!, /^127\.0\.0\.1:\d+$/);
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { connectFirestoreEmulator, getFirestore, doc, setDoc, terminate } = await import('firebase/firestore');
  for (const admin of [false, true]) {
    const app = initializeApp({ projectId: 'demo-signalyn' }, 'retail-rules-' + randomUUID());
    const client = getFirestore(app);
    connectFirestoreEmulator(client, '127.0.0.1', Number(emulator!.split(':')[1]), {
      mockUserToken: { sub: 'retail-rules-fixture', admin, email: 'fixture@example.invalid', email_verified: true },
    });
    try {
      for (const collection of ['retailProducts', 'retailOffers', 'retailPriceHistory', 'retailMatchReviews']) {
        await assert.rejects(setDoc(doc(client, collection, 'fixture-' + randomUUID()), { fixture: true }),
          { code: 'permission-denied' });
      }
    } finally { await terminate(client); await deleteApp(app); }
  }
});
