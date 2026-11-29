import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { isProductVerification, productEntryTypeFromLevel } from '../../services/productAuditRegistry';
import { normalizeCatalogCategoryDisplay } from '../../utils/dataIntegrityContracts';
import { assertArticlesNotDeleted, writeArticleDependencies } from '../articleDeletionTombstones';
import { HISTORICAL_CLEANUP_LEASE_PATH } from '../maintenanceLock';
/**
 * Signalyn Server-Side Entity Review & Resolution Service (Phase 4B.3 / Phase 5S-D2-B)
 * 
 * Provides:
 * 1. Deterministic, category-aware review IDs to eliminate duplicate review creation.
 * 2. Multi-article evidence tracking (articleIds, articleTitles, occurrences).
 * 3. Safe alias & corporate normalization.
 * 4. Existing EntityReview consolidation and repair backed by Firebase Admin SDK.
 */

import { getServerDb, cleanServerData } from '../serverFirestoreAdapter';
import {
  Company,
  EntityReview,
  Product,
  ReviewStatus,
  ProductLifecycleStatus,
  ProductEntityLevel,
  ProductVerification,
} from '../../types';
import { normalizeDeviceCategory } from '../../utils/categoryModel';
import {
  CANONICAL_COMPANIES_REGISTRY,
  CANONICAL_PRODUCTS_REGISTRY,
  checkCompanyCollision,
  checkProductCollision,
  catalogProductCategoryKey,
  CompanyResolutionResult,
  generateCanonicalCompanyId,
  generateCanonicalProductId,
  getMergedCanonicalCompanies,
  getMergedCanonicalProducts,
  isGenericProductToken,
  normalizeCompanyName,
  normalizeEntityKey,
  ProductResolutionResult,
  resolveCompanySafe as resolveCompanyCanonical,
  resolveProductSafe as resolveProductCanonical,
  validateCanonicalAlias,
} from '../../services/canonicalEntities';
import { invalidateCanonicalContextCache } from './canonicalContextCache';
import { generateCanonicalReviewId } from '../../utils/entityReviewId';

export { normalizeCompanyName, normalizeEntityKey, generateCanonicalReviewId };

/**
 * Records or updates an unresolved EntityReview deterministically in Firestore using Admin SDK.
 * Ensures duplicateReviewRate = 0 by aggregating occurrences into the canonical document.
 */
