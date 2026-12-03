export interface IQueue<T> extends Iterable<T> {
  readonly size: number;
  readonly isEmpty: boolean;
  enqueue(item: T): void;
  dequeue(): T | undefined;
  peek(): T | undefined;
}

export class QueueOverflowError extends Error {
  constructor(capacity: number) {
    super(`Queue capacity limit (${capacity}) reached.`);
    this.name = 'QueueOverflowError';
  }
}

export class CircularQueue<T> implements IQueue<T> {
  private readonly buffer: Array<T | undefined>;
  private readonly capacity: number;
  private head = 0;
  private tail = 0;
  private count = 0;

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('Capacity must be a positive integer.');
    }
    this.capacity = capacity;
    this.buffer = new Array<T | undefined>(capacity);
  }

  public get size(): number {
    return this.count;
  }

  public get isEmpty(): boolean {
    return this.count === 0;
  }

  public get isFull(): boolean {
    return this.count === this.capacity;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public enqueue(item: T): void {
    if (this.isFull) {
      throw new QueueOverflowError(this.capacity);
    }

    this.buffer[this.tail] = item;
    this.tail = (this.tail + 1) % this.capacity;
    this.count++;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public dequeue(): T | undefined {
    if (this.isEmpty) {
      return undefined;
    }

    const item = this.buffer[this.head];
    // libera a referência no buffer para evitar memory leak no GC
    this.buffer[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this.count--;

    return item;
  }

  public peek(): T | undefined {
    return this.isEmpty ? undefined : this.buffer[this.head];
  }

  // Permite usar `for (const item of queue)` sem expor o array interno
  public *[Symbol.iterator](): Iterator<T> {
    for (let i = 0; i < this.count; i++) {
      const index = (this.head + i) % this.capacity;
      yield this.buffer[index] as T;
    }
  }
}