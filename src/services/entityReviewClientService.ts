import { getAuthorizedApiHeaders } from './apiSessionClient';
/**
 * Signalyn Frontend Client Entity Review Service
 * 
 * Provides analyst client-side actions for entity resolution:
 * - Linking EntityReview to existing canonical entities
 * - Promoting EntityReview to Company
 * - Promoting EntityReview to Product
 * - Dismissing EntityReview as non-strategic
 * - Rejecting EntityReview
 * 
 * Safe for client-side bundle execution via Web SDK.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  Company,
  EntityReview,
  Product,
  ProductLifecycleStatus,
  ProductEntityLevel,
} from '../types';
import {
  CANONICAL_COMPANIES_REGISTRY,
  checkCompanyCollision,
  generateCanonicalCompanyId,
  getMergedCanonicalCompanies,
  normalizeCompanyName,
  normalizeEntityKey,
  validateCanonicalAlias,
} from './canonicalEntities';
import { generateCanonicalReviewId } from '../utils/entityReviewId';

export { generateCanonicalReviewId };

function cleanClientData(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) return obj.filter((x) => x !== undefined).map(cleanClientData);
  if (typeof obj === 'object' && !(obj instanceof Date)) {
    const res: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        res[k] = cleanClientData(v);
      }
    }
    return res;
  }
  return obj;
}

async function postProductDecision<T>(path: string, data: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: await getAuthorizedApiHeaders(true),
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok || result.success !== true) throw new Error(result.error || 'Product decision failed.');
  return result as T;
}

export async function submitCatalogVerification(productId: string, decision: Record<string, string>) {
  return postProductDecision('/api/catalog/products/' + encodeURIComponent(productId) + '/verification', { ...decision, claimAttested: decision.claimAttested === 'true' });
}

export async function linkEntityReviewToExisting(
  reviewId: string,
  params: {
    canonicalId: string;
    canonicalName: string;
    entityType: 'COMPANY' | 'PRODUCT';
    addAlias?: boolean;
  }
): Promise<{ success: boolean; review: EntityReview }> {
  if (params.entityType === 'PRODUCT') {
    return postProductDecision('/api/catalog/product-reviews/' + encodeURIComponent(reviewId) + '/link', params);
  }
  const reviewRef = doc(db, 'entityReview', reviewId);
  const revSnap = await getDoc(reviewRef);
  if (!revSnap.exists()) {
    throw new Error(`EntityReview "${reviewId}" does not exist.`);
  }

  const review = revSnap.data() as EntityReview;
  const now = new Date().toISOString();

  if (params.entityType === 'COMPANY') {
    const compDoc = await getDoc(doc(db, 'companies', params.canonicalId));
    const compExists = compDoc.exists() || CANONICAL_COMPANIES_REGISTRY.some((c) => c.id === params.canonicalId);
    if (!compExists) {
      throw new Error(`Target company "${params.canonicalId}" does not exist in canonical registry.`);
    }

    if (params.addAlias && review.detectedName) {
      const aliasValidation = validateCanonicalAlias(review.detectedName);
      if (aliasValidation.valid && compDoc.exists()) {
        const compData = compDoc.data() as Company;
        const currentAliases = compData.aliases || [];
        if (!currentAliases.some((a) => normalizeCompanyName(a) === normalizeCompanyName(review.detectedName))) {
          await updateDoc(doc(db, 'companies', params.canonicalId), {
            aliases: [...currentAliases, review.detectedName],
            updatedAt: now,
          });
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

  await updateDoc(reviewRef, cleanClientData(updatedReviewData));

  return {
    success: true,
    review: {
      ...review,
      ...updatedReviewData,
    } as EntityReview,
  };
}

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
  const reviewRef = doc(db, 'entityReview', reviewId);
  const revSnap = await getDoc(reviewRef);
  if (!revSnap.exists()) {
    throw new Error(`EntityReview "${reviewId}" does not exist.`);
  }

  const compSnap = await getDocs(collection(db, 'companies'));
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

  const batch = writeBatch(db);
  batch.set(doc(db, 'companies', companyId), cleanClientData(newCompany));
  batch.update(reviewRef, {
    status: 'PROMOTED_NEW',
    canonicalId: companyId,
    canonicalName: cleanName,
    resolutionType: 'PROMOTED_NEW',
    resolutionMethod: 'MANUAL_PROMOTION',
    resolvedAt: now,
    reviewedAt: now,
  });

  await batch.commit();

  return { success: true, company: newCompany };
}

export async function promoteEntityReviewToProduct(
  reviewId: string,
  productData: {
    name: string;
    companyId: string;
    category: string;
    subcategory?: string;
    lifecycle?: ProductLifecycleStatus;
    entityLevel?: ProductEntityLevel;
    aliases?: string[];
  }
): Promise<{ success: boolean; product: Product }> {
  return postProductDecision('/api/catalog/product-reviews/' + encodeURIComponent(reviewId) + '/promote', productData);
}

export async function dismissEntityReviewAsNonStrategic(
  reviewId: string,
  reason?: string
): Promise<{ success: boolean }> {
  const reviewRef = doc(db, 'entityReview', reviewId);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reviewRef);
    if (!snapshot.exists()) throw new Error('Entity review does not exist.');
    const status = snapshot.data().status;
    if (status === 'DISMISSED_NON_STRATEGIC') return;
    if (status !== 'PENDING') throw new Error('Entity review has already been decided.');
    const now = new Date().toISOString();
      transaction.update(reviewRef, {
      status: 'DISMISSED_NON_STRATEGIC',
      resolutionType: 'NON_STRATEGIC',
      resolutionMethod: 'DISMISS',
      nonStrategicReason: reason || 'Concept deemed out of competitive scope',
      resolvedAt: now,
      reviewedAt: now,
    });
  });

  return { success: true };
}

export async function rejectEntityReview(
  reviewId: string,
  reason?: string
): Promise<{ success: boolean }> {
  const reviewRef = doc(db, 'entityReview', reviewId);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reviewRef);
    if (!snapshot.exists()) throw new Error('Entity review does not exist.');
    const status = snapshot.data().status;
    if (status === 'REJECTED') return;
    if (status !== 'PENDING') throw new Error('Entity review has already been decided.');
    const now = new Date().toISOString();
      transaction.update(reviewRef, {
      status: 'REJECTED',
      resolutionType: 'REJECTED',
      resolutionMethod: 'REJECT',
      rejectionReason: reason || 'Entity extraction determined invalid or hallucinated',
      resolvedAt: now,
      reviewedAt: now,
    });
  });

  return { success: true };
}

/**
 * Deterministic brand / product-family grouping key for Entity Reviews UI.
 */
