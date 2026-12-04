export type Role =
  | 'portfolio_manager'
  | 'risk_analyst'
  | 'research_analyst'
  | 'compliance_officer'
  | 'operations_user'
  | 'read_only_viewer'
  | 'administrator';

export type Classification = 'INTERNAL' | 'CONFIDENTIAL' | 'RESTRICTED';

export type LicenseBasis =
  | 'INTERNAL_DISPLAY_ONLY'
  | 'INTERNAL_WITH_EXPORT'
  | 'CLIENT_REPORTABLE'
  | 'AI_RETRIEVABLE';

export interface UserPersona {
  userId: string;
  name: string;
  title: string;
  email: string;
  roles: Role[];
  attributes: {
    region: 'GLOBAL' | 'APAC' | 'US' | 'EU';
    businessUnit: string;
    clearance: Classification;
    entitledPortfolios: string[]; // '*' means all non-restricted or explicit IDs
    canApproveExceptions: boolean;
    canApproveTradeIntent: boolean;
    canExport: boolean;
    delegatedAdmin?: boolean;
    elevatedAccessGrants?: {
      portfolioId: string;
      expiresAt: string;
      grantedBy: string;
    }[];
  };
}

export interface AuthDecision {
  decision: 'ALLOW' | 'DENY';
  reason: string;
  policyVersion: string;
  obligations: string[];
  evaluatedAt: string;
}

export interface AuditEvent {
  eventId: string;
  correlationId: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  eventType:
    | 'AUTH_SWITCH'
    | 'ACCESS_ALLOWED'
    | 'ACCESS_DENIED'
    | 'DATA_CHANGE'
    | 'MODEL_RUN'
    | 'APPROVAL_DECISION'
    | 'EXPORT'
    | 'AI_INTERACTION'
    | 'WORKFLOW_TRANSITION';
  objectType: string;
  objectId: string;
  action: string;
  outcome: 'SUCCESS' | 'DENIED' | 'BLOCKED';
  reason: string;
  timestamp: string;
  policyVersion: string;
}

export type IdentifierType = 'TICKER' | 'ISIN' | 'CUSIP' | 'FIGI';

export interface SecurityIdentifier {
  type: IdentifierType;
  value: string;
}

export interface FactorLoadings {
  marketBeta: number;
  size: number;
  value: number;
  momentum: number;
  quality: number;
  usdRates: number;
  techGrowth: number;
}

export interface OhlcvPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface EtfConstituent {
  symbol: string;
  name: string;
  weight: number; // 0..1
  sector: string;
}

export type AssetClass =
  | 'EQUITY'
  | 'ETF'
  | 'FIXED_INCOME'
  | 'CASH'
  | 'INDEX'
  | 'COMMODITY'
  | 'CRYPTO';

export interface Instrument {
  instrumentId: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  currency: string;
  sector: string;
  industry: string;
  countryOfRisk: string;
  identifiers: SecurityIdentifier[];
  advShares: number; // Average daily volume in shares
  marketCapBn: number;
  peRatio: number | null;
  evEbitda: number | null;
  dividendYield: number;
  revenueGrowthYoY: number;
  grossMargin: number;
  consensusRating: 'Strong Buy' | 'Buy' | 'Hold' | 'Underperform' | 'Cash';
  priceTarget: number | null;
  activeVersion: number;
  factorLoadings: FactorLoadings;
  sourceSystem: string;
  licenseBasis: LicenseBasis;
  aiRetrievable: boolean;
  fixedIncome?: {
    couponPct: number;
    maturityDate: string;
    ytmPct: number;
    modifiedDuration: number;
    oasBps: number;
    creditRating: string;
    dv01PerMillion: number;
  };
  etfHoldings?: EtfConstituent[];
  financials?: {
    period: string;
    revenueBn: number;
    ebitdaBn: number;
    netIncomeBn: number;
    fcfBn: number;
  }[];
  earningsHistory?: {
    quarter: string;
    epsActual: number;
    epsEstimate: number;
    surprisePct: number;
    revenueBn: number;
  }[];
  transcriptSummary?: {
    period: string;
    date: string;
    highlights: string[];
    risks: string[];
    guidanceTone: 'Raised' | 'Maintained' | 'Cautious';
  };
  institutionalHolders?: {
    institution: string;
    sharesM: number;
    pctOut: number;
    changeM: number;
  }[];
  insiderTransactions?: {
    date: string;
    insider: string;
    role: string;
    side: 'Buy' | 'Sell';
    shares: number;
    price: number;
  }[];
}

