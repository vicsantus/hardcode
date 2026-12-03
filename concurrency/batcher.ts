export interface BatcherOptions<K, V> {
  /**
   * Função que resolve um lote de chaves em uma única operação (ex: `SELECT ... WHERE id IN (...)`).
   * Deve retornar um array do mesmo tamanho e na mesma ordem de `keys`.
   * Itens individuais que sejam instâncias de `Error` rejeitam apenas os chamadores daquela chave.
   */
  batchFn: (keys: readonly K[]) => Promise<readonly (V | Error)[]>;
  /** Limite máximo de chaves por lote (dispara imediatamente ao atingir). Padrão: `Infinity`. */
  maxBatchSize?: number;
  /**
   * Janela de coleta em ms antes do disparo.
   * - `0` (padrão): agrupa todas as chamadas do mesmo tick via `queueMicrotask` (estilo DataLoader).
   * - `> 0`: agrupa chamadas dentro de uma janela temporal com `setTimeout`.
   */
  windowMs?: number;
  /** Deduplica chaves idênticas dentro do mesmo lote pendente. Padrão: `true`. */
  deduplicate?: boolean;
  /** Extrator opcional de identificador para deduplicar chaves que sejam objetos. */
  keyToId?: (key: K) => unknown;
}

interface DeferredSlot<V> {
  resolve(value: V): void;
  reject(reason: unknown): void;
}

interface PendingBatch<K, V> {
  keys: K[];
  slots: Array<Array<DeferredSlot<V>>>;
  indexByKeyId: Map<unknown, number>;
}

/**
 * Micro-batcher estilo DataLoader: agrupa chamadas individuais `load(key)` concorrentes
 * em uma única chamada em lote (`batchFn`), eliminando consultas N+1.
 *
 * Ponto Sênior:
 * - Deduplica chaves repetidas no mesmo lote sem reter cache entre lotes (evita dados obsoletos).
 * - Isola falhas por item (`Error` no array de retorno) e valida cardinalidade do retorno.
 */
export class Batcher<K, V> {
  private readonly batchFn: (keys: readonly K[]) => Promise<readonly (V | Error)[]>;
  private readonly maxBatchSize: number;
  private readonly windowMs: number;
  private readonly deduplicate: boolean;
  private readonly keyToId: (key: K) => unknown;

  private pending: PendingBatch<K, V> | undefined = undefined;
  private scheduled = false;
  private timer: ReturnType<typeof setTimeout> | undefined = undefined;

  constructor(options: BatcherOptions<K, V>) {
    const {
      batchFn,
      maxBatchSize = Infinity,
      windowMs = 0,
      deduplicate = true,
      keyToId = (key: K) => key,
    } = options;

    if (typeof batchFn !== 'function') {
      throw new TypeError('batchFn must be a function.');
    }
    if (maxBatchSize !== Infinity && (!Number.isInteger(maxBatchSize) || maxBatchSize <= 0)) {
      throw new RangeError('maxBatchSize must be a positive integer or Infinity.');
    }
    if (!Number.isFinite(windowMs) || windowMs < 0) {
      throw new RangeError('windowMs must be a non-negative finite number.');
    }

    this.batchFn = batchFn;
    this.maxBatchSize = maxBatchSize;
    this.windowMs = windowMs;
    this.deduplicate = deduplicate;
    this.keyToId = keyToId;
  }

  public get pendingSize(): number {
    return this.pending?.keys.length ?? 0;
  }

  public load(key: K): Promise<V> {
    return new Promise<V>((resolve, reject) => {
      if (this.pending === undefined) {
        this.pending = {
          keys: [],
          slots: [],
          indexByKeyId: new Map<unknown, number>(),
        };
      }

      const batch = this.pending;
      const deferred: DeferredSlot<V> = { resolve, reject };

      if (this.deduplicate) {
        const id = this.keyToId(key);
        const existingIndex = batch.indexByKeyId.get(id);
        if (existingIndex !== undefined) {
          batch.slots[existingIndex]!.push(deferred);
          return;
        }
        batch.indexByKeyId.set(id, batch.keys.length);
      }

      batch.keys.push(key);
      batch.slots.push([deferred]);

      if (batch.keys.length >= this.maxBatchSize) {
        this.flush();
        return;
      }

      this.scheduleFlush();
    });
  }

  public loadMany(keys: Iterable<K>): Promise<V[]> {
    const promises: Array<Promise<V>> = [];
    for (const key of keys) {
      promises.push(this.load(key));
    }
    return Promise.all(promises);
  }

  /** Dispara imediatamente qualquer lote acumulado (útil em graceful shutdown). */
  public flush(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.scheduled = false;

    const batch = this.pending;
    if (batch === undefined || batch.keys.length === 0) {
      return;
    }
    this.pending = undefined;

    void this.dispatch(batch);
  }

  private scheduleFlush(): void {
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;

    if (this.windowMs === 0) {
      queueMicrotask(() => {
        if (this.scheduled) {
          this.flush();
        }
      });
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, this.windowMs);
  }

  private async dispatch(batch: PendingBatch<K, V>): Promise<void> {
    let values: readonly (V | Error)[];

    try {
      values = await this.batchFn(batch.keys);
    } catch (error) {
      for (const listeners of batch.slots) {
        for (const deferred of listeners) {
          deferred.reject(error);
        }
      }
      return;
    }

    if (!Array.isArray(values) || values.length !== batch.keys.length) {
      const mismatchError = new TypeError(
        `batchFn must return an array of length ${batch.keys.length} (got ${Array.isArray(values) ? values.length : typeof values}).`,
      );
      for (const listeners of batch.slots) {
        for (const deferred of listeners) {
          deferred.reject(mismatchError);
        }
      }
      return;
    }

    for (let i = 0; i < batch.slots.length; i++) {
      const value = values[i] as V | Error;
      const listeners = batch.slots[i]!;

      if (value instanceof Error) {
        for (const deferred of listeners) {
          deferred.reject(value);
        }
      } else {
        for (const deferred of listeners) {
          deferred.resolve(value);
        }
      }
    }
  }
}
