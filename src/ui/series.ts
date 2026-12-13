/**
 * 計算結果 → グラフ・比較表用の値への変換。
 */
import { CATEGORIES } from '../core/categories';
import type { CalcResult } from '../worker/runner';

/** 表示順: 強い役が上 */
export const ROWS = [...CATEGORIES].reverse();

export type ValueMode = 'prob' | 'cum';

/** ROWS の順に、役の確率 (prob) または「その役以上」の確率 (cum) を返す */
export function rowValues(result: CalcResult, mode: ValueMode): number[] {
  let cum = 0;
  return ROWS.map((cat) => {
    const p = result.counts[cat.id] / result.denominator;
    cum += p;
    return mode === 'prob' ? p : Math.min(1, cum);
  });
}

/** モンテカルロの 95% 信頼区間の半幅 (厳密計算なら undefined) */
export function rowCi(result: CalcResult, values: number[]): number[] | undefined {
  if (result.method !== 'montecarlo') return undefined;
  return values.map((p) => 1.96 * Math.sqrt((p * (1 - p)) / result.denominator));
}
