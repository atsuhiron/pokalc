/**
 * 厳密計算: 手札になりうる全ての組み合わせを列挙する。
 *
 * 同じ内容のカード (重複カード・同じ範囲の範囲カード) は 1 種別にまとめ、
 * 「各種別から何枚引いたか」の組 (多重集合) を列挙する。
 * 各多重集合の重み = Π C(その種別の枚数, 引いた枚数) で、重みの総和は C(デッキ枚数, 手札枚数)。
 *
 * 並列化のため、列挙木を先頭 2 段で切ったタスクに分割できる。
 */
import { NUM_CATS } from './categories';
import type { CardType } from './deck';
import { ConcreteHand, GeneralEvaluator, MAX_HAND } from './evaluate';

export function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

export interface SpaceSize {
  /** 物理的なカードの組み合わせ総数 C(N, n) */
  total: number;
  /** 列挙する多重集合の数 */
  leaves: number;
  /** そのうち範囲カードを含むものの数 */
  rangeLeaves: number;
}

/** 列挙の規模を数える。 */
export function spaceSize(types: readonly CardType[], n: number): SpaceSize {
  const poly = (list: readonly CardType[]): number[] => {
    let c = new Array<number>(n + 1).fill(0);
    c[0] = 1;
    for (const t of list) {
      const next = new Array<number>(n + 1).fill(0);
      const maxK = Math.min(t.count, n);
      for (let i = 0; i <= n; i++) {
        if (c[i] === 0) continue;
        for (let k = 0; k <= maxK && i + k <= n; k++) next[i + k] += c[i];
      }
      c = next;
    }
    return c;
  };
  const N = types.reduce((a, t) => a + t.count, 0);
  const leaves = poly(types)[n];
  const concreteLeaves = poly(types.filter((t) => !t.isRange))[n];
  return { total: binom(N, n), leaves, rangeLeaves: leaves - concreteLeaves };
}

/** 列挙タスク: prefix = [種別, 枚数, 種別, 枚数, ...] を固定し、種別 start 以降で残りを列挙する。 */
export interface ExactTask {
  prefix: number[];
  start: number;
}

export function makeExactTasks(types: readonly CardType[], n: number): ExactTask[] {
  const T = types.length;
  const avail = suffixAvail(types, n);
  const tasks: ExactTask[] = [];
  for (let j1 = 0; j1 < T; j1++) {
    if (avail[j1] < n) break;
    const m1 = Math.min(types[j1].count, n);
    for (let k1 = 1; k1 <= m1; k1++) {
      if (k1 === n) {
        tasks.push({ prefix: [j1, k1], start: T });
        continue;
      }
      const rest = n - k1;
      for (let j2 = j1 + 1; j2 < T; j2++) {
        if (avail[j2] < rest) break;
        const m2 = Math.min(types[j2].count, rest);
        for (let k2 = 1; k2 <= m2; k2++) tasks.push({ prefix: [j1, k1, j2, k2], start: j2 + 1 });
      }
    }
  }
  return tasks;
}

function suffixAvail(types: readonly CardType[], n: number): Int32Array {
  const a = new Int32Array(types.length + 1);
  for (let j = types.length - 1; j >= 0; j--) a[j] = a[j + 1] + Math.min(types[j].count, n);
  return a;
}

export class ExactEnumerator {
  private readonly types: readonly CardType[];
  private readonly n: number;
  private readonly avail: Int32Array;
  /** weights[j][k] = C(types[j].count, k) */
  private readonly weights: Float64Array[];
  private readonly isRange: Uint8Array;
  private readonly concreteId: Int32Array;
  private readonly hand = new ConcreteHand();
  private readonly general = new GeneralEvaluator();
  private readonly opts: Int32Array[] = [];
  private len = 0;
  private rangeInHand = 0;
  private counts: Float64Array = new Float64Array(NUM_CATS);
  private leaves = 0;
  private progressEvery = 1 << 20;
  private onProgress: ((leaves: number) => void) | null = null;

  constructor(types: readonly CardType[], n: number) {
    if (n < 1 || n > MAX_HAND) throw new Error(`hand size must be 1..${MAX_HAND}`);
    this.types = types;
    this.n = n;
    this.avail = suffixAvail(types, n);
    this.weights = types.map((t) => {
      const w = new Float64Array(n + 1);
      for (let k = 0; k <= n; k++) w[k] = binom(t.count, k);
      return w;
    });
    this.isRange = Uint8Array.from(types, (t) => (t.isRange ? 1 : 0));
    this.concreteId = Int32Array.from(types, (t) => (t.isRange ? -1 : t.ids[0]));
    for (let i = 0; i < n; i++) this.opts.push(new Int32Array(0));
  }

  /**
   * タスク 1 つ分を列挙し、counts に役ごとの重みを加算する。戻り値は評価した多重集合の数。
   * onProgress には前回通知からの増分が渡される。
   */
  runTask(task: ExactTask, counts: Float64Array, onProgress?: (deltaLeaves: number) => void): number {
    this.counts = counts;
    this.leaves = 0;
    this.onProgress = onProgress ?? null;
    let weight = 1;
    let remaining = this.n;
    const p = task.prefix;
    for (let i = 0; i < p.length; i += 2) {
      for (let k = 0; k < p[i + 1]; k++) this.push(p[i]);
      weight *= this.weights[p[i]][p[i + 1]];
      remaining -= p[i + 1];
    }
    if (remaining === 0) this.leaf(weight);
    else this.rec(task.start, remaining, weight);
    for (let i = p.length - 2; i >= 0; i -= 2) {
      for (let k = 0; k < p[i + 1]; k++) this.pop(p[i]);
    }
    const unreported = this.leaves % this.progressEvery;
    if (unreported > 0) this.onProgress?.(unreported);
    return this.leaves;
  }

  private push(j: number): void {
    this.opts[this.len++] = this.types[j].ids;
    if (this.isRange[j]) this.rangeInHand++;
    else this.hand.add(this.concreteId[j]);
  }

  private pop(j: number): void {
    this.len--;
    if (this.isRange[j]) this.rangeInHand--;
    else this.hand.remove(this.concreteId[j]);
  }

  private leaf(weight: number): void {
    const cat = this.rangeInHand > 0 ? this.general.evaluate(this.opts, this.len) : this.hand.evaluate();
    this.counts[cat] += weight;
    if (++this.leaves % this.progressEvery === 0) this.onProgress?.(this.progressEvery);
  }

  private rec(start: number, remaining: number, weight: number): void {
    const T = this.types.length;
    for (let j = start; j < T; j++) {
      if (this.avail[j] < remaining) return;
      const w = this.weights[j];
      const maxK = Math.min(this.types[j].count, remaining);
      for (let k = 1; k <= maxK; k++) {
        this.push(j);
        if (k === remaining) this.leaf(weight * w[k]);
        else this.rec(j + 1, remaining - k, weight * w[k]);
      }
      for (let k = 0; k < maxK; k++) this.pop(j);
    }
  }
}

/** 単一スレッドで全列挙する (テスト・小規模用)。 */
export function runExactSync(types: readonly CardType[], n: number): Float64Array {
  const counts = new Float64Array(NUM_CATS);
  const e = new ExactEnumerator(types, n);
  for (const task of makeExactTasks(types, n)) e.runTask(task, counts);
  return counts;
}
