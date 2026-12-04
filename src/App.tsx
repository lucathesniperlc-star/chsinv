import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Briefcase,
  Database,
  KeyRound,
  Layers,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { globalWorkspaceSearch, GlobalSearchHit } from './domain/policyEngine';
import {
  ApprovalCategory,
  AuthSessionInfo,
  BatchScenarioRunResult,
  Classification,
  CopilotResponse,
  CopilotWorkspaceMode,
  DataSourceHealth,
  ExecutionAlgo,
  OmsDispatchReceipt,
  OptimizationConstraints,
  OptimizationResult,
  Role,
  ScenarioRunResult,
  StressScenario,
  WatchlistAlert,
  WhatIfTrade,
} from './domain/types';
import { WorkspaceData, WorkspaceTab } from './types/workspace';
import { MorningReviewView } from './components/MorningReviewView';
import { PortfolioSubTab, PortfoliosView } from './components/PortfoliosView';
import { PrivateMarketsView } from './components/PrivateMarketsView';
import { ResearchView } from './components/ResearchView';
import { RiskStudioView } from './components/RiskStudioView';
import { ComplianceView } from './components/ComplianceView';
import { CopilotView } from './components/CopilotView';
import { GovernanceView } from './components/GovernanceView';

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'morning', label: 'Morning Review', icon: LayoutDashboard },
  { id: 'portfolios', label: 'Portfolios', icon: Briefcase },
  { id: 'private_markets', label: 'Private Markets', icon: Layers },
  { id: 'research', label: 'Research', icon: BarChart3 },
  { id: 'risk', label: 'Risk Studio', icon: Activity },
  { id: 'compliance', label: 'Compliance', icon: ShieldCheck },
  { id: 'copilot', label: 'Ask C&S Copilot', icon: Sparkles },
  { id: 'governance', label: 'Data & Governance', icon: Database },
];

