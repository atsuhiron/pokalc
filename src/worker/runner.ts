/**
 * Web Worker を束ねて計算を並列実行する。
 */
import { NUM_CATS } from '../core/categories';
import type { CardType } from '../core/deck';
import { type ExactTask, makeExactTasks, spaceSize } from '../core/exact';
import type { Engine, FromWorker, ToWorker } from './protocol';

export type Method = 'exact' | 'montecarlo';

export interface CalcResult {
  method: Method;
  handSize: number;
  deckSize: number;
  /** 役ごとの組み合わせ数 (厳密) または出現回数 (モンテカルロ) */
  counts: number[];
  /** 確率の分母: 組み合わせ総数 (厳密) または試行回数 (モンテカルロ) */
  denominator: number;
  /** 物理カードの組み合わせ総数 C(N, n) */
  totalCombos: number;
  elapsedMs: number;
  threads: number;
  /** 計算に使ったエンジン (古い保存データには無い) */
  engine?: Engine;
}

export interface RunningCalc {
  promise: Promise<CalcResult>;
  cancel: () => void;
}

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
  }
}

const MC_BATCH = 250_000;

function spawn(): Worker {
  return new Worker(new URL('./calc.worker.ts', import.meta.url), { type: 'module' });
}

export function startCalculation(opts: {
  types: CardType[];
  handSize: number;
  method: Method;
  samples: number;
  threads: number;
  onProgress: (fraction: number) => void;
}): RunningCalc {
  const { types, handSize: n, method, onProgress } = opts;
  const deckSize = types.reduce((a, t) => a + t.count, 0);
  const size = spaceSize(types, n);
  const t0 = performance.now();
  const workers: Worker[] = [];
  let finished = false;
  let rejectFn: (e: Error) => void = () => {};

  const cleanup = () => {
    finished = true;
    for (const w of workers) w.terminate();
  };

  const promise = new Promise<CalcResult>((resolve, reject) => {
    rejectFn = reject;
    if (n < 1 || deckSize < n) {
      reject(new Error('デッキの枚数が手札の枚数より少ないです'));
      return;
    }
    const counts = new Float64Array(NUM_CATS);
    // 1 つでも JS 版で計算したワーカーがあれば js とする
    let engine: Engine | undefined;
    const noteEngine = (e: Engine) => {
      if (engine !== 'js') engine = e;
    };
    const finish = (denominator: number, threads: number) => {
      cleanup();
      resolve({
        method,
        handSize: n,
        deckSize,
        counts: Array.from(counts),
        denominator,
        totalCombos: size.total,
        elapsedMs: performance.now() - t0,
        threads,
        engine,
      });
    };
    const fail = (message: string) => {
      if (finished) return;
      cleanup();
      reject(new Error(message));
    };
    const send = (w: Worker, msg: ToWorker) => w.postMessage(msg);

    if (method === 'exact') {
      const tasks = makeExactTasks(types, n);
      // 小さい計算でワーカーを大量に立ち上げない
      const threads = Math.max(1, Math.min(opts.threads, Math.ceil(size.leaves / 200_000), tasks.length));
      let next = 0;
      let busy = 0;
      let doneLeaves = 0;
      // 残りタスクに応じてチャンクを小さくしていく (guided scheduling)
      const takeChunk = (): ExactTask[] => {
        const remain = tasks.length - next;
        const chunkSize = Math.max(1, Math.ceil(remain / (threads * 4)));
        const chunk = tasks.slice(next, next + chunkSize);
        next += chunk.length;
        return chunk;
      };
      const dispatch = (w: Worker) => {
        if (next >= tasks.length) return;
        busy++;
        send(w, { kind: 'exact-tasks', tasks: takeChunk() });
      };
      for (let i = 0; i < threads; i++) {
        const w = spawn();
        workers.push(w);
        w.onerror = (ev) => fail(ev.message || 'worker error');
        w.onmessage = (e: MessageEvent<FromWorker>) => {
          const msg = e.data;
          if (msg.kind === 'progress') {
            doneLeaves += msg.leaves;
            onProgress(Math.min(1, doneLeaves / size.leaves));
          } else if (msg.kind === 'tasks-done') {
            noteEngine(msg.engine);
            for (let c = 0; c < NUM_CATS; c++) counts[c] += msg.counts[c];
            busy--;
            dispatch(w);
            if (busy === 0 && next >= tasks.length) finish(size.total, threads);
          } else if (msg.kind === 'error') {
            fail(msg.message);
          }
        };
        send(w, { kind: 'exact-init', types, n });
      }
      for (const w of workers) dispatch(w);
      if (busy === 0) finish(size.total, threads);
    } else {
      const target = Math.max(1, Math.floor(opts.samples));
      const threads = Math.max(1, Math.min(opts.threads, Math.ceil(target / MC_BATCH)));
      let issued = 0;
      let done = 0;
      const dispatch = (w: Worker) => {
        if (issued >= target) return;
        const s = Math.min(MC_BATCH, target - issued);
        issued += s;
        send(w, { kind: 'mc-batch', samples: s });
      };
      const seedBase = (Math.random() * 0x7fffffff) | 0;
      for (let i = 0; i < threads; i++) {
        const w = spawn();
        workers.push(w);
        w.onerror = (ev) => fail(ev.message || 'worker error');
        w.onmessage = (e: MessageEvent<FromWorker>) => {
          const msg = e.data;
          if (msg.kind === 'mc-done') {
            noteEngine(msg.engine);
            for (let c = 0; c < NUM_CATS; c++) counts[c] += msg.counts[c];
            done += msg.samples;
            onProgress(done / target);
            if (done >= target) finish(target, threads);
            else dispatch(w);
          } else if (msg.kind === 'error') {
            fail(msg.message);
          }
        };
        send(w, { kind: 'mc-init', types, n, seed: (seedBase + i * 0x9e3779b9) | 0 });
        dispatch(w);
      }
    }
  });

  return {
    promise,
    cancel: () => {
      if (finished) return;
      cleanup();
      rejectFn(new CancelledError());
    },
  };
}
