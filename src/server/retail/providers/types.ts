/**
 * Signalyn Retail Price Intelligence - Modular Provider Interface (Phase P0.1)
 * 
 * Defines standard contracts for authorized retailer integrations:
 * - Direct authorized REST API
 * - Official merchant product feed (XML/JSON/CSV)
 * - Approved affiliate network feed
 * - Permitted structured product-page extraction (fail-closed if blocked)
 */

import { ALL_RETAIL_CATEGORIES } from '../retailSourceDefaults';
import { normalizeGtin, normalizeMpn } from '../productDeduplicationService';
import type {
  RetailSourceId,
  RetailOffer,
  StockStatus,
  RetailerReadinessState,
  RetailAdapterResult,
  RetailSourceStatus,
} from '../../../types/retailPrice';

export interface ProviderIntegrationDetails {
  integrationMethod: string;
  requiredCredentials: string[];
  nextAction: string;
  authRequired: boolean;
  rateLimitRpm: number;
}

export interface RetailDataProvider {
  readonly id: RetailSourceId;
  readonly name: string;
  readonly websiteUrl: string;

  /**
   * Evaluates connectivity, access controls, and executes offer retrieval
   */
  fetchOffer(targetUrl: string, options?: { timeoutMs?: number; simulatedHtml?: string }): Promise<RetailAdapterResult>;

  /**
   * Returns current technical readiness state and documented next steps
   */
  getReadiness(): Promise<{
    status: RetailSourceStatus;
    readinessState: RetailerReadinessState;
    httpStatus?: number;
    error?: string;
    details: ProviderIntegrationDetails;
  }>;
}

/** Transport-independent preview contract. It never grants access or creates an observation. */
export type RetailProviderKind = 'WEB_EXTRACTION' | 'OFFICIAL_API' | 'MERCHANT_FEED' | 'LICENSED_PROVIDER';

export type RetailProviderPreview =
  | { status: 'DISABLED' | 'PROVIDER_APPROVAL_REQUIRED' | 'ACCESS_DENIED' | 'RATE_LIMITED' | 'UNSUPPORTED_SCHEMA' | 'MALFORMED' | 'UPSTREAM_ERROR'; httpStatus?: number; retryAfterMs?: number }
  | { status: 'EMPTY' | 'PREVIEW'; offers: RetailProviderPreviewOffer[] };

type PreviewFields = Pick<RetailOffer, 'title' | 'retailerSku' | 'retailerId' | 'url' | 'currency' |
  'sellerId' | 'offerScope' | 'vatTreatment' | 'condition' | 'bundle' | 'storage' | 'ram' | 'color' |
  'regionalEdition' | 'hardwareRevision' | 'connectivity' | 'model' | 'category' | 'brand' | 'mpn' | 'ean'>;

export interface RetailProviderPreviewOffer extends Omit<PreviewFields, 'brand'> {
  brand?: string;
  priceCents: number;
  stockStatus: StockStatus;
  isAvailable?: boolean;
  isLiveVerified: false;
  observationStatus: 'NO_DATA';
  sourceKind: RetailProviderKind;
  sourceReference: string;
  observedAt?: string;
  collectedAt: string;
  rawGtin?: string;
  rawMpn?: string;
}

/**
 * Normalizes a supplied, already-mapped JSON envelope. Vendor mappings and authorization
 * belong to the caller. This function has no network, credential, registry, or write access.
 */
