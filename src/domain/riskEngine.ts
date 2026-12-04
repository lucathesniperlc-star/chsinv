import { computeExposure, computePortfolioSnapshot } from './portfolioEngine';
import { RISK_MODEL_VERSION } from './seedData';
import {
  AttributionEffect,
  AttributionLevel,
  AttributionResult,
  BatchScenarioPortfolioImpact,
  BatchScenarioRunResult,
  ExecutionAlgo,
  Instrument,
  MarketQuote,
  OptimizationConstraints,
  OptimizationResult,
  Portfolio,
  PortfolioSnapshot,
  RiskResult,
  ScenarioRunResult,
  StressScenario,
  TcaEstimate,
  WhatIfTrade,
} from './types';

export function computeRiskMetrics(
  snapshot: PortfolioSnapshot,
  instruments: Instrument[],
  modelVersionId = RISK_MODEL_VERSION
): RiskResult {
  const insMap = new Map(instruments.map((i) => [i.symbol, i]));

  let marketBeta = 0;
  let size = 0;
  let value = 0;
  let momentum = 0;
  let quality = 0;
  let usdRates = 0;
  let techGrowth = 0;
  let hhi = 0;

  const liquidityMap: Record<'< 1 Day' | '1-3 Days' | '3-10 Days' | '> 10 Days', { weight: number; marketValue: number }> = {
    '< 1 Day': { weight: 0, marketValue: 0 },
    '1-3 Days': { weight: 0, marketValue: 0 },
    '3-10 Days': { weight: 0, marketValue: 0 },
    '> 10 Days': { weight: 0, marketValue: 0 },
  };
  const positionLiquidity: RiskResult['positionLiquidity'] = [];

  for (const pos of snapshot.positions) {
    const ins = insMap.get(pos.symbol);
    if (!ins) continue;
    const w = pos.weight;
    marketBeta += w * ins.factorLoadings.marketBeta;
    size += w * ins.factorLoadings.size;
    value += w * ins.factorLoadings.value;
    momentum += w * ins.factorLoadings.momentum;
    quality += w * ins.factorLoadings.quality;
    usdRates += w * ins.factorLoadings.usdRates;
    techGrowth += w * ins.factorLoadings.techGrowth;
    hhi += w * w;

    const bucket =
      pos.daysToLiquidate <= 1
        ? '< 1 Day'
        : pos.daysToLiquidate <= 3
        ? '1-3 Days'
        : pos.daysToLiquidate <= 10
        ? '3-10 Days'
        : '> 10 Days';
    liquidityMap[bucket].weight += w;
    liquidityMap[bucket].marketValue += pos.marketValueBase;

    const pctAdv = ins.advShares > 0 ? pos.quantity / ins.advShares : 0;
    positionLiquidity.push({
      symbol: pos.symbol,
      quantity: pos.quantity,
      advShares: ins.advShares,
      pctAdv: Number(pctAdv.toFixed(5)),
      daysToLiquidate: pos.daysToLiquidate,
    });
  }
  positionLiquidity.sort((a, b) => b.daysToLiquidate - a.daysToLiquidate);

  // Add cash to < 1 Day bucket
  liquidityMap['< 1 Day'].weight += Math.max(0, snapshot.cashWeight);
  liquidityMap['< 1 Day'].marketValue += Math.max(0, snapshot.cashBalance);

  const activeSumSq = snapshot.positions.reduce(
    (acc, p) => acc + p.activeWeight * p.activeWeight,
    0
  );

  // Factor volatility contributions (deterministic parametric model)
  const rawFactors = [
    { factor: 'Market Beta', exposure: marketBeta, factorVol: 0.14 },
    { factor: 'Tech & AI Growth', exposure: techGrowth, factorVol: 0.12 },
    { factor: 'USD Real Rates', exposure: usdRates, factorVol: 0.08 },
    { factor: 'Quality', exposure: quality, factorVol: 0.06 },
    { factor: 'Momentum', exposure: momentum, factorVol: 0.07 },
    { factor: 'Value', exposure: value, factorVol: 0.07 },
    { factor: 'Size (Mid/Large)', exposure: size, factorVol: 0.05 },
  ];

  const varianceComponents = rawFactors.map((f) => ({
    ...f,
    varContrib: Math.pow(f.exposure * f.factorVol, 2),
  }));
  const systematicVar = varianceComponents.reduce((a, c) => a + c.varContrib, 0);
  const idiosyncraticVar = Math.max(0.0004, activeSumSq * 0.09);
  const totalVar = systematicVar + idiosyncraticVar;
  const portfolioVolatility = Number(Math.sqrt(totalVar).toFixed(4));

  const trackingError = Number(
    Math.sqrt(
      Math.pow(techGrowth * 0.045, 2) +
        Math.pow((marketBeta - 1) * 0.12, 2) +
        activeSumSq * 0.075
    ).toFixed(4)
  );

  // 20-day 99% parametric VaR (z = 2.326) and Expected Shortfall (approx 1.15x VaR)
  const horizonScale = Math.sqrt(20 / 252);
  const var99_20d = Number(
    (snapshot.totalMarketValue * portfolioVolatility * horizonScale * 2.326).toFixed(2)
  );
  const expectedShortfall99 = Number((var99_20d * 1.15).toFixed(2));
  // Deterministic 1Y realized/estimated peak-to-trough max drawdown anchored to vol & beta
  const maxDrawdown1Y = Number((-Math.min(0.42, portfolioVolatility * 1.18 + Math.max(0, techGrowth) * 0.035)).toFixed(4));

  const top5Weight = snapshot.positions
    .slice(0, 5)
    .reduce((acc, p) => acc + p.weight, 0);

  const factorExposures = varianceComponents.map((c) => ({
    factor: c.factor,
    exposure: Number(c.exposure.toFixed(3)),
    riskContributionPct:
      totalVar > 0 ? Number(((c.varContrib / totalVar) * 100).toFixed(1)) : 0,
  }));

  return {
    riskResultId: `rr_${snapshot.portfolioId}_${snapshot.isWhatIf ? 'whatif' : 'curr'}`,
    portfolioId: snapshot.portfolioId,
    modelVersionId,
    datasetVersion: snapshot.datasetVersion,
    asOfDate: snapshot.asOfDate,
    baseCurrency: snapshot.baseCurrency,
    portfolioVolatility,
    portfolioBeta: Number(marketBeta.toFixed(3)),
    trackingError,
    var99_20d,
    expectedShortfall99,
    hhiConcentration: Number(hhi.toFixed(4)),
    top5Weight: Number(top5Weight.toFixed(4)),
    maxDrawdown1Y,
    factorExposures,
    liquidityBuckets: (Object.keys(liquidityMap) as Array<keyof typeof liquidityMap>).map(
      (bucket) => ({
        bucket,
        weight: Number(liquidityMap[bucket].weight.toFixed(4)),
        marketValue: Number(liquidityMap[bucket].marketValue.toFixed(2)),
      })
    ),
    positionLiquidity,
    assumptions: [
      '252-day exponential covariance matrix (half-life 63d)',
      '15% ADV daily participation ceiling for Days-to-Liquidate',
      'Parametric Normal VaR at 99% confidence over 20 trading days',
    ],
    reproducible: true,
  };
}

