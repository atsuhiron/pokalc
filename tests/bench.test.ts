/**
 * TS 版と wasm 版の速度比較 (1 スレッド)。通常のテストでは走らない。
 *   BENCH=1 npx vitest run tests/bench.test.ts
 */
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { fullSet, parseCardSet } from '../src/core/cards';
import { NUM_CATS } from '../src/core/categories';
import { type CardType, type DeckConfig, deckToTypes, standardDeck } from '../src/core/deck';
import { ExactEnumerator, makeExactTasks, spaceSize } from '../src/core/exact';
import { MonteCarlo } from '../src/core/montecarlo';
import { WasmEngine } from '../src/core/wasm';

const S = (t: string) => {
  const r = parseCardSet(t);
  if (!r.ok) throw new Error(r.error);
  return r.set;
};

function withRanges(ranges: [string, number][]): DeckConfig {
  const d = standardDeck();
  ranges.forEach(([t, count], i) => d.ranges.push({ id: String(i), set: t === '*' ? fullSet() : S(t), count }));
  return d;
}

const best = (f: () => void, reps = 3) => {
  let b = Infinity;
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now();
    f();
    b = Math.min(b, performance.now() - t0);
  }
  return b;
};

describe.skipIf(!process.env.BENCH)('bench', () => {
  it('exact / monte carlo', async () => {
    const eng = await WasmEngine.create(readFileSync(new URL('../src/core/engine.wasm', import.meta.url)));
    const rows: Record<string, string | number>[] = [];
    const exact = (name: string, types: CardType[], n: number) => {
      const tasks = makeExactTasks(types, n);
      const leaves = spaceSize(types, n).leaves;
      const js = new ExactEnumerator(types, n);
      const tJs = best(() => {
        const c = new Float64Array(NUM_CATS);
        for (const t of tasks) js.runTask(t, c);
      });
      eng.initExact(types, n);
      const tWa = best(() => {
        const c = new Float64Array(NUM_CATS);
        for (const t of tasks) eng.runTask(t, c);
      });
      rows.push({ case: name, leaves, 'TS ms': Math.round(tJs), 'wasm ms': Math.round(tWa), speedup: (tJs / tWa).toFixed(2) });
    };
    const mc = (name: string, types: CardType[], n: number, samples: number) => {
      const js = new MonteCarlo(types, n, 1);
      const tJs = best(() => js.run(samples, new Float64Array(NUM_CATS)));
      eng.initMonteCarlo(types, n, 1);
      const tWa = best(() => eng.runMonteCarlo(samples, new Float64Array(NUM_CATS)));
      rows.push({ case: name, leaves: samples, 'TS ms': Math.round(tJs), 'wasm ms': Math.round(tWa), speedup: (tJs / tWa).toFixed(2) });
    };
    const std = deckToTypes(standardDeck());
    const jokers = deckToTypes(withRanges([['*', 2]]));
    const mixed = deckToTypes(withRanges([['*', 2], ['S3-10', 1], ['[HD]K', 1]]));
    exact('exact 通常 52 枚 7 枚', std, 7);
    exact('exact ジョーカー2 6 枚', jokers, 6);
    exact('exact ジョーカー2+範囲2 6 枚', mixed, 6);
    mc('MC 通常 7 枚', std, 7, 3_000_000);
    mc('MC ジョーカー2+範囲2 7 枚', mixed, 7, 3_000_000);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(process.env.BENCH_OUT ?? "bench.json", JSON.stringify(rows, null, 1));
  }, 600_000);
});
