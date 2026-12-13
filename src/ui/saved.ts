/**
 * 比較用に一時保存した計算結果。
 * sessionStorage に置くので、このタブを開いている間 (再読み込みを含む) だけ残る。
 */
import { NUM_CARDS, setSize } from '../core/cards';
import { NUM_CATS } from '../core/categories';
import type { DeckConfig } from '../core/deck';
import type { CalcResult } from '../worker/runner';
import { rangeLabel } from './RangeCards';

export interface SavedResult {
  id: string;
  name: string;
  /** 系列色のスロット (0..MAX_SAVED-1)。保存時に決まり、並べ替えても変わらない */
  color: number;
  deck: DeckConfig;
  result: CalcResult;
  /** 保存元の計算結果の ID (同じ結果を二重に保存しないため) */
  resultId: string;
}

/** 系列色の数 = 保存できる件数の上限 */
export const MAX_SAVED = 8;

const STORAGE_KEY = 'pokalc:saved:v1';

export function loadSaved(): SavedResult[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as SavedResult[];
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (s) =>
          s &&
          typeof s.id === 'string' &&
          typeof s.name === 'string' &&
          Number.isInteger(s.color) &&
          s.deck &&
          Array.isArray(s.deck.concrete) &&
          s.deck.concrete.length === NUM_CARDS &&
          Array.isArray(s.deck.ranges) &&
          s.result &&
          Array.isArray(s.result.counts) &&
          s.result.counts.length === NUM_CATS &&
          s.result.denominator > 0,
      )
      .slice(0, MAX_SAVED);
  } catch {
    return [];
  }
}

export function storeSaved(list: SavedResult[]): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 容量超過などは無視 (メモリ上には残る)
  }
}

/** 使われていない一番若い色スロット */
export function nextColor(list: readonly SavedResult[]): number {
  for (let c = 0; c < MAX_SAVED; c++) if (!list.some((s) => s.color === c)) return c;
  return -1;
}

/** デッキの短い説明。保存名の初期値に使う。 */
export function describeDeck(deck: DeckConfig): string {
  const parts: string[] = [];
  const n = deck.concrete.reduce((a, b) => a + b, 0);
  if (deck.concrete.every((c) => c === 1)) parts.push('標準52枚');
  else if (n > 0) parts.push(`通常${n}枚`);
  for (const r of deck.ranges) {
    if (setSize(r.set) === 0) continue;
    const label = setSize(r.set) === 52 ? 'ジョーカー' : rangeLabel(r.set);
    parts.push(r.count > 1 ? `${label}×${r.count}` : label);
  }
  return parts.length > 0 ? parts.join(' + ') : '空のデッキ';
}
