/**
 * デッキの設定と、計算用の「カード種別」リストへの変換。
 */
import { NUM_CARDS, emptySet, formatCardSet, setIds, setKey, setSize } from './cards';

export interface RangeCardDef {
  id: string;
  /** この範囲カードがなれるカードの集合 */
  set: number[];
  /** 枚数 */
  count: number;
}

export interface DeckConfig {
  /** 具体カード 52 種それぞれの枚数 (index = カード ID) */
  concrete: number[];
  ranges: RangeCardDef[];
}

/**
 * 計算用のカード種別。同じ内容のカードは 1 種別にまとめて枚数 (count) を持つ。
 * 具体カードは ids の要素数が 1。
 */
export interface CardType {
  ids: Int32Array;
  count: number;
  isRange: boolean;
  label: string;
}

export const MAX_COPIES = 99;

export function standardConcrete(): number[] {
  return new Array<number>(NUM_CARDS).fill(1);
}

export function standardDeck(): DeckConfig {
  return { concrete: standardConcrete(), ranges: [] };
}

export function deckSize(deck: DeckConfig): number {
  let n = 0;
  for (const c of deck.concrete) n += c;
  for (const r of deck.ranges) if (setSize(r.set) > 0) n += r.count;
  return n;
}

/**
 * デッキを計算用のカード種別リストに変換する。
 * - 範囲が 1 枚だけの範囲カードは具体カードとして扱う
 * - 同じ範囲の範囲カードは 1 種別にまとめる
 * 具体カードが先、範囲カードが後に並ぶ。
 */
export function deckToTypes(deck: DeckConfig): CardType[] {
  const concrete = [...deck.concrete];
  const rangeMap = new Map<string, { set: number[]; count: number }>();
  for (const r of deck.ranges) {
    if (r.count <= 0) continue;
    const size = setSize(r.set);
    if (size === 0) continue;
    if (size === 1) {
      concrete[setIds(r.set)[0]] += r.count;
      continue;
    }
    const key = setKey(r.set);
    const e = rangeMap.get(key);
    if (e) e.count += r.count;
    else rangeMap.set(key, { set: [...r.set], count: r.count });
  }
  const types: CardType[] = [];
  for (let id = 0; id < NUM_CARDS; id++) {
    if (concrete[id] > 0) {
      const set = emptySet();
      set[(id / 13) | 0] = 1 << id % 13;
      types.push({ ids: Int32Array.of(id), count: concrete[id], isRange: false, label: formatCardSet(set) });
    }
  }
  for (const { set, count } of rangeMap.values()) {
    types.push({ ids: Int32Array.from(setIds(set)), count, isRange: true, label: formatCardSet(set) });
  }
  return types;
}
