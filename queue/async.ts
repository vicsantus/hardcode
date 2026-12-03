export class QueueClosedError extends Error {
  constructor(message = 'Queue is closed.') {
    super(message);
    this.name = 'QueueClosedError';
  }
}

export interface AsyncQueueOptions {
  /**
   * Capacidade máxima do buffer antes de aplicar backpressure nos produtores.
   * - `Infinity` (padrão): buffer ilimitado
   * - `N > 0`: buffer limitado com backpressure ao atingir `N`
   * - `0`: canal rendezvous (produtor aguarda um consumidor receber diretamente)
   */
  capacity?: number;
}

interface BufferNode<T> {
  value: T;
  next: BufferNode<T> | undefined;
}

class FifoBuffer<T> {
  private head: BufferNode<T> | undefined = undefined;
  private tail: BufferNode<T> | undefined = undefined;
  public size = 0;

  public push(value: T): void {
    const node: BufferNode<T> = { value, next: undefined };
    if (this.tail === undefined) {
      this.head = node;
      this.tail = node;
    } else {
      this.tail.next = node;
      this.tail = node;
    }
    this.size++;
  }

  public shift(): T | undefined {
    const node = this.head;
    if (node === undefined) {
      return undefined;
    }
    this.head = node.next;
    if (this.head === undefined) {
      this.tail = undefined;
    }
    node.next = undefined;
    this.size--;
    return node.value;
  }
}

interface ConsumerWaiter<T> {
  resolve(result: IteratorResult<T, undefined>): void;
  reject(reason: unknown): void;
  cleanup(): void;
}

interface ProducerWaiter<T> {
  item: T;
  resolve(): void;
  reject(reason: unknown): void;
  cleanup(): void;
}

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

// `Set` preserva ordem FIFO e permite remover waiters cancelados via
// `AbortSignal` em O(1), evitando vazamento de memória por tombstones
function shiftSet<V>(set: Set<V>): V | undefined {
  const first = set.values().next();
  if (first.done) {
    return undefined;
  }
  set.delete(first.value);
  return first.value;
}

export class AsyncQueue<T> implements AsyncIterable<T> {
  private readonly capacity: number;
  private readonly buffer = new FifoBuffer<T>();
  private readonly consumers = new Set<ConsumerWaiter<T>>();
  private readonly producers = new Set<ProducerWaiter<T>>();
  private closed = false;

  constructor(options: AsyncQueueOptions = {}) {
    const capacity = options.capacity ?? Infinity;
    if (capacity !== Infinity && (!Number.isInteger(capacity) || capacity < 0)) {
      throw new RangeError('Capacity must be a non-negative integer or Infinity.');
    }
    this.capacity = capacity;
  }

  public get size(): number {
    return this.buffer.size;
  }

  public get isEmpty(): boolean {
    return this.buffer.size === 0;
  }

