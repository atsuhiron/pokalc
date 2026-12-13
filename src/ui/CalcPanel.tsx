import { MAX_HAND } from '../core/evaluate';
import type { SpaceSize } from '../core/exact';
import type { Method } from '../worker/runner';
import { fmtCompact, fmtInt, fmtMs } from './format';

export type MethodChoice = 'auto' | Method;

export const SAMPLE_OPTIONS = [1_000_000, 10_000_000, 100_000_000, 1_000_000_000];

interface Props {
  handSize: number;
  onHandSize: (n: number) => void;
  method: MethodChoice;
  onMethod: (m: MethodChoice) => void;
  samples: number;
  onSamples: (s: number) => void;
  deckSize: number;
  size: SpaceSize | null;
  exactMs: number;
  mcMs: number;
  resolved: Method;
  threads: number;
  running: { progress: number; method: Method } | null;
  error: string | null;
  onRun: () => void;
  onCancel: () => void;
}

export function CalcPanel(p: Props) {
  const tooSmall = p.deckSize < p.handSize;
  return (
    <section className="panel calc">
      <div className="panel-head">
        <h2>計算</h2>
      </div>

      <fieldset className="field">
        <legend>手札の枚数</legend>
        <div className="segmented" role="radiogroup" aria-label="手札の枚数">
          {Array.from({ length: MAX_HAND }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={p.handSize === n}
              className={p.handSize === n ? 'on' : ''}
              onClick={() => p.onHandSize(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="muted small">
          {p.handSize > 5
            ? `${p.handSize} 枚のうち最も強くなる 5 枚で役を判定します。`
            : p.handSize < 5
              ? `5 枚未満ではストレート・フラッシュ系の役は成立しません。`
              : '5 枚で役を判定します。'}
        </p>
      </fieldset>

      <fieldset className="field">
        <legend>計算方法</legend>
        <div className="radios">
          <label>
            <input type="radio" name="method" checked={p.method === 'auto'} onChange={() => p.onMethod('auto')} />
            自動 <span className="muted small">（現在: {p.resolved === 'exact' ? '厳密計算' : 'モンテカルロ'}）</span>
          </label>
          <label>
            <input type="radio" name="method" checked={p.method === 'exact'} onChange={() => p.onMethod('exact')} />
            厳密計算（全組み合わせを列挙）
          </label>
          <label>
            <input type="radio" name="method" checked={p.method === 'montecarlo'} onChange={() => p.onMethod('montecarlo')} />
            モンテカルロ（ランダムに引いて推定）
          </label>
        </div>
        <label className="inline-field">
          試行回数
          <select value={p.samples} onChange={(e) => p.onSamples(Number(e.target.value))}>
            {SAMPLE_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {fmtCompact(s)} 回
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <dl className="facts">
        <dt>デッキ</dt>
        <dd>{fmtInt(p.deckSize)} 枚</dd>
        <dt>組み合わせ総数</dt>
        <dd>{p.size ? `${fmtInt(p.size.total)} 通り` : '—'}</dd>
        <dt>厳密計算の列挙数</dt>
        <dd>
          {p.size ? `${fmtCompact(p.size.leaves)}（うち範囲カード入り ${fmtCompact(p.size.rangeLeaves)}）` : '—'}
        </dd>
        <dt>推定時間</dt>
        <dd>
          {p.size ? `厳密 約 ${fmtMs(p.exactMs)} ／ モンテカルロ 約 ${fmtMs(p.mcMs)}` : '—'}
          <span className="muted small">（{p.threads} スレッド）</span>
        </dd>
      </dl>

      {tooSmall && <p className="error small">デッキの枚数が手札の枚数より少ないため計算できません。</p>}
      {p.error && <p className="error small">{p.error}</p>}

      {p.running ? (
        <div className="run-row">
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.running.progress * 100)}>
            <div className="progress-bar" style={{ width: `${p.running.progress * 100}%` }} />
            <span className="progress-text">
              {p.running.method === 'exact' ? '全列挙中' : 'シミュレーション中'} {(p.running.progress * 100).toFixed(1)}%
            </span>
          </div>
          <button type="button" className="ghost" onClick={p.onCancel}>中止</button>
        </div>
      ) : (
        <button type="button" className="primary run" onClick={p.onRun} disabled={tooSmall}>
          計算する
        </button>
      )}
    </section>
  );
}
