import React, { useState, useMemo } from 'react';
import { submitCatalogVerification } from '../../services/entityReviewClientService';
import { useApp } from '../../context/AppContext';
import {
  Smartphone,
  Search,
  Tag,
  ShieldCheck,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  Layers,
  Info,
  Globe,
  Calendar,
  ChevronDown,
  ChevronUp,
  Database,
  RotateCcw,
} from 'lucide-react';
import {
  inspectCanonicalProductCatalog,
  getMergedCanonicalCompanies,
} from '../../services/canonicalEntities';
import {
  matchesLifecycleFilter,
  getProductCatalogStatistics,
  productVerificationStatus,
  isProductVerification,
  isProductEvidenceUrl,
  PRODUCT_EVIDENCE_CLAIMS,
  getProductMarketEvidence,
} from '../../services/productAuditRegistry';
import {
  ProductLifecycleFilter,
  ProductEntryType,
  ProductLifecycleStatus,
} from '../../types';
import {
  AppPage,
  PageHeader,
  EmptyStateCard,
  SemanticBadge,
  PaginationBar,
  Button,
} from '../common/DesignSystem';
import {
  normalizeCatalogCategoryDisplay,
  ensureFiniteCount,
} from '../../utils/dataIntegrityContracts';

function CatalogVerificationForm({ productId, reload }: { productId: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error: boolean }>();
  const [decisionId, setDecisionId] = useState<string>();
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value).trim()]).filter(([, value]) => value));
    const id = decisionId || crypto.randomUUID();
    setDecisionId(id);
    setBusy(true);
    setNotice(undefined);
    try {
      await submitCatalogVerification(productId, { ...data, id });
      setDecisionId(undefined);
      form.reset();
      setNotice({ message: 'Verification decision saved.', error: false });
      await reload();
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : 'Verification could not be saved.', error: true });
    } finally {
      setBusy(false);
    }
  };
  const control = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200';
  return (
    <details className="rounded-lg border border-slate-800 p-3 text-xs">
      <summary className="cursor-pointer font-medium">Record verification decision</summary>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <fieldset disabled={busy} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="space-y-1">Claim
            <select name="claim" required className={control}>
              {PRODUCT_EVIDENCE_CLAIMS.map(claim => <option key={claim} value={claim}>{claim.replaceAll('_', ' ')}</option>)}
            </select>
          </label>
          <label className="space-y-1">Decision
            <select name="decision" className={control}><option value="VERIFIED">Verified</option><option value="REJECTED">Rejected</option></select>
          </label>
          <label className="space-y-1">Evidence type
            <select name="evidenceType" className={control}>
              <option value="MANUFACTURER">Manufacturer</option><option value="RETAILER">Retailer</option><option value="DOCUMENT">Document</option>
            </select>
          </label>
          <label className="space-y-1">Scope
            <select name="scope" className={control}><option value="GLOBAL">Global</option><option value="GR">Greece</option></select>
          </label>
          <label className="space-y-1">Source<input name="source" required maxLength={300} className={control} /></label>
          <label className="space-y-1">HTTPS source URL<input name="sourceUrl" type="url" maxLength={1500} className={control} /></label>
          <label className="space-y-1">Stable source ID<input name="sourceId" maxLength={300} className={control} /></label>
          <label className="space-y-1">Lifecycle change
            <select name="lifecycle" className={control}>
              <option value="">Keep current lifecycle</option><option value="ANNOUNCED">Announced</option>
              <option value="RELEASED">Released</option><option value="DISCONTINUED">Discontinued</option>
            </select>
          </label>
          <label className="space-y-1 sm:col-span-2">How the source supports or contradicts this claim<textarea name="provenance" required maxLength={2000} className={control} /></label>
          <label className="flex gap-2 sm:col-span-2"><input type="checkbox" name="claimAttested" value="true" /> I inspected the source and confirmed it supports this exact claim and scope.</label>
        </fieldset>
        <Button type="submit" size="sm" variant="secondary" disabled={busy}>{busy ? 'Saving…' : 'Save decision'}</Button>
        {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.message}</p>}
      </form>
    </details>
  );
}

