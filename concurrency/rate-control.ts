export interface DebounceOptions {
  /** Executa imediatamente na borda inicial da janela. Padrão: `false`. */
  leading?: boolean;
  /** Executa ao fim da janela com os últimos argumentos recebidos. Padrão: `true`. */
  trailing?: boolean;
  /** Tempo máximo de espera antes de forçar execução mesmo sob chamadas contínuas. */
  maxWaitMs?: number;
  /** Relógio injetável para testes determinísticos (padrão: `Date.now`). */
  now?: () => number;
}

export interface ThrottleOptions {
  /** Executa imediatamente na primeira chamada do intervalo. Padrão: `true`. */
  leading?: boolean;
  /** Garante execução final com os últimos argumentos recebidos durante o intervalo. Padrão: `true`. */
  trailing?: boolean;
  /** Relógio injetável para testes determinísticos (padrão: `Date.now`). */
  now?: () => number;
}

export interface ControlledFunction<TArgs extends unknown[]> {
  (...args: TArgs): void;
  /** Cancela qualquer invocação pendente e libera referências aos argumentos. */
  cancel(): void;
  /** Executa imediatamente se houver invocação pendente no trailing edge. */
  flush(): void;
  /** Indica se existe uma execução agendada aguardando disparo. */
  pending(): boolean;
}

/**
 * Debounce completo com `leading`, `trailing`, `maxWaitMs`, `cancel()` e `flush()`.
 *
 * Ponto Sênior:
 * - Limpa `lastArgs` imediatamente após invocar ou cancelar para não reter payloads grandes no GC.
 * - Com `leading: true` e `trailing: true`, uma única chamada dispara apenas uma vez (sem duplicação).
 * - Respeita `lastInvokeTime` para evitar violação de intervalo após disparos no trailing edge.
 */
export function debounce<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  waitMs: number,
  options: DebounceOptions = {},
): ControlledFunction<TArgs> {
  if (typeof fn !== 'function') {
    throw new TypeError('Callback must be a function.');
  }
  if (!Number.isFinite(waitMs) || waitMs < 0) {
    throw new RangeError('waitMs must be a non-negative finite number.');
  }

  const { leading = false, trailing = true, maxWaitMs, now = Date.now } = options;

  if (maxWaitMs !== undefined && (!Number.isFinite(maxWaitMs) || maxWaitMs < 0)) {
    throw new RangeError('maxWaitMs must be a non-negative finite number.');
  }

  let timer: ReturnType<typeof setTimeout> | undefined = undefined;
  let lastArgs: TArgs | undefined = undefined;
  let lastCallTime: number | undefined = undefined;
  let lastInvokeTime: number | undefined = undefined;

  const invoke = (time: number): void => {
    const args = lastArgs;
    lastArgs = undefined;
    lastInvokeTime = time;
    if (args !== undefined) {
      fn(...args);
    }
  };

  const remainingWait = (time: number): number => {
    const sinceLastCall = lastCallTime === undefined ? 0 : time - lastCallTime;
    const waitRemaining = waitMs - sinceLastCall;

    if (maxWaitMs === undefined || lastInvokeTime === undefined) {
      return Math.max(0, waitRemaining);
    }

    const maxWaitRemaining = maxWaitMs - (time - lastInvokeTime);
    return Math.max(0, Math.min(waitRemaining, maxWaitRemaining));
  };

  const shouldInvokeOnTimer = (time: number): boolean => {
    if (lastCallTime === undefined) {
      return false;
    }
    const sinceLastCall = time - lastCallTime;
    if (sinceLastCall >= waitMs) {
      return true;
    }
    if (maxWaitMs !== undefined && lastInvokeTime !== undefined && time - lastInvokeTime >= maxWaitMs) {
      return true;
    }
    return false;
  };

  const onTimer = (): void => {
    const current = now();
    if (shouldInvokeOnTimer(current)) {
      timer = undefined;
      if (trailing && lastArgs !== undefined) {
        invoke(current);
      } else {
        lastArgs = undefined;
      }
      return;
    }

    timer = setTimeout(onTimer, remainingWait(current));
  };

  const controlled = ((...args: TArgs): void => {
    const current = now();
    const isLeadingEligible =
      leading &&
      timer === undefined &&
      (lastInvokeTime === undefined || current - lastInvokeTime >= waitMs);

    lastCallTime = current;
    lastArgs = args;

    if (isLeadingEligible) {
      invoke(current);
      if (trailing) {
        timer = setTimeout(onTimer, waitMs);
      }
      return;
    }

    // Novo burst após ociosidade: reinicia a contagem de `maxWaitMs` a partir desta chamada,
    // senão o `lastInvokeTime` do burst anterior faz o maxWait parecer vencido e dispara na hora
    if (
      lastInvokeTime === undefined ||
      (timer === undefined && current - lastInvokeTime >= (maxWaitMs ?? waitMs))
    ) {
      lastInvokeTime = current;
    }

    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(onTimer, remainingWait(current));
  }) as ControlledFunction<TArgs>;

  controlled.cancel = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    lastArgs = undefined;
    lastCallTime = undefined;
    lastInvokeTime = undefined;
  };

  controlled.flush = (): void => {
    if (timer === undefined) {
      return;
    }
    clearTimeout(timer);
    timer = undefined;
    if (trailing && lastArgs !== undefined) {
      invoke(now());
    } else {
      lastArgs = undefined;
    }
  };

  controlled.pending = (): boolean => timer !== undefined && lastArgs !== undefined;

  return controlled;
}

/**
 * Throttle completo (garante no máximo 1 execução a cada `intervalMs`),
 * reutilizando `debounce` com `maxWaitMs = intervalMs`.
 */
export function throttle<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  intervalMs: number,
  options: ThrottleOptions = {},
): ControlledFunction<TArgs> {
  const { leading = true, trailing = true, now } = options;
  return debounce(fn, intervalMs, {
    leading,
    trailing,
    maxWaitMs: intervalMs,
    now,
  });
}