  public get isFull(): boolean {
    return this.buffer.size >= this.capacity;
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public get pendingConsumers(): number {
    return this.consumers.size;
  }

  public get pendingProducers(): number {
    return this.producers.size;
  }

  // O(1) tempo | Aplica backpressure suspendendo o produtor quando o buffer está cheio
  public enqueue(item: T, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }
    if (this.closed) {
      return Promise.reject(new QueueClosedError());
    }

    // Fast-path: entrega direta a um consumidor aguardando (zero buffering)
    const consumer = shiftSet(this.consumers);
    if (consumer !== undefined) {
      consumer.cleanup();
      consumer.resolve({ value: item, done: false });
      return Promise.resolve();
    }

    if (this.buffer.size < this.capacity) {
      this.buffer.push(item);
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | undefined;

      const waiter: ProducerWaiter<T> = {
        item,
        resolve,
        reject,
        // remove o listener de abort ao concluir para evitar leak em AbortSignals longevos
        cleanup: () => {
          if (signal && onAbort) {
            signal.removeEventListener('abort', onAbort);
          }
        },
      };

      if (signal) {
        onAbort = () => {
          if (this.producers.delete(waiter)) {
            reject(getAbortReason(signal));
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.producers.add(waiter);
    });
  }

  // O(1) tempo | Tenta enfileirar sem suspender; retorna `false` se o buffer estiver cheio
  public tryEnqueue(item: T): boolean {
    if (this.closed) {
      throw new QueueClosedError();
    }

    const consumer = shiftSet(this.consumers);
    if (consumer !== undefined) {
      consumer.cleanup();
      consumer.resolve({ value: item, done: false });
      return true;
    }

    if (this.buffer.size < this.capacity) {
      this.buffer.push(item);
      return true;
    }

    return false;
  }

  // O(1) tempo | Suspende o consumidor sem polling se a fila estiver vazia; retorna `undefined` após close() + drenagem
  public async dequeue(signal?: AbortSignal): Promise<T | undefined> {
    const result = await this.dequeueResult(signal);
    return result.done ? undefined : result.value;
  }

  // O(1) tempo | Consome imediatamente se houver item disponível (ou produtor em rendezvous), sem suspender
  public tryDequeue(): T | undefined {
    const result = this.tryDequeueResult();
    return result !== undefined && !result.done ? result.value : undefined;
  }

  /**
   * Fecha a fila para novos itens (idempotente):
   * - Itens já no buffer continuam disponíveis até serem drenados pelos consumidores.
   * - Consumidores aguardando recebem sinal de término (`undefined` / fim do `for await`).
   * - Produtores bloqueados por backpressure recebem `QueueClosedError`.
   */
  public close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;

    while (this.consumers.size > 0) {
      const consumer = shiftSet(this.consumers)!;
      consumer.cleanup();
      consumer.resolve({ value: undefined, done: true });
    }

    const error = new QueueClosedError();
    while (this.producers.size > 0) {
      const producer = shiftSet(this.producers)!;
      producer.cleanup();
      producer.reject(error);
    }
  }

  // Permite `for await (const item of queue.values(signal))` com suporte a cancelamento
  public async *values(signal?: AbortSignal): AsyncIterableIterator<T> {
    while (true) {
      const result = await this.dequeueResult(signal);
      if (result.done) {
        return;
      }
      yield result.value;
    }
  }

  // Permite `for await (const item of queue)` sem ambiguidade mesmo quando `T` aceita `undefined`
  public [Symbol.asyncIterator](): AsyncIterableIterator<T> {
    return this.values();
  }

  // retornar `IteratorResult` elimina a ambiguidade entre item `undefined` válido e fila fechada
  private dequeueResult(signal?: AbortSignal): Promise<IteratorResult<T, undefined>> {
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }

    const immediate = this.tryDequeueResult();
    if (immediate !== undefined) {
      return Promise.resolve(immediate);
    }

    if (this.closed) {
      return Promise.resolve({ value: undefined, done: true });
    }

    return new Promise<IteratorResult<T, undefined>>((resolve, reject) => {
      let onAbort: (() => void) | undefined;

      const waiter: ConsumerWaiter<T> = {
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
          if (this.consumers.delete(waiter)) {
            reject(getAbortReason(signal));
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.consumers.add(waiter);
    });
  }

  private tryDequeueResult(): IteratorResult<T, undefined> | undefined {
    if (this.buffer.size > 0) {
      const item = this.buffer.shift() as T;

      // Mantém ordem FIFO estrita e libera o próximo produtor bloqueado por backpressure
      const producer = shiftSet(this.producers);
      if (producer !== undefined) {
        this.buffer.push(producer.item);
        producer.cleanup();
        producer.resolve();
      }

      return { value: item, done: false };
    }

    // Caso rendezvous (`capacity === 0`): transfere direto do produtor para o consumidor
    const producer = shiftSet(this.producers);
    if (producer !== undefined) {
      producer.cleanup();
      producer.resolve();
      return { value: producer.item, done: false };
    }

    return undefined;
  }
}