export const ProductsView: React.FC = () => {
  const { products, companies, isLoading, error, canManage, refreshData } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [lifecycleFilter, setLifecycleFilter] = useState<ProductLifecycleFilter>('ALL');
  const [entryTypeFilter, setEntryTypeFilter] = useState<string>('ALL');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState<boolean>(false);

  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('NAME_ASC');
  const { products: allProducts, report: integrityReport } = useMemo(
    () => inspectCanonicalProductCatalog(products, companies), [products, companies]);
  const issuesByProduct = useMemo(() => integrityReport.findings.reduce((groups, finding) => {
      const group = groups.get(finding.productId) || [];
      group.push(finding);
      groups.set(finding.productId, group);
      return groups;
    }, new Map<string, typeof integrityReport.findings>()),
    [integrityReport.findings]);
  const allCompanies = useMemo(() => getMergedCanonicalCompanies(companies), [companies]);

  const stats = useMemo(() => getProductCatalogStatistics(allProducts), [allProducts]);

  const getCompanyName = (companyId: string) => {
    const found = allCompanies.find((c) => c.id === companyId);
    return found ? found.name : companyId;
  };

  const categories = useMemo(
    () =>
      Array.from(
        new Set(allProducts.map((p) => normalizeCatalogCategoryDisplay(p.category)))
      ),
    [allProducts]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProducts.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q));
      const matchesCompany = companyFilter === 'ALL' || p.companyId === companyFilter;
      const matchesCat =
        categoryFilter === 'ALL' ||
        normalizeCatalogCategoryDisplay(p.category) ===
          normalizeCatalogCategoryDisplay(categoryFilter);
      const matchesLife = lifecycleFilter === 'VERIFIED_ACTIVE'
        ? productVerificationStatus(p).verifiedActive
        : matchesLifecycleFilter(p.lifecycle, lifecycleFilter);
      const matchesEntry = entryTypeFilter === 'ALL' || p.entryType === entryTypeFilter;
      return matchesSearch && matchesCompany && matchesCat && matchesLife && matchesEntry;
    }).sort((left, right) => (sort === 'NAME_DESC' ? -1 : 1) *
      (left.name.localeCompare(right.name) || left.id.localeCompare(right.id)));
  }, [allProducts, searchQuery, companyFilter, categoryFilter, lifecycleFilter, entryTypeFilter, sort]);
  const pageSize = 18;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visiblePage = Math.min(page, totalPages);
  const visibleProducts = filtered.slice((visiblePage - 1) * pageSize, visiblePage * pageSize);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    companyFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    lifecycleFilter !== 'ALL' ||
    entryTypeFilter !== 'ALL';

  const handleClearFilters = () => {
    setPage(1);
    setSearchQuery('');
    setCompanyFilter('ALL');
    setCategoryFilter('ALL');
    setLifecycleFilter('ALL');
    setEntryTypeFilter('ALL');
  };

  const renderLifecycleBadge = (lifecycle?: ProductLifecycleStatus) => {
    const status = lifecycle || 'UNKNOWN';
    switch (status) {
      case 'RELEASED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <CheckCircle2 className="w-3 h-3" />
            RELEASED
          </span>
        );
      case 'ANNOUNCED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
            <Info className="w-3 h-3" />
            ANNOUNCED
          </span>
        );
      case 'RUMORED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <AlertTriangle className="w-3 h-3" />
            RUMORED / LEAK
          </span>
        );
      case 'PROTOTYPE':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-purple-500/15 text-purple-400 border border-purple-500/30">
            PROTOTYPE
          </span>
        );
      case 'DISCONTINUED':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 text-slate-400 border border-slate-700">
            DISCONTINUED
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 text-slate-400 border border-slate-700">
            UNVERIFIED
          </span>
        );
    }
  };

  const renderEntryTypeBadge = (entryType?: ProductEntryType) => {
    switch (entryType) {
      case 'INDIVIDUAL_MODEL':
        return (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
            Model
          </span>
        );
      case 'PRODUCT_SERIES':
        return (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
            Series
          </span>
        );
      case 'PRODUCT_FAMILY':
        return (
          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-fuchsia-500/10 text-fuchsia-300 border border-fuchsia-500/20">
            Family
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <AppPage>
      {/* Header */}
      <PageHeader
        badge="Strategic Hardware & Entity Recognition Catalog"
        title="Product Catalog & Aliases"
        description={`Tracking ${allProducts.length} canonical hardware models, series, and families across ${categories.length} strategic domains with grounded lifecycle provenance and Greek market availability.`}
        actions={
          <button
            onClick={() => { setExpandAll(previous => !previous); setExpandedCards({}); }}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-mono text-slate-300 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {expandAll ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 text-indigo-400" />
                <span>Collapse All Evidence & Aliases</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 text-indigo-400" />
                <span>Expand All Evidence & Aliases</span>
              </>
            )}
          </button>
        }
      />

      {/* C1 & C6: Dataset Scope Distinction & Catalog Integrity Bar */}
      <div className="px-4 py-3 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="flex items-start sm:items-center gap-2.5 text-slate-300">
          <Database className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5 sm:mt-0" />
          <div className="leading-relaxed">
            <strong className="text-slate-100">Dataset Scope Distinction:</strong> This catalog tracks{' '}
            <strong className="text-indigo-300">{allProducts.length} Strategic Hardware Models, Series & Families</strong>{' '}
            (including <strong className="text-emerald-400">{stats.verifiedActive} Verified Active</strong> commercial lines and{' '}
            <strong className="text-amber-400">{integrityReport.rumoredCount} Rumored</strong> entities) used for NLP entity recognition and competitive intelligence. Individual storage and color variants are managed in{' '}
            <span className="font-mono text-indigo-300">Retail Price Intelligence</span>.
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SemanticBadge variant={integrityReport.isValid ? 'verified' : 'error'}>
            {integrityReport.isValid
              ? `Catalog Integrity: ${integrityReport.auditedProductsCount}/${integrityReport.totalProducts} Audited`
              : `${integrityReport.auditedProductsCount}/${integrityReport.totalProducts} Audited · ${integrityReport.issues.length} Integrity Finding${integrityReport.issues.length === 1 ? '' : 's'}`}
          </SemanticBadge>
        </div>
      </div>

      {isLoading && <p role="status" className="text-sm text-slate-300">Loading stored records. The catalog below shows the available data.</p>}
      {error && !isLoading && <p role="alert" className="text-sm text-amber-300">Workspace data could not be refreshed. This catalog may be incomplete.</p>}

      {/* C2: Audit Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-mono uppercase text-[11px]">Verified Active</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-slate-100 tabular-nums">
            {ensureFiniteCount(stats.verifiedActive)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 font-mono">
            Active entries with verified release or announcement evidence
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-mono uppercase text-[11px]">Speculative / Rumored</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-400 tabular-nums">
            {integrityReport.rumoredCount}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 font-mono">
            Records classified as rumored
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-mono uppercase text-[11px]">Catalog Architecture</span>
            <Layers className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold text-white tabular-nums">
            {ensureFiniteCount(stats.individualModels)}{' '}
            <span className="text-xs font-normal text-slate-400 font-mono">Models</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 font-mono">
            +{ensureFiniteCount(stats.productSeries)} Series • +
            {ensureFiniteCount(stats.productFamilies)} Families
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span className="font-mono uppercase text-[11px]">Greek Market Audit</span>
            <Globe className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-400 tabular-nums">
            {ensureFiniteCount(
              stats.confirmedGreekMarketTotal ??
                ensureFiniteCount(stats.greekMarketOfficial) +
                  ensureFiniteCount(stats.greekMarketRetailConfirmed)
            )}{' '}
            <span className="text-xs font-normal text-slate-400 font-mono">Confirmed GR</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400 font-mono">
            {ensureFiniteCount(stats.greekMarketOfficial)} Official •{' '}
            {ensureFiniteCount(stats.greekMarketRetailConfirmed)} Retail •{' '}
            {ensureFiniteCount(stats.greekMarketUnknown)} Unverified
          </div>
        </div>
      </div>

      {/* C6: Actionable Integrity Alert Banner if Violations Detected */}
      {!integrityReport.isValid && (
        <details className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm">
          <summary className="cursor-pointer font-semibold text-rose-300">
            {integrityReport.findings.length} integrity findings across {integrityReport.affectedRecordCount} affected records
            {' · '}{integrityReport.totalProducts - integrityReport.auditedProductsCount} unaudited catalog entries
          </summary>
          <ul tabIndex={0} aria-label="Catalog integrity findings" className="mt-3 max-h-72 space-y-2 overflow-y-auto break-words text-xs text-slate-300">
            {integrityReport.findings.map((finding, index) => (
              <li key={index}>
                <strong>{finding.record}</strong> · {finding.severity} · {finding.rule}. {finding.remediation}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* C5: Combined Filter Bar & Live Result Count */}
      <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="relative lg:col-span-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search catalog by name, ID or alias"
              placeholder="Search model or alias..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-10 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <select
            aria-label="Filter by Manufacturer"
            value={companyFilter}
            onChange={(e) => { setCompanyFilter(e.target.value); setPage(1); }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Manufacturers ({allCompanies.length})</option>
            {allCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Hardware Domain"
            value={categoryFilter}
            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Hardware Domains ({categories.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Lifecycle Status"
            value={lifecycleFilter}
            onChange={(e) => { setLifecycleFilter(e.target.value as ProductLifecycleFilter); setPage(1); }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">Lifecycle: All ({stats.total})</option>
            <option value="VERIFIED_ACTIVE">Verified Active ({stats.verifiedActive})</option>
            <option value="RELEASED">Released Only ({stats.released})</option>
            <option value="ANNOUNCED">Announced Only ({stats.announced})</option>
            <option value="RUMORED">
              Rumored / Leaks ({integrityReport.rumoredCount})
            </option>
          </select>

          <select
            aria-label="Filter by Entry Type"
            value={entryTypeFilter}
            onChange={(e) => { setEntryTypeFilter(e.target.value); setPage(1); }}
            className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">Entry Type: All ({ensureFiniteCount(stats.total)})</option>
            <option value="INDIVIDUAL_MODEL">
              Individual Models ({ensureFiniteCount(stats.individualModels)})
            </option>
            <option value="PRODUCT_SERIES">
              Product Series ({ensureFiniteCount(stats.productSeries)})
            </option>
            <option value="PRODUCT_FAMILY">
              Product Families ({ensureFiniteCount(stats.productFamilies)})
            </option>
          </select>
          <select aria-label="Sort catalog by product name" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200">
            <option value="NAME_ASC">Name A–Z</option>
            <option value="NAME_DESC">Name Z–A</option>
          </select>
        </div>

        {/* Active Filter Status & Clear Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs font-mono text-slate-400">
          <div>
            Showing <strong className="text-white">{filtered.length}</strong> of{' '}
            <strong className="text-slate-200">{allProducts.length}</strong> strategic hardware entries
          </div>

          {hasActiveFilters && (
            <button
              onClick={handleClearFilters}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1.5 text-[11px] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3 text-indigo-400" />
              <span>Clear Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* C3: Compact Product Cards with Expandable Evidence & Aliases */}
      {filtered.length === 0 ? (
        <EmptyStateCard
          icon={<Smartphone className="w-6 h-6 text-slate-400" />}
          title={isLoading ? "Checking stored catalog records" : "No products match the selected filters"}
          description="Try clearing your search query or adjusting the Manufacturer, Hardware Domain, Lifecycle, or Entry Type filters."
          action={
            <button
              onClick={handleClearFilters}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              Reset All Filters
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleProducts.map((prod) => {
            const compName = getCompanyName(prod.companyId);
            const isHuawei = prod.companyId === 'comp-huawei';
            const isRumored = prod.lifecycle === 'RUMORED';
            const verification = productVerificationStatus(prod);
            const findings = issuesByProduct.get(prod.id) || [];
            const decisions = Array.isArray(prod.verificationRecords)
              ? prod.verificationRecords.filter(record => isProductVerification(record, prod.id)) : [];
            const staticMarket = getProductMarketEvidence(prod.id);
            const grMarket = { status: verification.greekMarket, details: verification.greekMarket === staticMarket.status ? staticMarket.details : undefined };

            const q = searchQuery.trim().toLowerCase();
            const matchedAlias =
              q.length > 0
                ? prod.aliases.find((a) => a.toLowerCase().includes(q))
                : undefined;

            const isDetailsExpanded =
              expandedCards[prod.id] ?? (expandAll || Boolean(matchedAlias));

            return (
              <div
                key={prod.id}
                className={`bg-slate-900 rounded-xl border p-4 transition-all flex flex-col justify-between ${
                  isHuawei
                    ? 'border-rose-500/30 hover:border-rose-500/50'
                    : isRumored
                    ? 'border-amber-500/25 hover:border-amber-500/40'
                    : 'border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Always-Visible Primary Product Information */}
                <div className="space-y-3">
                  {/* Top Row: Manufacturer + Category & Lifecycle Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`p-2 rounded-lg shrink-0 ${
                          isHuawei
                            ? 'bg-rose-500/10 text-rose-400'
                            : isRumored
                            ? 'bg-amber-500/10 text-amber-400'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded font-bold ${
                              isHuawei
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                : 'bg-slate-800 text-slate-300 border border-slate-700'
                            }`}
                          >
                            {compName}
                          </span>
                          <span className="text-[11px] font-mono text-indigo-400 truncate">
                            {prod.category}
                          </span>
                        </div>
                        <h4 className="font-bold text-slate-100 text-sm mt-1 leading-snug">
                          {prod.name}
                        </h4>
                      </div>
                    </div>

                    <div className="shrink-0">{renderLifecycleBadge(prod.lifecycle)}</div>
                  </div>

                  {/* Secondary Always-Visible Metadata Grid: Product Type, Launch Info, Greek Market Status */}
                  <div className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800/80 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 font-mono text-[10px] uppercase">
                        Product Type:
                      </span>
                      <div className="flex items-center gap-1.5">
                        {renderEntryTypeBadge(prod.entryType)}
                        {prod.subcategory && (
                          <span className="text-[10px] font-mono text-slate-300">
                            • {prod.subcategory}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 font-mono text-[10px] uppercase">
                        Launch Status:
                      </span>
                      {prod.lifecycle === 'RELEASED' || prod.lifecycle === 'ANNOUNCED' ? (
                        <span className="font-mono text-slate-200 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-emerald-400" />
                          <span>
                            {prod.launchDate
                              ? `Verified: ${prod.launchDate}`
                              : 'Commercially Verified'}
                          </span>
                        </span>
                      ) : (
                        <span className="font-mono text-amber-300/90 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                          <span>Unconfirmed Roadmap / Not Released</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400 font-mono text-[10px] uppercase">
                        Greek Market:
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                          grMarket.status === 'OFFICIAL'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : grMarket.status === 'RETAIL_CONFIRMED'
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                            : grMarket.status === 'UNAVAILABLE'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-slate-900 text-slate-400 border-slate-800'
                        }`}
                      >
                        {grMarket.status === 'OFFICIAL'
                          ? 'GR Official Distribution'
                          : grMarket.status === 'RETAIL_CONFIRMED'
                          ? 'GR Retail Confirmed'
                          : grMarket.status === 'UNAVAILABLE'
                          ? 'GR Unavailable'
                          : 'GR Unverified / Unknown'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expandable Details Footer & Drawer */}
                <div className="mt-3 pt-2.5 border-t border-slate-800/80">
                  <button
                    onClick={() => setExpandedCards(previous => ({ ...previous, [prod.id]: !isDetailsExpanded }))}
                    aria-expanded={isDetailsExpanded}
                    className="w-full flex items-center justify-between text-[11px] font-mono text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3 h-3 text-indigo-400" />
                      <span>
                        {isDetailsExpanded ? 'Hide' : 'Show'} Evidence, Source & Aliases (
                        {prod.aliases.length})
                      </span>
                    </span>
                    {isDetailsExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5 text-indigo-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>

                  <p className="mb-2 text-xs text-slate-300">
                    {!prod.active ? 'Archived' : verification.verifiedActive ? 'Verified active' : verification.lifecycleVerified ? 'Lifecycle verified' : verification.audited ? 'Lifecycle unverified' : 'Unaudited'}
                    {findings.some(finding => finding.rule.includes('ALIAS')) && ' · Ambiguous alias'}
                    {findings.length > 0 && ' · ' + findings.length + ' integrity findings'}
                  </p>
                  {isDetailsExpanded && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-800/70 space-y-2.5 text-xs">
                      {/* Evidence Summary & Official Source Link */}
                      <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800/90 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase text-slate-400">
                            {prod.evidenceType?.replace(/_/g, ' ') || 'AUDIT RATIONALE'}
                          </span>
                          {isProductEvidenceUrl(prod.evidenceUrl) && (
                            <a
                              href={prod.evidenceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] font-mono text-indigo-400 hover:text-indigo-300 underline"
                            >
                              <span>Catalog evidence source</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                        {prod.evidenceRationale && (
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {prod.evidenceRationale}
                          </p>
                        )}
                        {grMarket.details && (
                          <p className="text-[10px] text-slate-400 font-mono pt-1 border-t border-slate-800/80">
                            GR Channel Note: {grMarket.details}
                          </p>
                        )}
                      </div>

                      {decisions.length > 0 && (
                        <ul className="space-y-2 break-words text-xs text-slate-300" aria-label="Verification decisions">
                          {decisions.map((record, index) => (
                            <li key={record.id + index}>
                              <strong>{record.claim.replaceAll('_', ' ')}</strong> · {record.scope} · {record.decision}
                              {' · '}<time dateTime={record.verifiedAt}>{record.verifiedAt.slice(0, 10)}</time>
                              <p>{record.source} · {record.provenance}</p>
                              {record.lifecycleTransition && <p>Lifecycle set to {record.lifecycleTransition}</p>}
                              {record.sourceUrl && <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">Evidence source</a>}
                              {!record.sourceUrl && <p>Source ID {record.sourceId}</p>}
                            </li>
                          ))}
                        </ul>
                      )}
                      {findings.length > 0 && (
                        <ul className="space-y-2 text-xs text-amber-300" aria-label="Product integrity findings">
                          {findings.map((finding, index) => <li key={index}>{finding.severity} · {finding.rule}. {finding.remediation}</li>)}
                        </ul>
                      )}

                      {canManage && <CatalogVerificationForm productId={prod.id} reload={refreshData} />}

                      {/* Recognition Aliases */}
                      <div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1.5 uppercase">
                          <span>Recognition Aliases ({prod.aliases.length})</span>
                          <span className="text-slate-400">ID: {prod.id}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {prod.aliases.map((alias, idx) => {
                            const isAliasMatch =
                              q.length > 0 && alias.toLowerCase().includes(q);
                            return (
                              <span
                                key={idx}
                                className={`text-[11px] px-2 py-0.5 rounded font-mono border ${
                                  isAliasMatch
                                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40 font-bold'
                                    : 'bg-slate-950 text-slate-300 border-slate-800'
                                }`}
                              >
                                {alias}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {filtered.length > pageSize && <PaginationBar page={visiblePage} totalPages={totalPages} totalItems={filtered.length} onPageChange={setPage} />}
    </AppPage>
  );
};
