import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '../common/DesignSystem';
import { CopyableIdentifier } from '../diagnostics/CopyableIdentifier';
import { aiIntelligenceService } from '../../services/aiIntelligenceService';
import {
  DELETION_SAFETY_ROUTES,
  type ProductionSafetyReport,
  type SafetyCheckStatus,
} from '../../types/productionSafetyDiagnostics';

function CheckStatus({ status }: { status: SafetyCheckStatus }) {
  if (status === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>PASS</span>
      </span>
    );
  }
  if (status === 'FAIL') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap shrink-0">
        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
        <span>FAIL</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
      <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
      <span>UNVERIFIED</span>
    </span>
  );
}

function enabled(value?: boolean | null) {
  return value == null ? 'Unverified' : value ? 'Enabled' : 'Disabled';
}

const deletionLabels = ['Backlog cleanup', 'Failed-article deletion'];
const transactionStages = {
  create: 'The temporary record could not be created and committed.',
  'read-update': 'A transaction could not read, query or update the committed record.',
  'delete-verify': 'Deletion of the temporary record could not be verified.',
  complete: 'Create, query, update and delete transactions committed. The temporary record was removed.',
  unavailable: 'The transaction check could not run against the trusted Firestore connection.',
} as const;

export function ProductionSafetyChecks() {
  const [report, setReport] = useState<ProductionSafetyReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);

  async function runChecks() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setReport(null);
    setProblem(null);
    try {
      const result = await aiIntelligenceService.runProductionSafetyChecks();
      setReport(result);
      if (result.requestStatus === 429) {
        setProblem('Safety checks are rate-limited. Wait a minute and try again.');
      } else if (!result.backend) {
        setProblem('The server could not run the checks. Verify your administrator session and try again.');
      }
    } catch {
      setProblem('The safety checks could not be verified. Try again from a verified administrator session.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const backend = report?.backend;
  const environment = backend?.environment;
  const transaction = backend?.transaction;

  const environmentRows: Array<{ label: string; value?: string | null; copyable?: boolean; mono?: boolean }> = [
    { label: 'Application version', value: backend?.release.appVersion, mono: true },
    { label: 'Source fingerprint', value: backend?.release.sourceFingerprint, copyable: true, mono: true },
    { label: 'Cloud Run revision', value: environment?.revision, copyable: true, mono: true },
    { label: 'Firestore project', value: environment?.firestoreProject, copyable: true, mono: true },
    { label: 'Firestore database', value: environment?.firestoreDatabase, copyable: true, mono: true },
    { label: 'Gemini quota accounting mode', value: environment?.quotaAccountingMode, mono: true },
    { label: 'Permanent article deletion', value: enabled(environment?.permanentDeletionEnabled) },
    { label: 'Historical Backfill', value: enabled(environment?.historicalBackfillEnabled) },
    { label: 'Daily Pipeline runtime', value: environment?.dailyPipeline?.replaceAll('_', ' ') },
  ];

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400 shrink-0" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-slate-100 tracking-tight">
              Production Safety Checks
            </h2>
          </div>
          <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
            Verifies permanent deletion safeguards and Firestore transactions using a temporary diagnostic record. Runs only on manual trigger and makes zero Gemini requests.
          </p>
        </div>

        <div className="shrink-0">
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={runChecks}
            disabled={busy}
            isLoading={busy}
          >
            {busy ? 'Running checks…' : 'Run Safety Checks'}
          </Button>
        </div>
      </div>

      <div aria-live="polite" aria-busy={busy} className="space-y-6">
        {problem && (
          <div
            role="alert"
            className="rounded-xl bg-amber-950/25 border border-amber-500/30 p-4 flex items-start gap-3 text-sm text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{problem}</p>
          </div>
        )}

        {/* Verification Cards */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Permanent deletion safeguards
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Confirms permanent deletion routes remain protected unless explicitly enabled.
              </p>
            </div>

            <div className="divide-y divide-slate-800/80">
              {DELETION_SAFETY_ROUTES.map((route, index) => {
                const result = report?.deletion.find((entry) => entry.route === route);
                return (
                  <div key={route} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-slate-200">{deletionLabels[index]}</p>
                      <p className="break-all font-mono text-xs text-slate-400">
                        {result?.httpStatus ? `HTTP ${result.httpStatus}` : 'No verified response'}
                        {result?.disabledCodeConfirmed && ' · PERMANENT_ARTICLE_DELETION_DISABLED'}
                      </p>
                    </div>
                    <CheckStatus status={result?.status ?? 'UNVERIFIED'} />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Firestore transactions</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Atomic create, query, update, and cleanup verification.
                  </p>
                </div>
                <CheckStatus status={transaction?.status ?? 'UNVERIFIED'} />
              </div>

              <p className="text-sm text-slate-300 leading-relaxed">
                {busy
                  ? 'Executing bounded Firestore transaction lifecycle check…'
                  : transaction
                  ? transactionStages[transaction.stage]
                  : 'Run Safety Checks to verify atomic Firestore transaction commits and cleanup.'}
              </p>
            </div>

            {transaction?.status === 'FAIL' && !transaction.cleanupVerified && (
              <div className="rounded-lg bg-amber-950/30 border border-amber-500/30 p-3 text-xs text-amber-200">
                Temporary record cleanup is unverified. Check the server log before retrying.
              </div>
            )}
          </section>
        </div>

        {/* Production Environment Metadata */}
        <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Production environment</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Runtime identifiers and safety flags reported directly by the backend service.
              </p>
            </div>
            {!report && !busy && (
              <span className="text-xs text-slate-500">Awaiting manual check</span>
            )}
          </div>

          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {environmentRows.map(({ label, value, copyable, mono }) => (
              <div key={label} className="min-w-0 space-y-1">
                <dt className="text-xs text-slate-400">{label}</dt>
                <dd className="text-sm text-slate-100 min-w-0">
                  {copyable && value ? (
                    <CopyableIdentifier value={value} label={label} />
                  ) : (
                    <span className={mono ? 'font-mono text-xs tabular-nums break-all' : 'font-medium'}>
                      {value || 'Unverified'}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          {environment && (
            <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/70">
              Pipeline runtime status does not indicate whether Cloud Scheduler is paused.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
