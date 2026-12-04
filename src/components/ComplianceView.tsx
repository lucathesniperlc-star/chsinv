import React, { useState } from 'react';
import { CheckCircle2, Download, Edit3, FileText, ShieldAlert, X, XCircle } from 'lucide-react';
import { buildComplianceEvidencePack } from '../domain/complianceEngine';
import { EntitledPortfolioItem, WorkspaceData } from '../types/workspace';
import { formatDateTime, formatPct, triggerTextDownload } from '../utils/formatters';

import { ApprovalCategory, SanctionsInsiderEntry } from '../domain/types';

interface ComplianceViewProps {
  data: WorkspaceData;
  onDecideApproval: (approvalId: string, approve: boolean, note: string) => Promise<void>;
  onEscalateApproval?: (approvalId: string, escalatedTo?: string) => Promise<void>;
  onRequestApproval?: (payload: {
    category: ApprovalCategory;
    title: string;
    portfolioId: string;
    payloadSummary: string;
    impact?: 'HIGH' | 'MEDIUM';
  }) => Promise<void>;
  onRunComplianceSweep?: () => Promise<{ checkedPortfolios: number; breachFindingsCount: number }>;
  onResolveBreach?: (breachId: string, rationale: string) => Promise<void>;
  onPublishRuleVersion: (payload: {
    ruleId: string;
    threshold?: number;
    severity?: 'BLOCK' | 'WARNING';
  }) => Promise<void>;
  onManageRestrictedList: (payload: {
    action: 'ADD' | 'REMOVE';
    entryId?: string;
    symbol?: string;
    issuerName?: string;
    listType?: SanctionsInsiderEntry['listType'];
    expiresOn?: string;
    reason?: string;
  }) => Promise<void>;
}

type ComplianceTab = 'breaches' | 'approvals' | 'rules' | 'sanctions';

type EvidencePackView = ReturnType<typeof buildComplianceEvidencePack>;

