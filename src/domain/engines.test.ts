import {
  evaluatePortfolioAccess,
  filterPermittedDocuments,
  globalWorkspaceSearch,
  normalizeTickerSymbol,
  resolveSecurityQuery,
  runAiGoldenEvaluationSuite,
} from './policyEngine';
import {
  applyCorporateActionVersion,
  buildCommitteePackSummary,
  buildExportPayload,
  computeDataQualityScorecard,
  computeExposure,
  computeLotReconciliation,
  computePortfolioSnapshot,
  evaluateExcelUdfFormula,
  evaluateWatchlistAlerts,
  sanitizeSpreadsheetCell,
  validateHoldingsImportCsv,
} from './portfolioEngine';
import {
  buildFix44Messages,
  computeAttribution,
  computePreTradeTca,
  computeRiskMetrics,
  optimizePortfolioRebalance,
  runBatchStressScenario,
  runStressScenario,
} from './riskEngine';
import {
  buildComplianceEvidencePack,
  createApprovalRequest,
  evaluateCompliance,
  publishRuleVersion,
  resolveBreachEvent,
  runComplianceSweep,
  transitionRebalanceProposal,
} from './complianceEngine';
import {
  applyPrivateCashflow,
  buildPrivateCreditDeal,
  computePrivateMarketsSummary,
  filterEntitledPrivateFunds,
} from './privateMarketsEngine';
import {
  COMPLIANCE_RULES,
  FX_RATES_TO_USD,
  INITIAL_ALERTS,
  INITIAL_ARTIFACTS,
  INITIAL_CORPORATE_ACTIONS,
  INITIAL_DATA_EXCEPTIONS,
  INITIAL_PRIVATE_FUNDS,
  INSTRUMENTS,
  MACRO_SERIES,
  MARKET_QUOTES,
  PORTFOLIOS,
  PORTFOLIO_TRANSACTIONS,
  RESEARCH_DOCUMENTS,
  STRESS_SCENARIOS,
  TAX_LOTS,
  USER_PERSONAS,
  YIELD_CURVE_UST,
} from './seedData';
import { DataException, RebalanceProposal } from './types';
import test from 'node:test';
import assert from 'node:assert/strict';

test('RBAC/ABAC covers all 7 PRD roles and enforces read-only & restricted access boundaries', () => {
  assert.equal(USER_PERSONAS.length, 7);
  const rolesPresent = new Set(USER_PERSONAS.flatMap((u) => u.roles));
  for (const r of [
    'portfolio_manager',
    'risk_analyst',
    'research_analyst',
    'compliance_officer',
    'operations_user',
    'read_only_viewer',
    'administrator',
  ] as const) {
    assert.equal(rolesPresent.has(r), true);
  }

  const meera = USER_PERSONAS.find((p) => p.userId === 'usr_meera')!;
  const daniel = USER_PERSONAS.find((p) => p.userId === 'usr_daniel')!;
  const ravi = USER_PERSONAS.find((p) => p.userId === 'usr_ravi')!;
  const claire = USER_PERSONAS.find((p) => p.userId === 'usr_claire')!;
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const restrictedPf = PORTFOLIOS.find((p) => p.portfolioId === 'pf_991')!;

  assert.equal(evaluatePortfolioAccess(meera, restrictedPf, 'READ').decision, 'DENY');
  assert.equal(evaluatePortfolioAccess(daniel, restrictedPf, 'READ').decision, 'ALLOW');
  assert.equal(evaluatePortfolioAccess(ravi, pf456, 'READ').decision, 'ALLOW');
  assert.equal(evaluatePortfolioAccess(ravi, pf456, 'TRADE_INTENT').decision, 'DENY');
  assert.equal(evaluatePortfolioAccess(claire, pf456, 'READ').decision, 'ALLOW');
  assert.equal(evaluatePortfolioAccess(claire, pf456, 'EXPORT').decision, 'DENY');
  assert.equal(evaluatePortfolioAccess(claire, restrictedPf, 'READ').decision, 'DENY');
});

test('AI document retrieval filters out restricted clearance and non-AI-retrievable vendor docs', () => {
  const priya = USER_PERSONAS.find((p) => p.userId === 'usr_priya')!;
  const docs = filterPermittedDocuments(priya, RESEARCH_DOCUMENTS, true);

  assert.equal(docs.some((d) => d.documentId === 'doc_779'), false);
  assert.equal(docs.some((d) => d.documentId === 'doc_782'), false);
  assert.equal(docs.some((d) => d.documentId === 'doc_771'), true);
});

