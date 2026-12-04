import React, { useEffect, useMemo, useState } from 'react';
import { BellPlus, BookmarkPlus, CheckCircle2, FilePlus2, FileText, GitCommitHorizontal, MessageSquarePlus, Radio, RefreshCw, Search, Trash2 } from 'lucide-react';
import { generateOhlcvHistory } from '../domain/seedData';
import { resolveSecurityQuery } from '../domain/policyEngine';
import { EntitledPortfolioItem, WorkspaceData } from '../types/workspace';
import { formatCurrency, formatDateTime, formatPct } from '../utils/formatters';
import { MacroSparkChart, OhlcvAreaChart, YieldCurveChart } from './Charts';

import { Classification, LicenseBasis, ResearchDocument, WatchlistAlert } from '../domain/types';

type ResearchSubTab = 'security' | 'screener' | 'filings' | 'macro' | 'artifacts';

interface ScreenerPreset {
  id: string;
  label: string;
  sector: string;
  rating: string;
  minGrossMargin?: number;
  country?: string;
}

interface ResearchViewProps {
  data: WorkspaceData;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  activeSubTab?: ResearchSubTab;
  onChangeSubTab?: (tab: ResearchSubTab) => void;
  onSaveArtifact: (payload: {
    title: string;
    symbol: string;
    thesis: string;
    linkedPortfolios: string[];
  }) => Promise<void>;
  onBumpArtifactVersion: (artifactId: string, thesis: string) => Promise<void>;
  onReviewArtifact: (artifactId: string, status: 'APPROVED' | 'DRAFT') => Promise<void>;
  onCommentArtifact: (artifactId: string, text: string) => Promise<void>;
  onCreateAlert: (payload: {
    symbol: string;
    conditionType: WatchlistAlert['conditionType'];
    thresholdLabel: string;
  }) => Promise<void>;
  onIngestDocument: (payload: {
    title: string;
    symbol?: string;
    docType: ResearchDocument['docType'];
    classification: Classification;
    licenseBasis: LicenseBasis;
    content: string;
  }) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onEvaluateAlerts?: () => Promise<{ triggeredCount: number }>;
}

const DEFAULT_PRESETS: ScreenerPreset[] = [
  { id: 'all', label: 'All Universe', sector: 'ALL', rating: 'ALL' },
  { id: 'us_tech', label: 'US Mega-Cap Tech', sector: 'Information Technology', rating: 'ALL', country: 'US' },
  { id: 'high_margin', label: 'High-Margin Compounders (>50%)', sector: 'ALL', rating: 'ALL', minGrossMargin: 0.5 },
];