export function deriveEntityFamilyGroupKey(review: EntityReview): string {
  const raw = (review.detectedName || '').trim();
  if (!raw) return 'Other Entities';

  if (review.type === 'COMPANY') {
    const firstWord = raw.split(/\s+/)[0] || raw;
    return firstWord.length >= 2 ? firstWord.toUpperCase() : raw.toUpperCase();
  }

  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    return `${tokens[0]} ${tokens[1]}`.replace(/[^a-zA-Z0-9\s\-+]/g, '').trim() || raw;
  }
  return tokens[0] || raw;
}

/**
 * Batch-links multiple explicitly selected EntityReviews to one canonical entity.
 */
export async function batchLinkEntityReviews(
  reviewIds: string[],
  params: {
    canonicalId: string;
    canonicalName: string;
    entityType: 'COMPANY' | 'PRODUCT';
    addAlias?: boolean;
  }
): Promise<{ linkedIds: string[]; skipped: Array<{ id: string; reason: string }>; resolvedAt: string }> {
  const uniqueIds = Array.from(new Set(reviewIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('Select at least one entity review to link.');
  }

  const linkedIds: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const resolvedAt = new Date().toISOString();

  for (const id of uniqueIds) {
    try {
      await linkEntityReviewToExisting(id, params);
      linkedIds.push(id);
    } catch (err: unknown) {
      skipped.push({ id, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  return { linkedIds, skipped, resolvedAt };
}

/**
 * Batch-dismisses multiple explicitly selected EntityReviews as non-strategic.
 */
export async function batchDismissEntityReviews(
  reviewIds: string[],
  reason?: string
): Promise<{ dismissedIds: string[]; resolvedAt: string }> {
  const uniqueIds = Array.from(new Set(reviewIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw new Error('Select at least one entity review to dismiss.');
  }

  const resolvedAt = new Date().toISOString();
  const finalReason = reason?.trim() || 'Concept deemed out of competitive scope';

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    await runTransaction(db, async transaction => {
      const refs = chunk.map(id => doc(db, 'entityReview', id));
      const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
      if (snapshots.some(snapshot => !snapshot.exists() ||
          !['PENDING', 'DISMISSED_NON_STRATEGIC'].includes(snapshot.data()?.status))) {
        throw new Error('One or more reviews have already been decided.');
      }
      for (const snapshot of snapshots) {
        if (snapshot.data()?.status === 'DISMISSED_NON_STRATEGIC') continue;
        transaction.update(snapshot.ref, {
          status: 'DISMISSED_NON_STRATEGIC', resolutionType: 'NON_STRATEGIC', resolutionMethod: 'DISMISS',
          nonStrategicReason: finalReason, resolvedAt, reviewedAt: resolvedAt,
        });
      }
    });
  }

  return { dismissedIds: uniqueIds, resolvedAt };
}

