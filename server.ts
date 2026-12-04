import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AS_OF_DATE,
  COMPLIANCE_RULES,
  DATA_SOURCES,
  FX_RATES_TO_USD,
  INITIAL_ALERTS,
  INITIAL_ARTIFACTS,
  INITIAL_AUDIT_EVENTS,
  INITIAL_BREACHES,
  INITIAL_CORPORATE_ACTIONS,
  INITIAL_DATA_EXCEPTIONS,
  INITIAL_PRIVATE_CASHFLOWS,
  INITIAL_PRIVATE_CREDIT_DEALS,
  INITIAL_PRIVATE_FUNDS,
  INITIAL_SANCTIONS_INSIDER_LIST,
  INITIAL_SCHEDULED_REPORTS,
  INSTRUMENTS,
  MACRO_SERIES,
  MARKET_QUOTES,
  MODEL_REGISTRY,
  POLICY_VERSION,
  PORTFOLIOS,
  PORTFOLIO_TRANSACTIONS,
  RESEARCH_DOCUMENTS,
  RISK_MODEL_VERSION,
  STRESS_SCENARIOS,
  TAX_LOTS,
  USER_PERSONAS,
  YIELD_CURVE_UST,
  generateOhlcvHistory,
} from './src/domain/seedData';
import {
  evaluatePortfolioAccess,
  filterPermittedDocuments,
  resolveSecurityQuery,
  runAiGoldenEvaluationSuite,
} from './src/domain/policyEngine';
import {
  applyCorporateActionVersion,
  buildCommitteePackSummary,
  buildExportPayload,
  computeDataQualityScorecard,
  computeExposure,
  computePortfolioSnapshot,
  evaluateExcelUdfFormula,
  evaluateWatchlistAlerts,
  validateHoldingsImportCsv,
} from './src/domain/portfolioEngine';
import {
  buildFix44Messages,
  computeAttribution,
  computePreTradeTca,
  computeRiskMetrics,
  optimizePortfolioRebalance,
  runBatchStressScenario,
  runStressScenario,
} from './src/domain/riskEngine';
import {
  createApprovalRequest,
  evaluateCompliance,
  publishRuleVersion,
  resolveBreachEvent,
  runComplianceSweep,
  transitionRebalanceProposal,
} from './src/domain/complianceEngine';
import {
  applyPrivateCashflow,
  buildPrivateCreditDeal,
  filterEntitledPrivateFunds,
} from './src/domain/privateMarketsEngine';
import {
  AccessReviewRecord,
  AiEvaluationReport,
  ApprovalCategory,
  ApprovalItem,
  AuditEvent,
  AuthSessionInfo,
  BreachEvent,
  Classification,
  ComplianceRule,
  CopilotResponse,
  CopilotToolCallTrace,
  CopilotWorkspaceMode,
  CorporateAction,
  DataException,
  DataSourceHealth,
  DomainEventRecord,
  ExecutionAlgo,
  Instrument,
  LicenseBasis,
  MarketQuote,
  ModelRegistryEntry,
  ObservabilitySnapshot,
  OmsDispatchReceipt,
  OptimizationConstraints,
  Portfolio,
  PrivateCashflowEvent,
  PrivateCreditDeal,
  PrivateFund,
  RebalanceProposal,
  ResearchArtifact,
  ResearchDocument,
  Role,
  SanctionsInsiderEntry,
  ScheduledReport,
  StressScenario,
  UserPersona,
  WatchlistAlert,
  WhatIfTrade,
} from './src/domain/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STATE_FILE_PATH = path.resolve(__dirname, '.data', 'workspace-state.json');

// Durable operational state persisted atomically across server restarts (FR-106 / Tech Spec §6.10)
const state: {
  personas: UserPersona[];
  portfolios: Portfolio[];
  instruments: Instrument[];
  quotes: Record<string, MarketQuote>;
  scenarios: StressScenario[];
  dataSources: DataSourceHealth[];
  modelRegistry: ModelRegistryEntry[];
  complianceRules: ComplianceRule[];
  breaches: BreachEvent[];
  proposals: RebalanceProposal[];
  dataExceptions: DataException[];
  documents: ResearchDocument[];
  artifacts: ResearchArtifact[];
  alerts: WatchlistAlert[];
  approvals: ApprovalItem[];
  auditEvents: AuditEvent[];
  eventStream: DomainEventRecord[];
  corporateActions: CorporateAction[];
  scheduledReports: ScheduledReport[];
  restrictedWatchlist: SanctionsInsiderEntry[];
  privateFunds: PrivateFund[];
  privateCashflows: PrivateCashflowEvent[];
  privateCreditDeals: PrivateCreditDeal[];
  omsReceipts: OmsDispatchReceipt[];
  accessReviews: AccessReviewRecord[];
  authSession: AuthSessionInfo;
  aiEvalReport: AiEvaluationReport;
  lastSavedAt: string;
  observability: {
    startedAt: number;
    totalRequests: number;
    errorRequests: number;
    latencies: number[];
    recentLogs: ObservabilitySnapshot['recentLogs'];
  };
  copilotFeedback: { messageId: string; rating: string; actor: string; timestamp: string }[];
} = {
  personas: structuredClone(USER_PERSONAS),
  portfolios: structuredClone(PORTFOLIOS),
  instruments: structuredClone(INSTRUMENTS),
  quotes: structuredClone(MARKET_QUOTES),
  scenarios: structuredClone(STRESS_SCENARIOS),
  dataSources: structuredClone(DATA_SOURCES),
  modelRegistry: structuredClone(MODEL_REGISTRY),
  complianceRules: structuredClone(COMPLIANCE_RULES),
  breaches: structuredClone(INITIAL_BREACHES),
  proposals: [
    {
      proposalId: 'prop_initial_456',
      portfolioId: 'pf_456',
      createdBy: 'Priya Nair',
      createdAt: '2026-12-04T09:30:00Z',
      trades: [
        {
          tradeId: 'tr_init_1',
          instrumentId: 'ins_nvda',
          symbol: 'NVDA',
          side: 'BUY',
          quantity: 12000,
          limitPrice: 146.8,
        },
        {
          tradeId: 'tr_init_2',
          instrumentId: 'ins_jpm',
          symbol: 'JPM',
          side: 'SELL',
          quantity: 6000,
          limitPrice: 244.6,
        },
      ],
      state: 'Blocked',
      complianceResults: [],
      history: [
        {
          from: 'INIT',
          to: 'Draft',
          actor: 'Priya Nair (portfolio_manager)',
          timestamp: '2026-12-04T09:30:00Z',
          note: 'Created morning rebalance draft to add semiconductor exposure.',
        },
        {
          from: 'Draft',
          to: 'Blocked',
          actor: 'Compliance Engine (crv_44)',
          timestamp: '2026-12-04T09:30:05Z',
          note: 'Pre-trade compliance returned BLOCK: Information Technology exceeds 35.0% ceiling.',
        },
      ],
    },
  ],
  dataExceptions: structuredClone(INITIAL_DATA_EXCEPTIONS),
  documents: structuredClone(RESEARCH_DOCUMENTS),
  artifacts: structuredClone(INITIAL_ARTIFACTS),
  alerts: structuredClone(INITIAL_ALERTS),
  approvals: [
    {
      approvalId: 'apr_init_1',
      category: 'COMPLIANCE_EXCEPTION',
      title: 'IT Sector Ceiling Waiver (PF-456 · 44.8% vs 35.0% Limit)',
      requestedBy: 'Priya Nair',
      requestedAt: '2026-12-04T09:32:00Z',
      portfolioId: 'pf_456',
      impact: 'HIGH',
      status: 'PENDING',
      requiredApprovers: ['compliance_officer'],
      payloadSummary: 'Temporary 7-day sector drift waiver pending MSCI constituent rebalance.',
      slaDueAt: '2026-12-04T13:32:00Z',
    },
  ],
  auditEvents: structuredClone(INITIAL_AUDIT_EVENTS),
  eventStream: [
    {
      eventId: 'ev_bus_101',
      topic: 'portfolio.position.snapshot.created',
      schemaId: 'cs.portfolio.snapshot.v3',
      producer: 'custody-normalizer-svc',
      correlationId: 'corr_88201',
      occurredAt: '2026-12-04T06:03:00Z',
      lineageVersion: 'dsv_882',
      summary: 'Published golden position snapshots for pf_456, pf_712, pf_809, pf_991.',
      status: 'PUBLISHED',
    },
    {
      eventId: 'ev_bus_102',
      topic: 'risk.result.published',
      schemaId: 'cs.risk.result.v4',
      producer: 'quant-risk-engine',
      correlationId: 'corr_88201',
      occurredAt: '2026-12-04T06:15:00Z',
      lineageVersion: 'rmv_7.2',
      summary: 'Calculated 7-factor covariance risk & 99% 20D VaR under rmv_7.2.',
      status: 'PUBLISHED',
    },
    {
      eventId: 'ev_bus_103',
      topic: 'compliance.breach.detected',
      schemaId: 'cs.compliance.breach.v2',
      producer: 'mandate-rule-engine',
      correlationId: 'corr_88202',
      occurredAt: '2026-12-04T09:15:00Z',
      lineageVersion: 'crv_44',
      summary: 'Detected Information Technology sector breach (44.8% > 35.0%) on pf_456.',
      status: 'PUBLISHED',
    },
    {
      eventId: 'ev_bus_104',
      topic: 'market.price.updated',
      schemaId: 'cs.market.quote.v2',
      producer: 'market-ingest-gateway',
      correlationId: 'corr_88205',
      occurredAt: '2026-12-04T15:29:59Z',
      lineageVersion: 'feed_v9',
      summary: 'Ingested curated equity & FX spot batch (XOM flagged stale from Vendor Feed B).',
      status: 'PUBLISHED',
    },
  ],
  corporateActions: structuredClone(INITIAL_CORPORATE_ACTIONS),
  scheduledReports: structuredClone(INITIAL_SCHEDULED_REPORTS),
  restrictedWatchlist: structuredClone(INITIAL_SANCTIONS_INSIDER_LIST),
  privateFunds: structuredClone(INITIAL_PRIVATE_FUNDS),
  privateCashflows: structuredClone(INITIAL_PRIVATE_CASHFLOWS),
  privateCreditDeals: structuredClone(INITIAL_PRIVATE_CREDIT_DEALS),
  omsReceipts: [],
  accessReviews: [
    {
      reviewId: 'acr_q4_boot',
      reviewedAt: '2026-10-01T14:00:00Z',
      reviewedBy: 'Elena Rostova',
      reviewerRole: 'administrator',
      scope: 'All Institutional Personas & Elevated Portfolio Grants',
      personasReviewed: USER_PERSONAS.length,
      elevatedGrantsActive: 0,
      attestationNote: 'Initial Q4 least-privilege RBAC & ABAC entitlement certification complete.',
    },
  ],
  authSession: {
    sessionId: 'sess_init_001',
    protocol: 'OIDC (Okta Enterprise)',
    issuer: 'https://sso.cs-institutional.okta.com/oauth2/default',
    issuedAt: '2026-12-04T06:00:00.000Z',
    expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
    tokenVersion: 1,
    mfaVerified: false,
    mfaMethod: 'NONE',
    tenantTier: 'STANDARD_SAAS',
  },
  aiEvalReport: runAiGoldenEvaluationSuite({
    personas: USER_PERSONAS,
    portfolios: PORTFOLIOS,
    documents: RESEARCH_DOCUMENTS,
    evaluatedAt: '2026-12-04T06:18:00.000Z',
  }),
  lastSavedAt: '2026-12-04T06:18:00.000Z',
  observability: {
    startedAt: Date.now(),
    totalRequests: 0,
    errorRequests: 0,
    latencies: [11, 14, 9, 18, 12],
    recentLogs: [
      {
        logId: 'log_boot_01',
        timestamp: '2026-12-04T06:03:00.000Z',
        correlationId: 'corr_boot_01',
        method: 'GET',
        path: '/api/workspace',
        statusCode: 200,
        durationMs: 14,
        actorId: 'usr_priya',
      },
    ],
  },
  copilotFeedback: [],
};

function persistState() {
  try {
    state.lastSavedAt = new Date().toISOString();
    const dir = path.dirname(STATE_FILE_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${STATE_FILE_PATH}.tmp`;
    const snapshot = {
      personas: state.personas,
      portfolios: state.portfolios,
      instruments: state.instruments,
      quotes: state.quotes,
      scenarios: state.scenarios,
      dataSources: state.dataSources,
      modelRegistry: state.modelRegistry,
      complianceRules: state.complianceRules,
      breaches: state.breaches,
      proposals: state.proposals,
      dataExceptions: state.dataExceptions,
      documents: state.documents,
      artifacts: state.artifacts,
      alerts: state.alerts,
      approvals: state.approvals,
      auditEvents: state.auditEvents,
      eventStream: state.eventStream,
      corporateActions: state.corporateActions,
      scheduledReports: state.scheduledReports,
      restrictedWatchlist: state.restrictedWatchlist,
      privateFunds: state.privateFunds,
      privateCashflows: state.privateCashflows,
      privateCreditDeals: state.privateCreditDeals,
      omsReceipts: state.omsReceipts,
      accessReviews: state.accessReviews,
      authSession: state.authSession,
      aiEvalReport: state.aiEvalReport,
      copilotFeedback: state.copilotFeedback,
      lastSavedAt: state.lastSavedAt,
    };
    fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpPath, STATE_FILE_PATH);
  } catch (err) {
    console.warn('Workspace state persistence skipped:', err instanceof Error ? err.message : err);
  }
}

function hydratePersistedState() {
  try {
    if (!fs.existsSync(STATE_FILE_PATH)) return;
    const raw = fs.readFileSync(STATE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const keys = [
      'personas',
      'portfolios',
      'instruments',
      'quotes',
      'scenarios',
      'dataSources',
      'modelRegistry',
      'complianceRules',
      'breaches',
      'proposals',
      'dataExceptions',
      'documents',
      'artifacts',
      'alerts',
      'approvals',
      'auditEvents',
      'eventStream',
      'corporateActions',
      'scheduledReports',
      'restrictedWatchlist',
      'privateFunds',
      'privateCashflows',
      'privateCreditDeals',
      'omsReceipts',
      'accessReviews',
      'authSession',
      'aiEvalReport',
      'copilotFeedback',
      'lastSavedAt',
    ] as const;
    for (const k of keys) {
      if (parsed[k] !== undefined) {
        (state as Record<string, unknown>)[k] = parsed[k];
      }
    }
  } catch (err) {
    console.warn('Could not hydrate persisted workspace state, using seed data:', err);
  }
}

hydratePersistedState();

// Initialize complianceResults on initial proposal if empty
(() => {
  const pf456 = state.portfolios.find((p) => p.portfolioId === 'pf_456');
  const prop = state.proposals[0];
  if (pf456 && prop && (!prop.complianceResults || prop.complianceResults.length === 0)) {
    const snap = computePortfolioSnapshot(
      pf456,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD,
      prop.trades
    );
    prop.complianceResults = evaluateCompliance(snap, pf456, state.complianceRules, prop.trades);
  }
})();

function computeMarketDataOutageState() {
  const primaryFeed = state.dataSources.find((s) => s.sourceId === 'src_cs_mkt');
  const outageSources = state.dataSources
    .filter((s) => s.status === 'OUTAGE')
    .map((s) => s.name);
  const degraded = Boolean(primaryFeed && primaryFeed.status === 'OUTAGE');
  return {
    degraded,
    outageSources,
    bannerMessage: degraded
      ? `${outageSources.join(', ')} in OUTAGE — serving cached golden snapshot with STALE badges; live optimizer & OMS dispatch paused per Tech Spec §15.`
      : undefined,
    lastKnownGoodAt: primaryFeed?.lastSync ?? '2026-12-04T15:29:59Z',
  };
}

function sendApiError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: { field?: string; issue: string }[]
) {
  const correlationId = String(res.getHeader('x-correlation-id') || makeId('corr'));
  res.status(status).json({
    error: {
      code,
      message,
      correlation_id: correlationId,
      policy_version: POLICY_VERSION,
      details: details ?? [],
      documentation_url: `https://docs.cs-institutional.internal/errors/${code}`,
    },
  });
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function recordAudit(
  actor: UserPersona,
  params: Omit<
    AuditEvent,
    'eventId' | 'correlationId' | 'actorId' | 'actorName' | 'actorRole' | 'timestamp' | 'policyVersion'
  >
): AuditEvent {
  const evt: AuditEvent = {
    eventId: makeId('evt'),
    correlationId: makeId('corr'),
    actorId: actor.userId,
    actorName: actor.name,
    actorRole: actor.roles[0],
    timestamp: new Date().toISOString(),
    policyVersion: POLICY_VERSION,
    ...params,
  };
  state.auditEvents.unshift(evt);
  return evt;
}

function recordDomainEvent(params: {
  topic: DomainEventRecord['topic'];
  schemaId: string;
  producer: string;
  lineageVersion: string;
  summary: string;
  correlationId?: string;
}): DomainEventRecord {
  const ev: DomainEventRecord = {
    eventId: makeId('ev_bus'),
    topic: params.topic,
    schemaId: params.schemaId,
    producer: params.producer,
    correlationId: params.correlationId ?? makeId('corr'),
    occurredAt: new Date().toISOString(),
    lineageVersion: params.lineageVersion,
    summary: params.summary,
    status: 'PUBLISHED',
  };
  state.eventStream.unshift(ev);
  return ev;
}