export const ResearchView: React.FC<ResearchViewProps> = ({
  data,
  selectedSymbol,
  onSelectSymbol,
  activeSubTab,
  onChangeSubTab,
  onSaveArtifact,
  onBumpArtifactVersion,
  onReviewArtifact,
  onCommentArtifact,
  onCreateAlert,
  onIngestDocument,
  onDeleteDocument,
  onEvaluateAlerts,
}) => {
  const [localSubTab, setLocalSubTab] = useState<ResearchSubTab>('security');
  const subTab = activeSubTab ?? localSubTab;
  const setSubTab = (t: ResearchSubTab) => {
    setLocalSubTab(t);
    onChangeSubTab?.(t);
  };
  const [query, setQuery] = useState('');
  const [chartDays, setChartDays] = useState<30 | 90>(90);
  const [liveStreamOn, setLiveStreamOn] = useState(false);
  const [streamTickOffset, setStreamTickOffset] = useState(0);

  useEffect(() => {
    if (!liveStreamOn) {
      setStreamTickOffset(0);
      return;
    }
    const timer = setInterval(() => {
      setStreamTickOffset((prev) => ((prev + 1) % 7) - 3);
    }, 250);
    return () => clearInterval(timer);
  }, [liveStreamOn]);

  // Screener filters & saved presets
  const [assetClassFilter, setAssetClassFilter] = useState('ALL');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [ratingFilter, setRatingFilter] = useState('ALL');
  const [minMargin, setMinMargin] = useState<number>(0);
  const [countryOnly, setCountryOnly] = useState<string>('ALL');
  const [savedPresets, setSavedPresets] = useState<ScreenerPreset[]>(DEFAULT_PRESETS);
  const [activePresetId, setActivePresetId] = useState<string>('all');
  const [newPresetName, setNewPresetName] = useState('');

  // Filings filter & document vault ingestion
  const [filingsScope, setFilingsScope] = useState<'ALL' | 'SYMBOL'>('ALL');
  const [docFormOpen, setDocFormOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<ResearchDocument['docType']>('INTERNAL_MEMO');
  const [docClass, setDocClass] = useState<Classification>('INTERNAL');
  const [docLicense, setDocLicense] = useState<LicenseBasis>('AI_RETRIEVABLE');
  const [docContent, setDocContent] = useState('');
  const [docMsg, setDocMsg] = useState<string | null>(null);

  // Artifact composer & interactive controls
  const [artTitle, setArtTitle] = useState('');
  const [artThesis, setArtThesis] = useState('');
  const [artStatus, setArtStatus] = useState<string | null>(null);
  const [editingArtId, setEditingArtId] = useState<string | null>(null);
  const [editingThesis, setEditingThesis] = useState('');
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [artFeedback, setArtFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Alert composer
  const [alertCondition, setAlertCondition] = useState<WatchlistAlert['conditionType']>('PRICE_ABOVE');
  const [alertThreshold, setAlertThreshold] = useState('');
  const [alertStatus, setAlertStatus] = useState<string | null>(null);
  const [evalAlertsBusy, setEvalAlertsBusy] = useState(false);

  const searchMatches = useMemo(
    () => resolveSecurityQuery(query, data.instruments),
    [query, data.instruments]
  );

  const instrument =
    data.instruments.find((i) => i.symbol === selectedSymbol) ?? data.instruments[0];
  const quote = data.quotes[instrument.symbol];

  const ohlcv = useMemo(
    () => generateOhlcvHistory(instrument.symbol, quote?.price ?? 100, chartDays),
    [instrument.symbol, quote?.price, chartDays]
  );

  const entitledPortfolios = data.portfolioCatalog.filter(
    (p): p is EntitledPortfolioItem => p.entitled
  );

  const portfolioImpacts = entitledPortfolios
    .map((item) => {
      const pos = item.snapshot.positions.find((p) => p.symbol === instrument.symbol);
      return pos
        ? {
            portfolioId: item.portfolio.portfolioId,
            portfolioName: item.portfolio.name,
            weight: pos.weight,
            activeWeight: pos.activeWeight,
            marketValue: pos.marketValueBase,
          }
        : null;
    })
    .filter(Boolean);

  const sectors = Array.from(new Set(data.instruments.map((i) => i.sector)));
  const screenerRows = data.instruments.filter((i) => {
    if (assetClassFilter !== 'ALL' && i.assetClass !== assetClassFilter) return false;
    if (sectorFilter !== 'ALL' && i.sector !== sectorFilter) return false;
    if (ratingFilter !== 'ALL' && i.consensusRating !== ratingFilter) return false;
    if (minMargin > 0 && i.grossMargin < minMargin) return false;
    if (countryOnly !== 'ALL' && i.countryOfRisk !== countryOnly) return false;
    return true;
  });

  const applyPreset = (p: ScreenerPreset) => {
    setActivePresetId(p.id);
    setSectorFilter(p.sector);
    setRatingFilter(p.rating);
    setMinMargin(p.minGrossMargin ?? 0);
    setCountryOnly(p.country ?? 'ALL');
  };

  const handleSavePreset = () => {
    const label = newPresetName.trim();
    if (!label) return;
    const id = `preset_${Date.now().toString(36)}`;
    const created: ScreenerPreset = {
      id,
      label,
      sector: sectorFilter,
      rating: ratingFilter,
      minGrossMargin: minMargin,
      country: countryOnly,
    };
    setSavedPresets((prev) => [...prev, created]);
    setActivePresetId(id);
    setNewPresetName('');
  };

  const handleCreateArtifact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!artTitle.trim() || !artThesis.trim()) return;
    await onSaveArtifact({
      title: artTitle.trim(),
      symbol: instrument.symbol,
      thesis: artThesis.trim(),
      linkedPortfolios: portfolioImpacts.map((p) => p!.portfolioId),
    });
    setArtTitle('');
    setArtThesis('');
    setArtStatus(`Saved versioned research artifact for ${instrument.symbol}.`);
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertThreshold.trim()) return;
    await onCreateAlert({
      symbol: instrument.symbol,
      conditionType: alertCondition,
      thresholdLabel: alertThreshold.trim(),
    });
    setAlertThreshold('');
    setAlertStatus(`${alertCondition} alert configured for ${instrument.symbol}.`);
  };

  const peerInstruments = data.instruments.filter(
    (i) => i.sector === instrument.sector && i.symbol !== instrument.symbol
  );

  const visibleDocuments =
    filingsScope === 'SYMBOL'
      ? data.documents.filter((d) => !d.symbol || d.symbol === instrument.symbol)
      : data.documents;

  return (
    <div className="space-y-6">
      {/* Header & Resolver Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['security', 'Security Intelligence'],
              ['screener', 'Multi-Asset Screener'],
              ['filings', `News & Filings (${data.documents.length})`],
              ['macro', 'Macro & Watchlist'],
              ['artifacts', `Research Artifacts (${data.artifacts.length})`],
            ] as [ResearchSubTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-80">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Resolve ticker, BRK-B, ISIN, CUSIP..."
            aria-label="Resolve ticker or security identifier"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
          {query.trim() && (
            <div className="absolute right-0 left-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-20 max-h-60 overflow-y-auto divide-y divide-slate-100">
              {searchMatches.length === 0 ? (
                <div className="p-3 text-xs text-slate-500">No matching instruments</div>
              ) : (
                searchMatches.map((m) => (
                  <button
                    key={m.instrumentId}
                    type="button"
                    onClick={() => {
                      onSelectSymbol(m.symbol);
                      setSubTab('security');
                      setQuery('');
                    }}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span>
                      <strong className="font-mono text-blue-800">{m.symbol}</strong>{' '}
                      <span className="text-slate-700">{m.name}</span>
                    </span>
                    <span className="text-[11px] text-slate-400">{m.sector}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* SECURITY INTELLIGENCE PAGE */}
      {subTab === 'security' && quote && (
        <div className="space-y-6">
          {/* Quote & Provenance Header */}
          <div className="bg-white border border-slate-200 rounded-md p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500 font-mono">
                  {instrument.assetClass} · {instrument.sector} · {instrument.countryOfRisk} ·{' '}
                  {instrument.identifiers.map((id) => `${id.type}: ${id.value}`).join(' · ')}
                </div>
                <h1 className="text-xl font-semibold text-slate-900 mt-1">
                  {instrument.name} ({instrument.symbol})
                </h1>
                <div className="text-[11px] text-slate-500 mt-1">
                  Source: {quote.source} · License: <strong className="text-slate-700">{quote.licenseBasis}</strong> · Quality:{' '}
                  <span className={quote.qualityStatus === 'VALID' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {quote.qualityStatus}
                  </span>{' '}
                  ({quote.latencyMs} ms)
                </div>
              </div>

              <div className="text-right space-y-1">
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    aria-pressed={liveStreamOn}
                    onClick={() => setLiveStreamOn((p) => !p)}
                    className={`px-2 py-0.5 text-[10px] font-mono rounded border inline-flex items-center gap-1 whitespace-nowrap ${
                      liveStreamOn
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Radio className="w-3 h-3" />
                    {liveStreamOn ? 'Live Stream 250ms: ON' : 'Live 250ms Quote'}
                  </button>
                  <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                    {formatCurrency(
                      liveStreamOn ? quote.price * (1 + streamTickOffset * 0.0002) : quote.price,
                      quote.currency
                    )}
                  </div>
                </div>
                <div
                  className={`text-xs font-mono tabular-nums font-medium ${
                    quote.change >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {quote.change >= 0 ? '+' : ''}
                  {quote.change.toFixed(2)} ({formatPct(quote.changePercent, true)}) · Vol {(quote.volume / 1e6).toFixed(1)}M
                </div>
              </div>
            </div>

            {/* Key Valuation & Fundamental Strip (adapts for Fixed Income vs Equity/Multi-Asset) */}
            {instrument.fixedIncome ? (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-4 pt-4 mt-4 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">Yield to Maturity</div>
                  <div className="font-mono tabular-nums font-semibold text-blue-800 mt-0.5">
                    {instrument.fixedIncome.ytmPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Modified Duration</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.fixedIncome.modifiedDuration.toFixed(2)} yrs
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Credit OAS</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.fixedIncome.oasBps} bps
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Coupon Rate</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.fixedIncome.couponPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Credit Rating</div>
                  <div className="font-mono font-semibold text-emerald-700 mt-0.5">
                    {instrument.fixedIncome.creditRating}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Maturity Date</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.fixedIncome.maturityDate}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-4 pt-4 mt-4 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">Market Cap</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    ${instrument.marketCapBn.toLocaleString()}B
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">P/E Ratio</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.peRatio ? `${instrument.peRatio.toFixed(1)}x` : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Rev Growth YoY</div>
                  <div className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                    {formatPct(instrument.revenueGrowthYoY, true)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Gross Margin</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {formatPct(instrument.grossMargin)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Consensus</div>
                  <div className="font-semibold text-blue-800 mt-0.5">{instrument.consensusRating}</div>
                </div>
                <div>
                  <div className="text-slate-500">Target Price</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {instrument.priceTarget ? formatCurrency(instrument.priceTarget, quote.currency) : 'N/A'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* OHLCV Chart + Portfolio Exposure Impact */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900">OHLCV Price History</h2>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded">
                  {([30, 90] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setChartDays(d)}
                      className={`px-2.5 py-1 text-xs font-medium rounded ${
                        chartDays === d ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                </div>
              </div>
              <OhlcvAreaChart data={ohlcv} currency={quote.currency} />
            </div>

            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900">Portfolio Exposure Impact</h2>
              {portfolioImpacts.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Not currently held across your entitled portfolios.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {portfolioImpacts.map((imp) => (
                    <div key={imp!.portfolioId} className="py-2.5 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-slate-900">{imp!.portfolioName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatCurrency(imp!.marketValue, 'USD', true)}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900">{formatPct(imp!.weight)}</div>
                        <div className={imp!.activeWeight >= 0 ? 'text-blue-700' : 'text-amber-700'}>
                          Active {formatPct(imp!.activeWeight, true)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Watchlist Alert */}
              <form onSubmit={handleAddAlert} className="pt-3 border-t border-slate-100 space-y-2">
                <label htmlFor="quick-alert-type" className="block text-xs font-medium text-slate-700">
                  Configure Watchlist Alert ({instrument.symbol})
                </label>
                <div className="space-y-2">
                  <select
                    id="quick-alert-type"
                    value={alertCondition}
                    onChange={(e) =>
                      setAlertCondition(e.target.value as WatchlistAlert['conditionType'])
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                  >
                    <option value="PRICE_ABOVE">PRICE_ABOVE</option>
                    <option value="PRICE_BELOW">PRICE_BELOW</option>
                    <option value="EARNINGS_EVENT">EARNINGS_EVENT</option>
                    <option value="RISK_LIMIT">RISK_LIMIT</option>
                    <option value="NEWS_KEYWORD">NEWS_KEYWORD</option>
                    <option value="FILING">FILING</option>
                    <option value="ESTIMATE_CHANGE">ESTIMATE_CHANGE</option>
                  </select>
                  <div className="flex gap-2">
                    <input
                      id="quick-alert"
                      type="text"
                      value={alertThreshold}
                      onChange={(e) => setAlertThreshold(e.target.value)}
                      placeholder="e.g. Quote > $250.00"
                      aria-label="Alert threshold condition"
                      className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <BellPlus className="w-3.5 h-3.5" /> Alert
                    </button>
                  </div>
                </div>
                {alertStatus && <p className="text-[11px] text-emerald-700">{alertStatus}</p>}
              </form>
            </div>
          </div>

          {/* Financials, Transcripts, ETF Holdings & Save Research Artifact */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-6">
              {instrument.transcriptSummary && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {instrument.transcriptSummary.period} Synthesis
                    </h2>
                    <span className="text-xs font-medium text-blue-800">
                      Guidance: {instrument.transcriptSummary.guidanceTone} · {instrument.transcriptSummary.date}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <div className="font-semibold text-slate-900">Management Highlights</div>
                    <ul className="list-disc pl-4 space-y-1">
                      {instrument.transcriptSummary.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-700">
                    <div className="font-semibold text-slate-900">Key Disclosed Risks</div>
                    <ul className="list-disc pl-4 space-y-1">
                      {instrument.transcriptSummary.risks.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {instrument.etfHoldings && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    ETF Look-Through Top Constituents ({instrument.symbol})
                  </h2>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">Symbol</th>
                        <th className="py-2">Issuer</th>
                        <th className="py-2">Sector</th>
                        <th className="py-2 text-right">Weight</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {instrument.etfHoldings.map((c) => (
                        <tr key={c.symbol}>
                          <td className="py-2 font-mono font-semibold text-blue-800">{c.symbol}</td>
                          <td className="py-2 text-slate-800">{c.name}</td>
                          <td className="py-2 text-slate-600">{c.sector}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{formatPct(c.weight)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {instrument.financials && instrument.financials.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Financial Statements Summary ($ Billions)
                  </h2>
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-sans">
                        <th className="py-2">Fiscal Period</th>
                        <th className="py-2 text-right">Revenue</th>
                        <th className="py-2 text-right">EBITDA</th>
                        <th className="py-2 text-right">Net Income</th>
                        <th className="py-2 text-right">Free Cash Flow</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {instrument.financials.map((f) => (
                        <tr key={f.period}>
                          <td className="py-2 font-sans font-semibold text-slate-800">{f.period}</td>
                          <td className="py-2 text-right">${f.revenueBn.toFixed(1)}B</td>
                          <td className="py-2 text-right">${f.ebitdaBn.toFixed(1)}B</td>
                          <td className="py-2 text-right">${f.netIncomeBn.toFixed(1)}B</td>
                          <td className="py-2 text-right text-emerald-700">${f.fcfBn.toFixed(1)}B</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {instrument.earningsHistory && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">Quarterly Earnings Surprise History</h2>
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 font-sans">
                        <th className="py-2">Quarter</th>
                        <th className="py-2 text-right">EPS Actual</th>
                        <th className="py-2 text-right">EPS Consensus</th>
                        <th className="py-2 text-right">Surprise</th>
                        <th className="py-2 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {instrument.earningsHistory.map((e) => (
                        <tr key={e.quarter}>
                          <td className="py-2 font-sans text-slate-800">{e.quarter}</td>
                          <td className="py-2 text-right">${e.epsActual.toFixed(2)}</td>
                          <td className="py-2 text-right text-slate-500">${e.epsEstimate.toFixed(2)}</td>
                          <td className="py-2 text-right text-emerald-700 font-medium">+{e.surprisePct.toFixed(2)}%</td>
                          <td className="py-2 text-right">${e.revenueBn.toFixed(1)}B</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {peerInstruments.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Sector Peer Comparison ({instrument.sector})
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2">Peer</th>
                          <th className="py-2 text-right">Mkt Cap</th>
                          <th className="py-2 text-right">P/E</th>
                          <th className="py-2 text-right">Rev Growth</th>
                          <th className="py-2 text-right">Gross Margin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {peerInstruments.map((peer) => (
                          <tr key={peer.symbol} className="hover:bg-slate-50">
                            <td className="py-2 font-sans">
                              <button
                                type="button"
                                onClick={() => onSelectSymbol(peer.symbol)}
                                className="font-mono font-semibold text-blue-800 hover:underline"
                              >
                                {peer.symbol}
                              </button>{' '}
                              <span className="text-slate-600">{peer.name}</span>
                            </td>
                            <td className="py-2 text-right">${peer.marketCapBn}B</td>
                            <td className="py-2 text-right">{peer.peRatio ? `${peer.peRatio.toFixed(1)}x` : '—'}</td>
                            <td className="py-2 text-right text-emerald-700">{formatPct(peer.revenueGrowthYoY, true)}</td>
                            <td className="py-2 text-right">{formatPct(peer.grossMargin)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Institutional Holders, Insiders + Save Research Artifact */}
            <div className="lg:col-span-5 space-y-6">
              {instrument.institutionalHolders && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">Top Institutional Holders</h2>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">Institution</th>
                        <th className="py-2 text-right">Shares (M)</th>
                        <th className="py-2 text-right">% Out</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {instrument.institutionalHolders.map((h) => (
                        <tr key={h.institution}>
                          <td className="py-2 font-sans text-slate-800">{h.institution}</td>
                          <td className="py-2 text-right">{h.sharesM.toFixed(1)}</td>
                          <td className="py-2 text-right">{h.pctOut.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {instrument.insiderTransactions && instrument.insiderTransactions.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">Recent Insider Transactions (Form 4)</h2>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2">Date / Executive</th>
                        <th className="py-2">Side</th>
                        <th className="py-2 text-right">Shares</th>
                        <th className="py-2 text-right">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {instrument.insiderTransactions.map((tx, idx) => (
                        <tr key={idx}>
                          <td className="py-2">
                            <div className="font-medium text-slate-800">{tx.insider} ({tx.role})</div>
                            <div className="text-[11px] font-mono text-slate-400">{tx.date}</div>
                          </td>
                          <td
                            className={`py-2 font-mono font-semibold ${
                              tx.side === 'Buy' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {tx.side.toUpperCase()}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums">{tx.shares.toLocaleString()}</td>
                          <td className="py-2 text-right font-mono tabular-nums">${tx.price.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <form onSubmit={handleCreateArtifact} className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Save Versioned Research Artifact ({instrument.symbol})
                </h2>
                <div>
                  <label htmlFor="art-title" className="block text-[11px] text-slate-500 mb-1">
                    Artifact Title
                  </label>
                  <input
                    id="art-title"
                    type="text"
                    required
                    value={artTitle}
                    onChange={(e) => setArtTitle(e.target.value)}
                    placeholder={`e.g. ${instrument.symbol} Q4 Margin & Portfolio Impact Note`}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="art-thesis" className="block text-[11px] text-slate-500 mb-1">
                    Investment Thesis & Evidence Summary
                  </label>
                  <textarea
                    id="art-thesis"
                    rows={3}
                    required
                    value={artThesis}
                    onChange={(e) => setArtThesis(e.target.value)}
                    placeholder="Capture valuation thesis, transcript takeaways, and mandate sizing view..."
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 inline-flex items-center gap-1.5"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" /> Save Research Artifact
                </button>
                {artStatus && <p className="text-xs text-emerald-700" role="status">{artStatus}</p>}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* EQUITY SCREENER */}
      {subTab === 'screener' && (
        <div className="bg-white border border-slate-200 rounded-md">
          <div className="px-5 py-3.5 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Multi-Asset Security Screener ({screenerRows.length} matches)
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={assetClassFilter}
                  onChange={(e) => {
                    setAssetClassFilter(e.target.value);
                    setActivePresetId('');
                  }}
                  aria-label="Filter screener by asset class"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="ALL">All Asset Classes</option>
                  <option value="EQUITY">Equity</option>
                  <option value="ETF">ETF</option>
                  <option value="FIXED_INCOME">Fixed Income</option>
                  <option value="INDEX">Index</option>
                  <option value="COMMODITY">Commodity</option>
                  <option value="CRYPTO">Crypto</option>
                </select>
                <select
                  value={sectorFilter}
                  onChange={(e) => {
                    setSectorFilter(e.target.value);
                    setActivePresetId('');
                  }}
                  aria-label="Filter screener by sector"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="ALL">All Sectors</option>
                  {sectors.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  value={ratingFilter}
                  onChange={(e) => {
                    setRatingFilter(e.target.value);
                    setActivePresetId('');
                  }}
                  aria-label="Filter screener by consensus rating"
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                >
                  <option value="ALL">All Consensus</option>
                  <option value="Strong Buy">Strong Buy</option>
                  <option value="Buy">Buy</option>
                  <option value="Hold">Hold</option>
                </select>
              </div>
            </div>

            {/* Saved Filter Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-1">Saved Views:</span>
                {savedPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                      activePresetId === p.id
                        ? 'bg-blue-50 border-blue-300 text-blue-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder="Save current filter preset..."
                  aria-label="New screener filter preset name"
                  className="px-2.5 py-1 text-xs border border-slate-300 rounded w-44"
                />
                <button
                  type="button"
                  disabled={!newPresetName.trim()}
                  onClick={handleSavePreset}
                  className="px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  Save Preset
                </button>
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Ticker</th>
                  <th className="py-2.5 px-4">Sector</th>
                  <th className="py-2.5 px-4 text-right">Last Price</th>
                  <th className="py-2.5 px-4 text-right">Mkt Cap ($B)</th>
                  <th className="py-2.5 px-4 text-right">P/E</th>
                  <th className="py-2.5 px-4 text-right">Rev Growth</th>
                  <th className="py-2.5 px-4 text-right">Gross Margin</th>
                  <th className="py-2.5 px-4">Consensus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {screenerRows.map((i) => {
                  const q = data.quotes[i.symbol];
                  return (
                    <tr key={i.instrumentId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSymbol(i.symbol);
                            setSubTab('security');
                          }}
                          className="font-mono font-semibold text-blue-800 hover:underline"
                        >
                          {i.symbol}
                        </button>
                        <span className="text-slate-500 ml-2">{i.name}</span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{i.sector}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {q ? formatCurrency(q.price, q.currency) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">${i.marketCapBn}B</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {i.peRatio ? `${i.peRatio.toFixed(1)}x` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatPct(i.revenueGrowthYoY, true)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatPct(i.grossMargin)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-800">{i.consensusRating}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* NEWS & FILINGS REPOSITORY (CLEARANCE SCOPED) */}
      {subTab === 'filings' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-md px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Licensed News, Earnings Transcripts & Research Memos
              </h2>
              <p className="text-xs text-slate-500">
                Filtered to active clearance (<strong className="font-mono">{data.activeUser.attributes.clearance}</strong>). Restricted documents require elevated clearance.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded">
              <button
                type="button"
                onClick={() => setFilingsScope('ALL')}
                className={`px-3 py-1 text-xs font-medium rounded ${
                  filingsScope === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All Permitted ({data.documents.length})
              </button>
              <button
                type="button"
                onClick={() => setFilingsScope('SYMBOL')}
                className={`px-3 py-1 text-xs font-medium rounded ${
                  filingsScope === 'SYMBOL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {instrument.symbol} Focus
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDocFormOpen((v) => !v)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> {docFormOpen ? 'Close Uploader' : 'Ingest Licensed Document'}
            </button>
          </div>

          {docMsg && (
            <div role="status" className="px-4 py-2 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded">
              {docMsg}
            </div>
          )}

          {docFormOpen && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setDocMsg(null);
                try {
                  await onIngestDocument({
                    title: docTitle,
                    symbol: instrument.symbol,
                    docType,
                    classification: docClass,
                    licenseBasis: docLicense,
                    content: docContent,
                  });
                  setDocMsg(`Malware-scanned, chunked & indexed "${docTitle}" (${docClass} · ${docLicense}).`);
                  setDocTitle('');
                  setDocContent('');
                  setDocFormOpen(false);
                } catch (err) {
                  setDocMsg(err instanceof Error ? err.message : 'Document ingestion failed.');
                }
              }}
              className="bg-white border border-slate-200 rounded-md p-5 space-y-3 text-xs"
            >
              <div className="font-semibold text-slate-900">
                Ingest & Vectorize Research Document ({instrument.symbol})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="doc-title-input" className="block text-[11px] text-slate-500 mb-1">
                    Document Title
                  </label>
                  <input
                    id="doc-title-input"
                    type="text"
                    required
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder={`e.g. ${instrument.symbol} Channel Check & Supply Brief`}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="doc-class-select" className="block text-[11px] text-slate-500 mb-1">
                    Classification & Clearance
                  </label>
                  <select
                    id="doc-class-select"
                    value={docClass}
                    onChange={(e) => setDocClass(e.target.value as Classification)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="INTERNAL">INTERNAL</option>
                    <option value="CONFIDENTIAL">CONFIDENTIAL</option>
                    <option value="RESTRICTED">RESTRICTED</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="doc-license-select" className="block text-[11px] text-slate-500 mb-1">
                    License / AI Indexing Basis
                  </label>
                  <select
                    id="doc-license-select"
                    value={docLicense}
                    onChange={(e) => setDocLicense(e.target.value as LicenseBasis)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="AI_RETRIEVABLE">AI_RETRIEVABLE (Copilot Indexed)</option>
                    <option value="INTERNAL_DISPLAY_ONLY">INTERNAL_DISPLAY_ONLY (AI Blocked)</option>
                    <option value="CLIENT_REPORTABLE">CLIENT_REPORTABLE</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="doc-type-select" className="block text-[11px] text-slate-500 mb-1">
                    Document Type
                  </label>
                  <select
                    id="doc-type-select"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as ResearchDocument['docType'])}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="INTERNAL_MEMO">INTERNAL_MEMO</option>
                    <option value="EARNINGS_TRANSCRIPT">EARNINGS_TRANSCRIPT</option>
                    <option value="FILING">FILING</option>
                    <option value="MACRO_BRIEF">MACRO_BRIEF</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="doc-content-input" className="block text-[11px] text-slate-500 mb-1">
                    Body Excerpt (Chunked for Retrieval)
                  </label>
                  <textarea
                    id="doc-content-input"
                    required
                    rows={2}
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder="Paste vetted research memo or transcript excerpt..."
                    className="w-full px-3 py-1.5 border border-slate-300 rounded"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800"
              >
                Scan, Chunk & Index Document
              </button>
            </form>
          )}

          <div className="space-y-3">
            {visibleDocuments.map((doc) => (
              <div key={doc.documentId} className="bg-white border border-slate-200 rounded-md p-5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-500">
                  <span>
                    {doc.documentId} · {doc.docType} · {doc.classification} · {doc.publishedAt}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className={doc.aiRetrievable ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                      {doc.licenseBasis} · {doc.aiRetrievable ? 'AI_INDEXED' : 'DISPLAY_ONLY'}
                    </span>
                    {!data.activeUser.roles.includes('read_only_viewer') && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteDocument(doc.documentId);
                          setDocMsg(`Purged ${doc.documentId} and removed all chunks under 15m deletion SLA.`);
                        }}
                        className="text-red-700 hover:underline inline-flex items-center gap-1 font-sans text-[11px]"
                        title="Remove from vector index within 15m deletion SLA"
                      >
                        <Trash2 className="w-3 h-3" /> Purge
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-800 shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900">{doc.title}</h3>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded bg-slate-50">
                  {doc.chunks.map((chk) => (
                    <div key={chk.chunkId} className="p-3 space-y-1">
                      <div className="font-mono text-[10px] text-slate-500">
                        Chunk {chk.chunkId} ({chk.locator}) · Source: {doc.sourceSystem}
                      </div>
                      <p className="text-slate-800 leading-relaxed">{chk.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MACRO & WATCHLIST */}
      {subTab === 'macro' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {data.macroSeries.map((m) => (
              <div key={m.seriesId} className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
                <div className="text-[11px] text-slate-500 font-mono">
                  {m.country} · {m.source}
                </div>
                <div className="text-xs font-semibold text-slate-900">{m.indicator}</div>
                <div className="flex items-baseline justify-between">
                  <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                    {m.latestValue}{m.unit}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">Prior: {m.priorValue}{m.unit}</span>
                </div>
                <MacroSparkChart history={m.history} unit={m.unit} />
              </div>
            ))}
          </div>

          {/* US Treasury Yield Curve */}
          <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  U.S. Treasury Benchmark Yield Curve (3M – 30Y)
                </h2>
                <p className="text-xs text-slate-500">
                  Spot sovereign curve vs prior month-end · Used for Fixed Income duration shock & discount rate attribution
                </p>
              </div>
              <span className="text-xs font-mono text-slate-600">
                2s10s Spread:{' '}
                <strong className="text-emerald-700">
                  +{Math.round(
                    ((data.yieldCurve.find((y) => y.tenor === '10Y')?.yieldPct ?? 4.18) -
                      (data.yieldCurve.find((y) => y.tenor === '2Y')?.yieldPct ?? 4.12)) *
                      100
                  )}{' '}
                  bps
                </strong>
              </span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-7">
                <YieldCurveChart points={data.yieldCurve} />
              </div>
              <div className="lg:col-span-5 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-sans text-slate-500">
                      <th className="py-1.5 px-2">Tenor</th>
                      <th className="py-1.5 px-2 text-right">Spot (%)</th>
                      <th className="py-1.5 px-2 text-right">Prior Close</th>
                      <th className="py-1.5 px-2 text-right">Chg (bps)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.yieldCurve.map((pt) => {
                      const chgBps = pt.changeBps;
                      return (
                        <tr key={pt.tenor}>
                          <td className="py-1.5 px-2 font-semibold text-slate-800">{pt.tenor}</td>
                          <td className="py-1.5 px-2 text-right text-blue-800 font-semibold">{pt.yieldPct.toFixed(2)}%</td>
                          <td className="py-1.5 px-2 text-right text-slate-500">{pt.priorDayPct.toFixed(2)}%</td>
                          <td className={`py-1.5 px-2 text-right ${chgBps >= 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {chgBps >= 0 ? `+${chgBps}` : chgBps}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Configured Watchlist Alerts</h2>
                {alertStatus && (
                  <p role="status" className="text-[11px] text-emerald-700 mt-0.5">
                    {alertStatus}
                  </p>
                )}
              </div>
              {onEvaluateAlerts && (
                <button
                  type="button"
                  disabled={evalAlertsBusy}
                  onClick={async () => {
                    setEvalAlertsBusy(true);
                    try {
                      const out = await onEvaluateAlerts();
                      setAlertStatus(
                        `Evaluated ${data.alerts.length} watchlist rule(s): ${out.triggeredCount} triggered against live market quotes and compliance breaches.`
                      );
                    } finally {
                      setEvalAlertsBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {evalAlertsBusy ? 'Evaluating...' : 'Evaluate Watchlist Rules'}
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {data.alerts.map((a) => (
                <div key={a.alertId} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-mono font-semibold text-blue-800">{a.symbol}</span>
                    <span className="text-slate-500 mx-2">·</span>
                    <span className="font-mono text-slate-600">{a.conditionType}</span>
                    <span className="text-slate-500 mx-2">·</span>
                    <span className="font-medium text-slate-800">{a.thresholdLabel}</span>
                    <div className="text-slate-600 mt-0.5">{a.message}</div>
                  </div>
                  <span
                    className={`font-mono font-semibold ${
                      a.triggered ? 'text-amber-700' : 'text-slate-500'
                    }`}
                  >
                    {a.triggered ? 'TRIGGERED' : 'MONITORING'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* RESEARCH ARTIFACTS (VERSIONED, REVIEWABLE & COMMENTABLE) */}
      {subTab === 'artifacts' && (
        <div className="space-y-4">
          {artFeedback && (
            <div
              role="status"
              className={`px-4 py-2.5 text-xs rounded border ${
                artFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {artFeedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.artifacts.map((art) => (
              <div key={art.artifactId} className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                  <span>
                    {art.symbol} · v{art.version} · Snapshot ${art.snapshotQuotePrice.toFixed(2)}
                  </span>
                  <span
                    className={`font-semibold ${
                      art.status === 'APPROVED' ? 'text-emerald-700' : 'text-blue-800'
                    }`}
                  >
                    {art.status}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{art.title}</h3>

                {editingArtId === art.artifactId ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={editingThesis}
                      onChange={(e) => setEditingThesis(e.target.value)}
                      className="w-full p-2.5 text-xs border border-slate-300 rounded"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await onBumpArtifactVersion(art.artifactId, editingThesis);
                            setEditingArtId(null);
                            setArtFeedback({
                              type: 'ok',
                              text: `Published ${art.artifactId} v${art.version + 1}.`,
                            });
                          } catch (err) {
                            setArtFeedback({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Version update failed.',
                            });
                          }
                        }}
                        className="px-3 py-1 text-xs font-semibold text-white bg-blue-800 rounded"
                      >
                        Publish v{art.version + 1}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingArtId(null)}
                        className="px-3 py-1 text-xs text-slate-600 border border-slate-300 rounded"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-700 leading-relaxed">{art.thesis}</p>
                )}

                <div className="text-[11px] text-slate-500">
                  Author: {art.author} · Portfolios: {art.linkedPortfolios.join(', ') || 'Firmwide'}
                  {art.reviewer ? ` · Reviewed by ${art.reviewer}` : ''}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingArtId(art.artifactId);
                      setEditingThesis(art.thesis);
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded hover:bg-slate-100 inline-flex items-center gap-1"
                  >
                    <GitCommitHorizontal className="w-3 h-3" /> New Version
                  </button>
                  {art.status !== 'APPROVED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        setArtFeedback(null);
                        try {
                          await onReviewArtifact(art.artifactId, 'APPROVED');
                          setArtFeedback({
                            type: 'ok',
                            text: `Approved ${art.artifactId} v${art.version} for Investment Committee Pack.`,
                          });
                        } catch (err) {
                          setArtFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Approval denied.',
                          });
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Approve for IC
                    </button>
                  )}
                </div>

                {/* Comments Thread */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  {(art.comments ?? []).map((c) => (
                    <div key={c.commentId} className="bg-slate-50 border border-slate-200 rounded p-2 text-[11px]">
                      <div className="flex items-center justify-between text-slate-500">
                        <strong className="text-slate-800">{c.author} ({c.role})</strong>
                        <span className="font-mono">{formatDateTime(c.timestamp)}</span>
                      </div>
                      <div className="text-slate-700 mt-0.5">{c.text}</div>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commentDrafts[art.artifactId] ?? ''}
                      onChange={(e) =>
                        setCommentDrafts((prev) => ({ ...prev, [art.artifactId]: e.target.value }))
                      }
                      placeholder="Add IC / PM review comment..."
                      aria-label={`Comment on ${art.artifactId}`}
                      className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded"
                    />
                    <button
                      type="button"
                      disabled={!(commentDrafts[art.artifactId] ?? '').trim()}
                      onClick={async () => {
                        const text = commentDrafts[art.artifactId]?.trim();
                        if (!text) return;
                        await onCommentArtifact(art.artifactId, text);
                        setCommentDrafts((prev) => ({ ...prev, [art.artifactId]: '' }));
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <MessageSquarePlus className="w-3 h-3" /> Comment
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
