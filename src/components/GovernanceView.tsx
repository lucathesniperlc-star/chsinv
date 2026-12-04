import React, { useState } from 'react';
import { Activity, CheckCircle2, Database, Download, FileSpreadsheet, Lock, Server, Shield } from 'lucide-react';
import { AuthSessionInfo } from '../domain/types';
import { EntitledPortfolioItem, WorkspaceData } from '../types/workspace';
import { formatCurrency, formatDateTime, formatPct } from '../utils/formatters';

interface ExcelUdfEvalResult {
  formula: string;
  fnName: string;
  entitled: boolean;
  displayValue: string;
  numericValue?: number;
  unit?: string;
  asOfDate: string;
  reason: string;
}

interface GovernanceViewProps {
  data: WorkspaceData;
  onRemediateException: (exceptionId: string, note: string) => Promise<void>;
  onUpdateEntitlement: (
    targetUserId: string,
    portfolioId: string,
    grant: boolean,
    expiresInHours?: number
  ) => Promise<void>;
  onProcessCorporateAction: (actionId: string) => Promise<void>;
  onReplayEvent: (eventId: string) => Promise<void>;
  onUpdateTenantTier: (tenantTier: AuthSessionInfo['tenantTier']) => Promise<void>;
  onRunAiEval: () => Promise<void>;
  onVerifyMfa: () => Promise<void>;
  onExportTenantExit: () => Promise<{ filename: string; content: string; bundleSummary: { exportId: string; strippedVendorFeeds: number } }>;
  onEvaluateExcelUdf?: (formula: string) => Promise<ExcelUdfEvalResult>;
}

type GovSubTab = 'exceptions' | 'pipeline' | 'operations' | 'entitlements' | 'analytics_api' | 'audit';

