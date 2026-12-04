import React, { useState } from 'react';
import { Briefcase, Building2, CheckCircle2, Layers, Landmark, Lock, Plus } from 'lucide-react';
import { computePrivateMarketsSummary } from '../domain/privateMarketsEngine';
import { PrivateCashflowEvent, PrivateCreditDeal } from '../domain/types';
import { WorkspaceData } from '../types/workspace';
import { formatCurrency, formatDateTime, formatPct } from '../utils/formatters';

interface PrivateMarketsViewProps {
  data: WorkspaceData;
  onPostCashflow: (payload: {
    fundId: string;
    eventType: PrivateCashflowEvent['eventType'];
    amountUsd: number;
    eventDate: string;
    note: string;
  }) => Promise<void>;
  onCreateCreditDeal: (payload: {
    borrower: string;
    sector: string;
    sponsor: string;
    facilityType: PrivateCreditDeal['facilityType'];
    principalUsd: number;
    spreadBps: number;
    leverageX: number;
    interestCoverageX: number;
    covenantHeadroomPct: number;
    memoSummary: string;
  }) => Promise<void>;
}

type PmSubTab = 'funds' | 'lookthrough' | 'cashflows' | 'credit';

export const PrivateMarketsView: React.FC<PrivateMarketsViewProps> = ({
  data,
  onPostCashflow,
  onCreateCreditDeal,
}) => {
  const [subTab, setSubTab] = useState<PmSubTab>('funds');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Cashflow / Valuation Mark Form
  const [cfFundId, setCfFundId] = useState<string>(data.privateFunds[0]?.fundId ?? 'pfund_01');
  const [cfType, setCfType] = useState<PrivateCashflowEvent['eventType']>('CAPITAL_CALL');
  const [cfAmount, setCfAmount] = useState('5000000');
  const [cfNote, setCfNote] = useState('');

  // Private Credit Underwriting Form
  const [borrower, setBorrower] = useState('');
  const [sector, setSector] = useState('Health Care');
  const [sponsor, setSponsor] = useState('');
  const [facilityType, setFacilityType] = useState<PrivateCreditDeal['facilityType']>('FIRST_LIEN_TERM');
  const [principalM, setPrincipalM] = useState('35');
  const [spreadBps, setSpreadBps] = useState('525');
  const [leverageX, setLeverageX] = useState('4.1');
  const [coverageX, setCoverageX] = useState('2.9');
  const [headroomPct, setHeadroomPct] = useState('24');
  const [memoSummary, setMemoSummary] = useState('');

  const summary = computePrivateMarketsSummary(data.privateFunds);
  const activeCfFundId = data.privateFunds.some((f) => f.fundId === cfFundId)
    ? cfFundId
    : data.privateFunds[0]?.fundId ?? '';

  const lookThroughRows = data.privateFunds.flatMap((fund) =>
    fund.lookThroughCompanies.map((co) => ({
      fundId: fund.fundId,
      fundName: fund.name,
      strategy: fund.strategy,
      ...co,
    }))
  );

  const handleSubmitCashflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCfFundId) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onPostCashflow({
        fundId: activeCfFundId,
        eventType: cfType,
        amountUsd: Number(cfAmount),
        eventDate: data.asOfDate,
        note: cfNote.trim() || `${cfType} processed`,
      });
      setCfNote('');
      setStatusMsg({
        type: 'ok',
        text: `Recorded ${cfType} ($${Number(cfAmount).toLocaleString()}) and updated fund NAV/commitment ledger.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to post private cashflow.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrower.trim() || !memoSummary.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await onCreateCreditDeal({
        borrower: borrower.trim(),
        sector,
        sponsor: sponsor.trim() || 'Institutional Sponsor',
        facilityType,
        principalUsd: Number(principalM) * 1e6,
        spreadBps: Number(spreadBps),
        leverageX: Number(leverageX),
        interestCoverageX: Number(coverageX),
        covenantHeadroomPct: Number(headroomPct),
        memoSummary: memoSummary.trim(),
      });
      setBorrower('');
      setSponsor('');
      setMemoSummary('');
      setStatusMsg({
        type: 'ok',
        text: `Submitted senior private-credit underwriting deal and IC credit memo.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit credit underwriting.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Private Markets, Alternatives & Private Credit
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Fund NAV & unfunded commitments · Look-through private companies · Capital calls, distributions & credit underwriting
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['funds', `Fund Holdings & Marks (${data.privateFunds.length})`],
              ['lookthrough', `Look-Through Companies (${lookThroughRows.length})`],
              ['cashflows', `Calls, Distributions & Marks (${data.privateCashflows.length})`],
              ['credit', `Private Credit Underwriting (${data.privateCreditDeals.length})`],
            ] as [PmSubTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs rounded border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Total Commitments</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.totalCommitmentUsd, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Paid-In Capital</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.totalPaidInUsd, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Unfunded Commitments</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-blue-800 mt-0.5">
            {formatCurrency(summary.totalUnfundedUsd, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Current NAV</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatCurrency(summary.totalNavUsd, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">Distributions</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-emerald-700 mt-0.5">
            {formatCurrency(summary.totalDistributedUsd, 'USD', true)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-md p-3.5">
          <div className="text-[11px] text-slate-500">TVPI / DPI / Net IRR</div>
          <div className="text-xs font-semibold font-mono tabular-nums text-slate-900 mt-1.5 whitespace-nowrap">
            {summary.weightedTvpi.toFixed(2)}x · {summary.weightedDpi.toFixed(2)}x · {summary.weightedNetIrrPct.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* SUBTAB 1: FUND HOLDINGS & VALUATIONS */}
      {subTab === 'funds' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-blue-800" /> Entitled Private Fund Holdings, Commitments & Marks
                </h2>
                <p className="text-[11px] text-slate-500">
                  Scoped by ABAC policy ({data.policyVersion}). Restricted co-investment vehicles remain hidden without elevated clearance.
                </p>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Clearance: {data.activeUser.attributes.clearance}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Fund / GP Manager</th>
                    <th className="py-2.5 px-4">Strategy & Vintage</th>
                    <th className="py-2.5 px-4 text-right">Commitment</th>
                    <th className="py-2.5 px-4 text-right">Paid-In</th>
                    <th className="py-2.5 px-4 text-right">Unfunded</th>
                    <th className="py-2.5 px-4 text-right">Current NAV</th>
                    <th className="py-2.5 px-4 text-right">TVPI / DPI</th>
                    <th className="py-2.5 px-4 text-right">Net IRR</th>
                    <th className="py-2.5 px-4">Valuation Mark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.privateFunds.map((f) => (
                    <tr key={f.fundId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{f.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {f.gpName} · {f.linkedPortfolioId.toUpperCase()} ({f.classification})
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{f.strategy}</div>
                        <div className="text-[11px] font-mono text-slate-500">Vintage {f.vintageYear}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(f.commitmentUsd, 'USD', true)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(f.paidInUsd, 'USD', true)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-800 font-medium">
                        {formatCurrency(f.unfundedUsd, 'USD', true)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(f.navUsd, 'USD', true)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {f.tvpi.toFixed(2)}x / {f.dpi.toFixed(2)}x
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {f.netIrrPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        <div>{f.markMethodology}</div>
                        <div className="text-slate-400">As of {f.lastValuationDate}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {data.privateFunds.length < 3 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md flex items-center gap-2 text-xs text-slate-600">
              <Lock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                1 restricted private co-investment fund (linked to PF-991) is hidden under {data.policyVersion} ABAC policy.
              </span>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: LOOK-THROUGH PRIVATE COMPANY RESEARCH */}
      {subTab === 'lookthrough' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-800" /> Private-Company Look-Through Exposure & Research Marks
            </h2>
            <p className="text-[11px] text-slate-500">
              Underlying private issuer ownership, mark-to-model valuation multiples, revenue growth, and EBITDA margins across entitled funds.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                  <th className="py-2.5 px-4">Private Issuer / Asset</th>
                  <th className="py-2.5 px-4">Holding Vehicle</th>
                  <th className="py-2.5 px-4">Sector & Region</th>
                  <th className="py-2.5 px-4 text-right">Ownership</th>
                  <th className="py-2.5 px-4 text-right">Look-Through NAV</th>
                  <th className="py-2.5 px-4 text-right">EV / Rev</th>
                  <th className="py-2.5 px-4 text-right">YoY Growth</th>
                  <th className="py-2.5 px-4 text-right">EBITDA Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lookThroughRows.map((co) => (
                  <tr key={co.companyId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{co.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {co.stage} · Marked {co.valuationMarkDate}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-800">{co.fundName}</div>
                      <div className="text-[11px] text-slate-500">{co.strategy}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {co.sector} ({co.country})
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {co.ownershipPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(co.lookThroughNavUsd, 'USD', true)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {co.evRevenueMultiple.toFixed(1)}x
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {formatPct(co.revenueGrowthYoY, true)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatPct(co.ebitdaMargin)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: CAPITAL CALLS, DISTRIBUTIONS & VALUATION MARKS */}
      {subTab === 'cashflows' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-blue-800" /> Record Cashflow or Valuation Mark
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Updates paid-in capital, unfunded commitment, NAV, and TVPI/DPI multiples atomically.
              </p>
            </div>
            <form onSubmit={handleSubmitCashflow} className="space-y-3 text-xs">
              <div>
                <label htmlFor="pm-cf-fund" className="block text-[11px] text-slate-500 mb-1">
                  Private Fund Vehicle
                </label>
                <select
                  id="pm-cf-fund"
                  value={activeCfFundId}
                  onChange={(e) => setCfFundId(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                >
                  {data.privateFunds.map((f) => (
                    <option key={f.fundId} value={f.fundId}>
                      {f.name} (Unfunded {formatCurrency(f.unfundedUsd, 'USD', true)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pm-cf-type" className="block text-[11px] text-slate-500 mb-1">
                  Event Type
                </label>
                <select
                  id="pm-cf-type"
                  value={cfType}
                  onChange={(e) => setCfType(e.target.value as PrivateCashflowEvent['eventType'])}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                >
                  <option value="CAPITAL_CALL">Capital Call (Drawdown)</option>
                  <option value="DISTRIBUTION">Distribution (LP Payout)</option>
                  <option value="VALUATION_MARK">Quarterly Valuation NAV Mark</option>
                </select>
              </div>
              <div>
                <label htmlFor="pm-cf-amt" className="block text-[11px] text-slate-500 mb-1">
                  {cfType === 'VALUATION_MARK' ? 'New Marked NAV (USD)' : 'Cashflow Amount (USD)'}
                </label>
                <input
                  id="pm-cf-amt"
                  type="number"
                  min={100000}
                  step={100000}
                  required
                  value={cfAmount}
                  onChange={(e) => setCfAmount(e.target.value)}
                  className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label htmlFor="pm-cf-note" className="block text-[11px] text-slate-500 mb-1">
                  Notice / Valuation Memo
                </label>
                <input
                  id="pm-cf-note"
                  type="text"
                  value={cfNote}
                  onChange={(e) => setCfNote(e.target.value)}
                  placeholder="e.g. Call #7 for add-on industrial robotics buyout"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !activeCfFundId}
                className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50"
              >
                Post to Private Markets Ledger
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Settled Cashflow & Valuation Mark Ledger
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-medium text-slate-500 bg-slate-50">
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Fund</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4 text-right">Amount (USD)</th>
                    <th className="py-2.5 px-4">Memo / Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.privateCashflows.map((cf) => (
                    <tr key={cf.eventId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {cf.eventDate}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{cf.fundName}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        <span
                          className={`font-semibold ${
                            cf.eventType === 'DISTRIBUTION'
                              ? 'text-emerald-700'
                              : cf.eventType === 'CAPITAL_CALL'
                              ? 'text-amber-700'
                              : 'text-blue-800'
                          }`}
                        >
                          {cf.eventType}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(cf.amountUsd, 'USD', true)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <div>{cf.note}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {cf.settlementStatus} · {cf.recordedBy}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: PRIVATE CREDIT UNDERWRITING */}
      {subTab === 'credit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-blue-800" /> Private Credit Underwriting Desk
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Underwrite direct lending facilities with leverage, interest coverage, and covenant headroom scoring.
              </p>
            </div>
            <form onSubmit={handleSubmitCredit} className="space-y-3 text-xs">
              <div>
                <label htmlFor="pc-borrower" className="block text-[11px] text-slate-500 mb-1">
                  Borrower Legal Entity
                </label>
                <input
                  id="pc-borrower"
                  type="text"
                  required
                  value={borrower}
                  onChange={(e) => setBorrower(e.target.value)}
                  placeholder="e.g. Meridian Precision Aerospace"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="pc-sector" className="block text-[11px] text-slate-500 mb-1">
                    Sector
                  </label>
                  <input
                    id="pc-sector"
                    type="text"
                    value={sector}
                    onChange={(e) => setSector(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="pc-facility" className="block text-[11px] text-slate-500 mb-1">
                    Facility Type
                  </label>
                  <select
                    id="pc-facility"
                    value={facilityType}
                    onChange={(e) => setFacilityType(e.target.value as PrivateCreditDeal['facilityType'])}
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="FIRST_LIEN_TERM">1L Term Loan</option>
                    <option value="UNITRANCHE">Unitranche</option>
                    <option value="DIRECT_ABL">Direct ABL</option>
                    <option value="MEZZANINE">Mezzanine</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="pc-sponsor" className="block text-[11px] text-slate-500 mb-1">
                  PE Sponsor
                </label>
                <input
                  id="pc-sponsor"
                  type="text"
                  value={sponsor}
                  onChange={(e) => setSponsor(e.target.value)}
                  placeholder="e.g. Summit Equity Partners"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="pc-principal" className="block text-[11px] text-slate-500 mb-1">
                    Commitment ($M)
                  </label>
                  <input
                    id="pc-principal"
                    type="number"
                    min={5}
                    value={principalM}
                    onChange={(e) => setPrincipalM(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="pc-spread" className="block text-[11px] text-slate-500 mb-1">
                    SOFR Spread (bps)
                  </label>
                  <input
                    id="pc-spread"
                    type="number"
                    min={200}
                    step={25}
                    value={spreadBps}
                    onChange={(e) => setSpreadBps(e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="pc-lev" className="block text-[11px] text-slate-500 mb-1">
                    Leverage (x)
                  </label>
                  <input
                    id="pc-lev"
                    type="number"
                    step="0.1"
                    value={leverageX}
                    onChange={(e) => setLeverageX(e.target.value)}
                    className="w-full px-2 py-1.5 font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="pc-cov" className="block text-[11px] text-slate-500 mb-1">
                    Coverage (x)
                  </label>
                  <input
                    id="pc-cov"
                    type="number"
                    step="0.1"
                    value={coverageX}
                    onChange={(e) => setCoverageX(e.target.value)}
                    className="w-full px-2 py-1.5 font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label htmlFor="pc-headroom" className="block text-[11px] text-slate-500 mb-1">
                    Covenant (%)
                  </label>
                  <input
                    id="pc-headroom"
                    type="number"
                    value={headroomPct}
                    onChange={(e) => setHeadroomPct(e.target.value)}
                    className="w-full px-2 py-1.5 font-mono border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="pc-memo" className="block text-[11px] text-slate-500 mb-1">
                  Credit Underwriting Memo
                </label>
                <textarea
                  id="pc-memo"
                  rows={3}
                  required
                  value={memoSummary}
                  onChange={(e) => setMemoSummary(e.target.value)}
                  placeholder="Summarize collateral package, maintenance covenants, and downside recovery..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !borrower.trim() || !memoSummary.trim()}
                className="w-full py-2 px-4 text-xs font-semibold text-white bg-blue-800 rounded hover:bg-blue-900 disabled:opacity-50"
              >
                Submit Credit Underwriting Deal
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 space-y-3">
            {data.privateCreditDeals.map((deal) => (
              <div key={deal.dealId} className="bg-white border border-slate-200 rounded-md p-5 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {deal.dealId} · {deal.facilityType} · Sponsor: {deal.sponsor}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 mt-0.5 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-blue-800" /> {deal.borrower}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 font-semibold text-slate-800">
                      Rating {deal.internalRating}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded border font-semibold ${
                        deal.status === 'FUNDED'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-blue-50 border-blue-200 text-blue-800'
                      }`}
                    >
                      {deal.status}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 py-2.5 border-y border-slate-100 font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Principal</div>
                    <div className="font-semibold text-slate-900">
                      {formatCurrency(deal.principalUsd, 'USD', true)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Pricing</div>
                    <div className="font-semibold text-blue-800">
                      {deal.baseRate} + {deal.spreadBps} bps
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Net Leverage</div>
                    <div className="font-semibold text-slate-900">{deal.leverageX.toFixed(1)}x</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Interest Cov.</div>
                    <div className="font-semibold text-slate-900">{deal.interestCoverageX.toFixed(1)}x</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-sans text-slate-500">Covenant Headroom</div>
                    <div className="font-semibold text-emerald-700">{deal.covenantHeadroomPct}%</div>
                  </div>
                </div>

                <p className="text-slate-700 leading-relaxed">{deal.memoSummary}</p>

                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" /> Underwriter: {deal.underwriter} · Matures {deal.maturityDate}
                  </span>
                  <span>{formatDateTime(deal.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