export async function recordEntityReview(params: {
  entityType: 'COMPANY' | 'PRODUCT';
  detectedName: string;
  category?: string;
  confidence: number;
  articleId: string;
  articleTitle: string;
  reason?: string;
}): Promise<string> {
  const { reviewId, normalizedKey, canonicalCategory } = generateCanonicalReviewId(
    params.entityType,
    params.detectedName,
    params.category
  );

  const db = getServerDb();
  const now = new Date().toISOString();
  const reviewRef = db.collection('entityReview').doc(reviewId);
  const existingSnap = await reviewRef.get();

  const isExisting = typeof existingSnap.exists === 'function'
    ? (existingSnap as any).exists()
    : Boolean(existingSnap.exists);

  if (!isExisting) {
    // Prevent cross-category duplicate pending/resolved reviews for the same normalized entity
    let crossCatSnap: FirebaseFirestore.QuerySnapshot | null = null;
    try {
      const colRef: any = db.collection('entityReview');
      if (typeof colRef.where === 'function') {
        crossCatSnap = await colRef
          .where('normalizedKey', '==', normalizedKey)
          .get();
      }
    } catch {
      crossCatSnap = null;
    }

    if (crossCatSnap && !crossCatSnap.empty) {
      const matching = crossCatSnap.docs
        .map((d: any) => ({ id: d.id, ref: d.ref, data: d.data() as any }))
        .filter((d: any) => (d.data.type || d.data.entityType) === params.entityType);

      // If already dismissed, rejected, or resolved under another category, do not re-create noise
      const terminalMatch = matching.find((m: any) =>
        ['RESOLVED_EXISTING', 'PROMOTED_NEW', 'APPROVED', 'DISMISSED_NON_STRATEGIC', 'REJECTED'].includes(m.data.status)
      );
      if (terminalMatch) {
        return terminalMatch.id;
      }

      // If already pending under another category (e.g., OTHER/UNKNOWN vs SMARTPHONE), aggregate into it
      const existingPending = matching.find((m: any) => m.data.status === 'PENDING');
      if (existingPending) {
        const existing = existingPending.data;
        const updatedArticleIds = Array.from(
          new Set([...(existing?.articleIds || [existing?.articleId]), params.articleId].filter(Boolean))
        );
        const updatedArticleTitles = Array.from(
          new Set([...(existing?.articleTitles || [existing?.articleTitle]), params.articleTitle].filter(Boolean))
        );
        const preferredCategory =
          params.entityType === 'PRODUCT' &&
          (!existing.category || existing.category === 'OTHER' || existing.category === 'UNKNOWN') &&
          canonicalCategory !== 'OTHER'
            ? canonicalCategory
            : existing.category;

        await writeArticleDependencies(db, [params.articleId], (transaction) => {
          transaction.update(existingPending.ref, cleanServerData({
            occurrences: (existing?.occurrences || 1) + 1,
            articleIds: updatedArticleIds,
            articleTitles: updatedArticleTitles,
            category: preferredCategory,
            lastSeenAt: now,
            confidence: Math.max(existing?.confidence || 0, params.confidence),
          }));
        });
        return existingPending.id;
      }
    }

    // Create new canonical review document
    const newReview: any = {
      id: reviewId,
      type: params.entityType,
      entityType: params.entityType,
      detectedName: params.detectedName,
      rawText: params.detectedName,
      normalizedKey,
      category: params.entityType === 'PRODUCT' ? canonicalCategory : 'OTHER',
      reason: params.reason || `UNRESOLVED_${params.entityType}`,
      confidence: params.confidence,
      status: 'PENDING' as ReviewStatus,
      occurrences: 1,
      articleId: params.articleId,
      articleTitle: params.articleTitle,
      articleIds: [params.articleId],
      articleTitles: [params.articleTitle],
      createdAt: now,
      firstSeenAt: now,
      lastSeenAt: now,
    };
    if (params.entityType === 'COMPANY') {
      newReview.suggestedCompany = params.detectedName;
    } else {
      newReview.suggestedProduct = params.detectedName;
    }

    await writeArticleDependencies(db, [params.articleId], (transaction) => {
      transaction.set(reviewRef, cleanServerData(newReview));
    });
  } else {
    // Update existing canonical review with new citation
    const existing = existingSnap.data() as any;
    const updatedArticleIds = Array.from(new Set([...(existing?.articleIds || [existing?.articleId]), params.articleId]));
    const updatedArticleTitles = Array.from(new Set([...(existing?.articleTitles || [existing?.articleTitle]), params.articleTitle]));
    const occurrences = (existing?.occurrences || 1) + 1;

    await writeArticleDependencies(db, [params.articleId], (transaction) => {
      transaction.update(reviewRef, cleanServerData({
        occurrences,
        articleIds: updatedArticleIds,
        articleTitles: updatedArticleTitles,
        lastSeenAt: now,
        confidence: Math.max(existing?.confidence || 0, params.confidence),
      }));
    });
  }

  return reviewId;
}

/**
 * Resolves a company name against canonical registered companies & aliases.
 */
export function resolveCompanySafe(
  detectedName: string,
  canonicalCompanies?: Company[]
): CompanyResolutionResult {
  return resolveCompanyCanonical(detectedName, canonicalCompanies);
}

/**
 * Resolves a product name against canonical registered products & aliases.
 */
export function resolveProductSafe(
  detectedName: string,
  detectedCategory: string = 'OTHER',
  canonicalProducts?: Product[]
): ProductResolutionResult {
  return resolveProductCanonical(detectedName, detectedCategory, canonicalProducts);
}

/**
 * Migrates and consolidates existing fragmented EntityReview documents
 * into canonical deduplicated records.
 */
