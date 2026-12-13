/**
 * 役判定。
 *
 * - ConcreteHand: 具体的なカードだけの手札を、カードの出し入れに合わせて
 *   差分更新しながら判定する高速版 (重複カード対応)。
 * - GeneralEvaluator: 範囲カードを含む手札を判定する汎用版。
 *   各役について「その役を作れる割り当てが存在するか」を、強い役から順に
 *   二部マッチング (Hall の定理) で判定する。範囲カードの選択肢の総当たりは
 *   行わないので、ジョーカーが複数枚あっても判定コストはほぼ一定。
 *
 * 手札は最大 7 枚 (5 枚より多い場合はその中のベスト 5 枚で役を作る)。
 */
import { NUM_CARDS, NUM_RANKS, NUM_SUITS } from './cards';
import { Cat } from './categories';

export const MAX_HAND = 7;

/** ランクマスク → そのマスクに含まれる最も強いストレートのトップランク (無ければ -1)。A-5 は 3。 */
export const STRAIGHT_TOP: Int8Array = (() => {
  const t = new Int8Array(1 << NUM_RANKS).fill(-1);
  for (let m = 0; m < 1 << NUM_RANKS; m++) {
    for (let top = 12; top >= 4; top--) {
      const w = 0x1f << (top - 4);
      if ((m & w) === w) {
        t[m] = top;
        break;
      }
    }
    if (t[m] < 0 && (m & 0x100f) === 0x100f) t[m] = 3;
  }
  return t;
})();

/** 各ストレートの構成ランク。index = トップランク (3..12)。 */
const WINDOWS: number[][] = (() => {
  const w: number[][] = [];
  for (let top = 0; top < NUM_RANKS; top++) {
    if (top < 3) w.push([]);
    else if (top === 3) w.push([12, 0, 1, 2, 3]);
    else w.push([top - 4, top - 3, top - 2, top - 1, top]);
  }
  return w;
})();

const POP = (() => {
  const p = new Uint8Array(256);
  for (let i = 1; i < 256; i++) p[i] = (i & 1) + p[i >> 1];
  return p;
})();

// ---------------------------------------------------------------------------

export class ConcreteHand {
  readonly cardCnt = new Int32Array(NUM_CARDS);
  readonly rankCnt = new Int32Array(NUM_RANKS);
  readonly suitCnt = new Int32Array(NUM_SUITS);
  readonly suitRankMask = new Int32Array(NUM_SUITS);
  rankMask = 0;
  /** ランク枚数が 2/3/4/5 以上のランクの数 */
  r2 = 0;
  r3 = 0;
  r4 = 0;
  r5 = 0;
  /** 同一カードが 5 枚以上あるカードの数 */
  c5 = 0;
  size = 0;

  add(id: number): void {
    const s = (id / 13) | 0;
    const r = id - s * 13;
    const oc = this.cardCnt[id]++;
    if (oc === 0) this.suitRankMask[s] |= 1 << r;
    else if (oc === 4) this.c5++;
    const orc = this.rankCnt[r]++;
    switch (orc) {
      case 0: this.rankMask |= 1 << r; break;
      case 1: this.r2++; break;
      case 2: this.r3++; break;
      case 3: this.r4++; break;
      case 4: this.r5++; break;
    }
    this.suitCnt[s]++;
    this.size++;
  }

  remove(id: number): void {
    const s = (id / 13) | 0;
    const r = id - s * 13;
    const nc = --this.cardCnt[id];
    if (nc === 0) this.suitRankMask[s] &= ~(1 << r);
    else if (nc === 4) this.c5--;
    const nrc = --this.rankCnt[r];
    switch (nrc) {
      case 0: this.rankMask &= ~(1 << r); break;
      case 1: this.r2--; break;
      case 2: this.r3--; break;
      case 3: this.r4--; break;
      case 4: this.r5--; break;
    }
    this.suitCnt[s]--;
    this.size--;
  }

  private flushHouse(s: number): boolean {
    const base = s * 13;
    let n2 = 0;
    let n3 = 0;
    for (let r = 0; r < 13; r++) {
      const c = this.cardCnt[base + r];
      if (c >= 2) {
        n2++;
        if (c >= 3) n3++;
      }
    }
    return n3 >= 1 && n2 >= 2;
  }

  evaluate(): Cat {
    if (this.c5 > 0) return Cat.FlushFive;
    const sc = this.suitCnt;
    const flushSuits = (sc[0] >= 5 ? 1 : 0) | (sc[1] >= 5 ? 2 : 0) | (sc[2] >= 5 ? 4 : 0) | (sc[3] >= 5 ? 8 : 0);
    if (flushSuits !== 0) {
      for (let s = 0; s < 4; s++) if (flushSuits & (1 << s) && this.flushHouse(s)) return Cat.FlushHouse;
    }
    if (this.r5 > 0) return Cat.FiveOfAKind;
    if (flushSuits !== 0) {
      let best = -1;
      for (let s = 0; s < 4; s++) {
        if (flushSuits & (1 << s)) {
          const t = STRAIGHT_TOP[this.suitRankMask[s]];
          if (t > best) best = t;
        }
      }
      if (best === 12) return Cat.RoyalFlush;
      if (best >= 0) return Cat.StraightFlush;
    }
    if (this.r4 > 0) return Cat.FourOfAKind;
    if (this.r3 > 0 && this.r2 >= 2) return Cat.FullHouse;
    if (flushSuits !== 0) return Cat.Flush;
    if (STRAIGHT_TOP[this.rankMask] >= 0) return Cat.Straight;
    if (this.r3 > 0) return Cat.ThreeOfAKind;
    if (this.r2 >= 2) return Cat.TwoPair;
    if (this.r2 > 0) return Cat.OnePair;
    return Cat.HighCard;
  }
}

