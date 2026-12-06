import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { FileSpreadsheet, FileText, Layers, Upload } from 'lucide-react';
import {
  computeExposure,
  computeLotReconciliation,
  computePortfolioSnapshot,
  validateHoldingsImportCsv,
} from '../domain/portfolioEngine';
import { computeAttribution, computePreTradeTca, computeRiskMetrics } from '../domain/riskEngine';
import {
  AttributionLevel,
  CommitteePackSummary,
  ExecutionAlgo,
  ExposureGroup,
  MarketQuote,
  OmsDispatchReceipt,
  RebalanceProposal,
  ScheduledReport,
  WhatIfTrade,
} from '../domain/types';
import { EntitledPortfolioItem, WorkspaceData } from '../types/workspace';
import {
  formatCurrency,
  formatDateTime,
  formatPct,
  formatSignedCurrency,
  triggerTextDownload,
} from '../utils/formatters';
import { AttributionChart, ExposureBarChart } from './Charts';
import { CommitteePackModal, CommitteePackParams } from './CommitteePackModal';

export type PortfolioSubTab =
  | 'holdings'
  | 'exposure'
  | 'attribution'
  | 'transactions'
  | 'whatif'
  | 'import';

interface PortfoliosViewProps {
  data: WorkspaceData;
  selectedPortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  onOpenSecurity: (symbol: string) => void;
  activeSubTab?: PortfolioSubTab;
  onChangeSubTab?: (tab: PortfolioSubTab) => void;
  externalWhatIfTrades?: { portfolioId: string; trades: WhatIfTrade[]; nonce: number } | null;
  onSubmitProposal: (portfolioId: string, trades: WhatIfTrade[]) => Promise<void>;
  onTransitionProposal: (
    proposalId: string,
    actionType: string,
    rationale?: string,
    revisedTrades?: WhatIfTrade[]
  ) => Promise<void>;
  onImportCsv: (
    portfolioId: string,
    csvText: string
  ) => Promise<{ appliedCount: number; quarantinedCount: number; datasetVersion: string }>;
  onExportPortfolio: (
    portfolioId: string,
    format: 'CSV' | 'EXCEL' | 'JSON'
  ) => Promise<{
    filename: string;
    mimeType?: string;
    content: string;
  }>;
  onGenerateCommitteePack: (
    portfolioId: string,
    params?: CommitteePackParams
  ) => Promise<CommitteePackSummary>;
  onScheduleReport: (payload: {
    name: string;
    portfolioId: string;
    cadence: ScheduledReport['cadence'];
    format: ScheduledReport['format'];
    recipients: string;
  }) => Promise<void>;
  onDispatchOms: (payload: {
    proposalId: string;
    omsChannel: OmsDispatchReceipt['omsChannel'];
    broker: string;
    algo: ExecutionAlgo;
  }) => Promise<OmsDispatchReceipt>;
}