export async function repairAndConsolidateEntityReviews(): Promise<{
  beforeCount: number;
  consolidatedCount: number;
  duplicatesRemoved: number;
}> {
  const db = getServerDb();
  const reviewsSnap = await db.collection('entityReview').get();
  const allReviews = reviewsSnap.docs.map((d) => ({ docId: d.id, ...d.data() } as any));
  const beforeCount = allReviews.length;

  const canonicalGroups = new Map<string, any[]>();
  for (const r of allReviews) {
    const type = r.type || r.entityType || 'COMPANY';
    const name = r.detectedName || r.suggestedProduct || r.suggestedCompany || r.rawText || r.docId;
    const cat = r.category || 'OTHER';
    const { reviewId } = generateCanonicalReviewId(type, name, cat);

    if (!canonicalGroups.has(reviewId)) {
      canonicalGroups.set(reviewId, []);
    }
    canonicalGroups.get(reviewId)!.push(r);
  }

  let duplicatesRemoved = 0;

  for (const [canonicalId, group] of canonicalGroups.entries()) {
    const first = group[0];
    const type = first.type || first.entityType || 'COMPANY';
    const name = first.detectedName || first.suggestedProduct || first.suggestedCompany || first.rawText;
    const cat = first.category || 'OTHER';
    const { normalizedKey, canonicalCategory } = generateCanonicalReviewId(type, name, cat);

    const allArticleIds = Array.from(
      new Set(group.flatMap((g) => g.articleIds || (g.articleId ? [g.articleId] : [])))
    );
    const allArticleTitles = Array.from(
      new Set(group.flatMap((g) => g.articleTitles || (g.articleTitle ? [g.articleTitle] : [])))
    );

    const earliestCreatedAt = group
      .map((g) => g.createdAt || g.firstSeenAt)
      .filter(Boolean)
      .sort()[0] || new Date().toISOString();

    const latestSeenAt = group
      .map((g) => g.lastSeenAt || g.createdAt)
      .filter(Boolean)
      .sort()
      .reverse()[0] || earliestCreatedAt;

    const maxConfidence = Math.max(...group.map((g) => g.confidence || 0.8));
    const status = group.some((g) => g.status === 'APPROVED')
      ? 'APPROVED'
      : group.some((g) => g.status === 'REJECTED')
      ? 'REJECTED'
      : 'PENDING';

    const consolidatedDoc: any = {
      id: canonicalId,
      type,
      entityType: type,
      detectedName: name,
      rawText: name,
      normalizedKey,
      category: type === 'PRODUCT' ? canonicalCategory : 'OTHER',
      reason: first.reason || `UNRESOLVED_${type}`,
      confidence: maxConfidence,
      status,
      occurrences: group.reduce((sum, g) => sum + (g.occurrences || 1), 0),
      articleId: allArticleIds[0] || first.articleId || 'unknown',
      articleTitle: allArticleTitles[0] || first.articleTitle || '',
      articleIds: allArticleIds,
      articleTitles: allArticleTitles,
      createdAt: earliestCreatedAt,
      firstSeenAt: earliestCreatedAt,
      lastSeenAt: latestSeenAt,
    };

    if (type === 'COMPANY') {
      consolidatedDoc.suggestedCompany = name;
    } else {
      consolidatedDoc.suggestedProduct = name;
    }

    await writeArticleDependencies(db, allArticleIds, (transaction) => {
      transaction.set(db.collection('entityReview').doc(canonicalId), cleanServerData(consolidatedDoc));
    });

    for (const item of group) {
      if (item.docId !== canonicalId) {
        await db.collection('entityReview').doc(item.docId).delete();
        duplicatesRemoved++;
      }
    }
  }

  return {
    beforeCount,
    consolidatedCount: canonicalGroups.size,
    duplicatesRemoved,
  };
}

/**
 * Links an EntityReview to an existing canonical Company or Product (Server Admin SDK).
 */
