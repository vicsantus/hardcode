export interface SingleflightResult<V> {
  readonly value: V;
  /** `true` quando o resultado foi compartilhado entre 2+ chamadores concorrentes. */
  readonly shared: boolean;
}

interface Flight<V> {
  promise: Promise<V>;
  controller: AbortController;
  waiters: number;
  shared: boolean;
}

function getAbortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

/**
 * Singleflight (Request Coalescing): deduplica chamadas assíncronas concorrentes para a mesma chave.
 * Muito usado para evitar *cache stampede* (thundering herd) quando uma chave popular expira sob carga.
 *
 * Ponto Sênior: cancelamento isolado por chamador — se 1 chamador aborta seu `AbortSignal`,
 * apenas a Promise dele rejeita; o trabalho compartilhado só é abortado quando TODOS os
 * chamadores interessados naquela chave tiverem desistido.
 */
export class Singleflight<K = string, V = unknown> {
  private readonly flights = new Map<K, Flight<V>>();

  public get inFlightCount(): number {
    return this.flights.size;
  }

  public isInFlight(key: K): boolean {
    return this.flights.has(key);
  }

  /**
   * Executa `fn` uma única vez por chave enquanto houver uma execução em andamento.
   * Chamadores concorrentes com a mesma chave aguardam o mesmo resultado.
   */
  public do(
    key: K,
    fn: (signal: AbortSignal) => Promise<V>,
    signal?: AbortSignal,
  ): Promise<SingleflightResult<V>> {
    if (typeof fn !== 'function') {
      return Promise.reject(new TypeError('Flight callback must be a function.'));
    }
    if (signal?.aborted) {
      return Promise.reject(getAbortReason(signal));
    }

    let flight = this.flights.get(key);

    if (flight === undefined) {
      const controller = new AbortController();
      const created: Flight<V> = {
        promise: undefined as unknown as Promise<V>,
        controller,
        waiters: 0,
        shared: false,
      };

      // Isola exceção síncrona de `fn` e limpa o mapa sempre ao concluir
      created.promise = Promise.resolve()
        .then(() => fn(controller.signal))
        .finally(() => {
          if (this.flights.get(key) === created) {
            this.flights.delete(key);
          }
        });

      // Evita UnhandledRejection caso todos os chamadores abortem antes da Promise interna falhar
      created.promise.catch(() => {});

      this.flights.set(key, created);
      flight = created;
    } else {
      flight.shared = true;
    }

    flight.waiters++;
    return this.awaitFlight(flight, signal);
  }

  /**
   * Remove a chave do registro imediatamente (como `singleflight.Group.Forget` do Go).
   * Chamadas futuras iniciarão uma nova execução sem aguardar a que ainda está em voo.
   */
  public forget(key: K): boolean {
    return this.flights.delete(key);
  }

  private awaitFlight(
    flight: Flight<V>,
    signal?: AbortSignal,
  ): Promise<SingleflightResult<V>> {
    if (signal === undefined) {
      return flight.promise.then(
        (value) => ({ value, shared: flight.shared }),
      );
    }

    return new Promise<SingleflightResult<V>>((resolve, reject) => {
      let settled = false;

      const onAbort = () => {
        if (settled) {
          return;
        }
        settled = true;
        flight.waiters--;
        // Só cancela o trabalho subjacente se nenhum outro chamador ainda depende dele
        if (flight.waiters === 0) {
          flight.controller.abort(getAbortReason(signal));
        }
        reject(getAbortReason(signal));
      };

      signal.addEventListener('abort', onAbort, { once: true });

      flight.promise.then(
        (value) => {
          if (settled) {
            return;
          }
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve({ value, shared: flight.shared });
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          settled = true;
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }
}