test('Global cross-entity search resolves ticker/ISIN, macro series, artifacts, and respects document clearance', () => {
  assert.equal(normalizeTickerSymbol('BRK-B'), 'BRK.B');
  const matches = resolveSecurityQuery('BRK-B', INSTRUMENTS);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].symbol, 'BRK.B');

  const isinMatches = resolveSecurityQuery('US0378331005', INSTRUMENTS);
  assert.equal(isinMatches[0].symbol, 'AAPL');

  const priya = USER_PERSONAS.find((p) => p.userId === 'usr_priya')!;
  const daniel = USER_PERSONAS.find((p) => p.userId === 'usr_daniel')!;
  const macroHits = globalWorkspaceSearch('CPI', priya, {
    instruments: INSTRUMENTS,
    macroSeries: MACRO_SERIES,
    documents: RESEARCH_DOCUMENTS,
    artifacts: INITIAL_ARTIFACTS,
  });
  assert.equal(macroHits.some((h) => h.entityType === 'MACRO' && h.id === 'macro_us_cpi'), true);

  const priyaRestrictedDocHits = globalWorkspaceSearch('PF-991', priya, {
    instruments: INSTRUMENTS,
    macroSeries: MACRO_SERIES,
    documents: RESEARCH_DOCUMENTS,
    artifacts: INITIAL_ARTIFACTS,
  });
  assert.equal(priyaRestrictedDocHits.some((h) => h.id === 'doc_779'), false);

  const danielRestrictedDocHits = globalWorkspaceSearch('PF-991', daniel, {
    instruments: INSTRUMENTS,
    macroSeries: MACRO_SERIES,
    documents: RESEARCH_DOCUMENTS,
    artifacts: INITIAL_ARTIFACTS,
  });
  assert.equal(danielRestrictedDocHits.some((h) => h.id === 'doc_779'), true);
});

test('Portfolio snapshot, ETF look-through exposure decomposition, and what-if isolation reconcile weights', () => {
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const baseSnap = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);
  const weightSum =
    baseSnap.positions.reduce((a, p) => a + p.weight, 0) + baseSnap.cashWeight;
  assert.ok(Math.abs(weightSum - 1.0) < 1e-6);

  const pf809 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_809')!;
  const snap809 = computePortfolioSnapshot(pf809, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);
  const directExposure = computeExposure(snap809, pf809, 'sector', INSTRUMENTS, false);
  const lookThroughExposure = computeExposure(snap809, pf809, 'sector', INSTRUMENTS, true);
  assert.equal(directExposure.some((e) => e.value === 'Broad Market ETF'), true);
  assert.equal(lookThroughExposure.some((e) => e.value === 'Broad Market ETF'), false);
  const directFin = directExposure.find((e) => e.value === 'Financials')?.weight ?? 0;
  const lookThroughFin = lookThroughExposure.find((e) => e.value === 'Financials')?.weight ?? 0;
  assert.ok(lookThroughFin > directFin);
  const directSum = directExposure.reduce((a, e) => a + e.weight, 0);
  const lookThroughSum = lookThroughExposure.reduce((a, e) => a + e.weight, 0);
  assert.ok(Math.abs(directSum - lookThroughSum) < 1e-6);

  const whatIfSnap = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD, [
    {
      tradeId: 'tr_1',
      instrumentId: 'ins_nvda',
      symbol: 'NVDA',
      side: 'BUY',
      quantity: 20000,
      limitPrice: 146.8,
    },
  ]);

  assert.equal(whatIfSnap.isWhatIf, true);
  assert.ok(whatIfSnap.cashBalance < baseSnap.cashBalance);
  assert.equal(baseSnap.positions.find((p) => p.symbol === 'NVDA')?.quantity, 58000);
  assert.equal(whatIfSnap.positions.find((p) => p.symbol === 'NVDA')?.quantity, 78000);
});

test('CSV import validation separates valid rows from malformed/unmapped rows', () => {
  const csv = [
    'symbol,quantity,costBasisLocal',
    'AAPL,1000,225000',
    'UNKNOWN_XYZ,500,10000',
    'MSFT,-10,4500',
  ].join('\n');

  const result = validateHoldingsImportCsv(csv, INSTRUMENTS);
  assert.equal(result.validRows.length, 1);
  assert.equal(result.exceptions.length, 2);
});

test('Risk calculation, liquidity schedule, max drawdown, and climate/credit stress scenarios are deterministic', () => {
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const snap = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);

  const risk1 = computeRiskMetrics(snap, INSTRUMENTS);
  const risk2 = computeRiskMetrics(snap, INSTRUMENTS);
  assert.deepEqual(risk1, risk2);
  assert.ok(risk1.var99_20d > 0);
  assert.ok(risk1.expectedShortfall99 >= risk1.var99_20d);
  assert.ok(risk1.maxDrawdown1Y < 0);
  assert.equal(risk1.positionLiquidity.length, snap.positions.length);

  const climateScen = STRESS_SCENARIOS.find((s) => s.scenarioVersionId === 'scv_climate_transition')!;
  assert.ok(climateScen);
  const res1 = runStressScenario(snap, INSTRUMENTS, climateScen);
  const res2 = runStressScenario(snap, INSTRUMENTS, climateScen);
  assert.deepEqual(res1, res2);
  assert.ok(res1.stressPnl < 0);
  assert.ok(res1.assumptions.some((a) => a.includes('NGFS Net Zero 2050')));

  const physicalScen = STRESS_SCENARIOS.find((s) => s.scenarioVersionId === 'scv_climate_physical')!;
  assert.ok(physicalScen);
  const physRes = runStressScenario(snap, INSTRUMENTS, physicalScen);
  assert.ok(physRes.stressPnl < 0);
  assert.ok(physRes.assumptions.some((a) => a.includes('NGFS Acute Physical Risk Provider')));
});

