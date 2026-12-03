// 1. PORTA DE ESTRATÉGIA (Open/Closed Principle)

/**
 * Job Dispatcher com Retry (Exponential Backoff + Jitter) usando Strategy Pattern (IRetryStrategy)
 * e Injeção de Dependência (IQueue<Job<TPayload>>).
 * Ele consome jobs de uma fila, executa um handler assíncrono e, em caso de erro,
 * reagenda o job na fila após um atraso exponencial até atingir
 * maxAttempts (onde entraria uma Dead Letter Queue).
 */

import { IQueue } from "./queue/circular";

// Permite trocar a política de retry sem alterar o processador
export interface IRetryStrategy {
  getDelayMs(attempt: number): number;
  shouldRetry(attempt: number): boolean;
}

export class ExponentialBackoffStrategy implements IRetryStrategy {
  constructor(
    private readonly maxAttempts: number,
    private readonly baseDelayMs: number,
  ) {}

  public shouldRetry(attempt: number): boolean {
    return attempt < this.maxAttempts;
  }

  public getDelayMs(attempt: number): number {
    // Backoff exponencial com jitter para evitar "thundering herd"
    const exponential = this.baseDelayMs * 2 ** attempt;
    const jitter = Math.random() * 100;
    return exponential + jitter;
  }
}

// 2. ENTIDADE / VALUE OBJECT DE DOMÍNIO
export interface Job<TPayload> {
  readonly id: string;
  readonly payload: TPayload;
  readonly attempts: number;
}

// 3. SERVIÇO DE APLICAÇÃO DESACOPLADO (Dependency Inversion + Composition)
// Depende apenas das interfaces IQueue e IRetryStrategy
export class JobDispatcher<TPayload> {
  constructor(
    private readonly queue: IQueue<Job<TPayload>>,
    private readonly retryStrategy: IRetryStrategy,
    private readonly handler: (payload: TPayload) => Promise<void>,
  ) {}

  public submit(id: string, payload: TPayload): void {
    this.queue.enqueue({ id, payload, attempts: 0 });
  }

  public async processNext(): Promise<boolean> {
    const job = this.queue.dequeue();
    if (!job) return false;

    try {
      await this.handler(job.payload);
      return true;
    } catch (error) {
      const nextAttempt = job.attempts + 1;

      if (this.retryStrategy.shouldRetry(nextAttempt)) {
        const delay = this.retryStrategy.getDelayMs(nextAttempt);
        setTimeout(() => {
          this.queue.enqueue({ ...job, attempts: nextAttempt });
        }, delay);
      } else {
        // Aqui entraria o envio para uma Dead Letter Queue (DLQ)
        console.error(`Job ${job.id} failed permanently:`, error);
      }
      return false;
    }
  }
}