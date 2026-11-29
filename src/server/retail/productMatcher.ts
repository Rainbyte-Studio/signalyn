/**
 * Signalyn Retail Price Intelligence - Canonical Product Matching Engine
 * 
 * Rules:
 * 1. EAN / GTIN exact equality yields EXACT match.
 * 2. MPN (Manufacturer Part Number) equality yields EXACT match.
 * 3. Never merge different storage capacities (e.g. 128GB vs 256GB vs 512GB).
 * 4. Never merge different connectivity variants (e.g. Wi-Fi vs 4G/5G/LTE/Cellular).
 * 5. Never merge different generations or models (e.g. Pura 70 vs Pura 70 Pro vs Pura 70 Ultra; Watch GT 4 vs GT 5).
 * 6. Match confidence tiers:
 *    - EXACT (1.0)
 *    - HIGH_CONFIDENCE (>= 0.85)
 *    - NEEDS_REVIEW (0.50 - 0.84)
 *    - UNMATCHED (< 0.50)
 */

import { RetailProduct, MatchConfidenceLevel, RetailVariantAttributes } from '../../types/retailPrice';
import { normalizeBrand, getCanonicalBrandDisplayName } from './brandNormalizer';
import { extractColorAttribute, normalizeGtin, normalizeMpn, normalizeProductTitleForMatching } from './productDeduplicationService';
export { normalizeGtin } from './productDeduplicationService';

export interface MatchResult {
  productId?: string;
  confidence: MatchConfidenceLevel;
  confidenceScore: number;
  reasons: string[];
  conflictDetected?: boolean;
}

export interface CandidateOfferInput extends RetailVariantAttributes {
  category?: RetailProduct['category'];
  connectivity?: RetailProduct['connectivity'];
  title: string;
  brand: string;
  ean?: string;
  mpn?: string;
  model?: string;
  storage?: string;
  color?: string;
  url?: string;
}

/** Conflicts block both automatic and manual identity decisions. Unknowns require human review. */
export function inspectRetailVariant(offer: CandidateOfferInput, product: RetailProduct) {
  const label = (value?: string | null) => value?.normalize('NFKC').trim().toLowerCase() || undefined;
  const compact = (value?: string | null) => label(value)?.replace(/\s+/g, '');
  const model = (value?: string) => value && normalizeProductTitleForMatching(value);
  const connectivity = (title: string) => {
    if (/\bgps\s*\+\s*cellular\b/i.test(title)) return 'gps+cellular';
    if (/\b5g\b/i.test(title)) return '5g';
    if (/\b(?:4g|lte)\b/i.test(title)) return '4g';
    if (/\b(?:wifi|wi-fi)\b/i.test(title)) return 'wi-fi';
    return undefined;
  };
  const values: Array<[string, string | undefined, string | undefined]> = [
    ['category', offer.category, product.category],
    ['model', model(offer.model), model(product.modelFamily)],
    ['capacity', compact(offer.storage ?? extractStorage(offer.title)), compact(product.storage ?? extractStorage(product.name))],
    ['RAM', compact(offer.ram ?? extractRam(offer.title)), compact(product.ram ?? extractRam(product.name))],
    ['color', label(offer.color ?? extractColorAttribute(offer.title)), label(product.color ?? extractColorAttribute(product.name))],
    ['connectivity', label(offer.connectivity) ?? connectivity(offer.title), label(product.connectivity) ?? connectivity(product.name)],
    ['regional edition', label(offer.regionalEdition), label(product.regionalEdition)],
    ['hardware revision', label(offer.hardwareRevision), label(product.hardwareRevision)],
    ['bundle', label(offer.bundle), label(product.bundle)],
    ['condition', label(offer.condition), label(product.condition)],
  ];
  const conflicts: string[] = [], unknown: string[] = [];
  const observedGtin = normalizeGtin(offer.ean), expectedGtin = normalizeGtin(product.ean);
  if (observedGtin && expectedGtin && observedGtin !== expectedGtin) conflicts.push('GTIN');
  const observedMpn = normalizeMpn(offer.mpn), expectedMpn = normalizeMpn(product.mpn);
  if (observedMpn && expectedMpn && observedMpn !== expectedMpn) conflicts.push('MPN');
  const brand = normalizeBrand(offer.brand).id;
  if (brand === 'unknown') unknown.push('manufacturer');
  else if (brand !== normalizeBrand(product.brand).id) conflicts.push('manufacturer');
  for (const [field, observed, expected] of values) {
    if (observed && expected && observed !== expected) conflicts.push(field);
    else if (!observed || !expected) unknown.push(field);
  }
  const explicitStorage = compact(offer.storage);
  const titleStorage = compact(extractStorage(offer.title));
  if (explicitStorage && titleStorage && explicitStorage !== titleStorage) conflicts.push('capacity evidence');
  return { conflicts, unknown };
}