/** 具体的なカード ID の列を判定する (テスト・単発用)。 */
export function evaluateConcrete(ids: readonly number[]): Cat {
  const h = new ConcreteHand();
  for (const id of ids) h.add(id);
  return h.evaluate();
}

// ---------------------------------------------------------------------------

/**
 * 範囲カードを含む手札の判定器。
 * 手札の p 枚目が「なれる」具体カードの集合を opts[p] (カード ID の配列) で受け取る。
 * 具体カードは要素 1 個の配列として渡す。
 */
export class GeneralEvaluator {
  /** cardN[c]: カード c になれる手札位置のビット集合 */
  private readonly cardN = new Int32Array(NUM_CARDS);
  private readonly rankN = new Int32Array(NUM_RANKS);
  private readonly suitN = new Int32Array(NUM_SUITS);
  private readonly g = new Int32Array(5);
  private readonly ors = new Int32Array(32);

  evaluate(opts: ArrayLike<ArrayLike<number>>, n: number): Cat {
    if (n > MAX_HAND) throw new Error(`hand size ${n} > ${MAX_HAND}`);
    const cardN = this.cardN;
    const rankN = this.rankN;
    const suitN = this.suitN;
    cardN.fill(0);
    for (let p = 0; p < n; p++) {
      const o = opts[p];
      const bit = 1 << p;
      for (let i = 0; i < o.length; i++) cardN[o[i]] |= bit;
    }
    rankN.fill(0);
    for (let s = 0; s < 4; s++) {
      let acc = 0;
      const base = s * 13;
      for (let r = 0; r < 13; r++) {
        const v = cardN[base + r];
        acc |= v;
        rankN[r] |= v;
      }
      suitN[s] = acc;
    }

    // フラッシュファイブ: 同一カード 5 枚
    for (let c = 0; c < NUM_CARDS; c++) if (POP[cardN[c]] >= 5) return Cat.FlushFive;

    let flushSuits = 0;
    for (let s = 0; s < 4; s++) if (POP[suitN[s]] >= 5) flushSuits |= 1 << s;

    // フラッシュハウス
    if (flushSuits !== 0) {
      for (let s = 0; s < 4; s++) {
        if (flushSuits & (1 << s) && this.pairOfGroups(cardN, s * 13, 3, 2)) return Cat.FlushHouse;
      }
    }

    // ファイブカード
    for (let r = 0; r < 13; r++) if (POP[rankN[r]] >= 5) return Cat.FiveOfAKind;

    // ストレートフラッシュ (ロイヤル優先)
    if (flushSuits !== 0) {
      for (let top = 12; top >= 3; top--) {
        for (let s = 0; s < 4; s++) {
          if (flushSuits & (1 << s) && this.windowFeasible(cardN, s * 13, top)) {
            return top === 12 ? Cat.RoyalFlush : Cat.StraightFlush;
          }
        }
      }
    }

    for (let r = 0; r < 13; r++) if (POP[rankN[r]] >= 4) return Cat.FourOfAKind;
    if (this.pairOfGroups(rankN, 0, 3, 2)) return Cat.FullHouse;
    if (flushSuits !== 0) return Cat.Flush;
    for (let top = 12; top >= 3; top--) if (this.windowFeasible(rankN, 0, top)) return Cat.Straight;
    for (let r = 0; r < 13; r++) if (POP[rankN[r]] >= 3) return Cat.ThreeOfAKind;
    if (this.pairOfGroups(rankN, 0, 2, 2)) return Cat.TwoPair;
    for (let r = 0; r < 13; r++) if (POP[rankN[r]] >= 2) return Cat.OnePair;
    return Cat.HighCard;
  }

  /**
   * arr[base + a] から da 枚、arr[base + b] から db 枚 (a ≠ b) を、
   * 手札の異なる位置で同時に満たせるか (Hall の条件)。
   */
  private pairOfGroups(arr: Int32Array, base: number, da: number, db: number): boolean {
    for (let a = 0; a < 13; a++) {
      const A = arr[base + a];
      if (POP[A] < da) continue;
      for (let b = 0; b < 13; b++) {
        if (b === a) continue;
        const B = arr[base + b];
        if (POP[B] >= db && POP[A | B] >= da + db) return true;
      }
    }
    return false;
  }

  /** トップランク top のストレートを、arr[base + rank] の各グループから 1 枚ずつ異なる位置で取れるか。 */
  private windowFeasible(arr: Int32Array, base: number, top: number): boolean {
    const w = WINDOWS[top];
    const g = this.g;
    let all = 0;
    for (let i = 0; i < 5; i++) {
      const v = arr[base + w[i]];
      if (v === 0) return false;
      g[i] = v;
      all |= v;
    }
    if (POP[all] < 5) return false;
    // Hall の条件: 任意のグループ部分集合 S について |N(S)| >= |S|
    const ors = this.ors;
    ors[0] = 0;
    for (let m = 1; m < 32; m++) {
      const low = m & -m;
      const v = ors[m ^ low] | g[31 - Math.clz32(low)];
      ors[m] = v;
      if (POP[v] < POP[m]) return false;
    }
    return true;
  }
}