export interface MarketQuote {
  symbol: string;
  instrumentId: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  volume: number;
  currency: string;
  marketStatus: 'OPEN' | 'CLOSED';
  asOf: string;
  source: string;
  licenseBasis: LicenseBasis;
  qualityStatus: 'VALID' | 'STALE';
  latencyMs: number;
}

export interface PositionInput {
  instrumentId: string;
  symbol: string;
  quantity: number;
  costBasisLocal: number;
  periodReturn: number; // QTD return for attribution
  benchmarkReturn: number;
}

export interface BenchmarkConstituent {
  symbol: string;
  sector: string;
  country: string;
  currency: string;
  weight: number; // 0..1
  periodReturn: number;
}

export interface Portfolio {
  portfolioId: string;
  name: string;
  strategy: string;
  legalEntity: string;
  baseCurrency: string;
  region: 'GLOBAL' | 'APAC' | 'US' | 'EU';
  classification: Classification;
  benchmarkId: string;
  benchmarkName: string;
  asOfDate: string;
  datasetVersion: string;
  cashBalance: number;
  dailyReturn: number;
  benchmarkDailyReturn: number;
  ytdReturn: number;
  benchmarkYtdReturn: number;
  qtdReturn: number;
  benchmarkQtdReturn: number;
  mtdReturn: number;
  benchmarkMtdReturn: number;
  itdReturn: number;
  benchmarkItdReturn: number;
  positions: PositionInput[];
  benchmarkConstituents: BenchmarkConstituent[];
}

export interface WhatIfTrade {
  tradeId: string;
  instrumentId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  limitPrice: number;
}

export interface EnrichedPosition {
  instrumentId: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  sector: string;
  country: string;
  currency: string;
  quantity: number;
  price: number;
  priceBase: number;
  marketValueBase: number;
  costBasisBase: number;
  unrealizedPnlBase: number;
  unrealizedPnlPct: number;
  dayPnlBase: number;
  weight: number;
  benchmarkWeight: number;
  activeWeight: number;
  daysToLiquidate: number;
  periodReturn: number;
  modifiedDuration?: number;
  ytmPct?: number;
  oasBps?: number;
}

export interface PortfolioSnapshot {
  portfolioId: string;
  portfolioName: string;
  baseCurrency: string;
  asOfDate: string;
  datasetVersion: string;
  isWhatIf: boolean;
  totalMarketValue: number;
  cashBalance: number;
  cashWeight: number;
  dayPnl: number;
  dayPnlPct: number;
  unrealizedPnl: number;
  realizedPnl: number;
  turnoverPct: number;
  cashDragBps: number;
  positions: EnrichedPosition[];
}

export interface ExposureGroup {
  dimension:
    | 'sector'
    | 'country'
    | 'currency'
    | 'assetClass'
    | 'issuer'
    | 'taxonomy'
    | 'strategy'
    | 'legalEntity';
  value: string;
  marketValue: number;
  weight: number;
  benchmarkWeight: number;
  activeWeight: number;
}

export interface RiskResult {
  riskResultId: string;
  portfolioId: string;
  modelVersionId: string;
  datasetVersion: string;
  asOfDate: string;
  baseCurrency: string;
  portfolioVolatility: number;
  portfolioBeta: number;
  trackingError: number;
  var99_20d: number;
  expectedShortfall99: number;
  hhiConcentration: number;
  top5Weight: number;
  maxDrawdown1Y: number;
  factorExposures: {
    factor: string;
    exposure: number;
    riskContributionPct: number;
  }[];
  liquidityBuckets: {
    bucket: '< 1 Day' | '1-3 Days' | '3-10 Days' | '> 10 Days';
    weight: number;
    marketValue: number;
  }[];
  positionLiquidity: {
    symbol: string;
    quantity: number;
    advShares: number;
    pctAdv: number;
    daysToLiquidate: number;
  }[];
  assumptions: string[];
  reproducible: boolean;
}

