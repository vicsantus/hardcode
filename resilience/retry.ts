export type JitterMode = 'full' | 'equal' | 'none';

export interface RetryOptions {
  /** Total máximo de execuções (1 inicial + retentativas). Padrão: 3. */
  maxAttempts?: number;
  /** Atraso base da primeira retentativa em ms. Padrão: 100. */
  baseDelayMs?: number;
  /** Teto máximo de espera entre tentativas em ms. Padrão: 30_000. */
  maxDelayMs?: number;
  /** Estratégia de jitter contra thundering herd. Padrão: `'full'`. */
  jitter?: JitterMode;
  /** Permite abortar retentativas imediatamente para erros não recuperáveis (ex: HTTP 400). */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  /** Hook para observabilidade (logs/métricas) antes de aguardar o backoff. */
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
  /** Cancela imediatamente o sleep ou impede novas tentativas. */
  signal?: AbortSignal;
  /** Fonte aleatória injetável para testes determinísticos (padrão: `Math.random`). */
  random?: () => number;
}

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

export function computeBackoffDelay(
  retryIndex: number,
  baseDelayMs: number,
  maxDelayMs: number,
  jitter: JitterMode,
  random: () => number = Math.random,
): number {
  const capped = Math.min(maxDelayMs, baseDelayMs * 2 ** retryIndex);

  if (jitter === 'none') {
    return capped;
  }
  if (jitter === 'equal') {
    return capped / 2 + random() * (capped / 2);
  }
  // Full jitter (recomendação AWS Architecture): espalha uniformemente em [0, capped]
  return random() * capped;
}

// Sleep cancelável sem vazar timer nem listener no AbortSignal
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(getAbortReason(signal));
  }
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(getAbortReason(signal!));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executa uma operação assíncrona com Retry, Exponential Backoff, Full Jitter e `AbortSignal`.
 *
 * Ponto Sênior:
 * - Nunca faz retry quando o erro decorre de `signal.aborted`.
 * - Limpa `setTimeout` e `removeEventListener` em todos os caminhos para não vazar handles nem memória.
 */
export async function retry<T>(
  fn: (attempt: number, signal?: AbortSignal) => Promise<T> | T,
  options: RetryOptions = {},
): Promise<T> {
  if (typeof fn !== 'function') {
    throw new TypeError('Operation must be a function.');
  }

  const {
    maxAttempts = 3,
    baseDelayMs = 100,
    maxDelayMs = 30_000,
    jitter = 'full',
    shouldRetry = () => true,
    onRetry,
    signal,
    random = Math.random,
  } = options;

  if (!Number.isInteger(maxAttempts) || maxAttempts <= 0) {
    throw new RangeError('maxAttempts must be a positive integer.');
  }
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) {
    throw new RangeError('baseDelayMs must be a non-negative finite number.');
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs) {
    throw new RangeError('maxDelayMs must be a finite number >= baseDelayMs.');
  }

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw getAbortReason(signal);
    }

    try {
      return await fn(attempt, signal);
    } catch (error) {
      lastError = error;

      if (signal?.aborted) {
        throw getAbortReason(signal);
      }

      if (attempt >= maxAttempts || !shouldRetry(error, attempt)) {
        throw error;
      }

      const delayMs = computeBackoffDelay(attempt - 1, baseDelayMs, maxDelayMs, jitter, random);
      onRetry?.(error, attempt, delayMs);
      await sleep(delayMs, signal);
    }
  }

  throw lastError;
}
