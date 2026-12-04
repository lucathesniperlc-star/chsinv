import { POLICY_VERSION } from './seedData';
import {
  AuthDecision,
  Classification,
  Instrument,
  MacroSeries,
  Portfolio,
  ResearchArtifact,
  ResearchDocument,
  UserPersona,
} from './types';

const CLEARANCE_RANK: Record<Classification, number> = {
  INTERNAL: 1,
  CONFIDENTIAL: 2,
  RESTRICTED: 3,
};

export function evaluatePortfolioAccess(
  persona: UserPersona,
  portfolio: Portfolio,
  action: 'READ' | 'TRADE_INTENT' | 'EXPORT' | 'APPROVE_EXCEPTION',
  nowIso = new Date().toISOString()
): AuthDecision {
  const evaluatedAt = nowIso;
  const nowMs = new Date(nowIso).getTime();
  const activeElevatedGrant = persona.attributes.elevatedAccessGrants?.find(
    (g) => g.portfolioId === portfolio.portfolioId && new Date(g.expiresAt).getTime() > nowMs
  );

  // Check portfolio entitlement list or active time-bound elevated grant
  if (!persona.attributes.entitledPortfolios.includes(portfolio.portfolioId) && !activeElevatedGrant) {
    return {
      decision: 'DENY',
      reason: `User ${persona.name} (${persona.roles.join(', ')}) lacks portfolio entitlement for ${portfolio.portfolioId} (${portfolio.name}).`,
      policyVersion: POLICY_VERSION,
      obligations: ['AUDIT_DENY'],
      evaluatedAt,
    };
  }

  // Check clearance vs portfolio classification (bypassed only by active time-bound elevated grant)
  if (
    !activeElevatedGrant &&
    CLEARANCE_RANK[persona.attributes.clearance] <
      CLEARANCE_RANK[portfolio.classification]
  ) {
    return {
      decision: 'DENY',
      reason: `Clearance ${persona.attributes.clearance} insufficient for ${portfolio.classification} portfolio ${portfolio.portfolioId}.`,
      policyVersion: POLICY_VERSION,
      obligations: ['AUDIT_DENY'],
      evaluatedAt,
    };
  }

  // Action-specific RBAC/ABAC gates
  if (action === 'EXPORT' && !persona.attributes.canExport) {
    return {
      decision: 'DENY',
      reason: `Role ${persona.roles.join(', ')} does not permit external or internal report export.`,
      policyVersion: POLICY_VERSION,
      obligations: ['AUDIT_DENY'],
      evaluatedAt,
    };
  }

  if (action === 'APPROVE_EXCEPTION' && !persona.attributes.canApproveExceptions) {
    return {
      decision: 'DENY',
      reason: `Only authorized Compliance Officers or Administrators may approve limit exceptions.`,
      policyVersion: POLICY_VERSION,
      obligations: ['AUDIT_DENY'],
      evaluatedAt,
    };
  }

  if (
    action === 'TRADE_INTENT' &&
    !persona.roles.includes('portfolio_manager') &&
    !persona.roles.includes('administrator')
  ) {
    return {
      decision: 'DENY',
      reason: `Role ${persona.roles.join(', ')} is read-only for trade intent creation.`,
      policyVersion: POLICY_VERSION,
      obligations: ['AUDIT_DENY'],
      evaluatedAt,
    };
  }

  return {
    decision: 'ALLOW',
    reason: `Entitled via ${persona.roles.join(', ')} and ${persona.attributes.region} / ${persona.attributes.clearance} policy.`,
    policyVersion: POLICY_VERSION,
    obligations: ['AUDIT_ACCESS', 'WATERMARK_EXPORT'],
    evaluatedAt,
  };
}

export function filterPermittedDocuments(
  persona: UserPersona,
  documents: ResearchDocument[],
  forAiRetrieval = false
): ResearchDocument[] {
  return documents.filter((doc) => {
    const clearanceOk =
      CLEARANCE_RANK[persona.attributes.clearance] >=
      CLEARANCE_RANK[doc.classification];
    if (!clearanceOk) return false;
    if (forAiRetrieval && !doc.aiRetrievable) return false;
    return true;
  });
}

export function normalizeTickerSymbol(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  // Normalize common variants like BRK-B or BRK B to BRK.B
  if (cleaned === 'BRK-B' || cleaned === 'BRK B' || cleaned === 'BRKB') {
    return 'BRK.B';
  }
  if (cleaned === 'BRK-A' || cleaned === 'BRK A') {
    return 'BRK.A';
  }
  return cleaned;
}