export async function linkEntityReviewToExisting(
  reviewId: string,
  params: {
    canonicalId: string;
    canonicalName: string;
    entityType: 'COMPANY' | 'PRODUCT';
    addAlias?: boolean;
  },
  actor = 'review-service',
  db = getServerDb(),
): Promise<{ success: boolean; review: EntityReview }> {
  if (params.entityType === 'PRODUCT') return linkProductReview(reviewId, params, actor, db);
  const reviewRef = db.collection('entityReview').doc(reviewId);
  const revSnap = await reviewRef.get();
  const isRevExists = typeof revSnap.exists === 'function' ? (revSnap as any).exists() : Boolean(revSnap.exists);
  if (!isRevExists) {
    throw new Error(`EntityReview "${reviewId}" does not exist.`);
  }

  const review = revSnap.data() as EntityReview;
  const now = new Date().toISOString();

  if (params.entityType === 'COMPANY') {
    const compDoc = await db.collection('companies').doc(params.canonicalId).get();
    const isCompExists = (typeof compDoc.exists === 'function' ? (compDoc as any).exists() : Boolean(compDoc.exists)) ||
      CANONICAL_COMPANIES_REGISTRY.some((c) => c.id === params.canonicalId);
    if (!isCompExists) {
      throw new Error(`Target company "${params.canonicalId}" does not exist in canonical registry.`);
    }

    if (params.addAlias && review.detectedName) {
      const aliasValidation = validateCanonicalAlias(review.detectedName);
      if (aliasValidation.valid && compDoc.exists) {
        const compData = compDoc.data() as Company;
        const currentAliases = compData.aliases || [];
        if (!currentAliases.some((a) => normalizeCompanyName(a) === normalizeCompanyName(review.detectedName))) {
          await db.collection('companies').doc(params.canonicalId).update(cleanServerData({
            aliases: [...currentAliases, review.detectedName],
            updatedAt: now,
          }));
        }
      }
    }
  }

  const updatedReviewData: Partial<EntityReview> = {
    status: 'RESOLVED_EXISTING',
    canonicalId: params.canonicalId,
    canonicalName: params.canonicalName,
    resolutionType: 'EXISTING',
    resolutionMethod: 'MANUAL_LINK',
    resolvedAt: now,
    reviewedAt: now,
  };

  await reviewRef.update(cleanServerData(updatedReviewData));

  return {
    success: true,
    review: {
      ...review,
      ...updatedReviewData,
    } as EntityReview,
  };
}

/**
 * Promotes an unresolved COMPANY EntityReview into a first-class canonical Company (Server Admin SDK).
 */
export async function promoteEntityReviewToCompany(
  reviewId: string,
  companyData: {
    name: string;
    aliases?: string[];
    categories?: string[];
    tracked?: boolean;
    website?: string;
  }
): Promise<{ success: boolean; company: Company }> {
  const db = getServerDb();
  const reviewRef = db.collection('entityReview').doc(reviewId);
  const revSnap = await reviewRef.get();
  const isRevExists = typeof revSnap.exists === 'function' ? (revSnap as any).exists() : Boolean(revSnap.exists);
  if (!isRevExists) {
    throw new Error(`EntityReview "${reviewId}" does not exist.`);
  }

  const compSnap = await db.collection('companies').get();
  const firestoreCompanies = compSnap.docs.map((d) => d.data() as Company);
  const allCompanies = getMergedCanonicalCompanies(firestoreCompanies);

  const cleanName = companyData.name.trim();
  if (!cleanName) {
    throw new Error('Company name cannot be empty.');
  }

  const rawAliases = companyData.aliases || [];
  const cleanAliases: string[] = [];
  for (const a of rawAliases) {
    const val = validateCanonicalAlias(a);
    if (!val.valid) {
      throw new Error(`Invalid alias "${a}": ${val.reason}`);
    }
    cleanAliases.push(a.trim());
  }

  const collision = checkCompanyCollision(cleanName, cleanAliases, allCompanies);
  if (collision.hasCollision) {
    throw new Error(
      `Cannot promote company "${cleanName}": ${collision.reason} Please link to existing canonical entity instead.`
    );
  }

  const companyId = generateCanonicalCompanyId(cleanName);
  const now = new Date().toISOString();

  const newCompany: Company = {
    id: companyId,
    name: cleanName,
    aliases: cleanAliases,
    website: companyData.website || '',
    isMyCompany: false,
    isCompetitor: companyData.tracked ?? false,
    categories: companyData.categories && companyData.categories.length > 0 ? companyData.categories : ['Smartphones'],
    active: true,
    createdAt: now,
    updatedAt: now,
    provenance: `promoted_from_review_${reviewId}`,
  };

  const batch = db.batch();
  batch.set(db.collection('companies').doc(companyId), cleanServerData(newCompany));
  batch.update(reviewRef, cleanServerData({
    status: 'PROMOTED_NEW',
    canonicalId: companyId,
    canonicalName: cleanName,
    resolutionType: 'PROMOTED_NEW',
    resolutionMethod: 'MANUAL_PROMOTION',
    resolvedAt: now,
    reviewedAt: now,
  }));

  await batch.commit();
  invalidateCanonicalContextCache();

  return { success: true, company: newCompany };
}

/**
 * Promotes an unresolved PRODUCT EntityReview into a first-class canonical Product (Server Admin SDK).
 */