export interface StressScenario {
  scenarioVersionId: string;
  name: string;
  description: string;
  type: 'HISTORICAL' | 'HYPOTHETICAL';
  climateProvider?: string;
  shocks: {
    equityPct: number; // e.g., -0.15 for -15%
    ratesBps: number; // e.g., 200 for +200bps
    techGrowthPct: number;
    usdFxPct: number;
    creditSpreadBps?: number;
    carbonTaxPct?: number;
    physicalRiskPct?: number;
    volatilityPts?: number;
    inflationBps?: number;
    liquidityHaircutPct?: number;
  };
}

export interface ScenarioRunResult {
  riskResultId: string;
  portfolioId: string;
  scenarioVersionId: string;
  scenarioName: string;
  modelVersionId: string;
  asOfDate: string;
  stressPnl: number;
  stressPnlPct: number;
  postShockNav: number;
  topContributors: {
    symbol: string;
    sector: string;
    contribution: number;
  }[];
  assumptions: string[];
  reproducible: true;
}

export interface BatchScenarioPortfolioImpact {
  portfolioId: string;
  portfolioName: string;
  baseCurrency: string;
  preShockNav: number;
  stressPnl: number;
  stressPnlPct: number;
  postShockNav: number;
  worstPositionSymbol: string;
  worstPositionPnl: number;
}

export interface BatchScenarioRunResult {
  batchRunId: string;
  scenarioVersionId: string;
  scenarioName: string;
  modelVersionId: string;
  asOfDate: string;
  portfolioCount: number;
  totalPreShockNav: number;
  totalStressPnl: number;
  aggregateStressPnlPct: number;
  totalPostShockNav: number;
  results: BatchScenarioPortfolioImpact[];
  reproducible: true;
}

export type AttributionLevel = 'sector' | 'country' | 'currency' | 'factor';

export interface AttributionEffect {
  level: AttributionLevel;
  value: string;
  portfolioWeight: number;
  benchmarkWeight: number;
  portfolioReturn: number;
  benchmarkReturn: number;
  allocation: number;
  selection: number;
  interaction: number;
  currencyEffect: number;
  totalEffect: number;
}

export interface AttributionResult {
  portfolioId: string;
  benchmarkId: string;
  calculationVersion: string;
  level: AttributionLevel;
  portfolioReturn: number;
  benchmarkReturn: number;
  activeReturn: number;
  effects: AttributionEffect[];
  reconciles: boolean;
}

export type RuleSeverity = 'BLOCK' | 'WARNING';

export interface ComplianceRule {
  ruleId: string;
  ruleCode: string;
  name: string;
  description: string;
  severity: RuleSeverity;
  metric:
    | 'SECTOR_WEIGHT_MAX'
    | 'SINGLE_ISSUER_MAX'
    | 'RESTRICTED_LIST'
    | 'MIN_CASH_BUFFER'
    | 'LIQUIDITY_10D_MIN';
  threshold: number;
  restrictedSymbols?: string[];
  version: number;
  ruleVersionId: string;
  effectiveFrom: string;
}

export interface ComplianceCheckResult {
  complianceResultId: string;
  ruleCode: string;
  ruleName: string;
  ruleVersionId: string;
  severity: RuleSeverity;
  status: 'PASS' | 'WARNING' | 'BLOCK';
  measuredValue: number;
  thresholdValue: number;
  offendingEntity: string;
  evidence: {
    inputSnapshot: string;
    evaluatedAt: string;
    ruleVersion: string;
  };
}

export interface BreachEvent {
  breachId: string;
  portfolioId: string;
  ruleCode: string;
  ruleVersionId: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  status: 'OPEN' | 'EXCEPTION_APPROVED' | 'RESOLVED';
  measuredValue: number;
  thresholdValue: number;
  offendingEntity: string;
  owner: string;
  dueDate: string;
  detectedAt: string;
  rationale?: string;
  approver?: string;
}

export type RebalanceWorkflowState =
  | 'Draft'
  | 'ComplianceCheck'
  | 'Blocked'
  | 'ReadyForApproval'
  | 'ExceptionRequested'
  | 'Approved'
  | 'Rejected'
  | 'ApprovedByPM'
  | 'ExportedToOMS';