export default function App() {
  const [activeUserId, setActiveUserId] = useState<string>('usr_priya');
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('morning');
  const [portfoliosSubTab, setPortfoliosSubTab] = useState<PortfolioSubTab>('holdings');
  const [externalWhatIfTrades, setExternalWhatIfTrades] = useState<{
    portfolioId: string;
    trades: WhatIfTrade[];
    nonce: number;
  } | null>(null);
  const [researchSubTab, setResearchSubTab] = useState<'security' | 'screener' | 'filings' | 'macro' | 'artifacts'>('security');
  const [selectedPortfolioId, setSelectedPortfolioId] = useState<string>('pf_456');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('AAPL');
  const [globalSearch, setGlobalSearch] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [ssoModalOpen, setSsoModalOpen] = useState(false);
  const [ssoBusy, setSsoBusy] = useState(false);

  const apiFetch = useCallback(
    async <T,>(url: string, options: RequestInit = {}, overrideUserId?: string): Promise<T> => {
      const uid = overrideUserId ?? activeUserId;
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': uid,
          ...(options.headers || {}),
        },
      });
      const json = await res.json();
      if (!res.ok) {
        const errMsg = json?.error?.message || `Request failed (${res.status})`;
        throw new Error(errMsg);
      }
      return json as T;
    },
    [activeUserId]
  );

  const refreshWorkspace = useCallback(
    async (overrideUserId?: string) => {
      try {
        setLoadError(null);
        const ws = await apiFetch<WorkspaceData>('/api/workspace', {}, overrideUserId);
        setData(ws);
        // Ensure selectedPortfolioId points to an entitled portfolio if current becomes inaccessible
        const entitled = ws.portfolioCatalog.filter((p) => p.entitled);
        if (
          entitled.length > 0 &&
          !entitled.some((p) => p.entitled && p.portfolio.portfolioId === selectedPortfolioId)
        ) {
          setSelectedPortfolioId(entitled[0].entitled ? entitled[0].portfolio.portfolioId : 'pf_456');
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Failed to load C&S workspace.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch, selectedPortfolioId]
  );

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  const handleSwitchPersona = async (nextUserId: string) => {
    await apiFetch('/api/auth/switch', {
      method: 'POST',
      body: JSON.stringify({ userId: nextUserId }),
    });
    setActiveUserId(nextUserId);
    await refreshWorkspace(nextUserId);
  };

  const handleVerifyRestrictedAccess = async (portfolioId: string): Promise<string> => {
    try {
      const res = await apiFetch<{
        decision: { decision: 'ALLOW' | 'DENY'; reason: string; policyVersion: string };
      }>('/api/authorization/evaluate', {
        method: 'POST',
        body: JSON.stringify({ portfolioId, action: 'READ' }),
      });
      await refreshWorkspace();
      return `${res.decision.decision} (${res.decision.policyVersion}): ${res.decision.reason}`;
    } catch (err) {
      await refreshWorkspace();
      return err instanceof Error ? `DENY: ${err.message}` : 'Denied';
    }
  };

  const handleOpenSecurity = (symbol: string) => {
    setSelectedSymbol(symbol);
    setResearchSubTab('security');
    setActiveTab('research');
    setGlobalSearch('');
  };

  const handleOpenSearchHit = (hit: GlobalSearchHit) => {
    if (hit.entityType === 'PRIVATE_FUND') {
      setActiveTab('private_markets');
      setGlobalSearch('');
      return;
    }
    if (hit.symbol) setSelectedSymbol(hit.symbol);
    if (hit.entityType === 'MACRO') setResearchSubTab('macro');
    else if (hit.entityType === 'DOCUMENT') setResearchSubTab('filings');
    else if (hit.entityType === 'ARTIFACT') setResearchSubTab('artifacts');
    else setResearchSubTab('security');
    setActiveTab('research');
    setGlobalSearch('');
  };

  const globalMatches = useMemo(() => {
    if (!data || !globalSearch.trim()) return [];
    return globalWorkspaceSearch(globalSearch, data.activeUser, {
      instruments: data.instruments,
      macroSeries: data.macroSeries,
      documents: data.documents,
      artifacts: data.artifacts,
      privateFunds: data.privateFunds,
    });
  }, [data, globalSearch]);

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Morning Review';

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-xs font-mono text-slate-600">
          Initializing C&S Investment Intelligence Workspace...
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-md p-6 max-w-md space-y-3">
          <h1 className="text-base font-semibold text-red-800">Workspace Initialization Error</h1>
          <p className="text-xs text-slate-600">{loadError || 'Unknown error'}</p>
          <button
            type="button"
            onClick={() => refreshWorkspace()}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Left Sidebar (248px) */}
      <aside className="hidden lg:flex lg:flex-col w-62 shrink-0 bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('morning')}
            className="text-base font-bold tracking-tight text-slate-900 font-display whitespace-nowrap"
          >
            C&S Workspace
          </button>
        </div>

        <nav aria-label="Primary Workspace Navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-900 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-800' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-[11px] text-slate-500 space-y-1">
          <div className="font-semibold text-slate-700">{data.activeUser.name}</div>
          <div>{data.activeUser.title}</div>
          <div className="font-mono text-slate-400">
            Clearance: {data.activeUser.attributes.clearance}
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">C&S Workspace</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium rounded-md ${
                      active ? 'bg-blue-50 text-blue-900 font-semibold' : 'text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div
            className="flex-1 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* 3-Zone Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 sm:gap-6 shrink-0">
          {/* Zone 1: Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 border border-slate-200 rounded"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 whitespace-nowrap truncate">
              <span className="hidden sm:inline">C&S / </span>
              <strong className="text-slate-900 font-semibold">{activeNavLabel}</strong>
            </div>
          </div>

          {/* Zone 2: Global Search */}
          <div className="relative flex-1 max-w-md hidden sm:block">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search ticker, ISIN, macro, filings, artifacts..."
              aria-label="Global workspace search"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
            {globalSearch.trim() && (
              <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-30 max-h-80 overflow-y-auto divide-y divide-slate-100">
                {globalMatches.length === 0 ? (
                  <div className="p-3 text-xs text-slate-500">No workspace entities matched "{globalSearch}"</div>
                ) : (
                  globalMatches.map((hit) => (
                    <button
                      key={`${hit.entityType}-${hit.id}`}
                      type="button"
                      onClick={() => handleOpenSearchHit(hit)}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0 truncate">
                        <strong className="font-semibold text-blue-800">{hit.title}</strong>
                        <span className="block text-[11px] text-slate-500 truncate">{hit.subtitle}</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">{hit.badge}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Zone 3: Enterprise SSO/MFA & Active Persona Switcher */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {(() => {
              const isPrivileged =
                data.activeUser.roles.includes('administrator') ||
                data.activeUser.roles.includes('compliance_officer');
              const mfaMissingPriv = isPrivileged && !data.authSession.mfaVerified;
              return (
                <button
                  type="button"
                  onClick={() => setSsoModalOpen(true)}
                  aria-label="Enterprise SSO & MFA Session Controls"
                  className={`px-2.5 py-1.5 text-[11px] font-mono rounded-md border inline-flex items-center gap-1.5 whitespace-nowrap ${
                    data.authSession.mfaVerified
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : mfaMissingPriv
                      ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">
                    {data.authSession.protocol.startsWith('SAML') ? 'SAML 2.0' : 'OIDC'} ·{' '}
                  </span>
                  {data.authSession.mfaVerified
                    ? 'MFA Verified'
                    : mfaMissingPriv
                    ? 'MFA Required'
                    : 'SSO / MFA'}
                </button>
              );
            })()}
            <label htmlFor="persona-switcher" className="sr-only">
              Active User Persona
            </label>
            <select
              id="persona-switcher"
              value={activeUserId}
              onChange={(e) => handleSwitchPersona(e.target.value)}
              className="max-w-[160px] sm:max-w-none truncate px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700 whitespace-nowrap"
            >
              {data.personas.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name} ({p.title})
                </option>
              ))}
            </select>
          </div>
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1400px] w-full mx-auto">
          {activeTab === 'morning' && (
            <MorningReviewView
              data={data}
              selectedPortfolioId={selectedPortfolioId}
              onSelectPortfolio={setSelectedPortfolioId}
              onNavigateTab={setActiveTab}
              onOpenSecurity={handleOpenSecurity}
              onVerifyRestrictedAccess={handleVerifyRestrictedAccess}
            />
          )}

          {activeTab === 'portfolios' && (
            <PortfoliosView
              data={data}
              selectedPortfolioId={selectedPortfolioId}
              onSelectPortfolio={setSelectedPortfolioId}
              onOpenSecurity={handleOpenSecurity}
              activeSubTab={portfoliosSubTab}
              onChangeSubTab={setPortfoliosSubTab}
              externalWhatIfTrades={externalWhatIfTrades}
              onSubmitProposal={async (portfolioId: string, trades: WhatIfTrade[]) => {
                await apiFetch('/api/proposals', {
                  method: 'POST',
                  body: JSON.stringify({ portfolioId, trades }),
                });
                await refreshWorkspace();
              }}
              onTransitionProposal={async (
                proposalId: string,
                actionType: string,
                rationale?: string,
                revisedTrades?: WhatIfTrade[]
              ) => {
                await apiFetch(`/api/proposals/${proposalId}/transition`, {
                  method: 'POST',
                  body: JSON.stringify({ actionType, rationale, trades: revisedTrades }),
                });
                await refreshWorkspace();
              }}
              onImportCsv={async (portfolioId: string, csvText: string) => {
                const res = await apiFetch<{
                  appliedCount: number;
                  quarantinedCount: number;
                  datasetVersion: string;
                }>(`/api/portfolios/${portfolioId}/import-csv`, {
                  method: 'POST',
                  body: JSON.stringify({ csvText }),
                });
                await refreshWorkspace();
                return res;
              }}
              onExportPortfolio={async (portfolioId: string, format: 'CSV' | 'EXCEL' | 'JSON') => {
                const res = await apiFetch<{ filename: string; mimeType?: string; content: string }>(
                  '/api/export',
                  {
                    method: 'POST',
                    body: JSON.stringify({ portfolioId, format }),
                  }
                );
                await refreshWorkspace();
                return res;
              }}
              onGenerateCommitteePack={async (portfolioId: string, params) => {
                const res = await apiFetch<{ committeePack: import('./domain/types').CommitteePackSummary }>(
                  '/api/reports/committee-pack',
                  {
                    method: 'POST',
                    body: JSON.stringify({ portfolioId, ...(params || {}) }),
                  }
                );
                await refreshWorkspace();
                return res.committeePack;
              }}
              onScheduleReport={async (payload) => {
                await apiFetch('/api/reports/scheduled', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onDispatchOms={async (payload: {
                proposalId: string;
                omsChannel: OmsDispatchReceipt['omsChannel'];
                broker: string;
                algo: ExecutionAlgo;
              }) => {
                const res = await apiFetch<{ receipt: OmsDispatchReceipt }>('/api/oms/dispatch', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
                return res.receipt;
              }}
            />
          )}

          {activeTab === 'private_markets' && (
            <PrivateMarketsView
              data={data}
              onPostCashflow={async (payload) => {
                await apiFetch('/api/private-markets/cashflows', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onCreateCreditDeal={async (payload) => {
                await apiFetch('/api/private-markets/credit-deals', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
            />
          )}

          {activeTab === 'research' && (
            <ResearchView
              data={data}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              activeSubTab={researchSubTab}
              onChangeSubTab={setResearchSubTab}
              onSaveArtifact={async (payload) => {
                await apiFetch('/api/artifacts', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onBumpArtifactVersion={async (artifactId, thesis) => {
                await apiFetch(`/api/artifacts/${artifactId}/version`, {
                  method: 'POST',
                  body: JSON.stringify({ thesis }),
                });
                await refreshWorkspace();
              }}
              onReviewArtifact={async (artifactId, status) => {
                await apiFetch(`/api/artifacts/${artifactId}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ status }),
                });
                await refreshWorkspace();
              }}
              onCommentArtifact={async (artifactId, text) => {
                await apiFetch(`/api/artifacts/${artifactId}/comment`, {
                  method: 'POST',
                  body: JSON.stringify({ text }),
                });
                await refreshWorkspace();
              }}
              onCreateAlert={async (payload: {
                symbol: string;
                conditionType: WatchlistAlert['conditionType'];
                thresholdLabel: string;
              }) => {
                await apiFetch('/api/alerts', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onIngestDocument={async (payload) => {
                await apiFetch('/api/research/documents', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onDeleteDocument={async (documentId) => {
                await apiFetch(`/api/research/documents/${documentId}`, {
                  method: 'DELETE',
                });
                await refreshWorkspace();
              }}
              onEvaluateAlerts={async () => {
                const res = await apiFetch<{ triggeredCount: number }>('/api/alerts/evaluate', {
                  method: 'POST',
                  body: JSON.stringify({}),
                });
                await refreshWorkspace();
                return res;
              }}
            />
          )}

          {activeTab === 'risk' && (
            <RiskStudioView
              data={data}
              selectedPortfolioId={selectedPortfolioId}
              onSelectPortfolio={setSelectedPortfolioId}
              onRunScenario={async ({
                portfolioId,
                scenarioVersionId,
                customShocks,
                includeProposedProposal,
              }) => {
                const activeProp = includeProposedProposal
                  ? data.proposals.find((p) => p.portfolioId === portfolioId)
                  : undefined;
                const res = await apiFetch<{
                  currentResult: ScenarioRunResult;
                  historicalResult: ScenarioRunResult;
                  proposedResult: ScenarioRunResult | null;
                }>('/api/risk/scenario', {
                  method: 'POST',
                  body: JSON.stringify({
                    portfolioId,
                    scenarioVersionId,
                    customShocks,
                    whatIfTrades: activeProp?.trades ?? [],
                  }),
                });
                await refreshWorkspace();
                return res;
              }}
              onRunBatchScenario={async ({ scenarioVersionId, customShocks }) => {
                const res = await apiFetch<{
                  batchResult: BatchScenarioRunResult;
                  skippedRestrictedIds: string[];
                }>('/api/risk/batch-scenario', {
                  method: 'POST',
                  body: JSON.stringify({ scenarioVersionId, customShocks }),
                });
                await refreshWorkspace();
                return res;
              }}
              onSaveScenario={async (payload) => {
                const res = await apiFetch<{ scenario: StressScenario }>('/api/risk/scenarios', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
                return res.scenario;
              }}
              onOptimizePortfolio={async ({
                portfolioId,
                constraints,
              }: {
                portfolioId: string;
                constraints: OptimizationConstraints;
              }) => {
                const res = await apiFetch<{ optimization: OptimizationResult }>('/api/risk/optimize', {
                  method: 'POST',
                  body: JSON.stringify({ portfolioId, constraints }),
                });
                await refreshWorkspace();
                return res.optimization;
              }}
              onSendOptimizedTradesToWhatIf={(portfolioId, trades) => {
                setSelectedPortfolioId(portfolioId);
                setExternalWhatIfTrades({ portfolioId, trades, nonce: Date.now() });
                setPortfoliosSubTab('whatif');
                setActiveTab('portfolios');
              }}
            />
          )}

          {activeTab === 'compliance' && (
            <ComplianceView
              data={data}
              onDecideApproval={async (approvalId, approve, note) => {
                await apiFetch(`/api/approvals/${approvalId}/decision`, {
                  method: 'POST',
                  body: JSON.stringify({ approve, note }),
                });
                await refreshWorkspace();
              }}
              onEscalateApproval={async (approvalId, escalatedTo) => {
                await apiFetch(`/api/approvals/${approvalId}/escalate`, {
                  method: 'POST',
                  body: JSON.stringify({ escalatedTo }),
                });
                await refreshWorkspace();
              }}
              onRequestApproval={async (payload: {
                category: ApprovalCategory;
                title: string;
                portfolioId: string;
                payloadSummary: string;
                impact?: 'HIGH' | 'MEDIUM';
              }) => {
                await apiFetch('/api/approvals/request', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onRunComplianceSweep={async () => {
                const res = await apiFetch<{ checkedPortfolios: number; breachFindingsCount: number }>(
                  '/api/compliance/sweep',
                  {
                    method: 'POST',
                    body: JSON.stringify({}),
                  }
                );
                await refreshWorkspace();
                return res;
              }}
              onResolveBreach={async (breachId: string, rationale: string) => {
                await apiFetch(`/api/compliance/breaches/${breachId}/resolve`, {
                  method: 'POST',
                  body: JSON.stringify({ rationale }),
                });
                await refreshWorkspace();
              }}
              onPublishRuleVersion={async (payload) => {
                await apiFetch('/api/compliance/rules', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onManageRestrictedList={async (payload) => {
                await apiFetch('/api/compliance/restricted-list', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
            />
          )}

          {activeTab === 'copilot' && (
            <CopilotView
              data={data}
              selectedPortfolioId={selectedPortfolioId}
              onAskCopilot={async (payload: {
                message: string;
                portfolioId?: string;
                modelTier?: CopilotResponse['modelTier'];
                residencyRegion?: string;
                mode?: CopilotWorkspaceMode;
              }) => {
                const res = await apiFetch<{ copilot: CopilotResponse }>('/api/copilot/ask', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
                return res.copilot;
              }}
              onSubmitFeedback={async (messageId, rating, note) => {
                await apiFetch('/api/copilot/feedback', {
                  method: 'POST',
                  body: JSON.stringify({ messageId, rating, note }),
                });
                await refreshWorkspace();
              }}
              onSaveAsArtifact={async (payload) => {
                await apiFetch('/api/artifacts', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'governance' && (
            <GovernanceView
              data={data}
              onRemediateException={async (exceptionId, note) => {
                await apiFetch(`/api/data-exceptions/${exceptionId}/remediate`, {
                  method: 'POST',
                  body: JSON.stringify({ note }),
                });
                await refreshWorkspace();
              }}
              onRequestApproval={async (payload: {
                category: ApprovalCategory;
                title: string;
                portfolioId: string;
                payloadSummary: string;
                metadata?: Record<string, string>;
              }) => {
                await apiFetch('/api/approvals/request', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onUpdateEntitlement={async (targetUserId, portfolioId, grant, expiresInHours) => {
                await apiFetch('/api/admin/entitlements', {
                  method: 'POST',
                  body: JSON.stringify({ targetUserId, portfolioId, grant, expiresInHours }),
                });
                await refreshWorkspace();
              }}
              onUpdateRole={async (payload: {
                targetUserId: string;
                role?: Role;
                clearance?: Classification;
                canExport?: boolean;
                delegatedAdmin?: boolean;
              }) => {
                await apiFetch('/api/admin/roles', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await refreshWorkspace();
              }}
              onAttestAccessReview={async (attestationNote?: string) => {
                await apiFetch('/api/admin/access-review', {
                  method: 'POST',
                  body: JSON.stringify({ attestationNote }),
                });
                await refreshWorkspace();
              }}
              onToggleSourceStatus={async (sourceId: string, status: DataSourceHealth['status']) => {
                await apiFetch(`/api/governance/sources/${sourceId}/status`, {
                  method: 'POST',
                  body: JSON.stringify({ status }),
                });
                await refreshWorkspace();
              }}
              onProcessCorporateAction={async (actionId) => {
                await apiFetch(`/api/corporate-actions/${actionId}/process`, {
                  method: 'POST',
                  body: JSON.stringify({}),
                });
                await refreshWorkspace();
              }}
              onReplayEvent={async (eventId) => {
                await apiFetch(`/api/governance/events/${eventId}/replay`, {
                  method: 'POST',
                  body: JSON.stringify({}),
                });
                await refreshWorkspace();
              }}
              onUpdateTenantTier={async (tenantTier: AuthSessionInfo['tenantTier']) => {
                await apiFetch('/api/governance/tenant-tier', {
                  method: 'POST',
                  body: JSON.stringify({ tenantTier }),
                });
                await refreshWorkspace();
              }}
              onRunAiEval={async () => {
                await apiFetch('/api/governance/ai-eval', {
                  method: 'POST',
                  body: JSON.stringify({}),
                });
                await refreshWorkspace();
              }}
              onVerifyMfa={async () => {
                await apiFetch('/api/auth/mfa', {
                  method: 'POST',
                  body: JSON.stringify({ method: 'FIDO2_WEBAUTHN' }),
                });
                await refreshWorkspace();
              }}
              onExportTenantExit={async () => {
                const res = await apiFetch<{
                  filename: string;
                  content: string;
                  bundleSummary: { exportId: string; strippedVendorFeeds: number };
                }>('/api/governance/tenant-exit');
                await refreshWorkspace();
                return res;
              }}
              onEvaluateExcelUdf={async (formula) => {
                const res = await apiFetch<{
                  result: {
                    formula: string;
                    fnName: string;
                    entitled: boolean;
                    displayValue: string;
                    numericValue?: number;
                    unit?: string;
                    asOfDate: string;
                    reason: string;
                  };
                }>('/api/excel/udf', {
                  method: 'POST',
                  body: JSON.stringify({ formula }),
                });
                await refreshWorkspace();
                return res.result;
              }}
            />
          )}
        </main>
      </div>

      {/* Enterprise SSO & Step-Up MFA Modal */}
      {ssoModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sso-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-md shadow-xl max-w-lg w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 id="sso-modal-title" className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-blue-800" /> Enterprise Federation & Step-Up MFA
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  OIDC / SAML 2.0 session claims, short-lived JWT rotation, and hardware MFA attestation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSsoModalOpen(false)}
                aria-label="Close SSO modal"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3.5 space-y-1.5 font-mono text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">Subject:</span>
                <span className="text-slate-900 font-semibold">{data.activeUser.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Protocol:</span>
                <span className="text-blue-800 font-semibold">{data.authSession.protocol}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">Issuer:</span>
                <span className="text-slate-700 truncate">{data.authSession.issuer}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Token / Session:</span>
                <span className="text-slate-800">v{data.authSession.tokenVersion} ({data.authSession.sessionId})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Step-Up MFA:</span>
                <span className={data.authSession.mfaVerified ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {data.authSession.mfaVerified ? `VERIFIED (${data.authSession.mfaMethod})` : 'REQUIRED FOR ELEVATED ACTIONS'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tenant Isolation:</span>
                <span className="text-slate-800">{data.authSession.tenantTier}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-700">Switch Federation Protocol</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={ssoBusy}
                  onClick={async () => {
                    setSsoBusy(true);
                    try {
                      await apiFetch('/api/auth/token', {
                        method: 'POST',
                        body: JSON.stringify({ protocol: 'OIDC' }),
                      });
                      await refreshWorkspace();
                    } finally {
                      setSsoBusy(false);
                    }
                  }}
                  className={`py-2 px-3 rounded border font-medium ${
                    data.authSession.protocol.startsWith('OIDC')
                      ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  OIDC (Okta Enterprise)
                </button>
                <button
                  type="button"
                  disabled={ssoBusy}
                  onClick={async () => {
                    setSsoBusy(true);
                    try {
                      await apiFetch('/api/auth/token', {
                        method: 'POST',
                        body: JSON.stringify({ protocol: 'SAML' }),
                      });
                      await refreshWorkspace();
                    } finally {
                      setSsoBusy(false);
                    }
                  }}
                  className={`py-2 px-3 rounded border font-medium ${
                    data.authSession.protocol.startsWith('SAML')
                      ? 'bg-blue-50 border-blue-300 text-blue-900 font-semibold'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  SAML 2.0 (Entra ID)
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold text-slate-700">Session Rotation & Step-Up MFA</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={ssoBusy}
                  onClick={async () => {
                    setSsoBusy(true);
                    try {
                      await apiFetch('/api/auth/refresh', { method: 'POST', body: JSON.stringify({}) });
                      await refreshWorkspace();
                    } finally {
                      setSsoBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Rotate JWT Token
                </button>
                <button
                  type="button"
                  disabled={ssoBusy}
                  onClick={async () => {
                    setSsoBusy(true);
                    try {
                      await apiFetch('/api/auth/mfa', {
                        method: 'POST',
                        body: JSON.stringify({ method: 'FIDO2_WEBAUTHN' }),
                      });
                      await refreshWorkspace();
                    } finally {
                      setSsoBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 font-semibold text-white bg-emerald-700 rounded hover:bg-emerald-800"
                >
                  Verify FIDO2 WebAuthn
                </button>
                <button
                  type="button"
                  disabled={ssoBusy}
                  onClick={async () => {
                    setSsoBusy(true);
                    try {
                      await apiFetch('/api/auth/mfa', {
                        method: 'POST',
                        body: JSON.stringify({ method: 'TOTP_AUTHENTICATOR' }),
                      });
                      await refreshWorkspace();
                    } finally {
                      setSsoBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  Verify TOTP Code
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
