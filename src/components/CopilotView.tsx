import React, { useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  Flag,
  Lock,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  ThumbsUp,
} from 'lucide-react';
import { CopilotResponse, CopilotWorkspaceMode } from '../domain/types';
import { WorkspaceData, WorkspaceTab } from '../types/workspace';

interface CopilotViewProps {
  data: WorkspaceData;
  selectedPortfolioId: string;
  onAskCopilot: (payload: {
    message: string;
    portfolioId?: string;
    modelTier?: CopilotResponse['modelTier'];
    residencyRegion?: string;
    mode?: CopilotWorkspaceMode;
  }) => Promise<CopilotResponse>;
  onSubmitFeedback: (
    messageId: string,
    rating: 'HELPFUL' | 'FLAGGED',
    note?: string
  ) => Promise<void>;
  onSaveAsArtifact: (payload: {
    title: string;
    symbol: string;
    thesis: string;
    linkedPortfolios: string[];
  }) => Promise<void>;
  onNavigateTab: (tab: WorkspaceTab) => void;
}

interface ChatTurn {
  id: string;
  question: string;
  scopeLabel: string;
  mode: CopilotWorkspaceMode;
  response?: CopilotResponse;
  error?: string;
}

const WORKSPACE_MODES: { id: CopilotWorkspaceMode; label: string }[] = [
  { id: 'ASK_CS', label: 'Ask C&S' },
  { id: 'PORTFOLIO_ANALYSIS', label: 'Portfolio Analysis' },
  { id: 'RESEARCH_SYNTHESIS', label: 'Research Synthesis' },
  { id: 'REPORT_DRAFTING', label: 'Report Drafting' },
];

const SUGGESTED_PROMPTS_BY_MODE: Record<CopilotWorkspaceMode, string[]> = {
  ASK_CS: [
    'Explain the main drivers of active risk and sector concentration in Global Growth Equity (PF-456) versus its benchmark.',
    'Propose a trade intent to trim 8,000 shares of NVDA in PF-456 to ease the IT sector breach.',
    'What is the current portfolio exposure and mandate restriction status for PF-991?',
  ],
  PORTFOLIO_ANALYSIS: [
    'Decompose tracking error, 99% 20D VaR, and tech growth factor sensitivity in PF-456 vs MSCI World Growth.',
    'Compare active sector weights and cash buffer headroom across PF-456, PF-712, and PF-809.',
    'Propose an optimization-aligned sell order in NVDA and buy order in JPM to reduce IT exposure below 35%.',
  ],
  RESEARCH_SYNTHESIS: [
    'Summarize Apple (AAPL) Q4 2026 earnings margin commentary and its current impact in my portfolios.',
    'Synthesize NVDA hyperscaler demand and CoWoS capacity constraints from internal research memos.',
    'What evidence is currently licensed vs prohibited from AI retrieval for XOM?',
  ],
  REPORT_DRAFTING: [
    'Draft an executive summary for the Investment Committee Pack on PF-456 highlighting active tech exposure and VaR.',
    'Draft a Chief Risk Officer briefing note summarizing APAC Tech (PF-712) TSM single-issuer concentration.',
    'Draft a quarterly compliance commentary summarizing open mandate breaches and resolution progress.',
  ],
};

