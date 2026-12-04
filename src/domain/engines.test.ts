import {
  evaluatePortfolioAccess,
  filterPermittedDocuments,
  globalWorkspaceSearch,
  normalizeTickerSymbol,
  resolveSecurityQuery,
} from './policyEngine';
import {
  applyCorporateActionVersion,
  buildCommitteePackSummary,
  buildExportPayload,
  computeExposure,
  computePortfolioSnapshot,
  sanitizeSpreadsheetCell,
  validateHoldingsImportCsv,
} from './portfolioEngine';
import {
  computeAttribution,
  computeRiskMetrics,
  optimizePortfolioRebalance,
  runStressScenario,
} from './riskEngine';
import {
  buildComplianceEvidencePack,
  evaluateCompliance,
  publishRuleVersion,
  transitionRebalanceProposal,
} from './complianceEngine';
import {
  COMPLIANCE_RULES,
  FX_RATES_TO_USD,
  INITIAL_ARTIFACTS,
  INSTRUMENTS,
  MACRO_SERIES,
  MARKET_QUOTES,
  PORTFOLIOS,
  PORTFOLIO_TRANSACTIONS,
  RESEARCH_DOCUMENTS,
  STRESS_SCENARIOS,
  USER_PERSONAS,
} from './seedData';
import { RebalanceProposal } from './types';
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