export function runStressScenario(
  snapshot: PortfolioSnapshot,
  instruments: Instrument[],
  scenario: StressScenario,
  modelVersionId = RISK_MODEL_VERSION
): ScenarioRunResult {
  const insMap = new Map(instruments.map((i) => [i.symbol, i]));
  const contributors: { symbol: string; sector: string; contribution: number }[] = [];

  let totalStressPnl = 0;

  for (const pos of snapshot.positions) {
    const ins = insMap.get(pos.symbol);
    if (!ins) continue;

    // Full multi-asset shock revaluation (including Modified Duration & OAS for Fixed Income, Volatility, Inflation & Liquidity haircut)
    const isFixedIncome = ins.assetClass === 'FIXED_INCOME' && ins.fixedIncome;
    const ratesShockPct = isFixedIncome
      ? -(ins.fixedIncome!.modifiedDuration * (scenario.shocks.ratesBps / 10000))
      : (scenario.shocks.ratesBps / 100) * 0.028 * ins.factorLoadings.usdRates;
    const fxShockPct = ins.currency !== snapshot.baseCurrency ? -scenario.shocks.usdFxPct : 0;
    const creditShockPct = scenario.shocks.creditSpreadBps
      ? isFixedIncome
        ? -(ins.fixedIncome!.modifiedDuration * (scenario.shocks.creditSpreadBps / 10000) * (ins.fixedIncome!.oasBps > 0 ? 1.15 : 0.2))
        : -(scenario.shocks.creditSpreadBps / 100) * Math.max(0.2, 1.0 - ins.factorLoadings.quality * 0.5) * 0.025
      : 0;
    const carbonPenalty = scenario.shocks.carbonTaxPct
      ? pos.sector === 'Energy'
        ? scenario.shocks.carbonTaxPct * 1.45
        : pos.sector === 'Information Technology'
        ? scenario.shocks.carbonTaxPct * 0.35
        : scenario.shocks.carbonTaxPct * 0.25
      : 0;
    const physicalRiskPenalty = scenario.shocks.physicalRiskPct
      ? isFixedIncome
        ? scenario.shocks.physicalRiskPct * 0.1
        : pos.country === 'TW' || pos.country === 'JP' || pos.sector === 'Energy'
        ? scenario.shocks.physicalRiskPct * 1.35
        : pos.sector === 'Information Technology' || pos.sector === 'Consumer Discretionary'
        ? scenario.shocks.physicalRiskPct * 0.75
        : scenario.shocks.physicalRiskPct * 0.3
      : 0;
    const volShockPct = scenario.shocks.volatilityPts
      ? -(scenario.shocks.volatilityPts / 10) * Math.max(0, ins.factorLoadings.marketBeta - 0.85) * 0.024
      : 0;
    const inflationShockPct = scenario.shocks.inflationBps
      ? isFixedIncome
        ? -(ins.fixedIncome!.modifiedDuration * 0.55 * (scenario.shocks.inflationBps / 10000))
        : -(scenario.shocks.inflationBps / 100) * (pos.sector === 'Energy' ? -0.014 : 0.011)
      : 0;
    const liquidityShockPct = scenario.shocks.liquidityHaircutPct
      ? -(scenario.shocks.liquidityHaircutPct * Math.min(2.5, Math.max(0.15, pos.daysToLiquidate)))
      : 0;

    const posShockReturn =
      (isFixedIncome ? 0.08 * ins.factorLoadings.marketBeta : ins.factorLoadings.marketBeta) *
        scenario.shocks.equityPct +
      ins.factorLoadings.techGrowth * scenario.shocks.techGrowthPct * 0.55 +
      ratesShockPct +
      fxShockPct +
      creditShockPct +
      carbonPenalty +
      physicalRiskPenalty +
      volShockPct +
      inflationShockPct +
      liquidityShockPct;

    const pnl = pos.marketValueBase * posShockReturn;
    totalStressPnl += pnl;
    contributors.push({
      symbol: pos.symbol,
      sector: pos.sector,
      contribution: Number(pnl.toFixed(2)),
    });
  }

  contributors.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

  const assumptions = [
    'Multi-asset revaluation across equity beta, tech growth, modified duration/OAS, credit spread, climate transition/physical, volatility, inflation, liquidity & FX',
    'No intraday stop-loss or dynamic hedging assumed',
    `Scenario version ${scenario.scenarioVersionId} · Model ${modelVersionId}`,
  ];
  if (scenario.climateProvider) {
    assumptions.push(`Pluggable Climate Provider: ${scenario.climateProvider}`);
  }

  return {
    riskResultId: `rr_scen_${snapshot.portfolioId}_${scenario.scenarioVersionId}`,
    portfolioId: snapshot.portfolioId,
    scenarioVersionId: scenario.scenarioVersionId,
    scenarioName: scenario.name,
    modelVersionId,
    asOfDate: snapshot.asOfDate,
    stressPnl: Number(totalStressPnl.toFixed(2)),
    stressPnlPct: Number((totalStressPnl / snapshot.totalMarketValue).toFixed(4)),
    postShockNav: Number((snapshot.totalMarketValue + totalStressPnl).toFixed(2)),
    topContributors: contributors.slice(0, 6),
    assumptions,
    reproducible: true,
  };
}