export const CopilotView: React.FC<CopilotViewProps> = ({
  data,
  selectedPortfolioId,
  onAskCopilot,
  onSubmitFeedback,
  onSaveAsArtifact,
  onNavigateTab,
}) => {
  const [workspaceMode, setWorkspaceMode] = useState<CopilotWorkspaceMode>('ASK_CS');
  const [scopeId, setScopeId] = useState<string>(selectedPortfolioId || '');
  const [modelTier, setModelTier] = useState<NonNullable<CopilotResponse['modelTier']>>('STANDARD_SAAS');
  const [residencyRegion, setResidencyRegion] = useState<string>('us-central1');
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, 'HELPFUL' | 'FLAGGED'>>({});
  const [savedArtifacts, setSavedArtifacts] = useState<Record<string, boolean>>({});
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const handleVoiceInput = () => {
    setVoiceNotice(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Recognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceNotice(
        'Browser SpeechRecognition API is unavailable in this environment. Type or paste your institutional query below.'
      );
      return;
    }
    try {
      const rec = new Recognition();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNotice('Voice capture did not receive microphone audio. Type your query directly.');
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNotice('Unable to initialize microphone capture in this preview context.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = prompt.trim();
    if (!q || loading) return;

    const turnId = `turn_${Date.now()}`;
    const scopeLabel = scopeId ? scopeId.toUpperCase() : 'ALL ENTITLED PORTFOLIOS';
    setTurns((prev) => [...prev, { id: turnId, question: q, scopeLabel, mode: workspaceMode }]);
    setPrompt('');
    setLoading(true);
    setActionMsg(null);

    try {
      const res = await onAskCopilot({
        message: q,
        portfolioId: scopeId || undefined,
        modelTier,
        residencyRegion,
        mode: workspaceMode,
      });
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, response: res } : t))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Ask C&S Copilot.';
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t))
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRate = async (turnId: string, messageId: string, rating: 'HELPFUL' | 'FLAGGED') => {
    try {
      await onSubmitFeedback(messageId, rating);
      setFeedbackGiven((prev) => ({ ...prev, [turnId]: rating }));
      setActionMsg(`Logged Copilot feedback (${rating}) for ${messageId}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to log feedback.');
    }
  };

  const handleSaveArtifact = async (turn: ChatTurn) => {
    if (!turn.response) return;
    const symbolMatch = turn.question.match(/\b(AAPL|NVDA|MSFT|TSM|JPM|LLY|BRK\.B|ASML|US10Y|IGCORP29|SPX|GLD|BTC-USD)\b/i);
    const symbol =
      turn.response.proposedAction?.symbol ||
      (symbolMatch ? symbolMatch[1].toUpperCase() : 'AAPL');
    const title = `Copilot Brief: ${turn.question.slice(0, 56)}${turn.question.length > 56 ? '...' : ''}`;
    try {
      await onSaveAsArtifact({
        title,
        symbol,
        thesis: turn.response.answer,
        linkedPortfolios: [scopeId || selectedPortfolioId || 'pf_456'],
      });
      setSavedArtifacts((prev) => ({ ...prev, [turn.id]: true }));
      setActionMsg(`Saved Copilot briefing to Research Artifacts under ${symbol}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Failed to save artifact.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Scope & Controls */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div>
            <h1 className="text-base font-semibold text-slate-900">Ask C&S Copilot</h1>
            <p className="text-xs text-slate-500 mt-1">
              Permission-aware retrieval grounded in entitled golden portfolios, factor risk results, and AI-licensed documents.
            </p>
          </div>

          <div>
            <label htmlFor="copilot-scope" className="block text-[11px] font-medium text-slate-500 mb-1">
              Retrieval Scope
            </label>
            <select
              id="copilot-scope"
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
            >
              <option value="">All Entitled Portfolios</option>
              {data.portfolioCatalog.map((item) => (
                <option
                  key={item.entitled ? item.portfolio.portfolioId : item.portfolioId}
                  value={item.entitled ? item.portfolio.portfolioId : item.portfolioId}
                >
                  {item.entitled
                    ? `${item.portfolio.name} (${item.portfolio.portfolioId.toUpperCase()})`
                    : `${item.name} (${item.portfolioId.toUpperCase()} — Restricted)`}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <div>
              <label htmlFor="copilot-tier" className="block text-[11px] font-medium text-slate-500 mb-1">
                Model Gateway Tier
              </label>
              <select
                id="copilot-tier"
                value={modelTier}
                onChange={(e) => setModelTier(e.target.value as NonNullable<CopilotResponse['modelTier']>)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
              >
                <option value="STANDARD_SAAS">STANDARD_SAAS (Multi-Tenant TLS)</option>
                <option value="RESIDENCY_VPC">RESIDENCY_VPC (Dedicated Endpoint)</option>
                <option value="SELF_HOSTED">SELF_HOSTED (Private enclave)</option>
              </select>
            </div>
            <div>
              <label htmlFor="copilot-region" className="block text-[11px] font-medium text-slate-500 mb-1">
                Inference Data Residency
              </label>
              <select
                id="copilot-region"
                value={residencyRegion}
                onChange={(e) => setResidencyRegion(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
              >
                <option value="us-central1">us-central1 (US Institutional)</option>
                <option value="europe-west3">europe-west3 (EU Frankfurt)</option>
                <option value="europe-west2">europe-west2 (UK London)</option>
                <option value="asia-south1">asia-south1 (India Mumbai)</option>
                <option value="asia-southeast1">asia-southeast1 (Singapore APAC)</option>
                <option value="me-central1">me-central1 (UAE Dubai DIFC)</option>
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 space-y-1.5">
            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> Active Guardrails
            </div>
            <div>· Identity: {data.activeUser.name} ({data.activeUser.attributes.clearance})</div>
            <div>· Policy: {data.policyVersion} pre-retrieval filtering</div>
            <div>· High-impact actions route to HITL approval</div>
            <div>· Client data never used for model training</div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-5 space-y-2.5">
          <div className="text-xs font-semibold text-slate-900">
            Suggested Queries · {WORKSPACE_MODES.find((m) => m.id === workspaceMode)?.label}
          </div>
          <div className="space-y-2">
            {SUGGESTED_PROMPTS_BY_MODE[workspaceMode].map((sp, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPrompt(sp)}
                className="w-full text-left p-2.5 text-xs text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded transition-colors"
              >
                {sp}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Conversation Thread */}
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md flex flex-col min-h-[540px]">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {WORKSPACE_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setWorkspaceMode(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                  workspaceMode === m.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Model: gemini-4-hydrogen · As of {data.asOfDate}
          </span>
        </div>

        {actionMsg && (
          <div
            role="status"
            className="mx-5 mt-3 px-3 py-2 text-xs bg-blue-50 border border-blue-200 text-blue-900 rounded flex items-center justify-between"
          >
            <span>{actionMsg}</span>
            <button
              type="button"
              onClick={() => onNavigateTab('research')}
              className="text-[11px] font-semibold underline ml-3 whitespace-nowrap"
            >
              Open Research
            </button>
          </div>
        )}

        <div className="flex-1 p-5 space-y-5 overflow-y-auto">
          {turns.length === 0 && (
            <div className="py-12 text-center space-y-2 max-w-md mx-auto">
              <BookOpen className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                Ask a question over your entitled portfolios & research
              </div>
              <p className="text-xs text-slate-500">
                Responses include inline citations, confidence, model version, and explicit insufficiency notices when evidence is missing or restricted.
              </p>
            </div>
          )}

          {turns.map((turn) => (
            <div key={turn.id} className="space-y-3 border-b border-slate-100 pb-5 last:border-b-0">
              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs">
                <div className="text-[11px] font-mono text-slate-500 mb-1">
                  {data.activeUser.name} · Scope: {turn.scopeLabel}
                </div>
                <div className="text-slate-900 font-medium">{turn.question}</div>
              </div>

              {turn.error && (
                <div
                  role="alert"
                  className="p-3.5 bg-red-50 border border-red-200 rounded text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Copilot Request Error</div>
                    <div className="mt-0.5">{turn.error}</div>
                  </div>
                </div>
              )}

              {turn.response && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <span
                      className={`font-semibold ${
                        turn.response.groundingStatus === 'GROUNDED'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {turn.response.groundingStatus} · Confidence {(turn.response.confidence * 100).toFixed(0)}%
                    </span>
                    <span className="text-slate-500">
                      {turn.response.modelVersion}
                      {turn.response.modelTier ? ` · ${turn.response.modelTier}` : ''}
                      {turn.response.residencyRegion ? ` (${turn.response.residencyRegion})` : ''} · {turn.response.messageId}
                    </span>
                  </div>

                  <div className="text-slate-800 leading-relaxed whitespace-pre-line">
                    {turn.response.answer}
                  </div>

                  {turn.response.approvalRequestId && (
                    <div className="p-3.5 bg-amber-50 border border-amber-200 rounded space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-amber-900 inline-flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" /> High-Impact Action Routed to Human Approval
                        </span>
                        <span className="font-mono text-[11px] text-amber-800">
                          {turn.response.approvalRequestId}
                        </span>
                      </div>
                      <p className="text-amber-800">
                        Proposed {turn.response.proposedAction?.side}{' '}
                        {turn.response.proposedAction?.quantity?.toLocaleString()}{' '}
                        {turn.response.proposedAction?.symbol} in{' '}
                        {turn.response.proposedAction?.portfolioId?.toUpperCase()}. Execution is paused pending PM/CCO approval.
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigateTab('compliance')}
                        className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 rounded hover:bg-amber-100"
                      >
                        Review in HITL Approval Queue
                      </button>
                    </div>
                  )}

                  {turn.response.citations.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-700">Grounded Citations</div>
                      {turn.response.citations.map((c, idx) => (
                        <div key={idx} className="text-[11px] text-slate-600">
                          <strong className="font-mono text-blue-800">[{c.id || idx + 1}]</strong>{' '}
                          <span className="font-mono text-slate-800">
                            {c.type} · {c.sourceId} ({c.locator})
                          </span>
                          : {c.snippet}
                        </div>
                      ))}
                    </div>
                  )}

                  {turn.response.toolCalls && turn.response.toolCalls.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-700">
                        Gateway & Entitlement Tool Trace ({turn.response.toolCalls.length})
                      </div>
                      <div className="space-y-1">
                        {turn.response.toolCalls.map((tc, i) => (
                          <div key={i} className="text-[11px] flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono font-semibold text-slate-800">{tc.tool}</span>
                              <span className="text-slate-600 ml-2">{tc.argsSummary}</span>
                            </div>
                            <span
                              className={`font-mono font-semibold shrink-0 ${
                                tc.status === 'BLOCKED' ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {tc.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {turn.response.limitations.length > 0 && (
                    <div className="text-[11px] text-slate-500">
                      Limitations: {turn.response.limitations.join(' · ')}
                    </div>
                  )}

                  <div className="text-[11px] font-mono text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
                    {turn.response.mode && <span>Mode: {turn.response.mode}</span>}
                    {turn.response.promptTemplateVersion && <span>Template: {turn.response.promptTemplateVersion}</span>}
                    {turn.response.latencyMs !== undefined && <span>Latency: {turn.response.latencyMs}ms</span>}
                    {turn.response.retrievedContextIds && (
                      <span>Context IDs ({turn.response.retrievedContextIds.length}): {turn.response.retrievedContextIds.slice(0, 6).join(', ')}</span>
                    )}
                  </div>

                  {/* Feedback & Research Artifact Export Controls */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleRate(turn.id, turn.response!.messageId, 'HELPFUL')
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border inline-flex items-center gap-1 whitespace-nowrap ${
                          feedbackGiven[turn.id] === 'HELPFUL'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />{' '}
                        {feedbackGiven[turn.id] === 'HELPFUL' ? 'Recorded: HELPFUL' : 'Helpful'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRate(turn.id, turn.response!.messageId, 'FLAGGED')
                        }
                        className={`px-2.5 py-1 text-[11px] font-medium rounded border inline-flex items-center gap-1 whitespace-nowrap ${
                          feedbackGiven[turn.id] === 'FLAGGED'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Flag className="w-3 h-3" />{' '}
                        {feedbackGiven[turn.id] === 'FLAGGED' ? 'Recorded: FLAGGED' : 'Flag Issue'}
                      </button>
                    </div>

                    {savedArtifacts[turn.id] ? (
                      <span className="text-[11px] text-emerald-700 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Saved to Research Artifacts
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSaveArtifact(turn)}
                        className="px-2.5 py-1 text-[11px] font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded hover:bg-blue-100 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <BookmarkPlus className="w-3 h-3" /> Save to Research Artifacts
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="text-xs text-slate-500 font-mono">
              Running entitlement filter and grounded synthesis...
            </div>
          )}
        </div>

        {voiceNotice && (
          <div role="status" className="mx-4 mb-2 px-3 py-2 text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded">
            {voiceNotice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 flex gap-2">
          <button
            type="button"
            onClick={handleVoiceInput}
            aria-label="Voice prompt input"
            title="Dictate query via browser voice input"
            className={`px-2.5 py-2 text-xs border rounded-md inline-flex items-center justify-center shrink-0 ${
              listening
                ? 'bg-red-50 border-red-300 text-red-700'
                : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about active risk, earnings guidance, breaches, or draft a trade intent..."
            aria-label="Ask C&S Copilot prompt"
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-md hover:bg-blue-900 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" /> Ask C&S
          </button>
        </form>
      </div>
    </div>
  );
};
