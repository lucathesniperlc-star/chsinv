import React, { useState } from 'react';
import { CalendarClock, Download, Globe, Printer, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { CommitteePackSummary, ScheduledReport, StressScenario } from '../domain/types';
import {
  formatCurrency,
  formatDateTime,
  formatPct,
  formatSignedCurrency,
  triggerTextDownload,
} from '../utils/formatters';

export interface CommitteePackParams {
  templateId: 'EXECUTIVE_BRIEF' | 'RISK_STRESS_ADDENDUM' | 'COMPLIANCE_ATTESTATION';
  asOfDate: '2026-12-04' | '2026-11-30' | '2026-09-30';
  scenarioVersionId: string;
  language: 'EN' | 'EN-GB' | 'JA' | 'DE' | 'FR';
}

const I18N_LABELS: Record<
  CommitteePackParams['language'],
  {
    packTitle: string;
    nav: string;
    ytdBench: string;
    varLabel: string;
    teLabel: string;
    holdings: string;
    compliance: string;
    artifacts: string;
    stressSection: string;
  }
> = {
  EN: {
    packTitle: 'Investment Committee Pack',
    nav: 'Mandate NAV',
    ytdBench: 'YTD vs',
    varLabel: 'VaR 99% (20D)',
    teLabel: 'Tracking Error',
    holdings: 'Top Holdings & License Compliance',
    compliance: 'Mandate Compliance Snapshot',
    artifacts: 'Linked Research Artifacts',
    stressSection: 'Bound Stress Scenario Revaluation',
  },
  'EN-GB': {
    packTitle: 'Investment Committee Briefing Pack',
    nav: 'Mandate NAV (Settled)',
    ytdBench: 'YTD vs Benchmark',
    varLabel: '99% 20D Parametric VaR',
    teLabel: 'Ex-Ante Tracking Error',
    holdings: 'Top Equity Holdings & Vendor Licences',
    compliance: 'Mandate Rule Compliance Status',
    artifacts: 'Linked Research Notes',
    stressSection: 'Scenario Stress Revaluation Summary',
  },
  JA: {
    packTitle: '投資委員会レポート (Investment Committee Pack)',
    nav: '運用資産総額 (NAV)',
    ytdBench: '年初来収益率 vs ベンチマーク',
    varLabel: '99% 20日 VaR',
    teLabel: 'トラッキングエラー',
    holdings: '上位組入銘柄・ライセンス管理',
    compliance: 'コンプライアンス遵守状況',
    artifacts: '関連リサーチメモ',
    stressSection: 'ストレステスト評価損益',
  },
  DE: {
    packTitle: 'Investment-Komitee-Bericht (IC Pack)',
    nav: 'Mandatsvermögen (NAV)',
    ytdBench: 'YTD vs Benchmark',
    varLabel: 'VaR 99% (20T)',
    teLabel: 'Tracking Error',
    holdings: 'Größte Positionen & Lizenzstatus',
    compliance: 'Mandats-Compliance-Status',
    artifacts: 'Verknüpfte Research-Notizen',
    stressSection: 'Gebundene Stresstest-Bewertung',
  },
  FR: {
    packTitle: 'Dossier Comité d’Investissement (IC Pack)',
    nav: 'Actif Net du Mandat (NAV)',
    ytdBench: 'YTD vs Indice',
    varLabel: 'VaR 99% (20J)',
    teLabel: 'Tracking Error',
    holdings: 'Principales Lignes & Licences',
    compliance: 'Conformité du Mandat',
    artifacts: 'Notes de Recherche Liées',
    stressSection: 'Évaluation de Stress Liée',
  },
};

interface CommitteePackModalProps {
  pack: CommitteePackSummary;
  scenarios: StressScenario[];
  scheduledReports: ScheduledReport[];
  onClose: () => void;
  onRegeneratePack: (params: CommitteePackParams) => Promise<CommitteePackSummary>;
  onExportExcel: () => Promise<void>;
  onScheduleReport: (payload: {
    name: string;
    portfolioId: string;
    cadence: ScheduledReport['cadence'];
    format: ScheduledReport['format'];
    recipients: string;
  }) => Promise<void>;
}

export const CommitteePackModal: React.FC<CommitteePackModalProps> = ({
  pack,
  scenarios,
  scheduledReports,
  onClose,
  onRegeneratePack,
  onExportExcel,
  onScheduleReport,
}) => {
  const [templateId, setTemplateId] = useState<CommitteePackParams['templateId']>(
    pack.templateId ?? 'EXECUTIVE_BRIEF'
  );
  const [asOfDate, setAsOfDate] = useState<CommitteePackParams['asOfDate']>(
    (pack.asOfDate as CommitteePackParams['asOfDate']) ?? '2026-12-04'
  );
  const [scenarioVersionId, setScenarioVersionId] = useState<string>(
    pack.stressSummary?.scenarioVersionId ?? scenarios[0]?.scenarioVersionId ?? 'scv_rates_200'
  );
  const [language, setLanguage] = useState<CommitteePackParams['language']>(pack.language ?? 'EN');
  const [regenerating, setRegenerating] = useState(false);

  const [schedName, setSchedName] = useState(`${pack.portfolioName} Committee Pack`);
  const [cadence, setCadence] = useState<ScheduledReport['cadence']>('WEEKLY');
  const [format, setFormat] = useState<ScheduledReport['format']>('COMMITTEE_PACK');
  const [recipients, setRecipients] = useState('ic-dist@cs-capital.io');
  const [schedMsg, setSchedMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const labels = I18N_LABELS[language];

  const handleApplyTemplateParams = async (next: Partial<CommitteePackParams>) => {
    const merged: CommitteePackParams = {
      templateId: next.templateId ?? templateId,
      asOfDate: next.asOfDate ?? asOfDate,
      scenarioVersionId: next.scenarioVersionId ?? scenarioVersionId,
      language: next.language ?? language,
    };
    setTemplateId(merged.templateId);
    setAsOfDate(merged.asOfDate);
    setScenarioVersionId(merged.scenarioVersionId);
    setLanguage(merged.language);
    setRegenerating(true);
    try {
      await onRegeneratePack(merged);
    } finally {
      setRegenerating(false);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedName.trim() || !recipients.trim()) return;
    setBusy(true);
    setSchedMsg(null);
    try {
      await onScheduleReport({
        name: schedName.trim(),
        portfolioId: pack.portfolioId,
        cadence,
        format,
        recipients: recipients.trim(),
      });
      setSchedMsg(`Scheduled ${cadence} ${format} distribution and recorded export policy check.`);
    } catch (err) {
      setSchedMsg(err instanceof Error ? err.message : 'Unable to schedule report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ic-pack-title"
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-md max-w-5xl w-full max-h-[92vh] flex flex-col shadow-xl">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div>
            <div className="text-[11px] font-mono text-slate-500">{pack.watermark}</div>
            <h2 id="ic-pack-title" className="text-base font-semibold text-slate-900 mt-0.5">
              {labels.packTitle} · {pack.portfolioName}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
            <button
              type="button"
              onClick={onExportExcel}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Excel (.xls)
            </button>
            <button
              type="button"
              onClick={() =>
                triggerTextDownload(
                  `${pack.portfolioId}_${templateId.toLowerCase()}_${language}_${asOfDate}.json`,
                  JSON.stringify(pack, null, 2),
                  'application/json'
                )
              }
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> JSON Pack
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Committee Pack"
              className="p-1.5 text-slate-500 hover:text-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Dynamic Report Parameter Bar (FR-705) */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs shrink-0">
          <div className="sm:col-span-3">
            <label htmlFor="ic-template" className="block text-[11px] font-medium text-slate-500 mb-1">
              Report Template
            </label>
            <select
              id="ic-template"
              value={templateId}
              onChange={(e) =>
                handleApplyTemplateParams({
                  templateId: e.target.value as CommitteePackParams['templateId'],
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
            >
              <option value="EXECUTIVE_BRIEF">Executive Committee Pack</option>
              <option value="RISK_STRESS_ADDENDUM">Risk & Stress Addendum</option>
              <option value="COMPLIANCE_ATTESTATION">Compliance & Audit Attestation</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ic-asof" className="block text-[11px] font-medium text-slate-500 mb-1">
              Report As-Of Date
            </label>
            <select
              id="ic-asof"
              value={asOfDate}
              onChange={(e) =>
                handleApplyTemplateParams({
                  asOfDate: e.target.value as CommitteePackParams['asOfDate'],
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
            >
              <option value="2026-12-04">2026-12-04</option>
              <option value="2026-11-30">2026-11-30</option>
              <option value="2026-09-30">2026-09-30</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="ic-scenario" className="block text-[11px] font-medium text-slate-500 mb-1">
              Bound Stress Scenario
            </label>
            <select
              id="ic-scenario"
              value={scenarioVersionId}
              onChange={(e) => handleApplyTemplateParams({ scenarioVersionId: e.target.value })}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
            >
              {scenarios.map((s) => (
                <option key={s.scenarioVersionId} value={s.scenarioVersionId}>
                  {s.name} ({s.scenarioVersionId})
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3 flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="ic-lang" className="block text-[11px] font-medium text-slate-500 mb-1">
                <Globe className="w-3 h-3 inline mr-1" />
                Language
              </label>
              <select
                id="ic-lang"
                value={language}
                onChange={(e) =>
                  handleApplyTemplateParams({
                    language: e.target.value as CommitteePackParams['language'],
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
              >
                <option value="EN">EN (US)</option>
                <option value="EN-GB">EN-GB</option>
                <option value="JA">JA (日本語)</option>
                <option value="DE">DE (Deutsch)</option>
                <option value="FR">FR (Français)</option>
              </select>
            </div>
            {regenerating && (
              <RefreshCw className="w-4 h-4 text-blue-800 animate-spin mb-2 shrink-0" />
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 text-xs">
          {pack.strippedInternalOnlyCount > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                Vendor License Enforcement: {pack.strippedInternalOnlyCount} position(s) carried{' '}
                <strong className="font-mono">INTERNAL_DISPLAY_ONLY</strong> market quotes; proprietary vendor attribution was stripped from external distribution.
              </span>
            </div>
          )}

          {/* Executive Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded p-3">
              <div className="text-slate-500">{labels.nav}</div>
              <div className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {formatCurrency(pack.navUsd, 'USD', true)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded p-3">
              <div className="text-slate-500">
                {labels.ytdBench} ({pack.benchmarkName})
              </div>
              <div className="text-base font-mono font-semibold text-emerald-700 tabular-nums mt-0.5">
                {formatPct(pack.ytdReturn, true)} / {formatPct(pack.benchmarkYtdReturn, true)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded p-3">
              <div className="text-slate-500">{labels.varLabel}</div>
              <div className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {formatCurrency(pack.var99_20d, 'USD', true)}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded p-3">
              <div className="text-slate-500">{labels.teLabel}</div>
              <div className="text-base font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {formatPct(pack.trackingError)}
              </div>
            </div>
          </div>

          {/* Bound Stress Scenario Revaluation (prominent in Risk Addendum & all templates) */}
          {pack.stressSummary && (
            <div
              className={`border rounded p-3.5 flex flex-wrap items-center justify-between gap-4 ${
                templateId === 'RISK_STRESS_ADDENDUM'
                  ? 'border-blue-300 bg-blue-50/40'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div>
                <div className="text-[11px] font-mono text-slate-500">
                  {labels.stressSection} · {pack.stressSummary.scenarioVersionId}
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5">
                  {pack.stressSummary.scenarioName}
                </div>
              </div>
              <div className="flex items-center gap-6 font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-slate-500">Projected Stress P&L</div>
                  <div
                    className={`text-sm font-semibold ${
                      pack.stressSummary.stressPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatSignedCurrency(pack.stressSummary.stressPnl, 'USD', true)} (
                    {formatPct(pack.stressSummary.stressPnlPct, true)})
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Post-Shock NAV</div>
                  <div className="text-sm font-semibold text-slate-900">
                    {formatCurrency(pack.stressSummary.postShockNav, 'USD', true)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Holdings + Compliance */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 border border-slate-200 rounded overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                {labels.holdings}
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-2 px-3">Security</th>
                    <th className="py-2 px-3 text-right">Market Val</th>
                    <th className="py-2 px-3 text-right">Weight</th>
                    <th className="py-2 px-3 text-right">Active Wt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pack.topHoldings.map((h) => (
                    <tr key={h.symbol}>
                      <td className="py-2 px-3">
                        <span className="font-mono font-semibold text-slate-900">{h.symbol}</span>{' '}
                        <span className="text-slate-600">{h.name}</span>
                        {h.restrictedNotice && (
                          <div className="text-[10px] text-amber-700 font-mono">{h.restrictedNotice}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatCurrency(h.marketValueBase, 'USD', true)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatPct(h.weight)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatPct(h.activeWeight, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div
                className={`border rounded overflow-hidden ${
                  templateId === 'COMPLIANCE_ATTESTATION'
                    ? 'border-blue-300 ring-1 ring-blue-200'
                    : 'border-slate-200'
                }`}
              >
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                  {labels.compliance}
                </div>
                <div className="divide-y divide-slate-100">
                  {pack.complianceSummary.map((c) => (
                    <div key={c.ruleCode} className="px-3.5 py-2 flex items-center justify-between">
                      <div>
                        <div className="font-mono font-medium text-slate-800">{c.ruleCode}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.offendingEntity} · {c.ruleVersionId}
                        </div>
                      </div>
                      <span
                        className={`font-mono font-semibold ${
                          c.status === 'BLOCK'
                            ? 'text-red-700'
                            : c.status === 'WARNING'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border border-slate-200 rounded overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-semibold text-slate-800">
                  {labels.artifacts} ({pack.linkedArtifacts.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {pack.linkedArtifacts.length === 0 ? (
                    <div className="p-3 text-slate-500">No research notes attached to this portfolio yet.</div>
                  ) : (
                    pack.linkedArtifacts.map((a) => (
                      <div key={a.artifactId} className="p-3 space-y-1">
                        <div className="flex items-center justify-between font-mono text-[11px] text-slate-500">
                          <span>{a.symbol} · v{a.version}</span>
                          <span className="text-blue-800 font-semibold">{a.status}</span>
                        </div>
                        <div className="font-semibold text-slate-900">{a.title}</div>
                        <p className="text-slate-600 leading-relaxed">{a.thesis}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Scheduled Reports */}
          <div className="border border-slate-200 rounded p-4 space-y-3 bg-slate-50">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-blue-800" /> Scheduled Report Distribution
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {scheduledReports.length} active schedule(s)
              </span>
            </div>
            <form onSubmit={handleSchedule} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-4">
                <label htmlFor="sched-name" className="block text-[11px] text-slate-500 mb-1">
                  Report Name
                </label>
                <input
                  id="sched-name"
                  type="text"
                  value={schedName}
                  onChange={(e) => setSchedName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="sched-cadence" className="block text-[11px] text-slate-500 mb-1">
                  Cadence
                </label>
                <select
                  id="sched-cadence"
                  value={cadence}
                  onChange={(e) => setCadence(e.target.value as ScheduledReport['cadence'])}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="DAILY">DAILY</option>
                  <option value="WEEKLY">WEEKLY</option>
                  <option value="MONTHLY">MONTHLY</option>
                  <option value="QUARTERLY">QUARTERLY</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="sched-format" className="block text-[11px] text-slate-500 mb-1">
                  Format
                </label>
                <select
                  id="sched-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ScheduledReport['format'])}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="COMMITTEE_PACK">COMMITTEE_PACK</option>
                  <option value="EXCEL">EXCEL</option>
                  <option value="CSV">CSV</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="sched-rcpt" className="block text-[11px] text-slate-500 mb-1">
                  Recipients
                </label>
                <input
                  id="sched-rcpt"
                  type="text"
                  value={recipients}
                  onChange={(e) => setRecipients(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
                >
                  Schedule
                </button>
              </div>
            </form>
            {schedMsg && (
              <div className="text-[11px] text-emerald-700 font-medium" role="status">
                {schedMsg}
              </div>
            )}
            {scheduledReports.length > 0 && (
              <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded">
                {scheduledReports.map((r) => (
                  <div key={r.reportId} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span>
                      <strong className="text-slate-800">{r.name}</strong> ·{' '}
                      <span className="font-mono text-slate-600">{r.cadence} ({r.format})</span> → {r.recipients}
                    </span>
                    <span className="font-mono text-slate-500">Next: {formatDateTime(r.nextRun)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