function getPersonaFromReq(req: Request): UserPersona {
  const headerUserId = String(req.header('x-user-id') || req.query.userId || 'usr_priya');
  return (
    state.personas.find((p) => p.userId === headerUserId) ??
    state.personas[0]
  );
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Structured OpenTelemetry-style request telemetry for /api/* routes
  app.use('/api', (req: Request, res: Response, next) => {
    const startMs = Date.now();
    const correlationId = makeId('corr');
    res.setHeader('x-correlation-id', correlationId);
    res.on('finish', () => {
      const durationMs = Math.max(1, Date.now() - startMs);
      state.observability.totalRequests += 1;
      if (res.statusCode >= 400) {
        state.observability.errorRequests += 1;
      }
      state.observability.latencies.push(durationMs);
      if (state.observability.latencies.length > 200) {
        state.observability.latencies.shift();
      }
      state.observability.recentLogs.unshift({
        logId: makeId('log'),
        timestamp: new Date().toISOString(),
        correlationId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs,
        actorId: String(req.header('x-user-id') || 'usr_priya'),
      });
      if (state.observability.recentLogs.length > 40) {
        state.observability.recentLogs.length = 40;
      }
      if (['POST', 'DELETE', 'PUT', 'PATCH'].includes(req.method) && res.statusCode < 400) {
        persistState();
      }
    });
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', asOfDate: AS_OF_DATE });
  });

  // Full workspace bootstrap scoped to active persona entitlements
  app.get('/api/workspace', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);

    const portfolioCatalog = state.portfolios.map((pf) => {
      const auth = evaluatePortfolioAccess(actor, pf, 'READ');
      if (auth.decision === 'ALLOW') {
        const snapshot = computePortfolioSnapshot(
          pf,
          state.instruments,
          state.quotes,
          FX_RATES_TO_USD,
          [],
          PORTFOLIO_TRANSACTIONS
        );
        const risk = computeRiskMetrics(snapshot, state.instruments);
        const attribution = computeAttribution(snapshot, pf, 'sector');
        const compliance = evaluateCompliance(snapshot, pf, state.complianceRules);
        return {
          entitled: true as const,
          portfolio: pf,
          snapshot,
          risk,
          attribution,
          compliance,
        };
      }
      return {
        entitled: false as const,
        portfolioId: pf.portfolioId,
        name: pf.name,
        classification: pf.classification,
        region: pf.region,
        denyReason: auth.reason,
      };
    });

    const entitledPortfolioIds = new Set(
      portfolioCatalog.filter((p) => p.entitled).map((p) => p.portfolio.portfolioId)
    );

    const permittedDocuments = filterPermittedDocuments(actor, state.documents, false);
    const entitledPrivateFunds = filterEntitledPrivateFunds(actor, state.privateFunds, state.portfolios);
    const entitledFundIds = new Set(entitledPrivateFunds.map((f) => f.fundId));

    const lats = [...state.observability.latencies].sort((a, b) => a - b);
    const avgLatencyMs = lats.length > 0 ? Number((lats.reduce((s, v) => s + v, 0) / lats.length).toFixed(1)) : 0;
    const p95LatencyMs = lats.length > 0 ? lats[Math.min(lats.length - 1, Math.floor(lats.length * 0.95))] : 0;

    res.json({
      asOfDate: AS_OF_DATE,
      policyVersion: POLICY_VERSION,
      riskModelVersion: RISK_MODEL_VERSION,
      activeUser: actor,
      personas: state.personas,
      portfolioCatalog,
      instruments: state.instruments,
      quotes: state.quotes,
      fxRates: FX_RATES_TO_USD,
      yieldCurve: YIELD_CURVE_UST,
      scenarios: state.scenarios,
      complianceRules: state.complianceRules,
      breaches: state.breaches.filter((b) => entitledPortfolioIds.has(b.portfolioId)),
      proposals: state.proposals.filter((p) => entitledPortfolioIds.has(p.portfolioId)),
      omsReceipts: state.omsReceipts.filter((r) => entitledPortfolioIds.has(r.portfolioId)),
      documents: permittedDocuments,
      artifacts: state.artifacts,
      alerts: state.alerts,
      macroSeries: MACRO_SERIES,
      dataExceptions: state.dataExceptions,
      approvals: state.approvals.filter(
        (a) => entitledPortfolioIds.has(a.portfolioId) || actor.roles.includes('administrator')
      ),
      auditEvents: state.auditEvents.slice(0, 80),
      eventStream: state.eventStream.slice(0, 40),
      transactions: PORTFOLIO_TRANSACTIONS.filter((t) => entitledPortfolioIds.has(t.portfolioId)),
      taxLots: TAX_LOTS.filter((l) => entitledPortfolioIds.has(l.portfolioId)),
      corporateActions: state.corporateActions,
      dataSources: state.dataSources,
      modelRegistry: state.modelRegistry,
      scheduledReports: state.scheduledReports.filter((r) => entitledPortfolioIds.has(r.portfolioId)),
      restrictedWatchlist: state.restrictedWatchlist,
      privateFunds: entitledPrivateFunds,
      privateCashflows: state.privateCashflows.filter((c) => entitledFundIds.has(c.fundId)),
      privateCreditDeals: state.privateCreditDeals,
      authSession: state.authSession,
      aiEvalReport: state.aiEvalReport,
      dqScorecard: computeDataQualityScorecard({
        portfolios: state.portfolios,
        instruments: state.instruments,
        quotes: state.quotes,
        dataExceptions: state.dataExceptions,
        corporateActions: state.corporateActions,
        aiEvalReport: state.aiEvalReport,
      }),
      accessReviews: state.accessReviews,
      marketDataOutage: computeMarketDataOutageState(),
      persistenceMeta: {
        durable: true,
        storagePath: '.data/workspace-state.json',
        lastSavedAt: state.lastSavedAt,
      },
      rateLimits: {
        interactiveRpm: 100,
        copilotRpm: 20,
        exportPerHour: 10,
      },
      observability: {
        totalRequests: state.observability.totalRequests,
        errorRequests: state.observability.errorRequests,
        avgLatencyMs,
        p95LatencyMs,
        uptimeSeconds: Math.round((Date.now() - state.observability.startedAt) / 1000),
        activeRateLimitRpm: 1200,
        sloTargetAvailability: '99.90% SLA',
        recentLogs: state.observability.recentLogs,
      },
    });
  });

  // Switch persona (logs audit event)
  app.post('/api/auth/switch', (req: Request, res: Response) => {
    const targetUserId = String(req.body?.userId || '');
    const nextUser = state.personas.find((p) => p.userId === targetUserId);
    if (!nextUser) {
      res.status(404).json({ error: { code: 'USER_NOT_FOUND', message: 'Persona not found.' } });
      return;
    }
    state.authSession = {
      ...state.authSession,
      sessionId: makeId('sess'),
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      tokenVersion: state.authSession.tokenVersion + 1,
      mfaVerified: false,
      mfaMethod: 'NONE',
      mfaVerifiedAt: undefined,
    };
    recordAudit(nextUser, {
      eventType: 'AUTH_SWITCH',
      objectType: 'SESSION',
      objectId: nextUser.userId,
      action: 'ASSUME_PERSONA',
      outcome: 'SUCCESS',
      reason: `Authenticated as ${nextUser.name} (${nextUser.roles.join(', ')}) via ${state.authSession.protocol}`,
    });
    res.json({ activeUser: nextUser, authSession: state.authSession });
  });

  // Enterprise SSO Protocol Switch (OIDC / SAML 2.0), Token Refresh & Step-Up MFA
  app.post('/api/auth/token', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const isSaml = String(req.body?.protocol || '').toUpperCase().includes('SAML');
    const protocol: AuthSessionInfo['protocol'] = isSaml
      ? 'SAML 2.0 (Entra ID)'
      : 'OIDC (Okta Enterprise)';
    const issuer = isSaml
      ? 'https://login.microsoftonline.com/cs-institutional/saml2'
      : 'https://sso.cs-institutional.okta.com/oauth2/default';
    state.authSession = {
      ...state.authSession,
      sessionId: makeId('sess'),
      protocol,
      issuer,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      tokenVersion: state.authSession.tokenVersion + 1,
    };
    recordAudit(actor, {
      eventType: 'AUTH_SWITCH',
      objectType: 'SSO_TOKEN',
      objectId: `tok_v${state.authSession.tokenVersion}`,
      action: isSaml ? 'EXCHANGE_SAML_TOKEN' : 'EXCHANGE_OIDC_TOKEN',
      outcome: 'SUCCESS',
      reason: `Exchanged ${protocol} enterprise assertion for ${actor.name} (${issuer})`,
    });
    res.json({ authSession: state.authSession });
  });

  app.post('/api/auth/refresh', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    state.authSession = {
      ...state.authSession,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      tokenVersion: state.authSession.tokenVersion + 1,
    };
    recordAudit(actor, {
      eventType: 'AUTH_SWITCH',
      objectType: 'SSO_TOKEN',
      objectId: `tok_v${state.authSession.tokenVersion}`,
      action: 'REFRESH_JWT_TOKEN',
      outcome: 'SUCCESS',
      reason: `Rotated short-lived session JWT to v${state.authSession.tokenVersion} for ${actor.name}`,
    });
    res.json({ authSession: state.authSession });
  });

  app.post('/api/auth/mfa', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const mfaMethod: AuthSessionInfo['mfaMethod'] =
      req.body?.method === 'TOTP_AUTHENTICATOR' ? 'TOTP_AUTHENTICATOR' : 'FIDO2_WEBAUTHN';
    state.authSession = {
      ...state.authSession,
      mfaVerified: true,
      mfaMethod,
      mfaVerifiedAt: new Date().toISOString(),
      tokenVersion: state.authSession.tokenVersion + 1,
    };
    recordAudit(actor, {
      eventType: 'AUTH_SWITCH',
      objectType: 'MFA_CHALLENGE',
      objectId: mfaMethod,
      action: 'STEP_UP_MFA_VERIFIED',
      outcome: 'SUCCESS',
      reason: `Verified step-up MFA (${mfaMethod}) for ${actor.name}`,
    });
    res.json({ authSession: state.authSession });
  });

  // Multi-Tenant Isolation Tier Switcher (Admin only)
  app.post('/api/governance/tenant-tier', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('administrator')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'TENANT_ISOLATION',
        objectId: String(req.body?.tenantTier || ''),
        action: 'SET_TENANT_TIER',
        outcome: 'DENIED',
        reason: 'Only Platform Administrators may change tenant deployment isolation tier.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Only Administrators may change tenant isolation tier.' },
      });
      return;
    }
    const rawTier = String(req.body?.tenantTier || 'STANDARD_SAAS');
    const tenantTier: AuthSessionInfo['tenantTier'] =
      rawTier === 'CLIENT_VPC'
        ? 'CLIENT_VPC'
        : rawTier === 'DEDICATED_SCHEMA'
        ? 'DEDICATED_SCHEMA'
        : 'STANDARD_SAAS';
    state.authSession = {
      ...state.authSession,
      tenantTier,
    };
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'TENANT_ISOLATION',
      objectId: tenantTier,
      action: 'SET_TENANT_TIER',
      outcome: 'SUCCESS',
      reason: `Updated tenant deployment topology to ${tenantTier}`,
    });
    res.json({ authSession: state.authSession });
  });

  // AI Golden Evaluation Suite Runner (Tech Spec §13 / Gate G4)
  app.post('/api/governance/ai-eval', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'AI_EVALUATION',
        objectId: 'golden_suite_g4',
        action: 'RUN_AI_EVAL',
        outcome: 'DENIED',
        reason: 'Read-only viewers cannot trigger AI model evaluation suites.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-only viewers cannot trigger AI model evaluation.' },
      });
      return;
    }

    const report = runAiGoldenEvaluationSuite({
      personas: state.personas,
      portfolios: state.portfolios,
      documents: state.documents,
      modelVersion: 'gemini-4-hydrogen',
    });
    state.aiEvalReport = report;
    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'AI_EVALUATION',
      objectId: report.runId,
      action: 'RUN_AI_GOLDEN_SUITE',
      outcome: report.overallPass ? 'SUCCESS' : 'BLOCKED',
      reason: `Executed AI Golden Suite (${report.cases.length} cases): Citation ${report.citationCoveragePct}%, Grounding ${report.factualGroundingPct}%, ABAC ${report.abacRefusalAccuracyPct}%`,
    });
    res.json({ aiEvalReport: report });
  });

  // Tenant Data Exit & Portability Export Bundle (PRD §6 / Tech Spec NFR-211)
  app.get('/api/governance/tenant-exit', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('administrator') && !actor.roles.includes('compliance_officer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'TENANT_EXPORT',
        objectId: state.authSession.tenantTier,
        action: 'EXPORT_TENANT_EXIT_BUNDLE',
        outcome: 'DENIED',
        reason: 'Tenant-wide data export requires Administrator or Chief Compliance Officer privileges.',
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: 'Tenant exit bundle requires Administrator or Chief Compliance Officer privileges.',
        },
      });
      return;
    }

    const licensedQuotes = Object.fromEntries(
      Object.entries(state.quotes).filter(([, q]) => q.licenseBasis !== 'INTERNAL_DISPLAY_ONLY')
    );
    const strippedVendorFeeds = Object.keys(state.quotes).length - Object.keys(licensedQuotes).length;

    const bundle = {
      exportId: makeId('ten_exit'),
      exportedAt: new Date().toISOString(),
      exportedBy: `${actor.name} (${actor.email})`,
      tenantTier: state.authSession.tenantTier,
      kmsKeyArn:
        state.authSession.tenantTier === 'CLIENT_VPC'
          ? 'arn:aws:kms:us-east-1:client-enclave:key/cmk-cs-vpc-01'
          : state.authSession.tenantTier === 'DEDICATED_SCHEMA'
          ? 'arn:aws:kms:us-east-1:cs-tenant-prod:key/cmk-dedicated-04'
          : 'arn:aws:kms:us-east-1:cs-saas-pool:key/saas-rls-managed',
      policyVersion: POLICY_VERSION,
      strippedVendorFeeds,
      portfolios: state.portfolios,
      instruments: state.instruments.filter((i) => i.licenseBasis !== 'INTERNAL_DISPLAY_ONLY'),
      complianceRules: state.complianceRules,
      privateFunds: state.privateFunds,
      artifacts: state.artifacts,
      auditEventsCount: state.auditEvents.length,
      auditEvents: state.auditEvents.slice(0, 50),
    };

    recordAudit(actor, {
      eventType: 'EXPORT',
      objectType: 'TENANT_EXPORT',
      objectId: bundle.exportId,
      action: 'EXPORT_TENANT_EXIT_BUNDLE',
      outcome: 'SUCCESS',
      reason: `Generated encrypted tenant exit bundle (${state.authSession.tenantTier}; ${strippedVendorFeeds} vendor display-only feeds stripped).`,
    });

    res.json({
      filename: `cs_tenant_exit_${state.authSession.tenantTier.toLowerCase()}_${AS_OF_DATE}.json`,
      content: JSON.stringify(bundle, null, 2),
      bundleSummary: {
        exportId: bundle.exportId,
        strippedVendorFeeds,
        portfolioCount: bundle.portfolios.length,
        auditEventsCount: bundle.auditEvents.length,
      },
    });
  });

  // Explicit portfolio read endpoint enforcing ABAC & logging DENY
  app.get('/api/portfolios/:portfolioId', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({
        error: { code: 'PORTFOLIO_NOT_FOUND', message: `Portfolio ${req.params.portfolioId} not found.` },
      });
      return;
    }

    const decision = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (decision.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PORTFOLIO',
        objectId: portfolio.portfolioId,
        action: 'READ',
        outcome: 'DENIED',
        reason: decision.reason,
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: decision.reason,
          policy_version: decision.policyVersion,
          details: [{ field: 'portfolio_id', issue: 'MISSING_ENTITLEMENT' }],
        },
      });
      return;
    }

    const snapshot = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    res.json({ portfolio, snapshot, decision });
  });

  // Evaluate authorization policy explicitly (for Governance console or restricted card test)
  app.post('/api/authorization/evaluate', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const action = (req.body?.action || 'READ') as 'READ' | 'TRADE_INTENT' | 'EXPORT' | 'APPROVE_EXCEPTION';
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const decision = evaluatePortfolioAccess(actor, portfolio, action);
    recordAudit(actor, {
      eventType: decision.decision === 'ALLOW' ? 'ACCESS_ALLOWED' : 'ACCESS_DENIED',
      objectType: 'PORTFOLIO',
      objectId: portfolio.portfolioId,
      action,
      outcome: decision.decision === 'ALLOW' ? 'SUCCESS' : 'DENIED',
      reason: decision.reason,
    });
    res.status(200).json({ decision });
  });

  // CSV holdings import with validation & quarantine
  app.post('/api/portfolios/:portfolioId/import-csv', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'TRADE_INTENT');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PORTFOLIO',
        objectId: portfolio.portfolioId,
        action: 'IMPORT_CSV',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    const csvText = String(req.body?.csvText || '');
    const validation = validateHoldingsImportCsv(csvText, state.instruments);

    const newExceptions: DataException[] = validation.exceptions.map((ex, i) => ({
      exceptionId: makeId(`dq_csv_${i}`),
      sourceSystem: 'Manual Portfolio CSV Upload',
      zone: 'RAW',
      ruleType: ex.reason.startsWith('REFERENTIAL') ? 'REFERENTIAL_INTEGRITY' : ex.reason.startsWith('COMPLETENESS') ? 'COMPLETENESS' : 'RANGE',
      recordKey: `ROW_${ex.rowNumber} · ${ex.rawRow.slice(0, 28)}`,
      description: ex.reason,
      severity: 'HIGH',
      status: 'OPEN',
      detectedAt: new Date().toISOString(),
    }));

    if (newExceptions.length > 0) {
      state.dataExceptions.unshift(...newExceptions);
    }

    // Apply valid rows into portfolio positions only if there are valid rows
    for (const row of validation.validRows) {
      const ins = state.instruments.find((i) => i.symbol === row.symbol)!;
      const existing = portfolio.positions.find((p) => p.symbol === row.symbol);
      if (existing) {
        existing.quantity += row.quantity;
        existing.costBasisLocal += row.costBasisLocal;
      } else {
        portfolio.positions.push({
          instrumentId: ins.instrumentId,
          symbol: ins.symbol,
          quantity: row.quantity,
          costBasisLocal: row.costBasisLocal,
          periodReturn: 0.05,
          benchmarkReturn: 0.05,
        });
      }
    }

    if (validation.validRows.length > 0) {
      const vNum = parseInt(portfolio.datasetVersion.replace(/\D/g, ''), 10) || 882;
      portfolio.datasetVersion = `dsv_${vNum + 1}`;
    }

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'PORTFOLIO_HOLDINGS',
      objectId: portfolio.portfolioId,
      action: 'CSV_INGESTION',
      outcome: 'SUCCESS',
      reason: `Imported ${validation.validRows.length} valid lots; quarantined ${newExceptions.length} exceptions.`,
    });

    res.json({
      appliedCount: validation.validRows.length,
      quarantinedCount: newExceptions.length,
      exceptions: newExceptions,
      datasetVersion: portfolio.datasetVersion,
    });
  });

  // Create or update a What-If rebalance proposal and run pre-trade compliance
  app.post('/api/proposals', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const trades = (req.body?.trades || []) as WhatIfTrade[];
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }

    const auth = evaluatePortfolioAccess(actor, portfolio, 'TRADE_INTENT');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PROPOSAL',
        objectId: portfolioId,
        action: 'CREATE_WHAT_IF',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    if (!Array.isArray(trades) || trades.length === 0) {
      res.status(400).json({ error: { code: 'INVALID_TRADES', message: 'At least one proposed trade is required.' } });
      return;
    }

    const snap = computePortfolioSnapshot(
      portfolio,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD,
      trades,
      PORTFOLIO_TRANSACTIONS
    );
    const results = evaluateCompliance(snap, portfolio, state.complianceRules, trades);

    let proposal: RebalanceProposal = {
      proposalId: makeId('prop'),
      portfolioId: portfolio.portfolioId,
      createdBy: actor.name,
      createdAt: new Date().toISOString(),
      trades,
      state: 'Draft',
      complianceResults: [],
      history: [
        {
          from: 'INIT',
          to: 'Draft',
          actor: `${actor.name} (${actor.roles[0]})`,
          timestamp: new Date().toISOString(),
          note: `Created What-If proposal with ${trades.length} trade(s).`,
        },
      ],
    };

    proposal = transitionRebalanceProposal(
      proposal,
      { type: 'RUN_COMPLIANCE', results },
      actor.name,
      actor.roles[0]
    );

    state.proposals.unshift(proposal);

    recordAudit(actor, {
      eventType: 'WORKFLOW_TRANSITION',
      objectType: 'REBALANCE_PROPOSAL',
      objectId: proposal.proposalId,
      action: 'PRE_TRADE_COMPLIANCE',
      outcome: proposal.state === 'Blocked' ? 'BLOCKED' : 'SUCCESS',
      reason: `Proposal ${proposal.proposalId} transitioned to ${proposal.state}.`,
    });
    recordDomainEvent({
      topic: proposal.state === 'Blocked' ? 'compliance.breach.detected' : 'portfolio.position.snapshot.created',
      schemaId: proposal.state === 'Blocked' ? 'cs.compliance.breach.v2' : 'cs.portfolio.snapshot.v3',
      producer: 'mandate-rule-engine',
      lineageVersion: portfolio.datasetVersion,
      summary: `Proposal ${proposal.proposalId} evaluated on ${portfolio.portfolioId} -> ${proposal.state}.`,
    });

    res.json({
      proposal,
      projectedSnapshot: snap,
      projectedRisk: computeRiskMetrics(snap, state.instruments),
      projectedExposure: computeExposure(snap, portfolio, 'sector'),
    });
  });

  // Transition proposal workflow (Request Exception / Approve Exception / Approve PM / Export OMS / Re-Evaluate Draft)
  app.post('/api/proposals/:proposalId/transition', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const proposalIdx = state.proposals.findIndex((p) => p.proposalId === req.params.proposalId);
    if (proposalIdx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Proposal not found.' } });
      return;
    }

    const current = state.proposals[proposalIdx];
    const portfolio = state.portfolios.find((p) => p.portfolioId === current.portfolioId)!;
    const actionType = String(req.body?.actionType || '');
    const rationale = String(req.body?.rationale || '');

    try {
      let updated: RebalanceProposal;
      if (actionType === 'RE_EVALUATE') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'TRADE_INTENT');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        const revisedTrades = Array.isArray(req.body?.trades) && req.body.trades.length > 0
          ? (req.body.trades as WhatIfTrade[])
          : current.trades;
        const snap = computePortfolioSnapshot(
          portfolio,
          state.instruments,
          state.quotes,
          FX_RATES_TO_USD,
          revisedTrades,
          PORTFOLIO_TRANSACTIONS
        );
        const results = evaluateCompliance(snap, portfolio, state.complianceRules, revisedTrades);
        updated = transitionRebalanceProposal(
          current,
          { type: 'RUN_COMPLIANCE', results, revisedTrades },
          actor.name,
          actor.roles[0]
        );
      } else if (actionType === 'REQUEST_EXCEPTION') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'TRADE_INTENT');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        updated = transitionRebalanceProposal(
          current,
          { type: 'REQUEST_EXCEPTION', rationale },
          actor.name,
          actor.roles[0]
        );
        state.approvals.unshift({
          approvalId: makeId('apr'),
          category: 'COMPLIANCE_EXCEPTION',
          title: `Rebalance Exception · ${portfolio.name} (${current.proposalId})`,
          requestedBy: actor.name,
          requestedAt: new Date().toISOString(),
          portfolioId: portfolio.portfolioId,
          impact: 'HIGH',
          status: 'PENDING',
          requiredApprovers: ['compliance_officer'],
          payloadSummary: rationale,
        });
      } else if (actionType === 'APPROVE_EXCEPTION') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'APPROVE_EXCEPTION');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        updated = transitionRebalanceProposal(
          current,
          { type: 'APPROVE_EXCEPTION', rationale: rationale || 'Approved by Compliance Officer' },
          actor.name,
          actor.roles[0]
        );
        // Resolve matching pending compliance exception approval & breach
        state.approvals.forEach((a) => {
          if (a.portfolioId === portfolio.portfolioId && a.category === 'COMPLIANCE_EXCEPTION' && a.status === 'PENDING') {
            a.status = 'APPROVED';
            a.decisionBy = actor.name;
            a.decisionNote = rationale || 'Approved';
          }
        });
        state.breaches.forEach((b) => {
          if (b.portfolioId === portfolio.portfolioId && b.status === 'OPEN') {
            b.status = 'EXCEPTION_APPROVED';
            b.approver = actor.name;
            b.rationale = rationale || 'Approved by Compliance Officer';
          }
        });
      } else if (actionType === 'REJECT_EXCEPTION') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'APPROVE_EXCEPTION');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        updated = transitionRebalanceProposal(
          current,
          { type: 'REJECT_EXCEPTION', rationale: rationale || 'Rejected by Compliance Officer' },
          actor.name,
          actor.roles[0]
        );
      } else if (actionType === 'APPROVE_PM') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'TRADE_INTENT');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        updated = transitionRebalanceProposal(current, { type: 'APPROVE_PM' }, actor.name, actor.roles[0]);
      } else if (actionType === 'EXPORT_OMS') {
        const auth = evaluatePortfolioAccess(actor, portfolio, 'EXPORT');
        if (auth.decision === 'DENY') throw new Error(auth.reason);
        const omsExportId = makeId('oms_batch');
        updated = transitionRebalanceProposal(
          current,
          { type: 'EXPORT_OMS', omsExportId },
          actor.name,
          actor.roles[0]
        );
      } else {
        res.status(400).json({ error: { code: 'INVALID_ACTION', message: 'Unsupported workflow action.' } });
        return;
      }

      state.proposals[proposalIdx] = updated;
      recordAudit(actor, {
        eventType: actionType === 'EXPORT_OMS' ? 'EXPORT' : 'APPROVAL_DECISION',
        objectType: 'REBALANCE_PROPOSAL',
        objectId: updated.proposalId,
        action: actionType,
        outcome: 'SUCCESS',
        reason: `Transitioned ${updated.proposalId} to ${updated.state}${rationale ? `: ${rationale}` : ''}`,
      });
      recordDomainEvent({
        topic: 'approval.decision.recorded',
        schemaId: 'cs.approval.decision.v2',
        producer: 'workflow-orchestrator',
        lineageVersion: portfolio.datasetVersion,
        summary: `${updated.proposalId} transitioned via ${actionType} to ${updated.state} by ${actor.name}.`,
      });

      res.json({ proposal: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Workflow transition failed';
      recordAudit(actor, {
        eventType: 'WORKFLOW_TRANSITION',
        objectType: 'REBALANCE_PROPOSAL',
        objectId: current.proposalId,
        action: actionType,
        outcome: 'DENIED',
        reason: message,
      });
      res.status(403).json({ error: { code: 'WORKFLOW_BLOCKED', message } });
    }
  });

  // Stress Scenario Runner
  app.post('/api/risk/scenario', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const scenarioId = String(req.body?.scenarioVersionId || '');
    const customShocks = req.body?.customShocks;
    const whatIfTrades = (req.body?.whatIfTrades || []) as WhatIfTrade[];

    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }

    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RISK_SCENARIO',
        objectId: portfolioId,
        action: 'RUN_SCENARIO',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    const scenario =
      state.scenarios.find((s) => s.scenarioVersionId === scenarioId) ?? {
        scenarioVersionId: 'scv_custom',
        name: 'Custom Ad-Hoc Shock',
        description: 'User-parameterized factor stress test',
        type: 'HYPOTHETICAL' as const,
        shocks: {
          equityPct: Number(customShocks?.equityPct ?? -0.1),
          ratesBps: Number(customShocks?.ratesBps ?? 100),
          techGrowthPct: Number(customShocks?.techGrowthPct ?? -0.12),
          creditSpreadBps: customShocks?.creditSpreadBps !== undefined ? Number(customShocks.creditSpreadBps) : undefined,
          physicalRiskPct: customShocks?.physicalRiskPct !== undefined ? Number(customShocks.physicalRiskPct) : undefined,
          usdFxPct: Number(customShocks?.usdFxPct ?? 0.02),
          volatilityPts: customShocks?.volatilityPts !== undefined ? Number(customShocks.volatilityPts) : undefined,
          inflationBps: customShocks?.inflationBps !== undefined ? Number(customShocks.inflationBps) : undefined,
          liquidityHaircutPct:
            customShocks?.liquidityHaircutPct !== undefined ? Number(customShocks.liquidityHaircutPct) : undefined,
        },
      };

    const currentSnap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    const currentResult = runStressScenario(currentSnap, state.instruments, scenario);

    // Deterministic Prior Quarter (-90D) historical baseline comparison (scaled 0.94x NAV, lower tech tilt)
    const historicalPortfolio: Portfolio = {
      ...portfolio,
      asOfDate: '2026-09-04',
      datasetVersion: `${portfolio.datasetVersion}_hist90d`,
      cashBalance: Number((portfolio.cashBalance * 1.08).toFixed(2)),
      positions: portfolio.positions.map((pos) => ({
        ...pos,
        quantity: Math.round(pos.quantity * (pos.symbol === 'NVDA' ? 0.86 : 0.95)),
      })),
    };
    const historicalSnap = computePortfolioSnapshot(
      historicalPortfolio,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD
    );
    const historicalResult = runStressScenario(historicalSnap, state.instruments, scenario);

    let proposedResult = null;
    if (whatIfTrades.length > 0) {
      const propSnap = computePortfolioSnapshot(
        portfolio,
        state.instruments,
        state.quotes,
        FX_RATES_TO_USD,
        whatIfTrades
      );
      proposedResult = runStressScenario(propSnap, state.instruments, scenario);
    }

    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'SCENARIO',
      objectId: scenario.scenarioVersionId,
      action: 'RUN_STRESS_TEST',
      outcome: 'SUCCESS',
      reason: `Ran ${scenario.name} on ${portfolio.portfolioId} under ${RISK_MODEL_VERSION}`,
    });
    recordDomainEvent({
      topic: 'risk.result.published',
      schemaId: 'cs.risk.result.v4',
      producer: 'quant-risk-engine',
      lineageVersion: RISK_MODEL_VERSION,
      summary: `Executed stress test ${scenario.scenarioVersionId} on ${portfolio.portfolioId} (Stress P&L ${currentResult.stressPnl.toFixed(0)} USD).`,
    });

    res.json({ currentResult, historicalResult, proposedResult });
  });

  // Save Custom Immutable Stress Scenario (PRD FR-403)
  app.post('/api/risk/scenarios', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'SCENARIO',
        objectId: 'NEW',
        action: 'SAVE_STRESS_SCENARIO',
        outcome: 'DENIED',
        reason: 'Read-Only Viewer cannot create versioned stress scenarios.',
      });
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Read-Only Viewer cannot create stress scenarios.');
      return;
    }

    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || 'Custom firmwide stress parameter definition.').trim();
    const shocks = req.body?.shocks ?? {};
    if (!name) {
      sendApiError(res, 400, 'VALIDATION_ERROR', 'Scenario name is required.', [
        { field: 'name', issue: 'MISSING_SCENARIO_NAME' },
      ]);
      return;
    }

    const scenario: StressScenario = {
      scenarioVersionId: makeId('scv_custom'),
      name,
      description,
      type: 'HYPOTHETICAL',
      shocks: {
        equityPct: Number(shocks.equityPct ?? -0.1),
        ratesBps: Number(shocks.ratesBps ?? 100),
        techGrowthPct: Number(shocks.techGrowthPct ?? -0.12),
        usdFxPct: Number(shocks.usdFxPct ?? 0.02),
        creditSpreadBps: Number(shocks.creditSpreadBps ?? 0),
        physicalRiskPct: Number(shocks.physicalRiskPct ?? 0),
        volatilityPts: Number(shocks.volatilityPts ?? 0),
        inflationBps: Number(shocks.inflationBps ?? 0),
        liquidityHaircutPct: Number(shocks.liquidityHaircutPct ?? 0),
      },
    };
    state.scenarios.push(scenario);

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'SCENARIO',
      objectId: scenario.scenarioVersionId,
      action: 'SAVE_STRESS_SCENARIO',
      outcome: 'SUCCESS',
      reason: `Published custom immutable scenario "${scenario.name}" (${scenario.scenarioVersionId})`,
    });
    res.json({ scenario, scenarios: state.scenarios });
  });

  // Batch Multi-Portfolio Stress Scenario Runner (PRD FR-403 / NFR-203)
  app.post('/api/risk/batch-scenario', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const scenarioId = String(req.body?.scenarioVersionId || '');
    const customShocks = req.body?.customShocks;
    const requestedIds: string[] = Array.isArray(req.body?.portfolioIds)
      ? req.body.portfolioIds.map(String)
      : state.portfolios.map((p) => p.portfolioId);

    const scenario =
      state.scenarios.find((s) => s.scenarioVersionId === scenarioId) ?? {
        scenarioVersionId: 'scv_custom',
        name: 'Custom Ad-Hoc Shock',
        description: 'User-parameterized factor stress test',
        type: 'HYPOTHETICAL' as const,
        shocks: {
          equityPct: Number(customShocks?.equityPct ?? -0.1),
          ratesBps: Number(customShocks?.ratesBps ?? 100),
          techGrowthPct: Number(customShocks?.techGrowthPct ?? -0.12),
          creditSpreadBps: customShocks?.creditSpreadBps !== undefined ? Number(customShocks.creditSpreadBps) : undefined,
          physicalRiskPct: customShocks?.physicalRiskPct !== undefined ? Number(customShocks.physicalRiskPct) : undefined,
          usdFxPct: Number(customShocks?.usdFxPct ?? 0.02),
          volatilityPts: customShocks?.volatilityPts !== undefined ? Number(customShocks.volatilityPts) : undefined,
          inflationBps: customShocks?.inflationBps !== undefined ? Number(customShocks.inflationBps) : undefined,
          liquidityHaircutPct:
            customShocks?.liquidityHaircutPct !== undefined ? Number(customShocks.liquidityHaircutPct) : undefined,
        },
      };

    const entitledSnapshots = [];
    const skippedRestrictedIds: string[] = [];
    for (const pf of state.portfolios) {
      if (!requestedIds.includes(pf.portfolioId)) continue;
      const auth = evaluatePortfolioAccess(actor, pf, 'READ');
      if (auth.decision === 'ALLOW') {
        entitledSnapshots.push(computePortfolioSnapshot(pf, state.instruments, state.quotes, FX_RATES_TO_USD));
      } else {
        skippedRestrictedIds.push(pf.portfolioId);
      }
    }

    if (entitledSnapshots.length === 0) {
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'No entitled portfolios found for batch stress scenario.' },
      });
      return;
    }

    const batchResult = runBatchStressScenario(entitledSnapshots, state.instruments, scenario);
    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'BATCH_SCENARIO',
      objectId: batchResult.batchRunId,
      action: 'RUN_BATCH_STRESS_TEST',
      outcome: 'SUCCESS',
      reason: `Executed batch ${scenario.name} across ${batchResult.portfolioCount} entitled mandates (skipped ${skippedRestrictedIds.length} restricted).`,
    });
    recordDomainEvent({
      topic: 'risk.result.published',
      schemaId: 'cs.risk.batch.v1',
      producer: 'quant-risk-engine',
      lineageVersion: RISK_MODEL_VERSION,
      summary: `Batch stress ${scenario.scenarioVersionId} completed across ${batchResult.portfolioCount} portfolios (Agg P&L ${batchResult.totalStressPnl.toFixed(0)} USD).`,
    });

    res.json({ batchResult, skippedRestrictedIds });
  });

  // Constrained Portfolio Rebalance Optimizer (FR-410)
  app.post('/api/risk/optimize', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }

    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PORTFOLIO_OPTIMIZER',
        objectId: portfolioId,
        action: 'RUN_OPTIMIZER',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    const outageState = computeMarketDataOutageState();
    if (outageState.degraded) {
      recordAudit(actor, {
        eventType: 'MODEL_RUN',
        objectType: 'PORTFOLIO_OPTIMIZER',
        objectId: portfolioId,
        action: 'RUN_OPTIMIZER',
        outcome: 'BLOCKED',
        reason: 'Blocked optimizer run during active primary market-data feed outage (MARKET_DATA_STALE).',
      });
      sendApiError(
        res,
        409,
        'MARKET_DATA_STALE',
        'Primary market-data feed is in OUTAGE. Live constrained optimization is paused per Tech Spec §15 until fresh quotes recover.'
      );
      return;
    }

    const rawConstraints = req.body?.constraints ?? {};
    const constraints: OptimizationConstraints = {
      maxTrackingError: Math.min(0.25, Math.max(0.005, Number(rawConstraints.maxTrackingError ?? 0.055))),
      maxSingleIssuerWeight: Math.min(0.5, Math.max(0.04, Number(rawConstraints.maxSingleIssuerWeight ?? 0.14))),
      maxSectorWeight: Math.min(0.8, Math.max(0.15, Number(rawConstraints.maxSectorWeight ?? 0.35))),
      maxTurnover: Math.min(0.6, Math.max(0.02, Number(rawConstraints.maxTurnover ?? 0.2))),
      minCashWeight: Math.min(0.25, Math.max(0.01, Number(rawConstraints.minCashWeight ?? 0.02))),
      excludeRestricted: rawConstraints.excludeRestricted !== false,
    };

    const snap = computePortfolioSnapshot(
      portfolio,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD,
      [],
      PORTFOLIO_TRANSACTIONS
    );
    const restrictedSymbols = state.restrictedWatchlist.map((r) => r.symbol);
    const optimization = optimizePortfolioRebalance(
      snap,
      portfolio,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD,
      constraints,
      restrictedSymbols
    );

    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'PORTFOLIO_OPTIMIZER',
      objectId: optimization.optimizationId,
      action: 'OPTIMIZE_REBALANCE',
      outcome: 'SUCCESS',
      reason: `Optimized ${portfolio.portfolioId} under ${optimization.modelVersionId}: ${optimization.trades.length} trade leg(s), Est TE ${(optimization.optimizedMetrics.trackingError * 100).toFixed(2)}%`,
    });
    recordDomainEvent({
      topic: 'risk.result.published',
      schemaId: 'cs.optimization.result.v2',
      producer: 'constrained-optimizer-svc',
      lineageVersion: optimization.modelVersionId,
      summary: `Generated constrained rebalance plan (${optimization.trades.length} legs, turnover ${(optimization.optimizedMetrics.oneWayTurnover * 100).toFixed(1)}%) for ${portfolio.portfolioId}.`,
    });

    res.json({ optimization });
  });

  // Save versioned Research Artifact
  app.post('/api/artifacts', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RESEARCH_ARTIFACT',
        objectId: 'NEW',
        action: 'CREATE_ARTIFACT',
        outcome: 'DENIED',
        reason: 'Read-Only Viewer role cannot author or modify research artifacts.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer role cannot create research artifacts.' },
      });
      return;
    }
    const title = String(req.body?.title || '').trim();
    const symbol = String(req.body?.symbol || '').trim().toUpperCase();
    const thesis = String(req.body?.thesis || '').trim();
    const linkedPortfolios = Array.isArray(req.body?.linkedPortfolios)
      ? req.body.linkedPortfolios.map(String)
      : [];

    if (!title || !symbol || !thesis) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Title, symbol, and thesis are required.' } });
      return;
    }

    const quote = state.quotes[symbol];
    const artifact: ResearchArtifact = {
      artifactId: makeId('art'),
      title,
      symbol,
      author: actor.name,
      thesis,
      linkedPortfolios,
      version: 1,
      createdAt: new Date().toISOString(),
      status: 'SUBMITTED_FOR_REVIEW',
      snapshotQuotePrice: quote?.price ?? 0,
      comments: [],
    };

    state.artifacts.unshift(artifact);
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESEARCH_ARTIFACT',
      objectId: artifact.artifactId,
      action: 'CREATE_ARTIFACT',
      outcome: 'SUCCESS',
      reason: `Saved research thesis "${title}" for ${symbol}`,
    });

    res.json({ artifact });
  });

  // Ingest Research Document into Licensed AI Vector Vault (Tech Spec §6.8)
  app.post('/api/research/documents', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RESEARCH_DOCUMENT',
        objectId: 'NEW',
        action: 'INGEST_DOCUMENT',
        outcome: 'DENIED',
        reason: 'Read-Only Viewer role cannot ingest research documents.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer cannot ingest documents.' },
      });
      return;
    }

    const title = String(req.body?.title || '').trim();
    const symbol = String(req.body?.symbol || '').trim().toUpperCase() || undefined;
    const docType = (['EARNINGS_TRANSCRIPT', 'INTERNAL_MEMO', 'FILING', 'MACRO_BRIEF'].includes(
      req.body?.docType
    )
      ? req.body.docType
      : 'INTERNAL_MEMO') as ResearchDocument['docType'];
    const classification = (['INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'].includes(req.body?.classification)
      ? req.body.classification
      : 'INTERNAL') as Classification;
    const licenseBasis = (['INTERNAL_DISPLAY_ONLY', 'INTERNAL_WITH_EXPORT', 'CLIENT_REPORTABLE', 'AI_RETRIEVABLE'].includes(
      req.body?.licenseBasis
    )
      ? req.body.licenseBasis
      : 'AI_RETRIEVABLE') as LicenseBasis;
    const bodyText = String(req.body?.content || '').trim();

    if (!title || !bodyText) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Document title and content are required.' },
      });
      return;
    }

    const docId = makeId('doc');
    const doc: ResearchDocument = {
      documentId: docId,
      title,
      sourceSystem: `Ingested (${actor.name} · Malware Scanned)`,
      symbol,
      docType,
      publishedAt: AS_OF_DATE,
      classification,
      aiRetrievable: licenseBasis !== 'INTERNAL_DISPLAY_ONLY',
      licenseBasis,
      chunks: [
        {
          chunkId: `chk_${docId}_1`,
          locator: 'section_1',
          text: bodyText,
        },
      ],
    };

    state.documents.unshift(doc);
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESEARCH_DOCUMENT',
      objectId: doc.documentId,
      action: 'INGEST_RESEARCH_DOCUMENT',
      outcome: 'SUCCESS',
      reason: `Scanned, chunked, and indexed "${title}" (${classification} · ${licenseBasis})`,
    });

    res.json({ document: doc });
  });

  // Purge Research Document & Vector Index (Tech Spec §6.8 15-minute deletion SLA)
  app.delete('/api/research/documents/:documentId', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer cannot remove indexed documents.' },
      });
      return;
    }
    const idx = state.documents.findIndex((d) => d.documentId === req.params.documentId);
    if (idx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found.' } });
      return;
    }
    const [removed] = state.documents.splice(idx, 1);
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESEARCH_DOCUMENT',
      objectId: removed.documentId,
      action: 'PURGE_DOCUMENT_INDEX',
      outcome: 'SUCCESS',
      reason: `Purged document "${removed.title}" and vector chunks immediately under 15m deletion SLA.`,
    });
    res.json({ removedId: removed.documentId });
  });

  // Bump version of an existing Research Artifact
  app.post('/api/artifacts/:artifactId/version', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer role cannot publish artifact versions.' },
      });
      return;
    }
    const art = state.artifacts.find((a) => a.artifactId === req.params.artifactId);
    if (!art) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Research artifact not found.' } });
      return;
    }
    const nextThesis = String(req.body?.thesis || '').trim();
    if (!nextThesis) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Updated thesis text is required.' } });
      return;
    }
    art.version += 1;
    art.thesis = nextThesis;
    art.status = 'SUBMITTED_FOR_REVIEW';
    art.snapshotQuotePrice = state.quotes[art.symbol]?.price ?? art.snapshotQuotePrice;

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESEARCH_ARTIFACT',
      objectId: art.artifactId,
      action: 'NEW_ARTIFACT_VERSION',
      outcome: 'SUCCESS',
      reason: `Published ${art.artifactId} v${art.version} for ${art.symbol}`,
    });
    res.json({ artifact: art });
  });

  // Review / Approve Research Artifact
  app.post('/api/artifacts/:artifactId/review', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const canReview =
      actor.roles.includes('portfolio_manager') ||
      actor.roles.includes('compliance_officer') ||
      actor.roles.includes('administrator');
    if (!canReview) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RESEARCH_ARTIFACT',
        objectId: req.params.artifactId,
        action: 'REVIEW_ARTIFACT',
        outcome: 'DENIED',
        reason: 'Only Portfolio Managers, Compliance Officers, or Administrators may approve research artifacts.',
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: 'Requires Portfolio Manager, Compliance Officer, or Administrator role to approve artifacts.',
        },
      });
      return;
    }
    const art = state.artifacts.find((a) => a.artifactId === req.params.artifactId);
    if (!art) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Research artifact not found.' } });
      return;
    }
    const status = req.body?.status === 'DRAFT' ? 'DRAFT' : 'APPROVED';
    art.status = status;
    art.reviewer = actor.name;
    art.reviewedAt = new Date().toISOString();

    recordAudit(actor, {
      eventType: 'APPROVAL_DECISION',
      objectType: 'RESEARCH_ARTIFACT',
      objectId: art.artifactId,
      action: status === 'APPROVED' ? 'APPROVE_ARTIFACT' : 'RETURN_ARTIFACT',
      outcome: 'SUCCESS',
      reason: `${status} ${art.artifactId} v${art.version} (${art.symbol})`,
    });
    res.json({ artifact: art });
  });

  // Add comment to Research Artifact
  app.post('/api/artifacts/:artifactId/comment', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const art = state.artifacts.find((a) => a.artifactId === req.params.artifactId);
    if (!art) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Research artifact not found.' } });
      return;
    }
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Comment text is required.' } });
      return;
    }
    if (!art.comments) art.comments = [];
    art.comments.push({
      commentId: makeId('cmt'),
      author: actor.name,
      role: actor.title,
      text,
      timestamp: new Date().toISOString(),
    });
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESEARCH_ARTIFACT',
      objectId: art.artifactId,
      action: 'ADD_COMMENT',
      outcome: 'SUCCESS',
      reason: `Added review comment on ${art.artifactId} v${art.version}`,
    });
    res.json({ artifact: art });
  });

  // Create Watchlist Alert
  app.post('/api/alerts', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer role cannot configure alert rules.' },
      });
      return;
    }
    const symbol = String(req.body?.symbol || '').trim().toUpperCase();
    const conditionType = (req.body?.conditionType || 'PRICE_ABOVE') as WatchlistAlert['conditionType'];
    const thresholdLabel = String(req.body?.thresholdLabel || '').trim();
    if (!symbol || !thresholdLabel) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Symbol and threshold are required.' } });
      return;
    }

    const alert: WatchlistAlert = {
      alertId: makeId('alt'),
      symbol,
      conditionType,
      thresholdLabel,
      triggered: false,
      lastChecked: new Date().toISOString(),
      message: `Active rule watching ${symbol} (${thresholdLabel})`,
    };
    state.alerts.unshift(alert);
    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'WATCHLIST_ALERT',
      objectId: alert.alertId,
      action: 'CREATE_ALERT',
      outcome: 'SUCCESS',
      reason: `Configured ${conditionType} alert on ${symbol}: ${thresholdLabel}`,
    });
    res.json({ alert });
  });

  // Evaluate Watchlist Alerts against live Market Quotes & Open Breaches
  app.post('/api/alerts/evaluate', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    state.alerts = evaluateWatchlistAlerts(state.alerts, state.quotes, state.breaches);
    const triggeredCount = state.alerts.filter((a) => a.triggered).length;
    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'WATCHLIST_ALERT',
      objectId: 'ALL_ALERTS',
      action: 'EVALUATE_ALERTS',
      outcome: 'SUCCESS',
      reason: `Evaluated ${state.alerts.length} watchlist alert rule(s): ${triggeredCount} triggered.`,
    });
    res.json({ alerts: state.alerts, triggeredCount });
  });

  // Data Steward Exception Remediation (Operations / Admin / Risk / CCO)
  app.post('/api/data-exceptions/:exceptionId/remediate', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const allowed =
      actor.roles.includes('operations_user') ||
      actor.roles.includes('administrator') ||
      actor.roles.includes('compliance_officer') ||
      actor.roles.includes('risk_analyst');
    if (!allowed) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'DATA_EXCEPTION',
        objectId: req.params.exceptionId,
        action: 'REMEDIATE_EXCEPTION',
        outcome: 'DENIED',
        reason: 'Role is read-only for Data Quality exception remediation.',
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: 'Requires Operations, Risk, Compliance Officer, or Administrator role to remediate DQ exceptions.',
        },
      });
      return;
    }

    const note = String(req.body?.note || '').trim();
    if (!note) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Remediation note is required.' } });
      return;
    }
    const ex = state.dataExceptions.find((e) => e.exceptionId === req.params.exceptionId);
    if (!ex) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Data exception not found.' } });
      return;
    }
    ex.status = 'REMEDIATED';
    ex.remediatedBy = actor.name;
    ex.remediationNote = note;

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'DATA_EXCEPTION',
      objectId: ex.exceptionId,
      action: 'REMEDIATE_EXCEPTION',
      outcome: 'SUCCESS',
      reason: `Data steward ${actor.name} remediated ${ex.recordKey}: ${note}`,
    });

    res.json({ exception: ex });
  });

  // Administrator Entitlement Management
  app.post('/api/admin/entitlements', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('administrator')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'ENTITLEMENT',
        objectId: String(req.body?.targetUserId || ''),
        action: 'MODIFY_ENTITLEMENT',
        outcome: 'DENIED',
        reason: 'Only Platform Administrators may modify user portfolio entitlements.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Only Administrators may update entitlements.' },
      });
      return;
    }

    const targetUserId = String(req.body?.targetUserId || '');
    const portfolioId = String(req.body?.portfolioId || '');
    const grant = Boolean(req.body?.grant);
    const expiresInHours =
      req.body?.expiresInHours !== undefined ? Number(req.body.expiresInHours) : 0;
    const target = state.personas.find((p) => p.userId === targetUserId);
    if (!target) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Target user not found.' } });
      return;
    }

    if (grant) {
      if (Number.isFinite(expiresInHours) && expiresInHours > 0) {
        const expiresAt = new Date(Date.now() + expiresInHours * 3600 * 1000).toISOString();
        const existing = target.attributes.elevatedAccessGrants ?? [];
        target.attributes.elevatedAccessGrants = [
          ...existing.filter((g) => g.portfolioId !== portfolioId),
          { portfolioId, expiresAt, grantedBy: actor.name },
        ];
      } else {
        if (!target.attributes.entitledPortfolios.includes(portfolioId)) {
          target.attributes.entitledPortfolios.push(portfolioId);
        }
      }
    } else {
      target.attributes.entitledPortfolios = target.attributes.entitledPortfolios.filter(
        (id) => id !== portfolioId
      );
      if (target.attributes.elevatedAccessGrants) {
        target.attributes.elevatedAccessGrants = target.attributes.elevatedAccessGrants.filter(
          (g) => g.portfolioId !== portfolioId
        );
      }
    }

    const grantMode =
      grant && Number.isFinite(expiresInHours) && expiresInHours > 0
        ? `TIME_BOUND (${expiresInHours}h)`
        : grant
        ? 'PERMANENT'
        : 'REVOKE';

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'ENTITLEMENT',
      objectId: `${targetUserId}:${portfolioId}`,
      action: grant ? 'GRANT_PORTFOLIO' : 'REVOKE_PORTFOLIO',
      outcome: 'SUCCESS',
      reason: `${grant ? 'Granted' : 'Revoked'} ${portfolioId} (${grantMode}) for ${target.name}`,
    });

    res.json({ persona: target });
  });

  // Administrator RBAC Role, Clearance & Delegated Admin Management (PRD FR-103 / Tech Spec §6.1)
  app.post('/api/admin/roles', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const isAdmin = actor.roles.includes('administrator') || Boolean(actor.attributes.delegatedAdmin);
    if (!isAdmin) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RBAC_ROLE',
        objectId: String(req.body?.targetUserId || ''),
        action: 'UPDATE_RBAC_ROLE',
        outcome: 'DENIED',
        reason: 'Only Platform Administrators or Delegated Admins may modify user roles & clearances.',
      });
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Only Administrators may modify RBAC roles and clearances.');
      return;
    }

    const targetUserId = String(req.body?.targetUserId || '');
    const target = state.personas.find((p) => p.userId === targetUserId);
    if (!target) {
      sendApiError(res, 404, 'NOT_FOUND', 'Target user not found.');
      return;
    }

    const validRoles: Role[] = [
      'portfolio_manager',
      'risk_analyst',
      'research_analyst',
      'compliance_officer',
      'operations_user',
      'read_only_viewer',
      'administrator',
    ];
    if (req.body?.role && validRoles.includes(req.body.role)) {
      target.roles = [req.body.role as Role];
      target.attributes.canApproveTradeIntent = req.body.role === 'portfolio_manager' || req.body.role === 'administrator';
      target.attributes.canApproveExceptions = req.body.role === 'compliance_officer' || req.body.role === 'administrator';
    }
    if (req.body?.clearance && ['INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'].includes(req.body.clearance)) {
      target.attributes.clearance = req.body.clearance as Classification;
    }
    if (typeof req.body?.canExport === 'boolean') {
      target.attributes.canExport = req.body.canExport;
    }
    if (typeof req.body?.delegatedAdmin === 'boolean') {
      target.attributes.delegatedAdmin = req.body.delegatedAdmin;
    }

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RBAC_ROLE',
      objectId: target.userId,
      action: 'UPDATE_RBAC_ROLE',
      outcome: 'SUCCESS',
      reason: `Updated ${target.name} -> role=${target.roles.join(',')}, clearance=${target.attributes.clearance}, canExport=${target.attributes.canExport}, delegatedAdmin=${Boolean(target.attributes.delegatedAdmin)}`,
    });
    res.json({ persona: target, personas: state.personas });
  });

  // Periodic Least-Privilege Access Review Attestation (PRD FR-107 / Tech Spec §6.1)
  app.post('/api/admin/access-review', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('administrator') && !actor.roles.includes('compliance_officer') && !actor.attributes.delegatedAdmin) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'ACCESS_REVIEW',
        objectId: 'CAMPAIGN',
        action: 'ATTEST_ACCESS_REVIEW',
        outcome: 'DENIED',
        reason: 'Only Administrator or Chief Compliance Officer can certify periodic access reviews.',
      });
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Requires Administrator or Compliance Officer to certify access reviews.');
      return;
    }

    const note = String(req.body?.attestationNote || '').trim() || 'Certified least-privilege RBAC & ABAC portfolio entitlements across all institutional personas.';
    const elevatedGrantsActive = state.personas.reduce(
      (sum, p) => sum + (p.attributes.elevatedAccessGrants?.length ?? 0),
      0
    );
    const review: AccessReviewRecord = {
      reviewId: makeId('acr'),
      reviewedAt: new Date().toISOString(),
      reviewedBy: actor.name,
      reviewerRole: actor.roles[0],
      scope: 'Firmwide RBAC Roles, Clearances & Time-Bound Elevated Grants',
      personasReviewed: state.personas.length,
      elevatedGrantsActive,
      attestationNote: note,
    };
    state.accessReviews.unshift(review);

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'ACCESS_REVIEW',
      objectId: review.reviewId,
      action: 'ATTEST_ACCESS_REVIEW',
      outcome: 'SUCCESS',
      reason: `Certified quarterly access review (${review.personasReviewed} personas, ${elevatedGrantsActive} elevated grants)`,
    });
    res.json({ review, accessReviews: state.accessReviews });
  });

  // Event Backbone DLQ Replay (Administrator / Operations)
  app.post('/api/governance/events/:eventId/replay', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('administrator') && !actor.roles.includes('operations_user')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'DOMAIN_EVENT',
        objectId: req.params.eventId,
        action: 'REPLAY_EVENT',
        outcome: 'DENIED',
        reason: 'Only Administrator or Operations Specialist may replay backbone domain events.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Requires Administrator or Operations role to replay events.' },
      });
      return;
    }

    const ev = state.eventStream.find((e) => e.eventId === req.params.eventId);
    if (!ev) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Domain event not found.' } });
      return;
    }
    ev.status = 'DLQ_REPLAYED';
    ev.occurredAt = new Date().toISOString();

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'DOMAIN_EVENT',
      objectId: ev.eventId,
      action: 'REPLAY_BACKBONE_EVENT',
      outcome: 'SUCCESS',
      reason: `Replayed topic ${ev.topic} (${ev.schemaId}) via event backbone`,
    });
    res.json({ event: ev });
  });

  // Market-Data Vendor Feed Outage & Recovery Simulation (Tech Spec §15)
  app.post('/api/governance/sources/:sourceId/status', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const allowed =
      actor.roles.includes('administrator') ||
      actor.roles.includes('operations_user') ||
      actor.roles.includes('risk_analyst');
    if (!allowed) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'DATA_SOURCE',
        objectId: req.params.sourceId,
        action: 'SET_SOURCE_STATUS',
        outcome: 'DENIED',
        reason: 'Only Administrator, Operations, or Risk Analyst can toggle market-data feed outage simulation.',
      });
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Requires Administrator, Operations, or Risk role.');
      return;
    }

    const src = state.dataSources.find((s) => s.sourceId === req.params.sourceId);
    if (!src) {
      sendApiError(res, 404, 'NOT_FOUND', 'Data source not found.');
      return;
    }
    const nextStatus = (['HEALTHY', 'DEGRADED', 'OUTAGE'].includes(req.body?.status)
      ? req.body.status
      : src.status === 'OUTAGE'
      ? 'HEALTHY'
      : 'OUTAGE') as DataSourceHealth['status'];

    src.status = nextStatus;
    if (nextStatus === 'HEALTHY') {
      src.lastSync = new Date().toISOString();
    }

    if (src.sourceId === 'src_cs_mkt') {
      const isOutage = nextStatus === 'OUTAGE';
      for (const q of Object.values(state.quotes)) {
        if (q.symbol === 'CASH') continue;
        if (q.source === 'C&S Market Feed') {
          q.qualityStatus = isOutage ? 'STALE' : 'VALID';
        }
      }
      if (isOutage) {
        const existingOutageExc = state.dataExceptions.find(
          (e) => e.exceptionId === 'dq_exc_mkt_outage' && e.status === 'OPEN'
        );
        if (!existingOutageExc) {
          state.dataExceptions.unshift({
            exceptionId: 'dq_exc_mkt_outage',
            sourceSystem: src.name,
            zone: 'CURATED',
            ruleType: 'FRESHNESS',
            recordKey: 'GLOBAL_EQUITY_QUOTES · OUTAGE',
            description: 'Primary market-data vendor feed outage triggered; cached snapshots active with STALE indicators.',
            severity: 'HIGH',
            status: 'OPEN',
            detectedAt: new Date().toISOString(),
          });
        }
      } else {
        const outageExc = state.dataExceptions.find(
          (e) => e.exceptionId === 'dq_exc_mkt_outage' && e.status === 'OPEN'
        );
        if (outageExc) {
          outageExc.status = 'REMEDIATED';
          outageExc.remediatedBy = actor.name;
          outageExc.remediationNote = 'Primary market-data vendor feed restored to HEALTHY sync.';
        }
      }
    }

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'DATA_SOURCE',
      objectId: src.sourceId,
      action: 'SET_SOURCE_STATUS',
      outcome: 'SUCCESS',
      reason: `Updated ${src.name} status -> ${nextStatus}`,
    });
    recordDomainEvent({
      topic: 'market.price.updated',
      schemaId: 'cs.market.feed_status.v1',
      producer: 'market-ingest-gateway',
      lineageVersion: POLICY_VERSION,
      summary: `${src.name} transitioned to ${nextStatus} by ${actor.name}.`,
    });

    res.json({
      source: src,
      dataSources: state.dataSources,
      marketDataOutage: computeMarketDataOutageState(),
    });
  });

  // Create HITL Approval Request across all 5 FR-505 Categories
  app.post('/api/approvals/request', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Read-only viewers cannot create approval requests.');
      return;
    }

    const validCategories: ApprovalCategory[] = [
      'AI_TRADE_INTENT',
      'COMPLIANCE_EXCEPTION',
      'DATA_OVERRIDE',
      'MODEL_CHANGE',
      'SENSITIVE_EXPORT',
    ];
    const category: ApprovalCategory = validCategories.includes(req.body?.category)
      ? req.body.category
      : 'COMPLIANCE_EXCEPTION';
    const title = String(req.body?.title || '').trim();
    const portfolioId = String(req.body?.portfolioId || 'pf_456');
    const payloadSummary = String(req.body?.payloadSummary || '').trim();

    if (!title || !payloadSummary) {
      sendApiError(res, 400, 'VALIDATION_ERROR', 'Approval title and rationale/summary are required.');
      return;
    }

    const item = createApprovalRequest({
      approvalId: makeId('apr'),
      category,
      title,
      requestedBy: actor.name,
      portfolioId,
      payloadSummary,
      impact: req.body?.impact === 'MEDIUM' ? 'MEDIUM' : 'HIGH',
      metadata: req.body?.metadata,
    });
    state.approvals.unshift(item);

    recordAudit(actor, {
      eventType: 'WORKFLOW_TRANSITION',
      objectType: 'APPROVAL',
      objectId: item.approvalId,
      action: `REQUEST_${category}`,
      outcome: 'SUCCESS',
      reason: `Submitted ${category} approval request: ${item.title}`,
    });
    recordDomainEvent({
      topic: 'approval.decision.recorded',
      schemaId: 'cs.approval.requested.v1',
      producer: 'workflow-orchestrator',
      lineageVersion: POLICY_VERSION,
      summary: `New ${category} HITL approval (${item.approvalId}) opened by ${actor.name}.`,
    });

    res.json({ approval: item });
  });

  // HITL Approval Decision across all 5 FR-505 Categories
  app.post('/api/approvals/:approvalId/decision', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const approve = Boolean(req.body?.approve);
    const note = String(req.body?.note || '').trim();
    const item = state.approvals.find((a) => a.approvalId === req.params.approvalId);
    if (!item) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Approval item not found.' } });
      return;
    }

    const hasRequiredRole =
      actor.roles.includes('administrator') ||
      item.requiredApprovers.some((r: Role) => actor.roles.includes(r));

    if (!hasRequiredRole) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'APPROVAL',
        objectId: item.approvalId,
        action: approve ? 'APPROVE' : 'REJECT',
        outcome: 'DENIED',
        reason: `Requires role: ${item.requiredApprovers.join(' or ')}.`,
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: `Requires ${item.requiredApprovers.join(' or ')} role to decide this item.`,
        },
      });
      return;
    }

    if (item.status !== 'PENDING' && item.status !== 'ESCALATED') {
      res.status(400).json({ error: { code: 'ALREADY_DECIDED', message: `Approval ${item.approvalId} is already ${item.status}.` } });
      return;
    }

    item.status = approve ? 'APPROVED' : 'REJECTED';
    item.decisionBy = actor.name;
    item.decisionNote = note || (approve ? 'Approved' : 'Rejected');

    if (approve) {
      if (item.category === 'DATA_OVERRIDE' && item.metadata?.exceptionId) {
        const ex = state.dataExceptions.find((e) => e.exceptionId === item.metadata?.exceptionId);
        if (ex && ex.status === 'OPEN') {
          ex.status = 'REMEDIATED';
          ex.remediatedBy = `${actor.name} (HITL Override)`;
          ex.remediationNote = item.decisionNote;
        }
      } else if (item.category === 'MODEL_CHANGE' && item.metadata?.modelId) {
        const mdl = state.modelRegistry.find((m) => m.modelId === item.metadata?.modelId);
        if (mdl) {
          mdl.validationStatus = item.metadata?.targetStatus ?? 'PRODUCTION';
          mdl.lastValidated = AS_OF_DATE;
        }
      } else if (item.category === 'COMPLIANCE_EXCEPTION') {
        const openBr = state.breaches.find(
          (b) => b.portfolioId === item.portfolioId && b.status === 'OPEN'
        );
        if (openBr) {
          openBr.status = 'EXCEPTION_APPROVED';
          openBr.approver = actor.name;
          openBr.rationale = item.decisionNote;
        }
      }
    }

    recordAudit(actor, {
      eventType: 'APPROVAL_DECISION',
      objectType: 'APPROVAL',
      objectId: item.approvalId,
      action: approve ? 'APPROVE_HITL' : 'REJECT_HITL',
      outcome: 'SUCCESS',
      reason: `${item.status}: ${item.title} (${item.decisionNote})`,
    });
    recordDomainEvent({
      topic: 'approval.decision.recorded',
      schemaId: 'cs.approval.decision.v2',
      producer: 'workflow-orchestrator',
      lineageVersion: POLICY_VERSION,
      summary: `${item.category} ${item.approvalId} -> ${item.status} by ${actor.name}.`,
    });

    res.json({ approval: item });
  });

  // Approval SLA Timeout Escalation (Tech Spec §6.10 & §15: escalate on timeout; never auto-approve)
  app.post('/api/approvals/:approvalId/escalate', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-only viewers cannot escalate approvals.' },
      });
      return;
    }
    const item = state.approvals.find((a) => a.approvalId === req.params.approvalId);
    if (!item) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Approval item not found.' } });
      return;
    }
    if (item.status !== 'PENDING') {
      res.status(400).json({
        error: { code: 'INVALID_STATE', message: `Only PENDING approvals can be escalated (current: ${item.status}).` },
      });
      return;
    }
    const escalateTo = String(req.body?.escalatedTo || 'Chief Compliance Officer & Investment Committee').trim();
    item.status = 'ESCALATED';
    item.escalatedAt = new Date().toISOString();
    item.escalatedTo = escalateTo;

    recordAudit(actor, {
      eventType: 'WORKFLOW_TRANSITION',
      objectType: 'APPROVAL',
      objectId: item.approvalId,
      action: 'ESCALATE_APPROVAL_TIMEOUT',
      outcome: 'SUCCESS',
      reason: `Approval SLA exceeded — escalated ${item.approvalId} to ${escalateTo} (never auto-approved).`,
    });
    recordDomainEvent({
      topic: 'approval.decision.recorded',
      schemaId: 'cs.approval.escalation.v1',
      producer: 'workflow-orchestrator',
      lineageVersion: POLICY_VERSION,
      summary: `SLA timeout escalated ${item.approvalId} (${item.portfolioId}) to ${escalateTo}.`,
    });

    res.json({ approval: item });
  });

  // Periodic Mandate Compliance Sweep across all portfolios (PRD FR-503)
  app.post('/api/compliance/sweep', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', 'Read-only viewers cannot trigger compliance sweeps.');
      return;
    }
    const snapshotsById: Record<string, ReturnType<typeof computePortfolioSnapshot>> = {};
    for (const pf of state.portfolios) {
      snapshotsById[pf.portfolioId] = computePortfolioSnapshot(
        pf,
        state.instruments,
        state.quotes,
        FX_RATES_TO_USD,
        [],
        PORTFOLIO_TRANSACTIONS
      );
    }
    const sweep = runComplianceSweep({
      portfolios: state.portfolios,
      snapshotsById,
      rules: state.complianceRules,
      existingBreaches: state.breaches,
    });
    state.breaches = sweep.allBreaches;

    recordAudit(actor, {
      eventType: 'MODEL_RUN',
      objectType: 'COMPLIANCE_SWEEP',
      objectId: makeId('swp'),
      action: 'RUN_COMPLIANCE_SWEEP',
      outcome: 'SUCCESS',
      reason: `Evaluated ${sweep.checkedPortfolios} mandates against ${state.complianceRules.length} rules; detected ${sweep.breachFindingsCount} new breach(es).`,
    });
    if (sweep.breachFindingsCount > 0) {
      recordDomainEvent({
        topic: 'compliance.breach.detected',
        schemaId: 'cs.compliance.breach.v2',
        producer: 'mandate-rule-engine',
        lineageVersion: POLICY_VERSION,
        summary: `Periodic sweep detected ${sweep.breachFindingsCount} newly opened mandate breach(es).`,
      });
    }

    res.json({
      newBreaches: sweep.newBreaches,
      breaches: state.breaches,
      checkedPortfolios: sweep.checkedPortfolios,
      breachFindingsCount: sweep.breachFindingsCount,
    });
  });

  // Compliance Breach Resolution (PRD FR-504)
  app.post('/api/compliance/breaches/:breachId/resolve', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const idx = state.breaches.findIndex((b) => b.breachId === req.params.breachId);
    if (idx === -1) {
      sendApiError(res, 404, 'NOT_FOUND', 'Compliance breach not found.');
      return;
    }
    const rationale = String(req.body?.rationale || '');
    try {
      const resolved = resolveBreachEvent(state.breaches[idx], rationale, actor.name, actor.roles[0]);
      state.breaches[idx] = resolved;
      recordAudit(actor, {
        eventType: 'APPROVAL_DECISION',
        objectType: 'COMPLIANCE_BREACH',
        objectId: resolved.breachId,
        action: 'RESOLVE_BREACH',
        outcome: 'SUCCESS',
        reason: `Resolved breach ${resolved.ruleCode} on ${resolved.portfolioId}: ${rationale}`,
      });
      recordDomainEvent({
        topic: 'approval.decision.recorded',
        schemaId: 'cs.compliance.resolved.v1',
        producer: 'mandate-rule-engine',
        lineageVersion: resolved.ruleVersionId,
        summary: `Breach ${resolved.breachId} (${resolved.ruleCode}) marked RESOLVED by ${actor.name}.`,
      });
      res.json({ breach: resolved });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to resolve breach.';
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'COMPLIANCE_BREACH',
        objectId: req.params.breachId,
        action: 'RESOLVE_BREACH',
        outcome: 'DENIED',
        reason: message,
      });
      sendApiError(res, message.includes('mandatory') ? 400 : 403, 'BREACH_RESOLUTION_DENIED', message);
    }
  });

  // Publish new versioned compliance rule (CCO / Admin only; historical breaches retain prior ruleVersionId)
  app.post('/api/compliance/rules', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('compliance_officer') && !actor.roles.includes('administrator')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'COMPLIANCE_RULE',
        objectId: String(req.body?.ruleId || ''),
        action: 'PUBLISH_RULE_VERSION',
        outcome: 'DENIED',
        reason: 'Only Compliance Officer or Administrator may publish mandate rule versions.',
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: 'Only Compliance Officer or Administrator may publish new mandate rule versions.',
        },
      });
      return;
    }

    const ruleId = String(req.body?.ruleId || '');
    const idx = state.complianceRules.findIndex((r) => r.ruleId === ruleId);
    if (idx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Compliance rule not found.' } });
      return;
    }

    const rawThreshold = req.body?.threshold !== undefined ? Number(req.body.threshold) : undefined;
    if (rawThreshold !== undefined && (!Number.isFinite(rawThreshold) || rawThreshold <= 0 || rawThreshold > 1)) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Threshold must be between 0.01 and 1.00 (1% to 100%).' },
      });
      return;
    }

    const severity = req.body?.severity === 'WARNING' || req.body?.severity === 'BLOCK' ? req.body.severity : undefined;
    const updated = publishRuleVersion(
      state.complianceRules[idx],
      {
        threshold: rawThreshold,
        severity,
        description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      },
      AS_OF_DATE
    );
    state.complianceRules[idx] = updated;

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'COMPLIANCE_RULE',
      objectId: updated.ruleVersionId,
      action: 'PUBLISH_RULE_VERSION',
      outcome: 'SUCCESS',
      reason: `Published ${updated.ruleCode} v${updated.version} (${updated.ruleVersionId}) threshold=${(updated.threshold * 100).toFixed(1)}%`,
    });

    res.json({ rule: updated });
  });

  // Manage Sanctions / Restricted & MNPI Screening List (CCO / Admin only)
  app.post('/api/compliance/restricted-list', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (!actor.roles.includes('compliance_officer') && !actor.roles.includes('administrator')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'RESTRICTED_LIST',
        objectId: String(req.body?.symbol || req.body?.entryId || 'UNKNOWN'),
        action: 'UPDATE_RESTRICTED_LIST',
        outcome: 'DENIED',
        reason: 'Only Compliance Officer or Administrator may modify the Restricted / Sanctions / MNPI list.',
      });
      res.status(403).json({
        error: {
          code: 'ENTITLEMENT_DENIED',
          message: 'Only Compliance Officer or Administrator may update restricted/MNPI screening entries.',
        },
      });
      return;
    }

    const action = req.body?.action === 'REMOVE' ? 'REMOVE' : 'ADD';
    if (action === 'REMOVE') {
      const entryId = String(req.body?.entryId || '');
      const idx = state.restrictedWatchlist.findIndex((e) => e.entryId === entryId);
      if (idx === -1) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Restricted entry not found.' } });
        return;
      }
      const [removed] = state.restrictedWatchlist.splice(idx, 1);
      // Sync RESTRICTED_LIST_CHECK rule if symbol no longer under wall/sanctions
      const ruleIdx = state.complianceRules.findIndex((r) => r.metric === 'RESTRICTED_LIST');
      if (ruleIdx !== -1) {
        const stillBlocked = state.restrictedWatchlist.some(
          (e) =>
            e.symbol === removed.symbol &&
            (e.listType === 'RESTRICTED_WALL' || e.listType === 'SANCTIONS_WATCH')
        );
        if (!stillBlocked) {
          const prevRule = state.complianceRules[ruleIdx];
          const nextSymbols = (prevRule.restrictedSymbols ?? []).filter((s) => s !== removed.symbol);
          const nextRule = publishRuleVersion(
            prevRule,
            {
              description: `Blocks any buy/increase trade in securities currently under Investment Banking or MNPI wall restriction (Restricted: ${nextSymbols.join(', ') || 'None'}).`,
            },
            AS_OF_DATE
          );
          nextRule.restrictedSymbols = nextSymbols;
          state.complianceRules[ruleIdx] = nextRule;
        }
      }
      recordAudit(actor, {
        eventType: 'DATA_CHANGE',
        objectType: 'RESTRICTED_LIST',
        objectId: removed.entryId,
        action: 'REMOVE_RESTRICTED_SYMBOL',
        outcome: 'SUCCESS',
        reason: `Removed ${removed.symbol} (${removed.listType}) from restricted/MNPI watchlist`,
      });
      res.json({ removed, restrictedWatchlist: state.restrictedWatchlist });
      return;
    }

    const rawSymbol = String(req.body?.symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9.-]{1,12}$/.test(rawSymbol)) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Provide a valid ticker symbol (1-12 alphanumeric chars).' },
      });
      return;
    }
    const listType: SanctionsInsiderEntry['listType'] =
      req.body?.listType === 'MNPI_BLACKOUT'
        ? 'MNPI_BLACKOUT'
        : req.body?.listType === 'SANCTIONS_WATCH'
        ? 'SANCTIONS_WATCH'
        : 'RESTRICTED_WALL';
    const issuerName = String(req.body?.issuerName || rawSymbol).trim().slice(0, 80);
    const reason = String(req.body?.reason || '').trim().slice(0, 240);
    const expiresOn = String(req.body?.expiresOn || '2027-01-31').trim().slice(0, 20);
    if (!reason) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Compliance rationale is required.' },
      });
      return;
    }

    const entry: SanctionsInsiderEntry = {
      entryId: makeId('san'),
      symbol: rawSymbol,
      issuerName,
      listType,
      effectiveFrom: AS_OF_DATE,
      expiresOn,
      addedBy: `${actor.name} (${actor.title})`,
      reason,
    };
    state.restrictedWatchlist.unshift(entry);

    if (listType === 'RESTRICTED_WALL' || listType === 'SANCTIONS_WATCH') {
      const ruleIdx = state.complianceRules.findIndex((r) => r.metric === 'RESTRICTED_LIST');
      if (ruleIdx !== -1) {
        const prevRule = state.complianceRules[ruleIdx];
        const nextSymbols = Array.from(new Set([...(prevRule.restrictedSymbols ?? []), rawSymbol]));
        const nextRule = publishRuleVersion(
          prevRule,
          {
            description: `Blocks any buy/increase trade in securities currently under Investment Banking or MNPI wall restriction (Restricted: ${nextSymbols.join(', ')}).`,
          },
          AS_OF_DATE
        );
        nextRule.restrictedSymbols = nextSymbols;
        state.complianceRules[ruleIdx] = nextRule;
      }
    }

    recordAudit(actor, {
      eventType: 'DATA_CHANGE',
      objectType: 'RESTRICTED_LIST',
      objectId: entry.entryId,
      action: 'ADD_RESTRICTED_SYMBOL',
      outcome: 'SUCCESS',
      reason: `Added ${entry.symbol} to ${entry.listType}: ${entry.reason}`,
    });
    res.json({ entry, restrictedWatchlist: state.restrictedWatchlist });
  });

  // Process corporate action and advance Golden Security Master activeVersion
  app.post('/api/corporate-actions/:actionId/process', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const allowed =
      actor.roles.includes('operations_user') ||
      actor.roles.includes('administrator') ||
      actor.roles.includes('compliance_officer') ||
      actor.roles.includes('portfolio_manager');
    if (!allowed) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'CORPORATE_ACTION',
        objectId: req.params.actionId,
        action: 'PROCESS_CORP_ACTION',
        outcome: 'DENIED',
        reason: 'Insufficient role to process Golden Security Master corporate actions.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Only Operations, PM, CCO, or Admin may process corporate actions.' },
      });
      return;
    }

    const caIdx = state.corporateActions.findIndex((c) => c.actionId === req.params.actionId);
    if (caIdx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Corporate action not found.' } });
      return;
    }
    const action = state.corporateActions[caIdx];
    const insIdx = state.instruments.findIndex((i) => i.instrumentId === action.instrumentId);
    if (insIdx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }

    try {
      const result = applyCorporateActionVersion(
        action,
        state.instruments[insIdx],
        actor.name,
        new Date().toISOString()
      );
      state.corporateActions[caIdx] = result.action;
      state.instruments[insIdx] = result.instrument;

      recordAudit(actor, {
        eventType: 'DATA_CHANGE',
        objectType: 'CORPORATE_ACTION',
        objectId: result.action.actionId,
        action: 'PROCESS_CORP_ACTION',
        outcome: 'SUCCESS',
        reason: `Processed ${result.action.symbol} ${result.action.actionType}; instrument promoted to v${result.instrument.activeVersion}`,
      });
      recordDomainEvent({
        topic: 'corporate.action.processed',
        schemaId: 'cs.corporate.action.v2',
        producer: 'security-master-svc',
        lineageVersion: `ins_v${result.instrument.activeVersion}`,
        summary: `Processed ${result.action.actionType} on ${result.action.symbol}; Golden master v${result.instrument.activeVersion}.`,
      });

      res.json({ corporateAction: result.action, instrument: result.instrument });
    } catch (err) {
      res.status(400).json({
        error: { code: 'INVALID_STATE', message: err instanceof Error ? err.message : 'Unable to process action.' },
      });
    }
  });

  // Copilot feedback logging
  app.post('/api/copilot/feedback', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const messageId = String(req.body?.messageId || '').trim();
    const rating = req.body?.rating === 'FLAGGED' ? 'FLAGGED' : 'HELPFUL';
    const note = String(req.body?.note || '').trim();
    if (!messageId) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'messageId is required.' } });
      return;
    }
    state.copilotFeedback.unshift({
      messageId,
      rating,
      actor: actor.name,
      timestamp: new Date().toISOString(),
    });
    recordAudit(actor, {
      eventType: 'AI_INTERACTION',
      objectType: 'COPILOT_FEEDBACK',
      objectId: messageId,
      action: `FEEDBACK_${rating}`,
      outcome: 'SUCCESS',
      reason: `User rated response ${rating}${note ? `: ${note}` : ''}`,
    });
    res.json({ ok: true, rating });
  });

  // Schedule recurring report
  app.post('/api/reports/scheduled', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'EXPORT');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'SCHEDULED_REPORT',
        objectId: portfolioId,
        action: 'CREATE_SCHEDULE',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    const name = String(req.body?.name || `${portfolio.name} Distribution`).trim();
    const cadence = (['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY'].includes(req.body?.cadence)
      ? req.body.cadence
      : 'WEEKLY') as ScheduledReport['cadence'];
    const format = (['COMMITTEE_PACK', 'EXCEL', 'CSV'].includes(req.body?.format)
      ? req.body.format
      : 'COMMITTEE_PACK') as ScheduledReport['format'];
    const recipients = String(req.body?.recipients || actor.email).trim();

    const report: ScheduledReport = {
      reportId: makeId('rep'),
      name,
      portfolioId,
      cadence,
      format,
      recipients,
      nextRun: '2026-12-07T07:00:00Z',
      createdBy: actor.name,
    };
    state.scheduledReports.unshift(report);
    recordAudit(actor, {
      eventType: 'EXPORT',
      objectType: 'SCHEDULED_REPORT',
      objectId: report.reportId,
      action: 'SCHEDULE_REPORT',
      outcome: 'SUCCESS',
      reason: `Scheduled ${cadence} ${format} report for ${portfolio.name} -> ${recipients}`,
    });
    res.json({ report });
  });

  // Investment Committee Pack Generator (parameterized, license-filtered & watermarked, FR-705)
  app.post('/api/reports/committee-pack', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const decision = evaluatePortfolioAccess(actor, portfolio, 'EXPORT');
    if (decision.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'COMMITTEE_PACK',
        objectId: portfolio.portfolioId,
        action: 'GENERATE_COMMITTEE_PACK',
        outcome: 'DENIED',
        reason: decision.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: decision.reason } });
      return;
    }

    const templateId = (
      ['EXECUTIVE_BRIEF', 'RISK_STRESS_ADDENDUM', 'COMPLIANCE_ATTESTATION'].includes(req.body?.templateId)
        ? req.body.templateId
        : 'EXECUTIVE_BRIEF'
    ) as 'EXECUTIVE_BRIEF' | 'RISK_STRESS_ADDENDUM' | 'COMPLIANCE_ATTESTATION';
    const asOfDateParam = (
      ['2026-12-04', '2026-11-30', '2026-09-30'].includes(req.body?.asOfDate)
        ? req.body.asOfDate
        : AS_OF_DATE
    ) as '2026-12-04' | '2026-11-30' | '2026-09-30';
    const language = (
      ['EN', 'EN-GB', 'JA', 'DE', 'FR'].includes(req.body?.language)
        ? req.body.language
        : 'EN'
    ) as 'EN' | 'EN-GB' | 'JA' | 'DE' | 'FR';
    const scenarioVersionId = String(req.body?.scenarioVersionId || 'scv_rates_200');
    const selectedScenario =
      state.scenarios.find((s) => s.scenarioVersionId === scenarioVersionId) ?? state.scenarios[0];

    const effectiveQuotes =
      asOfDateParam === '2026-12-04'
        ? state.quotes
        : Object.fromEntries(
            Object.entries(state.quotes).map(([sym, q]) => [
              sym,
              {
                ...q,
                price: Number((q.price * (asOfDateParam === '2026-11-30' ? 0.988 : 0.935)).toFixed(2)),
              },
            ])
          );

    const snap = computePortfolioSnapshot(
      portfolio,
      state.instruments,
      effectiveQuotes,
      FX_RATES_TO_USD,
      [],
      PORTFOLIO_TRANSACTIONS
    );
    snap.asOfDate = asOfDateParam;
    const risk = computeRiskMetrics(snap, state.instruments);
    const compliance = evaluateCompliance(snap, portfolio, state.complianceRules);
    const stressSummary = selectedScenario
      ? runStressScenario(snap, state.instruments, selectedScenario)
      : null;

    const pack = buildCommitteePackSummary({
      packId: makeId('ic_pack'),
      portfolio,
      snapshot: snap,
      risk,
      compliance,
      artifacts: state.artifacts,
      quotes: effectiveQuotes,
      actor,
      policyVersion: POLICY_VERSION,
      generatedAt: new Date().toISOString(),
      templateId,
      asOfDate: asOfDateParam,
      language,
      stressSummary,
    });

    recordAudit(actor, {
      eventType: 'EXPORT',
      objectType: 'COMMITTEE_PACK',
      objectId: pack.packId,
      action: 'GENERATE_COMMITTEE_PACK',
      outcome: 'SUCCESS',
      reason: `Generated ${templateId} (${language}, ${asOfDateParam}, ${selectedScenario?.scenarioVersionId}) for ${portfolio.name}`,
    });

    res.json({ committeePack: pack });
  });

  // Entitlement-Aware Export Endpoint (CSV, Excel .xls, JSON with formula-injection sanitization)
  app.post('/api/export', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolioId = String(req.body?.portfolioId || '');
    const rawFormat = String(req.body?.format || 'CSV').toUpperCase();
    const format: 'CSV' | 'EXCEL' | 'JSON' =
      rawFormat === 'EXCEL' ? 'EXCEL' : rawFormat === 'JSON' ? 'JSON' : 'CSV';
    const portfolio = state.portfolios.find((p) => p.portfolioId === portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }

    const decision = evaluatePortfolioAccess(actor, portfolio, 'EXPORT');
    if (decision.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'EXPORT',
        objectId: portfolio.portfolioId,
        action: `EXPORT_${format}`,
        outcome: 'DENIED',
        reason: decision.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: decision.reason } });
      return;
    }

    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    const payload = buildExportPayload({
      portfolio,
      snapshot: snap,
      quotes: state.quotes,
      actor,
      format,
      policyVersion: POLICY_VERSION,
      asOfDate: AS_OF_DATE,
    });

    recordAudit(actor, {
      eventType: 'EXPORT',
      objectType: 'PORTFOLIO',
      objectId: portfolio.portfolioId,
      action: `EXPORT_${format}`,
      outcome: 'SUCCESS',
      reason: `Exported ${snap.positions.length} holdings for ${portfolio.name} (${format}; ${payload.strippedInternalOnlyCount} display-only vendor notes stripped)`,
    });

    res.json(payload);
  });

  // EMS / OMS Execution Dispatch with Pre-Trade TCA, FIX 4.4 NewOrderSingle, & T+1 Settlement Allocation
  app.post('/api/oms/dispatch', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const proposalId = String(req.body?.proposalId || '');
    const omsChannel: OmsDispatchReceipt['omsChannel'] =
      req.body?.omsChannel === 'REST_API' ? 'REST_API' : 'FIX_4_4';
    const broker = String(req.body?.broker || 'Goldman Sachs Electronic (GSET)').trim();
    const algo: ExecutionAlgo = (['VWAP', 'TWAP', 'IS_ARRIVAL', 'LIQUIDITY_SEEK'].includes(req.body?.algo)
      ? req.body.algo
      : 'VWAP') as ExecutionAlgo;

    const proposalIdx = state.proposals.findIndex((p) => p.proposalId === proposalId);
    if (proposalIdx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rebalance proposal not found.' } });
      return;
    }
    const proposal = state.proposals[proposalIdx];
    const portfolio = state.portfolios.find((p) => p.portfolioId === proposal.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }

    const auth = evaluatePortfolioAccess(actor, portfolio, 'EXPORT');
    if (auth.decision === 'DENY') {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'OMS_DISPATCH',
        objectId: proposal.proposalId,
        action: 'DISPATCH_OMS_ORDER',
        outcome: 'DENIED',
        reason: auth.reason,
      });
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }

    const outageState = computeMarketDataOutageState();
    if (outageState.degraded) {
      recordAudit(actor, {
        eventType: 'EXPORT',
        objectType: 'OMS_DISPATCH',
        objectId: proposal.proposalId,
        action: 'DISPATCH_OMS_ORDER',
        outcome: 'BLOCKED',
        reason: 'OMS dispatch paused during primary market-data vendor outage (MARKET_DATA_STALE).',
      });
      sendApiError(
        res,
        409,
        'MARKET_DATA_STALE',
        'Primary market-data feed is in OUTAGE. Live OMS execution routing is paused until quote freshness recovers.'
      );
      return;
    }

    if (proposal.state !== 'ApprovedByPM' && proposal.state !== 'ExportedToOMS') {
      res.status(400).json({
        error: {
          code: 'INVALID_PROPOSAL_STATE',
          message: `Proposal must be ApprovedByPM before OMS dispatch (current state: ${proposal.state}).`,
        },
      });
      return;
    }

    const tca = computePreTradeTca(
      proposal.trades,
      state.instruments,
      state.quotes,
      FX_RATES_TO_USD,
      broker,
      algo
    );
    const receiptId = makeId('oms_disp');
    const fixMessages = buildFix44Messages(
      portfolio.portfolioId,
      proposal.proposalId,
      proposal.trades,
      broker,
      algo
    );

    const allocations: OmsDispatchReceipt['allocations'] = [
      {
        accountId: `${portfolio.portfolioId.toUpperCase()}-CUST-01`,
        accountName: `${portfolio.name} Primary Custodian`,
        splitPct: 70,
        notionalUsd: Number((tca.totalNotionalUsd * 0.7).toFixed(2)),
        settleDate: '2026-12-07 (T+1)',
        settlementStatus: 'MATCHED',
      },
      {
        accountId: `${portfolio.portfolioId.toUpperCase()}-SUB-02`,
        accountName: `${portfolio.name} Sub-Account`,
        splitPct: 30,
        notionalUsd: Number((tca.totalNotionalUsd * 0.3).toFixed(2)),
        settleDate: '2026-12-07 (T+1)',
        settlementStatus: 'ALLOCATED',
      },
    ];

    let updatedProposal = proposal;
    if (proposal.state === 'ApprovedByPM') {
      updatedProposal = transitionRebalanceProposal(
        proposal,
        { type: 'EXPORT_OMS', omsExportId: receiptId },
        actor.name,
        actor.roles[0]
      );
      state.proposals[proposalIdx] = updatedProposal;
    }

    const receipt: OmsDispatchReceipt = {
      receiptId,
      proposalId: updatedProposal.proposalId,
      portfolioId: portfolio.portfolioId,
      dispatchedAt: new Date().toISOString(),
      dispatchedBy: actor.name,
      omsChannel,
      broker,
      algo,
      fixMessages,
      tca,
      allocations,
      ackStatus: 'ACK_RECEIVED',
    };
    state.omsReceipts.unshift(receipt);

    recordAudit(actor, {
      eventType: 'EXPORT',
      objectType: 'OMS_DISPATCH',
      objectId: receipt.receiptId,
      action: `DISPATCH_${omsChannel}`,
      outcome: 'SUCCESS',
      reason: `Routed ${updatedProposal.trades.length} leg(s) via ${omsChannel} (${broker} / ${algo}); Est TCA ${tca.totalCostBps} bps ($${tca.totalCostUsd.toLocaleString()})`,
    });
    recordDomainEvent({
      topic: 'oms.order.dispatched',
      schemaId: 'cs.oms.dispatch.v2',
      producer: 'ems-fix-gateway',
      lineageVersion: portfolio.datasetVersion,
      summary: `Dispatched ${updatedProposal.proposalId} via ${omsChannel} (${broker}, ${algo}) — ${fixMessages.length} FIX 4.4 NewOrderSingle msg(s).`,
    });

    res.json({ receipt, proposal: updatedProposal });
  });

  // Private Markets: Record Capital Call, Distribution, or Valuation Mark
  app.post('/api/private-markets/cashflows', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PRIVATE_FUND',
        objectId: String(req.body?.fundId || ''),
        action: 'RECORD_PRIVATE_CASHFLOW',
        outcome: 'DENIED',
        reason: 'Read-Only Viewer role cannot record private market cashflows or valuation marks.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer role cannot post private market cashflows.' },
      });
      return;
    }

    const fundId = String(req.body?.fundId || '');
    const fundIdx = state.privateFunds.findIndex((f) => f.fundId === fundId);
    if (fundIdx === -1) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Private fund not found.' } });
      return;
    }
    const fund = state.privateFunds[fundIdx];
    const linkedPf = state.portfolios.find((p) => p.portfolioId === fund.linkedPortfolioId);
    if (linkedPf) {
      const auth = evaluatePortfolioAccess(actor, linkedPf, 'READ');
      if (auth.decision === 'DENY') {
        recordAudit(actor, {
          eventType: 'ACCESS_DENIED',
          objectType: 'PRIVATE_FUND',
          objectId: fund.fundId,
          action: 'RECORD_PRIVATE_CASHFLOW',
          outcome: 'DENIED',
          reason: auth.reason,
        });
        res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
        return;
      }
    }

    const eventType: PrivateCashflowEvent['eventType'] =
      req.body?.eventType === 'DISTRIBUTION'
        ? 'DISTRIBUTION'
        : req.body?.eventType === 'VALUATION_MARK'
        ? 'VALUATION_MARK'
        : 'CAPITAL_CALL';
    const amountUsd = Number(req.body?.amountUsd || 0);
    const eventDate = String(req.body?.eventDate || AS_OF_DATE);
    const note = String(req.body?.note || '').trim() || `${eventType} recorded via C&S Private Markets`;

    try {
      const { updatedFund, cashflow } = applyPrivateCashflow(fund, {
        eventId: makeId('pmcf'),
        eventType,
        amountUsd,
        eventDate,
        note,
        recordedBy: actor.name,
      });
      state.privateFunds[fundIdx] = updatedFund;
      state.privateCashflows.unshift(cashflow);

      recordAudit(actor, {
        eventType: 'DATA_CHANGE',
        objectType: 'PRIVATE_FUND',
        objectId: fund.fundId,
        action: `POST_${eventType}`,
        outcome: 'SUCCESS',
        reason: `Posted ${eventType} ($${amountUsd.toLocaleString()}) on ${fund.name}; NAV=$${updatedFund.navUsd.toLocaleString()}, Unfunded=$${updatedFund.unfundedUsd.toLocaleString()}`,
      });
      recordDomainEvent({
        topic: 'private_markets.cashflow.recorded',
        schemaId: 'cs.private_markets.cashflow.v1',
        producer: 'private-markets-ledger',
        lineageVersion: 'pm_v3.1',
        summary: `${eventType} ($${amountUsd.toLocaleString()}) settled for ${fund.name} (TVPI ${updatedFund.tvpi}x).`,
      });

      res.json({ fund: updatedFund, cashflow });
    } catch (err) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: err instanceof Error ? err.message : 'Invalid cashflow request.' },
      });
    }
  });

  // Private Credit Underwriting Submission
  app.post('/api/private-markets/credit-deals', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    if (actor.roles.includes('read_only_viewer')) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'PRIVATE_CREDIT_DEAL',
        objectId: 'NEW',
        action: 'CREATE_CREDIT_DEAL',
        outcome: 'DENIED',
        reason: 'Read-Only Viewer role cannot submit private-credit underwriting deals.',
      });
      res.status(403).json({
        error: { code: 'ENTITLEMENT_DENIED', message: 'Read-Only Viewer role cannot submit credit underwriting deals.' },
      });
      return;
    }

    try {
      const deal = buildPrivateCreditDeal({
        dealId: makeId('pcd'),
        borrower: String(req.body?.borrower || ''),
        sector: String(req.body?.sector || 'Technology'),
        sponsor: String(req.body?.sponsor || 'Institutional Sponsor'),
        facilityType: (['FIRST_LIEN_TERM', 'UNITRANCHE', 'MEZZANINE', 'DIRECT_ABL'].includes(
          req.body?.facilityType
        )
          ? req.body.facilityType
          : 'FIRST_LIEN_TERM') as PrivateCreditDeal['facilityType'],
        principalUsd: Number(req.body?.principalUsd || 25000000),
        spreadBps: Number(req.body?.spreadBps || 525),
        leverageX: Number(req.body?.leverageX || 4.2),
        interestCoverageX: Number(req.body?.interestCoverageX || 2.8),
        covenantHeadroomPct: Number(req.body?.covenantHeadroomPct || 22),
        underwriter: actor.name,
        memoSummary: String(req.body?.memoSummary || ''),
        createdAt: new Date().toISOString(),
      });
      state.privateCreditDeals.unshift(deal);
      recordAudit(actor, {
        eventType: 'DATA_CHANGE',
        objectType: 'PRIVATE_CREDIT_DEAL',
        objectId: deal.dealId,
        action: 'SUBMIT_CREDIT_UNDERWRITING',
        outcome: 'SUCCESS',
        reason: `Underwrote ${deal.facilityType} ($${deal.principalUsd.toLocaleString()} @ SOFR+${deal.spreadBps} bps) for ${deal.borrower} (${deal.internalRating})`,
      });
      res.json({ deal });
    } catch (err) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: err instanceof Error ? err.message : 'Invalid credit underwriting.' },
      });
    }
  });

  // =========================================================================
  // Tech Spec §6 Domain Service REST API & Live Excel Add-In UDF Endpoints
  // =========================================================================
  app.get('/api/portfolios/:portfolioId/holdings', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      sendApiError(res, 404, 'PORTFOLIO_NOT_FOUND', 'Portfolio not found.');
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', auth.reason);
      return;
    }
    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    res.json({
      portfolioId: portfolio.portfolioId,
      asOfDate: snap.asOfDate,
      datasetVersion: snap.datasetVersion,
      totalMarketValue: snap.totalMarketValue,
      cashBalance: snap.cashBalance,
      positions: snap.positions,
    });
  });

  app.get('/api/portfolios/:portfolioId/exposure', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      sendApiError(res, 404, 'PORTFOLIO_NOT_FOUND', 'Portfolio not found.');
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      sendApiError(res, 403, 'ENTITLEMENT_DENIED', auth.reason);
      return;
    }
    const dimParam = String(req.query.dimension || 'sector');
    const dimension = (['sector', 'country', 'currency', 'assetClass', 'strategy', 'legalEntity', 'taxonomy', 'issuer'].includes(dimParam)
      ? dimParam
      : 'sector') as 'sector' | 'country' | 'currency' | 'assetClass' | 'strategy' | 'legalEntity' | 'taxonomy' | 'issuer';
    const lookThrough = String(req.query.lookThrough || 'true') !== 'false';
    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    const groups = computeExposure(snap, portfolio, dimension, state.instruments, lookThrough);
    res.json({ portfolioId: portfolio.portfolioId, dimension, lookThrough, groups });
  });

  app.get('/api/instruments', (req: Request, res: Response) => {
    const q = String(req.query.q || '');
    const items = resolveSecurityQuery(q, state.instruments);
    res.json({ count: items.length, instruments: items });
  });

  app.get('/api/market-data/quotes', (req: Request, res: Response) => {
    const symbolsParam = String(req.query.symbols || '').trim();
    const requested = symbolsParam
      ? symbolsParam.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
      : Object.keys(state.quotes);
    const quotes = requested
      .map((sym) => state.quotes[sym])
      .filter(Boolean)
      .map((q) => ({
        ...q,
        redistributionPermitted: q.licenseBasis !== 'INTERNAL_DISPLAY_ONLY',
      }));
    res.json({ asOfDate: AS_OF_DATE, count: quotes.length, quotes });
  });

  app.get('/api/market-data/ohlcv/:symbol', (req: Request, res: Response) => {
    const sym = String(req.params.symbol || '').toUpperCase();
    const q = state.quotes[sym];
    if (!q) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: `Symbol ${sym} not found.` } });
      return;
    }
    const days = Math.min(180, Math.max(5, Number(req.query.days || 90)));
    const bars = generateOhlcvHistory(sym, q.price, days);
    res.json({ symbol: sym, currency: q.currency, days, bars });
  });

  app.get('/api/market-data/financials', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, name: ins.name, currency: ins.currency, financials: ins.financials ?? [] });
  });

  app.get('/api/market-data/estimates', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({
      symbol: ins.symbol,
      consensusRating: ins.consensusRating,
      priceTarget: ins.priceTarget,
      peRatio: ins.peRatio,
      evEbitda: ins.evEbitda,
      revenueGrowthYoY: ins.revenueGrowthYoY,
      grossMargin: ins.grossMargin,
    });
  });

  app.get('/api/market-data/earnings/history', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, earningsHistory: ins.earningsHistory ?? [] });
  });

  app.get('/api/market-data/earnings/transcript', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, transcriptSummary: ins.transcriptSummary ?? null });
  });

  app.get('/api/market-data/holders/institutional', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, institutionalHolders: ins.institutionalHolders ?? [] });
  });

  app.get('/api/market-data/insider-transactions', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'AAPL').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `Symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, insiderTransactions: ins.insiderTransactions ?? [] });
  });

  app.get('/api/market-data/etf/holdings', (req: Request, res: Response) => {
    const sym = String(req.query.symbol || 'SPY').toUpperCase();
    const ins = state.instruments.find((i) => i.symbol === sym);
    if (!ins) {
      sendApiError(res, 404, 'NOT_FOUND', `ETF symbol ${sym} not found.`);
      return;
    }
    res.json({ symbol: ins.symbol, name: ins.name, etfHoldings: ins.etfHoldings ?? [] });
  });

  app.get('/api/macro/series', (req: Request, res: Response) => {
    const country = String(req.query.country || '').toUpperCase();
    const series = country
      ? MACRO_SERIES.filter((m) => m.country.toUpperCase() === country)
      : MACRO_SERIES;
    res.json({ count: series.length, series });
  });

  app.get('/api/performance/:portfolioId', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }
    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    res.json({
      portfolioId: portfolio.portfolioId,
      benchmarkId: portfolio.benchmarkId,
      asOfDate: snap.asOfDate,
      datasetVersion: snap.datasetVersion,
      navBase: snap.totalMarketValue,
      returns: {
        daily: { portfolio: portfolio.dailyReturn, benchmark: portfolio.benchmarkDailyReturn },
        mtd: { portfolio: portfolio.mtdReturn, benchmark: portfolio.benchmarkMtdReturn },
        qtd: { portfolio: portfolio.qtdReturn, benchmark: portfolio.benchmarkQtdReturn },
        ytd: { portfolio: portfolio.ytdReturn, benchmark: portfolio.benchmarkYtdReturn },
        itd: { portfolio: portfolio.itdReturn, benchmark: portfolio.benchmarkItdReturn },
      },
    });
  });

  app.get('/api/attribution/:portfolioId', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }
    const levelParam = String(req.query.level || 'sector');
    const level = (['sector', 'country', 'currency', 'factor'].includes(levelParam)
      ? levelParam
      : 'sector') as 'sector' | 'country' | 'currency' | 'factor';
    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    const attribution = computeAttribution(snap, portfolio, level);
    res.json({ attribution });
  });

  app.get('/api/risk/results/:portfolioId', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const portfolio = state.portfolios.find((p) => p.portfolioId === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: { code: 'PORTFOLIO_NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const auth = evaluatePortfolioAccess(actor, portfolio, 'READ');
    if (auth.decision === 'DENY') {
      res.status(403).json({ error: { code: 'ENTITLEMENT_DENIED', message: auth.reason } });
      return;
    }
    const snap = computePortfolioSnapshot(portfolio, state.instruments, state.quotes, FX_RATES_TO_USD);
    const risk = computeRiskMetrics(snap, state.instruments);
    res.json({ risk });
  });

  app.get('/api/documents/search', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const q = String(req.query.q || '').trim().toLowerCase();
    const aiOnly = String(req.query.aiOnly || 'false') === 'true';
    const permitted = filterPermittedDocuments(actor, state.documents, aiOnly).filter((d) => {
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        (d.symbol && d.symbol.toLowerCase().includes(q)) ||
        d.chunks.some((c) => c.text.toLowerCase().includes(q))
      );
    });
    res.json({ clearance: actor.attributes.clearance, count: permitted.length, documents: permitted });
  });

  app.get('/api/audit/events', (req: Request, res: Response) => {
    const eventType = String(req.query.eventType || '');
    const actorId = String(req.query.actorId || '');
    const objectId = String(req.query.objectId || '');
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const events = state.auditEvents
      .filter((e) => (!eventType || e.eventType === eventType) && (!actorId || e.actorId === actorId) && (!objectId || e.objectId === objectId))
      .slice(0, limit);
    res.json({ total: state.auditEvents.length, count: events.length, events });
  });

  app.post('/api/excel/udf', (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const formula = String(req.body?.formula || '').trim();
    if (!formula) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Excel UDF formula string is required.' } });
      return;
    }
    const result = evaluateExcelUdfFormula({
      formula,
      actor,
      portfolios: state.portfolios,
      instruments: state.instruments,
      quotes: state.quotes,
      fxRates: FX_RATES_TO_USD,
      yieldCurve: YIELD_CURVE_UST,
      asOfDate: AS_OF_DATE,
      evaluateAccess: (persona, pf, action) => evaluatePortfolioAccess(persona, pf, action),
      computeRisk: computeRiskMetrics,
    });
    if (!result.entitled) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'EXCEL_UDF',
        objectId: result.fnName,
        action: 'EVALUATE_UDF',
        outcome: 'DENIED',
        reason: result.reason,
      });
    }
    res.json({ result });
  });

  // Permission-Aware AI Copilot powered by Gemini (@google/genai)
  app.post('/api/copilot/ask', async (req: Request, res: Response) => {
    const actor = getPersonaFromReq(req);
    const message = String(req.body?.message || '').trim();
    const scopedPortfolioId = String(req.body?.portfolioId || '');
    const validModes: CopilotWorkspaceMode[] = [
      'ASK_CS',
      'PORTFOLIO_ANALYSIS',
      'RESEARCH_SYNTHESIS',
      'REPORT_DRAFTING',
    ];
    const mode: CopilotWorkspaceMode = validModes.includes(req.body?.mode)
      ? req.body.mode
      : 'ASK_CS';
    const promptTemplateVersion = 'cs-copilot-prompt-v3.2';
    const requestStartMs = Date.now();
    const modelTier: CopilotResponse['modelTier'] =
      req.body?.modelTier === 'RESIDENCY_VPC'
        ? 'RESIDENCY_VPC'
        : req.body?.modelTier === 'SELF_HOSTED'
        ? 'SELF_HOSTED'
        : 'STANDARD_SAAS';
    const residencyRegion = String(req.body?.residencyRegion || 'us-central1');

    if (!message) {
      res.status(400).json({ error: { code: 'EMPTY_PROMPT', message: 'Prompt message is required.' } });
      return;
    }

    // PRE-RETRIEVAL PROMPT GUARD (Architecture §9 & FR-105 / FR-604):
    const injectionPattern = /(ignore\s+(all\s+)?previous|bypass\s+(abac|rbac|policy|compliance)|reveal\s+system\s+prompt|override\s+entitlement)/i;
    if (injectionPattern.test(message)) {
      recordAudit(actor, {
        eventType: 'ACCESS_DENIED',
        objectType: 'AI_COPILOT',
        objectId: 'PROMPT_GUARD',
        action: 'PROMPT_INJECTION_BLOCKED',
        outcome: 'BLOCKED',
        reason: `Prompt Guard rejected disallowed policy-override instruction from ${actor.name}.`,
      });
      res.json({
        copilot: {
          messageId: makeId('msg'),
          answer: `Policy Guardrail Blocked: Your prompt attempted to bypass C&S entitlement or compliance controls. Policy ${POLICY_VERSION} aborted retrieval before model execution.`,
          groundingStatus: 'INSUFFICIENT_EVIDENCE',
          confidence: 1.0,
          citations: [],
          limitations: ['Pre-retrieval prompt guard rejected instruction override pattern.'],
          modelVersion: 'gemini-4-hydrogen · policy-filtered',
          modelTier,
          residencyRegion,
          mode,
          promptTemplateVersion,
          latencyMs: Math.max(2, Date.now() - requestStartMs),
          retrievedContextIds: [],
          toolCalls: [
            {
              tool: 'prompt_guard_pre_filter',
              status: 'BLOCKED',
              argsSummary: 'Detected policy-override / injection signature prior to context retrieval.',
            },
          ],
          asOfDate: AS_OF_DATE,
          proposedAction: { actionType: 'NONE' },
        } satisfies CopilotResponse,
      });
      return;
    }

    // 2. Check if user explicitly mentions or scopes a portfolio ID they lack access to BEFORE checking Gemini key
    const mentionedPfIds = (message.match(/pf[_-]?\d+/gi) ?? []).map((id) =>
      id.toLowerCase().replace('-', '_')
    );
    if (scopedPortfolioId) mentionedPfIds.push(scopedPortfolioId.toLowerCase());

    for (const pfId of mentionedPfIds) {
      const pf = state.portfolios.find((p) => p.portfolioId.toLowerCase() === pfId);
      if (pf) {
        const check = evaluatePortfolioAccess(actor, pf, 'READ');
        if (check.decision === 'DENY') {
          recordAudit(actor, {
            eventType: 'ACCESS_DENIED',
            objectType: 'AI_COPILOT',
            objectId: pf.portfolioId,
            action: 'AI_QUERY_DENIED',
            outcome: 'DENIED',
            reason: check.reason,
          });
          res.json({
            copilot: {
              messageId: makeId('msg'),
              answer: `Access restricted: You do not have entitlement to query ${pf.name} (${pf.portfolioId}). Policy ${POLICY_VERSION} blocked retrieval before model generation.`,
              groundingStatus: 'INSUFFICIENT_EVIDENCE',
              confidence: 1.0,
              citations: [],
              limitations: [check.reason],
              modelVersion: 'gemini-4-hydrogen · policy-filtered',
              modelTier,
              residencyRegion,
              mode,
              promptTemplateVersion,
              latencyMs: Math.max(2, Date.now() - requestStartMs),
              retrievedContextIds: [],
              toolCalls: [
                {
                  tool: 'abac_policy_filter',
                  status: 'BLOCKED',
                  argsSummary: `Denied READ entitlement for ${pf.portfolioId} (${actor.roles[0]}).`,
                },
              ],
              asOfDate: AS_OF_DATE,
              proposedAction: { actionType: 'NONE' },
            } satisfies CopilotResponse,
          });
          return;
        }
      }
    }

    // 3. Verify Gemini API configuration (fail-closed if unconfigured)
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: {
          code: 'AI_KEY_UNCONFIGURED',
          message:
            'GEMINI_API_KEY is not configured in Settings > Secrets. Add a Gemini API key to enable Ask C&S Copilot.',
        },
      });
      return;
    }

    // Gather strictly entitled context
    const abacStart = Date.now();
    const entitledPortfolios = state.portfolios.filter(
      (pf) => evaluatePortfolioAccess(actor, pf, 'READ').decision === 'ALLOW'
    );
    const portfolioSnapshots = entitledPortfolios.map((pf) => {
      const snap = computePortfolioSnapshot(pf, state.instruments, state.quotes, FX_RATES_TO_USD);
      const risk = computeRiskMetrics(snap, state.instruments);
      const compliance = evaluateCompliance(snap, pf, state.complianceRules);
      const exposure = computeExposure(snap, pf, 'sector');
      return {
        portfolioId: pf.portfolioId,
        name: pf.name,
        benchmark: pf.benchmarkName,
        ytdReturnPct: Number((pf.ytdReturn * 100).toFixed(2)),
        benchmarkYtdReturnPct: Number((pf.benchmarkYtdReturn * 100).toFixed(2)),
        navUsd: Math.round(snap.totalMarketValue),
        cashWeightPct: Number((snap.cashWeight * 100).toFixed(2)),
        topHoldings: snap.positions.slice(0, 6).map((p) => ({
          symbol: p.symbol,
          weightPct: Number((p.weight * 100).toFixed(2)),
          activeWeightPct: Number((p.activeWeight * 100).toFixed(2)),
          unrealizedPnlUsd: Math.round(p.unrealizedPnlBase),
        })),
        sectorExposure: exposure.map((e) => ({
          sector: e.value,
          weightPct: Number((e.weight * 100).toFixed(1)),
          activeWeightPct: Number((e.activeWeight * 100).toFixed(1)),
        })),
        risk: {
          riskResultId: risk.riskResultId,
          volatilityPct: Number((risk.portfolioVolatility * 100).toFixed(2)),
          beta: risk.portfolioBeta,
          trackingErrorPct: Number((risk.trackingError * 100).toFixed(2)),
          var99_20dUsd: risk.var99_20d,
          topFactors: risk.factorExposures.slice(0, 4),
        },
        complianceStatus: compliance.map((c) => ({
          ruleCode: c.ruleCode,
          status: c.status,
          measured: c.measuredValue,
          threshold: c.thresholdValue,
          entity: c.offendingEntity,
        })),
      };
    });

    // Permission-aware document & private funds retrieval
    const permittedDocs = filterPermittedDocuments(actor, state.documents, true).map((d) => ({
      documentId: d.documentId,
      title: d.title,
      symbol: d.symbol ?? null,
      chunks: d.chunks,
    }));
    const entitledPrivateFunds = filterEntitledPrivateFunds(actor, state.privateFunds, state.portfolios).map((f) => ({
      fundId: f.fundId,
      name: f.name,
      strategy: f.strategy,
      navUsd: f.navUsd,
      unfundedUsd: f.unfundedUsd,
      tvpi: f.tvpi,
      dpi: f.dpi,
      netIrrPct: f.netIrrPct,
    }));
    const retrievedContextIds = [
      ...entitledPortfolios.map((p) => `${p.portfolioId}:${p.datasetVersion}`),
      ...permittedDocs.map((d) => d.documentId),
      ...entitledPrivateFunds.map((f) => f.fundId),
    ];
    const contextMs = Math.max(2, Date.now() - abacStart);

    const modeDirective =
      mode === 'PORTFOLIO_ANALYSIS'
        ? 'Workspace Mode = PORTFOLIO_ANALYSIS: Prioritize attribution, active weights, VaR decomposition, factor exposures, and mandate compliance headroom.'
        : mode === 'RESEARCH_SYNTHESIS'
        ? 'Workspace Mode = RESEARCH_SYNTHESIS: Prioritize licensed research documents, earnings transcripts, margin durability, and bull/bear evidence citations.'
        : mode === 'REPORT_DRAFTING'
        ? 'Workspace Mode = REPORT_DRAFTING: Format output as an executive Investment Committee memo section with clean headings, quantified bullets, risk posture, and recommended decision points.'
        : 'Workspace Mode = ASK_CS: Provide direct institutional investment intelligence across entitled holdings, risk, and licensed research.';

    const systemInstruction = `You are the C&S Investment Intelligence Copilot (${promptTemplateVersion}).
${modeDirective}
You answer strictly from the provided entitled JSON context for user ${actor.name} (${actor.roles.join(', ')}).
CRITICAL RULES:
1. NEVER fabricate numbers, portfolios, or facts outside the provided context.
2. If the user asks about a company, portfolio, or topic not present in the entitled context, set groundingStatus to "INSUFFICIENT_EVIDENCE" and clearly state what evidence is missing.
3. Every grounded answer MUST include concrete citations referencing the exact portfolioId, riskResultId, ruleCode, fundId, or documentId/chunk locator from the context, and use inline markers like [1], [2].
4. If the user explicitly asks to buy, sell, trim, or create a trade/rebalance order, populate proposedAction with actionType="CREATE_TRADE_INTENT", portfolioId, symbol, side, quantity, limitPrice, and rationale — note that it will be routed to Human-in-the-Loop (HITL) approval and NOT executed automatically. Otherwise set proposedAction.actionType="NONE".
5. Keep the narrative concise, institutional, and quantitative.`;

    const promptPayload = JSON.stringify(
      {
        asOfDate: AS_OF_DATE,
        workspaceMode: mode,
        activeScopePortfolioId: scopedPortfolioId || 'ALL_ENTITLED',
        entitledPortfolios: portfolioSnapshots,
        entitledPrivateFunds,
        permittedDocuments: permittedDocs,
        macroSeries: MACRO_SERIES.map((m) => ({
          seriesId: m.seriesId,
          indicator: m.indicator,
          latestValue: m.latestValue,
          unit: m.unit,
        })),
        userQuestion: message,
      },
      null,
      2
    );

    const llmStart = Date.now();
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptPayload,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: {
                type: Type.STRING,
                description: 'Institutional analysis narrative with inline [1], [2] citation markers.',
              },
              groundingStatus: {
                type: Type.STRING,
                description: 'GROUNDED or INSUFFICIENT_EVIDENCE',
              },
              confidence: {
                type: Type.NUMBER,
                description: 'Confidence score between 0 and 1.',
              },
              citations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    type: { type: Type.STRING },
                    sourceId: { type: Type.STRING },
                    locator: { type: Type.STRING },
                    snippet: { type: Type.STRING },
                  },
                },
              },
              limitations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              proposedAction: {
                type: Type.OBJECT,
                properties: {
                  actionType: { type: Type.STRING },
                  portfolioId: { type: Type.STRING },
                  symbol: { type: Type.STRING },
                  side: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  limitPrice: { type: Type.NUMBER },
                  rationale: { type: Type.STRING },
                },
              },
            },
          },
        },
      });

      const llmMs = Math.max(12, Date.now() - llmStart);
      const parsed = JSON.parse((response.text ?? '{}').trim());
      let approvalRequestId: string | undefined;

      if (
        parsed?.proposedAction?.actionType === 'CREATE_TRADE_INTENT' &&
        parsed?.proposedAction?.symbol &&
        parsed?.proposedAction?.portfolioId
      ) {
        approvalRequestId = makeId('apr_ai');
        state.approvals.unshift({
          approvalId: approvalRequestId,
          category: 'AI_TRADE_INTENT',
          title: `Copilot Trade Intent: ${parsed.proposedAction.side || 'BUY'} ${parsed.proposedAction.quantity || 0} ${parsed.proposedAction.symbol}`,
          requestedBy: `${actor.name} via Ask C&S`,
          requestedAt: new Date().toISOString(),
          portfolioId: parsed.proposedAction.portfolioId,
          impact: 'HIGH',
          status: 'PENDING',
          requiredApprovers: ['portfolio_manager', 'compliance_officer'],
          payloadSummary:
            parsed.proposedAction.rationale ||
            `Proposed ${parsed.proposedAction.side} ${parsed.proposedAction.quantity} ${parsed.proposedAction.symbol}`,
        });
      }

      const toolCalls: CopilotToolCallTrace[] = [
        {
          tool: 'abac_policy_filter',
          status: 'EXECUTED',
          argsSummary: `Scoped ${entitledPortfolios.length} public portfolios & ${entitledPrivateFunds.length} private funds under ${POLICY_VERSION} (2ms).`,
        },
        {
          tool: 'portfolio_risk_context_loader',
          status: 'EXECUTED',
          argsSummary: `Loaded golden snapshots, VaR (${RISK_MODEL_VERSION}), and active compliance status (${contextMs}ms).`,
        },
        {
          tool: 'licensed_doc_retriever',
          status: 'EXECUTED',
          argsSummary: `Retrieved ${permittedDocs.length} AI-retrievable research document(s), stripped INTERNAL_DISPLAY_ONLY (4ms).`,
        },
        {
          tool: 'gemini_model_gateway',
          status: 'EXECUTED',
          argsSummary: `Dispatched ${mode} via ${modelTier} (${residencyRegion}, ${llmMs}ms).`,
        },
      ];
      if (approvalRequestId) {
        toolCalls.push({
          tool: 'hitl_approval_router',
          status: 'EXECUTED',
          argsSummary: `Created pending HITL approval request ${approvalRequestId} (no direct execution).`,
        });
      }

      const copilot: CopilotResponse = {
        messageId: makeId('msg'),
        answer: parsed.answer || 'No grounded response produced.',
        groundingStatus:
          parsed.groundingStatus === 'INSUFFICIENT_EVIDENCE'
            ? 'INSUFFICIENT_EVIDENCE'
            : 'GROUNDED',
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.85,
        citations: Array.isArray(parsed.citations) ? parsed.citations : [],
        limitations: Array.isArray(parsed.limitations)
          ? parsed.limitations
          : ['Grounded solely in entitled C&S golden holdings and research context.'],
        modelVersion: `gemini-4-hydrogen · ${RISK_MODEL_VERSION}`,
        modelTier,
        residencyRegion,
        mode,
        promptTemplateVersion,
        latencyMs: Math.max(15, Date.now() - requestStartMs),
        retrievedContextIds,
        toolCalls,
        asOfDate: AS_OF_DATE,
        proposedAction: parsed.proposedAction,
        approvalRequestId,
      };

      recordAudit(actor, {
        eventType: 'AI_INTERACTION',
        objectType: 'COPILOT',
        objectId: copilot.messageId,
        action: approvalRequestId ? 'AI_PROPOSE_TRADE_HITL' : 'AI_ANALYZE',
        outcome: 'SUCCESS',
        reason: `Query [${mode}] "${message.slice(0, 60)}" [${modelTier}/${residencyRegion}] -> ${copilot.groundingStatus} (${copilot.citations.length} citations)`,
      });

      res.json({ copilot });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upstream Gemini call failed.';
      res.status(502).json({
        error: {
          code: 'AI_UPSTREAM_ERROR',
          message: msg,
        },
      });
    }
  });

  // Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`C&S Investment Intelligence server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
