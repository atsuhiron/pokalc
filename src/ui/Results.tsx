import { CATEGORIES } from '../core/categories';
import type { CalcResult } from '../worker/runner';
import { fmtInt, fmtMs, fmtOdds, fmtPercent } from './format';

interface Props {
  result: CalcResult;
  stale: boolean;
}

export function Results({ result, stale }: Props) {
  const { counts, denominator, method } = result;
  const probs = counts.map((c) => c / denominator);
  const maxP = Math.max(...probs);
  const isMc = method === 'montecarlo';
  // 強い順に並べる
  const rows = [...CATEGORIES].reverse();
  let cumulative = 0;

  return (
    <section className={`panel results${stale ? ' stale' : ''}`} aria-live="polite">
      <div className="panel-head">
        <h2>結果</h2>
        <span className={`badge ${isMc ? 'badge-mc' : 'badge-exact'}`}>{isMc ? 'モンテカルロ' : '厳密計算'}</span>
      </div>
      {stale && <p className="warn small">設定が変更されています。この結果は変更前のデッキ・手札枚数のものです。</p>}
      <p className="muted small">
        デッキ {fmtInt(result.deckSize)} 枚から {result.handSize} 枚を引いた場合
        {isMc
          ? ` ／ ${fmtInt(denominator)} 回試行`
          : ` ／ 全 ${fmtInt(denominator)} 通り`}
        {' '}／ {fmtMs(result.elapsedMs)}（{result.threads} スレッド）
      </p>
      <div className="table-wrap">
        <table className="results-table">
          <thead>
            <tr>
              <th scope="col">役</th>
              <th scope="col" className="num">確率</th>
              <th scope="col" className="bar-col"><span className="sr-only">確率のバー</span></th>
              <th scope="col" className="num">{isMc ? '出現回数' : '組み合わせ数'}</th>
              <th scope="col" className="num">頻度</th>
              <th scope="col" className="num">この役以上</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((cat) => {
              const p = probs[cat.id];
              cumulative += p;
              const ci = isMc ? 1.96 * Math.sqrt((p * (1 - p)) / denominator) : 0;
              const zero = counts[cat.id] === 0;
              const width = maxP > 0 ? (p / maxP) * 100 : 0;
              return (
                <tr key={cat.id} className={zero ? 'zero' : undefined}>
                  <th scope="row" title={cat.description}>
                    <span className="cat-name">{cat.name}</span>
                    <span className="cat-en">{cat.en}</span>
                  </th>
                  <td className="num prob">
                    {fmtPercent(p)}
                    {isMc && !zero && <span className="ci">±{fmtPercent(ci)}</span>}
                  </td>
                  <td className="bar-col">
                    <div className="bar-track" title={`${cat.name}: ${fmtPercent(p)}`}>
                      {width > 0 && <div className="bar" style={{ width: `max(2px, ${width}%)` }} />}
                    </div>
                  </td>
                  <td className="num">{fmtInt(counts[cat.id])}</td>
                  <td className="num">{fmtOdds(p)}</td>
                  <td className="num">{fmtPercent(Math.min(1, cumulative))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {isMc && <p className="muted small">± は 95% 信頼区間の半幅です。出現回数 0 の役も確率が 0 とは限りません。</p>}
    </section>
  );
}
