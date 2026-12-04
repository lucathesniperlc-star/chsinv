import React, { useState } from 'react';
import { CheckCircle2, Database, Lock, Shield } from 'lucide-react';
import { WorkspaceData } from '../types/workspace';
import { formatDateTime } from '../utils/formatters';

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
}

type GovSubTab = 'exceptions' | 'pipeline' | 'operations' | 'entitlements' | 'audit';

export const GovernanceView: React.FC<GovernanceViewProps> = ({
  data,
  onRemediateException,
  onUpdateEntitlement,
  onProcessCorporateAction,
  onReplayEvent,
}) => {
  const [subTab, setSubTab] = useState<GovSubTab>('exceptions');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [auditFilter, setAuditFilter] = useState('ALL');
  const [processingActionId, setProcessingActionId] = useState<string | null>(null);
  const [grantDurationHours, setGrantDurationHours] = useState<number>(24);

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
  const filteredAudit = data.auditEvents.filter(
    (evt) => auditFilter === 'ALL' || evt.eventType === auditFilter
  );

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

      {/* DATA QUALITY EXCEPTIONS */}
      {subTab === 'exceptions' && (
        <div className="space-y-3">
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
            <div className="flex items-center gap-2 text-xs">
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

      {/* IMMUTABLE AUDIT TRAIL */}
      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-500" /> Append-Only Audit Event Log
            </div>
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              aria-label="Filter audit events"
              className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="ALL">All Event Types</option>
              <option value="ACCESS_DENIED">ACCESS_DENIED</option>
              <option value="AI_INTERACTION">AI_INTERACTION</option>
              <option value="APPROVAL_DECISION">APPROVAL_DECISION</option>
              <option value="WORKFLOW_TRANSITION">WORKFLOW_TRANSITION</option>
              <option value="MODEL_RUN">MODEL_RUN</option>
              <option value="EXPORT">EXPORT</option>
              <option value="DATA_CHANGE">DATA_CHANGE</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2 px-4">Timestamp</th>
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