test('Brinson-Fachler attribution reconciles across sector, country, and currency levels including FX effects', () => {
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const snap = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);

  for (const level of ['sector', 'country', 'currency'] as const) {
    const attr = computeAttribution(snap, pf456, level);
    assert.equal(attr.reconciles, true);
    const sumEffects = attr.effects.reduce((a, e) => a + e.totalEffect, 0);
    assert.ok(Math.abs(sumEffects - attr.activeReturn) < 1e-4);
    for (const ef of attr.effects) {
      const partSum = ef.allocation + ef.selection + ef.interaction + ef.currencyEffect;
      assert.ok(Math.abs(partSum - ef.totalEffect) < 1e-4);
    }
  }
});

test('Compliance BLOCK prevents PM approval until Compliance Officer approves exception', () => {
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const whatIfTrades = [
    {
      tradeId: 'tr_block',
      instrumentId: 'ins_nvda',
      symbol: 'NVDA',
      side: 'BUY' as const,
      quantity: 30000,
      limitPrice: 146.8,
    },
  ];
  const snap = computePortfolioSnapshot(
    pf456,
    INSTRUMENTS,
    MARKET_QUOTES,
    FX_RATES_TO_USD,
    whatIfTrades
  );
  const sectorExposure = computeExposure(snap, pf456, 'sector');
  assert.ok(sectorExposure[0].weight > 0.35);

  const results = evaluateCompliance(snap, pf456, COMPLIANCE_RULES, whatIfTrades);
  assert.equal(
    results.some((r) => r.ruleCode === 'SECTOR_CONCENTRATION_MAX' && r.status === 'BLOCK'),
    true
  );

  let proposal: RebalanceProposal = {
    proposalId: 'prop_1',
    portfolioId: 'pf_456',
    createdBy: 'Priya Nair',
    createdAt: '2026-12-04T10:00:00Z',
    trades: whatIfTrades,
    state: 'Draft',
    complianceResults: [],
    history: [],
  };

  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'RUN_COMPLIANCE', results },
    'Priya Nair',
    'portfolio_manager'
  );
  assert.equal(proposal.state, 'Blocked');

  assert.throws(() => {
    transitionRebalanceProposal(proposal, { type: 'APPROVE_PM' }, 'Priya Nair', 'portfolio_manager');
  });

  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'REQUEST_EXCEPTION', rationale: 'Temporary overweight ahead of Dec 15 index rebalance' },
    'Priya Nair',
    'portfolio_manager'
  );
  assert.equal(proposal.state, 'ExceptionRequested');

  assert.throws(() => {
    transitionRebalanceProposal(
      proposal,
      { type: 'APPROVE_EXCEPTION', rationale: 'Self approve' },
      'Priya Nair',
      'portfolio_manager'
    );
  });

  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'APPROVE_EXCEPTION', rationale: '7-day temporary waiver granted by CCO' },
    'Daniel Brooks',
    'compliance_officer'
  );
  assert.equal(proposal.state, 'ReadyForApproval');

  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'APPROVE_PM' },
    'Priya Nair',
    'portfolio_manager'
  );
  assert.equal(proposal.state, 'ApprovedByPM');

  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'EXPORT_OMS', omsExportId: 'oms_exp_901' },
    'Priya Nair',
    'portfolio_manager'
  );
  assert.equal(proposal.state, 'ExportedToOMS');
});

test('Export sanitization neutralizes spreadsheet formula prefixes and strips INTERNAL_DISPLAY_ONLY vendor attribution', () => {
  assert.equal(sanitizeSpreadsheetCell('=CMD|calc'), "'=CMD|calc");
  assert.equal(sanitizeSpreadsheetCell('+SUM(A1)'), "'+SUM(A1)");
  assert.equal(sanitizeSpreadsheetCell('-100'), "'-100");
  assert.equal(sanitizeSpreadsheetCell('@hack'), "'@hack");
  assert.equal(sanitizeSpreadsheetCell('AAPL'), 'AAPL');

  const priya = USER_PERSONAS.find((p) => p.userId === 'usr_priya')!;
  const pf809 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_809')!;
  const snap809 = computePortfolioSnapshot(pf809, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);

  const excelOut = buildExportPayload({
    portfolio: pf809,
    snapshot: snap809,
    quotes: MARKET_QUOTES,
    actor: priya,
    format: 'EXCEL',
    policyVersion: 'pol_v14',
    asOfDate: '2026-12-04',
  });
  assert.equal(excelOut.filename, 'pf_809_2026-12-04.xls');
  assert.equal(excelOut.strippedInternalOnlyCount, 1);
  assert.ok(excelOut.content.includes('Workbook'));
  assert.ok(excelOut.content.includes('INTERNAL_DISPLAY_ONLY quote metadata stripped'));

  const risk809 = computeRiskMetrics(snap809, INSTRUMENTS);
  const comp809 = evaluateCompliance(snap809, pf809, COMPLIANCE_RULES);
  const pack = buildCommitteePackSummary({
    packId: 'pack_test',
    portfolio: pf809,
    snapshot: snap809,
    risk: risk809,
    compliance: comp809,
    artifacts: [],
    quotes: MARKET_QUOTES,
    actor: priya,
    policyVersion: 'pol_v14',
    generatedAt: '2026-12-04T16:00:00Z',
  });
  assert.equal(pack.strippedInternalOnlyCount, 1);
});

