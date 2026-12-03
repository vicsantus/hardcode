export interface IQueue<T> extends Iterable<T> {
  readonly size: number;
  readonly isEmpty: boolean;
  enqueue(item: T): void;
  dequeue(): T | undefined;
  peek(): T | undefined;
}

const DEFAULT_MIN_CAPACITY = 16;
// Limite seguro para manter operações bitwise (& mask) dentro de inteiros 32-bit positivos
const MAX_CAPACITY = 1 << 30;

function nextPowerOfTwo(value: number): number {
  if (value <= 1) {
    return 1;
  }
  return 1 << (32 - Math.clz32(value - 1));
}

export class Deque<T> implements IQueue<T> {
  private buffer: Array<T | undefined>;
  private readonly minCapacity: number;
  private head = 0;
  private tail = 0;
  private count = 0;

  constructor(initialCapacity = DEFAULT_MIN_CAPACITY) {
    if (!Number.isInteger(initialCapacity) || initialCapacity <= 0 || initialCapacity > MAX_CAPACITY) {
      throw new RangeError(`Initial capacity must be an integer between 1 and ${MAX_CAPACITY}.`);
    }

    // capacidade sempre em potência de 2 permite wrap-around com `& mask`
    // (inclusive para índices negativos em pushFront/popBack) e evita custo de módulo (%)
    this.minCapacity = nextPowerOfTwo(initialCapacity);
    this.buffer = new Array<T | undefined>(this.minCapacity);
  }

  public get size(): number {
    return this.count;
  }

  public get isEmpty(): boolean {
    return this.count === 0;
  }

  public get capacity(): number {
    return this.buffer.length;
  }

  // O(1) amortizado | O(1) espaço auxiliar (O(n) apenas durante resize)
  public pushBack(item: T): void {
    if (this.count === this.buffer.length) {
      this.grow();
    }

    this.buffer[this.tail] = item;
    this.tail = (this.tail + 1) & (this.buffer.length - 1);
    this.count++;
  }

  // O(1) amortizado | O(1) espaço auxiliar
  public pushFront(item: T): void {
    if (this.count === this.buffer.length) {
      this.grow();
    }

    this.head = (this.head - 1) & (this.buffer.length - 1);
    this.buffer[this.head] = item;
    this.count++;
  }

  // O(1) amortizado | O(1) espaço auxiliar
  public popFront(): T | undefined {
    if (this.count === 0) {
      return undefined;
    }

    const item = this.buffer[this.head];
    // zera o slot removido para liberar referências ao GC imediatamente
    this.buffer[this.head] = undefined;
    this.head = (this.head + 1) & (this.buffer.length - 1);
    this.count--;
    this.maybeShrink();

    return item;
  }

  // O(1) amortizado | O(1) espaço auxiliar
  public popBack(): T | undefined {
    if (this.count === 0) {
      return undefined;
    }

    this.tail = (this.tail - 1) & (this.buffer.length - 1);
    const item = this.buffer[this.tail];
    this.buffer[this.tail] = undefined;
    this.count--;
    this.maybeShrink();

    return item;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public peekFront(): T | undefined {
    return this.count === 0 ? undefined : this.buffer[this.head];
  }

  // O(1) tempo | O(1) espaço auxiliar
  public peekBack(): T | undefined {
    if (this.count === 0) {
      return undefined;
    }
    return this.buffer[(this.tail - 1) & (this.buffer.length - 1)];
  }

  // O(1) tempo | Aceita índices negativos como Array.prototype.at
  public at(index: number): T | undefined {
    if (!Number.isInteger(index)) {
      return undefined;
    }
    const normalized = index < 0 ? this.count + index : index;
    if (normalized < 0 || normalized >= this.count) {
      return undefined;
    }
    return this.buffer[(this.head + normalized) & (this.buffer.length - 1)];
  }

  // Aliases para compatibilidade direta com IQueue<T> (FIFO)
  public enqueue(item: T): void {
    this.pushBack(item);
  }

  public dequeue(): T | undefined {
    return this.popFront();
  }

  public peek(): T | undefined {
    return this.peekFront();
  }

  // O(1) tempo | Restaura a capacidade mínima e descarta referências antigas
  public clear(): void {
    this.buffer = new Array<T | undefined>(this.minCapacity);
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }

  // Itera da frente para trás sem mutar o deque nem expor o buffer interno
  public *[Symbol.iterator](): Iterator<T> {
    const mask = this.buffer.length - 1;
    for (let i = 0; i < this.count; i++) {
      yield this.buffer[(this.head + i) & mask] as T;
    }
  }

  private grow(): void {
    if (this.buffer.length >= MAX_CAPACITY) {
      throw new RangeError(`Deque maximum capacity (${MAX_CAPACITY}) reached.`);
    }
    this.resize(this.buffer.length << 1);
  }

  private maybeShrink(): void {
    // reduz pela metade apenas em <= 25% de ocupação (histerese)
    // para evitar thrashing de resize alternando push/pop na fronteira de 50%
    if (this.buffer.length > this.minCapacity && this.count <= this.buffer.length >>> 2) {
      this.resize(this.buffer.length >>> 1);
    }
  }

  private resize(newCapacity: number): void {
    const next = new Array<T | undefined>(newCapacity);
    const oldMask = this.buffer.length - 1;

    for (let i = 0; i < this.count; i++) {
      next[i] = this.buffer[(this.head + i) & oldMask];
    }

    this.buffer = next;
    this.head = 0;
    this.tail = this.count;
  }
}
