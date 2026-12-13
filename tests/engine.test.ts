import { describe, expect, it } from 'vitest';
import { NUM_CARDS, cardId, emptySet, formatCardSet, fullSet, parseCardSet, setIds } from '../src/core/cards';
import { Cat, NUM_CATS } from '../src/core/categories';
import { type CardType, type DeckConfig, deckToTypes, standardDeck } from '../src/core/deck';
import { GeneralEvaluator, evaluateConcrete } from '../src/core/evaluate';
import { binom, runExactSync, spaceSize } from '../src/core/exact';
import { Rng, runMonteCarloSync } from '../src/core/montecarlo';

// ---------------------------------------------------------------------------
// 参照実装 (遅いが単純)

/** 範囲カードの選択肢を総当たりして最強の役を返す */
function bruteForceEval(opts: readonly ArrayLike<number>[]): number {
  let best = -1;
  const pick: number[] = new Array(opts.length);
  const rec = (i: number) => {
    if (i === opts.length) {
      best = Math.max(best, evaluateConcrete(pick));
      return;
    }
    for (let k = 0; k < opts[i].length; k++) {
      pick[i] = opts[i][k];
      rec(i + 1);
    }
  };
  rec(0);
  return best;
}

/** 物理カードの組み合わせを全部列挙する参照実装 */
function bruteForceDeck(types: readonly CardType[], n: number): Float64Array {
  const phys: Int32Array[] = [];
  for (const t of types) for (let k = 0; k < t.count; k++) phys.push(t.ids);
  const counts = new Float64Array(NUM_CATS);
  const hand: Int32Array[] = [];
  const rec = (start: number) => {
    if (hand.length === n) {
      counts[bruteForceEval(hand)]++;
      return;
    }
    for (let i = start; i <= phys.length - (n - hand.length); i++) {
      hand.push(phys[i]);
      rec(i + 1);
      hand.pop();
    }
  };
  rec(0);
  return counts;
}

const S = (text: string): number[] => {
  const r = parseCardSet(text);
  if (!r.ok) throw new Error(r.error);
  return r.set;
};
const id = (text: string): number => setIds(S(text))[0];

function randomDeck(rng: Rng, opts: { maxConcrete: number; maxRanges: number }): DeckConfig {
  const concrete = new Array<number>(NUM_CARDS).fill(0);
  const nConcrete = 3 + rng.int(opts.maxConcrete);
  // ランクとスートを絞って役ができやすくする
  const ranks = [rng.int(13), rng.int(13), rng.int(13), rng.int(13), rng.int(13), 8, 9, 10, 11, 12];
  for (let i = 0; i < nConcrete; i++) concrete[cardId(rng.int(2), ranks[rng.int(ranks.length)])]++;
  const ranges = [];
  const nRanges = rng.int(opts.maxRanges + 1);
  for (let i = 0; i < nRanges; i++) {
    let set: number[];
    switch (rng.int(4)) {
      case 0: set = fullSet(); break;
      case 1: set = emptySet(); set[rng.int(4)] = rng.next() & 0x1fff; break;
      case 2: set = emptySet(); for (let s = 0; s < 4; s++) set[s] = 1 << ranks[rng.int(ranks.length)]; break;
      default: set = [rng.next() & 0x1fff, rng.next() & 0x1fff, 0, 0];
    }
    ranges.push({ id: String(i), set, count: 1 + rng.int(2) });
  }
  return { concrete, ranges };
}

// ---------------------------------------------------------------------------

describe('記法', () => {
  it('範囲をパースできる', () => {
    expect(setIds(S('S3-S10')).length).toBe(8);
    expect(setIds(S('S3-10'))).toEqual(setIds(S('♠3-10')));
    expect(setIds(S('HK|DK'))).toEqual([id('HK'), id('DK')]);
    expect(setIds(S('[HD]K'))).toEqual([id('HK'), id('DK')]);
    expect(setIds(S('*')).length).toBe(52);
    expect(setIds(S('*K')).length).toBe(4);
    expect(setIds(S('S')).length).toBe(13);
    expect(setIds(S('*J-K')).length).toBe(12);
    expect(setIds(S('SA-5')).length).toBe(5);
    expect(parseCardSet('X3').ok).toBe(false);
    expect(parseCardSet('S5-3').ok).toBe(false);
  });

  it('整形した文字列を読み戻せる', () => {
    const rng = new Rng(7);
    for (let i = 0; i < 500; i++) {
      const set = [rng.next() & 0x1fff, rng.next() & 0x1fff, rng.next() & 0x1fff, rng.next() & 0x1fff];
      if (i % 3 === 0) set[1] = set[2] = set[0];
      if (set.every((m) => m === 0)) continue;
      expect(S(formatCardSet(set))).toEqual(set);
    }
    expect(formatCardSet(S('HK|DK'))).toBe('[♥♦]K');
    expect(formatCardSet(S('S3-10'))).toBe('♠3-10');
    expect(formatCardSet(fullSet())).toBe('*');
  });
});

