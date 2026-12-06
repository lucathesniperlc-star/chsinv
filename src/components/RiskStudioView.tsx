import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  Layers,
  Play,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BatchScenarioRunResult,
  OptimizationConstraints,
  OptimizationResult,
  ScenarioRunResult,
  StressScenario,
  WhatIfTrade,
} from '../domain/types';
import { EntitledPortfolioItem, WorkspaceData } from '../types/workspace';
import { formatCurrency, formatPct, formatSignedCurrency } from '../utils/formatters';
import { FactorRiskBarChart } from './Charts';

interface RiskStudioViewProps {
  data: WorkspaceData;
  selectedPortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  onRunScenario: (payload: {
    portfolioId: string;
    scenarioVersionId: string;
    customShocks?: {
      equityPct: number;
      ratesBps: number;
      techGrowthPct: number;
      creditSpreadBps?: number;
      physicalRiskPct?: number;
      usdFxPct: number;
      volatilityPts?: number;
      inflationBps?: number;
      liquidityHaircutPct?: number;
    };
    includeProposedProposal: boolean;
  }) => Promise<{
    currentResult: ScenarioRunResult;
    historicalResult: ScenarioRunResult;
    proposedResult: ScenarioRunResult | null;
  }>;
  onRunBatchScenario?: (payload: {
    scenarioVersionId: string;
    customShocks?: {
      equityPct: number;
      ratesBps: number;
      techGrowthPct: number;
      creditSpreadBps?: number;
      physicalRiskPct?: number;
      usdFxPct: number;
      volatilityPts?: number;
      inflationBps?: number;
      liquidityHaircutPct?: number;
    };
  }) => Promise<{
    batchResult: BatchScenarioRunResult;
    skippedRestrictedIds: string[];
  }>;
  onSaveScenario?: (payload: {
    name: string;
    description?: string;
    shocks: StressScenario['shocks'];
  }) => Promise<StressScenario>;
  onOptimizePortfolio: (payload: {
    portfolioId: string;
    constraints: OptimizationConstraints;
  }) => Promise<OptimizationResult>;
  onSendOptimizedTradesToWhatIf: (portfolioId: string, trades: WhatIfTrade[]) => void;
}

