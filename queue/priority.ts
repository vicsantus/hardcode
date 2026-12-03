export interface IQueue<T> extends Iterable<T> {
  readonly size: number;
  readonly isEmpty: boolean;
  enqueue(item: T): void;
  dequeue(): T | undefined;
  peek(): T | undefined;
}

/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a` tem maior prioridade que `b` (sai antes)
 * - `0`: prioridades equivalentes
 * - `> 0`: `b` tem maior prioridade que `a`
 *
 * Exemplos:
 * - Min-heap numérico: `(a, b) => a - b`
 * - Max-heap numérico: `(a, b) => b - a`
 *
 * binary heap não é estável para empates de prioridade.
 * Caso precise de desempate FIFO, inclua um contador monotônico no item e compare-o no empate.
 */
export type Comparator<T> = (a: T, b: T) => number;

export class PriorityQueue<T> implements IQueue<T> {
  private heap: T[];
  private readonly compare: Comparator<T>;

  // O(n) tempo ao inicializar com `items` (algoritmo de Floyd), em vez de O(n log n)
  constructor(compare: Comparator<T>, items?: Iterable<T>) {
    if (typeof compare !== 'function') {
      throw new TypeError('Comparator must be a function.');
    }

    this.compare = compare;
    this.heap = items ? Array.from(items) : [];

    if (this.heap.length > 1) {
      this.heapify();
    }
  }

  public get size(): number {
    return this.heap.length;
  }

  public get isEmpty(): boolean {
    return this.heap.length === 0;
  }

  // O(log n) tempo | O(1) espaço auxiliar
  public enqueue(item: T): void {
    this.heap.push(item);
    this.siftUp(this.heap.length - 1);
  }

  // O(log n) tempo | O(1) espaço auxiliar
  public dequeue(): T | undefined {
    const length = this.heap.length;
    if (length === 0) {
      return undefined;
    }

    const top = this.heap[0];
    // `pop()` reduz o array e libera a referência da última posição para o GC
    const last = this.heap.pop() as T;

    if (length > 1) {
      this.heap[0] = last;
      this.siftDown(0);
    }

    return top;
  }

  // O(log n) tempo | Substitui o topo em um único siftDown (útil para algoritmos Top-K)
  public replace(item: T): T | undefined {
    if (this.heap.length === 0) {
      this.heap.push(item);
      return undefined;
    }

    const top = this.heap[0];
    this.heap[0] = item;
    this.siftDown(0);

    return top;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public peek(): T | undefined {
    return this.heap.length === 0 ? undefined : this.heap[0];
  }

  // O(1) tempo | Descarta o array interno para liberar referências ao GC
  public clear(): void {
    this.heap = [];
  }

  // itera em ordem de prioridade sem mutar a fila nem expor a ordem interna do heap
  // O(n log n) tempo | O(n) espaço auxiliar (snapshot já é um heap válido, sem re-heapify)
  public *[Symbol.iterator](): Iterator<T> {
    const snapshot = new PriorityQueue<T>(this.compare);
    snapshot.heap = this.heap.slice();

    while (!snapshot.isEmpty) {
      yield snapshot.dequeue() as T;
    }
  }

  // Algoritmo de Floyd (bottom-up): constrói o heap em O(n)
  private heapify(): void {
    for (let i = (this.heap.length >>> 1) - 1; i >= 0; i--) {
      this.siftDown(i);
    }
  }

  // deslocamento por "buraco" (hole-shifting) faz 1 escrita por nível em vez de 3 (swap)
  private siftUp(index: number): void {
    const item = this.heap[index] as T;

    while (index > 0) {
      const parentIndex = (index - 1) >>> 1;
      const parent = this.heap[parentIndex] as T;

      if (this.compare(item, parent) >= 0) {
        break;
      }

      this.heap[index] = parent;
      index = parentIndex;
    }

    this.heap[index] = item;
  }

  private siftDown(index: number): void {
    const length = this.heap.length;
    const half = length >>> 1;
    const item = this.heap[index] as T;

    while (index < half) {
      let bestIndex = index * 2 + 1;
      let best = this.heap[bestIndex] as T;
      const rightIndex = bestIndex + 1;

      if (rightIndex < length) {
        const right = this.heap[rightIndex] as T;
        if (this.compare(right, best) < 0) {
          bestIndex = rightIndex;
          best = right;
        }
      }

      if (this.compare(item, best) <= 0) {
        break;
      }

      this.heap[index] = best;
      index = bestIndex;
    }

    this.heap[index] = item;
  }
}
