type EventListener<TArgs extends unknown[]> = (...args: TArgs) => void;

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

/**
 * EventEmitter fortemente tipado por mapa de eventos, com:
 * - `on()` e `once()` retornando função `unsubscribe()` ergonômica
 * - `off()` funcional também para listeners registrados com `once()`
 * - Snapshot na emissão (remover listeners dentro de um handler nunca pula listeners irmãos)
 * - `waitFor(event, signal?)` baseado em Promise com cleanup de `AbortSignal`
 *
 * Exemplo de mapa:
 * `interface AppEvents { 'order:created': [orderId: string, total: number]; shutdown: []; }`
 */
export class TypedEventEmitter<TEvents extends { [K in keyof TEvents]: unknown[] }> {
  private readonly listeners = new Map<keyof TEvents, Map<EventListener<never>, boolean>>();

  // O(1) tempo | Registra listener e retorna callback `unsubscribe` idempotente
  public on<K extends keyof TEvents>(
    event: K,
    listener: EventListener<TEvents[K]>,
  ): () => void {
    let bucket = this.listeners.get(event);
    if (bucket === undefined) {
      bucket = new Map<EventListener<never>, boolean>();
      this.listeners.set(event, bucket);
    }
    bucket.set(listener as EventListener<never>, false);
    return () => {
      this.off(event, listener);
    };
  }

  // O(1) tempo | Executa uma única vez; pode ser cancelado tanto pelo retorno quanto por `off(event, listener)`
  public once<K extends keyof TEvents>(
    event: K,
    listener: EventListener<TEvents[K]>,
  ): () => void {
    let bucket = this.listeners.get(event);
    if (bucket === undefined) {
      bucket = new Map<EventListener<never>, boolean>();
      this.listeners.set(event, bucket);
    }
    bucket.set(listener as EventListener<never>, true);
    return () => {
      this.off(event, listener);
    };
  }

  // O(1) tempo
  public off<K extends keyof TEvents>(
    event: K,
    listener: EventListener<TEvents[K]>,
  ): boolean {
    const bucket = this.listeners.get(event);
    if (bucket === undefined) {
      return false;
    }

    const removed = bucket.delete(listener as EventListener<never>);
    if (bucket.size === 0) {
      this.listeners.delete(event);
    }
    return removed;
  }

  /**
   * Dispara `event` para todos os listeners atuais. Retorna `true` se houve pelo menos um listener.
   * Ponto Sênior: faz snapshot antes de iterar e remove listeners `once` ANTES da chamada,
   * evitando disparos duplicados em emissões reentrantes e pulos durante mutações concorrentes.
   */
  public emit<K extends keyof TEvents>(event: K, ...args: TEvents[K]): boolean {
    const bucket = this.listeners.get(event);
    if (bucket === undefined || bucket.size === 0) {
      return false;
    }

    const snapshot = Array.from(bucket.entries());
    for (const [listener, isOnce] of snapshot) {
      if (isOnce) {
        this.off(event, listener as EventListener<TEvents[K]>);
      }
      (listener as EventListener<TEvents[K]>)(...args);
    }

    return true;
  }

  /** Aguarda a próxima emissão de `event` como Promise, com cancelamento limpo via `AbortSignal`. */
  public waitFor<K extends keyof TEvents>(
    event: K,
    signal?: AbortSignal,
  ): Promise<TEvents[K]> {
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }

    return new Promise<TEvents[K]>((resolve, reject) => {
      let unsubscribe: (() => void) | undefined;

      const onAbort = () => {
        unsubscribe?.();
        reject(getAbortReason(signal!));
      };

      unsubscribe = this.once(event, (...args: TEvents[K]) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(args);
      });

      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  public listenerCount<K extends keyof TEvents>(event: K): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  public removeAllListeners<K extends keyof TEvents>(event?: K): void {
    if (event === undefined) {
      this.listeners.clear();
      return;
    }
    this.listeners.delete(event);
  }
}
