import { useState } from 'react';
import type { CalcResult } from '../worker/runner';
import { fmtInt, fmtMs, fmtOdds, fmtPercent } from './format';
import { LineChart } from './LineChart';
import { ROWS, type ValueMode, rowCi, rowValues } from './series';

interface Props {
  result: CalcResult;
  stale: boolean;
  saveState: 'can' | 'saved' | 'full';
  savedCount: number;
  onSave: () => void;
}

export function ValueModeToggle({ mode, onChange }: { mode: ValueMode; onChange: (m: ValueMode) => void }) {
  return (
    <div className="segmented small-seg" role="radiogroup" aria-label="グラフに表示する値">
      <button type="button" role="radio" aria-checked={mode === 'prob'} className={mode === 'prob' ? 'on' : ''} onClick={() => onChange('prob')}>
        確率
      </button>
      <button type="button" role="radio" aria-checked={mode === 'cum'} className={mode === 'cum' ? 'on' : ''} onClick={() => onChange('cum')}>
        この役以上
      </button>
    </div>
  );
}

export function Results({ result, stale, saveState, savedCount, onSave }: Props) {
  const { counts, denominator, method } = result;
  const isMc = method === 'montecarlo';
  const [mode, setMode] = useState<ValueMode>('prob');
  const probs = rowValues(result, 'prob');
  const cums = rowValues(result, 'cum');
  const probCi = rowCi(result, probs);
  const chartValues = mode === 'prob' ? probs : cums;

  return (
    <section className={`panel results${stale ? ' stale' : ''}`} aria-live="polite">
      <div className="panel-head">
        <h2>結果</h2>
        <span className={`badge ${isMc ? 'badge-mc' : 'badge-exact'}`}>{isMc ? 'モンテカルロ' : '厳密計算'}</span>
        <span className="spacer" />
        {savedCount > 0 && (
          <a className="small" href="#compare">
            比較を見る ({savedCount})
          </a>
        )}
        <button
          type="button"
          className="ghost small-btn"
          onClick={onSave}
          disabled={saveState !== 'can'}
          title={saveState === 'full' ? '保存できるのは 8 件までです。比較から削除してください。' : '結果を一時保存して、他のデッキの結果と並べて比較します'}
        >
          {saveState === 'saved' ? '✓ 保存済み' : '保存して比較'}
        </button>
      </div>
      {stale && <p className="warn small">設定が変更されています。この結果は変更前のデッキ・手札枚数のものです。</p>}
      <p className="muted small">
        デッキ {fmtInt(result.deckSize)} 枚から {result.handSize} 枚を引いた場合
        {isMc ? ` ／ ${fmtInt(denominator)} 回試行` : ` ／ 全 ${fmtInt(denominator)} 通り`} ／ {fmtMs(result.elapsedMs)}（
        {result.threads} スレッド{result.engine === 'wasm' ? '・wasm' : result.engine === 'js' ? '・JS' : ''}）
      </p>

      <div className="chart-head">
        <ValueModeToggle mode={mode} onChange={setMode} />
        <span className="muted small">横軸は対数目盛り</span>
      </div>
      <LineChart
        rows={ROWS.map((c) => ({ label: c.name }))}
        series={[
          {
            key: 'result',
            name: '結果',
            colorClass: 'series-0',
            shape: 0,
            values: chartValues,
            ci: rowCi(result, chartValues),
          },
        ]}
        formatValue={fmtPercent}
        ariaLabel={`役ごとの${mode === 'prob' ? '確率' : '「この役以上」の確率'}の折れ線グラフ (対数目盛り)`}
      />

      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr>
              <th scope="col">役</th>
              <th scope="col" className="num">確率</th>
              <th scope="col" className="num">{isMc ? '出現回数' : '組み合わせ数'}</th>
              <th scope="col" className="num">頻度</th>
              <th scope="col" className="num">この役以上</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((cat, i) => {
              const p = probs[i];
              const zero = counts[cat.id] === 0;
              return (
                <tr key={cat.id} className={zero ? 'zero' : undefined}>
                  <th scope="row" title={cat.description}>
                    <span className="cat-name">{cat.name}</span>
                    <span className="cat-en">{cat.en}</span>
                  </th>
                  <td className="num prob">
                    {fmtPercent(p)}
                    {probCi && !zero && <span className="ci">±{fmtPercent(probCi[i])}</span>}
                  </td>
                  <td className="num">{fmtInt(counts[cat.id])}</td>
                  <td className="num">{fmtOdds(p)}</td>
                  <td className="num">{fmtPercent(cums[i])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {isMc && (
        <p className="muted small">
          ± とグラフの横線は 95% 信頼区間です。出現回数 0 の役も確率が 0 とは限りません。
        </p>
      )}
    </section>
  );
}
