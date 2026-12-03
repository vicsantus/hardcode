export type EvictionReason = 'capacity' | 'expired' | 'deleted' | 'cleared';

export interface LRUCacheOptions<K, V> {
  /** Capacidade máxima de entradas em memória. */
  capacity: number;
  /** TTL padrão em milissegundos (opcional). Pode ser sobrescrito por entrada em `set()`. */
  ttlMs?: number;
  /** Callback opcional acionado quando uma entrada sai do cache. */
  onEvict?: (key: K, value: V, reason: EvictionReason) => void;
  /** Relógio injetável para determinismo (padrão: `Date.now`). */
  now?: () => number;
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number | undefined;
}

/**
 * LRU Cache O(1) baseado na ordem de inserção garantida pelo `Map` nativo do JS,
 * com suporte opcional a TTL (expiração preguiçosa + limpeza manual) e hook `onEvict`.
 *
 * - Tempo: O(1) em `get`, `set`, `delete`, `peek` e `has`
 * - Espaço: O(capacity)
 */
export class LRUCache<K, V> implements Iterable<[K, V]> {
  private readonly capacity: number;
  private readonly defaultTtlMs: number | undefined;
  private readonly onEvict: ((key: K, value: V, reason: EvictionReason) => void) | undefined;
  private readonly now: () => number;
  private readonly store = new Map<K, CacheEntry<V>>();

  constructor(options: LRUCacheOptions<K, V>) {
    const { capacity, ttlMs, onEvict, now = Date.now } = options;

    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('Capacity must be a positive integer.');
    }
    if (ttlMs !== undefined && (!Number.isFinite(ttlMs) || ttlMs <= 0)) {
      throw new RangeError('TTL must be a positive finite number.');
    }

    this.capacity = capacity;
    this.defaultTtlMs = ttlMs;
    this.onEvict = onEvict;
    this.now = now;
  }

  /** Quantidade atual armazenada (pode incluir entradas expiradas ainda não acessadas). */
  public get size(): number {
    return this.store.size;
  }

  // O(1) tempo | Promove a chave para mais recente ao ler
  public get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (entry === undefined) {
      return undefined;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      this.onEvict?.(key, entry.value, 'expired');
      return undefined;
    }

    // Ponto Sênior: `delete` + `set` no Map nativo move a chave para o fim (mais recente) em O(1)
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  // O(1) tempo | Lê sem alterar a recência da chave
  public peek(key: K): V | undefined {
    const entry = this.store.get(key);
    if (entry === undefined) {
      return undefined;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      this.onEvict?.(key, entry.value, 'expired');
      return undefined;
    }

    return entry.value;
  }

  // O(1) tempo | Não promove recência, mas descarta se expirado
  public has(key: K): boolean {
    const entry = this.store.get(key);
    if (entry === undefined) {
      return false;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      this.onEvict?.(key, entry.value, 'expired');
      return false;
    }

    return true;
  }

  // O(1) tempo | Insere ou atualiza promovendo para mais recente e evictando o LRU se cheio
  public set(key: K, value: V, ttlMs: number | undefined = this.defaultTtlMs): void {
    if (ttlMs !== undefined && (!Number.isFinite(ttlMs) || ttlMs <= 0)) {
      throw new RangeError('TTL must be a positive finite number.');
    }

    const expiresAt = ttlMs !== undefined ? this.now() + ttlMs : undefined;

    if (this.store.has(key)) {
      this.store.delete(key);
      this.store.set(key, { value, expiresAt });
      return;
    }

    if (this.store.size >= this.capacity) {
      const oldestKey = this.store.keys().next().value as K;
      const oldestEntry = this.store.get(oldestKey)!;
      this.store.delete(oldestKey);
      const reason: EvictionReason = this.isExpired(oldestEntry) ? 'expired' : 'capacity';
      this.onEvict?.(oldestKey, oldestEntry.value, reason);
    }

    this.store.set(key, { value, expiresAt });
  }

  // O(1) tempo
  public delete(key: K): boolean {
    const entry = this.store.get(key);
    if (entry === undefined) {
      return false;
    }

    this.store.delete(key);
    const reason: EvictionReason = this.isExpired(entry) ? 'expired' : 'deleted';
    this.onEvict?.(key, entry.value, reason);
    return true;
  }

  // O(n) tempo | Remove entradas vencidas proativamente (útil para jobs periódicos de limpeza)
  public purgeExpired(): number {
    let removed = 0;
    const current = this.now();

    for (const [key, entry] of this.store) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= current) {
        this.store.delete(key);
        this.onEvict?.(key, entry.value, 'expired');
        removed++;
      }
    }

    return removed;
  }

  public clear(): void {
    if (this.onEvict) {
      for (const [key, entry] of this.store) {
        this.onEvict(key, entry.value, 'cleared');
      }
    }
    this.store.clear();
  }

  // Itera do menos recente para o mais recente, ignorando expirados e sem promover recência
  public *[Symbol.iterator](): Iterator<[K, V]> {
    const current = this.now();
    for (const [key, entry] of this.store) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= current) {
        this.store.delete(key);
        this.onEvict?.(key, entry.value, 'expired');
        continue;
      }
      yield [key, entry.value];
    }
  }

  private isExpired(entry: CacheEntry<V>): boolean {
    return entry.expiresAt !== undefined && entry.expiresAt <= this.now();
  }
}