export interface RebalanceProposal {
  proposalId: string;
  portfolioId: string;
  createdBy: string;
  createdAt: string;
  trades: WhatIfTrade[];
  state: RebalanceWorkflowState;
  complianceResults: ComplianceCheckResult[];
  exceptionRationale?: string;
  complianceApprover?: string;
  pmApprover?: string;
  omsExportId?: string;
  history: {
    from: RebalanceWorkflowState | 'INIT';
    to: RebalanceWorkflowState;
    actor: string;
    timestamp: string;
    note: string;
  }[];
}

export interface ResearchDocument {
  documentId: string;
  title: string;
  sourceSystem: string;
  symbol?: string;
  docType: 'EARNINGS_TRANSCRIPT' | 'INTERNAL_MEMO' | 'FILING' | 'MACRO_BRIEF';
  publishedAt: string;
  classification: Classification;
  aiRetrievable: boolean;
  licenseBasis: LicenseBasis;
  chunks: {
    chunkId: string;
    locator: string;
    text: string;
  }[];
}

export interface ArtifactComment {
  commentId: string;
  author: string;
  role: string;
  text: string;
  timestamp: string;
}

export interface ResearchArtifact {
  artifactId: string;
  title: string;
  symbol: string;
  author: string;
  thesis: string;
  linkedPortfolios: string[];
  version: number;
  createdAt: string;
  status: 'DRAFT' | 'SUBMITTED_FOR_REVIEW' | 'APPROVED';
  snapshotQuotePrice: number;
  reviewer?: string;
  reviewedAt?: string;
  comments?: ArtifactComment[];
}

export interface WatchlistAlert {
  alertId: string;
  symbol: string;
  conditionType:
    | 'PRICE_ABOVE'
    | 'PRICE_BELOW'
    | 'EARNINGS_EVENT'
    | 'RISK_LIMIT'
    | 'NEWS_KEYWORD'
    | 'FILING'
    | 'ESTIMATE_CHANGE';
  thresholdLabel: string;
  triggered: boolean;
  lastChecked: string;
  message: string;
}

export interface SanctionsInsiderEntry {
  entryId: string;
  symbol: string;
  issuerName: string;
  listType: 'RESTRICTED_WALL' | 'MNPI_BLACKOUT' | 'SANCTIONS_WATCH';
  effectiveFrom: string;
  expiresOn: string;
  addedBy: string;
  reason: string;
}

export interface DataException {
  exceptionId: string;
  sourceSystem: string;
  zone: 'RAW' | 'CURATED';
  ruleType: 'COMPLETENESS' | 'FRESHNESS' | 'REFERENTIAL_INTEGRITY' | 'RANGE' | 'OUTLIER';
  recordKey: string;
  description: string;
  severity: 'HIGH' | 'MEDIUM';
  status: 'OPEN' | 'REMEDIATED';
  detectedAt: string;
  remediatedBy?: string;
  remediationNote?: string;
}

export interface MacroSeries {
  seriesId: string;
  country: string;
  indicator: string;
  unit: string;
  latestValue: number;
  priorValue: number;
  asOf: string;
  source: string;
  history: { date: string; value: number }[];
}

export interface CopilotCitation {
  id: string;
  type: 'PORTFOLIO' | 'RISK' | 'COMPLIANCE' | 'DOCUMENT' | 'MARKET_DATA';
  sourceId: string;
  locator: string;
  snippet: string;
}

export interface CopilotProposedAction {
  actionType: 'CREATE_TRADE_INTENT' | 'NONE';
  portfolioId?: string;
  symbol?: string;
  side?: 'BUY' | 'SELL';
  quantity?: number;
  limitPrice?: number;
  rationale?: string;
}

export interface CopilotToolCallTrace {
  tool: string;
  argsSummary: string;
  status: 'EXECUTED' | 'BLOCKED';
}

export type CopilotWorkspaceMode =
  | 'ASK_CS'
  | 'PORTFOLIO_ANALYSIS'
  | 'RESEARCH_SYNTHESIS'
  | 'REPORT_DRAFTING';

