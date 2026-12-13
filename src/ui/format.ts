const intFmt = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });

export function fmtInt(x: number): string {
  return intFmt.format(x);
}

/** 確率を % 表記にする。小さい値は有効数字 4 桁。 */
export function fmtPercent(p: number): string {
  if (p === 0) return '0%';
  const v = p * 100;
  if (v >= 1) return `${v.toFixed(4)}%`;
  return `${Number(v.toPrecision(4)).toString()}%`;
}

/** 「1/x」の x を返す */
export function fmtOdds(p: number): string {
  if (p <= 0) return '—';
  const x = 1 / p;
  if (x < 10) return `1 / ${x.toFixed(2)}`;
  if (x < 1000) return `1 / ${x.toFixed(1)}`;
  return `1 / ${intFmt.format(Math.round(x))}`;
}

export function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  return `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`;
}

/** 大きな数を「1.3 億」のように短く */
export function fmtCompact(x: number): string {
  if (x < 10_000) return intFmt.format(x);
  if (x < 1e8) return `${Number((x / 1e4).toPrecision(3))} 万`;
  if (x < 1e12) return `${Number((x / 1e8).toPrecision(3))} 億`;
  if (x < 1e16) return `${Number((x / 1e12).toPrecision(3))} 兆`;
  return x.toExponential(2);
}