export interface ProductPromotionInput {
  name: string;
  companyId: string;
  category: string;
  subcategory?: string;
  lifecycle?: ProductLifecycleStatus;
  entityLevel?: ProductEntityLevel;
  aliases?: string[];
}

export class CatalogReviewError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function requireDocumentId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !id.trim() || id.length > 220 || id.includes('/') || id === '.' || id === '..') {
    throw new CatalogReviewError('Invalid catalog document identifier.');
  }
}

function requireCanonicalProductId(id: string) {
  if (!/^prod-[a-z0-9]+-[a-z0-9_-]+$/.test(id)) throw new CatalogReviewError('Invalid canonical product identifier.');
}

async function readProductReview(tx: Transaction, db: Firestore, reviewId: string) {
  const ref = db.collection('entityReview').doc(reviewId);
  const snapshot = await tx.get(ref);
  if (!snapshot.exists) throw new CatalogReviewError('Product review does not exist.', 404);
  const review = snapshot.data() as EntityReview;
  const lease = (await tx.get(db.doc(HISTORICAL_CLEANUP_LEASE_PATH))).data();
  if (lease?.status === 'ACTIVE' && lease.expiresAtMs > Date.now()) {
    throw new CatalogReviewError('Historical cleanup is active. Retry the decision after it completes.', 409);
  }
  await assertArticlesNotDeleted(db, tx, [review.articleId, ...(review.articleIds || [])].filter(Boolean));
  if ((review.entityType || review.type) !== 'PRODUCT') throw new CatalogReviewError('Review must refer to a product.');
  return { ref, review };
}

async function readProductCatalog(tx: Transaction, db: Firestore) {
  // Serialize catalog identity and alias decisions, including decisions that create different documents.
  const guard = db.collection('system').doc('productCatalogRevision');
  await tx.get(guard);
  const rows = await tx.get(db.collection('products'));
  const persisted = rows.docs.map(doc => ({ ...(doc.data() as Product), catalogDocumentId: doc.id }));
  return { guard, persisted, products: getMergedCanonicalProducts(persisted) };
}

function assertCompatibleReviewCategory(review: EntityReview, category: string) {
  const expected = normalizeDeviceCategory(review.category);
  if (expected !== 'UNKNOWN' && catalogProductCategoryKey(review.category) !== 'other' &&
      catalogProductCategoryKey(review.category) !== catalogProductCategoryKey(category)) {
    throw new CatalogReviewError('Review category does not match the canonical product category.');
  }
}

async function linkProductReview(
  reviewId: string,
  params: { canonicalId: string; addAlias?: boolean },
  actor: string,
  db: Firestore,
): Promise<{ success: boolean; review: EntityReview }> {
  requireDocumentId(reviewId);
  requireDocumentId(params.canonicalId);
  requireCanonicalProductId(params.canonicalId);
  if (params.addAlias !== undefined && typeof params.addAlias !== 'boolean') throw new CatalogReviewError('Invalid alias option.');
  const result = await db.runTransaction(async tx => {
    const { ref, review } = await readProductReview(tx, db, reviewId);
    if (review.status === 'RESOLVED_EXISTING' && review.canonicalId === params.canonicalId &&
        Boolean(review.aliasAdded) === Boolean(params.addAlias)) return review;
    if (review.status !== 'PENDING') throw new CatalogReviewError('Review has already been decided.', 409);
    const { guard, products, persisted } = await readProductCatalog(tx, db);
    const target = products.find(product => product.id === params.canonicalId);
    if (!target) throw new CatalogReviewError('Canonical product does not exist.', 404);
    assertCompatibleReviewCategory(review, target.category);
    const now = new Date().toISOString();
    if (params.addAlias) {
      const alias = review.detectedName?.trim();
      if (!alias || !validateCanonicalAlias(alias).valid) throw new CatalogReviewError('The review does not contain a valid alias.');
      const key = normalizeEntityKey(alias);
      const collision = products.some(product => product.id !== target.id && product.companyId === target.companyId &&
        [product.name, ...product.aliases].some(label => normalizeEntityKey(label) === key));
      if (collision) throw new CatalogReviewError('Alias is already used by another product for this manufacturer.', 409);
      const legacy = persisted.find(product => product.id === target.id);
      if (legacy && (legacy.catalogDocumentId !== target.id || legacy.companyId !== target.companyId || typeof legacy.name !== 'string' ||
          normalizeEntityKey(legacy.name) !== normalizeEntityKey(target.name) ||
          catalogProductCategoryKey(legacy.category) !== catalogProductCategoryKey(target.category))) {
        throw new CatalogReviewError('Resolve the stored identity conflict before changing aliases.', 409);
      }
      if (![target.name, ...target.aliases].some(label => normalizeEntityKey(label) === key)) {
        const productRef = db.collection('products').doc(target.id);
        const aliases = [...target.aliases, alias];
        if (legacy) tx.update(productRef, { aliases, updatedAt: now });
        else {
          const raw = CANONICAL_PRODUCTS_REGISTRY.find(product => product.id === target.id);
          if (!raw) throw new CatalogReviewError('The product has no authoritative record.', 409);
          tx.create(productRef, cleanServerData({ ...raw, aliases, updatedAt: now, provenance: 'canonical-alias-review:' + reviewId }));
        }
      }
    }
    const decision = {
      status: 'RESOLVED_EXISTING', canonicalId: target.id, canonicalName: target.name,
      resolutionType: 'EXISTING', resolutionMethod: 'MANUAL_LINK', aliasAdded: Boolean(params.addAlias),
      resolvedAt: now, reviewedAt: now, resolvedBy: actor,
    } as const;
    tx.update(ref, decision);
    tx.set(guard, { updatedAt: now });
    return { ...review, ...decision };
  }, { maxAttempts: 5 });
  invalidateCanonicalContextCache();
  return { success: true, review: result };
}