export function matchOfferToCatalog(
  offer: CandidateOfferInput,
  catalog: RetailProduct[]
): MatchResult {
  const gtin = normalizeGtin(offer.ean);
  const manufacturer = normalizeBrand(offer.brand).id;
  const mpn = normalizeMpn(offer.mpn);
  const exactCandidates = catalog.filter(product =>
    (gtin !== undefined && normalizeGtin(product.ean) === gtin) ||
    (mpn !== undefined && manufacturer !== 'unknown' &&
      manufacturer === normalizeBrand(product.brand).id && normalizeMpn(product.mpn) === mpn)
  );
  if (exactCandidates.length > 1) {
    return { confidence: 'NEEDS_REVIEW', confidenceScore: 0.8,
      reasons: ['Identifiers point to multiple catalog variants.'], conflictDetected: true };
  }

  // 3. Multi-Attribute Scoring
  let bestProduct: RetailProduct | null = null;
  let highestScore = 0;
  let bestReasons: string[] = [];
  let tied = false;
  let compatible = 0;

  const offerBrandNorm = normalizeBrand(offer.brand || extractBrand(offer.title)).id;
  const offerTitleNorm = offer.title.toLowerCase();
  const offerTitleNormalized = normalizeProductTitleForMatching(offer.title);

  for (const product of exactCandidates.length ? exactCandidates : catalog) {
    const reasons: string[] = [];
    const evidence = inspectRetailVariant(offer, product);
    if (evidence.conflicts.length) continue;
    const prodBrandNorm = normalizeBrand(product.brand).id;

    // Brand Check: Must match canonical brand ID or title must contain canonical brand name
    if ((manufacturer !== 'unknown' && manufacturer !== prodBrandNorm) ||
        (offerBrandNorm !== prodBrandNorm && !offerTitleNormalized.split(/\s+/).includes(prodBrandNorm))) {
      continue; // Completely different brand
    }
    reasons.push(`Brand matched: ${getCanonicalBrandDisplayName(product.brand)}`);

    // Strict Model Family Check
    const prodTitleNormalized = normalizeProductTitleForMatching(product.name);
    const modelFamilyNorm = normalizeProductTitleForMatching(product.modelFamily);
    const modelTokens = modelFamilyNorm.split(/\s+/).filter((t) => (t.length > 1 || /^\d$/.test(t)) && !['smartphone', 'smartphones', 'smartwatch', 'tablet', 'tablets', 'bluetooth'].includes(t));
    const titleTokens = new Set(offerTitleNormalized.split(/\s+/));
    const hasAllModelTokens = modelTokens.length > 0 && modelTokens.every(token => titleTokens.has(token));

    if (!hasAllModelTokens) {
      // Check if candidate model string matches
      if (!offer.model || normalizeProductTitleForMatching(offer.model) !== modelFamilyNorm) {
        continue; // Model family does not match
      }
    }
    reasons.push(`Model family matched: ${product.modelFamily}`);

    // Strict Standard vs ANC Version Guard: Standard and ANC versions must NEVER be merged!
    const prodHasAnc = /\b(anc|active noise cancellation|active noise cancelling)\b/i.test(product.name);
    const offerHasAnc = /\b(anc|active noise cancellation|active noise cancelling)\b/i.test(offer.title);
    if (prodHasAnc !== offerHasAnc) {
      continue; // Distinct variant: Standard vs ANC
    }

    // Model Suffix Guard (prevent Pura 70 matching Pura 70 Pro or Pura 70 Ultra, iPhone Pro matching Pro Max, etc.)
    const suffixGuards = [
      /\bpro\b/i,
      /\bultra\b/i,
      /\bplus\b|\b\+\b/i,
      /\bmini\b/i,
      /\bmax\b/i,
      /\blite\b/i,
      /\bfe\b/i,
      /\bfold\b/i,
      /\bflip\b/i,
    ];

    let suffixConflict = false;
    for (const rx of suffixGuards) {
      if (rx.test(product.name) !== rx.test(offer.title)) {
        suffixConflict = true;
        break;
      }
    }
    if (suffixConflict) {
      continue;
    }

    // Watch Case Size Guard (e.g., 40mm vs 44mm vs 46mm)
    const prodMm = product.name.match(/\b(38|40|41|42|44|45|46|47|49|51)\s*mm\b/i)?.[1];
    const offerMm = offer.title.match(/\b(38|40|41|42|44|45|46|47|49|51)\s*mm\b/i)?.[1];
    if (prodMm && offerMm && prodMm !== offerMm) {
      continue;
    }

    // Watch Band Size Guard (e.g., S/M vs M/L)
    const prodBand = product.name.match(/\b(s\/m|m\/l)\b/i)?.[1]?.toLowerCase();
    const offerBand = offer.title.match(/\b(s\/m|m\/l)\b/i)?.[1]?.toLowerCase();
    if (prodBand && offerBand && prodBand !== offerBand) {
      continue;
    }

    // RAM Guard when both specify RAM/Storage (e.g., 4GB/128GB vs 8GB/128GB)
    const prodRam = extractRam(product.name);
    const offerRam = extractRam(offer.title);
    if (prodRam && offerRam && prodRam !== offerRam) {
      continue;
    }

    // STRICT NON-MERGE: Storage Capacity Check
    let storageScore = 0.2;
    if (product.storage && product.storage !== 'N/A') {
      const prodStorageNorm = product.storage.toLowerCase().replace(/\s+/g, ''); // "512gb"
      const detectedOfferStorage =
        extractStorage(offer.title) ||
        (offer.storage ? offer.storage.toLowerCase().replace(/\s+/g, '') : null) ||
        (offer.url ? extractStorage(offer.url) : null);

      if (detectedOfferStorage) {
        if (detectedOfferStorage !== prodStorageNorm) {
          // CONFLICT! Never merge different storage capacities!
          continue;
        }
        storageScore = 0.25;
        reasons.push(`Storage matched: ${product.storage}`);
      } else {
        // Storage is unspecified in offer title
        storageScore = 0.05;
        reasons.push('Storage unspecified in offer title');
      }
    }

    // STRICT NON-MERGE: Connectivity Check (Wi-Fi vs Cellular / LTE / 5G)
    let connectivityScore = 0.15;
    if (product.connectivity) {
      const isOfferCellular = /\b(lte|4g|5g|cellular|gps\+cellular)\b/i.test(offer.title);
      const isOfferWifiOnly = /\b(wi-fi|wifi)\b/i.test(offer.title);

      if (product.connectivity === 'Wi-Fi' && isOfferCellular) {
        continue; // Conflict: Wi-Fi model cannot match Cellular offer
      }
      if ((product.connectivity === '5G' || product.connectivity === '4G') && isOfferWifiOnly) {
        continue; // Conflict: 5G/4G model cannot match Wi-Fi only offer
      }
      const generation = offer.title.match(/\b([45])g\b/i)?.[1];
      if (generation && /^[45]G$/.test(product.connectivity) && product.connectivity !== generation + 'G') continue;
      if (product.connectivity === 'GPS' && isOfferCellular) continue;
      connectivityScore = isOfferCellular || isOfferWifiOnly ? 0.15 : 0;
      reasons.push(`Connectivity compatible: ${product.connectivity}`);
    }

    // Color Check
    let colorScore = 0.1;
    if (product.color) {
      const prodColorNorm = product.color.toLowerCase();
      const observedColor = offer.color || extractColorAttribute(offer.title);
      const catalogColor = extractColorAttribute(product.color) ?? product.color;
      if (observedColor && observedColor.toLowerCase() !== catalogColor.toLowerCase() &&
          observedColor.toLowerCase() !== prodColorNorm) continue;
      if (observedColor || offerTitleNorm.includes(prodColorNorm)) {
        colorScore = 0.15;
        reasons.push(`Color matched: ${product.color}`);
      } else {
        colorScore = 0; // Missing color does not provide matching evidence.
      }
    }

    // Baseline base score for brand + model family match
    const baseScore = 0.45;
    const totalScore = Math.min(1.0, baseScore + storageScore + connectivityScore + colorScore);

    compatible++;
    if (totalScore === highestScore) tied = true;
    if (totalScore > highestScore) {
      tied = false;
      highestScore = totalScore;
      bestProduct = product;
      bestReasons = reasons;
    }
  }

  if (exactCandidates.length) {
    if (!bestProduct || (gtin && normalizeGtin(bestProduct.ean) && gtin !== normalizeGtin(bestProduct.ean)) ||
        (mpn && normalizeMpn(bestProduct.mpn) && mpn !== normalizeMpn(bestProduct.mpn))) {
      return { confidence: 'NEEDS_REVIEW', confidenceScore: 0.8,
        reasons: ['Identifier conflicts with catalog variant evidence.'], conflictDetected: true };
    }
    const { unknown } = inspectRetailVariant(offer, bestProduct);
    if (unknown.length) return { productId: bestProduct.id, confidence: 'NEEDS_REVIEW', confidenceScore: 0.8,
      reasons: ['Missing variant evidence: ' + unknown.join(', ')] };
    return { productId: bestProduct.id, confidence: 'EXACT', confidenceScore: 1, reasons: bestReasons };
  }
  if (tied) {
    return { confidence: 'NEEDS_REVIEW', confidenceScore: highestScore,
      reasons: ['Multiple variants have the same match score.'] };
  }
  if (!bestProduct || highestScore < 0.50) {
    return {
      confidence: 'UNMATCHED',
      confidenceScore: highestScore,
      reasons: ['No catalog product passed brand, model family, and variant compatibility checks.'],
    };
  }

  if (highestScore >= 0.85 && compatible === 1 && !inspectRetailVariant(offer, bestProduct).unknown.length) {
    return {
      productId: bestProduct.id,
      confidence: 'HIGH_CONFIDENCE',
      confidenceScore: highestScore,
      reasons: bestReasons,
    };
  }

  return {
    productId: bestProduct.id,
    confidence: 'NEEDS_REVIEW',
    confidenceScore: highestScore,
    reasons: bestReasons,
  };
}

function extractBrand(title: string): string {
  const brands = ['HUAWEI', 'Apple', 'Samsung', 'Xiaomi', 'Honor', 'Garmin', 'Sony', 'Bose', 'Lenovo', 'Nothing'];
  for (const b of brands) {
    if (new RegExp(`\\b${b}\\b`, 'i').test(title)) return b;
  }
  return '';
}

function extractRam(title: string): string | null {
  const combo = title.match(/\b(2|3|4|6|8|12|16|24)\s*gb\s*\/\s*(?:32|64|128|256|512|1024)\s*gb\b/i);
  if (combo) return `${combo[1]}gb`;
  return null;
}

function extractStorage(title: string): string | null {
  const combo = title.match(/\b(?:2|3|4|6|8|12|16|24)\s*(?:gb)?\s*\/\s*(32|64|128|256|512)\s*(gb)\b/i);
  if (combo) return `${combo[1].toLowerCase()}${combo[2].toLowerCase()}`;
  const match = title.match(/\b(64|128|256|512)\s*(gb|tb)\b|\b(1|2)\s*(tb)\b/i);
  if (!match) return null;
  return match[0].toLowerCase().replace(/\s+/g, '');
}
