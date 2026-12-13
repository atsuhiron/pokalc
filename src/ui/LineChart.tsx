import { type PointerEvent, type ReactElement, useLayoutEffect, useRef, useState } from 'react';

/**
 * 縦向きの折れ線グラフ。
 * 縦軸 = 役 (上が強い役)、横軸 = 確率 (対数)。系列ごとに 1 本の折れ線を重ねて描く。
 * 確率 0 は対数軸に載らないので、左端の「0」欄に白抜きの点で示し、線はそこで途切れさせる。
 */

export interface ChartRow {
  label: string;
  /** 全系列で 0 の行は薄く表示する */
}

export interface ChartSeries {
  key: string;
  name: string;
  /** series-0..7 / series-none (CSS 変数 --c を設定するクラス) */
  colorClass: string;
  /** 点の形 0:丸 1:四角 2:ひし形 3:三角 */
  shape: number;
  /** 行ごとの値 (0〜1) */
  values: number[];
  /** 行ごとの 95% 信頼区間の半幅 (モンテカルロのみ) */
  ci?: number[];
  dashed?: boolean;
}

interface Props {
  rows: ChartRow[];
  series: ChartSeries[];
  formatValue: (v: number) => string;
  ariaLabel: string;
}

const ROW_H = 28;
const TOP = 10;
const AXIS_H = 28;
const GUTTER_W = 30;
const GUTTER_GAP = 24;
const RIGHT = 18;
const R = 4.5;

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** 10^e (確率) の目盛りラベル (% 表記) */
function decadeLabel(e: number): string {
  const pe = e + 2; // % にしたときの指数
  if (pe >= 0) return `${10 ** pe}%`;
  if (pe >= -4) return `${(10 ** pe).toFixed(-pe)}%`;
  return `1e${pe}%`;
}

export function Marker({ shape, cx, cy, r = R, className }: { shape: number; cx: number; cy: number; r?: number; className: string }): ReactElement {
  switch (shape % 4) {
    case 1: {
      const s = r * 0.9;
      return <rect className={className} x={cx - s} y={cy - s} width={s * 2} height={s * 2} rx={1} />;
    }
    case 2: {
      const s = r * 1.25;
      return <polygon className={className} points={`${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`} />;
    }
    case 3: {
      const s = r * 1.2;
      return <polygon className={className} points={`${cx},${cy - s} ${cx + s},${cy + s * 0.8} ${cx - s},${cy + s * 0.8}`} />;
    }
    default:
      return <circle className={className} cx={cx} cy={cy} r={r} />;
  }
}

/** 凡例や表見出しで使う小さな線+点のキー */
export function SeriesKey({ s }: { s: Pick<ChartSeries, 'colorClass' | 'shape' | 'dashed'> }) {
  return (
    <svg className={`series-key ${s.colorClass}`} width={26} height={12} aria-hidden="true">
      <line className={`lc-line${s.dashed ? ' lc-dashed' : ''}`} x1={1} y1={6} x2={25} y2={6} />
      <Marker shape={s.shape} cx={13} cy={6} r={3.6} className="lc-dot" />
    </svg>
  );
}

