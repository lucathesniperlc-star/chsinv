import { computeExposure } from './portfolioEngine';
import {
  ApprovalCategory,
  ApprovalItem,
  BreachEvent,
  ComplianceCheckResult,
  ComplianceRule,
  Portfolio,
  PortfolioSnapshot,
  RebalanceProposal,
  RebalanceWorkflowState,
  Role,
  WhatIfTrade,
} from './types';

export function evaluateCompliance(
  snapshot: PortfolioSnapshot,
  portfolio: Portfolio,
  rules: ComplianceRule[],
  proposedTrades: WhatIfTrade[] = []
): ComplianceCheckResult[] {
  const evaluatedAt = new Date().toISOString();
  const sectorExposures = computeExposure(snapshot, portfolio, 'sector');

  return rules.map((rule, idx) => {
    let status: ComplianceCheckResult['status'] = 'PASS';
    let measuredValue = 0;
    let offendingEntity = 'Portfolio';

    if (rule.metric === 'SECTOR_WEIGHT_MAX') {
      const equitySectorExposures = sectorExposures.filter(
        (s) => s.value !== 'Broad Market ETF'
      );
      const topSector = equitySectorExposures[0];
      measuredValue = topSector ? topSector.weight : 0;
      offendingEntity = topSector ? topSector.value : 'None';
      if (measuredValue > rule.threshold) {
        status = rule.severity;
      }
    } else if (rule.metric === 'SINGLE_ISSUER_MAX') {
      const topPos = snapshot.positions[0];
      measuredValue = topPos ? topPos.weight : 0;
      offendingEntity = topPos ? topPos.symbol : 'None';
      if (measuredValue > rule.threshold) {
        status = rule.severity;
      }
    } else if (rule.metric === 'MIN_CASH_BUFFER') {
      measuredValue = snapshot.cashWeight;
      offendingEntity = 'Cash Sleeve';
      if (measuredValue < rule.threshold) {
        status = rule.severity;
      }
    } else if (rule.metric === 'RESTRICTED_LIST') {
      const restrictedSet = new Set(rule.restrictedSymbols ?? []);
      const buyRestricted = proposedTrades.find(
        (t) => t.side === 'BUY' && restrictedSet.has(t.symbol.toUpperCase())
      );
      const heldRestricted = snapshot.positions.find((p) =>
        restrictedSet.has(p.symbol.toUpperCase())
      );
      if (buyRestricted) {
        measuredValue = 1;
        offendingEntity = buyRestricted.symbol;
        status = rule.severity;
      } else if (heldRestricted) {
        measuredValue = 1;
        offendingEntity = heldRestricted.symbol;
        status = rule.severity;
      }
    }

    return {
      complianceResultId: `cr_${snapshot.portfolioId}_${rule.ruleCode}_${idx + 1}`,
      ruleCode: rule.ruleCode,
      ruleName: rule.name,
      ruleVersionId: rule.ruleVersionId,
      severity: rule.severity,
      status,
      measuredValue: Number(measuredValue.toFixed(4)),
      thresholdValue: rule.threshold,
      offendingEntity,
      evidence: {
        inputSnapshot: snapshot.datasetVersion,
        evaluatedAt,
        ruleVersion: rule.ruleVersionId,
      },
    };
  });
}

export type RebalanceWorkflowAction =
  | { type: 'RUN_COMPLIANCE'; results: ComplianceCheckResult[]; revisedTrades?: WhatIfTrade[] }
  | { type: 'REQUEST_EXCEPTION'; rationale: string }
  | { type: 'APPROVE_EXCEPTION'; rationale: string }
  | { type: 'REJECT_EXCEPTION'; rationale: string }
  | { type: 'APPROVE_PM' }
  | { type: 'EXPORT_OMS'; omsExportId: string };