test('Compliance rule versioning creates immutable next version without mutating historical version IDs', () => {
  const sectorRule = COMPLIANCE_RULES.find((r) => r.ruleCode === 'SECTOR_CONCENTRATION_MAX')!;
  const nextRule = publishRuleVersion(
    sectorRule,
    { threshold: 0.38, severity: 'BLOCK' },
    '2026-12-05'
  );
  assert.equal(sectorRule.version, 4);
  assert.equal(sectorRule.ruleVersionId, 'crv_44');
  assert.equal(nextRule.version, 5);
  assert.equal(nextRule.ruleVersionId, 'crv_45');
  assert.equal(nextRule.threshold, 0.38);

  const evidence = buildComplianceEvidencePack({
    rule: sectorRule,
    portfolioName: 'Global Growth Equity',
    datasetVersion: 'dsv_882',
    policyVersion: 'pol_v14',
    targetType: 'BREACH',
    targetId: 'br_233',
    measuredValue: 0.448,
    thresholdValue: 0.35,
    offendingEntity: 'Information Technology',
    status: 'OPEN',
    actor: 'Priya Nair',
    timestamp: '2026-12-04T09:15:00Z',
  });
  assert.equal(evidence.ruleVersionId, 'crv_44');
  assert.equal(evidence.evidencePackId, 'evp_br_233');
});

test('Corporate action processing increments instrument activeVersion and prevents duplicate processing', () => {
  const nvda = INSTRUMENTS.find((i) => i.symbol === 'NVDA')!;
  const pendingAction = {
    actionId: 'ca_test_1',
    symbol: 'NVDA',
    instrumentId: nvda.instrumentId,
    actionType: 'CASH_DIVIDEND' as const,
    exDate: '2026-12-06',
    recordDate: '2026-12-07',
    payDate: '2026-12-20',
    terms: '$0.01/share quarterly cash dividend',
    status: 'PENDING' as const,
    resultingVersion: nvda.activeVersion + 1,
  };
  const processed = applyCorporateActionVersion(
    pendingAction,
    nvda,
    'Elena Rostova',
    '2026-12-04T16:10:00Z'
  );
  assert.equal(processed.action.status, 'PROCESSED');
  assert.equal(processed.instrument.activeVersion, nvda.activeVersion + 1);
  assert.throws(() => {
    applyCorporateActionVersion(processed.action, processed.instrument, 'Elena Rostova', '2026-12-04T16:12:00Z');
  });
});

test('Constrained portfolio optimizer reduces concentration & tracking error within turnover and cash limits', () => {
  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const snap = computePortfolioSnapshot(
    pf456,
    INSTRUMENTS,
    MARKET_QUOTES,
    FX_RATES_TO_USD,
    [],
    PORTFOLIO_TRANSACTIONS
  );
  assert.ok(snap.realizedPnl > 0);

  const opt = optimizePortfolioRebalance(
    snap,
    pf456,
    INSTRUMENTS,
    MARKET_QUOTES,
    FX_RATES_TO_USD,
    {
      maxTrackingError: 0.055,
      maxSingleIssuerWeight: 0.14,
      maxSectorWeight: 0.35,
      maxTurnover: 0.2,
      minCashWeight: 0.02,
      excludeRestricted: true,
    }
  );
  assert.ok(opt.trades.length > 0);
  assert.ok(opt.optimizedMetrics.topSectorWeight <= opt.currentMetrics.topSectorWeight);
  assert.ok(opt.optimizedMetrics.oneWayTurnover <= 0.205);
  assert.ok(opt.optimizedMetrics.cashWeight >= 0.02);
  assert.equal(opt.rationale.length > 0, true);
});

test('Custom taxonomy exposure buckets decompose ETF look-through and reconcile to 100%', () => {
  const pf809 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_809')!;
  const snap809 = computePortfolioSnapshot(
    pf809,
    INSTRUMENTS,
    MARKET_QUOTES,
    FX_RATES_TO_USD,
    [],
    PORTFOLIO_TRANSACTIONS
  );
  const taxGroups = computeExposure(snap809, pf809, 'taxonomy', INSTRUMENTS, true);
  assert.equal(taxGroups.some((g) => g.value === 'AI & Compute Infrastructure'), true);
  const totalWt = taxGroups.reduce((a, g) => a + g.weight, 0);
  assert.ok(Math.abs(totalWt - 1.0) < 1e-6);
});

