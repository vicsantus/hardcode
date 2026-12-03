export interface IQueue<T> extends Iterable<T> {
  readonly size: number;
  readonly isEmpty: boolean;
  enqueue(item: T): void;
  dequeue(): T | undefined;
  peek(): T | undefined;
}

interface Node<T> {
  value: T;
  next: Node<T> | undefined;
}

export class LinkedQueue<T> implements IQueue<T> {
  private head: Node<T> | undefined = undefined;
  private tail: Node<T> | undefined = undefined;
  private count = 0;

  constructor(items?: Iterable<T>) {
    if (items) {
      for (const item of items) {
        this.enqueue(item);
      }
    }
  }

  public get size(): number {
    return this.count;
  }

  public get isEmpty(): boolean {
    return this.count === 0;
  }

  // O(1) tempo (pior caso garantido, sem resize) | O(1) espaço auxiliar
  public enqueue(item: T): void {
    const node: Node<T> = { value: item, next: undefined };

    if (this.tail === undefined) {
      this.head = node;
      this.tail = node;
    } else {
      this.tail.next = node;
      this.tail = node;
    }

    this.count++;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public dequeue(): T | undefined {
    const node = this.head;
    if (node === undefined) {
      return undefined;
    }

    this.head = node.next;
    // limpa `tail` ao esvaziar e desvincula `node.next` para evitar
    // retenção transitiva da cadeia inteira caso o nó antigo permaneça em old-space do GC
    if (this.head === undefined) {
      this.tail = undefined;
    }
    node.next = undefined;
    this.count--;

    return node.value;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public peek(): T | undefined {
    return this.head?.value;
  }

  // O(1) tempo | O(1) espaço auxiliar
  public clear(): void {
    this.head = undefined;
    this.tail = undefined;
    this.count = 0;
  }

  // Permite usar `for (const item of queue)` sem expor os nós internos
  public *[Symbol.iterator](): Iterator<T> {
    let current = this.head;
    while (current !== undefined) {
      yield current.value;
      current = current.next;
    }
  }
}
