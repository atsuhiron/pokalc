/**
 * 計算方法の自動選択のための所要時間見積もり。
 * 係数は Chromium + Web Worker で wasm エンジンを使ったときの実測値をもとにした概算
 * (wasm が使えず TS 版で計算する場合は 2〜5 倍ほど遅くなる)。
 */
import type { SpaceSize } from './exact';

/** 1 スレッド・1 ミリ秒あたりに判定できる手の数 */
const CONCRETE_PER_MS = 56_000;
const RANGE_PER_MS = 6_500;
const MC_PER_MS = 8_000;
/** 並列化の効率 */
const PARALLEL_EFFICIENCY = 0.7;
/** ワーカー起動などの固定コスト */
const OVERHEAD_MS = 300;

/** 自動選択で厳密計算を選ぶ見積もり時間の上限 */
export const AUTO_EXACT_LIMIT_MS = 6_000;

const effective = (threads: number) => (threads <= 1 ? 1 : threads * PARALLEL_EFFICIENCY);

export function estimateExactMs(size: SpaceSize, threads: number): number {
  const concrete = size.leaves - size.rangeLeaves;
  return OVERHEAD_MS + (concrete / CONCRETE_PER_MS + size.rangeLeaves / RANGE_PER_MS) / effective(threads);
}

export function estimateMonteCarloMs(samples: number, threads: number): number {
  return OVERHEAD_MS + samples / MC_PER_MS / effective(threads);
}

export function defaultThreads(): number {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(32, hc - 1));
}
