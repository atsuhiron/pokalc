import { NUM_CATS } from '../core/categories';
import { ExactEnumerator } from '../core/exact';
import { MonteCarlo } from '../core/montecarlo';
import type { FromWorker, ToWorker } from './protocol';

interface WorkerScope {
  postMessage(msg: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const ctx = self as unknown as WorkerScope;
const post = (msg: FromWorker) => ctx.postMessage(msg);

let exact: ExactEnumerator | null = null;
let mc: MonteCarlo | null = null;

ctx.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  try {
    switch (msg.kind) {
      case 'exact-init':
        exact = new ExactEnumerator(msg.types, msg.n);
        break;
      case 'exact-tasks': {
        if (!exact) throw new Error('exact-init has not been sent');
        const counts = new Float64Array(NUM_CATS);
        const onProgress = (leaves: number) => post({ kind: 'progress', leaves });
        for (const task of msg.tasks) exact.runTask(task, counts, onProgress);
        post({ kind: 'tasks-done', counts });
        break;
      }
      case 'mc-init':
        mc = new MonteCarlo(msg.types, msg.n, msg.seed);
        break;
      case 'mc-batch': {
        if (!mc) throw new Error('mc-init has not been sent');
        const counts = new Float64Array(NUM_CATS);
        mc.run(msg.samples, counts);
        post({ kind: 'mc-done', counts, samples: msg.samples });
        break;
      }
    }
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