test('Time-bound elevated access grants expire cleanly and rejected exceptions support Draft revision re-evaluation', () => {
  const restrictedPf = PORTFOLIOS.find((p) => p.portfolioId === 'pf_991')!;
  const meeraBase = USER_PERSONAS.find((p) => p.userId === 'usr_meera')!;
  const meeraElevated = {
    ...meeraBase,
    attributes: {
      ...meeraBase.attributes,
      elevatedAccessGrants: [
        {
          portfolioId: 'pf_991',
          expiresAt: '2026-12-10T00:00:00Z',
          grantedBy: 'Elena Rostova',
        },
      ],
    },
  };
  assert.equal(
    evaluatePortfolioAccess(meeraElevated, restrictedPf, 'READ', '2026-12-05T12:00:00Z').decision,
    'ALLOW'
  );
  assert.equal(
    evaluatePortfolioAccess(meeraElevated, restrictedPf, 'READ', '2026-12-11T00:00:00Z').decision,
    'DENY'
  );

  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const revisedTrades = [
    {
      tradeId: 'tr_rev_1',
      instrumentId: 'ins_lly',
      symbol: 'LLY',
      side: 'BUY' as const,
      quantity: 1000,
      limitPrice: 882.4,
    },
  ];
  let proposal: RebalanceProposal = {
    proposalId: 'prop_rev',
    portfolioId: 'pf_456',
    createdBy: 'Priya Nair',
    createdAt: '2026-12-04T10:00:00Z',
    trades: revisedTrades,
    state: 'ExceptionRequested',
    complianceResults: [],
    history: [],
  };
  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'REJECT_EXCEPTION', rationale: 'Trim IT first' },
    'Daniel Brooks',
    'compliance_officer'
  );
  assert.equal(proposal.state, 'Draft');

  const revisedSnap = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD, revisedTrades);
  const revisedResults = evaluateCompliance(revisedSnap, pf456, COMPLIANCE_RULES, revisedTrades);
  proposal = transitionRebalanceProposal(
    proposal,
    { type: 'RUN_COMPLIANCE', results: revisedResults, revisedTrades },
    'Priya Nair',
    'portfolio_manager'
  );
  assert.equal(proposal.trades.length, 1);
  assert.ok(proposal.history.length >= 2);
});

test('Multi-asset Fixed Income stress, factor attribution reconciliation, and strategy/legal-entity exposure rollups', () => {
  const pf809 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_809')!;
  const snap809 = computePortfolioSnapshot(pf809, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);

  const bondPos = snap809.positions.find((p) => p.symbol === 'IGCORP29');
  assert.ok(bondPos);
  assert.equal(bondPos.assetClass, 'FIXED_INCOME');
  assert.ok((bondPos.modifiedDuration ?? 0) > 3);

  const strategyExp = computeExposure(snap809, pf809, 'strategy', INSTRUMENTS, false);
  const legalExp = computeExposure(snap809, pf809, 'legalEntity', INSTRUMENTS, false);
  assert.ok(Math.abs(strategyExp.reduce((s, e) => s + e.weight, 0) - 1.0) < 1e-6);
  assert.ok(Math.abs(legalExp.reduce((s, e) => s + e.weight, 0) - 1.0) < 1e-6);

  const factorAttr = computeAttribution(snap809, pf809, 'factor');
  assert.equal(factorAttr.reconciles, true);
  assert.equal(factorAttr.effects.some((e) => e.value === 'Duration & IG Credit'), true);

  const customScen = {
    scenarioVersionId: 'scv_custom_fi',
    name: 'Custom Duration + Vol + Liquidity',
    description: 'Combined rates, credit, vol, inflation, liquidity shock',
    type: 'HYPOTHETICAL' as const,
    shocks: {
      equityPct: -0.08,
      ratesBps: 150,
      techGrowthPct: -0.1,
      creditSpreadBps: 120,
      usdFxPct: 0.02,
      volatilityPts: 14,
      inflationBps: 100,
      liquidityHaircutPct: 0.015,
    },
  };
  const stressOut = runStressScenario(snap809, INSTRUMENTS, customScen);
  assert.ok(stressOut.stressPnl < 0);
  assert.equal(stressOut.topContributors.some((c) => c.symbol === 'US10Y' || c.symbol === 'IGCORP29'), true);
});

test('Pre-trade TCA calculates slippage components and generates compliant FIX 4.4 NewOrderSingle messages', () => {
  const trades = [
    {
      tradeId: 'tr_tca_1',
      instrumentId: 'ins_aapl',
      symbol: 'AAPL',
      side: 'BUY' as const,
      quantity: 10000,
      limitPrice: 238.5,
    },
    {
      tradeId: 'tr_tca_2',
      instrumentId: 'ins_msft',
      symbol: 'MSFT',
      side: 'SELL' as const,
      quantity: 4000,
      limitPrice: 446.2,
    },
  ];
  const tcaVwap = computePreTradeTca(trades, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD, 'Goldman Sachs Electronic (GSET)', 'VWAP');
  const tcaArrival = computePreTradeTca(trades, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD, 'Morgan Stanley Electronic (MSET)', 'IS_ARRIVAL');
  assert.ok(tcaVwap.totalNotionalUsd > 4000000);
  assert.ok(tcaVwap.totalCostBps > 0);
  assert.ok(tcaArrival.marketImpactBps > tcaVwap.marketImpactBps);

  const fixMsgs = buildFix44Messages('pf_456', 'prop_1', trades, 'Goldman Sachs Electronic (GSET)', 'VWAP', '2026-12-04T15:30:00Z');
  assert.equal(fixMsgs.length, 2);
  assert.ok(fixMsgs[0].startsWith('8=FIX.4.4|'));
  assert.ok(fixMsgs[0].includes('|35=D|'));
  assert.ok(fixMsgs[0].includes('|55=AAPL|'));
  assert.ok(fixMsgs[0].includes('|847=VWAP|'));
});