export function normalizeRetailProviderPreview(
  body: unknown,
  context: {
    retailerId: RetailSourceId;
    kind: RetailProviderKind;
    sourceReference: string;
    collectedAt: string;
    enabled: boolean;
    authorized: boolean;
    httpStatus?: number;
    retryAfterMs?: number;
  },
): RetailProviderPreview {
  if (!context.enabled) return { status: 'DISABLED' };
  if (!context.authorized) return { status: 'PROVIDER_APPROVAL_REQUIRED' };
  const { httpStatus } = context;
  if (httpStatus === 401 || httpStatus === 403) return { status: 'ACCESS_DENIED', httpStatus };
  if (httpStatus === 429) return { status: 'RATE_LIMITED', httpStatus, retryAfterMs: context.retryAfterMs };
  if (httpStatus !== undefined && (httpStatus < 200 || httpStatus >= 300)) return { status: 'UPSTREAM_ERROR', httpStatus };
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(context.sourceReference) || !validTimestamp(context.collectedAt)) {
    return { status: 'MALFORMED' };
  }

  let parsed = body;
  if (typeof body === 'string') {
    if (Buffer.byteLength(body, 'utf8') > 1024 * 1024) return { status: 'MALFORMED' };
    if (body.trimStart().startsWith('<')) return { status: 'UNSUPPORTED_SCHEMA' };
    try { parsed = JSON.parse(body); }
    catch { return { status: 'MALFORMED' }; }
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.offers)) return { status: 'UNSUPPORTED_SCHEMA' };
  if (parsed.offers.length > 200) return { status: 'MALFORMED' };
  const offers: RetailProviderPreviewOffer[] = [];
  const identities = new Set<string>();
  for (const row of parsed.offers) {
    if (!isRecord(row) || row.currency !== 'EUR' || !Number.isSafeInteger(row.priceCents) ||
        (row.priceCents as number) <= 0 || (row.retailerId !== undefined && row.retailerId !== context.retailerId)) {
      return { status: 'MALFORMED' };
    }
    const retailerSku = boundedText(row.retailerSku, 200);
    const title = boundedText(row.title, 500);
    const url = boundedText(row.url, 1500);
    const sellerId = boundedText(row.sellerId, 150);
    const offerScope = row.offerScope === 'MARKETPLACE' || row.offerScope === 'FIRST_PARTY' ? row.offerScope : undefined;
    if (!retailerSku || !title || !url || (offerScope === 'MARKETPLACE' && !sellerId) ||
        (offerScope === 'FIRST_PARTY' && sellerId) || (row.offerScope !== undefined && !offerScope)) return { status: 'MALFORMED' };
    try {
      const target = new URL(url);
      if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash) {
        return { status: 'MALFORMED' };
      }
    } catch { return { status: 'MALFORMED' }; }
    const identity = JSON.stringify([sellerId, retailerSku]);
    if (identities.has(identity)) return { status: 'MALFORMED' };
    identities.add(identity);

    const observedAt = boundedText(row.observedAt, 40);
    if (row.observedAt !== undefined && (!observedAt || !validTimestamp(observedAt) ||
        Date.parse(observedAt) > Date.parse(context.collectedAt))) return { status: 'MALFORMED' };
    const rawGtin = boundedText(row.gtin, 32);
    const rawMpn = boundedText(row.mpn, 120);
    const brand = boundedText(row.brand, 120);
    const stockStatus = row.stockStatus === 'IN_STOCK' || row.stockStatus === 'OUT_OF_STOCK' || row.stockStatus === 'PREORDER'
      ? row.stockStatus : 'UNKNOWN';
    offers.push({
      retailerId: context.retailerId, retailerSku, title, url, sellerId, offerScope, brand,
      currency: 'EUR', priceCents: row.priceCents as number, stockStatus,
      isAvailable: typeof row.isAvailable === 'boolean' ? row.isAvailable : undefined,
      vatTreatment: row.vatTreatment === 'VAT_INCLUDED' || row.vatTreatment === 'VAT_EXCLUDED' ? row.vatTreatment : undefined,
      category: row.category === 'LAPTOPS' || ALL_RETAIL_CATEGORIES.some(category => category === row.category) ? row.category as RetailOffer['category'] : undefined,
      model: boundedText(row.model, 200), storage: boundedText(row.storage, 40),
      ram: boundedText(row.ram, 40), color: boundedText(row.color, 80), condition: boundedText(row.condition, 40),
      bundle: boundedText(row.bundle, 80), regionalEdition: boundedText(row.regionalEdition, 80),
      hardwareRevision: boundedText(row.hardwareRevision, 80),
      connectivity: typeof row.connectivity === 'string' && ['Wi-Fi', '4G', '5G', 'GPS', 'GPS+Cellular', 'Bluetooth'].includes(row.connectivity)
        ? row.connectivity as RetailOffer['connectivity'] : undefined,
      rawGtin, rawMpn, ean: normalizeGtin(rawGtin), mpn: brand ? normalizeMpn(rawMpn) : undefined,
      isLiveVerified: false, observationStatus: 'NO_DATA', sourceKind: context.kind,
      sourceReference: context.sourceReference, observedAt, collectedAt: context.collectedAt,
    });
  }
  return { status: offers.length ? 'PREVIEW' : 'EMPTY', offers };
}

function boundedText(value: unknown, max: number): string | undefined {
  return typeof value === 'string' && value.length <= max ? value.trim() || undefined : undefined;
}

function validTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