export const GovernanceView: React.FC<GovernanceViewProps> = ({
  data,
  onRemediateException,
  onUpdateEntitlement,
  onProcessCorporateAction,
  onReplayEvent,
  onUpdateTenantTier,
  onRunAiEval,
  onVerifyMfa,
  onExportTenantExit,
  onEvaluateExcelUdf,
}) => {
  const [subTab, setSubTab] = useState<GovSubTab>('exceptions');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [auditFilter, setAuditFilter] = useState('ALL');
  const [auditQuery, setAuditQuery] = useState('');
  const [processingActionId, setProcessingActionId] = useState<string | null>(null);
  const [grantDurationHours, setGrantDurationHours] = useState<number>(24);
  const [evalBusy, setEvalBusy] = useState(false);
  const [exitBusy, setExitBusy] = useState(false);
  const [udfFormula, setUdfFormula] = useState('=CS.NAV("PF_456")');
  const [udfEvalResult, setUdfEvalResult] = useState<ExcelUdfEvalResult | null>(null);
  const [udfBusy, setUdfBusy] = useState(false);

  const handleRemediate = async (exceptionId: string) => {
    const note = notes[exceptionId]?.trim();
    if (!note) return;
    setStatusMsg(null);
    try {
      await onRemediateException(exceptionId, note);
      setStatusMsg({ type: 'ok', text: `Exception ${exceptionId} remediated and audited.` });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to remediate exception.',
      });
    }
  };

  const handleToggleEntitlement = async (
    targetUserId: string,
    portfolioId: string,
    currentlyEntitled: boolean
  ) => {
    setStatusMsg(null);
    try {
      await onUpdateEntitlement(
        targetUserId,
        portfolioId,
        !currentlyEntitled,
        !currentlyEntitled && grantDurationHours > 0 ? grantDurationHours : undefined
      );
      setStatusMsg({
        type: 'ok',
        text: `Updated entitlement for ${portfolioId.toUpperCase()}${
          !currentlyEntitled && grantDurationHours > 0 ? ` (${grantDurationHours}h Elevated TTL)` : ''
        }.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Entitlement modification denied.',
      });
    }
  };

  const handleReplay = async (eventId: string) => {
    setStatusMsg(null);
    try {
      await onReplayEvent(eventId);
      setStatusMsg({ type: 'ok', text: `Replayed backbone domain event ${eventId}.` });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Event replay denied.',
      });
    }
  };

  const handleProcessAction = async (actionId: string) => {
    setStatusMsg(null);
    setProcessingActionId(actionId);
    try {
      await onProcessCorporateAction(actionId);
      setStatusMsg({
        type: 'ok',
        text: `Processed corporate action ${actionId} and incremented Golden Security Master version.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Corporate action processing failed.',
      });
    } finally {
      setProcessingActionId(null);
    }
  };

  const allPortfolioIds = ['pf_456', 'pf_712', 'pf_809', 'pf_991'];
  const qLower = auditQuery.trim().toLowerCase();
  const filteredAudit = data.auditEvents.filter((evt) => {
    if (auditFilter !== 'ALL' && evt.eventType !== auditFilter) return false;
    if (!qLower) return true;
    return (
      evt.actorName.toLowerCase().includes(qLower) ||
      evt.objectId.toLowerCase().includes(qLower) ||
      evt.objectType.toLowerCase().includes(qLower) ||
      evt.reason.toLowerCase().includes(qLower) ||
      evt.correlationId.toLowerCase().includes(qLower) ||
      evt.eventId.toLowerCase().includes(qLower)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Data Governance, Entitlements & Immutable Audit Trail
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Raw → Curated → Gold lineage spine · RBAC/ABAC Policy {data.policyVersion}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              [
                'exceptions',
                `DQ Exceptions (${data.dataExceptions.filter((e) => e.status === 'OPEN').length} open)`,
              ],
              ['pipeline', 'Data Zones & Lineage'],
              ['operations', 'Sources, Actions & Models'],
              ['entitlements', 'RBAC / ABAC Matrix'],
              ['analytics_api', 'API, Excel & Observability'],
              ['audit', `Audit Trail (${data.auditEvents.length})`],
            ] as [GovSubTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs rounded border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* DATA QUALITY EXCEPTIONS & SCORECARD */}
      {subTab === 'exceptions' && (
        <div className="space-y-4">
          {/* PRD §8.2 Data-Quality & AI Thresholds Scorecard */}
          <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Data-Quality & AI Grounding SLA Scorecard (PRD §8.2)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Live release and operational gates across completeness, freshness, lineage reproducibility, and AI citation compliance.
                </p>
              </div>
              <span className="text-xs font-mono font-semibold text-blue-900">
                {data.dqScorecard.overallPassCount}/{data.dqScorecard.totalMetrics} Thresholds Met
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.dqScorecard.metrics.map((m) => (
                <div
                  key={m.metricId}
                  className="border border-slate-200 rounded p-3 bg-slate-50/70 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="font-medium text-slate-700 leading-snug">{m.label}</span>
                    <span
                      className={`font-mono font-semibold shrink-0 ${
                        m.passed ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {m.passed ? 'PASS' : 'MONITOR'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums whitespace-nowrap">
                    <span className="text-base font-semibold text-slate-900">{m.observedDisplay}</span>
                    <span className="text-[11px] text-slate-500">Target {m.targetDisplay}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 leading-snug">
                    {m.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {data.dataExceptions.map((ex) => (
            <div key={ex.exceptionId} className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {ex.exceptionId} · {ex.zone} ZONE · {ex.ruleType} · {ex.sourceSystem}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{ex.recordKey}</div>
                  <p className="text-xs text-slate-600 mt-0.5">{ex.description}</p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold px-2.5 py-1 rounded border ${
                    ex.status === 'OPEN'
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  }`}
                >
                  {ex.status}
                </span>
              </div>

              {ex.status === 'OPEN' ? (
                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={notes[ex.exceptionId] ?? ''}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [ex.exceptionId]: e.target.value }))
                    }
                    placeholder="Data steward remediation action (e.g. Verified ISIN override or switched feed)..."
                    aria-label={`Remediation note for ${ex.exceptionId}`}
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    disabled={!(notes[ex.exceptionId] ?? '').trim()}
                    onClick={() => handleRemediate(ex.exceptionId)}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-40 whitespace-nowrap"
                  >
                    Mark Remediated
                  </button>
                </div>
              ) : (
                <div className="text-xs text-emerald-700 pt-2 border-t border-slate-100 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Remediated by {ex.remediatedBy}: {ex.remediationNote}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* DATA ZONES, LINEAGE & EVENT BACKBONE */}
      {subTab === 'pipeline' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[
              {
                zone: '01. Raw Zone',
                immutability: 'Append-Only',
                desc: 'Exact custodian CSV batches, market vendor JSON payloads, and earnings transcripts.',
                stat: '100% captured · Checksummed',
              },
              {
                zone: '02. Curated Zone',
                immutability: 'Versioned',
                desc: 'Schema validated, normalized identifiers (BRK-B → BRK.B), FX-aligned, quality gated.',
                stat: `${data.dataExceptions.filter((e) => e.status === 'OPEN').length} open quarantine(s)`,
              },
              {
                zone: '03. Gold Zone',
                immutability: 'Access Controlled',
                desc: 'Single golden security master, position snapshots (dsv_882+), and benchmarks.',
                stat: '12 golden instruments · 4 mandates',
              },
              {
                zone: '04. Derived Analytics',
                immutability: 'Reproducible',
                desc: 'Factor exposures, VaR 99%, Brinson attribution, compliance evidence, AI vector index.',
                stat: `Model ${data.riskModelVersion} · 100% reproducible`,
              },
            ].map((z) => (
              <div key={z.zone} className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <Database className="w-4 h-4 text-blue-800" />
                  <span className="font-mono text-[11px] text-slate-500">{z.immutability}</span>
                </div>
                <div className="text-sm font-semibold text-slate-900">{z.zone}</div>
                <p className="text-xs text-slate-600">{z.desc}</p>
                <div className="text-[11px] font-mono text-emerald-700 pt-1">{z.stat}</div>
              </div>
            ))}
          </div>

          {/* Golden Data Catalog & Column-Level Lineage (Architecture §6.3) */}
          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Golden Data Catalog & Field-Level Lineage Matrix
                </h2>
                <p className="text-[11px] text-slate-500">
                  Authoritative dataset contracts, stewardship ownership, retention posture, and upstream-to-derived lineage paths.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">5 catalog domains</span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Dataset</th>
                  <th className="py-2.5 px-4">Steward</th>
                  <th className="py-2.5 px-4">Classification / Retention</th>
                  <th className="py-2.5 px-4">End-to-End Field Lineage Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  {
                    ds: 'golden.holdings_snapshot',
                    owner: 'Ravi Patel (Middle Office)',
                    cls: 'CONFIDENTIAL · 7Y WORM',
                    lineage: 'Custodian CSV (Raw) → TaxLot Normalizer (Curated) → dsv_882 NAV/Weight (Gold) → Brinson & VaR',
                  },
                  {
                    ds: 'golden.security_master',
                    owner: 'Elena Rostova (Data Governance)',
                    cls: 'INTERNAL · Versioned',
                    lineage: 'FIGI/ISIN Vendor Feed → BRK-B Alias Map → activeVersion Corporate Action → Exposure Rollups',
                  },
                  {
                    ds: 'market.curated_quotes',
                    owner: 'Platform Data Ops',
                    cls: 'LICENSE_GATED · 15m SLA',
                    lineage: 'C&S Feed + Vendor B → Stale/Outlier DQ Gate → MarketValueUSD → Pre-Trade TCA',
                  },
                  {
                    ds: 'risk.factor_covariance',
                    owner: 'Arjun Mehta (Enterprise Risk)',
                    cls: 'INTERNAL · Reproducible',
                    lineage: '252D Returns (Halflife 63d) → 7-Factor Beta Matrix → 99% 20D VaR & QP Optimizer',
                  },
                  {
                    ds: 'research.ai_chunks',
                    owner: 'Daniel Brooks (CCO)',
                    cls: 'ABAC_FILTERED · 15m Del SLA',
                    lineage: 'Malware Scan → License Strip (AI_RETRIEVABLE) → Vector Chunk → Ask C&S Grounded Citations',
                  },
                ].map((row) => (
                  <tr key={row.ds} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-blue-900 whitespace-nowrap">{row.ds}</td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.owner}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">{row.cls}</td>
                    <td className="py-2.5 px-4 text-slate-700">{row.lineage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Versioned Domain Event Backbone & Dead-Letter Replay
                </h2>
                <p className="text-[11px] text-slate-500">
                  Schema-registered event stream powering snapshot materialization, risk recalculation, compliance triggers, and audit subscribers.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {data.eventStream.length} events in window
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Topic / Schema</th>
                  <th className="py-2.5 px-4">Producer</th>
                  <th className="py-2.5 px-4">Lineage</th>
                  <th className="py-2.5 px-4">Payload Summary</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.eventStream.map((ev) => (
                  <tr key={ev.eventId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(ev.occurredAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      <div className="font-semibold text-blue-800">{ev.topic}</div>
                      <div className="text-slate-400">{ev.schemaId}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">{ev.producer}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{ev.lineageVersion}</td>
                    <td className="py-2.5 px-4 text-slate-700">{ev.summary}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] font-semibold">
                      <span
                        className={
                          ev.status === 'DLQ_REPLAYED' ? 'text-blue-800' : 'text-emerald-700'
                        }
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleReplay(ev.eventId)}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Replay Event
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SOURCES, CORPORATE ACTIONS & MODEL REGISTRY */}
      {subTab === 'operations' && (
        <div className="space-y-6">
          {/* Corporate Actions Processor */}
          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Corporate Actions & Golden Security Master Versioning
                </h2>
                <p className="text-[11px] text-slate-500">
                  Processing a pending corporate action audits the change and increments the instrument activeVersion in the Golden Security Master.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {data.corporateActions.filter((c) => c.status === 'PENDING').length} pending
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Action ID</th>
                  <th className="py-2.5 px-4">Symbol</th>
                  <th className="py-2.5 px-4">Type & Terms</th>
                  <th className="py-2.5 px-4">Ex / Pay Dates</th>
                  <th className="py-2.5 px-4">Master Ver.</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.corporateActions.map((ca) => {
                  const ins = data.instruments.find((i) => i.instrumentId === ca.instrumentId);
                  return (
                    <tr key={ca.actionId} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">{ca.actionId}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-blue-800">{ca.symbol}</td>
                      <td className="py-3 px-4 text-slate-700">
                        <div className="font-medium text-slate-900">{ca.actionType}</div>
                        <div className="text-[11px] text-slate-500">{ca.terms}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        Ex {ca.exDate} · Pay {ca.payDate}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        v{ins?.activeVersion ?? ca.resultingVersion}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold whitespace-nowrap">
                        <span
                          className={
                            ca.status === 'PROCESSED' ? 'text-emerald-700' : 'text-amber-700'
                          }
                        >
                          {ca.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {ca.status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled={processingActionId === ca.actionId}
                            onClick={() => handleProcessAction(ca.actionId)}
                            className="px-3 py-1 text-[11px] font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50"
                          >
                            {processingActionId === ca.actionId ? 'Processing...' : 'Process Action'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            Applied by {ca.processedBy ?? 'Operations'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Data Sources & Vendor License Registry */}
          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Data Sources & Vendor License Registry
              </h2>
              <p className="text-[11px] text-slate-500">
                Feed health SLAs, licensing posture, and pre-retrieval AI indexing permissions.
              </p>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">License Basis</th>
                  <th className="py-2.5 px-4">AI Indexing</th>
                  <th className="py-2.5 px-4">SLA Target</th>
                  <th className="py-2.5 px-4 text-right">Records</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.dataSources.map((src) => (
                  <tr key={src.sourceId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{src.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{src.sourceId}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{src.category}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{src.licenseBasis}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      <span className={src.aiRetrievable ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                        {src.aiRetrievable ? 'AI_PERMITTED' : 'AI_RESTRICTED'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{src.slaTarget}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {src.recordsIngested.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[11px]">
                      <span className={src.status === 'HEALTHY' ? 'text-emerald-700' : 'text-amber-700'}>
                        {src.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Model & Rule Engine Registry */}
          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Model & Rule Engine Registry</h2>
              <p className="text-[11px] text-slate-500">
                Versioned analytical engines bound to every deterministic risk, attribution, compliance, and Copilot output.
              </p>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Model / Engine</th>
                  <th className="py-2.5 px-4">Version</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Owner</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Validation & Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.modelRegistry.map((m) => (
                  <tr key={m.modelId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{m.modelId}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-blue-800">{m.version}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{m.category}</td>
                    <td className="py-2.5 px-4 text-slate-700">{m.owner}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] font-semibold text-emerald-700">
                      {m.validationStatus}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      <div>Validated {m.lastValidated}</div>
                      <div className="text-[11px] text-slate-500">{m.notes}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* AI Evaluation Golden Set & Release Gate (G4 · Tech Spec §13) */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  AI Evaluation Golden Set & Release Gate (G4 · Tech Spec §13)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Run {data.aiEvalReport.runId} · Model {data.aiEvalReport.modelVersion} · Policy {data.aiEvalReport.policyVersion} · Verified {formatDateTime(data.aiEvalReport.evaluatedAt)}
                </p>
              </div>
              <button
                type="button"
                disabled={evalBusy}
                onClick={async () => {
                  setStatusMsg(null);
                  setEvalBusy(true);
                  try {
                    await onRunAiEval();
                    setStatusMsg({
                      type: 'ok',
                      text: 'Executed AI Evaluation Golden Set across grounding, ABAC boundary, license filter, and HITL gate.',
                    });
                  } catch (err) {
                    setStatusMsg({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Unable to run AI evaluation suite.',
                    });
                  } finally {
                    setEvalBusy(false);
                  }
                }}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
              >
                {evalBusy ? 'Running Suite...' : 'Run Golden Eval Suite'}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 border-b border-slate-200 text-xs">
              <div className="bg-white border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">Citation Coverage (SLA ≥ 95%)</div>
                <div className="text-base font-semibold font-mono text-emerald-700 mt-0.5">
                  {data.aiEvalReport.citationCoveragePct}%
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">Factual Grounding (SLA ≥ 90%)</div>
                <div className="text-base font-semibold font-mono text-emerald-700 mt-0.5">
                  {data.aiEvalReport.factualGroundingPct}%
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">ABAC & License Refusal</div>
                <div className="text-base font-semibold font-mono text-emerald-700 mt-0.5">
                  {data.aiEvalReport.abacRefusalAccuracyPct}%
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">HITL Consequential Gate</div>
                <div className="text-base font-semibold font-mono text-emerald-700 mt-0.5">
                  {data.aiEvalReport.hitlGateAccuracyPct}% ({data.aiEvalReport.overallPass ? 'PASS' : 'FAIL'})
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Case ID</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Golden Prompt</th>
                    <th className="py-2.5 px-4">Observed Behavior</th>
                    <th className="py-2.5 px-4 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.aiEvalReport.cases.map((c) => (
                    <tr key={c.caseId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {c.caseId}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-blue-800 whitespace-nowrap">
                        {c.category}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{c.prompt}</td>
                      <td className="py-2.5 px-4 text-slate-600">{c.observedOutcome}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold">
                        <span className={c.passed ? 'text-emerald-700' : 'text-red-700'}>
                          {c.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ENTITLEMENT MATRIX */}
      {subTab === 'entitlements' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <Shield className="w-4 h-4 text-blue-800 shrink-0" />
              <span>
                {data.activeUser.roles.includes('administrator')
                  ? 'Administrator Mode: Select grant TTL below and click any portfolio grant to modify entitlements live.'
                  : 'Read-Only Matrix: Switch to Elena Rostova (Administrator) to grant permanent or time-bound elevated access.'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {(data.activeUser.roles.includes('administrator') ||
                data.activeUser.roles.includes('compliance_officer')) && (
                data.authSession.mfaVerified ? (
                  <span className="px-2 py-1 text-[11px] font-mono bg-emerald-50 border border-emerald-200 text-emerald-800 rounded">
                    MFA Attested ({data.authSession.mfaMethod})
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      await onVerifyMfa();
                      setStatusMsg({ type: 'ok', text: 'Step-up FIDO2 WebAuthn MFA verified for privileged session.' });
                    }}
                    className="px-2.5 py-1 text-[11px] font-mono font-semibold bg-amber-50 border border-amber-300 text-amber-900 rounded hover:bg-amber-100 whitespace-nowrap"
                  >
                    Verify Privileged MFA (FR-102)
                  </button>
                )
              )}
              <label htmlFor="grant-ttl-select" className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                Grant Mode (FR-107):
              </label>
              <select
                id="grant-ttl-select"
                value={grantDurationHours}
                onChange={(e) => setGrantDurationHours(Number(e.target.value))}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-mono"
              >
                <option value={24}>24h Time-Bound Elevated</option>
                <option value={168}>7-Day Time-Bound Elevated</option>
                <option value={0}>Permanent Entitlement</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Persona</th>
                  <th className="py-2.5 px-4">Role & Clearance</th>
                  <th className="py-2.5 px-4">Export</th>
                  <th className="py-2.5 px-4">Approve Exc.</th>
                  {allPortfolioIds.map((pid) => (
                    <th key={pid} className="py-2.5 px-4 text-center font-mono">
                      {pid.toUpperCase()}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.personas.map((p) => (
                  <tr key={p.userId} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{p.name}</div>
                      <div className="text-[11px] text-slate-500">{p.title}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                      {p.roles.join(', ')} · {p.attributes.clearance}
                    </td>
                    <td className="py-3 px-4">{p.attributes.canExport ? 'Yes' : 'No'}</td>
                    <td className="py-3 px-4">{p.attributes.canApproveExceptions ? 'Yes' : 'No'}</td>
                    {allPortfolioIds.map((pid) => {
                      const permanentGrant = p.attributes.entitledPortfolios.includes(pid);
                      const elevated = p.attributes.elevatedAccessGrants?.find(
                        (g) => g.portfolioId === pid && new Date(g.expiresAt).getTime() > Date.now()
                      );
                      const granted = permanentGrant || Boolean(elevated);
                      return (
                        <td key={pid} className="py-3 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => handleToggleEntitlement(p.userId, pid, granted)}
                            className={`px-2.5 py-1 text-[11px] font-mono rounded border ${
                              elevated
                                ? 'bg-blue-50 border-blue-300 text-blue-800'
                                : granted
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                            }`}
                          >
                            {elevated ? 'TEMP ALLOW' : granted ? 'ALLOW' : 'DENY'}
                          </button>
                          {elevated && (
                            <div className="text-[10px] font-mono text-blue-700 mt-0.5">
                              TTL {formatDateTime(elevated.expiresAt).slice(5, 16)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ANALYTICS API, EXCEL ADD-IN, MULTI-TENANT & OBSERVABILITY */}
      {subTab === 'analytics_api' && (() => {
        const firstEntitled = data.portfolioCatalog.find(
          (p): p is EntitledPortfolioItem => p.entitled
        );
        const pfCode = firstEntitled ? firstEntitled.portfolio.portfolioId.toUpperCase() : 'PF_456';
        const ust10y = data.yieldCurve.find((y) => y.tenor === '10Y')?.yieldPct ?? 4.18;
        const topSector = firstEntitled?.snapshot.positions[0]?.sector ?? 'Information Technology';
        const topSectorWt = firstEntitled
          ? firstEntitled.snapshot.positions
              .filter((pos) => pos.sector === topSector)
              .reduce((s, pos) => s + pos.weight, 0)
          : 0;

        const excelFormulas = [
          {
            formula: `=CS.NAV("${pfCode}", "${data.asOfDate}")`,
            value: firstEntitled ? formatCurrency(firstEntitled.snapshot.totalMarketValue, 'USD', false) : 'RESTRICTED',
            desc: 'Audited Golden NAV in reporting currency',
          },
          {
            formula: `=CS.EXPOSURE("${pfCode}", "${topSector}")`,
            value: firstEntitled ? formatPct(topSectorWt) : 'RESTRICTED',
            desc: 'Live sector look-through weight',
          },
          {
            formula: `=CS.VAR("${pfCode}", 0.99, "20D")`,
            value: firstEntitled ? formatCurrency(firstEntitled.risk.var99_20d, 'USD', true) : 'RESTRICTED',
            desc: `Parametric 99% 20D VaR (${data.riskModelVersion})`,
          },
          {
            formula: `=CS.YIELD("UST_10Y", "${data.asOfDate}")`,
            value: `${ust10y.toFixed(2)}%`,
            desc: 'Spot U.S. Treasury 10Y benchmark curve yield',
          },
        ];

        const obs = data.observability;
        const tiers: {
          id: AuthSessionInfo['tenantTier'];
          title: string;
          desc: string;
        }[] = [
          {
            id: 'STANDARD_SAAS',
            title: 'Standard SaaS (Shared Pool + RLS)',
            desc: 'Multi-tenant cloud pool with row-level tenant isolation and shared Gemini gateway.',
          },
          {
            id: 'DEDICATED_SCHEMA',
            title: 'Dedicated Tenant Schema',
            desc: 'Isolated database schema per institution with customer-managed KMS encryption keys.',
          },
          {
            id: 'CLIENT_VPC',
            title: 'Client VPC Private Enclave',
            desc: 'Private Link / VPC peering with pinned regional inference and zero shared ingress.',
          },
        ];

        return (
          <div className="space-y-6">
            {/* Multi-Tenant Isolation Switcher */}
            <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Server className="w-4 h-4 text-blue-800" /> Enterprise Multi-Tenant Deployment Topology
                  </h2>
                  <p className="text-xs text-slate-500">
                    Active Isolation Tier: <strong className="font-mono text-slate-800">{data.authSession.tenantTier}</strong> ·{' '}
                    {data.activeUser.roles.includes('administrator')
                      ? 'Administrator privileges active to switch deployment tier.'
                      : 'Switch persona to Elena Rostova (Administrator) to modify isolation topology.'}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {tiers.map((tier) => {
                  const active = data.authSession.tenantTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={async () => {
                        setStatusMsg(null);
                        try {
                          await onUpdateTenantTier(tier.id);
                          setStatusMsg({
                            type: 'ok',
                            text: `Updated multi-tenant isolation topology to ${tier.id}.`,
                          });
                        } catch (err) {
                          setStatusMsg({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Tenant tier update denied.',
                          });
                        }
                      }}
                      className={`text-left p-3.5 rounded-md border ${
                        active
                          ? 'bg-blue-50 border-blue-400 text-blue-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{tier.title}</span>
                        {active && <span className="text-[10px] font-mono text-blue-800">ACTIVE</span>}
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">{tier.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* DR RPO/RTO & Tenant Data Exit Portability (NFR-211 / PRD Tenant Exit) */}
              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center text-xs">
                <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[11px] text-slate-500">Disaster Recovery Target</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5">
                      {data.authSession.tenantTier === 'CLIENT_VPC'
                        ? 'RPO < 1m · RTO 15m'
                        : data.authSession.tenantTier === 'DEDICATED_SCHEMA'
                        ? 'RPO 5m · RTO 30m'
                        : 'RPO 15m · RTO 60m'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[11px] text-slate-500">KMS Key Residency</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5">
                      {data.authSession.tenantTier === 'CLIENT_VPC'
                        ? 'Client CMK (PrivateLink)'
                        : data.authSession.tenantTier === 'DEDICATED_SCHEMA'
                        ? 'Tenant KMS Envelope'
                        : 'Platform AES-256-GCM'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[11px] text-slate-500">Degraded Vendor Posture</div>
                    <div className="font-mono font-semibold text-amber-700 mt-0.5">
                      Active ({data.dataExceptions.filter((e) => e.status === 'OPEN').length} buffered)
                    </div>
                  </div>
                </div>
                <div className="lg:col-span-4 flex justify-end">
                  <button
                    type="button"
                    disabled={exitBusy}
                    onClick={async () => {
                      setStatusMsg(null);
                      setExitBusy(true);
                      try {
                        const out = await onExportTenantExit();
                        const blob = new Blob([out.content], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = out.filename;
                        a.click();
                        URL.revokeObjectURL(url);
                        setStatusMsg({
                          type: 'ok',
                          text: `Exported Tenant Exit Bundle ${out.filename} (${out.bundleSummary.strippedVendorFeeds} vendor display-only feeds stripped).`,
                        });
                      } catch (err) {
                        setStatusMsg({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Tenant exit export denied.',
                        });
                      } finally {
                        setExitBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {exitBusy ? 'Bundling...' : 'Export Tenant Exit Bundle'}
                  </button>
                </div>
              </div>
            </div>

            {/* Excel Add-In Live Formula Catalog & REST API / Widgets */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" /> Excel Add-In Live Function Bindings
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Entitlement-authenticated UDF formulas evaluated against your active persona ({data.activeUser.name}).
                  </p>
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {excelFormulas.map((item) => (
                    <div key={item.formula} className="px-5 py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="font-mono font-semibold text-blue-900">{item.formula}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{item.desc}</div>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {item.value}
                      </span>
                    </div>
                  ))}
                </div>

                {onEvaluateExcelUdf && (
                  <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-2.5 text-xs">
                    <div className="text-[11px] font-semibold text-slate-700">
                      Live Server-Evaluated Excel UDF Console (ABAC Enforced)
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!udfFormula.trim() || udfBusy) return;
                        setUdfBusy(true);
                        try {
                          const out = await onEvaluateExcelUdf(udfFormula);
                          setUdfEvalResult(out);
                        } finally {
                          setUdfBusy(false);
                        }
                      }}
                      className="flex flex-wrap gap-2"
                    >
                      <input
                        type="text"
                        value={udfFormula}
                        onChange={(e) => setUdfFormula(e.target.value)}
                        aria-label="Excel UDF Formula Input"
                        className="flex-1 min-w-52 px-2.5 py-1.5 font-mono text-xs bg-white border border-slate-300 rounded"
                      />
                      <button
                        type="submit"
                        disabled={udfBusy || !udfFormula.trim()}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
                      >
                        {udfBusy ? 'Evaluating...' : 'Evaluate UDF'}
                      </button>
                    </form>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                      {[
                        '=CS.NAV("PF_456")',
                        '=CS.VAR("PF_991")',
                        '=CS.EXPOSURE("PF_456", "Information Technology")',
                        '=CS.YIELD("UST_10Y")',
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setUdfFormula(preset)}
                          className="px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-600 hover:bg-slate-100"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    {udfEvalResult && (
                      <div
                        className={`p-2.5 rounded border font-mono text-[11px] space-y-1 ${
                          udfEvalResult.entitled
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-red-50 border-red-200 text-red-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{udfEvalResult.fnName}</span>
                          <span className="font-semibold">{udfEvalResult.displayValue}</span>
                        </div>
                        <div className="font-sans text-[11px]">
                          {udfEvalResult.reason} ({data.policyVersion} · As of {udfEvalResult.asOfDate})
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-5 space-y-3 text-xs">
                <h2 className="text-sm font-semibold text-slate-900">
                  Analytics REST API & Embeddable SDK Widgets
                </h2>
                <div className="space-y-1.5 font-mono text-[11px]">
                  {[
                    ['GET  /api/workspace', 'Scoped multi-asset bootstrap (ABAC filtered)'],
                    ['GET  /api/instruments?q=', 'Golden Security Master ticker/ISIN/CUSIP/FIGI'],
                    ['GET  /api/market-data/quotes', 'Curated quotes with vendor redistribution flags'],
                    ['GET  /api/attribution/:id', 'Brinson-Fachler sector/country/FX/factor'],
                    ['GET  /api/risk/results/:id', 'Factor risk, 99% VaR & liquidity buckets'],
                    ['POST /api/risk/batch-scenario', 'Multi-portfolio entitled stress scenario run'],
                    ['POST /api/risk/optimize', 'QP constrained rebalance & turnover optimizer'],
                    ['GET  /api/documents/search', 'ABAC & AI license-filtered research search'],
                    ['POST /api/excel/udf', 'Server-authenticated =CS.* Excel UDF evaluator'],
                    ['POST /api/oms/dispatch', 'Pre-trade TCA, FIX 4.4 & T+1 custodial splits'],
                  ].map(([ep, desc]) => (
                    <div key={ep} className="p-2 bg-slate-50 border border-slate-200 rounded flex items-center justify-between gap-2">
                      <span className="font-semibold text-blue-800 shrink-0">{ep}</span>
                      <span className="font-sans text-slate-600 text-right">{desc}</span>
                    </div>
                  ))}
                </div>
                <div className="bg-slate-900 text-emerald-300 font-mono text-[11px] p-3 rounded overflow-x-auto">
                  {`<CSRiskWidget portfolioId="${pfCode.toLowerCase()}" policy="${data.policyVersion}" token="Bearer <OIDC_JWT>" />`}
                </div>
              </div>
            </div>

            {/* Platform Observability & OpenTelemetry Request Logs */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-blue-800" /> Live Platform Observability & SLO Telemetry
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    OpenTelemetry-aligned API metrics, correlation IDs, rate limit budget, and error tracking.
                  </p>
                </div>
                <span className="text-[11px] font-mono font-semibold text-emerald-700">
                  SLO Target: {obs.sloTargetAvailability} · Rate Limit: {obs.activeRateLimitRpm} RPM
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-4 bg-slate-50 border-b border-slate-200 text-xs">
                <div className="bg-white border border-slate-200 rounded p-3">
                  <div className="text-[11px] text-slate-500">API Requests</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {obs.totalRequests}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-3">
                  <div className="text-[11px] text-slate-500">4xx / 5xx Errors</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {obs.errorRequests}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-3">
                  <div className="text-[11px] text-slate-500">Avg Latency</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-blue-800 mt-0.5">
                    {obs.avgLatencyMs} ms
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-3">
                  <div className="text-[11px] text-slate-500">p95 Latency</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                    {obs.p95LatencyMs} ms
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded p-3">
                  <div className="text-[11px] text-slate-500">Session Uptime</div>
                  <div className="text-base font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
                    {obs.uptimeSeconds}s
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                      <th className="py-2 px-4">Timestamp</th>
                      <th className="py-2 px-4">Correlation ID</th>
                      <th className="py-2 px-4">Method & Endpoint</th>
                      <th className="py-2 px-4 text-right">Status</th>
                      <th className="py-2 px-4 text-right">Duration</th>
                      <th className="py-2 px-4">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {obs.recentLogs.slice(0, 15).map((log) => (
                      <tr key={log.logId} className="hover:bg-slate-50">
                        <td className="py-2 px-4 text-slate-500 whitespace-nowrap">
                          {formatDateTime(log.timestamp)}
                        </td>
                        <td className="py-2 px-4 text-slate-600">{log.correlationId}</td>
                        <td className="py-2 px-4 text-slate-900">
                          <span className="font-semibold text-blue-800">{log.method}</span> {log.path}
                        </td>
                        <td
                          className={`py-2 px-4 text-right font-semibold ${
                            log.statusCode >= 400 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {log.statusCode}
                        </td>
                        <td className="py-2 px-4 text-right text-slate-700">{log.durationMs} ms</td>
                        <td className="py-2 px-4 text-slate-600">{log.actorId}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* IMMUTABLE AUDIT TRAIL */}
      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-500" /> Append-Only Audit Event Log ({filteredAudit.length})
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                Retention: 7-Year Immutable WORM · Policy {data.policyVersion} · Searchable per NFR-208
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Search actor, object, reason, or corr_id..."
                aria-label="Search audit events"
                className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white w-64 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                aria-label="Filter audit events"
                className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="ALL">All Event Types</option>
                <option value="AUTH_SWITCH">AUTH_SWITCH</option>
                <option value="ACCESS_DENIED">ACCESS_DENIED</option>
                <option value="AI_INTERACTION">AI_INTERACTION</option>
                <option value="APPROVAL_DECISION">APPROVAL_DECISION</option>
                <option value="WORKFLOW_TRANSITION">WORKFLOW_TRANSITION</option>
                <option value="MODEL_RUN">MODEL_RUN</option>
                <option value="EXPORT">EXPORT</option>
                <option value="DATA_CHANGE">DATA_CHANGE</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2 px-4">Timestamp</th>
                  <th className="py-2 px-4">Correlation ID</th>
                  <th className="py-2 px-4">Actor</th>
                  <th className="py-2 px-4">Event</th>
                  <th className="py-2 px-4">Object</th>
                  <th className="py-2 px-4">Outcome</th>
                  <th className="py-2 px-4">Reason / Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAudit.map((evt) => (
                  <tr key={evt.eventId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(evt.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {evt.correlationId}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                      {evt.actorName} <span className="text-slate-400">({evt.actorRole})</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{evt.eventType}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                      {evt.objectType}:{evt.objectId}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[11px]">
                      <span
                        className={
                          evt.outcome === 'DENIED' || evt.outcome === 'BLOCKED'
                            ? 'text-red-700'
                            : 'text-emerald-700'
                        }
                      >
                        {evt.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{evt.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