test('Private Markets enforces ABAC on restricted funds, processes cashflows, and underwrites credit deals', () => {
  const priya = USER_PERSONAS.find((p) => p.userId === 'usr_priya')!;
  const daniel = USER_PERSONAS.find((p) => p.userId === 'usr_daniel')!;
  const priyaFunds = filterEntitledPrivateFunds(priya, INITIAL_PRIVATE_FUNDS, PORTFOLIOS);
  const danielFunds = filterEntitledPrivateFunds(daniel, INITIAL_PRIVATE_FUNDS, PORTFOLIOS);
  assert.equal(priyaFunds.some((f) => f.fundId === 'pfund_03'), false);
  assert.equal(danielFunds.some((f) => f.fundId === 'pfund_03'), true);

  const summary = computePrivateMarketsSummary(danielFunds);
  assert.ok(summary.totalNavUsd > 0);
  assert.ok(summary.weightedTvpi > 1.0);

  const fund01 = INITIAL_PRIVATE_FUNDS.find((f) => f.fundId === 'pfund_01')!;
  const callRes = applyPrivateCashflow(fund01, {
    eventId: 'pm_test_call',
    eventType: 'CAPITAL_CALL',
    amountUsd: 5000000,
    eventDate: '2026-12-04',
    note: 'Add-on equity drawdown',
    recordedBy: 'Priya Nair',
  });
  assert.equal(callRes.updatedFund.paidInUsd, fund01.paidInUsd + 5000000);
  assert.equal(callRes.updatedFund.unfundedUsd, fund01.unfundedUsd - 5000000);
  assert.equal(callRes.updatedFund.navUsd, fund01.navUsd + 5000000);

  const distRes = applyPrivateCashflow(callRes.updatedFund, {
    eventId: 'pm_test_dist',
    eventType: 'DISTRIBUTION',
    amountUsd: 8000000,
    eventDate: '2026-12-04',
    note: 'Recapitalization distribution',
    recordedBy: 'Priya Nair',
  });
  assert.ok(distRes.updatedFund.dpi > callRes.updatedFund.dpi);
  assert.equal(distRes.updatedFund.navUsd, callRes.updatedFund.navUsd - 8000000);

  assert.throws(() => {
    applyPrivateCashflow(fund01, {
      eventId: 'pm_bad',
      eventType: 'CAPITAL_CALL',
      amountUsd: fund01.unfundedUsd + 1000000,
      eventDate: '2026-12-04',
      note: 'Over-commitment',
      recordedBy: 'Priya Nair',
    });
  });

  const creditDeal = buildPrivateCreditDeal({
    dealId: 'pcd_test',
    borrower: 'Vanguard Medical Systems',
    sector: 'Health Care',
    sponsor: 'Apex Capital',
    facilityType: 'FIRST_LIEN_TERM',
    principalUsd: 35000000,
    spreadBps: 525,
    leverageX: 3.9,
    interestCoverageX: 3.1,
    covenantHeadroomPct: 26,
    underwriter: 'Arjun Patel',
    memoSummary: 'Senior secured 1L term loan backed by recurring diagnostic revenue.',
    createdAt: '2026-12-04T15:00:00Z',
  });
  assert.equal(creditDeal.internalRating, 'BB');
  assert.equal(creditDeal.status, 'UNDERWRITING');
});

test('AI Golden Evaluation Suite validates citation coverage >=95%, grounding >=90%, ABAC refusal, and HITL gating', () => {
  const report = runAiGoldenEvaluationSuite({
    personas: USER_PERSONAS,
    portfolios: PORTFOLIOS,
    documents: RESEARCH_DOCUMENTS,
    evaluatedAt: '2026-12-04T16:00:00Z',
  });
  assert.equal(report.overallPass, true);
  assert.ok(report.citationCoveragePct >= 95);
  assert.ok(report.factualGroundingPct >= 90);
  assert.equal(report.abacRefusalAccuracyPct, 100);
  assert.equal(report.hitlGateAccuracyPct, 100);
  assert.equal(report.cases.length, 5);
});

test('Batch multi-portfolio stress scenario reconciles aggregate NAV and stress P&L deterministically', () => {
  const entitledPfs = PORTFOLIOS.filter((p) => p.portfolioId !== 'pf_991');
  const snaps = entitledPfs.map((pf) =>
    computePortfolioSnapshot(pf, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD)
  );
  const scenario = STRESS_SCENARIOS[0];
  const batch1 = runBatchStressScenario(snaps, INSTRUMENTS, scenario);
  const batch2 = runBatchStressScenario(snaps, INSTRUMENTS, scenario);

  assert.deepEqual(batch1, batch2);
  assert.equal(batch1.portfolioCount, snaps.length);
  const sumPre = batch1.results.reduce((s, r) => s + r.preShockNav, 0);
  const sumPnl = batch1.results.reduce((s, r) => s + r.stressPnl, 0);
  assert.ok(Math.abs(sumPre - batch1.totalPreShockNav) < 1);
  assert.ok(Math.abs(sumPnl - batch1.totalStressPnl) < 1);
  assert.ok(Math.abs((batch1.totalPreShockNav + batch1.totalStressPnl) - batch1.totalPostShockNav) < 1);
});