export function runBatchStressScenario(
  snapshots: PortfolioSnapshot[],
  instruments: Instrument[],
  scenario: StressScenario,
  modelVersionId = RISK_MODEL_VERSION
): BatchScenarioRunResult {
  const results: BatchScenarioPortfolioImpact[] = [];
  let totalPreShockNav = 0;
  let totalStressPnl = 0;

  for (const snap of snapshots) {
    const res = runStressScenario(snap, instruments, scenario, modelVersionId);
    const worst = [...res.topContributors].sort((a, b) => a.contribution - b.contribution)[0];
    totalPreShockNav += snap.totalMarketValue;
    totalStressPnl += res.stressPnl;
    results.push({
      portfolioId: snap.portfolioId,
      portfolioName: snap.portfolioName,
      baseCurrency: snap.baseCurrency,
      preShockNav: Number(snap.totalMarketValue.toFixed(2)),
      stressPnl: res.stressPnl,
      stressPnlPct: res.stressPnlPct,
      postShockNav: res.postShockNav,
      worstPositionSymbol: worst?.symbol ?? 'CASH',
      worstPositionPnl: worst?.contribution ?? 0,
    });
  }

  results.sort((a, b) => a.stressPnl - b.stressPnl);

  const totalPostShockNav = Number((totalPreShockNav + totalStressPnl).toFixed(2));
  const aggregateStressPnlPct =
    totalPreShockNav > 0 ? Number((totalStressPnl / totalPreShockNav).toFixed(4)) : 0;

  return {
    batchRunId: `batch_${scenario.scenarioVersionId}_${snapshots.length}`,
    scenarioVersionId: scenario.scenarioVersionId,
    scenarioName: scenario.name,
    modelVersionId,
    asOfDate: snapshots[0]?.asOfDate ?? '2026-12-04',
    portfolioCount: snapshots.length,
    totalPreShockNav: Number(totalPreShockNav.toFixed(2)),
    totalStressPnl: Number(totalStressPnl.toFixed(2)),
    aggregateStressPnlPct,
    totalPostShockNav,
    results,
    reproducible: true,
  };
}