export function resolveSecurityQuery(
  query: string,
  instruments: Instrument[]
): Instrument[] {
  const q = query.trim();
  if (!q) return instruments;
  const normalized = normalizeTickerSymbol(q);
  const lower = q.toLowerCase();

  return instruments.filter((ins) => {
    if (ins.symbol.toUpperCase() === normalized) return true;
    if (ins.symbol.toLowerCase().includes(lower)) return true;
    if (ins.name.toLowerCase().includes(lower)) return true;
    if (ins.sector.toLowerCase().includes(lower)) return true;
    return ins.identifiers.some(
      (id) =>
        id.value.toUpperCase() === normalized ||
        id.value.toLowerCase().includes(lower)
    );
  });
}

export interface GlobalSearchHit {
  id: string;
  entityType: 'SECURITY' | 'MACRO' | 'DOCUMENT' | 'ARTIFACT' | 'PRIVATE_FUND';
  title: string;
  subtitle: string;
  badge: string;
  symbol?: string;
}

export function globalWorkspaceSearch(
  query: string,
  actor: UserPersona,
  catalog: {
    instruments: Instrument[];
    macroSeries: MacroSeries[];
    documents: ResearchDocument[];
    artifacts: ResearchArtifact[];
    privateFunds?: import('./types').PrivateFund[];
  }
): GlobalSearchHit[] {
  const q = query.trim();
  if (!q) return [];
  const lower = q.toLowerCase();

  const secHits: GlobalSearchHit[] = resolveSecurityQuery(q, catalog.instruments)
    .slice(0, 4)
    .map((ins) => ({
      id: ins.instrumentId,
      entityType: 'SECURITY',
      title: `${ins.symbol} · ${ins.name}`,
      subtitle: `${ins.sector} · ${ins.identifiers.map((i) => `${i.type}:${i.value}`).slice(0, 2).join(' ')}`,
      badge: ins.assetClass,
      symbol: ins.symbol,
    }));

  const macroHits: GlobalSearchHit[] = catalog.macroSeries
    .filter(
      (m) =>
        m.indicator.toLowerCase().includes(lower) ||
        m.country.toLowerCase().includes(lower) ||
        m.seriesId.toLowerCase().includes(lower)
    )
    .slice(0, 3)
    .map((m) => ({
      id: m.seriesId,
      entityType: 'MACRO',
      title: m.indicator,
      subtitle: `${m.country} · Latest ${m.latestValue}${m.unit} (${m.asOf})`,
      badge: 'MACRO',
    }));

  const docHits: GlobalSearchHit[] = filterPermittedDocuments(actor, catalog.documents, false)
    .filter(
      (d) =>
        d.title.toLowerCase().includes(lower) ||
        (d.symbol && d.symbol.toLowerCase().includes(lower)) ||
        d.docType.toLowerCase().includes(lower) ||
        d.chunks.some((c) => c.text.toLowerCase().includes(lower))
    )
    .slice(0, 3)
    .map((d) => ({
      id: d.documentId,
      entityType: 'DOCUMENT',
      title: d.title,
      subtitle: `${d.docType} · ${d.classification} · ${d.publishedAt}`,
      badge: 'FILING/DOC',
      symbol: d.symbol,
    }));

  const artHits: GlobalSearchHit[] = catalog.artifacts
    .filter(
      (a) =>
        a.title.toLowerCase().includes(lower) ||
        a.symbol.toLowerCase().includes(lower) ||
        a.thesis.toLowerCase().includes(lower)
    )
    .slice(0, 3)
    .map((a) => ({
      id: a.artifactId,
      entityType: 'ARTIFACT',
      title: a.title,
      subtitle: `${a.symbol} v${a.version} · ${a.author} (${a.status})`,
      badge: 'ARTIFACT',
      symbol: a.symbol,
    }));

  const pmHits: GlobalSearchHit[] = (catalog.privateFunds ?? [])
    .filter(
      (f) =>
        f.name.toLowerCase().includes(lower) ||
        f.gpName.toLowerCase().includes(lower) ||
        f.strategy.toLowerCase().includes(lower) ||
        f.lookThroughCompanies.some((c) => c.name.toLowerCase().includes(lower))
    )
    .slice(0, 3)
    .map((f) => ({
      id: f.fundId,
      entityType: 'PRIVATE_FUND',
      title: f.name,
      subtitle: `${f.gpName} · Vintage ${f.vintageYear} · TVPI ${f.tvpi.toFixed(2)}x`,
      badge: f.assetClass,
    }));

  return [...secHits, ...pmHits, ...macroHits, ...docHits, ...artHits];
}

