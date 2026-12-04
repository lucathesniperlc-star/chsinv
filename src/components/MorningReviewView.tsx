import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  EntitledPortfolioItem,
  RestrictedPortfolioItem,
  WorkspaceData,
  WorkspaceTab,
} from '../types/workspace';
import {
  formatBps,
  formatCurrency,
  formatPct,
  formatSignedCurrency,
} from '../utils/formatters';

interface MorningReviewViewProps {
  data: WorkspaceData;
  selectedPortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenSecurity: (symbol: string) => void;
  onVerifyRestrictedAccess: (portfolioId: string) => Promise<string>;
}

export const MorningReviewView: React.FC<MorningReviewViewProps> = ({
  data,
  selectedPortfolioId,
  onSelectPortfolio,
  onNavigateTab,
  onOpenSecurity,
  onVerifyRestrictedAccess,
}) => {
  const [denyFeedback, setDenyFeedback] = useState<string | null>(null);

  const entitledPortfolios = data.portfolioCatalog.filter(
    (p): p is EntitledPortfolioItem => p.entitled
  );
  const restrictedPortfolios = data.portfolioCatalog.filter(
    (p): p is RestrictedPortfolioItem => !p.entitled
  );

  const activeEntry =
    entitledPortfolios.find((p) => p.portfolio.portfolioId === selectedPortfolioId) ??
    entitledPortfolios[0];

  const totalAum = entitledPortfolios.reduce(
    (acc, item) => acc + item.snapshot.totalMarketValue,
    0
  );
  const totalDayPnl = entitledPortfolios.reduce(
    (acc, item) => acc + item.snapshot.dayPnl,
    0
  );
  const avgActiveYtd =
    entitledPortfolios.length > 0
      ? entitledPortfolios.reduce(
          (acc, item) =>
            acc + (item.portfolio.ytdReturn - item.portfolio.benchmarkYtdReturn),
          0
        ) / entitledPortfolios.length
      : 0;

  const openBreaches = data.breaches.filter((b) => b.status === 'OPEN');
  const openExceptions = data.dataExceptions.filter((d) => d.status === 'OPEN');
  const triggeredAlerts = data.alerts.filter((a) => a.triggered);

  const sortedByDayPnl = activeEntry
    ? [...activeEntry.snapshot.positions].sort(
        (a, b) => Math.abs(b.dayPnlBase) - Math.abs(a.dayPnlBase)
      )
    : [];

  const handleTestRestricted = async (portfolioId: string) => {
    const msg = await onVerifyRestrictedAccess(portfolioId);
    setDenyFeedback(msg);
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs text-slate-500 font-medium">
            Morning Review · As of {data.asOfDate} · Model {data.riskModelVersion} · Policy {data.policyVersion}
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 mt-1">
            Good morning, {data.activeUser.name}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab('portfolios')}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Open What-If Rebalance
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('copilot')}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-md hover:bg-blue-900 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            Ask C&S Copilot
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column Institutional KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Entitled Book AUM</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {formatCurrency(totalAum, 'USD', true)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {entitledPortfolios.length} active mandate{entitledPortfolios.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Overnight / Day P&L</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              totalDayPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatSignedCurrency(totalDayPnl, 'USD', true)}
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
            {formatPct(totalAum > 0 ? totalDayPnl / totalAum : 0, true)} vs prior close
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Avg YTD Active Return</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
              avgActiveYtd >= 0 ? 'text-blue-800' : 'text-red-700'
            }`}
          >
            {formatBps(avgActiveYtd)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Relative to mandate benchmarks
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs text-slate-500">Open Breaches & Exceptions</div>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {openBreaches.length} <span className="text-sm font-normal text-slate-500">breaches</span> · {openExceptions.length}{' '}
            <span className="text-sm font-normal text-slate-500">DQ</span>
          </div>
          <div className="text-xs text-amber-700 font-medium mt-1">
            {data.approvals.filter((a) => a.status === 'PENDING').length} pending HITL approval(s)
          </div>
        </div>
      </div>

      {/* Entitled Portfolio Matrix */}
      <div className="bg-white border border-slate-200 rounded-md">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Entitled Portfolio Mandates</h2>
            <p className="text-xs text-slate-500">
              Select a portfolio to inspect contributors, exposure, and compliance checks
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('portfolios')}
            className="text-xs font-medium text-blue-800 hover:underline whitespace-nowrap"
          >
            View full portfolio workspace
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                <th className="py-2.5 px-4">Portfolio</th>
                <th className="py-2.5 px-4">Benchmark</th>
                <th className="py-2.5 px-4 text-right">NAV (USD)</th>
                <th className="py-2.5 px-4 text-right">Day P&L</th>
                <th className="py-2.5 px-4 text-right">YTD Active</th>
                <th className="py-2.5 px-4 text-right">VaR 99% (20D)</th>
                <th className="py-2.5 px-4">Compliance</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {entitledPortfolios.map((item) => {
                const isSelected = item.portfolio.portfolioId === activeEntry?.portfolio.portfolioId;
                const hasBlock = item.compliance.some((c) => c.status === 'BLOCK');
                const hasWarn = item.compliance.some((c) => c.status === 'WARNING');
                const activeYtd = item.portfolio.ytdReturn - item.portfolio.benchmarkYtdReturn;

                return (
                  <tr
                    key={item.portfolio.portfolioId}
                    className={`hover:bg-slate-50 transition-colors ${isSelected ? 'bg-blue-50/40' : ''}`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.portfolio.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {item.portfolio.portfolioId.toUpperCase()} · {item.portfolio.region} · {item.portfolio.datasetVersion}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{item.portfolio.benchmarkName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                      {formatCurrency(item.snapshot.totalMarketValue, 'USD', true)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums ${
                        item.snapshot.dayPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(item.snapshot.dayPnl, 'USD', true)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        activeYtd >= 0 ? 'text-blue-800' : 'text-red-700'
                      }`}
                    >
                      {formatBps(activeYtd)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(item.risk.var99_20d, 'USD', true)}
                    </td>
                    <td className="py-3 px-4">
                      {hasBlock ? (
                        <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                          <ShieldAlert className="w-3.5 h-3.5" /> BLOCK
                        </span>
                      ) : hasWarn ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" /> WARNING
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">PASS</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPortfolio(item.portfolio.portfolioId);
                          onNavigateTab('portfolios');
                        }}
                        className="px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-50 rounded border border-slate-200 whitespace-nowrap"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Restricted portfolios notice showing ABAC policy enforcement */}
        {restrictedPortfolios.length > 0 && (
          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                <strong>{restrictedPortfolios.length} restricted portfolio(s)</strong> hidden by ABAC policy (
                {restrictedPortfolios.map((r) => `${r.portfolioId.toUpperCase()} · ${r.classification}`).join(', ')}).
              </span>
            </div>
            <div className="flex items-center gap-3">
              {denyFeedback && (
                <span className="text-red-700 font-mono text-[11px]" role="status">
                  {denyFeedback}
                </span>
              )}
              <button
                type="button"
                onClick={() => handleTestRestricted(restrictedPortfolios[0].portfolioId)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
              >
                Verify Access Control ({restrictedPortfolios[0].portfolioId.toUpperCase()})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2-Column Split: Top Movers + Alerts / Exceptions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Top Contributors & Movers · {activeEntry?.portfolio.name}
              </h2>
              <p className="text-xs text-slate-500">
                Click any ticker to open full Security Intelligence & Earnings view
              </p>
            </div>
            <TrendingUp className="w-4 h-4 text-slate-400" />
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2 px-4">Security</th>
                  <th className="py-2 px-4 text-right">Weight</th>
                  <th className="py-2 px-4 text-right">Active Wt</th>
                  <th className="py-2 px-4 text-right">Day P&L</th>
                  <th className="py-2 px-4 text-right">Unrealized P&L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedByDayPnl.slice(0, 6).map((pos) => (
                  <tr key={pos.symbol} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenSecurity(pos.symbol)}
                        className="font-semibold text-blue-800 hover:underline font-mono"
                      >
                        {pos.symbol}
                      </button>
                      <span className="text-slate-500 ml-2">{pos.name}</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {formatPct(pos.weight)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                        pos.activeWeight >= 0 ? 'text-blue-700' : 'text-amber-700'
                      }`}
                    >
                      {formatPct(pos.activeWeight, true)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        pos.dayPnlBase >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(pos.dayPnlBase, 'USD', true)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                        pos.unrealizedPnlBase >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(pos.unrealizedPnlBase, 'USD', true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Active Limit Breaches, Alerts & Data Exceptions
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('compliance')}
              className="text-xs font-medium text-blue-800 hover:underline whitespace-nowrap shrink-0"
            >
              Compliance Console
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {openBreaches.map((b) => (
              <div key={b.breachId} className="px-5 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-red-700">
                    BREACH · {b.ruleCode}
                  </span>
                  <span className="font-mono text-slate-500">
                    {b.portfolioId.toUpperCase()} · {b.ruleVersionId}
                  </span>
                </div>
                <p className="text-slate-700">
                  {b.offendingEntity} measured at{' '}
                  <strong className="font-mono tabular-nums">{formatPct(b.measuredValue)}</strong> vs{' '}
                  <span className="font-mono tabular-nums">{formatPct(b.thresholdValue)}</span> limit. Owner: {b.owner}.
                </p>
              </div>
            ))}

            {triggeredAlerts.map((a) => (
              <div key={a.alertId} className="px-5 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-700">
                    ALERT · {a.symbol} ({a.conditionType})
                  </span>
                  <span className="font-mono text-slate-500">{a.thresholdLabel}</span>
                </div>
                <p className="text-slate-700">{a.message}</p>
              </div>
            ))}

            {openExceptions.map((ex) => (
              <div key={ex.exceptionId} className="px-5 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    DATA EXCEPTION · {ex.ruleType}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('governance')}
                    className="text-blue-800 hover:underline font-medium"
                  >
                    Remediate
                  </button>
                </div>
                <p className="text-slate-600">{ex.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