export const PortfoliosView: React.FC<PortfoliosViewProps> = ({
  data,
  selectedPortfolioId,
  onSelectPortfolio,
  onOpenSecurity,
  activeSubTab,
  onChangeSubTab,
  externalWhatIfTrades,
  onSubmitProposal,
  onTransitionProposal,
  onImportCsv,
  onExportPortfolio,
  onGenerateCommitteePack,
  onScheduleReport,
  onDispatchOms,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<PortfolioSubTab>('holdings');
  const subTab = activeSubTab ?? internalSubTab;
  const setSubTab = (tab: PortfolioSubTab) => {
    setInternalSubTab(tab);
    onChangeSubTab?.(tab);
  };

  const [returnPeriod, setReturnPeriod] = useState<'1D' | 'MTD' | 'QTD' | 'YTD' | 'ITD' | 'CUSTOM'>('YTD');
  const [customStartDate, setCustomStartDate] = useState('2026-06-01');
  const [customEndDate, setCustomEndDate] = useState('2026-12-04');
  const [asOfOverride, setAsOfOverride] = useState<'2026-12-04' | '2026-11-30' | '2026-09-30'>('2026-12-04');
  const [holdingsSearch, setHoldingsSearch] = useState('');
  const [exposureDim, setExposureDim] = useState<ExposureGroup['dimension']>('sector');
  const [etfLookThrough, setEtfLookThrough] = useState(false);
  const [attrLevel, setAttrLevel] = useState<AttributionLevel>('sector');
  const [committeePack, setCommitteePack] = useState<CommitteePackSummary | null>(null);

  // What-If trade builder state
  const [draftTrades, setDraftTrades] = useState<WhatIfTrade[]>([
    {
      tradeId: 'draft_1',
      instrumentId: 'ins_nvda',
      symbol: 'NVDA',
      side: 'BUY',
      quantity: 12000,
      limitPrice: 146.8,
    },
  ]);

  useEffect(() => {
    if (externalWhatIfTrades && externalWhatIfTrades.portfolioId === selectedPortfolioId) {
      setDraftTrades(externalWhatIfTrades.trades);
      setSubTab('whatif');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalWhatIfTrades?.nonce]);

  const [tradeSymbol, setTradeSymbol] = useState('NVDA');
  const [tradeSide, setTradeSide] = useState<'BUY' | 'SELL'>('BUY');
  const [tradeQty, setTradeQty] = useState('10000');
  const [exceptionRationale, setExceptionRationale] = useState('');
  const [workflowMsg, setWorkflowMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Pre-trade TCA & EMS / FIX 4.4 OMS Dispatch state
  const [omsChannel, setOmsChannel] = useState<OmsDispatchReceipt['omsChannel']>('FIX_4_4');
  const [omsBroker, setOmsBroker] = useState('Goldman Sachs Electronic (GSET)');
  const [omsAlgo, setOmsAlgo] = useState<ExecutionAlgo>('VWAP');

  // CSV Import state
  const [csvText, setCsvText] = useState(
    'symbol,quantity,costBasisLocal\nAAPL,1500,355000\nBAD_TICKER,200,10000\nMSFT,-50,20000'
  );
  const [csvResult, setCsvResult] = useState<string | null>(null);

  const entitledPortfolios = data.portfolioCatalog.filter(
    (p): p is EntitledPortfolioItem => p.entitled
  );
  const current =
    entitledPortfolios.find((p) => p.portfolio.portfolioId === selectedPortfolioId) ??
    entitledPortfolios[0];

  const effectiveQuotes = useMemo(() => {
    if (asOfOverride === '2026-12-04') return data.quotes;
    const scale = asOfOverride === '2026-11-30' ? 0.988 : 0.935;
    const scaled: Record<string, MarketQuote> = {};
    for (const [sym, q] of Object.entries(data.quotes)) {
      scaled[sym] = {
        ...q,
        price: Number((q.price * scale).toFixed(2)),
      };
    }
    return scaled;
  }, [asOfOverride, data.quotes]);

  const displaySnapshot = useMemo(() => {
    if (!current) return null;
    if (asOfOverride === '2026-12-04') return current.snapshot;
    const snap = computePortfolioSnapshot(
      current.portfolio,
      data.instruments,
      effectiveQuotes,
      data.fxRates,
      [],
      data.transactions
    );
    return { ...snap, asOfDate: asOfOverride };
  }, [current, asOfOverride, data.instruments, effectiveQuotes, data.fxRates, data.transactions]);

  const displayRisk = useMemo(() => {
    if (!current || !displaySnapshot) return null;
    if (asOfOverride === '2026-12-04') return current.risk;
    return computeRiskMetrics(displaySnapshot, data.instruments);
  }, [current, displaySnapshot, asOfOverride, data.instruments]);

  const exposureGroups = useMemo(() => {
    if (!current || !displaySnapshot) return [];
    return computeExposure(
      displaySnapshot,
      current.portfolio,
      exposureDim,
      data.instruments,
      etfLookThrough
    );
  }, [current, displaySnapshot, exposureDim, data.instruments, etfLookThrough]);

  const attribution = useMemo(() => {
    if (!current || !displaySnapshot) return null;
    return computeAttribution(displaySnapshot, current.portfolio, attrLevel);
  }, [current, displaySnapshot, attrLevel]);

  const projectedSnapshot = useMemo(() => {
    if (!current) return null;
    return computePortfolioSnapshot(
      current.portfolio,
      data.instruments,
      effectiveQuotes,
      data.fxRates,
      draftTrades,
      data.transactions
    );
  }, [current, data.instruments, effectiveQuotes, data.fxRates, draftTrades, data.transactions]);

  const projectedRisk = useMemo(() => {
    if (!projectedSnapshot) return null;
    return computeRiskMetrics(projectedSnapshot, data.instruments);
  }, [projectedSnapshot, data.instruments]);

  const projectedExposure = useMemo(() => {
    if (!projectedSnapshot || !current) return [];
    return computeExposure(projectedSnapshot, current.portfolio, 'sector', data.instruments, false);
  }, [projectedSnapshot, current, data.instruments]);

  const csvPreview = useMemo(
    () => validateHoldingsImportCsv(csvText, data.instruments),
    [csvText, data.instruments]
  );

  const lotReconciliation = useMemo(() => {
    if (!displaySnapshot) return [];
    return computeLotReconciliation(displaySnapshot, data.taxLots);
  }, [displaySnapshot, data.taxLots]);

  if (!current || !displaySnapshot || !displayRisk) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center">
        <Lock className="w-6 h-6 text-slate-400 mx-auto mb-2" />
        <h2 className="text-base font-semibold text-slate-900">No Entitled Portfolios</h2>
        <p className="text-xs text-slate-500 mt-1">
          Your active role does not have read access to any portfolio mandates.
        </p>
      </div>
    );
  }

  const filteredHoldings = displaySnapshot.positions.filter(
    (p) =>
      p.symbol.toLowerCase().includes(holdingsSearch.toLowerCase()) ||
      p.name.toLowerCase().includes(holdingsSearch.toLowerCase()) ||
      p.sector.toLowerCase().includes(holdingsSearch.toLowerCase())
  );

  const portfolioProposals = data.proposals.filter(
    (pr) => pr.portfolioId === current.portfolio.portfolioId
  );
  const activeProposal: RebalanceProposal | undefined = portfolioProposals[0];

  const handleAddTrade = () => {
    const qty = Number(tradeQty);
    const ins = data.instruments.find((i) => i.symbol === tradeSymbol);
    const q = data.quotes[tradeSymbol];
    if (!ins || !q || !Number.isFinite(qty) || qty <= 0) return;
    setDraftTrades((prev) => [
      ...prev,
      {
        tradeId: `tr_${Date.now().toString(36)}`,
        instrumentId: ins.instrumentId,
        symbol: ins.symbol,
        side: tradeSide,
        quantity: qty,
        limitPrice: q.price,
      },
    ]);
  };

  const handleSubmitWhatIf = async () => {
    setBusy(true);
    setWorkflowMsg(null);
    try {
      await onSubmitProposal(current.portfolio.portfolioId, draftTrades);
      setWorkflowMsg({
        type: 'ok',
        text: 'Pre-trade compliance evaluated and What-If proposal recorded.',
      });
    } catch (err) {
      setWorkflowMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to submit proposal.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (
    actionType: string,
    rationale?: string,
    revisedTrades?: WhatIfTrade[]
  ) => {
    if (!activeProposal) return;
    setBusy(true);
    setWorkflowMsg(null);
    try {
      await onTransitionProposal(activeProposal.proposalId, actionType, rationale, revisedTrades);
      setExceptionRationale('');
      setWorkflowMsg({ type: 'ok', text: `Workflow updated via ${actionType}.` });
    } catch (err) {
      setWorkflowMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Workflow action blocked.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (format: 'CSV' | 'EXCEL') => {
    setWorkflowMsg(null);
    try {
      const res = await onExportPortfolio(current.portfolio.portfolioId, format);
      triggerTextDownload(
        res.filename,
        res.content,
        res.mimeType || (format === 'EXCEL' ? 'application/vnd.ms-excel' : 'text/csv')
      );
      setWorkflowMsg({ type: 'ok', text: `Exported watermarked ${format} (${res.filename}).` });
    } catch (err) {
      setWorkflowMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Export denied by entitlement policy.',
      });
    }
  };

  const handleOpenCommitteePack = async (params?: CommitteePackParams) => {
    setWorkflowMsg(null);
    try {
      const pack = await onGenerateCommitteePack(current.portfolio.portfolioId, params);
      setCommitteePack(pack);
      return pack;
    } catch (err) {
      setWorkflowMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Committee Pack blocked by entitlement policy.',
      });
      throw err;
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
        setCsvResult(null);
      }
    };
    reader.readAsText(file);
  };

  const handleCsvSubmit = async () => {
    setBusy(true);
    setCsvResult(null);
    try {
      const res = await onImportCsv(current.portfolio.portfolioId, csvText);
      setCsvResult(
        `Applied ${res.appliedCount} valid position lot(s) to ${res.datasetVersion}; quarantined ${res.quarantinedCount} invalid row(s) to Data Quality Exceptions.`
      );
    } catch (err) {
      setCsvResult(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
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
              Market-Data Feed Outage ({Object.values(data.quotes).filter((q) => q.qualityStatus === 'STALE').length} Stale Quotes) · Cached Read-Only Valuation Active
            </div>
            <p className="mt-0.5">{data.marketDataOutage.bannerMessage}</p>
          </div>
        </div>
      )}

      {/* Portfolio Header & Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label htmlFor="portfolio-select" className="block text-[11px] font-medium text-slate-500">
              Active Mandate
            </label>
            <select
              id="portfolio-select"
              value={current.portfolio.portfolioId}
              onChange={(e) => onSelectPortfolio(e.target.value)}
              className="mt-1 px-3 py-1.5 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {entitledPortfolios.map((item) => (
                <option key={item.portfolio.portfolioId} value={item.portfolio.portfolioId}>
                  {item.portfolio.name} ({item.portfolio.portfolioId.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="asof-select" className="block text-[11px] font-medium text-slate-500">
              As-Of Date
            </label>
            <select
              id="asof-select"
              value={asOfOverride}
              onChange={(e) =>
                setAsOfOverride(e.target.value as '2026-12-04' | '2026-11-30' | '2026-09-30')
              }
              className="mt-1 px-2.5 py-1.5 text-xs font-mono font-medium text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              <option value="2026-12-04">2026-12-04 (Current Close)</option>
              <option value="2026-11-30">2026-11-30 (Prior Month-End)</option>
              <option value="2026-09-30">2026-09-30 (Prior Quarter-End)</option>
            </select>
          </div>
          <div className="text-xs text-slate-500 space-y-0.5 pt-3">
            <div>
              {current.portfolio.strategy} · Benchmark: <strong className="text-slate-700">{current.portfolio.benchmarkName}</strong>
            </div>
            <div className="font-mono">
              Dataset {current.portfolio.datasetVersion} · Classification {current.portfolio.classification} · Base {current.portfolio.baseCurrency}
              {asOfOverride !== '2026-12-04' && (
                <span className="ml-2 text-blue-800 font-semibold">[Historical Replay: {asOfOverride}]</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('CSV')}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('EXCEL')}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => void handleOpenCommitteePack().catch(() => {})}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Committee Pack
          </button>
        </div>
      </div>

      {workflowMsg && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs rounded-md border ${
            workflowMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {workflowMsg.text}
        </div>
      )}

      {/* Portfolio KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Total NAV ({displaySnapshot.asOfDate})</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(displaySnapshot.totalMarketValue, 'USD', true)}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-emerald-700 mt-1">
            Realized YTD {formatSignedCurrency(displaySnapshot.realizedPnl, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Cash & Weight</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(displaySnapshot.cashBalance, 'USD', true)}{' '}
            <span className="text-xs font-normal text-slate-500">
              ({formatPct(displaySnapshot.cashWeight)})
            </span>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-1">
            Unrealized {formatSignedCurrency(displaySnapshot.unrealizedPnl, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500 whitespace-nowrap">
            {returnPeriod} Port vs Bench
          </div>
          {(() => {
            const customDays = Math.max(
              1,
              Math.round(
                (new Date(customEndDate).getTime() - new Date(customStartDate).getTime()) /
                  86400000
              ) || 1
            );
            const customScale = Math.min(2.5, Math.max(0.02, customDays / 338));
            const portRet =
              returnPeriod === '1D'
                ? current.portfolio.dailyReturn
                : returnPeriod === 'MTD'
                ? current.portfolio.mtdReturn
                : returnPeriod === 'QTD'
                ? current.portfolio.qtdReturn
                : returnPeriod === 'ITD'
                ? current.portfolio.itdReturn
                : returnPeriod === 'CUSTOM'
                ? Number((current.portfolio.ytdReturn * customScale).toFixed(4))
                : current.portfolio.ytdReturn;
            const benchRet =
              returnPeriod === '1D'
                ? current.portfolio.benchmarkDailyReturn
                : returnPeriod === 'MTD'
                ? current.portfolio.benchmarkMtdReturn
                : returnPeriod === 'QTD'
                ? current.portfolio.benchmarkQtdReturn
                : returnPeriod === 'ITD'
                ? current.portfolio.benchmarkItdReturn
                : returnPeriod === 'CUSTOM'
                ? Number((current.portfolio.benchmarkYtdReturn * customScale).toFixed(4))
                : current.portfolio.benchmarkYtdReturn;
            return (
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
                {formatPct(portRet, true)}{' '}
                <span className="text-xs font-normal text-slate-500">
                  vs {formatPct(benchRet, true)}
                </span>
              </div>
            );
          })()}
          <div className="mt-1.5 flex flex-wrap items-center gap-0.5 bg-slate-100 rounded p-0.5 text-[10px]">
            {(['1D', 'MTD', 'QTD', 'YTD', 'ITD', 'CUSTOM'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setReturnPeriod(p)}
                className={`px-1.5 py-0.5 rounded font-mono whitespace-nowrap ${
                  returnPeriod === p ? 'bg-white text-slate-900 font-semibold shadow-xs' : 'text-slate-500'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          {returnPeriod === 'CUSTOM' && (
            <div className="mt-1.5 flex items-center gap-1 text-[10px] font-mono">
              <input
                type="date"
                aria-label="Custom return start date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-1 py-0.5 border border-slate-300 rounded bg-white w-[104px]"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                aria-label="Custom return end date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-1 py-0.5 border border-slate-300 rounded bg-white w-[104px]"
              />
            </div>
          )}
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Tracking Error (Ann.)</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatPct(displayRisk.trackingError)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Cash Drag</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {displaySnapshot.cashDragBps} bps
          </div>
        </div>
      </div>

      {/* Sub-Navigation Segmented Control */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
        {(
          [
            ['holdings', 'Holdings'],
            ['exposure', 'Exposure & Active Drift'],
            ['attribution', 'Performance & Attribution'],
            ['transactions', 'Transactions & Tax Lots'],
            ['whatif', 'What-If & Governed Rebalance'],
            ['import', 'Holdings CSV Import'],
          ] as [PortfolioSubTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              subTab === key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: HOLDINGS */}
      {subTab === 'holdings' && (
        <div className="bg-white border border-slate-200 rounded-md">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Golden Holdings ({filteredHoldings.length} positions)
            </h2>
            <input
              type="search"
              value={holdingsSearch}
              onChange={(e) => setHoldingsSearch(e.target.value)}
              placeholder="Filter ticker, issuer, or sector..."
              aria-label="Filter portfolio holdings"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-64 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Ticker / Security</th>
                  <th className="py-2.5 px-4">Sector</th>
                  <th className="py-2.5 px-4 text-right">Quantity</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-4 text-right">Market Value (USD)</th>
                  <th className="py-2.5 px-4 text-right">Weight</th>
                  <th className="py-2.5 px-4 text-right">Bench Wt</th>
                  <th className="py-2.5 px-4 text-right">Active Wt</th>
                  <th className="py-2.5 px-4 text-right">Unrealized P&L</th>
                  <th className="py-2.5 px-4 text-right">DTL (Days)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredHoldings.map((pos) => (
                  <tr key={pos.symbol} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenSecurity(pos.symbol)}
                        className="font-mono font-semibold text-blue-800 hover:underline"
                      >
                        {pos.symbol}
                      </button>
                      <div className="text-[11px] text-slate-500">
                        {pos.name}
                        {pos.modifiedDuration !== undefined && (
                          <span className="ml-1.5 font-mono text-blue-800">
                            · Dur {pos.modifiedDuration.toFixed(2)}y · YTM {pos.ytmPct?.toFixed(2)}% · OAS {pos.oasBps} bps
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{pos.sector}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {pos.quantity.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                      {formatCurrency(pos.price, pos.currency)}
                      {data.quotes[pos.symbol]?.qualityStatus === 'STALE' && (
                        <span className="ml-1.5 px-1 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800 rounded">
                          STALE
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrency(pos.marketValueBase, 'USD', false)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatPct(pos.weight)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                      {formatPct(pos.benchmarkWeight)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        pos.activeWeight >= 0 ? 'text-blue-700' : 'text-amber-700'
                      }`}
                    >
                      {formatPct(pos.activeWeight, true)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                        pos.unrealizedPnlBase >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatSignedCurrency(pos.unrealizedPnlBase, 'USD', true)} ({formatPct(pos.unrealizedPnlPct, true)})
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {pos.daysToLiquidate.toFixed(2)}d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2: EXPOSURE */}
      {subTab === 'exposure' && (
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Multi-Dimensional Exposure vs {current.portfolio.benchmarkName}
              </h2>
              <p className="text-xs text-slate-500">
                Lineage: {current.portfolio.datasetVersion} · FX Basis: Spot Close {displaySnapshot.asOfDate}
                {etfLookThrough ? ' · ETF Constituents Decomposed' : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={etfLookThrough}
                onClick={() => setEtfLookThrough((prev) => !prev)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  etfLookThrough
                    ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                ETF Look-Through: {etfLookThrough ? 'ON' : 'OFF'}
              </button>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    ['sector', 'Sector'],
                    ['country', 'Country'],
                    ['currency', 'Currency'],
                    ['assetClass', 'Asset Class'],
                    ['issuer', 'Issuer'],
                    ['strategy', 'Strategy'],
                    ['legalEntity', 'Legal Entity'],
                    ['taxonomy', 'Custom Taxonomy'],
                  ] as [ExposureGroup['dimension'], string][]
                ).map(([dim, label]) => (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => setExposureDim(dim)}
                    className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                      exposureDim === dim
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <ExposureBarChart groups={exposureGroups} />
        </div>
      )}

      {/* SUBTAB 3: PERFORMANCE & ATTRIBUTION */}
      {subTab === 'attribution' && attribution && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Brinson-Fachler Attribution
                </h2>
                <p className="text-xs text-slate-500 font-mono">
                  {attribution.calculationVersion} · Reconciled: {attribution.reconciles ? 'TRUE' : 'FALSE'}
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                {(['sector', 'country', 'currency', 'factor'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setAttrLevel(lvl)}
                    className={`px-2.5 py-1 text-xs font-medium rounded capitalize whitespace-nowrap ${
                      attrLevel === lvl ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Portfolio QTD</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 text-sm mt-0.5">
                  {formatPct(attribution.portfolioReturn, true)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Benchmark QTD</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 text-sm mt-0.5">
                  {formatPct(attribution.benchmarkReturn, true)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Active Return</div>
                <div className="font-mono tabular-nums font-semibold text-emerald-700 text-sm mt-0.5">
                  {formatPct(attribution.activeReturn, true)}
                </div>
              </div>
            </div>

            <AttributionChart effects={attribution.effects} />
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Allocation, Selection, Interaction & FX Effects ({attrLevel})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-3">Group</th>
                    <th className="py-2.5 px-3 text-right">Port Wt</th>
                    <th className="py-2.5 px-3 text-right">Bench Wt</th>
                    <th className="py-2.5 px-3 text-right">Allocation</th>
                    <th className="py-2.5 px-3 text-right">Selection</th>
                    <th className="py-2.5 px-3 text-right">Interaction</th>
                    <th className="py-2.5 px-3 text-right">FX / Currency</th>
                    <th className="py-2.5 px-3 text-right">Total Effect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                  {attribution.effects.map((ef) => (
                    <tr key={ef.value} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-sans font-medium text-slate-900">{ef.value}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatPct(ef.portfolioWeight)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-500">{formatPct(ef.benchmarkWeight)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatPct(ef.allocation, true)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatPct(ef.selection, true)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatPct(ef.interaction, true)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatPct(ef.currencyEffect, true)}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          ef.totalEffect >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatPct(ef.totalEffect, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: WHAT-IF REBALANCE & GOVERNED WORKFLOW */}
      {subTab === 'whatif' && projectedSnapshot && projectedRisk && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Trade Basket Builder + Projected Delta */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Isolated What-If Trade Basket
                </h2>
                <p className="text-xs text-slate-500">
                  Simulates exposure, cash, risk, and pre-trade compliance without altering production positions.
                </p>
              </div>

              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-4">
                  <label htmlFor="whatif-symbol" className="block text-[11px] text-slate-500 mb-1">
                    Security
                  </label>
                  <select
                    id="whatif-symbol"
                    value={tradeSymbol}
                    onChange={(e) => setTradeSymbol(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    {data.instruments.map((i) => (
                      <option key={i.symbol} value={i.symbol}>
                        {i.symbol} · {i.sector}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label htmlFor="whatif-side" className="block text-[11px] text-slate-500 mb-1">
                    Side
                  </label>
                  <select
                    id="whatif-side"
                    value={tradeSide}
                    onChange={(e) => setTradeSide(e.target.value as 'BUY' | 'SELL')}
                    className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="BUY">BUY</option>
                    <option value="SELL">SELL</option>
                  </select>
                </div>
                <div className="col-span-3">
                  <label htmlFor="whatif-qty" className="block text-[11px] text-slate-500 mb-1">
                    Shares
                  </label>
                  <input
                    id="whatif-qty"
                    type="number"
                    min={1}
                    value={tradeQty}
                    onChange={(e) => setTradeQty(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                  />
                </div>
                <div className="col-span-3">
                  <button
                    type="button"
                    onClick={handleAddTrade}
                    className="w-full px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Leg
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded">
                {draftTrades.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    No simulated trades in basket. Add a trade leg above.
                  </div>
                ) : (
                  draftTrades.map((t) => (
                    <div key={t.tradeId} className="px-3 py-2 flex items-center justify-between text-xs">
                      <div className="font-mono">
                        <span className={t.side === 'BUY' ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {t.side}
                        </span>{' '}
                        <strong>{t.quantity.toLocaleString()}</strong> {t.symbol} @ {formatCurrency(t.limitPrice)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setDraftTrades((prev) => prev.filter((x) => x.tradeId !== t.tradeId))}
                        aria-label={`Remove trade ${t.symbol}`}
                        className="text-slate-400 hover:text-red-700 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Current vs Benchmark vs Proposed 3-Column Comparison */}
              <div className="border border-slate-200 rounded overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                  Current vs Benchmark vs Proposed Delta
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                      <th className="py-1.5 px-3">Metric</th>
                      <th className="py-1.5 px-3 text-right">Current</th>
                      <th className="py-1.5 px-3 text-right">Benchmark</th>
                      <th className="py-1.5 px-3 text-right">Proposed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    <tr>
                      <td className="py-1.5 px-3 font-sans text-slate-700">Cash Weight</td>
                      <td className="py-1.5 px-3 text-right">{formatPct(displaySnapshot.cashWeight)}</td>
                      <td className="py-1.5 px-3 text-right text-slate-500">0.00%</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-blue-800">
                        {formatPct(projectedSnapshot.cashWeight)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-sans text-slate-700">
                        Top Sector ({projectedExposure[0]?.value ?? 'Sector'})
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        {formatPct(
                          computeExposure(displaySnapshot, current.portfolio, 'sector')[0]?.weight ?? 0
                        )}
                      </td>
                      <td className="py-1.5 px-3 text-right text-slate-500">
                        {formatPct(projectedExposure[0]?.benchmarkWeight ?? 0)}
                      </td>
                      <td className="py-1.5 px-3 text-right font-semibold text-blue-800">
                        {formatPct(projectedExposure[0]?.weight ?? 0)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-sans text-slate-700">Portfolio Beta</td>
                      <td className="py-1.5 px-3 text-right">{displayRisk.portfolioBeta.toFixed(2)}</td>
                      <td className="py-1.5 px-3 text-right text-slate-500">1.00</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-blue-800">
                        {projectedRisk.portfolioBeta.toFixed(2)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-sans text-slate-700">VaR 99% (20D)</td>
                      <td className="py-1.5 px-3 text-right">
                        {formatCurrency(displayRisk.var99_20d, 'USD', true)}
                      </td>
                      <td className="py-1.5 px-3 text-right text-slate-500">—</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-blue-800">
                        {formatCurrency(projectedRisk.var99_20d, 'USD', true)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-sans text-slate-700">Turnover (1-Way)</td>
                      <td className="py-1.5 px-3 text-right">0.00%</td>
                      <td className="py-1.5 px-3 text-right text-slate-500">—</td>
                      <td className="py-1.5 px-3 text-right font-semibold text-slate-900">
                        {formatPct(projectedSnapshot.turnoverPct)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                disabled={busy || draftTrades.length === 0}
                onClick={handleSubmitWhatIf}
                className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50"
              >
                Submit Proposal & Run Pre-Trade Compliance
              </button>
            </div>
          </div>

          {/* Right: Active Proposal State Machine & Governed OMS Export */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Governed Rebalance Workflow
                </h2>
                <p className="text-xs text-slate-500 font-mono">
                  {activeProposal ? `${activeProposal.proposalId} · Created by ${activeProposal.createdBy}` : 'No active proposal'}
                </p>
              </div>
              {activeProposal && (
                <span
                  className={`text-xs font-mono font-semibold px-2 py-1 rounded border ${
                    activeProposal.state === 'Blocked'
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : activeProposal.state === 'ExportedToOMS'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-blue-50 border-blue-200 text-blue-800'
                  }`}
                >
                  {activeProposal.state}
                </span>
              )}
            </div>

            {activeProposal ? (
              <>
                {/* Workflow Lifecycle Stepper */}
                <div className="grid grid-cols-5 gap-1 text-[10px] font-mono text-center">
                  {(['Draft', 'Blocked', 'ExceptionRequested', 'ReadyForApproval', 'ExportedToOMS'] as const).map(
                    (step) => {
                      const active = activeProposal.state === step || (step === 'ReadyForApproval' && activeProposal.state === 'ApprovedByPM');
                      return (
                        <div
                          key={step}
                          className={`py-1 px-1 rounded border truncate ${
                            active
                              ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          {step === 'ExceptionRequested'
                            ? 'Exception'
                            : step === 'ReadyForApproval'
                            ? 'PM Sign-Off'
                            : step === 'ExportedToOMS'
                            ? 'OMS Export'
                            : step}
                        </div>
                      );
                    }
                  )}
                </div>

                {/* Compliance Check Evidence */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Pre-Trade Compliance Checks</div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded">
                    {activeProposal.complianceResults.map((c) => (
                      <div key={c.complianceResultId} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 truncate">
                          <span className="font-medium text-slate-900">{c.ruleCode}</span>
                          <span className="text-slate-500 ml-2">({c.offendingEntity})</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums whitespace-nowrap shrink-0">
                          <span className="text-slate-600">
                            {formatPct(c.measuredValue)} / {formatPct(c.thresholdValue)}
                          </span>
                          {c.status === 'BLOCK' ? (
                            <span className="text-red-700 font-semibold inline-flex items-center gap-1">
                              <ShieldAlert className="w-3.5 h-3.5" /> BLOCK
                            </span>
                          ) : c.status === 'WARNING' ? (
                            <span className="text-amber-700 font-semibold inline-flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" /> WARN
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action Controls Based on State */}
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  {activeProposal.state === 'Draft' && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs space-y-2.5">
                      <div className="font-semibold text-slate-900">
                        Draft Returned for Revision
                      </div>
                      <p className="text-slate-600">
                        Adjust quantities or add offsetting legs in the Isolated What-If Trade Basket on the left, then re-run pre-trade compliance.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftTrades(activeProposal.trades);
                            setWorkflowMsg({
                              type: 'ok',
                              text: `Loaded ${activeProposal.trades.length} trade leg(s) from ${activeProposal.proposalId} into What-If builder.`,
                            });
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                        >
                          Load Proposal Legs into Builder
                        </button>
                        <button
                          type="button"
                          disabled={busy || draftTrades.length === 0}
                          onClick={() =>
                            handleTransition('RE_EVALUATE', 'Revised draft basket re-evaluated', draftTrades)
                          }
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
                        >
                          Re-Evaluate Pre-Trade Compliance
                        </button>
                      </div>
                    </div>
                  )}

                  {activeProposal.state === 'Blocked' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="exc-rationale" className="block text-xs font-medium text-slate-700">
                          Blocked by mandate rule. Request Compliance Exception or revise legs:
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftTrades(activeProposal.trades);
                            setWorkflowMsg({
                              type: 'ok',
                              text: `Loaded ${activeProposal.trades.length} trade leg(s) into What-If builder for resizing.`,
                            });
                          }}
                          className="text-[11px] font-medium text-blue-800 hover:underline whitespace-nowrap"
                        >
                          Load into Trade Builder
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <input
                          id="exc-rationale"
                          type="text"
                          value={exceptionRationale}
                          onChange={(e) => setExceptionRationale(e.target.value)}
                          placeholder="Enter rationale for CCO waiver..."
                          className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          disabled={busy || !exceptionRationale.trim()}
                          onClick={() => handleTransition('REQUEST_EXCEPTION', exceptionRationale)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 rounded hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          Request Exception
                        </button>
                      </div>
                    </div>
                  )}

                  {activeProposal.state === 'ExceptionRequested' && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs space-y-2">
                      <div className="font-semibold text-amber-900">
                        Awaiting Compliance Officer Exception Decision
                      </div>
                      <div className="text-amber-800">
                        PM Rationale: {activeProposal.exceptionRationale}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !data.activeUser.attributes.canApproveExceptions}
                          onClick={() =>
                            handleTransition('APPROVE_EXCEPTION', '7-day mandate waiver approved')
                          }
                          className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded hover:bg-emerald-800 disabled:opacity-40"
                        >
                          Approve Exception (CCO)
                        </button>
                        <button
                          type="button"
                          disabled={busy || !data.activeUser.attributes.canApproveExceptions}
                          onClick={() =>
                            handleTransition('REJECT_EXCEPTION', 'Exceeds risk budget')
                          }
                          className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-300 rounded hover:bg-red-50 disabled:opacity-40"
                        >
                          Reject
                        </button>
                      </div>
                      {!data.activeUser.attributes.canApproveExceptions && (
                        <div className="text-[11px] text-amber-800">
                          Switch persona to Daniel Brooks (Compliance Officer) in the top bar to approve this exception.
                        </div>
                      )}
                    </div>
                  )}

                  {activeProposal.state === 'ReadyForApproval' && (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-600">
                        Compliance cleared. Ready for Portfolio Manager sign-off.
                      </span>
                      <button
                        type="button"
                        disabled={busy || !data.activeUser.attributes.canApproveTradeIntent}
                        onClick={() => handleTransition('APPROVE_PM')}
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-40 whitespace-nowrap"
                      >
                        Approve Trade Intent (PM)
                      </button>
                    </div>
                  )}

                  {(activeProposal.state === 'ApprovedByPM' || activeProposal.state === 'ExportedToOMS') && (() => {
                    const liveTca = computePreTradeTca(
                      activeProposal.trades,
                      data.instruments,
                      data.quotes,
                      data.fxRates,
                      omsBroker,
                      omsAlgo
                    );
                    const receipt = data.omsReceipts.find((r) => r.proposalId === activeProposal.proposalId);
                    return (
                      <div className="space-y-3 border border-slate-200 rounded p-3.5 bg-slate-50/70">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-900">
                            Pre-Trade TCA, EMS Algo & FIX 4.4 OMS Dispatch
                          </div>
                          <span className="text-[11px] font-mono text-emerald-700 font-semibold">
                            Est Slippage: {liveTca.totalCostBps} bps ({formatCurrency(liveTca.totalCostUsd, 'USD', false)})
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-[11px] font-mono bg-white border border-slate-200 rounded p-2">
                          <div>
                            <span className="text-slate-500 block font-sans">Spread / Impact</span>
                            <strong>{liveTca.spreadBps} / {liveTca.marketImpactBps} bps</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block font-sans">Timing Risk</span>
                            <strong>{liveTca.timingRiskBps} bps</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block font-sans">Max % ADV</span>
                            <strong>{liveTca.participationPct}%</strong>
                          </div>
                        </div>

                        {activeProposal.state === 'ApprovedByPM' && (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                              <select
                                aria-label="OMS dispatch channel"
                                value={omsChannel}
                                onChange={(e) => setOmsChannel(e.target.value as OmsDispatchReceipt['omsChannel'])}
                                className="px-2 py-1.5 border border-slate-300 rounded bg-white"
                              >
                                <option value="FIX_4_4">FIX 4.4 Gateway</option>
                                <option value="REST_API">REST OMS API</option>
                              </select>
                              <select
                                aria-label="EMS broker destination"
                                value={omsBroker}
                                onChange={(e) => setOmsBroker(e.target.value)}
                                className="px-2 py-1.5 border border-slate-300 rounded bg-white"
                              >
                                <option value="Goldman Sachs Electronic (GSET)">Goldman Sachs (GSET)</option>
                                <option value="Morgan Stanley Electronic (MSET)">Morgan Stanley (MSET)</option>
                                <option value="JPMorgan AlgoX (JPMX)">JPMorgan AlgoX (JPMX)</option>
                              </select>
                              <select
                                aria-label="EMS execution algorithm"
                                value={omsAlgo}
                                onChange={(e) => setOmsAlgo(e.target.value as ExecutionAlgo)}
                                className="px-2 py-1.5 border border-slate-300 rounded bg-white font-mono"
                              >
                                <option value="VWAP">VWAP</option>
                                <option value="TWAP">TWAP</option>
                                <option value="IS_ARRIVAL">IS_ARRIVAL</option>
                                <option value="LIQUIDITY_SEEK">LIQUIDITY_SEEK</option>
                              </select>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setWorkflowMsg(null);
                                try {
                                  const res = await onDispatchOms({
                                    proposalId: activeProposal.proposalId,
                                    omsChannel,
                                    broker: omsBroker,
                                    algo: omsAlgo,
                                  });
                                  setWorkflowMsg({
                                    type: 'ok',
                                    text: `Dispatched ${res.receiptId} via ${res.omsChannel} (${res.fixMessages.length} FIX 4.4 message(s), T+1 allocations ready).`,
                                  });
                                } catch (err) {
                                  setWorkflowMsg({
                                    type: 'err',
                                    text: err instanceof Error ? err.message : 'OMS dispatch failed.',
                                  });
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="w-full py-2 px-4 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 whitespace-nowrap"
                            >
                              Dispatch via EMS / OMS ({omsChannel})
                            </button>
                          </div>
                        )}

                        {activeProposal.state === 'ExportedToOMS' && (
                          <div className="space-y-2 text-[11px]">
                            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-800 font-medium">
                              Routed to downstream OMS/EMS ({activeProposal.omsExportId}). T+1 settlement & FIX 4.4 tags sealed.
                            </div>
                            {receipt && (
                              <div className="space-y-2">
                                <div className="bg-slate-900 text-emerald-300 font-mono text-[10px] p-2.5 rounded overflow-x-auto space-y-1">
                                  <div className="text-slate-400">
                                    FIX 4.4 NewOrderSingle (MsgType=D · {receipt.broker} · {receipt.algo} · {receipt.ackStatus}):
                                  </div>
                                  {receipt.fixMessages.map((msg, i) => (
                                    <div key={i} className="whitespace-nowrap">{msg}</div>
                                  ))}
                                </div>
                                <div className="bg-white border border-slate-200 rounded p-2">
                                  <div className="font-semibold text-slate-700 mb-1">T+1 Custodial Allocations</div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[10px] text-slate-600">
                                    {receipt.allocations.map((al) => (
                                      <div key={al.accountId}>
                                        {al.accountName} ({al.splitPct}%): {formatCurrency(al.notionalUsd, 'USD', false)} · {al.settleDate} · {al.settlementStatus}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Audit History */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-semibold text-slate-500">Workflow Audit History</div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {activeProposal.history.map((h, i) => (
                      <div key={i} className="text-[11px] text-slate-600 flex justify-between gap-2">
                        <span>
                          <strong className="text-slate-800">{h.to}</strong> — {h.note} ({h.actor})
                        </span>
                        <span className="font-mono text-slate-400 shrink-0">
                          {formatDateTime(h.timestamp).slice(11, 19)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500 py-8 text-center">
                Submit a What-If basket on the left to initiate the governed compliance & OMS workflow.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3B: TRANSACTIONS & TAX LOTS */}
      {subTab === 'transactions' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Custodian Transactions Ledger ({current.portfolio.name})
              </h2>
              <span className="text-xs font-mono text-slate-500">Source: State Street Custody</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Trade Date</th>
                    <th className="py-2.5 px-4">Settle Date</th>
                    <th className="py-2.5 px-4">Symbol</th>
                    <th className="py-2.5 px-4">Side</th>
                    <th className="py-2.5 px-4 text-right">Quantity</th>
                    <th className="py-2.5 px-4 text-right">Price</th>
                    <th className="py-2.5 px-4 text-right">Net USD</th>
                    <th className="py-2.5 px-4">Broker / Counterparty</th>
                    <th className="py-2.5 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.transactions.filter((t) => t.portfolioId === current.portfolio.portfolioId).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-slate-500">
                        No recent custodian trades for this portfolio.
                      </td>
                    </tr>
                  ) : (
                    data.transactions
                      .filter((t) => t.portfolioId === current.portfolio.portfolioId)
                      .map((txn) => (
                        <tr key={txn.transactionId} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-slate-700">{txn.tradeDate}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-500">{txn.settleDate}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-blue-800">{txn.symbol}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold">{txn.side}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {txn.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(txn.priceLocal, txn.currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatSignedCurrency(txn.netAmountBase, 'USD', false)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{txn.broker}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-emerald-700">
                            {txn.settlementStatus}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Open Tax Lots & Cost Basis Accounting
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Lot ID</th>
                    <th className="py-2.5 px-4">Acquired</th>
                    <th className="py-2.5 px-4">Symbol</th>
                    <th className="py-2.5 px-4">Term</th>
                    <th className="py-2.5 px-4 text-right">Shares</th>
                    <th className="py-2.5 px-4 text-right">Unit Cost</th>
                    <th className="py-2.5 px-4 text-right">Cost Basis (USD)</th>
                    <th className="py-2.5 px-4 text-right">Unrealized Gain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.taxLots
                    .filter((l) => l.portfolioId === current.portfolio.portfolioId)
                    .map((lot) => {
                      const spot = data.quotes[lot.symbol]?.price ?? lot.unitCostLocal;
                      const mktVal = lot.quantity * spot;
                      const gain = mktVal - lot.totalCostBase;
                      return (
                        <tr key={lot.lotId} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-slate-600">{lot.lotId}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-700">{lot.acquiredDate}</td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-blue-800">{lot.symbol}</td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">{lot.term}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {lot.quantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            ${lot.unitCostLocal.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(lot.totalCostBase, 'USD', false)}
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                              gain >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatSignedCurrency(gain, 'USD', true)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Tax-Lot vs Golden Position Reconciliation (FR-206)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Verifies aggregated open tax-lot share quantities against authoritative Golden position quantities.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {lotReconciliation.filter((r) => r.status === 'RECONCILED').length}/{lotReconciliation.length} Reconciled
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Symbol</th>
                    <th className="py-2.5 px-4 text-right">Golden Position Shares</th>
                    <th className="py-2.5 px-4 text-right">Open Tax-Lot Sum</th>
                    <th className="py-2.5 px-4 text-right">Variance</th>
                    <th className="py-2.5 px-4">Reconciliation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {lotReconciliation.map((row) => (
                    <tr key={row.symbol} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-semibold text-blue-800">{row.symbol}</td>
                      <td className="py-2.5 px-4 text-right">{row.positionQuantity.toLocaleString()}</td>
                      <td className="py-2.5 px-4 text-right">{row.openLotQuantity.toLocaleString()}</td>
                      <td
                        className={`py-2.5 px-4 text-right ${
                          row.varianceQuantity === 0 ? 'text-slate-600' : 'text-amber-700 font-semibold'
                        }`}
                      >
                        {row.varianceQuantity > 0 ? `+${row.varianceQuantity.toLocaleString()}` : row.varianceQuantity.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        <span
                          className={
                            row.status === 'RECONCILED'
                              ? 'text-emerald-700'
                              : row.status === 'VARIANCE'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }
                        >
                          {row.status}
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

      {/* SUBTAB 5: CSV IMPORT */}
      {subTab === 'import' && (
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Custodian / Holdings CSV Ingestion with Validation Gate
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Valid rows promote to the Golden portfolio snapshot; invalid or unmapped rows are quarantined to the Data Quality Exception queue rather than silently dropped.
              </p>
            </div>
            <label className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              Load CSV File
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleCsvFileUpload}
                className="sr-only"
              />
            </label>
          </div>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            aria-label="Holdings CSV payload"
            className="w-full p-3 font-mono text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
          />

          {/* Live Pre-Import Validation Preview */}
          <div className="border border-slate-200 rounded-md bg-slate-50 p-3.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Pre-Import Validation Preview</span>
              <div className="font-mono flex items-center gap-3">
                <span className="text-emerald-700 font-semibold">
                  {csvPreview.validRows.length} Valid Lot(s)
                </span>
                <span className={csvPreview.exceptions.length > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'}>
                  {csvPreview.exceptions.length} Quarantined Exception(s)
                </span>
              </div>
            </div>
            {csvPreview.exceptions.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-slate-200 font-mono text-[11px] text-amber-900">
                {csvPreview.exceptions.slice(0, 4).map((ex) => (
                  <div key={`${ex.rowNumber}-${ex.rawRow}`}>
                    Row {ex.rowNumber} ({ex.rawRow}): {ex.reason}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={handleCsvSubmit}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap"
            >
              Validate & Ingest Lots
            </button>
            {csvResult && (
              <span className="text-xs text-slate-700 font-medium" role="status">
                {csvResult}
              </span>
            )}
          </div>
        </div>
      )}

      {committeePack && (
        <CommitteePackModal
          pack={committeePack}
          scenarios={data.scenarios}
          scheduledReports={data.scheduledReports.filter(
            (r) => r.portfolioId === current.portfolio.portfolioId
          )}
          onClose={() => setCommitteePack(null)}
          onRegeneratePack={(params) => handleOpenCommitteePack(params)}
          onExportExcel={() => handleExport('EXCEL')}
          onScheduleReport={onScheduleReport}
        />
      )}
    </div>
  );
};
