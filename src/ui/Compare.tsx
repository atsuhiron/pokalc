import { useState } from 'react';
import type { DeckConfig } from '../core/deck';
import type { CalcResult } from '../worker/runner';
import { fmtCompact, fmtPercent } from './format';
import { type ChartSeries, Legend, LineChart, SeriesKey } from './LineChart';
import { ValueModeToggle } from './Results';
import { MAX_SAVED, type SavedResult, describeDeck } from './saved';
import { ROWS, type ValueMode, rowCi, rowValues } from './series';

interface Props {
  saved: SavedResult[];
  /** 未保存の現在の結果 (無ければ null) */
  current: { result: CalcResult; deck: DeckConfig } | null;
  canSaveCurrent: boolean;
  onSaveCurrent: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onLoad: (id: string) => void;
  onBaseline: (id: string) => void;
  onClear: () => void;
}

interface Column {
  key: string;
  saved: SavedResult | null;
  result: CalcResult;
  deck: DeckConfig;
  series: ChartSeries;
}

function fmtDiff(v: number, base: number): string {
  const pt = (v - base) * 100;
  if (Math.abs(pt) < 1e-12) return '±0';
  const sign = pt > 0 ? '+' : '−';
  const a = Math.abs(pt);
  const num = a >= 1 ? a.toFixed(2) : Number(a.toPrecision(3)).toString();
  let s = `${sign}${num}pt`;
  if (base > 0) {
    const r = v / base;
    s += ` (×${r >= 100 ? Math.round(r).toString() : r >= 10 ? r.toFixed(1) : r.toFixed(2)})`;
  }
  return s;
}

function methodLabel(r: CalcResult): string {
  return r.method === 'exact' ? '厳密' : `MC ${fmtCompact(r.denominator)}回`;
}

export function Compare(p: Props) {
  const [mode, setMode] = useState<ValueMode>('prob');
  const [showDiff, setShowDiff] = useState(true);

  const columns: Column[] = p.saved.map((s) => {
    const values = rowValues(s.result, mode);
    return {
      key: s.id,
      saved: s,
      result: s.result,
      deck: s.deck,
      series: {
        key: s.id,
        name: s.name || '(名前なし)',
        colorClass: `series-${s.color}`,
        shape: s.color,
        values,
        ci: rowCi(s.result, values),
      },
    };
  });
  if (p.current) {
    const values = rowValues(p.current.result, mode);
    columns.push({
      key: 'current',
      saved: null,
      result: p.current.result,
      deck: p.current.deck,
      series: {
        key: 'current',
        name: '現在の結果（未保存）',
        colorClass: 'series-none',
        shape: 0,
        values,
        ci: rowCi(p.current.result, values),
        dashed: true,
      },
    });
  }
  const series = columns.map((c) => c.series);

  return (
    <section className="panel compare" id="compare" aria-labelledby="compare-title">
      <div className="panel-head compare-head">
        <h2 id="compare-title">比較</h2>
        <span className="muted small">保存 {p.saved.length} / {MAX_SAVED} 件（このタブを閉じると消えます）</span>
        <span className="spacer" />
        <ValueModeToggle mode={mode} onChange={setMode} />
        <button type="button" className="ghost small-btn" onClick={p.onClear}>全て削除</button>
      </div>

      <Legend series={series} />
      <LineChart
        rows={ROWS.map((c) => ({ label: c.name }))}
        series={series}
        formatValue={fmtPercent}
        ariaLabel={`保存した結果ごとの、役の${mode === 'prob' ? '確率' : '「この役以上」の確率'}を重ねた折れ線グラフ (対数目盛り)`}
      />
      <p className="muted small">
        横軸は対数目盛りです。確率 0 の役は左端の「0」欄に白抜きの点で示します。
        {series.some((s) => s.ci) && ' モンテカルロの結果は横線で 95% 信頼区間を示します。'}
      </p>

      <div className="compare-table-head">
        <h3>数値</h3>
        <label className="check">
          <input type="checkbox" checked={showDiff} onChange={(e) => setShowDiff(e.target.checked)} />
          左端 (基準) との差を表示
        </label>
      </div>
      <div className="table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col" className="row-head">役</th>
              {columns.map((c, i) => (
                <th scope="col" key={c.key} className="cmp-col">
                  <div className="cmp-name">
                    <SeriesKey s={c.series} />
                    {c.saved ? (
                      <input
                        className="name-input"
                        value={c.saved.name}
                        onChange={(e) => p.onRename(c.saved!.id, e.target.value)}
                        aria-label="保存名"
                        title={c.saved.name}
                      />
                    ) : (
                      <span className="name-current">現在の結果（未保存）</span>
                    )}
                  </div>
                  <div className="cmp-meta">
                    {!c.saved && <span className="cmp-deck" title={describeDeck(c.deck)}>{describeDeck(c.deck)}</span>}
                    {c.result.deckSize}枚から{c.result.handSize}枚 ／ {methodLabel(c.result)}
                    {showDiff && i === 0 && <span className="base-tag">基準</span>}
                  </div>
                  <div className="cmp-actions">
                    {c.saved ? (
                      <>
                        {i > 0 && (
                          <button type="button" onClick={() => p.onBaseline(c.saved!.id)} title="この列を左端 (基準) に移動">
                            基準にする
                          </button>
                        )}
                        <button type="button" onClick={() => p.onLoad(c.saved!.id)} title="このデッキと手札枚数を編集画面に読み込む">
                          読み込む
                        </button>
                        <button type="button" className="danger" onClick={() => p.onRemove(c.saved!.id)} aria-label={`${c.saved.name} を削除`}>
                          削除
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={p.onSaveCurrent} disabled={!p.canSaveCurrent}>
                        保存する
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((cat, r) => {
              const rowVals = columns.map((c) => c.series.values[r]);
              const allZero = rowVals.every((v) => v === 0);
              return (
                <tr key={cat.id} className={allZero ? 'zero' : undefined}>
                  <th scope="row" className="row-head" title={cat.description}>
                    <span className="cat-name">{cat.name}</span>
                    <span className="cat-en">{cat.en}</span>
                  </th>
                  {columns.map((c, i) => (
                    <td key={c.key} className="cmp-cell">
                      <div className="cmp-val">{fmtPercent(rowVals[i])}</div>
                      {showDiff && i > 0 && !allZero && <div className="cmp-diff">{fmtDiff(rowVals[i], rowVals[0])}</div>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {showDiff && <p className="muted small">差は「ポイント (×倍率)」で、左端の列に対する値です。</p>}
    </section>
  );
}