export function transitionRebalanceProposal(
  proposal: RebalanceProposal,
  action: RebalanceWorkflowAction,
  actorName: string,
  actorRole: Role
): RebalanceProposal {
  const now = new Date().toISOString();
  const prevState = proposal.state;

  const appendHistory = (
    nextState: RebalanceWorkflowState,
    note: string,
    overrides: Partial<RebalanceProposal> = {}
  ): RebalanceProposal => ({
    ...proposal,
    ...overrides,
    state: nextState,
    history: [
      ...proposal.history,
      {
        from: prevState,
        to: nextState,
        actor: `${actorName} (${actorRole})`,
        timestamp: now,
        note,
      },
    ],
  });

  switch (action.type) {
    case 'RUN_COMPLIANCE': {
      const hasBlock = action.results.some((r) => r.status === 'BLOCK');
      const nextState: RebalanceWorkflowState = hasBlock
        ? 'Blocked'
        : 'ReadyForApproval';
      return appendHistory(
        nextState,
        hasBlock
          ? 'Pre-trade compliance returned BLOCK. Exception required before approval.'
          : 'Pre-trade compliance passed with no blocking breaches.',
        {
          complianceResults: action.results,
          ...(action.revisedTrades ? { trades: action.revisedTrades } : {}),
        }
      );
    }

    case 'REQUEST_EXCEPTION': {
      if (prevState !== 'Blocked') {
        throw new Error('Can only request exception when proposal is Blocked.');
      }
      if (!action.rationale.trim()) {
        throw new Error('Exception rationale is mandatory.');
      }
      return appendHistory('ExceptionRequested', action.rationale.trim(), {
        exceptionRationale: action.rationale.trim(),
      });
    }

    case 'APPROVE_EXCEPTION': {
      if (
        actorRole !== 'compliance_officer' &&
        actorRole !== 'administrator'
      ) {
        throw new Error('Only Compliance Officer or Administrator can approve exceptions.');
      }
      if (prevState !== 'ExceptionRequested' && prevState !== 'Blocked') {
        throw new Error('Proposal is not awaiting exception approval.');
      }
      return appendHistory('ReadyForApproval', `Exception approved: ${action.rationale}`, {
        complianceApprover: actorName,
      });
    }

    case 'REJECT_EXCEPTION': {
      if (
        actorRole !== 'compliance_officer' &&
        actorRole !== 'administrator'
      ) {
        throw new Error('Only Compliance Officer or Administrator can reject exceptions.');
      }
      return appendHistory('Draft', `Exception rejected: ${action.rationale}`);
    }

    case 'APPROVE_PM': {
      if (
        actorRole !== 'portfolio_manager' &&
        actorRole !== 'administrator'
      ) {
        throw new Error('Only Portfolio Manager or Administrator can approve rebalance.');
      }
      if (prevState !== 'ReadyForApproval') {
        throw new Error('Cannot approve rebalance until compliance passes or exception is approved.');
      }
      return appendHistory('ApprovedByPM', 'Portfolio Manager signed off on trade intent.', {
        pmApprover: actorName,
      });
    }

    case 'EXPORT_OMS': {
      if (prevState !== 'ApprovedByPM') {
        throw new Error('Trade intent cannot be exported to OMS without PM approval.');
      }
      return appendHistory('ExportedToOMS', `Exported trade intent batch ${action.omsExportId} to OMS.`, {
        omsExportId: action.omsExportId,
      });
    }
  }
}

export function publishRuleVersion(
  existingRule: ComplianceRule,
  updates: {
    threshold?: number;
    severity?: ComplianceRule['severity'];
    description?: string;
  },
  effectiveFrom: string
): ComplianceRule {
  const nextVersion = existingRule.version + 1;
  const numericBase = parseInt(existingRule.ruleVersionId.replace(/\D/g, ''), 10) || existingRule.version * 10;
  return {
    ...existingRule,
    threshold:
      typeof updates.threshold === 'number' && Number.isFinite(updates.threshold)
        ? updates.threshold
        : existingRule.threshold,
    severity: updates.severity ?? existingRule.severity,
    description: updates.description?.trim() ? updates.description.trim() : existingRule.description,
    version: nextVersion,
    ruleVersionId: `crv_${numericBase + 1}`,
    effectiveFrom,
  };
}

export function buildComplianceEvidencePack(params: {
  rule: ComplianceRule | undefined;
  portfolioName: string;
  datasetVersion: string;
  policyVersion: string;
  targetType: 'BREACH' | 'APPROVAL';
  targetId: string;
  measuredValue?: number;
  thresholdValue?: number;
  offendingEntity?: string;
  status: string;
  actor?: string;
  rationale?: string;
  timestamp: string;
}): {
  evidencePackId: string;
  targetType: 'BREACH' | 'APPROVAL';
  targetId: string;
  policyVersion: string;
  portfolioName: string;
  datasetVersion: string;
  ruleCode: string;
  ruleVersionId: string;
  ruleDescription: string;
  measuredValue?: number;
  thresholdValue?: number;
  offendingEntity?: string;
  status: string;
  reviewerOrOwner: string;
  rationale: string;
  recordedAt: string;
} {
  return {
    evidencePackId: `evp_${params.targetId}`,
    targetType: params.targetType,
    targetId: params.targetId,
    policyVersion: params.policyVersion,
    portfolioName: params.portfolioName,
    datasetVersion: params.datasetVersion,
    ruleCode: params.rule?.ruleCode ?? 'GOVERNED_EXCEPTION',
    ruleVersionId: params.rule?.ruleVersionId ?? 'crv_policy',
    ruleDescription: params.rule?.description ?? 'Mandatory human-in-the-loop governance sign-off record.',
    measuredValue: params.measuredValue,
    thresholdValue: params.thresholdValue,
    offendingEntity: params.offendingEntity,
    status: params.status,
    reviewerOrOwner: params.actor ?? 'Pending Reviewer',
    rationale: params.rationale ?? 'Awaiting review rationale.',
    recordedAt: params.timestamp,
  };
}