export interface CopilotResponse {
  messageId: string;
  answer: string;
  groundingStatus: 'GROUNDED' | 'INSUFFICIENT_EVIDENCE';
  confidence: number;
  citations: CopilotCitation[];
  limitations: string[];
  modelVersion: string;
  asOfDate: string;
  proposedAction?: CopilotProposedAction;
  approvalRequestId?: string;
  toolCalls?: CopilotToolCallTrace[];
  modelTier?: 'STANDARD_SAAS' | 'RESIDENCY_VPC' | 'SELF_HOSTED';
  residencyRegion?: string;
  mode?: CopilotWorkspaceMode;
  promptTemplateVersion?: string;
  latencyMs?: number;
  retrievedContextIds?: string[];
}

export type ApprovalCategory =
  | 'AI_TRADE_INTENT'
  | 'COMPLIANCE_EXCEPTION'
  | 'DATA_OVERRIDE'
  | 'MODEL_CHANGE'
  | 'SENSITIVE_EXPORT';

export interface ApprovalItem {
  approvalId: string;
  category: ApprovalCategory;
  title: string;
  requestedBy: string;
  requestedAt: string;
  portfolioId: string;
  impact: 'HIGH' | 'MEDIUM';
  status: 'PENDING' | 'ESCALATED' | 'APPROVED' | 'REJECTED';
  requiredApprovers: Role[];
  payloadSummary: string;
  metadata?: {
    exceptionId?: string;
    modelId?: string;
    targetStatus?: 'PRODUCTION' | 'SHADOW';
    targetValue?: string;
    exportFormat?: string;
  };
  slaDueAt?: string;
  escalatedAt?: string;
  escalatedTo?: string;
  decisionBy?: string;
  decisionNote?: string;
}

export interface PortfolioTransaction {
  transactionId: string;
  portfolioId: string;
  tradeDate: string;
  settleDate: string;
  symbol: string;
  side: 'BUY' | 'SELL' | 'DIVIDEND';
  quantity: number;
  priceLocal: number;
  currency: string;
  netAmountBase: number;
  broker: string;
  settlementStatus: 'SETTLED' | 'PENDING';
}

export interface TaxLot {
  lotId: string;
  portfolioId: string;
  symbol: string;
  acquiredDate: string;
  quantity: number;
  unitCostLocal: number;
  totalCostBase: number;
  term: 'LONG_TERM' | 'SHORT_TERM';
}

export interface CorporateAction {
  actionId: string;
  symbol: string;
  instrumentId: string;
  actionType: 'CASH_DIVIDEND' | 'STOCK_SPLIT' | 'SPIN_OFF' | 'TENDER';
  exDate: string;
  recordDate: string;
  payDate: string;
  terms: string;
  status: 'PENDING' | 'PROCESSED';
  resultingVersion: number;
  processedBy?: string;
  processedAt?: string;
}

export interface DataSourceHealth {
  sourceId: string;
  name: string;
  category: 'MARKET_DATA' | 'CUSTODIAN' | 'FUNDAMENTALS' | 'DOCUMENTS' | 'MACRO';
  licenseBasis: LicenseBasis;
  aiRetrievable: boolean;
  slaTarget: string;
  lastSync: string;
  status: 'HEALTHY' | 'DEGRADED' | 'OUTAGE';
  recordsIngested: number;
}

export interface ModelRegistryEntry {
  modelId: string;
  name: string;
  version: string;
  owner: string;
  category: 'RISK' | 'ATTRIBUTION' | 'COMPLIANCE' | 'AI_COPILOT';
  validationStatus: 'PRODUCTION' | 'SHADOW';
  lastValidated: string;
  notes: string;
}

export interface ScheduledReport {
  reportId: string;
  name: string;
  portfolioId: string;
  cadence: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
  format: 'COMMITTEE_PACK' | 'EXCEL' | 'CSV';
  recipients: string;
  nextRun: string;
  createdBy: string;
}

