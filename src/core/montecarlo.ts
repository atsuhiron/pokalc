/**
 * モンテカルロ計算: デッキから手札をランダムに引いて役の頻度を数える。
 */
import { NUM_CATS } from './categories';
import type { CardType } from './deck';
import { ConcreteHand, GeneralEvaluator, MAX_HAND } from './evaluate';

/** sfc32 擬似乱数 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    this.a = 0x9e3779b9;
    this.b = 0x243f6a88;
    this.c = 0xb7e15162;
    this.d = seed | 0;
    for (let i = 0; i < 16; i++) this.next();
  }

  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** 0..n-1 の一様乱数 */
  int(n: number): number {
    return Math.floor((this.next() / 4294967296) * n);
  }
}

export class MonteCarlo {
  private readonly types: readonly CardType[];
  private readonly n: number;
  /** 物理カード 1 枚ごとの種別 index */
  private readonly phys: Int32Array;
  private readonly rng: Rng;
  private readonly hand = new ConcreteHand();
  private readonly general = new GeneralEvaluator();
  private readonly opts: Int32Array[] = [];

  constructor(types: readonly CardType[], n: number, seed: number) {
    if (n < 1 || n > MAX_HAND) throw new Error(`hand size must be 1..${MAX_HAND}`);
    this.types = types;
    this.n = n;
    const N = types.reduce((a, t) => a + t.count, 0);
    if (N < n) throw new Error('deck is smaller than hand size');
    this.phys = new Int32Array(N);
    let i = 0;
    types.forEach((t, j) => {
      for (let k = 0; k < t.count; k++) this.phys[i++] = j;
    });
    this.rng = new Rng(seed);
    for (let k = 0; k < n; k++) this.opts.push(new Int32Array(0));
  }

  /** samples 回試行し counts に加算する。 */
  run(samples: number, counts: Float64Array): void {
    const { phys, rng, n, types, hand, opts } = this;
    const N = phys.length;
    for (let s = 0; s < samples; s++) {
      // 部分 Fisher-Yates: phys[0..n-1] に無作為な n 枚を集める
      let hasRange = false;
      for (let i = 0; i < n; i++) {
        const j = i + rng.int(N - i);
        const tmp = phys[i];
        phys[i] = phys[j];
        phys[j] = tmp;
        const t = types[phys[i]];
        opts[i] = t.ids;
        if (t.isRange) hasRange = true;
      }
      let cat: number;
      if (hasRange) {
        cat = this.general.evaluate(opts, n);
      } else {
        for (let i = 0; i < n; i++) hand.add(opts[i][0]);
        cat = hand.evaluate();
        for (let i = 0; i < n; i++) hand.remove(opts[i][0]);
      }
      counts[cat]++;
    }
  }
}

export function runMonteCarloSync(types: readonly CardType[], n: number, samples: number, seed = 1): Float64Array {
  const counts = new Float64Array(NUM_CATS);
  new MonteCarlo(types, n, seed).run(samples, counts);
  return counts;
}
