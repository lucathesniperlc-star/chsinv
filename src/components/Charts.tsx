import React, { useState } from 'react';
import { AttributionEffect, ExposureGroup, OhlcvPoint, YieldCurvePoint } from '../domain/types';
import { formatCurrency, formatPct } from '../utils/formatters';

interface OhlcvAreaChartProps {
  data: OhlcvPoint[];
  currency: string;
}

export const OhlcvAreaChart: React.FC<OhlcvAreaChartProps> = ({ data, currency }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return <div className="h-64 flex items-center justify-center text-sm text-slate-500">No price history available</div>;
  }

  const width = 760;
  const height = 250;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const closes = data.map((d) => d.close);
  const minPrice = Math.min(...closes) * 0.985;
  const maxPrice = Math.max(...closes) * 1.015;
  const range = Math.max(0.01, maxPrice - minPrice);

  const getX = (idx: number) => padL + (idx / Math.max(1, data.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - ((val - minPrice) / range) * plotH;

  const linePath = data
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.close).toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${getX(data.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const isUp = data[data.length - 1].close >= data[0].close;
  const strokeColor = isUp ? '#15803d' : '#b91c1c';
  const fillColor = isUp ? 'rgba(21, 128, 61, 0.09)' : 'rgba(185, 28, 28, 0.09)';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minPrice + t * range);
  const activePoint = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1];
  const activeIdx = hoverIdx !== null ? hoverIdx : data.length - 1;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 text-xs text-slate-600 font-mono tabular-nums">
        <div className="flex items-center gap-4">
          <span>Date: <strong className="text-slate-900">{activePoint.date}</strong></span>
          <span>Close: <strong className="text-slate-900">{formatCurrency(activePoint.close, currency)}</strong></span>
          <span>Range: {formatCurrency(activePoint.low, currency)} – {formatCurrency(activePoint.high, currency)}</span>
        </div>
        <span>Vol: {(activePoint.volume / 1e6).toFixed(2)}M</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-60 select-none"
        role="img"
        aria-label="Historical price chart"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {yTicks.map((val, i) => {
          const y = getY(val);
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {val.toFixed(currency === 'JPY' ? 0 : 1)}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill={fillColor} />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth={2} />

        {/* X-axis labels */}
        {[0, Math.floor(data.length / 2), data.length - 1].map((idx) => (
          <text
            key={idx}
            x={getX(idx)}
            y={height - 8}
            textAnchor={idx === 0 ? 'start' : idx === data.length - 1 ? 'end' : 'middle'}
            className="fill-slate-500 text-[10px] font-mono"
          >
            {data[idx]?.date}
          </text>
        ))}

        {/* Hover crosshair */}
        {hoverIdx !== null && (
          <g>
            <line
              x1={getX(activeIdx)}
              y1={padT}
              x2={getX(activeIdx)}
              y2={padT + plotH}
              stroke="#64748b"
              strokeDasharray="2 2"
            />
            <circle cx={getX(activeIdx)} cy={getY(activePoint.close)} r={4} fill={strokeColor} stroke="#ffffff" strokeWidth={1.5} />
          </g>
        )}

        {/* Interactive hit targets */}
        {data.map((_, idx) => {
          const sliceW = plotW / data.length;
          return (
            <rect
              key={idx}
              x={getX(idx) - sliceW / 2}
              y={padT}
              width={Math.max(4, sliceW)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}
      </svg>
    </div>
  );
};

interface ExposureBarChartProps {
  groups: ExposureGroup[];
}

export const ExposureBarChart: React.FC<ExposureBarChartProps> = ({ groups }) => {
  const maxW = Math.max(0.1, ...groups.map((g) => Math.max(g.weight, g.benchmarkWeight)));

  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <div key={g.value} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800">{g.value}</span>
            <div className="flex items-center gap-4 font-mono tabular-nums text-slate-600">
              <span>Port: <strong className="text-slate-900">{formatPct(g.weight)}</strong></span>
              <span>Bench: {formatPct(g.benchmarkWeight)}</span>
              <span className={g.activeWeight >= 0 ? 'text-blue-700 font-medium' : 'text-amber-700 font-medium'}>
                {formatPct(g.activeWeight, true)}
              </span>
            </div>
          </div>
          <div className="relative h-3 bg-slate-100 rounded-sm overflow-hidden">
            <div
              className="absolute top-0 left-0 h-1.5 bg-blue-700"
              style={{ width: `${Math.min(100, (g.weight / maxW) * 100)}%` }}
            />
            <div
              className="absolute bottom-0 left-0 h-1.5 bg-slate-400"
              style={{ width: `${Math.min(100, (g.benchmarkWeight / maxW) * 100)}%` }}
            />
          </div>
        </div>
      ))}
      <div className="flex items-center gap-6 pt-2 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-1.5 bg-blue-700 inline-block" /> Portfolio Weight
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-1.5 bg-slate-400 inline-block" /> Benchmark Weight
        </span>
      </div>
    </div>
  );
};

interface FactorChartProps {
  factors: { factor: string; exposure: number; riskContributionPct: number }[];
}

export const FactorRiskBarChart: React.FC<FactorChartProps> = ({ factors }) => {
  const maxAbs = Math.max(0.5, ...factors.map((f) => Math.abs(f.exposure)));

  return (
    <div className="space-y-3">
      {factors.map((f) => {
        const pct = (Math.abs(f.exposure) / maxAbs) * 50;
        const positive = f.exposure >= 0;
        return (
          <div key={f.factor} className="grid grid-cols-12 items-center gap-3 text-xs">
            <div className="col-span-4 font-medium text-slate-700 truncate">{f.factor}</div>
            <div className="col-span-5 relative h-4 bg-slate-100 rounded-sm flex items-center">
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-300" />
              <div
                className={`absolute h-2.5 rounded-[1px] ${positive ? 'bg-blue-700' : 'bg-amber-600'}`}
                style={{
                  left: positive ? '50%' : `${50 - pct}%`,
                  width: `${pct}%`,
                }}
              />
            </div>
            <div className="col-span-3 text-right font-mono tabular-nums text-slate-700">
              <span>{f.exposure > 0 ? `+${f.exposure.toFixed(2)}` : f.exposure.toFixed(2)}</span>
              <span className="text-slate-400 ml-2">({f.riskContributionPct.toFixed(1)}%)</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const AttributionChart: React.FC<{ effects: AttributionEffect[] }> = ({ effects }) => {
  const maxEffect = Math.max(0.005, ...effects.map((e) => Math.abs(e.totalEffect)));
  return (
    <div className="space-y-2.5">
      {effects.map((e) => {
        const widthPct = Math.min(100, (Math.abs(e.totalEffect) / maxEffect) * 100);
        const positive = e.totalEffect >= 0;
        return (
          <div key={e.value} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">{e.value}</span>
              <span className={`font-mono tabular-nums font-medium ${positive ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatPct(e.totalEffect, true)}
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
              <div
                className={`h-full ${positive ? 'bg-emerald-600' : 'bg-red-600'}`}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const MacroSparkChart: React.FC<{ history: { date: string; value: number }[]; unit: string }> = ({
  history,
  unit,
}) => {
  if (history.length < 2) return null;
  const w = 220;
  const h = 54;
  const vals = history.map((d) => d.value);
  const min = Math.min(...vals) * 0.97;
  const max = Math.max(...vals) * 1.03;
  const range = Math.max(0.01, max - min);

  const pts = history
    .map((d, i) => {
      const x = (i / (history.length - 1)) * (w - 16) + 8;
      const y = h - 10 - ((d.value - min) / range) * (h - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14" aria-label={`Macro chart in ${unit}`}>
      <polyline fill="none" stroke="#1e40af" strokeWidth={2} points={pts} />
      {history.map((d, i) => {
        const x = (i / (history.length - 1)) * (w - 16) + 8;
        const y = h - 10 - ((d.value - min) / range) * (h - 20);
        return <circle key={d.date} cx={x} cy={y} r={2.5} fill="#1e40af" />;
      })}
    </svg>
  );
};

export const YieldCurveChart: React.FC<{ points: YieldCurvePoint[] }> = ({ points }) => {
  if (points.length < 2) return null;
  const width = 560;
  const height = 180;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = points.flatMap((p) => [p.yieldPct, p.priorMonthPct]);
  const minY = Math.min(...allVals) - 0.15;
  const maxY = Math.max(...allVals) + 0.15;
  const range = Math.max(0.1, maxY - minY);

  const getX = (idx: number) => padL + (idx / Math.max(1, points.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - ((val - minY) / range) * plotH;

  const currentLine = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.yieldPct).toFixed(1)}`)
    .join(' ');
  const priorLine = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(pt.priorMonthPct).toFixed(1)}`)
    .join(' ');

  const yTicks = [0, 0.5, 1].map((t) => minY + t * range);

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 select-none" role="img" aria-label="US Treasury Benchmark Yield Curve">
        {yTicks.map((v, i) => {
          const y = getY(v);
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-slate-500 text-[10px] font-mono">
                {v.toFixed(2)}%
              </text>
            </g>
          );
        })}
        <path d={priorLine} fill="none" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 3" />
        <path d={currentLine} fill="none" stroke="#1e40af" strokeWidth={2.2} />
        {points.map((pt, i) => (
          <g key={pt.tenor}>
            <circle cx={getX(i)} cy={getY(pt.yieldPct)} r={3} fill="#1e40af" />
            <text x={getX(i)} y={height - 8} textAnchor="middle" className="fill-slate-600 text-[10px] font-mono">
              {pt.tenor}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex items-center gap-5 text-[11px] text-slate-500 pt-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-0.5 bg-blue-800 inline-block" /> Spot UST Curve
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3.5 h-0.5 bg-slate-400 inline-block" /> Prior Month-End
        </span>
      </div>
    </div>
  );
};