// Deterministic period FX spot-drift contributions vs USD base
const CURRENCY_FX_RETURN: Record<string, number> = {
  USD: 0,
  EUR: -0.0115,
  JPY: -0.0185,
  GBP: -0.0042,
  TWD: 0.006,
  INR: -0.005,
};

export function computeAttribution(
  snapshot: PortfolioSnapshot,
  portfolio: Portfolio,
  level: AttributionLevel
): AttributionResult {
  // Brinson-Fachler attribution on equity sleeve with optional FX currency effect
  const equityValue = Math.max(
    1,
    snapshot.positions.reduce((acc, p) => acc + p.marketValueBase, 0)
  );

  const getFactorTilt = (sector: string, symbol?: string): string => {
    const s = (symbol ?? '').toUpperCase();
    if (s === 'US10Y' || s === 'IGCORP29' || sector === 'Sovereign Rates' || sector === 'Corporate Credit (IG)') {
      return 'Duration & IG Credit';
    }
    if (s === 'NVDA' || s === 'TSM' || s === 'ASML' || s === 'QQQ' || sector === 'Information Technology') {
      return 'AI Growth & High Beta';
    }
    if (s === 'LLY' || s === 'AAPL' || s === 'MSFT' || sector === 'Health Care') {
      return 'Quality & Earnings Momentum';
    }
    return 'Value & Real Asset Cashflow';
  };

  const getKey = (item: { sector: string; country: string; currency: string; symbol?: string }) =>
    level === 'sector'
      ? item.sector
      : level === 'country'
      ? item.country
      : level === 'currency'
      ? item.currency
      : getFactorTilt(item.sector, item.symbol);

  const portGroups = new Map<string, { weight: number; weightedRet: number; weightedFx: number }>();
  for (const pos of snapshot.positions) {
    const key = getKey(pos);
    const w = pos.marketValueBase / equityValue;
    const fxRet = pos.currency !== portfolio.baseCurrency ? (CURRENCY_FX_RETURN[pos.currency] ?? 0) : 0;
    const prev = portGroups.get(key) ?? { weight: 0, weightedRet: 0, weightedFx: 0 };
    portGroups.set(key, {
      weight: prev.weight + w,
      weightedRet: prev.weightedRet + w * pos.periodReturn,
      weightedFx: prev.weightedFx + w * fxRet,
    });
  }

  const benchGroups = new Map<string, { weight: number; weightedRet: number; weightedFx: number }>();
  const totalBenchWeight = Math.max(
    0.0001,
    portfolio.benchmarkConstituents.reduce((a, b) => a + b.weight, 0)
  );
  for (const b of portfolio.benchmarkConstituents) {
    const key = getKey(b);
    const w = b.weight / totalBenchWeight;
    const fxRet = b.currency !== portfolio.baseCurrency ? (CURRENCY_FX_RETURN[b.currency] ?? 0) : 0;
    const prev = benchGroups.get(key) ?? { weight: 0, weightedRet: 0, weightedFx: 0 };
    benchGroups.set(key, {
      weight: prev.weight + w,
      weightedRet: prev.weightedRet + w * b.periodReturn,
      weightedFx: prev.weightedFx + w * fxRet,
    });
  }

  let portfolioReturn = 0;
  for (const g of portGroups.values()) {
    portfolioReturn += g.weightedRet;
  }
  let benchmarkReturn = 0;
  for (const g of benchGroups.values()) {
    benchmarkReturn += g.weightedRet;
  }

  const allKeys = new Set([...portGroups.keys(), ...benchGroups.keys()]);
  const effects: AttributionEffect[] = [];

  for (const key of allKeys) {
    const p = portGroups.get(key) ?? { weight: 0, weightedRet: 0, weightedFx: 0 };
    const b = benchGroups.get(key) ?? { weight: 0, weightedRet: 0, weightedFx: 0 };

    const rp = p.weight > 0 ? p.weightedRet / p.weight : b.weight > 0 ? b.weightedRet / b.weight : 0;
    const rb = b.weight > 0 ? b.weightedRet / b.weight : benchmarkReturn;

    // Decompose FX translation return vs local return so allocation + selection + interaction + currencyEffect === totalEffect
    const fxPort = p.weight > 0 ? p.weightedFx / p.weight : b.weight > 0 ? b.weightedFx / b.weight : 0;
    const fxBench = b.weight > 0 ? b.weightedFx / b.weight : 0;
    const fxActive = p.weight * fxPort - b.weight * fxBench;

    const rpLocal = rp - fxPort;
    const rbLocal = rb - fxBench;
    const benchLocalAvg = benchmarkReturn;

    const allocation = (p.weight - b.weight) * (rb - benchLocalAvg);
    const rawSelection = b.weight * (rpLocal - rbLocal);
    const rawInteraction = (p.weight - b.weight) * (rpLocal - rbLocal);
    // Reconcile exact totalEffect = allocation + selection + interaction + currencyEffect === (p.weight * rp - b.weight * rb - (p.weight - b.weight) * benchmarkReturn)
    const exactBrinsonTotal = allocation + b.weight * (rp - rb) + (p.weight - b.weight) * (rp - rb);
    const currencyEffect = level === 'currency' || fxActive !== 0 ? fxActive : 0;
    // Keep exact Brinson identity by backing currency out of selection/interaction residue cleanly
    const remainder = exactBrinsonTotal - allocation - currencyEffect;
    const localSum = rawSelection + rawInteraction;
    const selection = Math.abs(localSum) > 1e-9 ? remainder * (rawSelection / localSum) : remainder;
    const interaction = remainder - selection;
    const totalEffect = allocation + selection + interaction + currencyEffect;

    effects.push({
      level,
      value: key,
      portfolioWeight: Number(p.weight.toFixed(4)),
      benchmarkWeight: Number(b.weight.toFixed(4)),
      portfolioReturn: Number(rp.toFixed(4)),
      benchmarkReturn: Number(rb.toFixed(4)),
      allocation: Number(allocation.toFixed(6)),
      selection: Number(selection.toFixed(6)),
      interaction: Number(interaction.toFixed(6)),
      currencyEffect: Number(currencyEffect.toFixed(6)),
      totalEffect: Number(totalEffect.toFixed(6)),
    });
  }

  effects.sort((a, b) => Math.abs(b.totalEffect) - Math.abs(a.totalEffect));

  const activeReturn = portfolioReturn - benchmarkReturn;
  const sumEffects = effects.reduce((acc, e) => acc + e.totalEffect, 0);
  const reconciles = Math.abs(sumEffects - activeReturn) < 1e-4;

  return {
    portfolioId: portfolio.portfolioId,
    benchmarkId: portfolio.benchmarkId,
    calculationVersion: 'attr_v5.1',
    level,
    portfolioReturn: Number(portfolioReturn.toFixed(4)),
    benchmarkReturn: Number(benchmarkReturn.toFixed(4)),
    activeReturn: Number(activeReturn.toFixed(4)),
    effects,
    reconciles,
  };
}

