/**
 * Ring Buffer sobrescrevível de capacidade fixa.
 * Diferente da `CircularQueue` (que lança `QueueOverflowError` quando cheia), o `RingBuffer`
 * descarta automaticamente o item mais antigo ao receber um novo item — ideal para logs recentes,
 * janelas deslizantes de métricas, telemetria e buffers de áudio/rede sem realocação de memória.
 *
 * - Tempo: O(1) em `push`, `shift`, `peekOldest`, `peekNewest` e `at`
 * - Espaço: O(capacity) fixo e pré-alocado
 */
export class RingBuffer<T> implements Iterable<T> {
  private readonly buffer: Array<T | undefined>;
  private readonly capacity: number;
  private head = 0;
  private tail = 0;
  private count = 0;
  private dropped = 0;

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

  public get maxCapacity(): number {
    return this.capacity;
  }

  public get isEmpty(): boolean {
    return this.count === 0;
  }

  public get isFull(): boolean {
    return this.count === this.capacity;
  }

  /** Total acumulado de itens descartados por sobrescrita (útil para métricas de backpressure). */
  public get overwrittenCount(): number {
    return this.dropped;
  }

  /**
   * Insere um item no final do buffer.
   * Se estiver cheio, sobrescreve o item mais antigo e o retorna (ou `undefined` se havia vaga).
   */
  public push(item: T): T | undefined {
    let overwritten: T | undefined = undefined;

    if (this.count === this.capacity) {
      overwritten = this.buffer[this.head];
      this.head = (this.head + 1) % this.capacity;
      this.dropped++;
    } else {
      this.count++;
    }

    this.buffer[this.tail] = item;
    this.tail = (this.tail + 1) % this.capacity;
    return overwritten;
  }

  // O(1) tempo | Remove e retorna o item mais antigo liberando a referência para o GC
  public shift(): T | undefined {
    if (this.count === 0) {
      return undefined;
    }

    const item = this.buffer[this.head];
    this.buffer[this.head] = undefined;
    this.head = (this.head + 1) % this.capacity;
    this.count--;
    return item;
  }

  public peekOldest(): T | undefined {
    return this.count === 0 ? undefined : this.buffer[this.head];
  }

  public peekNewest(): T | undefined {
    if (this.count === 0) {
      return undefined;
    }
    const lastIndex = (this.tail - 1 + this.capacity) % this.capacity;
    return this.buffer[lastIndex];
  }

  // O(1) tempo | Aceita índices negativos (`-1` = mais recente, `0` = mais antigo)
  public at(index: number): T | undefined {
    if (!Number.isInteger(index)) {
      return undefined;
    }
    const normalized = index < 0 ? this.count + index : index;
    if (normalized < 0 || normalized >= this.count) {
      return undefined;
    }
    return this.buffer[(this.head + normalized) % this.capacity];
  }

  // O(capacity) | Zera todos os slots para liberar referências ao GC sem realocar o buffer
  public clear(): void {
    this.buffer.fill(undefined);
    this.head = 0;
    this.tail = 0;
    this.count = 0;
  }

  public toArray(): T[] {
    const result = new Array<T>(this.count);
    for (let i = 0; i < this.count; i++) {
      result[i] = this.buffer[(this.head + i) % this.capacity] as T;
    }
    return result;
  }

  // Itera do mais antigo para o mais recente sem expor o buffer interno
  public *[Symbol.iterator](): Iterator<T> {
    for (let i = 0; i < this.count; i++) {
      yield this.buffer[(this.head + i) % this.capacity] as T;
    }
  }
}