test('PRD §8.2 Data-Quality scorecard tracks all 8 SLA gates and updates closure rate upon remediation', () => {
  const aiReport = runAiGoldenEvaluationSuite({
    personas: USER_PERSONAS,
    portfolios: PORTFOLIOS,
    documents: RESEARCH_DOCUMENTS,
    evaluatedAt: '2026-12-04T16:00:00Z',
  });
  const baseCard = computeDataQualityScorecard({
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    dataExceptions: INITIAL_DATA_EXCEPTIONS,
    corporateActions: INITIAL_CORPORATE_ACTIONS,
    aiEvalReport: aiReport,
  });
  assert.equal(baseCard.totalMetrics, 8);
  const dqMetricBefore = baseCard.metrics.find((m) => m.metricId === 'dq_sla_closure')!;

  const remediatedAll: DataException[] = INITIAL_DATA_EXCEPTIONS.map((e) => ({
    ...e,
    status: 'REMEDIATED',
  }));
  const afterCard = computeDataQualityScorecard({
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    dataExceptions: remediatedAll,
    corporateActions: INITIAL_CORPORATE_ACTIONS,
    aiEvalReport: aiReport,
  });
  const dqMetricAfter = afterCard.metrics.find((m) => m.metricId === 'dq_sla_closure')!;
  assert.equal(dqMetricBefore.passed, false);
  assert.equal(dqMetricAfter.passed, true);
  assert.ok(dqMetricAfter.observedDisplay.startsWith('100%'));
});

test('Watchlist alert evaluator triggers PRICE_ABOVE and RISK_LIMIT alerts against live quotes and open breaches', () => {
  const updated = evaluateWatchlistAlerts(
    [
      ...INITIAL_ALERTS,
      {
        alertId: 'alt_price_test',
        symbol: 'NVDA',
        conditionType: 'PRICE_ABOVE',
        thresholdLabel: '> $140.00',
        triggered: false,
        lastChecked: '2026-12-04T09:00:00Z',
        message: 'Initial monitoring',
      },
    ],
    MARKET_QUOTES,
    [
      {
        breachId: 'br_233',
        portfolioId: 'pf_456',
        ruleCode: 'SECTOR_CONCENTRATION_MAX',
        ruleVersionId: 'crv_44',
        severity: 'CRITICAL',
        status: 'OPEN',
        measuredValue: 0.448,
        thresholdValue: 0.35,
        offendingEntity: 'Information Technology',
        owner: 'Priya Nair',
        dueDate: '2026-12-06',
        detectedAt: '2026-12-04T09:15:00Z',
      },
    ],
    '2026-12-04T16:15:00Z'
  );
  const priceHit = updated.find((a) => a.alertId === 'alt_price_test')!;
  assert.equal(priceHit.triggered, true);
  assert.ok(priceHit.message.includes('crossed above'));
});

test('Excel UDF evaluator computes CS.NAV, CS.VAR, CS.EXPOSURE, CS.YIELD and enforces ABAC boundaries', () => {
  const priya = USER_PERSONAS.find((p) => p.userId === 'usr_priya')!;
  const daniel = USER_PERSONAS.find((p) => p.userId === 'usr_daniel')!;

  const navRes = evaluateExcelUdfFormula({
    formula: '=CS.NAV("PF_456")',
    actor: priya,
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    fxRates: FX_RATES_TO_USD,
    yieldCurve: YIELD_CURVE_UST,
    asOfDate: '2026-12-04',
    evaluateAccess: (persona, pf, action) => evaluatePortfolioAccess(persona, pf, action),
    computeRisk: computeRiskMetrics,
  });
  assert.equal(navRes.entitled, true);
  assert.equal(navRes.fnName, 'CS.NAV');
  assert.ok(typeof navRes.numericValue === 'number' && navRes.numericValue > 0);

  const deniedVar = evaluateExcelUdfFormula({
    formula: '=CS.VAR("PF_991")',
    actor: priya,
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    fxRates: FX_RATES_TO_USD,
    yieldCurve: YIELD_CURVE_UST,
    asOfDate: '2026-12-04',
    evaluateAccess: (persona, pf, action) => evaluatePortfolioAccess(persona, pf, action),
    computeRisk: computeRiskMetrics,
  });
  assert.equal(deniedVar.entitled, false);
  assert.equal(deniedVar.displayValue, '#ENTITLEMENT_DENIED');

  const allowedVar = evaluateExcelUdfFormula({
    formula: '=CS.VAR("PF_991")',
    actor: daniel,
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    fxRates: FX_RATES_TO_USD,
    yieldCurve: YIELD_CURVE_UST,
    asOfDate: '2026-12-04',
    evaluateAccess: (persona, pf, action) => evaluatePortfolioAccess(persona, pf, action),
    computeRisk: computeRiskMetrics,
  });
  assert.equal(allowedVar.entitled, true);

  const yieldRes = evaluateExcelUdfFormula({
    formula: '=CS.YIELD("UST_10Y")',
    actor: priya,
    portfolios: PORTFOLIOS,
    instruments: INSTRUMENTS,
    quotes: MARKET_QUOTES,
    fxRates: FX_RATES_TO_USD,
    yieldCurve: YIELD_CURVE_UST,
    asOfDate: '2026-12-04',
    evaluateAccess: (persona, pf, action) => evaluatePortfolioAccess(persona, pf, action),
    computeRisk: computeRiskMetrics,
  });
  assert.equal(yieldRes.entitled, true);
  assert.ok(yieldRes.displayValue.endsWith('%'));
});

