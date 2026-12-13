import { useEffect, useMemo, useRef, useState } from 'react';
import { NUM_CARDS, setSize } from '../core/cards';
import { CATEGORIES } from '../core/categories';
import { type DeckConfig, deckSize, deckToTypes, standardDeck } from '../core/deck';
import { MAX_HAND } from '../core/evaluate';
import { spaceSize } from '../core/exact';
import { AUTO_EXACT_LIMIT_MS, defaultThreads, estimateExactMs, estimateMonteCarloMs } from '../core/plan';
import { type CalcResult, CancelledError, type Method, type RunningCalc, startCalculation } from '../worker/runner';
import { CalcPanel, type MethodChoice, SAMPLE_OPTIONS } from './CalcPanel';
import { ConcreteGrid } from './ConcreteGrid';
import { RangeCards } from './RangeCards';
import { Compare } from './Compare';
import { Results } from './Results';
import { MAX_SAVED, type SavedResult, describeDeck, loadSaved, nextColor, storeSaved } from './saved';

const STORAGE_KEY = 'pokalc:v1';

interface Saved {
  deck: DeckConfig;
  handSize: number;
  method: MethodChoice;
  samples: number;
}

function load(): Saved {
  const fallback: Saved = { deck: standardDeck(), handSize: 5, method: 'auto', samples: 10_000_000 };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const s = JSON.parse(raw) as Partial<Saved>;
    const deck = s.deck;
    const okDeck =
      deck &&
      Array.isArray(deck.concrete) &&
      deck.concrete.length === NUM_CARDS &&
      deck.concrete.every((c) => Number.isInteger(c) && c >= 0) &&
      Array.isArray(deck.ranges) &&
      deck.ranges.every((r) => Array.isArray(r.set) && r.set.length === 4 && Number.isInteger(r.count) && r.count > 0);
    return {
      deck: okDeck ? deck : fallback.deck,
      handSize: Number.isInteger(s.handSize) && s.handSize! >= 1 && s.handSize! <= MAX_HAND ? s.handSize! : fallback.handSize,
      method: s.method === 'exact' || s.method === 'montecarlo' || s.method === 'auto' ? s.method : fallback.method,
      samples: SAMPLE_OPTIONS.includes(s.samples!) ? s.samples! : fallback.samples,
    };
  } catch {
    return fallback;
  }
}

const CONCRETE_PRESETS: { label: string; make: () => number[] }[] = [
  { label: '標準 52 枚', make: () => new Array(NUM_CARDS).fill(1) },
  { label: 'ショート 36 枚 (6〜A)', make: () => Array.from({ length: NUM_CARDS }, (_, id) => (id % 13 >= 4 ? 1 : 0)) },
  { label: '2 デッキ 104 枚', make: () => new Array(NUM_CARDS).fill(2) },
  { label: '空にする', make: () => new Array(NUM_CARDS).fill(0) },
];

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface CurrentResult {
  data: CalcResult;
  /** 計算時の設定のキー (設定変更の検出用) */
  key: string;
  id: string;
  /** 計算に使ったデッキ */
  deck: DeckConfig;
}

const configKey = (deck: DeckConfig, n: number) =>
  JSON.stringify([deck.concrete, deck.ranges.map((r) => [r.set, r.count]), n]);

