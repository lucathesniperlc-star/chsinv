export function formatCurrency(value: number, currency = 'USD', compact = false): string {
  if (!Number.isFinite(value)) return '$0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const symbol =
    currency === 'EUR' ? '€' : currency === 'JPY' ? '¥' : currency === 'GBP' ? '£' : '$';

  if (compact) {
    if (abs >= 1e9) return `${sign}${symbol}${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}${symbol}${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}${symbol}${(abs / 1e3).toFixed(1)}K`;
  }

  return `${sign}${symbol}${abs.toLocaleString('en-US', {
    minimumFractionDigits: currency === 'JPY' ? 0 : 2,
    maximumFractionDigits: currency === 'JPY' ? 0 : 2,
  })}`;
}

export function formatSignedCurrency(value: number, currency = 'USD', compact = false): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatCurrency(value, currency, compact)}`;
}

export function formatPct(value: number, signed = false, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00%';
  const pct = value * 100;
  const prefix = signed && pct > 0 ? '+' : '';
  return `${prefix}${pct.toFixed(decimals)}%`;
}

export function formatBps(valueDecimal: number, signed = true): string {
  const bps = Math.round(valueDecimal * 10000);
  const prefix = signed && bps > 0 ? '+' : '';
  return `${prefix}${bps} bps`;
}

export function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return iso;
  }
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/csv'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