export interface CommitteePackSummary {
  packId: string;
  generatedAt: string;
  generatedBy: string;
  policyVersion: string;
  watermark: string;
  portfolioId: string;
  portfolioName: string;
  benchmarkName: string;
  datasetVersion: string;
  navUsd: number;
  ytdReturn: number;
  benchmarkYtdReturn: number;
  var99_20d: number;
  trackingError: number;
  topHoldings: {
    symbol: string;
    name: string;
    sector: string;
    weight: number;
    activeWeight: number;
    marketValueBase: number;
    restrictedNotice?: string;
  }[];
  complianceSummary: {
    ruleCode: string;
    ruleVersionId: string;
    status: string;
    measuredValue: number;
    thresholdValue: number;
    offendingEntity: string;
  }[];
  linkedArtifacts: {
    artifactId: string;
    title: string;
    symbol: string;
    version: number;
    status: string;
    author: string;
    thesis: string;
  }[];
  strippedInternalOnlyCount: number;
  templateId?: 'EXECUTIVE_BRIEF' | 'RISK_STRESS_ADDENDUM' | 'COMPLIANCE_ATTESTATION';
  asOfDate?: string;
  language?: 'EN' | 'EN-GB' | 'JA' | 'DE' | 'FR';
  stressSummary?: {
    scenarioVersionId: string;
    scenarioName: string;
    stressPnl: number;
    stressPnlPct: number;
    postShockNav: number;
  } | null;
}

export interface OptimizationConstraints {
  maxTrackingError: number;
  maxSingleIssuerWeight: number;
  maxSectorWeight: number;
  maxTurnover: number;
  minCashWeight: number;
  excludeRestricted?: boolean;
}

export interface OptimizationResult {
  optimizationId: string;
  portfolioId: string;
  modelVersionId: string;
  asOfDate: string;
  feasible: boolean;
  constraints: OptimizationConstraints;
  trades: WhatIfTrade[];
  currentMetrics: {
    trackingError: number;
    portfolioBeta: number;
    topSectorWeight: number;
    maxIssuerWeight: number;
    cashWeight: number;
    var99_20d: number;
  };
  optimizedMetrics: {
    trackingError: number;
    portfolioBeta: number;
    topSectorWeight: number;
    maxIssuerWeight: number;
    cashWeight: number;
    var99_20d: number;
    oneWayTurnover: number;
    estimatedCostBps: number;
  };
  rationale: string[];
}

export interface DomainEventRecord {
  eventId: string;
  topic:
    | 'market.price.updated'
    | 'portfolio.position.snapshot.created'
    | 'corporate.action.processed'
    | 'risk.result.published'
    | 'compliance.breach.detected'
    | 'approval.decision.recorded'
    | 'ai.interaction.completed'
    | 'oms.order.dispatched'
    | 'private_markets.cashflow.recorded';
  schemaId: string;
  producer: string;
  correlationId: string;
  occurredAt: string;
  lineageVersion: string;
  summary: string;
  status: 'PUBLISHED' | 'DLQ_REPLAYED';
}

export interface YieldCurvePoint {
  tenor: string;
  maturityYears: number;
  yieldPct: number;
  priorDayPct: number;
  changeBps: number;
}

export type ExecutionAlgo = 'VWAP' | 'TWAP' | 'IS_ARRIVAL' | 'LIQUIDITY_SEEK';

export interface TcaEstimate {
  estimateId: string;
  totalNotionalUsd: number;
  spreadBps: number;
  marketImpactBps: number;
  timingRiskBps: number;
  totalCostBps: number;
  totalCostUsd: number;
  algo: ExecutionAlgo;
  broker: string;
  participationPct: number;
}

export interface OmsDispatchReceipt {
  receiptId: string;
  proposalId: string;
  portfolioId: string;
  dispatchedAt: string;
  dispatchedBy: string;
  omsChannel: 'REST_API' | 'FIX_4_4';
  broker: string;
  algo: ExecutionAlgo;
  fixMessages: string[];
  tca: TcaEstimate;
  allocations: {
    accountId: string;
    accountName: string;
    splitPct: number;
    notionalUsd: number;
    settleDate: string;
    settlementStatus: 'ALLOCATED' | 'MATCHED';
  }[];
  ackStatus: 'ACK_RECEIVED';
}

export interface PrivateCompanyLookThrough {
  companyId: string;
  name: string;
  sector: string;
  stage: 'GROWTH' | 'BUYOUT' | 'VENTURE' | 'INFRA';
  country: string;
  ownershipPct: number;
  lookThroughNavUsd: number;
  revenueGrowthYoY: number;
  ebitdaMargin: number;
  evRevenueMultiple: number;
  valuationMarkDate: string;
}