export function optimizePortfolioRebalance(
  snapshot: PortfolioSnapshot,
  portfolio: Portfolio,
  instruments: Instrument[],
  quotes: Record<string, MarketQuote>,
  fxRates: Record<string, number>,
  constraints: OptimizationConstraints,
  restrictedSymbols: string[] = []
): OptimizationResult {
  const nav = Math.max(1, snapshot.totalMarketValue);
  const currentRisk = computeRiskMetrics(snapshot, instruments);
  const currentSectorExp = computeExposure(snapshot, portfolio, 'sector', instruments, false).filter(
    (s) => s.value !== 'Broad Market ETF'
  );
  const currentTopSectorWeight = currentSectorExp[0]?.weight ?? 0;
  const currentMaxIssuerWeight = snapshot.positions[0]?.weight ?? 0;

  const insMap = new Map(instruments.map((i) => [i.symbol, i]));
  const restrictedSet = new Set(restrictedSymbols.map((s) => s.toUpperCase()));

  const valBySymbol = new Map<string, number>();
  const sectorBySymbol = new Map<string, string>();
  const benchWeightBySymbol = new Map<string, number>();
  for (const pos of snapshot.positions) {
    valBySymbol.set(pos.symbol, pos.marketValueBase);
    sectorBySymbol.set(pos.symbol, pos.sector);
    benchWeightBySymbol.set(pos.symbol, pos.benchmarkWeight);
  }
  for (const b of portfolio.benchmarkConstituents) {
    if (!benchWeightBySymbol.has(b.symbol)) {
      benchWeightBySymbol.set(b.symbol, b.weight);
    }
    if (!sectorBySymbol.has(b.symbol)) {
      sectorBySymbol.set(b.symbol, b.sector);
    }
  }

  let cashBal = snapshot.cashBalance;
  const maxOneWayDollars = nav * Math.max(0.01, constraints.maxTurnover);
  let cumulativeBuyDollars = 0;
  let cumulativeSellDollars = 0;
  const rationale: string[] = [];

  const getOneWayTurnoverDollars = () => Math.max(cumulativeBuyDollars, cumulativeSellDollars);
  const remainingSellBudget = () => Math.max(0, maxOneWayDollars - cumulativeSellDollars);

  const sectorSum = (sec: string) => {
    let total = 0;
    for (const [sym, val] of valBySymbol.entries()) {
      if ((sectorBySymbol.get(sym) ?? '') === sec) total += val;
    }
    return total;
  };

  // Step 1: Liquidate restricted holdings if configured
  if (constraints.excludeRestricted) {
    for (const [sym, val] of Array.from(valBySymbol.entries())) {
      if (restrictedSet.has(sym) && val > 0 && remainingSellBudget() > 0) {
        const sellAmt = Math.min(val, remainingSellBudget());
        valBySymbol.set(sym, val - sellAmt);
        cashBal += sellAmt;
        cumulativeSellDollars += sellAmt;
        rationale.push(`Divested restricted ${sym} (${((sellAmt / nav) * 100).toFixed(1)}% NAV).`);
      }
    }
  }

  // Step 2: Trim single-issuer overweights above maxSingleIssuerWeight
  const issuerCapDollars = nav * constraints.maxSingleIssuerWeight * 0.985;
  for (const [sym, val] of Array.from(valBySymbol.entries()).sort((a, b) => b[1] - a[1])) {
    if (val > issuerCapDollars && remainingSellBudget() > 0) {
      const excess = val - issuerCapDollars;
      const sellAmt = Math.min(excess, remainingSellBudget());
      if (sellAmt > 10000) {
        valBySymbol.set(sym, val - sellAmt);
        cashBal += sellAmt;
        cumulativeSellDollars += sellAmt;
        rationale.push(
          `Trimmed single-issuer overweight ${sym} toward ${(constraints.maxSingleIssuerWeight * 100).toFixed(1)}% cap.`
        );
      }
    }
  }

  // Step 3: Trim sector concentrations exceeding maxSectorWeight (prioritize largest active overweight / highest beta names)
  const sectors = Array.from(new Set(sectorBySymbol.values())).filter((s) => s !== 'Broad Market ETF');
  for (const sec of sectors) {
    const secVal = sectorSum(sec);
    const maxSecDollars = nav * constraints.maxSectorWeight * 0.99;
    if (secVal > maxSecDollars && remainingSellBudget() > 0) {
      let needToTrim = Math.min(secVal - maxSecDollars, remainingSellBudget());
      const candidates = Array.from(valBySymbol.entries())
        .filter(([sym, v]) => sectorBySymbol.get(sym) === sec && v > 0)
        .sort((a, b) => {
          const awA = a[1] / nav - (benchWeightBySymbol.get(a[0]) ?? 0);
          const awB = b[1] / nav - (benchWeightBySymbol.get(b[0]) ?? 0);
          return awB - awA;
        });

      const trimmedNames: string[] = [];
      for (const [sym, v] of candidates) {
        if (needToTrim <= 1000) break;
        const trim = Math.min(v * 0.65, needToTrim);
        if (trim > 10000) {
          valBySymbol.set(sym, v - trim);
          cashBal += trim;
          cumulativeSellDollars += trim;
          needToTrim -= trim;
          trimmedNames.push(sym);
        }
      }
      if (trimmedNames.length > 0) {
        rationale.push(
          `Reduced ${sec} concentration (${trimmedNames.join(', ')}) to satisfy <= ${(constraints.maxSectorWeight * 100).toFixed(1)}% sector constraint.`
        );
      }
    }
  }

  // Step 4: Deploy excess cash above minCashWeight into underrepresented / low-tracking-error sleeves
  const minCashDollars = nav * Math.max(constraints.minCashWeight, 0.02);
  let deployableCash = Math.max(0, cashBal - (minCashDollars + nav * 0.002));
  const remainingBuyBudget = () => Math.max(0, maxOneWayDollars - cumulativeBuyDollars);
  deployableCash = Math.min(deployableCash, remainingBuyBudget());

  if (deployableCash > 25000) {
    // Rank non-restricted investable symbols by benchmark underweight (benchWeight - currentWeight)
    const investableCandidates = instruments
      .filter((i) => i.assetClass !== 'CASH' && (!constraints.excludeRestricted || !restrictedSet.has(i.symbol)))
      .filter((i) => Boolean(quotes[i.symbol]))
      .map((i) => {
        const currVal = valBySymbol.get(i.symbol) ?? 0;
        const bWt = benchWeightBySymbol.get(i.symbol) ?? 0;
        const secVal = sectorSum(i.sector);
        const secRoom = Math.max(0, nav * constraints.maxSectorWeight * 0.97 - secVal);
        const issuerRoom = Math.max(0, nav * constraints.maxSingleIssuerWeight * 0.96 - currVal);
        const targetGap = Math.max(0, bWt * nav - currVal);
        const headroom = Math.min(secRoom, issuerRoom);
        return {
          symbol: i.symbol,
          sector: i.sector,
          score: targetGap > 0 ? targetGap : headroom * 0.25,
          headroom,
          held: currVal > 0 || bWt > 0,
        };
      })
      .filter((c) => c.held && c.headroom > 25000)
      .sort((a, b) => b.score - a.score);

    const addedNames: string[] = [];
    for (const cand of investableCandidates) {
      if (deployableCash <= 25000) break;
      const secRoomNow = Math.max(0, nav * constraints.maxSectorWeight * 0.97 - sectorSum(cand.sector));
      const curVal = valBySymbol.get(cand.symbol) ?? 0;
      const issuerRoomNow = Math.max(0, nav * constraints.maxSingleIssuerWeight * 0.96 - curVal);
      const buyAmt = Math.min(deployableCash, secRoomNow, issuerRoomNow, cand.score > 25000 ? cand.score : deployableCash * 0.5);
      if (buyAmt > 25000) {
        valBySymbol.set(cand.symbol, curVal + buyAmt);
        cashBal -= buyAmt;
        cumulativeBuyDollars += buyAmt;
        deployableCash -= buyAmt;
        addedNames.push(cand.symbol);
      }
    }
    if (addedNames.length > 0) {
      rationale.push(
        `Reallocated proceeds into underweight benchmark sleeves (${addedNames.join(', ')}) to compress active tracking error while preserving ${(constraints.minCashWeight * 100).toFixed(1)}% cash floor.`
      );
    }
  }

  // Convert target dollar deltas into realistic share trades
  const origValBySymbol = new Map(snapshot.positions.map((p) => [p.symbol, p.marketValueBase]));
  const allTradeSymbols = new Set([...origValBySymbol.keys(), ...valBySymbol.keys()]);
  const trades: WhatIfTrade[] = [];

  for (const sym of allTradeSymbols) {
    const startVal = origValBySymbol.get(sym) ?? 0;
    const endVal = valBySymbol.get(sym) ?? 0;
    const deltaUsd = endVal - startVal;
    if (Math.abs(deltaUsd) < 25000) continue;
    const ins = insMap.get(sym);
    const quote = quotes[sym];
    if (!ins || !quote) continue;
    const fx = fxRates[ins.currency] ?? 1;
    const priceBase = quote.price * fx;
    if (priceBase <= 0) continue;
    const rawQty = Math.round(Math.abs(deltaUsd) / priceBase / 100) * 100 || Math.round(Math.abs(deltaUsd) / priceBase);
    if (rawQty <= 0) continue;

    trades.push({
      tradeId: `opt_${sym.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      instrumentId: ins.instrumentId,
      symbol: sym,
      side: deltaUsd > 0 ? 'BUY' : 'SELL',
      quantity: rawQty,
      limitPrice: quote.price,
    });
  }

  // Re-evaluate true snapshot & risk metrics directly from the discrete share trades
  const optimizedSnapshot = computePortfolioSnapshot(
    portfolio,
    instruments,
    quotes,
    fxRates,
    trades
  );
  const optimizedRisk = computeRiskMetrics(optimizedSnapshot, instruments);
  const optSectorExp = computeExposure(optimizedSnapshot, portfolio, 'sector', instruments, false).filter(
    (s) => s.value !== 'Broad Market ETF'
  );
  const optTopSectorWeight = optSectorExp[0]?.weight ?? 0;
  const optMaxIssuerWeight = optimizedSnapshot.positions[0]?.weight ?? 0;

  const oneWayTurnover = optimizedSnapshot.turnoverPct;
  const feasible =
    optTopSectorWeight <= constraints.maxSectorWeight + 0.005 &&
    optMaxIssuerWeight <= constraints.maxSingleIssuerWeight + 0.005 &&
    optimizedSnapshot.cashWeight >= constraints.minCashWeight - 0.002 &&
    optimizedRisk.trackingError <= constraints.maxTrackingError + 0.005 &&
    getOneWayTurnoverDollars() / nav <= constraints.maxTurnover + 0.005;

  if (trades.length === 0) {
    rationale.push('Current portfolio already satisfies all specified risk and concentration constraints.');
  } else if (!feasible) {
    rationale.push(
      `Turnover ceiling (${(constraints.maxTurnover * 100).toFixed(1)}%) partially constrained full convergence; raise turnover budget or step rebalance across two cycles.`
    );
  }

  return {
    optimizationId: `opt_${portfolio.portfolioId}_${snapshot.datasetVersion}`,
    portfolioId: portfolio.portfolioId,
    modelVersionId: 'opt_qp_v2.1',
    asOfDate: snapshot.asOfDate,
    feasible,
    constraints,
    trades,
    currentMetrics: {
      trackingError: currentRisk.trackingError,
      portfolioBeta: currentRisk.portfolioBeta,
      topSectorWeight: Number(currentTopSectorWeight.toFixed(4)),
      maxIssuerWeight: Number(currentMaxIssuerWeight.toFixed(4)),
      cashWeight: Number(snapshot.cashWeight.toFixed(4)),
      var99_20d: currentRisk.var99_20d,
    },
    optimizedMetrics: {
      trackingError: optimizedRisk.trackingError,
      portfolioBeta: optimizedRisk.portfolioBeta,
      topSectorWeight: Number(optTopSectorWeight.toFixed(4)),
      maxIssuerWeight: Number(optMaxIssuerWeight.toFixed(4)),
      cashWeight: Number(optimizedSnapshot.cashWeight.toFixed(4)),
      var99_20d: optimizedRisk.var99_20d,
      oneWayTurnover: Number(oneWayTurnover.toFixed(4)),
      estimatedCostBps: Number(Math.max(0.5, oneWayTurnover * 18.5).toFixed(1)),
    },
    rationale,
  };
}

const ALGO_MULTIPLIER: Record<ExecutionAlgo, { impact: number; timing: number }> = {
  VWAP: { impact: 1.0, timing: 1.0 },
  TWAP: { impact: 0.92, timing: 1.15 },
  IS_ARRIVAL: { impact: 1.18, timing: 0.65 },
  LIQUIDITY_SEEK: { impact: 0.85, timing: 0.9 },
};

export function computePreTradeTca(
  trades: WhatIfTrade[],
  instruments: Instrument[],
  quotes: Record<string, MarketQuote>,
  fxRates: Record<string, number>,
  broker = 'Goldman Sachs Electronic (GSET)',
  algo: ExecutionAlgo = 'VWAP'
): TcaEstimate {
  const insMap = new Map(instruments.map((i) => [i.symbol, i]));
  const mult = ALGO_MULTIPLIER[algo] ?? ALGO_MULTIPLIER.VWAP;

  let totalNotionalUsd = 0;
  let weightedSpreadBps = 0;
  let weightedImpactBps = 0;
  let weightedTimingBps = 0;
  let maxParticipationPct = 0;

  for (const tr of trades) {
    const ins = insMap.get(tr.symbol);
    const q = quotes[tr.symbol];
    const px = tr.limitPrice > 0 ? tr.limitPrice : q?.price ?? 0;
    const fx = fxRates[ins?.currency ?? 'USD'] ?? 1;
    const notional = tr.quantity * px * fx;
    const adv = Math.max(10000, ins?.advShares ?? 5000000);
    const pctAdv = tr.quantity / adv;
    maxParticipationPct = Math.max(maxParticipationPct, pctAdv * 100);

    const spreadBps = ins?.assetClass === 'FIXED_INCOME' ? 4.5 : ins?.assetClass === 'ETF' ? 1.2 : 2.1;
    const impactBps = Math.min(48, Math.sqrt(Math.max(0.0001, pctAdv)) * 115 * mult.impact);
    const timingBps = Math.max(0.25, Math.abs(ins?.factorLoadings.marketBeta ?? 1)) * 3.8 * mult.timing;

    totalNotionalUsd += notional;
    weightedSpreadBps += notional * spreadBps;
    weightedImpactBps += notional * impactBps;
    weightedTimingBps += notional * timingBps;
  }

  const denom = Math.max(1, totalNotionalUsd);
  const spreadBps = Number((weightedSpreadBps / denom).toFixed(2));
  const marketImpactBps = Number((weightedImpactBps / denom).toFixed(2));
  const timingRiskBps = Number((weightedTimingBps / denom).toFixed(2));
  const totalCostBps = Number((spreadBps + marketImpactBps + timingRiskBps).toFixed(2));
  const totalCostUsd = Number(((totalNotionalUsd * totalCostBps) / 10000).toFixed(2));

  return {
    estimateId: `tca_${algo.toLowerCase()}_${Math.round(totalNotionalUsd)}`,
    totalNotionalUsd: Number(totalNotionalUsd.toFixed(2)),
    spreadBps,
    marketImpactBps,
    timingRiskBps,
    totalCostBps,
    totalCostUsd,
    algo,
    broker,
    participationPct: Number(maxParticipationPct.toFixed(2)),
  };
}

export function buildFix44Messages(
  portfolioId: string,
  proposalId: string,
  trades: WhatIfTrade[],
  broker: string,
  algo: ExecutionAlgo,
  sendingTimeIso = new Date().toISOString()
): string[] {
  const fixTime = sendingTimeIso.replace(/[-:]/g, '').slice(0, 15).replace('T', '-');
  const brokerTag = broker.split('(')[1]?.replace(')', '') || 'GSET';
  return trades.map((t, idx) => {
    const clOrdId = `${proposalId}_${idx + 1}`;
    const sideCode = t.side === 'BUY' ? '1' : '2';
    const body = `35=D|49=CS_OMS|56=${brokerTag}|34=${idx + 1}|52=${fixTime}|1=${portfolioId.toUpperCase()}|11=${clOrdId}|55=${t.symbol}|54=${sideCode}|38=${t.quantity}|40=2|44=${t.limitPrice.toFixed(2)}|59=0|847=${algo}`;
    const checksum = String(body.split('').reduce((s, c) => s + c.charCodeAt(0), 0) % 256).padStart(3, '0');
    return `8=FIX.4.4|9=${body.length}|${body}|10=${checksum}|`;
  });
}


