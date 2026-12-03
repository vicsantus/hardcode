export interface TokenBucketOptions {
  /** Capacidade máxima de rajada (burst). */
  capacity: number;
  /** Taxa contínua de reposição em tokens por segundo. */
  refillRatePerSec: number;
  /** Relógio injetável para testes determinísticos (padrão: `Date.now`). */
  now?: () => number;
}

/**
 * Token Bucket Rate Limiter (O(1) tempo | O(1) espaço):
 * permite rajadas controladas até `capacity` enquanto mantém taxa média de `refillRatePerSec`.
 */
export class TokenBucket {
  private readonly capacity: number;
  private readonly refillRatePerMs: number;
  private readonly now: () => number;
  private tokens: number;
  private lastRefillAt: number;

  constructor(options: TokenBucketOptions) {
    const { capacity, refillRatePerSec, now = Date.now } = options;

    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new RangeError('Capacity must be a positive finite number.');
    }
    if (!Number.isFinite(refillRatePerSec) || refillRatePerSec <= 0) {
      throw new RangeError('refillRatePerSec must be a positive finite number.');
    }

    this.capacity = capacity;
    this.refillRatePerMs = refillRatePerSec / 1000;
    this.now = now;
    this.tokens = capacity;
    this.lastRefillAt = now();
  }

  public get availableTokens(): number {
    this.refill();
    return this.tokens;
  }

  // O(1) tempo | Consome `cost` tokens se disponíveis; caso contrário não altera o saldo
  public tryConsume(cost = 1): boolean {
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new RangeError('Token cost must be a positive finite number.');
    }

    this.refill();
    if (this.tokens < cost) {
      return false;
    }

    this.tokens -= cost;
    return true;
  }

  /** Retorna quantos ms faltam para acumular `cost` tokens (ou `Infinity` se `cost > capacity`). */
  public msUntilNext(cost = 1): number {
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new RangeError('Token cost must be a positive finite number.');
    }
    if (cost > this.capacity) {
      return Infinity;
    }

    this.refill();
    if (this.tokens >= cost) {
      return 0;
    }
    return Math.ceil((cost - this.tokens) / this.refillRatePerMs);
  }

  private refill(): void {
    const current = this.now();
    const elapsedMs = current - this.lastRefillAt;
    // Ponto Sênior: ignora saltos negativos do relógio (ex: ajuste NTP) para nunca subtrair tokens
    if (elapsedMs <= 0) {
      return;
    }

    this.tokens = Math.min(this.capacity, this.tokens + elapsedMs * this.refillRatePerMs);
    this.lastRefillAt = current;
  }
}

export interface SlidingWindowOptions {
  /** Máximo de requisições permitidas dentro da janela. */
  limit: number;
  /** Duração da janela móvel em milissegundos. */
  windowMs: number;
  /** Relógio injetável para testes determinísticos (padrão: `Date.now`). */
  now?: () => number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAfterMs: number;
}

interface KeyWindow {
  timestamps: number[];
  head: number;
}

/**
 * Sliding Window Log Rate Limiter por chave (ex: userId, IP, API key).
 * Impede o efeito de "rajada dupla na borda" comum em Fixed Window counters.
 *
 * - Tempo: O(1) amortizado por requisição (fila por índice + compactação preguiçosa)
 * - Espaço: O(K * limit) — chame `cleanup()` periodicamente em cenários de alta cardinalidade
 */
export class SlidingWindowRateLimiter<K = string> {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly windows = new Map<K, KeyWindow>();

  constructor(options: SlidingWindowOptions) {
    const { limit, windowMs, now = Date.now } = options;

    if (!Number.isInteger(limit) || limit <= 0) {
      throw new RangeError('Limit must be a positive integer.');
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new RangeError('windowMs must be a positive finite number.');
    }

    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  public get trackedKeys(): number {
    return this.windows.size;
  }

  public consume(key: K): RateLimitDecision {
    const current = this.now();
    const cutoff = current - this.windowMs;
    let entry = this.windows.get(key);

    if (entry === undefined) {
      entry = { timestamps: [], head: 0 };
      this.windows.set(key, entry);
    } else {
      this.pruneEntry(entry, cutoff);
    }

    const activeCount = entry.timestamps.length - entry.head;

    if (activeCount >= this.limit) {
      const oldest = entry.timestamps[entry.head]!;
      return {
        allowed: false,
        remaining: 0,
        resetAfterMs: Math.max(0, oldest + this.windowMs - current),
      };
    }

    entry.timestamps.push(current);
    const remaining = this.limit - (activeCount + 1);
    const oldest = entry.timestamps[entry.head]!;

    return {
      allowed: true,
      remaining,
      resetAfterMs: Math.max(0, oldest + this.windowMs - current),
    };
  }

  /** Remove chaves totalmente expiradas para evitar crescimento ilimitado de memória. */
  public cleanup(): number {
    const cutoff = this.now() - this.windowMs;
    let removed = 0;

    for (const [key, entry] of this.windows) {
      this.pruneEntry(entry, cutoff);
      if (entry.head >= entry.timestamps.length) {
        this.windows.delete(key);
        removed++;
      }
    }

    return removed;
  }

  private pruneEntry(entry: KeyWindow, cutoff: number): void {
    while (entry.head < entry.timestamps.length && entry.timestamps[entry.head]! <= cutoff) {
      entry.head++;
    }

    // Compacta o array apenas quando o desperdício no prefixo passa da metade
    if (entry.head > 0 && entry.head * 2 >= entry.timestamps.length) {
      entry.timestamps = entry.timestamps.slice(entry.head);
      entry.head = 0;
    }
  }
}