describe('役判定', () => {
  it('具体カードの代表例', () => {
    const ev = (s: string) => evaluateConcrete(s.split(' ').map(id));
    expect(ev('SA SK SQ SJ ST')).toBe(Cat.RoyalFlush);
    expect(ev('SA S2 S3 S4 S5')).toBe(Cat.StraightFlush);
    expect(ev('SA H2 S3 S4 S5')).toBe(Cat.Straight);
    expect(ev('SK SA H2 S3 S4')).toBe(Cat.HighCard);
    expect(ev('SA HA DA CA S2')).toBe(Cat.FourOfAKind);
    expect(ev('SA HA DA S2 H2')).toBe(Cat.FullHouse);
    expect(ev('SA HA DA S2 H2 D2 C3')).toBe(Cat.FullHouse);
    expect(ev('SA HA S2 H2 S3 H3 S9')).toBe(Cat.TwoPair);
    expect(ev('SA SA SA SA SA')).toBe(Cat.FlushFive);
    expect(ev('SA SA SA SK SK')).toBe(Cat.FlushHouse);
    expect(ev('SA SA SA HK HK')).toBe(Cat.FullHouse);
    expect(ev('SA SA HA DA CA')).toBe(Cat.FiveOfAKind);
    expect(ev('SA SA S3 S5 S9')).toBe(Cat.Flush);
    expect(ev('SA')).toBe(Cat.HighCard);
    expect(ev('SA HA')).toBe(Cat.OnePair);
    expect(ev('S2 S3 S4 S5')).toBe(Cat.HighCard);
  });

  it('汎用判定器は具体カードで高速判定と一致する (重複カードあり)', () => {
    const rng = new Rng(1);
    const g = new GeneralEvaluator();
    for (let i = 0; i < 200_000; i++) {
      const n = 1 + rng.int(7);
      const ids: number[] = [];
      for (let k = 0; k < n; k++) ids.push(cardId(rng.int(rng.int(4) + 1), 7 + rng.int(6)));
      expect(g.evaluate(ids.map((x) => [x]), n)).toBe(evaluateConcrete(ids));
    }
  });

  it('範囲カード入りの判定は選択肢総当たりと一致する', () => {
    const rng = new Rng(2);
    const g = new GeneralEvaluator();
    const sets = [fullSet(), S('S3-10'), S('[HD]K'), S('*A'), S('S'), S('*T-A'), S('S9-K|HQ-A'), S('[SH]2-5')];
    for (let i = 0; i < 20_000; i++) {
      const n = 1 + rng.int(7);
      const opts: number[][] = [];
      let wild = 0;
      for (let k = 0; k < n; k++) {
        if (rng.int(3) === 0 && wild < 3) {
          let set = sets[rng.int(sets.length)];
          if (set === sets[0] && wild >= 2) set = sets[1];
          opts.push(setIds(set));
          wild++;
        } else {
          opts.push([cardId(rng.int(2), 7 + rng.int(6))]);
        }
      }
      expect(g.evaluate(opts, n)).toBe(bruteForceEval(opts));
    }
  });
});

describe('厳密計算', () => {
  it('通常デッキ 5 枚の既知の組み合わせ数', () => {
    const c = runExactSync(deckToTypes(standardDeck()), 5);
    expect(Array.from(c)).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 36, 4, 0, 0, 0]);
  });

  it('通常デッキ 2 枚', () => {
    const c = runExactSync(deckToTypes(standardDeck()), 2);
    expect(c[Cat.OnePair]).toBe(78);
    expect(c[Cat.HighCard]).toBe(1326 - 78);
  });

  it('通常デッキ 7 枚 (ベスト 5 枚) の既知の組み合わせ数', () => {
    const types = deckToTypes(standardDeck());
    const t0 = performance.now();
    const c = runExactSync(types, 7);
    const ms = performance.now() - t0;
    console.log(`7 cards from 52: ${ms.toFixed(0)} ms (${((spaceSize(types, 7).leaves / ms) * 1000 / 1e6).toFixed(1)} M hands/s)`);
    expect(Array.from(c)).toEqual([
      23294460, 58627800, 31433400, 6461620, 6180020, 4047644, 3473184, 224848, 37260, 4324, 0, 0, 0,
    ]);
  });

  it('ジョーカー 1 枚入り 5 枚: ファイブカードは 13 通り', () => {
    const deck = standardDeck();
    deck.ranges.push({ id: 'j', set: fullSet(), count: 1 });
    const c = runExactSync(deckToTypes(deck), 5);
    expect(c[Cat.FiveOfAKind]).toBe(13);
    expect(c.reduce((a, b) => a + b, 0)).toBe(binom(53, 5));
  });

  it('ランダムな拡張デッキで物理カード総当たりと一致する', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 60; i++) {
      const deck = randomDeck(rng, { maxConcrete: 14, maxRanges: 3 });
      const types = deckToTypes(deck);
      const N = types.reduce((a, t) => a + t.count, 0);
      const n = Math.min(N, 1 + rng.int(7));
      if (binom(N, n) > 30_000) continue;
      const exact = runExactSync(types, n);
      expect(Array.from(exact)).toEqual(Array.from(bruteForceDeck(types, n)));
      expect(exact.reduce((a, b) => a + b, 0)).toBe(binom(N, n));
      const size = spaceSize(types, n);
      expect(size.total).toBe(binom(N, n));
    }
  });
});

describe('モンテカルロ', () => {
  it('厳密計算と誤差の範囲で一致する', () => {
    const deck = standardDeck();
    deck.ranges.push({ id: 'j', set: fullSet(), count: 2 }, { id: 'r', set: S('S3-10'), count: 3 });
    const types = deckToTypes(deck);
    const exact = runExactSync(types, 5);
    const total = exact.reduce((a, b) => a + b, 0);
    const samples = 400_000;
    const mc = runMonteCarloSync(types, 5, samples, 42);
    for (let c = 0; c < NUM_CATS; c++) {
      const p = exact[c] / total;
      const se = Math.sqrt((p * (1 - p)) / samples);
      expect(Math.abs(mc[c] / samples - p)).toBeLessThanOrEqual(5 * se + 1e-9);
    }
  });
});
