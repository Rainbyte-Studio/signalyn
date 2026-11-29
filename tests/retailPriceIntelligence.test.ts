/**
 * Signalyn Retail Price Intelligence P0 - Regression Test Suite
 * 
 * Verifies:
 * 1. Retailer adapter parsing (Public, Kotsovolos, Plaisio).
 * 2. Greek price normalization to integer EUR cents.
 * 3. Strict non-zero price validation (missing/invalid never €0).
 * 4. Canonical product variant matching & non-merging rules (storage, connectivity, model suffixes).
 * 5. Pilot observation provenance.
 */

import assert from 'assert';
import { parsePriceToCents, extractJsonLdProducts } from '../src/server/retail/retailParserUtils';
import { parsePublicHtml } from '../src/server/retail/publicAdapter';
import { parseKotsovolosHtml } from '../src/server/retail/kotsovolosAdapter';
import { parsePlaisioHtml } from '../src/server/retail/plaisioAdapter';
import { matchOfferToCatalog } from '../src/server/retail/productMatcher';
import { PILOT_PRODUCTS, PILOT_VERIFIED_OFFERS } from '../src/server/retail/pilotCatalog';
async function runTests() {
  console.log('--- RUNNING SIGNALYN RETAIL PRICE INTELLIGENCE P0 TESTS ---\n');

  // Test 1: Price and Currency Normalization to Integer EUR Cents
  console.log('Test 1: Price & Currency Normalization to Integer EUR Cents');
  assert.strictEqual(parsePriceToCents('1.099,00 €'), 109900, 'Greek standard format 1.099,00 € must be 109900 cents');
  assert.strictEqual(parsePriceToCents('1099,00'), 109900, 'Decimal comma 1099,00 must be 109900 cents');
  assert.strictEqual(parsePriceToCents('1,099.00'), 109900, 'US/International standard 1,099.00 must be 109900 cents');
  assert.strictEqual(parsePriceToCents('449 €'), 44900, 'Integer euro 449 € must be 44900 cents');
  assert.strictEqual(parsePriceToCents(449.99), 44999, 'Number float 449.99 must be 44999 cents');
  assert.strictEqual(parsePriceToCents(1239), 123900, 'Number integer 1239 must be 123900 cents');
  console.log('✓ Normalization correctly handles all Greek and international number formats');

  // Test 2: Strict Missing Price Integrity (Never €0)
  console.log('\nTest 2: Strict Missing Price Integrity (Never €0)');
  assert.strictEqual(parsePriceToCents(0), null, 'Numeric 0 must be null (never €0)');
  assert.strictEqual(parsePriceToCents('0 €'), null, 'String 0 € must be null');
  assert.strictEqual(parsePriceToCents('0,00 €'), null, 'String 0,00 € must be null');
  assert.strictEqual(parsePriceToCents(null), null, 'null must be null');
  assert.strictEqual(parsePriceToCents(''), null, 'Empty string must be null');
  assert.strictEqual(parsePriceToCents('N/A'), null, 'Invalid string must be null');
  console.log('✓ Missing or zero prices are strictly preserved as unavailable data (never €0)');

  // Test 3: Public.gr HTML / JSON-LD Adapter Parsing
  console.log('\nTest 3: Public.gr Adapter Structured JSON-LD Parsing');
  const mockPublicHtml = `
    <html>
      <head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "Product",
          "name": "HUAWEI Pura 70 Pro 512GB Black",
          "sku": "1987452",
          "gtin13": "6942103117466",
          "brand": { "@type": "Brand", "name": "HUAWEI" },
          "offers": {
            "@type": "Offer",
            "price": "1099.00",
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock"
          }
        }
        </script>
      </head>
      <body><h1>HUAWEI Pura 70 Pro</h1></body>
    </html>
  `;
  const pubResult = parsePublicHtml('https://www.public.gr/product/1987452', mockPublicHtml);
  assert.strictEqual(pubResult.success, true, 'Public parse should succeed');
  assert.strictEqual(pubResult.offers.length, 1, 'Should extract 1 offer');
  assert.strictEqual(pubResult.offers[0].retailerSku, '1987452');
  assert.strictEqual(pubResult.offers[0].priceCents, 109900, 'Price must be 109900 cents');
  assert.strictEqual(pubResult.offers[0].isAvailable, true);
  assert.strictEqual(pubResult.offers[0].stockStatus, 'IN_STOCK');
  assert.strictEqual(pubResult.offers[0].ean, '6942103117466');
  console.log('✓ Public.gr structured JSON-LD correctly parsed');

  // Test 4: Kotsovolos.gr Adapter Parsing
  console.log('\nTest 4: Kotsovolos.gr Adapter Parsing');
  const mockKotsovolosHtml = `
    <html>
      <head>
        <script type="application/ld+json">
        {
          "@type": "Product",
          "name": "Samsung Galaxy S25 Ultra 5G 256GB Titanium Black",
          "sku": "309142",
          "brand": "Samsung",
          "offers": {
            "@type": "Offer",
            "price": "1449.00",
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock"
          }
        }
        </script>
      </head>
      <body></body>
    </html>
  `;
  const kotResult = parseKotsovolosHtml('https://www.kotsovolos.gr/309142-samsung-galaxy-s25', mockKotsovolosHtml);
  assert.strictEqual(kotResult.success, true);
  assert.strictEqual(kotResult.offers[0].retailerSku, '309142');
  assert.strictEqual(kotResult.offers[0].priceCents, 144900);
  console.log('✓ Kotsovolos.gr structured offer correctly parsed');

  // Test 5: Plaisio.gr Adapter Parsing
  console.log('\nTest 5: Plaisio.gr Adapter Parsing');
  const mockPlaisioHtml = `
    <html>
      <head>
        <script type="application/ld+json">
        {
          "@type": "Product",
          "name": "HUAWEI Watch GT 5 Pro 46mm Titanium",
          "sku": "4612984",
          "brand": "HUAWEI",
          "offers": {
            "@type": "Offer",
            "price": "449.00",
            "priceCurrency": "EUR",
            "availability": "https://schema.org/InStock"
          }
        }
        </script>
      </head>
      <body></body>
    </html>
  `;
  const plaResult = parsePlaisioHtml('https://www.plaisio.gr/huawei-watch-gt-5-pro_4612984', mockPlaisioHtml);
  assert.strictEqual(plaResult.success, true);
  assert.strictEqual(plaResult.offers[0].priceCents, 44900);
  console.log('✓ Plaisio.gr structured offer correctly parsed');

  // Test 6: Canonical Product Matching Engine (EAN Exact Match)
  console.log('\nTest 6: Canonical Product Matching (EAN Exact Match)');
  const eanMatch = matchOfferToCatalog(
    {
      title: 'HUAWEI Smartphone Pura 70 Pro Black',
      brand: 'HUAWEI',
      ean: '6942103117466',
    },
    PILOT_PRODUCTS
  );
  assert.notStrictEqual(eanMatch.confidence, 'EXACT', 'An identifier cannot establish missing variant evidence');
  console.log('✓ Metadata-incomplete EAN stayed out of automatic exact matching');

  // Test 7: Strict Non-Merging Rule - Storage Capacity
  console.log('\nTest 7: Strict Non-Merging Rule - Storage Capacity');
  const conflictStorageMatch = matchOfferToCatalog(
    {
      title: 'HUAWEI Pura 70 Pro 256GB Black Smartphone',
      brand: 'HUAWEI',
    },
    PILOT_PRODUCTS // Target Pura 70 Pro in pilot is 512GB!
  );
  assert.notStrictEqual(
    conflictStorageMatch.productId,
    'prod-huawei-pura-70-pro-512',
    'Must NEVER merge 256GB offer into 512GB catalog product'
  );
  console.log('✓ Storage capacity conflict prevented inappropriate product merging');

  // Test 8: Strict Non-Merging Rule - Model Suffix (Pro vs Non-Pro vs Ultra)
  console.log('\nTest 8: Strict Non-Merging Rule - Model Suffix (Pro vs Non-Pro vs Ultra)');
  const nonProMatch = matchOfferToCatalog(
    {
      title: 'HUAWEI Pura 70 512GB Black',
      brand: 'HUAWEI',
    },
    PILOT_PRODUCTS // Pilot contains Pura 70 Pro and Pura 70 Ultra
  );
  assert.notStrictEqual(
    nonProMatch.productId,
    'prod-huawei-pura-70-pro-512',
    'Must NEVER merge standard Pura 70 into Pura 70 Pro'
  );
  assert.notStrictEqual(
    nonProMatch.productId,
    'prod-huawei-pura-70-ultra-512',
    'Must NEVER merge standard Pura 70 into Pura 70 Ultra'
  );
  console.log('✓ Model suffix isolation prevents confusing base models with Pro/Ultra');

  // Test 9: Strict Non-Merging Rule - Connectivity (Wi-Fi vs Cellular)
  console.log('\nTest 9: Strict Non-Merging Rule - Connectivity (Wi-Fi vs Cellular)');
  const cellularIpadMatch = matchOfferToCatalog(
    {
      title: 'Apple iPad Air 11-inch M2 5G Cellular 128GB Space Grey',
      brand: 'Apple',
    },
    PILOT_PRODUCTS // Pilot iPad Air is Wi-Fi only
  );
  assert.notStrictEqual(
    cellularIpadMatch.productId,
    'prod-apple-ipad-air-11-m2-128',
    'Must NEVER merge Cellular iPad into Wi-Fi only catalog item'
  );
  console.log('✓ Connectivity isolation prevents merging Wi-Fi and Cellular models');

  assert.ok(PILOT_VERIFIED_OFFERS.every(offer => !offer.isLiveVerified && offer.priceSourceType === 'SEEDED_PILOT'));
  console.log('Offline parser, pilot provenance and variant regressions passed.');
}

runTests().catch((err) => {
  console.error('\n❌ Retail price intelligence test failure:', err);
  process.exit(1);
});
