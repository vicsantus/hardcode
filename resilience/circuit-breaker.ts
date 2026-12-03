export type CircuitState = 'closed' | 'open' | 'half-open';

export class CircuitOpenError extends Error {
  public readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super(`Circuit breaker is open. Retry after ${Math.ceil(retryAfterMs)}ms.`);
    this.name = 'CircuitOpenError';
    this.retryAfterMs = Math.max(0, retryAfterMs);
  }
}

export interface CircuitBreakerOptions {
  /** Falhas consecutivas em `closed` necessárias para abrir o circuito. */
  failureThreshold: number;
  /** Tempo em ms que o circuito permanece aberto antes de testar recuperação (`half-open`). */
  resetTimeoutMs: number;
  /** Sucessos consecutivos em `half-open` para voltar a `closed`. Padrão: 1. */
  successThreshold?: number;
  /** Limite de chamadas de sondagem simultâneas em `half-open` (evita probe storm). Padrão: 1. */
  halfOpenMaxConcurrent?: number;
  /** Classifica se um erro conta como falha da dependência (ex: ignorar erros 4xx de validação). */
  isFailure?: (error: unknown) => boolean;
  /** Hook para métricas/alertas de transição de estado. */
  onStateChange?: (from: CircuitState, to: CircuitState) => void;
  /** Relógio injetável para testes determinísticos (padrão: `Date.now`). */
  now?: () => number;
}

/**
 * Circuit Breaker com máquina de estados `closed -> open -> half-open -> closed`.
 * Falha rápido quando uma dependência externa degrada, impedindo efeito cascata e esgotamento de pool.
 */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly successThreshold: number;
  private readonly halfOpenMaxConcurrent: number;
  private readonly isFailure: (error: unknown) => boolean;
  private readonly onStateChange: ((from: CircuitState, to: CircuitState) => void) | undefined;
  private readonly now: () => number;

  private currentState: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private halfOpenSuccesses = 0;
  private halfOpenInFlight = 0;
  private openedAt = 0;

  constructor(options: CircuitBreakerOptions) {
    const {
      failureThreshold,
      resetTimeoutMs,
      successThreshold = 1,
      halfOpenMaxConcurrent = 1,
      isFailure = () => true,
      onStateChange,
      now = Date.now,
    } = options;

    if (!Number.isInteger(failureThreshold) || failureThreshold <= 0) {
      throw new RangeError('failureThreshold must be a positive integer.');
    }
    if (!Number.isFinite(resetTimeoutMs) || resetTimeoutMs <= 0) {
      throw new RangeError('resetTimeoutMs must be a positive finite number.');
    }
    if (!Number.isInteger(successThreshold) || successThreshold <= 0) {
      throw new RangeError('successThreshold must be a positive integer.');
    }
    if (!Number.isInteger(halfOpenMaxConcurrent) || halfOpenMaxConcurrent <= 0) {
      throw new RangeError('halfOpenMaxConcurrent must be a positive integer.');
    }

    this.failureThreshold = failureThreshold;
    this.resetTimeoutMs = resetTimeoutMs;
    this.successThreshold = successThreshold;
    this.halfOpenMaxConcurrent = halfOpenMaxConcurrent;
    this.isFailure = isFailure;
    this.onStateChange = onStateChange;
    this.now = now;
  }

  public get state(): CircuitState {
    if (this.currentState === 'open' && this.now() >= this.openedAt + this.resetTimeoutMs) {
      this.transitionTo('half-open');
    }
    return this.currentState;
  }

  public get failures(): number {
    return this.consecutiveFailures;
  }

  /** Executa `fn` protegida pelo circuito; falha imediatamente com `CircuitOpenError` se aberto. */
  public async execute<T>(fn: () => Promise<T> | T): Promise<T> {
    if (typeof fn !== 'function') {
      throw new TypeError('Protected operation must be a function.');
    }

    const current = this.state;

    if (current === 'open') {
      throw new CircuitOpenError(this.openedAt + this.resetTimeoutMs - this.now());
    }

    const isProbe = current === 'half-open';
    if (isProbe) {
      // Ponto Sênior: limita sondagens simultâneas em half-open para não bombardear um serviço recém-recuperado
      if (this.halfOpenInFlight >= this.halfOpenMaxConcurrent) {
        throw new CircuitOpenError(0);
      }
      this.halfOpenInFlight++;
    }

    try {
      const result = await fn();
      this.recordSuccess(isProbe);
      return result;
    } catch (error) {
      this.recordFailure(error, isProbe);
      throw error;
    }
  }

  /** Reseta manualmente o circuito para `closed`. */
  public reset(): void {
    this.consecutiveFailures = 0;
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
    if (this.currentState !== 'closed') {
      this.transitionTo('closed');
    }
  }

  private recordSuccess(isProbe: boolean): void {
    if (isProbe) {
      this.halfOpenInFlight = Math.max(0, this.halfOpenInFlight - 1);
      if (this.currentState === 'half-open') {
        this.halfOpenSuccesses++;
        if (this.halfOpenSuccesses >= this.successThreshold) {
          this.consecutiveFailures = 0;
          this.halfOpenSuccesses = 0;
          this.transitionTo('closed');
        }
      }
      return;
    }

    this.consecutiveFailures = 0;
  }

  private recordFailure(error: unknown, isProbe: boolean): void {
    if (isProbe) {
      this.halfOpenInFlight = Math.max(0, this.halfOpenInFlight - 1);
    }

    // Ponto Sênior: erros de negócio/cliente filtrados por `isFailure` não disparam o circuito
    if (!this.isFailure(error)) {
      return;
    }

    if (isProbe) {
      if (this.currentState === 'half-open') {
        this.openedAt = this.now();
        this.halfOpenSuccesses = 0;
        this.transitionTo('open');
      }
      return;
    }

    if (this.currentState === 'closed') {
      this.consecutiveFailures++;
      if (this.consecutiveFailures >= this.failureThreshold) {
        this.openedAt = this.now();
        this.transitionTo('open');
      }
    }
  }

  private transitionTo(next: CircuitState): void {
    const previous = this.currentState;
    if (previous === next) {
      return;
    }
    this.currentState = next;
    if (next === 'half-open') {
      this.halfOpenSuccesses = 0;
      this.halfOpenInFlight = 0;
    }
    this.onStateChange?.(previous, next);
  }
}