export function LineChart({ rows, series, formatValue, ariaLabel }: Props) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ row: number; x: number } | null>(null);

  const n = rows.length;
  const height = TOP + n * ROW_H + AXIS_H;
  const labelW = Math.min(180, Math.max(96, width * 0.3));
  const gutterX = labelW + 8;
  const x0 = gutterX + GUTTER_W + GUTTER_GAP;
  const x1 = Math.max(x0 + 40, width - RIGHT);

  // 対数軸の範囲: 最小の正の値の桁 〜 100%
  let minPos = 1;
  for (const s of series) {
    for (const v of s.values) if (v > 0 && v < minPos) minPos = v;
  }
  const hi = 0;
  let lo = Math.floor(Math.log10(minPos));
  if (lo >= hi) lo = hi - 1;
  const xOf = (v: number) => x0 + ((Math.log10(v) - lo) / (hi - lo)) * (x1 - x0);
  const yOf = (i: number) => TOP + i * ROW_H + ROW_H / 2;
  const floorV = 10 ** lo;

  const decades: number[] = [];
  for (let e = lo; e <= hi; e++) decades.push(e);
  const labelEvery = decades.length > 9 ? 2 : 1;

  const allZero = rows.map((_, i) => series.every((s) => s.values[i] === 0));
  // 0 欄の点は系列ごとに少しずらして重なりを避ける
  const zeroX = (k: number) =>
    series.length <= 1 ? gutterX + GUTTER_W / 2 : gutterX + 7 + (k * (GUTTER_W - 14)) / (series.length - 1);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top - TOP;
    const row = Math.floor(y / ROW_H);
    if (row < 0 || row >= n) setHover(null);
    else setHover({ row, x: e.clientX - rect.left });
  };

  const tooltipLeft = hover ? Math.min(Math.max(hover.x + 14, 0), Math.max(0, width - 240)) : 0;
  const tooltipFlip = hover !== null && hover.x + 14 + 230 > width;

  return (
    <div className="lc-wrap" ref={wrapRef}>
      {width > 0 && (
        <svg
          className="lc"
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {/* ホバー中の行 */}
          {hover && <rect className="lc-hoverband" x={0} y={TOP + hover.row * ROW_H} width={width} height={ROW_H} rx={4} />}

          {/* 0 欄 */}
          <rect className="lc-gutter" x={gutterX} y={TOP} width={GUTTER_W} height={n * ROW_H} rx={4} />
          <text className="lc-tick" x={gutterX + GUTTER_W / 2} y={TOP + n * ROW_H + 18} textAnchor="middle">
            0
          </text>

          {/* 桁ごとの目盛り線 */}
          {decades.map((e, i) => {
            const x = xOf(10 ** e);
            return (
              <g key={e}>
                <line className="lc-grid" x1={x} y1={TOP} x2={x} y2={TOP + n * ROW_H} />
                {(i % labelEvery === 0 || e === hi) && (
                  <text className="lc-tick" x={x} y={TOP + n * ROW_H + 18} textAnchor={e === hi ? 'end' : 'middle'}>
                    {decadeLabel(e)}
                  </text>
                )}
              </g>
            );
          })}

          {/* 行ラベル */}
          {rows.map((r, i) => (
            <text
              key={r.label}
              className={`lc-rowlabel${allZero[i] ? ' lc-muted' : ''}${hover?.row === i ? ' lc-strong' : ''}`}
              x={labelW}
              y={yOf(i)}
              textAnchor="end"
              dominantBaseline="central"
            >
              {r.label}
            </text>
          ))}

          {/* 系列 */}
          {series.map((s) => {
            // 0 で途切れる折れ線
            const segs: string[] = [];
            let cur: string[] = [];
            s.values.forEach((v, i) => {
              if (v > 0) cur.push(`${xOf(v).toFixed(1)},${yOf(i).toFixed(1)}`);
              else {
                if (cur.length > 1) segs.push(cur.join(' '));
                cur = [];
              }
            });
            if (cur.length > 1) segs.push(cur.join(' '));
            return (
              <g key={s.key} className={s.colorClass}>
                {segs.map((pts, k) => (
                  <polyline key={k} className={`lc-line${s.dashed ? ' lc-dashed' : ''}`} points={pts} />
                ))}
                {s.ci &&
                  s.values.map((v, i) =>
                    v > 0 && s.ci![i] > 0 ? (
                      <line
                        key={`ci${i}`}
                        className="lc-ci"
                        x1={xOf(Math.max(floorV, v - s.ci![i]))}
                        x2={xOf(Math.min(1, v + s.ci![i]))}
                        y1={yOf(i)}
                        y2={yOf(i)}
                      />
                    ) : null,
                  )}
              </g>
            );
          })}
          {/* 点は線の上に描く */}
          {series.map((s, k) => (
            <g key={`${s.key}-dots`} className={s.colorClass}>
              {s.values.map((v, i) =>
                v > 0 ? (
                  <Marker key={i} shape={s.shape} cx={xOf(v)} cy={yOf(i)} className="lc-dot" />
                ) : (
                  <Marker key={i} shape={s.shape} cx={zeroX(k)} cy={yOf(i)} r={3.5} className="lc-dot-zero" />
                ),
              )}
            </g>
          ))}
        </svg>
      )}

      {hover && (
        <div
          className="lc-tooltip"
          style={{
            top: TOP + (hover.row + 1) * ROW_H + 4,
            left: tooltipFlip ? undefined : tooltipLeft,
            right: tooltipFlip ? 8 : undefined,
          }}
          role="presentation"
        >
          <div className="lc-tooltip-title">{rows[hover.row].label}</div>
          {series.map((s) => (
            <div key={s.key} className="lc-tooltip-row">
              <SeriesKey s={s} />
              <strong>{formatValue(s.values[hover.row])}</strong>
              {s.ci && s.values[hover.row] > 0 && <span className="muted">±{formatValue(s.ci[hover.row])}</span>}
              {series.length > 1 && <span className="lc-tooltip-name">{s.name}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** ≥2 系列のときの凡例 */
export function Legend({ series }: { series: ChartSeries[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="lc-legend">
      {series.map((s) => (
        <li key={s.key}>
          <SeriesKey s={s} />
          <span>{s.name}</span>
        </li>
      ))}
    </ul>
  );
}
