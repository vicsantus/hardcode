export interface LFUCacheOptions<K, V> {
  /** Capacidade máxima de entradas em memória. */
  capacity: number;
  /** Callback opcional acionado ao remover o item menos frequente por falta de espaço. */
  onEvict?: (key: K, value: V) => void;
}

interface LFUEntry<V> {
  value: V;
  freq: number;
}

/**
 * LFU Cache (Least Frequently Used) estritamente O(1) com desempate por LRU dentro da mesma frequência.
 *
 * Ponto Sênior: usa `Map<freq, Set<K>>` em vez de listas duplamente ligadas manuais.
 * Como `Set` preserva ordem de inserção com `add`/`delete` O(1), o primeiro item do `Set`
 * em `minFreq` é sempre o menos usado recentemente (LRU) dentre os menos frequentes (LFU).
 *
 * - Tempo: O(1) em `get`, `set`, `delete` e `peek`
 * - Espaço: O(capacity)
 */
export class LFUCache<K, V> implements Iterable<[K, V]> {
  private readonly capacity: number;
  private readonly onEvict: ((key: K, value: V) => void) | undefined;
  private readonly entries = new Map<K, LFUEntry<V>>();
  private readonly buckets = new Map<number, Set<K>>();
  private minFreq = 0;

  constructor(options: LFUCacheOptions<K, V>) {
    const { capacity, onEvict } = options;

    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('Capacity must be a positive integer.');
    }

    this.capacity = capacity;
    this.onEvict = onEvict;
  }

  public get size(): number {
    return this.entries.size;
  }

  // O(1) tempo | Incrementa a frequência da chave e atualiza a posição no novo bucket
  public get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }

    this.touch(key, entry);
    return entry.value;
  }

  // O(1) tempo | Lê sem incrementar a frequência
  public peek(key: K): V | undefined {
    return this.entries.get(key)?.value;
  }

  public has(key: K): boolean {
    return this.entries.has(key);
  }

  // O(1) tempo | Atualiza valor/frequência ou evicta o LFU (desempate LRU) antes de inserir
  public set(key: K, value: V): void {
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      existing.value = value;
      this.touch(key, existing);
      return;
    }

    if (this.entries.size >= this.capacity) {
      this.evictOne();
    }

    const entry: LFUEntry<V> = { value, freq: 1 };
    this.entries.set(key, entry);
    this.addToBucket(1, key);
    this.minFreq = 1;
  }

  // O(1) tempo
  // Ponto Sênior: `delete` pode esvaziar `buckets.get(minFreq)` sem precisar buscar novo mínimo,
  // pois evicção só ocorre quando `size === capacity` — e qualquer novo `set` antes disso redefine `minFreq = 1`
  public delete(key: K): boolean {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return false;
    }

    this.entries.delete(key);
    this.removeFromBucket(entry.freq, key);
    return true;
  }

  public clear(): void {
    this.entries.clear();
    this.buckets.clear();
    this.minFreq = 0;
  }

  public *[Symbol.iterator](): Iterator<[K, V]> {
    for (const [key, entry] of this.entries) {
      yield [key, entry.value];
    }
  }

  private touch(key: K, entry: LFUEntry<V>): void {
    const oldFreq = entry.freq;
    const newFreq = oldFreq + 1;

    this.removeFromBucket(oldFreq, key);
    if (oldFreq === this.minFreq && !this.buckets.has(oldFreq)) {
      this.minFreq = newFreq;
    }

    entry.freq = newFreq;
    this.addToBucket(newFreq, key);
  }

  private evictOne(): void {
    const bucket = this.buckets.get(this.minFreq)!;
    const victimKey = bucket.values().next().value as K;
    const victimEntry = this.entries.get(victimKey)!;

    this.removeFromBucket(this.minFreq, victimKey);
    this.entries.delete(victimKey);
    this.onEvict?.(victimKey, victimEntry.value);
  }

  private addToBucket(freq: number, key: K): void {
    let bucket = this.buckets.get(freq);
    if (bucket === undefined) {
      bucket = new Set<K>();
      this.buckets.set(freq, bucket);
    }
    bucket.add(key);
  }

  private removeFromBucket(freq: number, key: K): void {
    const bucket = this.buckets.get(freq);
    if (bucket === undefined) {
      return;
    }
    bucket.delete(key);
    if (bucket.size === 0) {
      this.buckets.delete(freq);
    }
  }
}