export async function promoteEntityReviewToProduct(
  reviewId: string,
  productData: ProductPromotionInput,
  actor = 'review-service',
  db = getServerDb(),
): Promise<{ success: boolean; product: Product }> {
  requireDocumentId(reviewId);
  requireDocumentId(productData?.companyId);
  const name = typeof productData.name === 'string' ? productData.name.trim() : '';
  const deviceCategory = normalizeDeviceCategory(productData.category);
  const entityLevel = productData.entityLevel || 'PRODUCT_MODEL';
  const entryType = productEntryTypeFromLevel(entityLevel);
  const lifecycle = productData.lifecycle || 'UNKNOWN';
  if (!name || name.length > 180 || !normalizeEntityKey(name) || !entryType ||
      deviceCategory === 'UNKNOWN' || catalogProductCategoryKey(productData.category) === 'other' ||
      !['UNKNOWN', 'RUMORED', 'PROTOTYPE', 'ANNOUNCED', 'RELEASED', 'DISCONTINUED'].includes(lifecycle) ||
      (productData.subcategory !== undefined && typeof productData.subcategory !== 'string') ||
      (productData.aliases !== undefined && !Array.isArray(productData.aliases))) {
    throw new CatalogReviewError('A name, valid category, lifecycle and entity level are required.');
  }
  const aliases = new Map<string, string>();
  for (const alias of productData.aliases || []) {
    if (typeof alias !== 'string' || !validateCanonicalAlias(alias).valid) throw new CatalogReviewError('Invalid product alias.');
    aliases.set(normalizeEntityKey(alias), alias.trim());
  }
  const id = generateCanonicalProductId(productData.companyId, name);
  requireCanonicalProductId(id);
  const product = await db.runTransaction(async tx => {
    const { ref, review } = await readProductReview(tx, db, reviewId);
    const { guard, products, persisted } = await readProductCatalog(tx, db);
    const existing = persisted.find(row => row.id === id && row.catalogDocumentId === id);
    if (review.status === 'PROMOTED_NEW' && review.canonicalId === id && existing &&
        existing.companyId === productData.companyId && normalizeEntityKey(existing.name) === normalizeEntityKey(name) &&
        catalogProductCategoryKey(existing.category) === catalogProductCategoryKey(productData.category) && existing.entityLevel === entityLevel) {
      const { catalogDocumentId: ignored, ...stored } = existing;
      return stored;
    }
    if (review.status !== 'PENDING') throw new CatalogReviewError('Review has already been decided.', 409);
    assertCompatibleReviewCategory(review, productData.category);
    const company = await tx.get(db.collection('companies').doc(productData.companyId));
    if (!company.exists && !CANONICAL_COMPANIES_REGISTRY.some(entry => entry.id === productData.companyId)) {
      throw new CatalogReviewError('Select an existing canonical manufacturer.');
    }
    const collision = checkProductCollision(name, productData.category, productData.companyId, [...aliases.values()], products);
    const sameManufacturerAlias = products.some(candidate => candidate.companyId === productData.companyId &&
      [candidate.name, ...candidate.aliases].some(label => aliases.has(normalizeEntityKey(label)) || normalizeEntityKey(label) === normalizeEntityKey(name)));
    if (existing || collision.hasCollision || sameManufacturerAlias) {
      throw new CatalogReviewError(collision.reason || 'Product identity or alias is already in use.', 409);
    }
    const now = new Date().toISOString();
    const next: Product = {
      id, companyId: productData.companyId, name, aliases: [...aliases.values()],
      category: normalizeCatalogCategoryDisplay(productData.category), subcategory: productData.subcategory,
      lifecycle, entityLevel, entryType, active: true, createdAt: now, updatedAt: now,
      provenance: 'promoted_from_review_' + reviewId,
    };
    tx.create(db.collection('products').doc(id), cleanServerData(next));
    tx.update(ref, {
      status: 'PROMOTED_NEW', canonicalId: id, canonicalName: name,
      resolutionType: 'PROMOTED_NEW', resolutionMethod: 'MANUAL_PROMOTION',
      resolvedAt: now, reviewedAt: now, resolvedBy: actor,
    });
    tx.set(guard, { updatedAt: now });
    return next;
  }, { maxAttempts: 5 });
  invalidateCanonicalContextCache();
  return { success: true, product };
}

