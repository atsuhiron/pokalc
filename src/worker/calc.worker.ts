import { NUM_CATS } from '../core/categories';
import type { CardType } from '../core/deck';
import { ExactEnumerator, type ExactTask } from '../core/exact';
import { MonteCarlo } from '../core/montecarlo';
import { WasmEngine } from '../core/wasm';
import wasmUrl from '../core/engine.wasm?url';
import type { Engine, FromWorker, ToWorker } from './protocol';

interface WorkerScope {
  postMessage(msg: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const ctx = self as unknown as WorkerScope;
const post = (msg: FromWorker) => ctx.postMessage(msg);

/** 計算エンジンの共通インターフェース (wasm 版と TS 版) */
interface Backend {
  readonly engine: Engine;
  initExact(types: CardType[], n: number): void;
  runTask(task: ExactTask, counts: Float64Array, onProgress: (leaves: number) => void): void;
  initMonteCarlo(types: CardType[], n: number, seed: number): void;
  runMonteCarlo(samples: number, counts: Float64Array): void;
}

function wasmBackend(eng: WasmEngine): Backend {
  return {
    engine: 'wasm',
    initExact: (types, n) => eng.initExact(types, n),
    runTask: (task, counts, onProgress) => void eng.runTask(task, counts, onProgress),
    initMonteCarlo: (types, n, seed) => eng.initMonteCarlo(types, n, seed),
    runMonteCarlo: (samples, counts) => eng.runMonteCarlo(samples, counts),
  };
}

/** wasm が使えない環境向けの TS 版 */
function jsBackend(): Backend {
  let exact: ExactEnumerator | null = null;
  let mc: MonteCarlo | null = null;
  return {
    engine: 'js',
    initExact: (types, n) => (exact = new ExactEnumerator(types, n)),
    runTask: (task, counts, onProgress) => {
      if (!exact) throw new Error('exact-init has not been sent');
      exact.runTask(task, counts, onProgress);
    },
    initMonteCarlo: (types, n, seed) => (mc = new MonteCarlo(types, n, seed)),
    runMonteCarlo: (samples, counts) => {
      if (!mc) throw new Error('mc-init has not been sent');
      mc.run(samples, counts);
    },
  };
}

async function loadBackend(): Promise<Backend> {
  try {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return wasmBackend(await WasmEngine.create(await res.arrayBuffer()));
  } catch (err) {
    console.warn('wasm engine unavailable, falling back to JS:', err);
    return jsBackend();
  }
}

const backendReady = loadBackend();

function handle(be: Backend, msg: ToWorker): void {
  switch (msg.kind) {
    case 'exact-init':
      be.initExact(msg.types, msg.n);
      break;
    case 'exact-tasks': {
      const counts = new Float64Array(NUM_CATS);
      const onProgress = (leaves: number) => post({ kind: 'progress', leaves });
      for (const task of msg.tasks) be.runTask(task, counts, onProgress);
      post({ kind: 'tasks-done', counts, engine: be.engine });
      break;
    }
    case 'mc-init':
      be.initMonteCarlo(msg.types, msg.n, msg.seed);
      break;
    case 'mc-batch': {
      const counts = new Float64Array(NUM_CATS);
      be.runMonteCarlo(msg.samples, counts);
      post({ kind: 'mc-done', counts, samples: msg.samples, engine: be.engine });
      break;
    }
  }
}

// wasm の読み込みを待つ間に届いたメッセージも順番どおりに処理する
let queue: Promise<void> = Promise.resolve();
ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  queue = queue
    .then(() => backendReady)
    .then((be) => handle(be, msg))
    .catch((err: unknown) => post({ kind: 'error', message: err instanceof Error ? err.message : String(err) }));
};