export function runComplianceSweep(params: {
  portfolios: Portfolio[];
  snapshotsById: Record<string, PortfolioSnapshot>;
  rules: ComplianceRule[];
  existingBreaches: BreachEvent[];
  nowIso?: string;
}): {
  newBreaches: BreachEvent[];
  allBreaches: BreachEvent[];
  checkedPortfolios: number;
  breachFindingsCount: number;
} {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const dueDt = new Date(Date.parse(nowIso) + 48 * 3600 * 1000).toISOString().slice(0, 10);
  const newBreaches: BreachEvent[] = [];

  for (const portfolio of params.portfolios) {
    const snap = params.snapshotsById[portfolio.portfolioId];
    if (!snap) continue;
    const checks = evaluateCompliance(snap, portfolio, params.rules, []);
    for (const check of checks) {
      if (check.status === 'PASS') continue;
      const alreadyTracked = [...params.existingBreaches, ...newBreaches].some(
        (b) =>
          b.portfolioId === portfolio.portfolioId &&
          b.ruleCode === check.ruleCode &&
          b.offendingEntity === check.offendingEntity &&
          (b.status === 'OPEN' || b.status === 'EXCEPTION_APPROVED')
      );
      if (alreadyTracked) continue;

      const owner =
        portfolio.region === 'APAC'
          ? 'Arjun Mehta'
          : portfolio.classification === 'RESTRICTED'
          ? 'Daniel Brooks'
          : 'Priya Nair';

      newBreaches.push({
        breachId: `br_${Date.now().toString().slice(-4)}_${newBreaches.length + 1}`,
        portfolioId: portfolio.portfolioId,
        ruleCode: check.ruleCode,
        ruleVersionId: check.ruleVersionId,
        severity: check.status === 'BLOCK' ? 'CRITICAL' : 'HIGH',
        status: 'OPEN',
        measuredValue: check.measuredValue,
        thresholdValue: check.thresholdValue,
        offendingEntity: check.offendingEntity,
        owner,
        dueDate: dueDt,
        detectedAt: nowIso,
      });
    }
  }

  return {
    newBreaches,
    allBreaches: [...newBreaches, ...params.existingBreaches],
    checkedPortfolios: params.portfolios.length,
    breachFindingsCount: newBreaches.length,
  };
}

export function resolveBreachEvent(
  breach: BreachEvent,
  rationale: string,
  approverName: string,
  approverRole: Role
): BreachEvent {
  if (
    approverRole !== 'compliance_officer' &&
    approverRole !== 'administrator' &&
    approverRole !== 'portfolio_manager'
  ) {
    throw new Error('Only Compliance Officer, Portfolio Manager, or Administrator can resolve breaches.');
  }
  if (!rationale.trim()) {
    throw new Error('Remediation rationale is mandatory to resolve a compliance breach.');
  }
  if (breach.status === 'RESOLVED') {
    throw new Error(`Breach ${breach.breachId} is already RESOLVED.`);
  }
  return {
    ...breach,
    status: 'RESOLVED',
    rationale: rationale.trim(),
    approver: `${approverName} (${approverRole})`,
  };
}

export function createApprovalRequest(params: {
  approvalId: string;
  category: ApprovalCategory;
  title: string;
  requestedBy: string;
  portfolioId: string;
  payloadSummary: string;
  impact?: 'HIGH' | 'MEDIUM';
  metadata?: ApprovalItem['metadata'];
  nowIso?: string;
}): ApprovalItem {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const dueIso = new Date(Date.parse(nowIso) + 24 * 3600 * 1000).toISOString();

  const requiredApprovers: Role[] =
    params.category === 'AI_TRADE_INTENT'
      ? ['portfolio_manager', 'administrator']
      : params.category === 'COMPLIANCE_EXCEPTION'
      ? ['compliance_officer', 'administrator']
      : params.category === 'DATA_OVERRIDE'
      ? ['operations_user', 'compliance_officer', 'administrator']
      : params.category === 'MODEL_CHANGE'
      ? ['risk_analyst', 'compliance_officer', 'administrator']
      : ['compliance_officer', 'administrator'];

  return {
    approvalId: params.approvalId,
    category: params.category,
    title: params.title.trim(),
    requestedBy: params.requestedBy,
    requestedAt: nowIso,
    portfolioId: params.portfolioId,
    impact: params.impact ?? (params.category === 'MODEL_CHANGE' || params.category === 'SENSITIVE_EXPORT' ? 'HIGH' : 'MEDIUM'),
    status: 'PENDING',
    requiredApprovers,
    payloadSummary: params.payloadSummary.trim(),
    metadata: params.metadata,
    slaDueAt: dueIso,
  };
}


