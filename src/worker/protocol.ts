import type { CardType } from '../core/deck';
import type { ExactTask } from '../core/exact';

export type ToWorker =
  | { kind: 'exact-init'; types: CardType[]; n: number }
  | { kind: 'exact-tasks'; tasks: ExactTask[] }
  | { kind: 'mc-init'; types: CardType[]; n: number; seed: number }
  | { kind: 'mc-batch'; samples: number };

export type FromWorker =
  | { kind: 'progress'; leaves: number }
  | { kind: 'tasks-done'; counts: Float64Array }
  | { kind: 'mc-done'; counts: Float64Array; samples: number }
  | { kind: 'error'; message: string };
