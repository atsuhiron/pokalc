import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NUM_CARDS, cardId, emptySet, fullSet, parseCardSet } from '../src/core/cards';
import { NUM_CATS } from '../src/core/categories';
import { type DeckConfig, deckToTypes, standardDeck } from '../src/core/deck';
import { ExactEnumerator, binom, makeExactTasks } from '../src/core/exact';
import { MonteCarlo, Rng } from '../src/core/montecarlo';
import { WasmEngine } from '../src/core/wasm';

const wasmBytes = readFileSync(new URL('../src/core/engine.wasm', import.meta.url));

function randomDeck(rng: Rng): DeckConfig {
  const concrete = new Array<number>(NUM_CARDS).fill(0);
  const ranks = [rng.int(13), rng.int(13), rng.int(13), 8, 9, 10, 11, 12];
  const nConcrete = 5 + rng.int(40);
  for (let i = 0; i < nConcrete; i++) concrete[cardId(rng.int(4), ranks[rng.int(ranks.length)])]++;
  const ranges = [];
  const nRanges = rng.int(4);
  for (let i = 0; i < nRanges; i++) {
    let set: number[];
    switch (rng.int(3)) {
      case 0: set = fullSet(); break;
      case 1: set = emptySet(); set[rng.int(4)] = rng.next() & 0x1fff; break;
      default: set = [rng.next() & 0x1fff, rng.next() & 0x1fff, 0, 0];
    }
    ranges.push({ id: String(i), set, count: 1 + rng.int(3) });
  }
  return { concrete, ranges };
}

describe('wasm エンジン', () => {
  it('厳密計算が TS 版と一致する (進捗の合計も)', async () => {
    const eng = await WasmEngine.create(wasmBytes);
    const rng = new Rng(11);
    let checked = 0;
    for (let i = 0; i < 80; i++) {
      const types = deckToTypes(randomDeck(rng));
      const N = types.reduce((a, t) => a + t.count, 0);
      const n = Math.min(N, 1 + rng.int(7));
      if (binom(N, n) > 3e6) continue;
      const ts = new Float64Array(NUM_CATS);
      const js = new ExactEnumerator(types, n);
      eng.initExact(types, n);
      const wa = new Float64Array(NUM_CATS);
      let jsLeaves = 0;
      let waLeaves = 0;
      let waProgress = 0;
      for (const task of makeExactTasks(types, n)) {
        jsLeaves += js.runTask(task, ts);
        waLeaves += eng.runTask(task, wa, (d) => (waProgress += d));
      }
      expect(Array.from(wa)).toEqual(Array.from(ts));
      expect(waLeaves).toBe(jsLeaves);
      expect(waProgress).toBe(waLeaves);
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('モンテカルロが同じシードで TS 版と完全に一致する', async () => {
    const eng = await WasmEngine.create(wasmBytes);
    const deck = standardDeck();
    const r = parseCardSet('S3-10');
    if (!r.ok) throw new Error(r.error);
    deck.ranges.push({ id: 'j', set: fullSet(), count: 2 }, { id: 'r', set: r.set, count: 3 });
    for (const n of [1, 5, 7]) {
      const types = deckToTypes(deck);
      const ts = new Float64Array(NUM_CATS);
      new MonteCarlo(types, n, 99).run(200_000, ts);
      eng.initMonteCarlo(types, n, 99);
      const wa = new Float64Array(NUM_CATS);
      eng.runMonteCarlo(150_000, wa);
      eng.runMonteCarlo(50_000, wa);
      expect(Array.from(wa)).toEqual(Array.from(ts));
    }
  });
});