export function App() {
  const initial = useMemo(load, []);
  const [deck, setDeck] = useState<DeckConfig>(initial.deck);
  const [handSize, setHandSize] = useState(initial.handSize);
  const [method, setMethod] = useState<MethodChoice>(initial.method);
  const [samples, setSamples] = useState(initial.samples);
  const [running, setRunning] = useState<{ progress: number; method: Method } | null>(null);
  const [result, setResult] = useState<CurrentResult | null>(null);
  const [saved, setSaved] = useState<SavedResult[]>(loadSaved);
  const [error, setError] = useState<string | null>(null);
  const calcRef = useRef<RunningCalc | null>(null);
  const threads = useMemo(defaultThreads, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ deck, handSize, method, samples } satisfies Saved));
  }, [deck, handSize, method, samples]);

  useEffect(() => storeSaved(saved), [saved]);

  useEffect(() => () => calcRef.current?.cancel(), []);

  const types = useMemo(() => deckToTypes(deck), [deck]);
  const nCards = deckSize(deck);
  const nConcrete = deck.concrete.reduce((a, b) => a + b, 0);
  const size = useMemo(() => (nCards >= handSize ? spaceSize(types, handSize) : null), [types, handSize, nCards]);
  const exactMs = size ? estimateExactMs(size, threads) : 0;
  const mcMs = estimateMonteCarloMs(samples, threads);
  const resolved: Method = method === 'auto' ? (exactMs <= AUTO_EXACT_LIMIT_MS ? 'exact' : 'montecarlo') : method;

  const run = () => {
    if (running) return;
    setError(null);
    const key = configKey(deck, handSize);
    const runDeck = deck;
    const calc = startCalculation({
      types,
      handSize,
      method: resolved,
      samples,
      threads,
      onProgress: (progress) => setRunning((r) => (r ? { ...r, progress } : r)),
    });
    calcRef.current = calc;
    setRunning({ progress: 0, method: resolved });
    calc.promise
      .then((data) => setResult({ data, key, id: newId(), deck: runDeck }))
      .catch((e: unknown) => {
        if (!(e instanceof CancelledError)) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        calcRef.current = null;
        setRunning(null);
      });
  };

  const cancel = () => calcRef.current?.cancel();

  // ---- 結果の一時保存と比較
  const currentSaved = result !== null && saved.some((s) => s.resultId === result.id);
  const saveState: 'can' | 'saved' | 'full' = currentSaved ? 'saved' : saved.length >= MAX_SAVED ? 'full' : 'can';
  const saveCurrent = () => {
    if (!result || saveState !== 'can') return;
    setSaved((list) => [
      ...list,
      { id: newId(), name: describeDeck(result.deck), color: nextColor(list), deck: result.deck, result: result.data, resultId: result.id },
    ]);
  };
  const renameSaved = (id: string, name: string) => setSaved((list) => list.map((s) => (s.id === id ? { ...s, name } : s)));
  const removeSaved = (id: string) => setSaved((list) => list.filter((s) => s.id !== id));
  const baselineSaved = (id: string) =>
    setSaved((list) => {
      const target = list.find((s) => s.id === id);
      return target ? [target, ...list.filter((s) => s.id !== id)] : list;
    });
  const loadSavedDeck = (id: string) => {
    const s = saved.find((x) => x.id === id);
    if (!s || running) return;
    setDeck(s.deck);
    setHandSize(s.result.handSize);
    setResult({ data: s.result, key: configKey(s.deck, s.result.handSize), id: s.resultId, deck: s.deck });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const rangeCount = deck.ranges.reduce((a, r) => a + (setSize(r.set) > 0 ? r.count : 0), 0);

  return (
    <div className="app">
      <header className="app-header">
        <h1>pokalc</h1>
        <p>拡張デッキ対応 ポーカー役確率計算機 — カードの増減、範囲カード、手札 1〜7 枚</p>
      </header>

      <main className="layout">
        <div className="col">
          <section className="panel">
            <div className="panel-head">
              <h2>通常カード</h2>
              <span className="muted">{nConcrete} 枚</span>
            </div>
            <div className="presets">
              {CONCRETE_PRESETS.map((p) => (
                <button key={p.label} type="button" className="chip" onClick={() => setDeck({ ...deck, concrete: p.make() })}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="table-wrap">
              <ConcreteGrid counts={deck.concrete} onChange={(concrete) => setDeck({ ...deck, concrete })} />
            </div>
            <p className="muted small">
              カードをクリックで +1、右クリック (または Shift+クリック) で −1。行・列の ＋/− でスートやランクをまとめて増減できます。
            </p>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>範囲カード</h2>
              <span className="muted">{rangeCount} 枚</span>
            </div>
            <p className="muted small">
              1 枚で「指定した範囲の中から好きなカード 1 枚」として扱えるカードです。役は最も強くなるように選ばれたものとして判定します。
            </p>
            <RangeCards ranges={deck.ranges} onChange={(ranges) => setDeck({ ...deck, ranges })} />
          </section>
        </div>

        <div className="col">
          <CalcPanel
            handSize={handSize}
            onHandSize={setHandSize}
            method={method}
            onMethod={setMethod}
            samples={samples}
            onSamples={setSamples}
            deckSize={nCards}
            size={size}
            exactMs={exactMs}
            mcMs={mcMs}
            resolved={resolved}
            threads={threads}
            running={running}
            error={error}
            onRun={run}
            onCancel={cancel}
          />
          {result ? (
            <Results
              result={result.data}
              stale={result.key !== configKey(deck, handSize)}
              saveState={saveState}
              savedCount={saved.length}
              onSave={saveCurrent}
            />
          ) : (
            <section className="panel placeholder">
              <p className="muted">デッキと手札の枚数を決めて「計算する」を押してください。</p>
            </section>
          )}
        </div>
      </main>

      {saved.length > 0 && (
        <Compare
          saved={saved}
          current={result && !currentSaved ? { result: result.data, deck: result.deck } : null}
          canSaveCurrent={saveState === 'can'}
          onSaveCurrent={saveCurrent}
          onRename={renameSaved}
          onRemove={removeSaved}
          onLoad={loadSavedDeck}
          onBaseline={baselineSaved}
          onClear={() => setSaved([])}
        />
      )}

      <section className="panel rules">
        <h2>判定ルール</h2>
        <ul className="small">
          <li>役の強さ: {[...CATEGORIES].reverse().map((c) => c.name).join(' > ')}</li>
          <li>手札が 6〜7 枚のときは、その中で最も強い 5 枚の組み合わせで判定します。5 枚未満ではストレート・フラッシュ・フルハウス系は成立しません。</li>
          <li>A は 2 の下にも使えます (A-2-3-4-5)。K-A-2 のような回り込みはストレートになりません。</li>
          <li>同じカードが複数枚あってもかまいません (同一カード 2 枚はペア)。範囲カードは手札内の他のカードと同じカードにもなれます。</li>
          <li>確率は「デッキからランダムに n 枚引いたとき、手札の最高役がその役になる確率」です。</li>
        </ul>
      </section>
    </div>
  );
}