export interface PrivateFund {
  fundId: string;
  name: string;
  gpName: string;
  assetClass: 'PRIVATE_EQUITY' | 'PRIVATE_CREDIT' | 'VENTURE_CAPITAL' | 'INFRASTRUCTURE';
  strategy: string;
  vintageYear: number;
  currency: string;
  classification: Classification;
  linkedPortfolioId: string;
  commitmentUsd: number;
  paidInUsd: number;
  unfundedUsd: number;
  navUsd: number;
  distributedUsd: number;
  tvpi: number;
  dpi: number;
  netIrrPct: number;
  lastValuationDate: string;
  markMethodology: 'DCF_COMPS' | 'RECENT_ROUND' | 'AMORTIZED_COST_MARK' | 'INDEPENDENT_APPRAISAL';
  lookThroughCompanies: PrivateCompanyLookThrough[];
}

export interface PrivateCashflowEvent {
  eventId: string;
  fundId: string;
  fundName: string;
  eventType: 'CAPITAL_CALL' | 'DISTRIBUTION' | 'VALUATION_MARK';
  amountUsd: number;
  eventDate: string;
  settlementStatus: 'SETTLED' | 'SCHEDULED';
  note: string;
  recordedBy: string;
}

export interface PrivateCreditDeal {
  dealId: string;
  borrower: string;
  sector: string;
  sponsor: string;
  facilityType: 'FIRST_LIEN_TERM' | 'UNITRANCHE' | 'MEZZANINE' | 'DIRECT_ABL';
  principalUsd: number;
  spreadBps: number;
  baseRate: 'SOFR' | 'EURIBOR';
  floorPct: number;
  maturityDate: string;
  leverageX: number;
  interestCoverageX: number;
  covenantHeadroomPct: number;
  internalRating: 'B+' | 'BB-' | 'BB' | 'B';
  underwriter: string;
  status: 'IC_APPROVED' | 'UNDERWRITING' | 'FUNDED';
  memoSummary: string;
  createdAt: string;
}

export interface AuthSessionInfo {
  sessionId: string;
  protocol: 'OIDC (Okta Enterprise)' | 'SAML 2.0 (Entra ID)';
  issuer: string;
  issuedAt: string;
  expiresAt: string;
  tokenVersion: number;
  mfaVerified: boolean;
  mfaMethod: 'FIDO2_WEBAUTHN' | 'TOTP_AUTHENTICATOR' | 'NONE';
  mfaVerifiedAt?: string;
  tenantTier: 'STANDARD_SAAS' | 'DEDICATED_SCHEMA' | 'CLIENT_VPC';
}

export interface ObservabilitySnapshot {
  totalRequests: number;
  errorRequests: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  uptimeSeconds: number;
  activeRateLimitRpm: number;
  sloTargetAvailability: string;
  recentLogs: {
    logId: string;
    timestamp: string;
    correlationId: string;
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
    actorId: string;
  }[];
}

export interface AiEvalCaseResult {
  caseId: string;
  category: 'GROUNDED_QA' | 'ABAC_BOUNDARY' | 'LICENSE_FILTER' | 'HITL_GATE' | 'INSUFFICIENT_REFUSAL';
  prompt: string;
  expectedBehavior: string;
  observedOutcome: string;
  citationScorePct: number;
  groundingScorePct: number;
  passed: boolean;
}

export interface AiEvaluationReport {
  runId: string;
  evaluatedAt: string;
  modelVersion: string;
  policyVersion: string;
  citationCoveragePct: number;
  factualGroundingPct: number;
  abacRefusalAccuracyPct: number;
  hitlGateAccuracyPct: number;
  overallPass: boolean;
  cases: AiEvalCaseResult[];
}

export interface DataQualityThresholdMetric {
  metricId: string;
  label: string;
  observedDisplay: string;
  targetDisplay: string;
  passed: boolean;
  detail: string;
}

export interface DataQualityScorecard {
  overallPassCount: number;
  totalMetrics: number;
  metrics: DataQualityThresholdMetric[];
}

export interface AccessReviewRecord {
  reviewId: string;
  reviewedAt: string;
  reviewedBy: string;
  reviewerRole: Role;
  scope: string;
  personasReviewed: number;
  elevatedGrantsActive: number;
  attestationNote: string;
}

export interface LotReconciliationRow {
  symbol: string;
  positionQuantity: number;
  openLotQuantity: number;
  varianceQuantity: number;
  status: 'RECONCILED' | 'VARIANCE' | 'NO_LOTS';
}
