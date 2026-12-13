/**
 * wasm 版計算エンジン (engine-rs/) の JS ラッパー。
 * ExactEnumerator / MonteCarlo と同じ使い方ができる。wasm のインスタンス 1 つにつき状態は 1 組。
 */
import type { CardType } from './deck';
import type { ExactTask } from './exact';
import { MAX_HAND } from './evaluate';
import { NUM_CATS } from './categories';

interface Exports {
  memory: WebAssembly.Memory;
  io_ptr(): number;
  io_len(): number;
  counts_ptr(): number;
  reset_counts(): void;
  set_types(): void;
  exact_init(n: number): void;
  exact_task(prefixLen: number, start: number): number;
  mc_init(n: number, seed: number): void;
  mc_run(samples: number): void;
}

export class WasmEngine {
  private readonly ex: Exports;
  private onProgress: ((leaves: number) => void) | null = null;

  private constructor(instance: WebAssembly.Instance, self: { engine?: WasmEngine }) {
    this.ex = instance.exports as unknown as Exports;
    self.engine = this;
  }

  /** wasm のバイト列またはコンパイル済みモジュールからエンジンを作る。 */
  static async create(source: BufferSource | WebAssembly.Module): Promise<WasmEngine> {
    const holder: { engine?: WasmEngine } = {};
    const imports = { env: { progress: (leaves: number) => holder.engine?.onProgress?.(leaves) } };
    const instance =
      source instanceof WebAssembly.Module
        ? await WebAssembly.instantiate(source, imports)
        : (await WebAssembly.instantiate(source, imports)).instance;
    return new WasmEngine(instance, holder);
  }

  private io(): Int32Array {
    return new Int32Array(this.ex.memory.buffer, this.ex.io_ptr(), this.ex.io_len());
  }

  private setTypes(types: readonly CardType[]): void {
    const io = this.io();
    let pos = 0;
    const put = (v: number) => {
      if (pos >= io.length) throw new Error('too many card types for the wasm engine');
      io[pos++] = v;
    };
    put(types.length);
    for (const t of types) {
      put(t.count);
      put(t.isRange ? 1 : 0);
      put(t.ids.length);
      for (const id of t.ids) put(id);
    }
    this.ex.set_types();
  }

  /** 計算結果を counts に加算し、wasm 側のカウンタを 0 に戻す。 */
  private drain(counts: Float64Array): void {
    const c = new Float64Array(this.ex.memory.buffer, this.ex.counts_ptr(), NUM_CATS);
    for (let i = 0; i < NUM_CATS; i++) counts[i] += c[i];
    this.ex.reset_counts();
  }

  initExact(types: readonly CardType[], n: number): void {
    if (n < 1 || n > MAX_HAND) throw new Error(`hand size must be 1..${MAX_HAND}`);
    this.setTypes(types);
    this.ex.exact_init(n);
    this.ex.reset_counts();
  }

  /** ExactEnumerator.runTask と同じ。 */
  runTask(task: ExactTask, counts: Float64Array, onProgress?: (deltaLeaves: number) => void): number {
    const io = this.io();
    io.set(task.prefix);
    this.onProgress = onProgress ?? null;
    try {
      return this.ex.exact_task(task.prefix.length, task.start);
    } finally {
      this.onProgress = null;
      this.drain(counts);
    }
  }

  initMonteCarlo(types: readonly CardType[], n: number, seed: number): void {
    if (n < 1 || n > MAX_HAND) throw new Error(`hand size must be 1..${MAX_HAND}`);
    const N = types.reduce((a, t) => a + t.count, 0);
    if (N < n) throw new Error('deck is smaller than hand size');
    this.setTypes(types);
    this.ex.mc_init(n, seed | 0);
    this.ex.reset_counts();
  }

  /** MonteCarlo.run と同じ。 */
  runMonteCarlo(samples: number, counts: Float64Array): void {
    this.ex.mc_run(samples);
    this.drain(counts);
  }
}
