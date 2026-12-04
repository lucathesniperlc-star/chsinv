import {
  AccessReviewRecord,
  AiEvaluationReport,
  ApprovalItem,
  AttributionResult,
  AuditEvent,
  AuthSessionInfo,
  BreachEvent,
  ComplianceCheckResult,
  ComplianceRule,
  CorporateAction,
  DataException,
  DataQualityScorecard,
  DataSourceHealth,
  DomainEventRecord,
  Instrument,
  MacroSeries,
  MarketQuote,
  ModelRegistryEntry,
  ObservabilitySnapshot,
  OmsDispatchReceipt,
  Portfolio,
  PortfolioSnapshot,
  PortfolioTransaction,
  PrivateCashflowEvent,
  PrivateCreditDeal,
  PrivateFund,
  RebalanceProposal,
  ResearchArtifact,
  ResearchDocument,
  RiskResult,
  SanctionsInsiderEntry,
  ScheduledReport,
  StressScenario,
  TaxLot,
  UserPersona,
  WatchlistAlert,
  YieldCurvePoint,
} from '../domain/types';

export interface EntitledPortfolioItem {
  entitled: true;
  portfolio: Portfolio;
  snapshot: PortfolioSnapshot;
  risk: RiskResult;
  attribution: AttributionResult;
  compliance: ComplianceCheckResult[];
}

export interface RestrictedPortfolioItem {
  entitled: false;
  portfolioId: string;
  name: string;
  classification: string;
  region: string;
  denyReason: string;
}

export type PortfolioCatalogItem = EntitledPortfolioItem | RestrictedPortfolioItem;

export interface WorkspaceData {
  asOfDate: string;
  policyVersion: string;
  riskModelVersion: string;
  activeUser: UserPersona;
  personas: UserPersona[];
  portfolioCatalog: PortfolioCatalogItem[];
  instruments: Instrument[];
  quotes: Record<string, MarketQuote>;
  fxRates: Record<string, number>;
  yieldCurve: YieldCurvePoint[];
  scenarios: StressScenario[];
  complianceRules: ComplianceRule[];
  breaches: BreachEvent[];
  proposals: RebalanceProposal[];
  omsReceipts: OmsDispatchReceipt[];
  documents: ResearchDocument[];
  artifacts: ResearchArtifact[];
  alerts: WatchlistAlert[];
  macroSeries: MacroSeries[];
  dataExceptions: DataException[];
  approvals: ApprovalItem[];
  auditEvents: AuditEvent[];
  eventStream: DomainEventRecord[];
  transactions: PortfolioTransaction[];
  taxLots: TaxLot[];
  corporateActions: CorporateAction[];
  dataSources: DataSourceHealth[];
  modelRegistry: ModelRegistryEntry[];
  scheduledReports: ScheduledReport[];
  restrictedWatchlist: SanctionsInsiderEntry[];
  privateFunds: PrivateFund[];
  privateCashflows: PrivateCashflowEvent[];
  privateCreditDeals: PrivateCreditDeal[];
  authSession: AuthSessionInfo;
  observability: ObservabilitySnapshot;
  aiEvalReport: AiEvaluationReport;
  dqScorecard: DataQualityScorecard;
  accessReviews: AccessReviewRecord[];
  marketDataOutage: {
    degraded: boolean;
    outageSources: string[];
    bannerMessage?: string;
    lastKnownGoodAt: string;
  };
  persistenceMeta: {
    durable: boolean;
    storagePath: string;
    lastSavedAt: string;
  };
  rateLimits: {
    interactiveRpm: number;
    copilotRpm: number;
    exportPerHour: number;
  };
}

export type WorkspaceTab =
  | 'morning'
  | 'portfolios'
  | 'private_markets'
  | 'research'
  | 'risk'
  | 'compliance'
  | 'copilot'
  | 'governance';
