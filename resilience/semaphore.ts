export type ReleaseFn = () => void;

interface Waiter {
  resolve(release: ReleaseFn): void;
  reject(reason: unknown): void;
  cleanup(): void;
}

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function shiftSet<V>(set: Set<V>): V | undefined {
  const first = set.values().next();
  if (first.done) {
    return undefined;
  }
  set.delete(first.value);
  return first.value;
}

/**
 * Semáforo assíncrono (Counting Semaphore) com FIFO estrito, cancelamento via `AbortSignal`
 * e proteção contra double-release.
 *
 * Útil para limitar acesso concorrente a pools (conexões de banco, file descriptors, locks de recursos).
 */
export class Semaphore {
  private readonly maxPermits: number;
  private available: number;
  private readonly waiters = new Set<Waiter>();

  constructor(permits: number) {
    if (!Number.isInteger(permits) || permits <= 0) {
      throw new RangeError('Permits must be a positive integer.');
    }
    this.maxPermits = permits;
    this.available = permits;
  }

  public get capacity(): number {
    return this.maxPermits;
  }

  public get availablePermits(): number {
    return this.available;
  }

  public get waitingCount(): number {
    return this.waiters.size;
  }

  // O(1) tempo | Tenta adquirir uma permissão imediatamente sem aguardar
  public tryAcquire(): ReleaseFn | undefined {
    if (this.available <= 0) {
      return undefined;
    }
    this.available--;
    return this.createRelease();
  }

  // O(1) tempo | Adquire uma permissão ou aguarda em ordem FIFO até uma ficar livre
  public acquire(signal?: AbortSignal): Promise<ReleaseFn> {
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }

    if (this.available > 0) {
      this.available--;
      return Promise.resolve(this.createRelease());
    }

    return new Promise<ReleaseFn>((resolve, reject) => {
      let onAbort: (() => void) | undefined;

      const waiter: Waiter = {
        resolve,
        reject,
        cleanup: () => {
          if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
          }
        },
      };

      if (signal) {
        onAbort = () => {
          if (this.waiters.delete(waiter)) {
            reject(getAbortReason(signal));
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.waiters.add(waiter);
    });
  }

  /** Executa `fn` com uma permissão adquirida e garante `release()` mesmo em exceções. */
  public async runExclusive<T>(fn: () => Promise<T> | T, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  // Ponto Sênior: `released` garante idempotência — chamar `release()` duas vezes nunca
  // cria permissões fantasmas acima de `maxPermits` nem quebra exclusão mútua
  private createRelease(): ReleaseFn {
    let released = false;

    return () => {
      if (released) {
        return;
      }
      released = true;

      const next = shiftSet(this.waiters);
      if (next !== undefined) {
        next.cleanup();
        next.resolve(this.createRelease());
        return;
      }

      this.available++;
    };
  }
}

/**
 * Mutex assíncrono (exclusão mútua estrita — especialização de `Semaphore(1)`).
 * Garante que apenas uma seção crítica assíncrona execute por vez sobre o mesmo recurso.
 */
export class Mutex {
  private readonly semaphore = new Semaphore(1);

  public get isLocked(): boolean {
    return this.semaphore.availablePermits === 0;
  }

  public get waitingCount(): number {
    return this.semaphore.waitingCount;
  }

  public lock(signal?: AbortSignal): Promise<ReleaseFn> {
    return this.semaphore.acquire(signal);
  }

  public tryLock(): ReleaseFn | undefined {
    return this.semaphore.tryAcquire();
  }

  public runExclusive<T>(fn: () => Promise<T> | T, signal?: AbortSignal): Promise<T> {
    return this.semaphore.runExclusive(fn, signal);
  }
}
