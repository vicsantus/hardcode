export class QueueOverflowError extends Error {
  constructor(capacity: number) {
    super(`Queue capacity limit (${capacity}) reached.`);
    this.name = 'QueueOverflowError';
  }
}

export class QueueClearedError extends Error {
  constructor(message = 'Queued task was cancelled because the queue was cleared.') {
    super(message);
    this.name = 'QueueClearedError';
  }
}

export interface TaskQueueOptions {
  /** Número máximo de tasks executando em paralelo. */
  concurrency: number;
  /** Limite máximo de tasks aguardando na fila (load shedding). Padrão: `Infinity`. */
  maxQueueSize?: number;
  /** Se `false`, a fila inicia pausada até `resume()` ser chamado. Padrão: `true`. */
  autoStart?: boolean;
}

export interface TaskOptions {
  signal?: AbortSignal;
}

export type Task<T> = (signal?: AbortSignal) => Promise<T> | T;

interface QueueEntry<T = unknown> {
  task: Task<T>;
  signal: AbortSignal | undefined;
  resolve(value: T): void;
  reject(reason: unknown): void;
  cleanup(): void;
}

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

// `Set` mantém ordem FIFO e permite cancelamento de tasks aguardando em O(1)
function shiftSet<V>(set: Set<V>): V | undefined {
  const first = set.values().next();
  if (first.done) {
    return undefined;
  }
  set.delete(first.value);
  return first.value;
}

export class TaskQueue {
  private readonly concurrency: number;
  private readonly maxQueueSize: number;
  private readonly pendingQueue = new Set<QueueEntry>();
  private readonly idleWaiters = new Set<() => void>();
  private activeCount = 0;
  private paused: boolean;
  private pumping = false;

  constructor(options: TaskQueueOptions) {
    const { concurrency, maxQueueSize = Infinity, autoStart = true } = options;

    if (!Number.isInteger(concurrency) || concurrency <= 0) {
      throw new RangeError('Concurrency must be a positive integer.');
    }
    if (maxQueueSize !== Infinity && (!Number.isInteger(maxQueueSize) || maxQueueSize < 0)) {
      throw new RangeError('Max queue size must be a non-negative integer or Infinity.');
    }

    this.concurrency = concurrency;
    this.maxQueueSize = maxQueueSize;
    this.paused = !autoStart;
  }

  /** Quantidade de tasks em execução neste instante. */
  public get running(): number {
    return this.activeCount;
  }

  /** Quantidade de tasks aguardando uma vaga de concorrência. */
  public get queued(): number {
    return this.pendingQueue.size;
  }

  /** Total de trabalho ativo + enfileirado. */
  public get size(): number {
    return this.activeCount + this.pendingQueue.size;
  }

  public get isEmpty(): boolean {
    return this.activeCount === 0 && this.pendingQueue.size === 0;
  }

  public get isPaused(): boolean {
    return this.paused;
  }

  // O(1) tempo | Enfileira e retorna a Promise isolada do resultado da task
  public add<T>(task: Task<T>, options?: TaskOptions): Promise<T> {
    if (typeof task !== 'function') {
      return Promise.reject(new TypeError('Task must be a function.'));
    }

    const signal = options?.signal;
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }

    const canRunNow = !this.paused && this.activeCount + this.pendingQueue.size < this.concurrency;
    if (!canRunNow && this.pendingQueue.size >= this.maxQueueSize) {
      return Promise.reject(new QueueOverflowError(this.maxQueueSize));
    }

    return new Promise<T>((resolve, reject) => {
      let onAbort: (() => void) | undefined;

      const entry: QueueEntry<T> = {
        task,
        signal,
        resolve,
        reject,
        // remove o listener assim que a task inicia ou é descartada para evitar leak no AbortSignal
        cleanup: () => {
          if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
          }
        },
      };

      if (signal) {
        onAbort = () => {
          if (this.pendingQueue.delete(entry as QueueEntry)) {
            reject(getAbortReason(signal));
            this.checkIdle();
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.pendingQueue.add(entry as QueueEntry);
      this.pump();
    });
  }

  /** Impede o início de novas tasks da fila (tasks já em execução continuam normalmente). */
  public pause(): void {
    this.paused = true;
  }

  /** Retoma o consumo da fila até o limite de concorrência. */
  public resume(): void {
    if (!this.paused) {
      return;
    }
    this.paused = false;
    this.pump();
  }

  /**
   * Cancela todas as tasks aguardando na fila (não interrompe tasks já em execução).
   * Rejeita explicitamente cada Promise enfileirada para evitar chamadas penduradas indefinidamente.
   */
  public clear(reason: unknown = new QueueClearedError()): void {
    while (this.pendingQueue.size > 0) {
      const entry = shiftSet(this.pendingQueue)!;
      entry.cleanup();
      entry.reject(reason);
    }
    this.checkIdle();
  }

  /** Resolve quando não houver nenhuma task em execução nem aguardando na fila. */
  public onIdle(): Promise<void> {
    if (this.isEmpty) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      this.idleWaiters.add(resolve);
    });
  }

  // guarda `pumping` evita recursão ilimitada / stack overflow quando milhares
  // de tasks lançam exceções síncronas em sequência, mantendo o loop estritamente iterativo
  private pump(): void {
    if (this.pumping) {
      return;
    }

    this.pumping = true;
    try {
      while (!this.paused && this.activeCount < this.concurrency && this.pendingQueue.size > 0) {
        const entry = shiftSet(this.pendingQueue)!;
        entry.cleanup();
        this.activeCount++;
        void this.run(entry);
      }
    } finally {
      this.pumping = false;
    }

    this.checkIdle();
  }

  // Isola falhas síncronas e assíncronas: uma task com erro nunca trava os slots de concorrência
  private async run(entry: QueueEntry): Promise<void> {
    try {
      const result = await entry.task(entry.signal);
      entry.resolve(result);
    } catch (error) {
      entry.reject(error);
    } finally {
      this.activeCount--;
      this.pump();
    }
  }

  private checkIdle(): void {
    if (this.isEmpty && this.idleWaiters.size > 0) {
      while (this.idleWaiters.size > 0) {
        const resolve = shiftSet(this.idleWaiters)!;
        resolve();
      }
    }
  }
}