export const RiskStudioView: React.FC<RiskStudioViewProps> = ({
  data,
  selectedPortfolioId,
  onSelectPortfolio,
  onRunScenario,
  onRunBatchScenario,
  onSaveScenario,
  onOptimizePortfolio,
  onSendOptimizedTradesToWhatIf,
}) => {
  const entitledPortfolios = data.portfolioCatalog.filter(
    (p): p is EntitledPortfolioItem => p.entitled
  );
  const current =
    entitledPortfolios.find((p) => p.portfolio.portfolioId === selectedPortfolioId) ??
    entitledPortfolios[0];

  const [selectedScenarioId, setSelectedScenarioId] = useState(
    data.scenarios[0]?.scenarioVersionId ?? 'scv_rates_200'
  );
  const [includeProposed, setIncludeProposed] = useState(true);
  const [customEquity, setCustomEquity] = useState(-10);
  const [customRates, setCustomRates] = useState(150);
  const [customTech, setCustomTech] = useState(-15);
  const [customCreditBps, setCustomCreditBps] = useState(110);
  const [customFxPct, setCustomFxPct] = useState(2.5);
  const [customVolPts, setCustomVolPts] = useState(12);
  const [customInflationBps, setCustomInflationBps] = useState(80);
  const [customLiquidityPct, setCustomLiquidityPct] = useState(1.2);
  const [customPhysicalPct, setCustomPhysicalPct] = useState(-5);
  const [scenarioOutput, setScenarioOutput] = useState<{
    currentResult: ScenarioRunResult;
    historicalResult: ScenarioRunResult;
    proposedResult: ScenarioRunResult | null;
  } | null>(null);
  const [batchOutput, setBatchOutput] = useState<{
    batchResult: BatchScenarioRunResult;
    skippedRestrictedIds: string[];
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);

  // Constrained Optimizer state (FR-410)
  const [maxTePct, setMaxTePct] = useState(5.5);
  const [maxIssuerPct, setMaxIssuerPct] = useState(14.0);
  const [maxSectorPct, setMaxSectorPct] = useState(35.0);
  const [maxTurnoverPct, setMaxTurnoverPct] = useState(20.0);
  const [minCashPct, setMinCashPct] = useState(2.0);
  const [excludeRestricted, setExcludeRestricted] = useState(true);
  const [optResult, setOptResult] = useState<OptimizationResult | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [customScenarioName, setCustomScenarioName] = useState('');
  const [customScenarioDesc, setCustomScenarioDesc] = useState('');
  const [savingScenario, setSavingScenario] = useState(false);
  const [riskFeedback, setRiskFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!current) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
        No entitled portfolios available for risk analysis.
      </div>
    );
  }

  const activeProposal = data.proposals.find(
    (p) => p.portfolioId === current.portfolio.portfolioId
  );

  const buildCustomShocks = () =>
    selectedScenarioId === 'scv_custom'
      ? {
          equityPct: customEquity / 100,
          ratesBps: customRates,
          techGrowthPct: customTech / 100,
          creditSpreadBps: customCreditBps,
          physicalRiskPct: customPhysicalPct / 100,
          usdFxPct: customFxPct / 100,
          volatilityPts: customVolPts,
          inflationBps: customInflationBps,
          liquidityHaircutPct: customLiquidityPct / 100,
        }
      : undefined;

  const handleRun = async () => {
    setRunning(true);
    setRiskFeedback(null);
    try {
      const res = await onRunScenario({
        portfolioId: current.portfolio.portfolioId,
        scenarioVersionId: selectedScenarioId,
        customShocks: buildCustomShocks(),
        includeProposedProposal: includeProposed && Boolean(activeProposal),
      });
      setScenarioOutput(res);
    } catch (err) {
      setRiskFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Stress scenario run failed.',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleRunBatch = async () => {
    if (!onRunBatchScenario) return;
    setBatchRunning(true);
    setRiskFeedback(null);
    try {
      const res = await onRunBatchScenario({
        scenarioVersionId: selectedScenarioId,
        customShocks: buildCustomShocks(),
      });
      setBatchOutput(res);
    } catch (err) {
      setRiskFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Batch stress scenario failed.',
      });
    } finally {
      setBatchRunning(false);
    }
  };

  const handleSaveCustomScenario = async () => {
    if (!onSaveScenario || !customScenarioName.trim()) return;
    setSavingScenario(true);
    setRiskFeedback(null);
    try {
      const saved = await onSaveScenario({
        name: customScenarioName.trim(),
        description:
          customScenarioDesc.trim() ||
          `Custom shock preset (EQ ${customEquity}%, Rates ${customRates > 0 ? `+${customRates}` : customRates}bps, Tech ${customTech}%).`,
        shocks: {
          equityPct: customEquity / 100,
          ratesBps: customRates,
          techGrowthPct: customTech / 100,
          creditSpreadBps: customCreditBps,
          physicalRiskPct: customPhysicalPct / 100,
          usdFxPct: customFxPct / 100,
          volatilityPts: customVolPts,
          inflationBps: customInflationBps,
          liquidityHaircutPct: customLiquidityPct / 100,
        },
      });
      setSelectedScenarioId(saved.scenarioVersionId);
      setCustomScenarioName('');
      setCustomScenarioDesc('');
      setRiskFeedback({
        type: 'ok',
        text: `Published immutable scenario "${saved.name}" (${saved.scenarioVersionId}).`,
      });
    } catch (err) {
      setRiskFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save custom scenario.',
      });
    } finally {
      setSavingScenario(false);
    }
  };

  const handleRunOptimization = async () => {
    setOptimizing(true);
    setRiskFeedback(null);
    try {
      const res = await onOptimizePortfolio({
        portfolioId: current.portfolio.portfolioId,
        constraints: {
          maxTrackingError: maxTePct / 100,
          maxSingleIssuerWeight: maxIssuerPct / 100,
          maxSectorWeight: maxSectorPct / 100,
          maxTurnover: maxTurnoverPct / 100,
          minCashWeight: minCashPct / 100,
          excludeRestricted,
        },
      });
      setOptResult(res);
    } catch (err) {
      setRiskFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Constrained optimizer blocked or failed.',
      });
    } finally {
      setOptimizing(false);
    }
  };

  return (
    <div className="space-y-6">
      {data.marketDataOutage.degraded && (
        <div
          role="alert"
          className="px-4 py-3 text-xs rounded-md border bg-amber-50 border-amber-300 text-amber-950 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              Market-Data Feed Degraded ({Object.values(data.quotes).filter((q) => q.qualityStatus === 'STALE').length} Stale Quotes)
            </div>
            <p className="mt-0.5">{data.marketDataOutage.bannerMessage}</p>
          </div>
        </div>
      )}

      {riskFeedback && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs rounded-md border ${
            riskFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {riskFeedback.text}
        </div>
      )}
      {/* Header & Model Provenance */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-4">
          <div>
            <label htmlFor="risk-pf-select" className="block text-[11px] font-medium text-slate-500">
              Risk Mandate Scope
            </label>
            <select
              id="risk-pf-select"
              value={current.portfolio.portfolioId}
              onChange={(e) => {
                onSelectPortfolio(e.target.value);
                setScenarioOutput(null);
                setOptResult(null);
              }}
              className="mt-1 px-3 py-1.5 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-md"
            >
              {entitledPortfolios.map((item) => (
                <option key={item.portfolio.portfolioId} value={item.portfolio.portfolioId}>
                  {item.portfolio.name} ({item.portfolio.portfolioId.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs text-slate-500 pt-3 font-mono">
            Model {current.risk.modelVersionId} · Dataset {current.risk.datasetVersion} · Reproducible:{' '}
            <strong className="text-emerald-700">TRUE</strong>
          </div>
        </div>
      </div>

      {/* Risk KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Ex-Ante Volatility</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatPct(current.risk.portfolioVolatility)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Portfolio Beta</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {current.risk.portfolioBeta.toFixed(2)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Tracking Error</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatPct(current.risk.trackingError)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">99% 20D VaR</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-red-700 mt-0.5">
            {formatCurrency(current.risk.var99_20d, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Expected Shortfall</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-red-700 mt-0.5">
            {formatCurrency(current.risk.expectedShortfall99, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Max Drawdown (1Y)</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-red-700 mt-0.5">
            {formatPct(current.risk.maxDrawdown1Y)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Top-5 Weight</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatPct(current.risk.top5Weight)}
          </div>
        </div>
      </div>

      {/* Factor Exposures + Liquidity Buckets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Systematic Factor Exposures & Risk Contribution
              </h2>
              <p className="text-xs text-slate-500">
                Factor sensitivity (beta units) and percentage share of total portfolio variance
              </p>
            </div>
          </div>
          <FactorRiskBarChart factors={current.risk.factorExposures} />
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Liquidity Horizon Buckets</h2>
            <p className="text-xs text-slate-500">
              Days-to-liquidate assuming 15% ADV participation ceiling
            </p>
          </div>
          <div className="space-y-3">
            {current.risk.liquidityBuckets.map((b) => (
              <div key={b.bucket} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{b.bucket}</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {formatPct(b.weight)} · {formatCurrency(b.marketValue, 'USD', true)}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-blue-800"
                    style={{ width: `${Math.min(100, b.weight * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
            <div className="font-semibold text-slate-700 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> Model Registry Assumptions ({current.risk.modelVersionId})
            </div>
            {current.risk.assumptions.map((a, idx) => (
              <div key={idx}>· {a}</div>
            ))}
          </div>
        </div>
      </div>

      {/* Position-Level Liquidity Schedule */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Position-Level Liquidity Schedule (15% ADV Ceiling)
          </h2>
          <span className="text-[11px] font-mono text-slate-500">
            HHI Concentration: {current.risk.hhiConcentration.toFixed(4)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                <th className="py-2 px-4">Ticker</th>
                <th className="py-2 px-4 text-right">Shares Held</th>
                <th className="py-2 px-4 text-right">Daily ADV (Shares)</th>
                <th className="py-2 px-4 text-right">% of ADV</th>
                <th className="py-2 px-4 text-right">Days to Liquidate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {current.risk.positionLiquidity.map((pl) => (
                <tr key={pl.symbol} className="hover:bg-slate-50">
                  <td className="py-2 px-4 font-semibold text-blue-800">{pl.symbol}</td>
                  <td className="py-2 px-4 text-right text-slate-800">{pl.quantity.toLocaleString()}</td>
                  <td className="py-2 px-4 text-right text-slate-500">{pl.advShares.toLocaleString()}</td>
                  <td className="py-2 px-4 text-right text-slate-700">{(pl.pctAdv * 100).toFixed(2)}%</td>
                  <td className="py-2 px-4 text-right font-semibold text-slate-900">{pl.daysToLiquidate.toFixed(2)}d</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Stress Scenario Runner */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Reproducible Stress Scenario Engine (Current vs Proposed What-If)
            </h2>
            <p className="text-xs text-slate-500">
              Full factor-sensitivity revaluation across equity beta, tech growth, USD rates, and FX
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {activeProposal && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={includeProposed}
                  onChange={(e) => setIncludeProposed(e.target.checked)}
                />
                Compare vs What-If ({activeProposal.proposalId})
              </label>
            )}
            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" /> Run Stress Scenario
            </button>
            {onRunBatchScenario && (
              <button
                type="button"
                disabled={batchRunning}
                onClick={handleRunBatch}
                className="px-3.5 py-2 text-xs font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5" /> {batchRunning ? 'Running Batch...' : 'Run Batch Across Entitled Mandates'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {data.scenarios.map((s) => (
            <button
              key={s.scenarioVersionId}
              type="button"
              onClick={() => setSelectedScenarioId(s.scenarioVersionId)}
              className={`text-left p-3 rounded border text-xs transition-colors ${
                selectedScenarioId === s.scenarioVersionId
                  ? 'border-blue-700 bg-blue-50/50'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="font-mono text-[10px] text-slate-500">
                {s.type} · {s.scenarioVersionId}
              </div>
              <div className="font-semibold text-slate-900 mt-1">{s.name}</div>
              <div className="text-[11px] text-slate-600 mt-1">{s.description}</div>
              {s.climateProvider && (
                <div className="text-[10px] font-mono text-emerald-800 mt-1.5">
                  Provider: {s.climateProvider}
                </div>
              )}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedScenarioId('scv_custom')}
            className={`text-left p-3 rounded border text-xs transition-colors ${
              selectedScenarioId === 'scv_custom'
                ? 'border-blue-700 bg-blue-50/50'
                : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="font-mono text-[10px] text-slate-500">CUSTOM · scv_custom</div>
            <div className="font-semibold text-slate-900 mt-1">Custom Factor Shocks</div>
            <div className="text-[11px] text-slate-600 mt-1">
              Parameterize 8 factor shocks: equity, rates, tech, credit, FX, vol, inflation, and liquidity.
            </div>
          </button>
        </div>

        {selectedScenarioId === 'scv_custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-slate-50 border border-slate-200 rounded p-4 text-xs">
            <div>
              <label htmlFor="shock-eq" className="block font-medium text-slate-700 mb-1">
                Market Equity Shock: {customEquity}%
              </label>
              <input
                id="shock-eq"
                type="range"
                min={-35}
                max={20}
                value={customEquity}
                onChange={(e) => setCustomEquity(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-rates" className="block font-medium text-slate-700 mb-1">
                USD Rates Shock: {customRates > 0 ? `+${customRates}` : customRates} bps
              </label>
              <input
                id="shock-rates"
                type="range"
                min={-200}
                max={300}
                step={25}
                value={customRates}
                onChange={(e) => setCustomRates(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-tech" className="block font-medium text-slate-700 mb-1">
                Tech Growth Factor: {customTech}%
              </label>
              <input
                id="shock-tech"
                type="range"
                min={-35}
                max={25}
                value={customTech}
                onChange={(e) => setCustomTech(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-credit" className="block font-medium text-slate-700 mb-1">
                Credit Spread Widening: +{customCreditBps} bps
              </label>
              <input
                id="shock-credit"
                type="range"
                min={-50}
                max={350}
                step={10}
                value={customCreditBps}
                onChange={(e) => setCustomCreditBps(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-fx" className="block font-medium text-slate-700 mb-1">
                USD FX Appreciation: {customFxPct > 0 ? `+${customFxPct}` : customFxPct}%
              </label>
              <input
                id="shock-fx"
                type="range"
                min={-10}
                max={12}
                step={0.5}
                value={customFxPct}
                onChange={(e) => setCustomFxPct(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-vol" className="block font-medium text-slate-700 mb-1">
                Volatility Spike: +{customVolPts} VIX pts
              </label>
              <input
                id="shock-vol"
                type="range"
                min={0}
                max={40}
                step={2}
                value={customVolPts}
                onChange={(e) => setCustomVolPts(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-inflation" className="block font-medium text-slate-700 mb-1">
                Inflation Shock: +{customInflationBps} bps
              </label>
              <input
                id="shock-inflation"
                type="range"
                min={-100}
                max={250}
                step={10}
                value={customInflationBps}
                onChange={(e) => setCustomInflationBps(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-liq" className="block font-medium text-slate-700 mb-1">
                Liquidity Haircut: {customLiquidityPct.toFixed(1)}%
              </label>
              <input
                id="shock-liq"
                type="range"
                min={0}
                max={5}
                step={0.2}
                value={customLiquidityPct}
                onChange={(e) => setCustomLiquidityPct(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="shock-physical" className="block font-medium text-slate-700 mb-1">
                Climate Physical Hazard: {customPhysicalPct}%
              </label>
              <input
                id="shock-physical"
                type="range"
                min={-15}
                max={0}
                step={0.5}
                value={customPhysicalPct}
                onChange={(e) => setCustomPhysicalPct(Number(e.target.value))}
                className="w-full"
              />
            </div>

            {onSaveScenario && (
              <div className="col-span-full pt-3 mt-1 border-t border-slate-200 flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-44">
                  <label htmlFor="custom-scen-name" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Scenario Version Name (FR-403)
                  </label>
                  <input
                    id="custom-scen-name"
                    type="text"
                    value={customScenarioName}
                    onChange={(e) => setCustomScenarioName(e.target.value)}
                    placeholder="e.g. Stagflation + Credit Crunch Q1"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  />
                </div>
                <div className="flex-1 min-w-52">
                  <label htmlFor="custom-scen-desc" className="block text-[11px] font-medium text-slate-600 mb-1">
                    Methodology / Notes (Optional)
                  </label>
                  <input
                    id="custom-scen-desc"
                    type="text"
                    value={customScenarioDesc}
                    onChange={(e) => setCustomScenarioDesc(e.target.value)}
                    placeholder="Rationale or IC review reference..."
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingScenario || !customScenarioName.trim()}
                  onClick={handleSaveCustomScenario}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  {savingScenario ? 'Saving...' : 'Save Custom Scenario'}
                </button>
              </div>
            )}
          </div>
        )}

        {scenarioOutput && (
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="border border-slate-200 rounded p-4 bg-slate-50/50 space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Current Book · {scenarioOutput.currentResult.scenarioName}
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span
                    className={`text-lg font-semibold ${
                      scenarioOutput.currentResult.stressPnl >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {formatSignedCurrency(scenarioOutput.currentResult.stressPnl, 'USD', true)} (
                    {formatPct(scenarioOutput.currentResult.stressPnlPct, true)})
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-600">
                  Post-Shock NAV: {formatCurrency(scenarioOutput.currentResult.postShockNav, 'USD', true)}
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Result ID: {scenarioOutput.currentResult.riskResultId}
                </div>
              </div>

              <div className="border border-slate-200 rounded p-4 bg-white space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  Historical Baseline (-90D)
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <span
                    className={`text-lg font-semibold ${
                      scenarioOutput.historicalResult.stressPnl >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {formatSignedCurrency(scenarioOutput.historicalResult.stressPnl, 'USD', true)} (
                    {formatPct(scenarioOutput.historicalResult.stressPnlPct, true)})
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-600">
                  Post-Shock NAV: {formatCurrency(scenarioOutput.historicalResult.postShockNav, 'USD', true)}
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  As-Of 2026-09-04 · Delta vs Current:{' '}
                  {formatSignedCurrency(
                    scenarioOutput.currentResult.stressPnl -
                      scenarioOutput.historicalResult.stressPnl,
                    'USD',
                    true
                  )}
                </div>
              </div>

              {scenarioOutput.proposedResult && (
                <div className="border border-blue-200 rounded p-4 bg-blue-50/30 space-y-2">
                  <div className="text-xs font-semibold text-blue-900">
                    Proposed What-If Book
                  </div>
                  <div className="flex items-baseline justify-between font-mono tabular-nums">
                    <span
                      className={`text-lg font-semibold ${
                        scenarioOutput.proposedResult.stressPnl >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(scenarioOutput.proposedResult.stressPnl, 'USD', true)} (
                      {formatPct(scenarioOutput.proposedResult.stressPnlPct, true)})
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Post-Shock NAV: {formatCurrency(scenarioOutput.proposedResult.postShockNav, 'USD', true)}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    Delta vs Current:{' '}
                    {formatSignedCurrency(
                      scenarioOutput.proposedResult.stressPnl -
                        scenarioOutput.currentResult.stressPnl,
                      'USD',
                      true
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-800 mb-2">
                Top Security Shock Contributors (Current Book)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                {scenarioOutput.currentResult.topContributors.map((c) => (
                  <div key={c.symbol} className="border border-slate-200 rounded p-2.5">
                    <div className="font-mono font-semibold text-slate-900">{c.symbol}</div>
                    <div className="text-[10px] text-slate-500 truncate">{c.sector}</div>
                    <div
                      className={`font-mono tabular-nums font-medium mt-1 ${
                        c.contribution >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(c.contribution, 'USD', true)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-[11px] text-slate-600 space-y-0.5">
              <div className="font-semibold text-slate-800">Scenario Provenance & Assumptions</div>
              {scenarioOutput.currentResult.assumptions.map((a, idx) => (
                <div key={idx}>· {a}</div>
              ))}
            </div>
          </div>
        )}

        {batchOutput && (
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Batch Multi-Portfolio Stress Impact · {batchOutput.batchResult.scenarioName}
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  Run {batchOutput.batchResult.batchRunId} · Model {batchOutput.batchResult.modelVersionId} ·{' '}
                  {batchOutput.batchResult.portfolioCount} entitled portfolio(s) evaluated
                  {batchOutput.skippedRestrictedIds.length > 0
                    ? ` · ${batchOutput.skippedRestrictedIds.length} restricted mandate excluded by ABAC (${batchOutput.skippedRestrictedIds.map((id) => id.toUpperCase()).join(', ')})`
                    : ''}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">Aggregate Pre-Shock AUM</div>
                <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatCurrency(batchOutput.batchResult.totalPreShockNav, 'USD', true)}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">Aggregate Stress P&L</div>
                <div
                  className={`text-base font-semibold font-mono tabular-nums mt-0.5 ${
                    batchOutput.batchResult.totalStressPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatSignedCurrency(batchOutput.batchResult.totalStressPnl, 'USD', true)} (
                  {formatPct(batchOutput.batchResult.aggregateStressPnlPct, true)})
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded p-3">
                <div className="text-[11px] text-slate-500">Aggregate Post-Shock AUM</div>
                <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatCurrency(batchOutput.batchResult.totalPostShockNav, 'USD', true)}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2 px-3">Mandate</th>
                    <th className="py-2 px-3">CCY</th>
                    <th className="py-2 px-3 text-right">Pre-Shock NAV</th>
                    <th className="py-2 px-3 text-right">Stress P&L ($)</th>
                    <th className="py-2 px-3 text-right">Stress P&L (%)</th>
                    <th className="py-2 px-3 text-right">Post-Shock NAV</th>
                    <th className="py-2 px-3 text-right">Worst Contributor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {batchOutput.batchResult.results.map((row) => (
                    <tr key={row.portfolioId} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-sans">
                        <button
                          type="button"
                          onClick={() => onSelectPortfolio(row.portfolioId)}
                          className="font-semibold text-blue-800 hover:underline text-left"
                        >
                          {row.portfolioName}
                        </button>
                        <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                          {row.portfolioId.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600">{row.baseCurrency}</td>
                      <td className="py-2 px-3 text-right text-slate-800">
                        {formatCurrency(row.preShockNav, 'USD', true)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-semibold ${
                          row.stressPnl >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatSignedCurrency(row.stressPnl, 'USD', true)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right ${
                          row.stressPnlPct >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatPct(row.stressPnlPct, true)}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-900">
                        {formatCurrency(row.postShockNav, 'USD', true)}
                      </td>
                      <td className="py-2 px-3 text-right text-red-700">
                        {row.worstPositionSymbol} ({formatSignedCurrency(row.worstPositionPnl, 'USD', true)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Constrained Portfolio Rebalance Optimizer (FR-410) */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-4 h-4 text-blue-800" />
              Constrained Portfolio Optimizer (opt_qp_v2.1 · Mandate & Risk Budget Solver)
            </h2>
            <p className="text-xs text-slate-500">
              Solves tracking-error minimizing rebalance trades subject to sector, single-issuer, turnover, cash buffer, and restricted-list constraints.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={excludeRestricted}
                onChange={(e) => setExcludeRestricted(e.target.checked)}
              />
              Exclude Restricted Securities
            </label>
            <button
              type="button"
              disabled={optimizing}
              onClick={handleRunOptimization}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" /> Run Constrained Optimizer
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div>
            <label htmlFor="opt-te" className="block text-[11px] font-medium text-slate-500 mb-1">
              Max Tracking Error (%)
            </label>
            <input
              id="opt-te"
              type="number"
              step="0.5"
              min="1"
              max="20"
              value={maxTePct}
              onChange={(e) => setMaxTePct(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
            />
          </div>
          <div>
            <label htmlFor="opt-issuer" className="block text-[11px] font-medium text-slate-500 mb-1">
              Max Single Issuer (%)
            </label>
            <input
              id="opt-issuer"
              type="number"
              step="1"
              min="5"
              max="45"
              value={maxIssuerPct}
              onChange={(e) => setMaxIssuerPct(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
            />
          </div>
          <div>
            <label htmlFor="opt-sector" className="block text-[11px] font-medium text-slate-500 mb-1">
              Max GICS Sector (%)
            </label>
            <input
              id="opt-sector"
              type="number"
              step="1"
              min="15"
              max="80"
              value={maxSectorPct}
              onChange={(e) => setMaxSectorPct(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
            />
          </div>
          <div>
            <label htmlFor="opt-turnover" className="block text-[11px] font-medium text-slate-500 mb-1">
              Max 1-Way Turnover (%)
            </label>
            <input
              id="opt-turnover"
              type="number"
              step="1"
              min="2"
              max="60"
              value={maxTurnoverPct}
              onChange={(e) => setMaxTurnoverPct(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
            />
          </div>
          <div>
            <label htmlFor="opt-cash" className="block text-[11px] font-medium text-slate-500 mb-1">
              Min Cash Buffer (%)
            </label>
            <input
              id="opt-cash"
              type="number"
              step="0.5"
              min="1"
              max="25"
              value={minCashPct}
              onChange={(e) => setMinCashPct(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded bg-white"
            />
          </div>
        </div>

        {optResult && (
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-6 border border-slate-200 rounded overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    Current vs Optimized Mandate Profile
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      optResult.feasible ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {optResult.feasible ? 'FEASIBLE SOLUTION' : 'BOUND BY TURNOVER'}
                  </span>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-2 px-3">Constraint / Metric</th>
                      <th className="py-2 px-3 text-right">Current</th>
                      <th className="py-2 px-3 text-right">Optimized</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-700">Top Sector Weight</td>
                      <td className="py-2 px-3 text-right">{formatPct(optResult.currentMetrics.topSectorWeight)}</td>
                      <td className="py-2 px-3 text-right font-semibold text-blue-800">
                        {formatPct(optResult.optimizedMetrics.topSectorWeight)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-700">Max Single Issuer Weight</td>
                      <td className="py-2 px-3 text-right">{formatPct(optResult.currentMetrics.maxIssuerWeight)}</td>
                      <td className="py-2 px-3 text-right font-semibold text-blue-800">
                        {formatPct(optResult.optimizedMetrics.maxIssuerWeight)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-700">Tracking Error (Ann.)</td>
                      <td className="py-2 px-3 text-right">{formatPct(optResult.currentMetrics.trackingError)}</td>
                      <td className="py-2 px-3 text-right font-semibold text-blue-800">
                        {formatPct(optResult.optimizedMetrics.trackingError)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-700">Cash Buffer Weight</td>
                      <td className="py-2 px-3 text-right">{formatPct(optResult.currentMetrics.cashWeight)}</td>
                      <td className="py-2 px-3 text-right font-semibold text-blue-800">
                        {formatPct(optResult.optimizedMetrics.cashWeight)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-slate-700">1-Way Turnover / Est. Cost</td>
                      <td className="py-2 px-3 text-right">0.00%</td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-900">
                        {formatPct(optResult.optimizedMetrics.oneWayTurnover)} (~{optResult.optimizedMetrics.estimatedCostBps} bps)
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-6 border border-slate-200 rounded p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Proposed Optimal Trade Legs ({optResult.trades.length})
                  </div>
                  {optResult.trades.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendOptimizedTradesToWhatIf(current.portfolio.portfolioId, optResult.trades)
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      Send Optimized Basket to What-If <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded max-h-44 overflow-y-auto">
                  {optResult.trades.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500">
                      No trades required — current portfolio is inside all constraint bounds.
                    </div>
                  ) : (
                    optResult.trades.map((tr) => (
                      <div key={tr.tradeId} className="px-3 py-2 flex items-center justify-between text-xs font-mono">
                        <span>
                          <strong className={tr.side === 'BUY' ? 'text-emerald-700' : 'text-red-700'}>
                            {tr.side}
                          </strong>{' '}
                          {tr.quantity.toLocaleString()} {tr.symbol}
                        </span>
                        <span className="text-slate-600">@ {formatCurrency(tr.limitPrice)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1 text-[11px] text-slate-600">
                  {optResult.rationale.map((line, i) => (
                    <div key={i}>· {line}</div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
