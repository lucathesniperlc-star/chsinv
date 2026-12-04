import {
  ApprovalItem,
  AttributionResult,
  AuditEvent,
  BreachEvent,
  ComplianceCheckResult,
  ComplianceRule,
  CorporateAction,
  DataException,
  DataSourceHealth,
  DomainEventRecord,
  Instrument,
  MacroSeries,
  MarketQuote,
  ModelRegistryEntry,
  Portfolio,
  PortfolioSnapshot,
  PortfolioTransaction,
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
  scenarios: StressScenario[];
  complianceRules: ComplianceRule[];
  breaches: BreachEvent[];
  proposals: RebalanceProposal[];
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
}

export type WorkspaceTab =
  | 'morning'
  | 'portfolios'
  | 'research'
  | 'risk'
  | 'compliance'
  | 'copilot'
  | 'governance';