export async function recordProductVerification(
  productId: string,
  input: Omit<ProductVerification, 'productId' | 'verifiedAt' | 'reviewedBy'> & { lifecycle?: ProductLifecycleStatus },
  actor: string,
  db = getServerDb(),
): Promise<ProductVerification> {
  requireDocumentId(productId);
  requireCanonicalProductId(productId);
  const record: ProductVerification = {
    id: input?.id, productId, source: input?.source,
    ...(input?.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
    ...(input?.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
    ...(input?.lifecycle !== undefined ? { lifecycleTransition: input.lifecycle } : {}),
    claim: input?.claim, evidenceType: input?.evidenceType, scope: input?.scope, decision: input?.decision,
    ...(input?.claimAttested === true ? { claimAttested: true } : {}),
    provenance: input?.provenance, verifiedAt: new Date().toISOString(), reviewedBy: actor,
  };
  requireDocumentId(record.id);
  if (!isProductVerification(record, productId)) throw new CatalogReviewError('Evidence requires a compatible claim, source, scope and decision.');
  const result = await db.runTransaction(async tx => {
    const ref = db.collection('products').doc(productId);
    const snapshot = await tx.get(ref);
    const stored = snapshot.data() as Product | undefined;
    const raw = CANONICAL_PRODUCTS_REGISTRY.find(product => product.id === productId);
    if (!stored && !raw) throw new CatalogReviewError('Canonical product does not exist.', 404);
    if (stored && (stored.id !== productId || (raw &&
      (stored.companyId !== raw.companyId || typeof stored.name !== 'string' || normalizeEntityKey(stored.name) !== normalizeEntityKey(raw.name) ||
       catalogProductCategoryKey(stored.category) !== catalogProductCategoryKey(raw.category))))) {
      throw new CatalogReviewError('Resolve the stored identity conflict before recording evidence.', 409);
    }
    if (stored?.verificationRecords !== undefined && !Array.isArray(stored.verificationRecords)) {
      throw new CatalogReviewError('Existing evidence requires inspection.', 409);
    }
    const records = stored?.verificationRecords || [];
    const sameId = records.filter(entry => entry?.id === record.id);
    if (sameId.length > 1) throw new CatalogReviewError('Duplicate evidence decision IDs require inspection.', 409);
    const prior = sameId[0];
    if (prior) {
      if (isProductVerification(prior, productId) &&
          [...new Set([...Object.keys(prior), ...Object.keys(record)])].filter(key => key !== 'verifiedAt').every(key =>
            prior[key as keyof ProductVerification] === record[key as keyof ProductVerification])) return prior;
      throw new CatalogReviewError('Evidence decision ID is already in use.', 409);
    }
    const committed = { ...record, verifiedAt: snapshot.readTime.toDate().toISOString() };
    const verificationRecords = [...records, committed];
    const updates = cleanServerData({ verificationRecords, lifecycle: committed.lifecycleTransition, updatedAt: committed.verifiedAt });
    if (stored) tx.update(ref, updates);
    else if (raw) tx.create(ref, cleanServerData({ ...raw, ...updates }));
    return committed;
  });
  invalidateCanonicalContextCache();
  return result;
}

/**
 * Dismisses an EntityReview as a non-strategic hardware concept (Server Admin SDK).
 */
export async function dismissEntityReviewAsNonStrategic(
  reviewId: string,
  reason?: string
): Promise<{ success: boolean }> {
  const db = getServerDb();
  const reviewRef = db.collection('entityReview').doc(reviewId);
  const now = new Date().toISOString();

  await reviewRef.update(cleanServerData({
    status: 'DISMISSED_NON_STRATEGIC',
    resolutionType: 'NON_STRATEGIC',
    resolutionMethod: 'DISMISS',
    nonStrategicReason: reason || 'NON_STRATEGIC_CONCEPT',
    resolvedAt: now,
    reviewedAt: now,
  }));

  return { success: true };
}

/**
 * Rejects an EntityReview (Server Admin SDK).
 */
export async function rejectEntityReview(
  reviewId: string,
  reason?: string
): Promise<{ success: boolean }> {
  const db = getServerDb();
  const reviewRef = db.collection('entityReview').doc(reviewId);
  const now = new Date().toISOString();

  await reviewRef.update(cleanServerData({
    status: 'REJECTED',
    resolutionType: 'REJECTED',
    nonStrategicReason: reason || 'INVALID_EXTRACTION',
    resolvedAt: now,
    reviewedAt: now,
  }));

  return { success: true };
}

/**
 * Batch-links multiple explicitly selected EntityReviews to one canonical entity (Server Admin SDK).
 * Requires explicit reviewIds and explicit confirmation; never auto-approves uncertain items.
 */
export async function batchLinkEntityReviews(
  reviewIds: string[],
  params: {
    canonicalId: string;
    canonicalName: string;
    entityType: 'COMPANY' | 'PRODUCT';
    addAlias?: boolean;
    confirmed: boolean;
  }
): Promise<{ success: boolean; linkedIds: string[]; skippedIds: Array<{ id: string; reason: string }> }> {
  if (!params.confirmed) {
    throw new Error('Explicit administrator confirmation is required for batch linking.');
  }
  const uniqueIds = Array.from(new Set(reviewIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('At least one review ID must be selected.');
  }

  const linkedIds: string[] = [];
  const skippedIds: Array<{ id: string; reason: string }> = [];

  for (const id of uniqueIds) {
    try {
      await linkEntityReviewToExisting(id, {
        canonicalId: params.canonicalId,
        canonicalName: params.canonicalName,
        entityType: params.entityType,
        addAlias: params.addAlias,
      });
      linkedIds.push(id);
    } catch (err: unknown) {
      skippedIds.push({ id, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  return { success: true, linkedIds, skippedIds };
}

/**
 * Batch-dismisses multiple explicitly selected EntityReviews as non-strategic (Server Admin SDK).
 */
export async function batchDismissEntityReviews(
  reviewIds: string[],
  params: { reason?: string; confirmed: boolean }
): Promise<{ success: boolean; dismissedIds: string[] }> {
  if (!params.confirmed) {
    throw new Error('Explicit administrator confirmation is required for batch dismissal.');
  }
  const uniqueIds = Array.from(new Set(reviewIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('At least one review ID must be selected.');
  }

  const db = getServerDb();
  const now = new Date().toISOString();
  const reason = params.reason || 'NON_STRATEGIC_CONCEPT';
  const dismissedIds: string[] = [];

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    const batch = db.batch();
    for (const id of chunk) {
      batch.update(
        db.collection('entityReview').doc(id),
        cleanServerData({
          status: 'DISMISSED_NON_STRATEGIC',
          resolutionType: 'NON_STRATEGIC',
          resolutionMethod: 'DISMISS',
          nonStrategicReason: reason,
          resolvedAt: now,
          reviewedAt: now,
        })
      );
      dismissedIds.push(id);
    }
    await batch.commit();
  }

  return { success: true, dismissedIds };
}

