import { evaluatePortfolioAccess } from './policyEngine';
import {
  Portfolio,
  PrivateCashflowEvent,
  PrivateCreditDeal,
  PrivateFund,
  UserPersona,
} from './types';

export interface PrivateMarketsPortfolioSummary {
  fundCount: number;
  totalCommitmentUsd: number;
  totalPaidInUsd: number;
  totalUnfundedUsd: number;
  totalNavUsd: number;
  totalDistributedUsd: number;
  weightedTvpi: number;
  weightedDpi: number;
  weightedNetIrrPct: number;
  lookThroughCompanyCount: number;
}

export function filterEntitledPrivateFunds(
  persona: UserPersona,
  funds: PrivateFund[],
  portfolios: Portfolio[],
  nowIso = new Date().toISOString()
): PrivateFund[] {
  const pfMap = new Map(portfolios.map((p) => [p.portfolioId, p]));
  return funds.filter((fund) => {
    const linkedPf = pfMap.get(fund.linkedPortfolioId);
    if (!linkedPf) return persona.attributes.clearance === 'RESTRICTED';
    return evaluatePortfolioAccess(persona, linkedPf, 'READ', nowIso).decision === 'ALLOW';
  });
}

export function computePrivateMarketsSummary(funds: PrivateFund[]): PrivateMarketsPortfolioSummary {
  const totalCommitmentUsd = funds.reduce((s, f) => s + f.commitmentUsd, 0);
  const totalPaidInUsd = funds.reduce((s, f) => s + f.paidInUsd, 0);
  const totalUnfundedUsd = funds.reduce((s, f) => s + f.unfundedUsd, 0);
  const totalNavUsd = funds.reduce((s, f) => s + f.navUsd, 0);
  const totalDistributedUsd = funds.reduce((s, f) => s + f.distributedUsd, 0);
  const weightedTvpi =
    totalPaidInUsd > 0 ? Number(((totalNavUsd + totalDistributedUsd) / totalPaidInUsd).toFixed(2)) : 0;
  const weightedDpi =
    totalPaidInUsd > 0 ? Number((totalDistributedUsd / totalPaidInUsd).toFixed(2)) : 0;
  const weightedNetIrrPct =
    totalNavUsd > 0
      ? Number(
          (
            funds.reduce((s, f) => s + f.netIrrPct * f.navUsd, 0) / Math.max(1, totalNavUsd)
          ).toFixed(2)
        )
      : 0;
  const lookThroughCompanyCount = funds.reduce(
    (s, f) => s + f.lookThroughCompanies.length,
    0
  );

  return {
    fundCount: funds.length,
    totalCommitmentUsd,
    totalPaidInUsd,
    totalUnfundedUsd,
    totalNavUsd,
    totalDistributedUsd,
    weightedTvpi,
    weightedDpi,
    weightedNetIrrPct,
    lookThroughCompanyCount,
  };
}

export function applyPrivateCashflow(
  fund: PrivateFund,
  input: {
    eventId: string;
    eventType: PrivateCashflowEvent['eventType'];
    amountUsd: number;
    eventDate: string;
    note: string;
    recordedBy: string;
  }
): { updatedFund: PrivateFund; cashflow: PrivateCashflowEvent } {
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    throw new Error('Cashflow or valuation amount must be a positive USD figure.');
  }

  let nextPaidIn = fund.paidInUsd;
  let nextUnfunded = fund.unfundedUsd;
  let nextNav = fund.navUsd;
  let nextDistributed = fund.distributedUsd;
  let nextValDate = fund.lastValuationDate;

  if (input.eventType === 'CAPITAL_CALL') {
    if (input.amountUsd > fund.unfundedUsd) {
      throw new Error(
        `Capital call ($${input.amountUsd.toLocaleString()}) exceeds unfunded commitment ($${fund.unfundedUsd.toLocaleString()}).`
      );
    }
    nextPaidIn += input.amountUsd;
    nextUnfunded -= input.amountUsd;
    nextNav += input.amountUsd;
  } else if (input.eventType === 'DISTRIBUTION') {
    if (input.amountUsd > fund.navUsd) {
      throw new Error(
        `Distribution ($${input.amountUsd.toLocaleString()}) exceeds current fund NAV ($${fund.navUsd.toLocaleString()}).`
      );
    }
    nextDistributed += input.amountUsd;
    nextNav -= input.amountUsd;
  } else {
    // VALUATION_MARK: treats amountUsd as the new authoritative NAV mark
    nextNav = input.amountUsd;
    nextValDate = input.eventDate;
  }

  const nextTvpi = nextPaidIn > 0 ? Number(((nextNav + nextDistributed) / nextPaidIn).toFixed(2)) : fund.tvpi;
  const nextDpi = nextPaidIn > 0 ? Number((nextDistributed / nextPaidIn).toFixed(2)) : fund.dpi;

  const updatedFund: PrivateFund = {
    ...fund,
    paidInUsd: Number(nextPaidIn.toFixed(2)),
    unfundedUsd: Number(nextUnfunded.toFixed(2)),
    navUsd: Number(nextNav.toFixed(2)),
    distributedUsd: Number(nextDistributed.toFixed(2)),
    tvpi: nextTvpi,
    dpi: nextDpi,
    lastValuationDate: nextValDate,
  };

  const cashflow: PrivateCashflowEvent = {
    eventId: input.eventId,
    fundId: fund.fundId,
    fundName: fund.name,
    eventType: input.eventType,
    amountUsd: Number(input.amountUsd.toFixed(2)),
    eventDate: input.eventDate,
    settlementStatus: 'SETTLED',
    note: input.note,
    recordedBy: input.recordedBy,
  };

  return { updatedFund, cashflow };
}

export function buildPrivateCreditDeal(input: {
  dealId: string;
  borrower: string;
  sector: string;
  sponsor: string;
  facilityType: PrivateCreditDeal['facilityType'];
  principalUsd: number;
  spreadBps: number;
  leverageX: number;
  interestCoverageX: number;
  covenantHeadroomPct: number;
  underwriter: string;
  memoSummary: string;
  createdAt: string;
}): PrivateCreditDeal {
  if (!input.borrower.trim() || !input.memoSummary.trim()) {
    throw new Error('Borrower name and credit underwriting memo summary are required.');
  }
  const internalRating: PrivateCreditDeal['internalRating'] =
    input.leverageX <= 4.0 && input.interestCoverageX >= 2.8
      ? 'BB'
      : input.leverageX <= 5.0 && input.interestCoverageX >= 2.2
      ? 'BB-'
      : input.leverageX <= 5.8
      ? 'B+'
      : 'B';

  return {
    dealId: input.dealId,
    borrower: input.borrower.trim(),
    sector: input.sector.trim() || 'Business Services',
    sponsor: input.sponsor.trim() || 'Institutional Sponsor',
    facilityType: input.facilityType,
    principalUsd: Number(input.principalUsd),
    spreadBps: Number(input.spreadBps),
    baseRate: 'SOFR',
    floorPct: 1.0,
    maturityDate: '2031-12-15',
    leverageX: Number(input.leverageX),
    interestCoverageX: Number(input.interestCoverageX),
    covenantHeadroomPct: Number(input.covenantHeadroomPct),
    internalRating,
    underwriter: input.underwriter,
    status: 'UNDERWRITING',
    memoSummary: input.memoSummary.trim(),
    createdAt: input.createdAt,
  };
}