export const ComplianceView: React.FC<ComplianceViewProps> = ({
  data,
  onDecideApproval,
  onEscalateApproval,
  onRequestApproval,
  onRunComplianceSweep,
  onResolveBreach,
  onPublishRuleVersion,
  onManageRestrictedList,
}) => {
  const [tab, setTab] = useState<ComplianceTab>('breaches');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [inspectedEvidence, setInspectedEvidence] = useState<EvidencePackView | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [resolvingBreachId, setResolvingBreachId] = useState<string | null>(null);
  const [breachRationale, setBreachRationale] = useState('');

  // New FR-505 Approval request state
  const [reqCategory, setReqCategory] = useState<ApprovalCategory>('SENSITIVE_EXPORT');
  const [reqPortfolioId, setReqPortfolioId] = useState('pf_456');
  const [reqTitle, setReqTitle] = useState('');
  const [reqSummary, setReqSummary] = useState('');
  const [reqBusy, setReqBusy] = useState(false);

  // Rule versioning inline editor state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editThresholdPct, setEditThresholdPct] = useState<string>('35');
  const [editSeverity, setEditSeverity] = useState<'BLOCK' | 'WARNING'>('BLOCK');
  const [publishing, setPublishing] = useState(false);

  // Restricted / Sanctions / MNPI form state
  const [resSymbol, setResSymbol] = useState('');
  const [resIssuer, setResIssuer] = useState('');
  const [resListType, setResListType] = useState<SanctionsInsiderEntry['listType']>('RESTRICTED_WALL');
  const [resExpires, setResExpires] = useState('2027-01-31');
  const [resReason, setResReason] = useState('');

  const entitledCatalog = data.portfolioCatalog.filter(
    (item): item is EntitledPortfolioItem => item.entitled
  );

  const getPortfolioMeta = (portfolioId: string) => {
    const found = entitledCatalog.find((p) => p.portfolio.portfolioId === portfolioId);
    return {
      name: found ? found.portfolio.name : portfolioId.toUpperCase(),
      datasetVersion: found ? found.portfolio.datasetVersion : 'dsv_882',
    };
  };

  const handleInspectBreach = (breachId: string) => {
    const b = data.breaches.find((x) => x.breachId === breachId);
    if (!b) return;
    const rule = data.complianceRules.find((r) => r.ruleCode === b.ruleCode);
    const meta = getPortfolioMeta(b.portfolioId);
    const pack = buildComplianceEvidencePack({
      rule: rule
        ? {
            ...rule,
            ruleVersionId: b.ruleVersionId,
          }
        : undefined,
      portfolioName: meta.name,
      datasetVersion: meta.datasetVersion,
      policyVersion: data.policyVersion,
      targetType: 'BREACH',
      targetId: b.breachId,
      measuredValue: b.measuredValue,
      thresholdValue: b.thresholdValue,
      offendingEntity: b.offendingEntity,
      status: b.status,
      actor: b.approver ?? b.owner,
      rationale: b.rationale ?? `Post-trade compliance monitor detected ${b.ruleCode} exception.`,
      timestamp: b.detectedAt,
    });
    setInspectedEvidence(pack);
  };

  const handleInspectApproval = (approvalId: string) => {
    const a = data.approvals.find((x) => x.approvalId === approvalId);
    if (!a) return;
    const meta = getPortfolioMeta(a.portfolioId);
    const pack = buildComplianceEvidencePack({
      rule: data.complianceRules[0],
      portfolioName: meta.name,
      datasetVersion: meta.datasetVersion,
      policyVersion: data.policyVersion,
      targetType: 'APPROVAL',
      targetId: a.approvalId,
      status: a.status,
      actor: a.decisionBy ?? a.requestedBy,
      rationale: a.decisionNote ?? a.payloadSummary,
      timestamp: a.requestedAt,
    });
    setInspectedEvidence(pack);
  };

  const handleDecision = async (approvalId: string, approve: boolean) => {
    setFeedback(null);
    try {
      await onDecideApproval(
        approvalId,
        approve,
        notes[approvalId] || (approve ? 'Approved after evidence review' : 'Rejected')
      );
      setFeedback({
        type: 'ok',
        text: `Approval ${approvalId} marked ${approve ? 'APPROVED' : 'REJECTED'} and logged to audit trail.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Approval action denied.',
      });
    }
  };

  const handlePublishRule = async (ruleId: string, isRestrictedList: boolean) => {
    setFeedback(null);
    setPublishing(true);
    try {
      const parsedThreshold = isRestrictedList
        ? undefined
        : Number(editThresholdPct) / 100;
      await onPublishRuleVersion({
        ruleId,
        threshold: parsedThreshold,
        severity: editSeverity,
      });
      setEditingRuleId(null);
      setFeedback({
        type: 'ok',
        text: `Published new mandate rule version for ${ruleId}. Historical breaches preserve prior ruleVersionId.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish mandate rule version.',
      });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Compliance, Mandates & Human-in-the-Loop Approvals
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Policy {data.policyVersion} · Versioned rule engine · Every decision generates an immutable evidence pack
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['breaches', `Breaches (${data.breaches.length})`],
              [
                'approvals',
                `HITL Approvals (${data.approvals.filter((a) => a.status === 'PENDING' || a.status === 'ESCALATED').length} open)`,
              ],
              ['rules', `Mandate Rules (${data.complianceRules.length})`],
              ['sanctions', `Restricted & MNPI List (${data.restrictedWatchlist.length})`],
            ] as [ComplianceTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                tab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs rounded border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* BREACHES */}
      {tab === 'breaches' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              Periodic & post-trade breach register · Open breaches may be waived via HITL exception or resolved post-remediation
            </div>
            {onRunComplianceSweep && (
              <button
                type="button"
                disabled={sweeping}
                onClick={async () => {
                  setFeedback(null);
                  setSweeping(true);
                  try {
                    const res = await onRunComplianceSweep();
                    setFeedback({
                      type: 'ok',
                      text: `Compliance sweep checked ${res.checkedPortfolios} mandates; detected ${res.breachFindingsCount} new breach(es).`,
                    });
                  } catch (err) {
                    setFeedback({
                      type: 'err',
                      text: err instanceof Error ? err.message : 'Compliance sweep failed.',
                    });
                  } finally {
                    setSweeping(false);
                  }
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {sweeping ? 'Running Sweep...' : 'Run Mandate Sweep'}
              </button>
            )}
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                <th className="py-2.5 px-4">Breach ID</th>
                <th className="py-2.5 px-4">Portfolio</th>
                <th className="py-2.5 px-4">Rule & Version</th>
                <th className="py-2.5 px-4">Offending Entity</th>
                <th className="py-2.5 px-4 text-right">Measured</th>
                <th className="py-2.5 px-4 text-right">Threshold</th>
                <th className="py-2.5 px-4">Owner / Due</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.breaches.map((b) => (
                <React.Fragment key={b.breachId}>
                  <tr className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{b.breachId}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{b.portfolioId.toUpperCase()}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{b.ruleCode}</div>
                      <div className="text-[11px] font-mono text-slate-500">{b.ruleVersionId}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-800">{b.offendingEntity}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-red-700">
                      {formatPct(b.measuredValue)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatPct(b.thresholdValue)}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {b.owner} · Due {b.dueDate}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {b.status === 'OPEN' ? (
                        <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                          <ShieldAlert className="w-3.5 h-3.5" /> OPEN ({b.severity})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> {b.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {b.status !== 'RESOLVED' && onResolveBreach && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolvingBreachId(resolvingBreachId === b.breachId ? null : b.breachId);
                              setBreachRationale('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 whitespace-nowrap shrink-0"
                          >
                            Resolve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleInspectBreach(b.breachId)}
                          className="px-2.5 py-1 text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3 h-3" /> Inspect Evidence
                        </button>
                      </div>
                    </td>
                  </tr>
                  {resolvingBreachId === b.breachId && onResolveBreach && (
                    <tr className="bg-emerald-50/40">
                      <td colSpan={9} className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={breachRationale}
                            onChange={(e) => setBreachRationale(e.target.value)}
                            placeholder="Mandatory remediation / resolution rationale (audited)..."
                            aria-label={`Resolution rationale for ${b.breachId}`}
                            className="flex-1 min-w-64 px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              setFeedback(null);
                              try {
                                await onResolveBreach(b.breachId, breachRationale);
                                setResolvingBreachId(null);
                                setFeedback({
                                  type: 'ok',
                                  text: `Breach ${b.breachId} resolved and recorded in immutable audit log.`,
                                });
                              } catch (err) {
                                setFeedback({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Unable to resolve breach.',
                                });
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 whitespace-nowrap shrink-0"
                          >
                            Confirm Resolution
                          </button>
                          <button
                            type="button"
                            onClick={() => setResolvingBreachId(null)}
                            className="px-2.5 py-1.5 text-xs text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* APPROVALS QUEUE */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          {onRequestApproval && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!reqTitle.trim() || !reqSummary.trim()) return;
                setFeedback(null);
                setReqBusy(true);
                try {
                  await onRequestApproval({
                    category: reqCategory,
                    title: reqTitle.trim(),
                    portfolioId: reqPortfolioId,
                    payloadSummary: reqSummary.trim(),
                  });
                  setReqTitle('');
                  setReqSummary('');
                  setFeedback({
                    type: 'ok',
                    text: `Submitted ${reqCategory} approval request to HITL governance queue.`,
                  });
                } catch (err) {
                  setFeedback({
                    type: 'err',
                    text: err instanceof Error ? err.message : 'Unable to submit approval request.',
                  });
                } finally {
                  setReqBusy(false);
                }
              }}
              className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-slate-900">
                Submit Governance Approval Request (FR-505 5-Category HITL Gate)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <label htmlFor="req-cat" className="block text-[11px] font-medium text-slate-500 mb-1">
                    Category
                  </label>
                  <select
                    id="req-cat"
                    value={reqCategory}
                    onChange={(e) => setReqCategory(e.target.value as ApprovalCategory)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="COMPLIANCE_EXCEPTION">COMPLIANCE_EXCEPTION</option>
                    <option value="DATA_OVERRIDE">DATA_OVERRIDE</option>
                    <option value="MODEL_CHANGE">MODEL_CHANGE</option>
                    <option value="SENSITIVE_EXPORT">SENSITIVE_EXPORT</option>
                    <option value="AI_TRADE_INTENT">AI_TRADE_INTENT</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="req-pf" className="block text-[11px] font-medium text-slate-500 mb-1">
                    Mandate Scope
                  </label>
                  <select
                    id="req-pf"
                    value={reqPortfolioId}
                    onChange={(e) => setReqPortfolioId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                  >
                    {entitledCatalog.map((p) => (
                      <option key={p.portfolio.portfolioId} value={p.portfolio.portfolioId}>
                        {p.portfolio.portfolioId.toUpperCase()} · {p.portfolio.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="req-title" className="block text-[11px] font-medium text-slate-500 mb-1">
                    Request Title
                  </label>
                  <input
                    id="req-title"
                    type="text"
                    value={reqTitle}
                    onChange={(e) => setReqTitle(e.target.value)}
                    placeholder="e.g., Client-reportable Restricted Committee Pack export waiver"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reqSummary}
                  onChange={(e) => setReqSummary(e.target.value)}
                  placeholder="Business justification & control evidence summary..."
                  aria-label="Approval request justification"
                  className="flex-1 min-w-64 px-3 py-1.5 text-xs border border-slate-300 rounded"
                />
                <button
                  type="submit"
                  disabled={reqBusy || !reqTitle.trim() || !reqSummary.trim()}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {reqBusy ? 'Submitting...' : 'Submit for Approval'}
                </button>
              </div>
            </form>
          )}
          {data.approvals.map((item) => (
            <div key={item.approvalId} className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {item.approvalId} · {item.category} · Portfolio {item.portfolioId.toUpperCase()} · Impact {item.impact}
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900 mt-1">{item.title}</h2>
                  <p className="text-xs text-slate-600 mt-1">{item.payloadSummary}</p>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Requested by {item.requestedBy} at {formatDateTime(item.requestedAt)} · Required approvers:{' '}
                    <strong className="text-slate-700">{item.requiredApprovers.join(', ')}</strong>
                    {item.slaDueAt && (
                      <span className="ml-2 font-mono text-slate-600">
                        · SLA Due: {formatDateTime(item.slaDueAt)}
                      </span>
                    )}
                  </div>
                  {item.status === 'ESCALATED' && item.escalatedTo && (
                    <div className="mt-1.5 px-2.5 py-1.5 text-[11px] bg-amber-50 border border-amber-200 rounded text-amber-900">
                      SLA timeout escalated to <strong>{item.escalatedTo}</strong>
                      {item.escalatedAt ? ` at ${formatDateTime(item.escalatedAt)}` : ''} — awaiting human decision (auto-approve disabled).
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleInspectApproval(item.approvalId)}
                    className="px-2.5 py-1 text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <FileText className="w-3 h-3" /> Inspect Evidence
                  </button>
                  <span
                    className={`text-xs font-mono font-semibold px-2.5 py-1 rounded border ${
                      item.status === 'APPROVED'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : item.status === 'REJECTED'
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : item.status === 'ESCALATED'
                        ? 'bg-orange-50 border-orange-300 text-orange-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
              </div>

              {item.status === 'PENDING' || item.status === 'ESCALATED' ? (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={notes[item.approvalId] ?? ''}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [item.approvalId]: e.target.value }))
                    }
                    placeholder="Decision rationale for immutable evidence pack..."
                    aria-label={`Decision rationale for ${item.approvalId}`}
                    className="flex-1 min-w-56 px-3 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  {item.status === 'PENDING' && onEscalateApproval && (
                    <button
                      type="button"
                      onClick={async () => {
                        setFeedback(null);
                        try {
                          await onEscalateApproval(
                            item.approvalId,
                            'Chief Compliance Officer & Investment Committee'
                          );
                          setFeedback({
                            type: 'ok',
                            text: `Escalated ${item.approvalId} on SLA timeout to CCO & Investment Committee (never auto-approved).`,
                          });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Escalation failed.',
                          });
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded hover:bg-amber-100 whitespace-nowrap shrink-0"
                    >
                      Escalate Timeout
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDecision(item.approvalId, true)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(item.approvalId, false)}
                    className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded hover:bg-red-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                  Decision by <strong>{item.decisionBy}</strong>: {item.decisionNote}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* MANDATE RULES */}
      {tab === 'rules' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
            <span>
              Publishing a new rule version increments <code className="font-mono">ruleVersionId</code> for future evaluations while preserving historical breach snapshots.
            </span>
            <span className="font-mono text-slate-500">
              Role required: Compliance Officer or Administrator
            </span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                <th className="py-2.5 px-4">Rule Code</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4">Version</th>
                <th className="py-2.5 px-4">Severity</th>
                <th className="py-2.5 px-4 text-right">Threshold</th>
                <th className="py-2.5 px-4 text-right">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.complianceRules.map((r) => {
                const isEditing = editingRuleId === r.ruleId;
                const isRestricted = Boolean(r.restrictedSymbols);
                return (
                  <React.Fragment key={r.ruleId}>
                    <tr className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900">{r.ruleCode}</td>
                      <td className="py-3 px-4 text-slate-700">
                        <div className="font-medium text-slate-900">{r.name}</div>
                        <div className="text-[11px] text-slate-500">{r.description}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                        v{r.version} ({r.ruleVersionId})
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold">
                        <span className={r.severity === 'BLOCK' ? 'text-red-700' : 'text-amber-700'}>
                          {r.severity}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {r.restrictedSymbols
                          ? r.restrictedSymbols.join(', ')
                          : formatPct(r.threshold)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingRuleId(null);
                            } else {
                              setEditingRuleId(r.ruleId);
                              setEditThresholdPct((r.threshold * 100).toFixed(1));
                              setEditSeverity(r.severity);
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> {isEditing ? 'Cancel' : 'Publish New Version'}
                        </button>
                      </td>
                    </tr>
                    {isEditing && (
                      <tr className="bg-blue-50/40">
                        <td colSpan={6} className="px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="text-xs font-medium text-slate-800">
                              Publish {r.ruleCode} v{r.version + 1} (keeps historical {r.ruleVersionId} immutable)
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                              {!isRestricted && (
                                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                                  <span>Threshold (%):</span>
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="1"
                                    max="100"
                                    value={editThresholdPct}
                                    onChange={(e) => setEditThresholdPct(e.target.value)}
                                    aria-label={`Threshold percent for ${r.ruleCode}`}
                                    className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                                  />
                                </label>
                              )}
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                                <span>Severity:</span>
                                <select
                                  value={editSeverity}
                                  onChange={(e) =>
                                    setEditSeverity(e.target.value === 'WARNING' ? 'WARNING' : 'BLOCK')
                                  }
                                  aria-label={`Severity for ${r.ruleCode}`}
                                  className="px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                                >
                                  <option value="BLOCK">BLOCK</option>
                                  <option value="WARNING">WARNING</option>
                                </select>
                              </label>
                              <button
                                type="button"
                                disabled={publishing}
                                onClick={() => handlePublishRule(r.ruleId, isRestricted)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
                              >
                                Confirm Publish v{r.version + 1}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* SANCTIONS, RESTRICTED WALL & MNPI SCREENING */}
      {tab === 'sanctions' && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setFeedback(null);
              try {
                await onManageRestrictedList({
                  action: 'ADD',
                  symbol: resSymbol,
                  issuerName: resIssuer || resSymbol.toUpperCase(),
                  listType: resListType,
                  expiresOn: resExpires,
                  reason: resReason,
                });
                setResSymbol('');
                setResIssuer('');
                setResReason('');
                setFeedback({
                  type: 'ok',
                  text: 'Updated Restricted & MNPI screening watchlist and synced pre-trade rule engine.',
                });
              } catch (err) {
                setFeedback({
                  type: 'err',
                  text: err instanceof Error ? err.message : 'Unable to update restricted list.',
                });
              }
            }}
            className="bg-white border border-slate-200 rounded-md p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Add Sanctions / Restricted Wall / MNPI Blackout Entry
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                Role required: Compliance Officer or Administrator
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="res-symbol" className="block text-[11px] text-slate-500 mb-1">
                  Ticker Symbol
                </label>
                <input
                  id="res-symbol"
                  type="text"
                  required
                  value={resSymbol}
                  onChange={(e) => setResSymbol(e.target.value)}
                  placeholder="e.g. TSLA"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label htmlFor="res-issuer" className="block text-[11px] text-slate-500 mb-1">
                  Issuer Name
                </label>
                <input
                  id="res-issuer"
                  type="text"
                  value={resIssuer}
                  onChange={(e) => setResIssuer(e.target.value)}
                  placeholder="e.g. Tesla Inc."
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label htmlFor="res-type" className="block text-[11px] text-slate-500 mb-1">
                  List Classification
                </label>
                <select
                  id="res-type"
                  value={resListType}
                  onChange={(e) =>
                    setResListType(e.target.value as SanctionsInsiderEntry['listType'])
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="RESTRICTED_WALL">RESTRICTED_WALL (Blocks Trades)</option>
                  <option value="SANCTIONS_WATCH">SANCTIONS_WATCH (Blocks Trades)</option>
                  <option value="MNPI_BLACKOUT">MNPI_BLACKOUT (Insider Window)</option>
                </select>
              </div>
              <div>
                <label htmlFor="res-exp" className="block text-[11px] text-slate-500 mb-1">
                  Expires On
                </label>
                <input
                  id="res-exp"
                  type="date"
                  value={resExpires}
                  onChange={(e) => setResExpires(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label htmlFor="res-reason" className="block text-[11px] text-slate-500 mb-1">
                  Compliance Rationale
                </label>
                <input
                  id="res-reason"
                  type="text"
                  required
                  value={resReason}
                  onChange={(e) => setResReason(e.target.value)}
                  placeholder="Reason / wall memo ref"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 whitespace-nowrap"
              >
                Add Restricted / MNPI Entry
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Ticker & Issuer</th>
                  <th className="py-2.5 px-4">Screening List</th>
                  <th className="py-2.5 px-4">Effective Window</th>
                  <th className="py-2.5 px-4">Added By</th>
                  <th className="py-2.5 px-4">Rationale</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.restrictedWatchlist.map((entry) => (
                  <tr key={entry.entryId} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <span className="font-mono font-semibold text-slate-900">{entry.symbol}</span>
                      <div className="text-[11px] text-slate-500">{entry.issuerName}</div>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold">
                      <span
                        className={
                          entry.listType === 'MNPI_BLACKOUT' ? 'text-amber-700' : 'text-red-700'
                        }
                      >
                        {entry.listType}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {entry.effectiveFrom} → {entry.expiresOn}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{entry.addedBy}</td>
                    <td className="py-3 px-4 text-slate-600">{entry.reason}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={async () => {
                          setFeedback(null);
                          try {
                            await onManageRestrictedList({
                              action: 'REMOVE',
                              entryId: entry.entryId,
                            });
                            setFeedback({
                              type: 'ok',
                              text: `Removed ${entry.symbol} from Restricted & MNPI watchlist.`,
                            });
                          } catch (err) {
                            setFeedback({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Removal denied.',
                            });
                          }
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EVIDENCE PACK MODAL */}
      {inspectedEvidence && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Immutable Compliance Evidence Pack"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-md shadow-xl max-w-xl w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-mono text-blue-800 font-semibold">
                  {inspectedEvidence.evidencePackId} · {inspectedEvidence.policyVersion}
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  Compliance Evidence Pack ({inspectedEvidence.targetType}: {inspectedEvidence.targetId})
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close evidence pack modal"
                onClick={() => setInspectedEvidence(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded p-3.5">
              <div>
                <div className="text-[11px] text-slate-500">Portfolio</div>
                <div className="font-semibold text-slate-900">{inspectedEvidence.portfolioName}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Dataset Snapshot</div>
                <div className="font-mono font-semibold text-slate-900">{inspectedEvidence.datasetVersion}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Rule Code & Immutable Version</div>
                <div className="font-mono font-semibold text-slate-900">
                  {inspectedEvidence.ruleCode} ({inspectedEvidence.ruleVersionId})
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Status & Reviewer / Owner</div>
                <div className="font-semibold text-slate-900">
                  {inspectedEvidence.status} · {inspectedEvidence.reviewerOrOwner}
                </div>
              </div>
              {inspectedEvidence.measuredValue !== undefined && (
                <div>
                  <div className="text-[11px] text-slate-500">Measured Value</div>
                  <div className="font-mono font-semibold text-red-700">
                    {formatPct(inspectedEvidence.measuredValue)}
                  </div>
                </div>
              )}
              {inspectedEvidence.thresholdValue !== undefined && (
                <div>
                  <div className="text-[11px] text-slate-500">Threshold Value</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {formatPct(inspectedEvidence.thresholdValue)}
                  </div>
                </div>
              )}
              {inspectedEvidence.offendingEntity && (
                <div>
                  <div className="text-[11px] text-slate-500">Offending Entity</div>
                  <div className="font-semibold text-slate-900">{inspectedEvidence.offendingEntity}</div>
                </div>
              )}
              <div>
                <div className="text-[11px] text-slate-500">Recorded At</div>
                <div className="font-mono text-slate-700">{formatDateTime(inspectedEvidence.recordedAt)}</div>
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <div className="text-[11px] font-medium text-slate-500">Rule Definition & Governance Rationale</div>
              <p className="text-slate-700">{inspectedEvidence.ruleDescription}</p>
              <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-slate-800 mt-1">
                {inspectedEvidence.rationale}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    `${inspectedEvidence.evidencePackId}.json`,
                    JSON.stringify(inspectedEvidence, null, 2),
                    'application/json;charset=utf-8'
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Download Evidence JSON
              </button>
              <button
                type="button"
                onClick={() => setInspectedEvidence(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