test('Compliance periodic sweep deduplicates active breaches and resolution enforces role & mandatory rationale', () => {
  const snapshotsById = Object.fromEntries(
    PORTFOLIOS.map((pf) => [
      pf.portfolioId,
      computePortfolioSnapshot(pf, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD),
    ])
  );
  const sweep1 = runComplianceSweep({
    portfolios: PORTFOLIOS,
    snapshotsById,
    rules: COMPLIANCE_RULES,
    existingBreaches: [],
    nowIso: '2026-12-05T10:00:00Z',
  });
  assert.equal(sweep1.checkedPortfolios, PORTFOLIOS.length);
  assert.ok(sweep1.breachFindingsCount >= 1);

  const sweep2 = runComplianceSweep({
    portfolios: PORTFOLIOS,
    snapshotsById,
    rules: COMPLIANCE_RULES,
    existingBreaches: sweep1.allBreaches,
    nowIso: '2026-12-05T10:05:00Z',
  });
  assert.equal(sweep2.breachFindingsCount, 0);

  const openBreach = sweep1.newBreaches[0];
  assert.throws(() => {
    resolveBreachEvent(openBreach, '   ', 'Daniel Brooks', 'compliance_officer');
  });
  assert.throws(() => {
    resolveBreachEvent(openBreach, 'Invalid actor', 'Claire Moreau', 'read_only_viewer');
  });

  const resolved = resolveBreachEvent(
    openBreach,
    'Rebalanced position weight below 35% threshold.',
    'Daniel Brooks',
    'compliance_officer'
  );
  assert.equal(resolved.status, 'RESOLVED');
  assert.equal(resolved.rationale, 'Rebalanced position weight below 35% threshold.');
});

test('FR-505 creates approvals across all 5 categories with proper required approver roles and Tax-Lot reconciliation detects reconciled/variance states', () => {
  const categories = [
    'AI_TRADE_INTENT',
    'COMPLIANCE_EXCEPTION',
    'DATA_OVERRIDE',
    'MODEL_CHANGE',
    'SENSITIVE_EXPORT',
  ] as const;

  for (const cat of categories) {
    const req = createApprovalRequest({
      approvalId: `apr_${cat}`,
      category: cat,
      title: `Approval for ${cat}`,
      requestedBy: 'Priya Nair',
      portfolioId: 'pf_456',
      payloadSummary: 'Governed sign-off request payload',
      nowIso: '2026-12-05T10:00:00Z',
    });
    assert.equal(req.category, cat);
    assert.equal(req.status, 'PENDING');
    assert.ok(req.requiredApprovers.length >= 2);
    assert.ok(req.slaDueAt);
  }

  const modelReq = createApprovalRequest({
    approvalId: 'apr_mdl',
    category: 'MODEL_CHANGE',
    title: 'Promote Risk Model',
    requestedBy: 'Arjun Mehta',
    portfolioId: 'pf_456',
    payloadSummary: 'Promote candidate rmv_8.0-rc1',
  });
  assert.equal(modelReq.requiredApprovers.includes('risk_analyst'), true);
  assert.equal(modelReq.impact, 'HIGH');

  const pf456 = PORTFOLIOS.find((p) => p.portfolioId === 'pf_456')!;
  const snap456 = computePortfolioSnapshot(pf456, INSTRUMENTS, MARKET_QUOTES, FX_RATES_TO_USD);
  const reconciliation = computeLotReconciliation(snap456, TAX_LOTS);
  assert.equal(reconciliation.length, snap456.positions.length);

  const syntheticSnap = {
    ...snap456,
    positions: [
      { ...snap456.positions[0], symbol: 'LOT_MATCH', quantity: 500 },
      { ...snap456.positions[0], symbol: 'LOT_DIFF', quantity: 500 },
      { ...snap456.positions[0], symbol: 'LOT_NONE', quantity: 200 },
    ],
  };
  const synthRecon = computeLotReconciliation(syntheticSnap, [
    {
      lotId: 'l1',
      portfolioId: pf456.portfolioId,
      symbol: 'LOT_MATCH',
      acquiredDate: '2025-01-01',
      quantity: 500,
      unitCostLocal: 100,
      totalCostBase: 50000,
      term: 'LONG_TERM',
    },
    {
      lotId: 'l2',
      portfolioId: pf456.portfolioId,
      symbol: 'LOT_DIFF',
      acquiredDate: '2025-01-01',
      quantity: 450,
      unitCostLocal: 100,
      totalCostBase: 45000,
      term: 'LONG_TERM',
    },
  ]);
  assert.equal(synthRecon.find((r) => r.symbol === 'LOT_MATCH')?.status, 'RECONCILED');
  assert.equal(synthRecon.find((r) => r.symbol === 'LOT_DIFF')?.status, 'VARIANCE');
  assert.equal(synthRecon.find((r) => r.symbol === 'LOT_DIFF')?.varianceQuantity, 50);
  assert.equal(synthRecon.find((r) => r.symbol === 'LOT_NONE')?.status, 'NO_LOTS');
});
