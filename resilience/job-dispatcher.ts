/**
 * Job Dispatcher com Retry (Exponential Backoff + Full Jitter) usando Strategy Pattern (`IRetryStrategy`)
 * e Injeção de Dependência (`IQueue<Job<TPayload>>`).
 *
 * Consome jobs de uma fila, executa um handler assíncrono e, em caso de erro, reagenda o job
 * com atraso exponencial até atingir `maxAttempts` — encaminhando falhas definitivas (ou overflow
 * no reagendamento) para o callback de Dead Letter Queue (`onDeadLetter`).
 */

export interface IQueue<T> extends Iterable<T> {
  readonly size: number;
  readonly isEmpty: boolean;
  enqueue(item: T): void;
  dequeue(): T | undefined;
  peek(): T | undefined;
}

export class DispatcherClosedError extends Error {
  constructor() {
    super('JobDispatcher is closed and no longer accepts jobs.');
    this.name = 'DispatcherClosedError';
  }
}

// 1. PORTA DE ESTRATÉGIA (Open/Closed Principle)
export interface IRetryStrategy {
  getDelayMs(attempt: number): number;
  shouldRetry(attempt: number, error?: unknown): boolean;
}

export interface ExponentialBackoffOptions {
  /** Quantidade máxima de retentativas após a falha inicial. */
  maxAttempts: number;
  /** Atraso base da 1ª retentativa em ms. */
  baseDelayMs: number;
  /** Teto máximo do atraso exponencial em ms. Padrão: 30_000. */
  maxDelayMs?: number;
  /** Fonte aleatória injetável para testes determinísticos (padrão: `Math.random`). */
  random?: () => number;
}

export class ExponentialBackoffStrategy implements IRetryStrategy {
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly random: () => number;

  constructor(options: ExponentialBackoffOptions) {
    const { maxAttempts, baseDelayMs, maxDelayMs = 30_000, random = Math.random } = options;

    if (!Number.isInteger(maxAttempts) || maxAttempts < 0) {
      throw new RangeError('maxAttempts must be a non-negative integer.');
    }
    if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0) {
      throw new RangeError('baseDelayMs must be a non-negative finite number.');
    }
    if (!Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs) {
      throw new RangeError('maxDelayMs must be a finite number >= baseDelayMs.');
    }

    this.maxAttempts = maxAttempts;
    this.baseDelayMs = baseDelayMs;
    this.maxDelayMs = maxDelayMs;
    this.random = random;
  }

  public shouldRetry(attempt: number): boolean {
    return attempt <= this.maxAttempts;
  }

  public getDelayMs(attempt: number): number {
    // Ponto Sênior: `attempt` é 1-based na 1ª retentativa (`2 ** (attempt - 1)` evita dobrar já no 1º retry),
    // com teto `maxDelayMs` e Full Jitter proporcional para evitar thundering herd
    const exponent = Math.max(0, attempt - 1);
    const capped = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** exponent);
    return this.random() * capped;
  }
}

// 2. ENTIDADE / VALUE OBJECT DE DOMÍNIO
export interface Job<TPayload> {
  readonly id: string;
  readonly payload: TPayload;
  readonly attempts: number;
}

export interface JobDispatcherOptions<TPayload> {
  queue: IQueue<Job<TPayload>>;
  retryStrategy: IRetryStrategy;
  handler: (payload: TPayload, job: Job<TPayload>) => Promise<void>;
  /** Callback de Dead Letter Queue (DLQ) chamado quando um job falha definitivamente ou não pode ser reenfileirado. */
  onDeadLetter?: (job: Job<TPayload>, error: unknown) => void | Promise<void>;
}

// 3. SERVIÇO DE APLICAÇÃO DESACOPLADO (Dependency Inversion + Composition)
export class JobDispatcher<TPayload> {
  private readonly queue: IQueue<Job<TPayload>>;
  private readonly retryStrategy: IRetryStrategy;
  private readonly handler: (payload: TPayload, job: Job<TPayload>) => Promise<void>;
  private readonly onDeadLetter:
    | ((job: Job<TPayload>, error: unknown) => void | Promise<void>)
    | undefined;
  private readonly pendingTimers = new Map<ReturnType<typeof setTimeout>, Job<TPayload>>();
  private closed = false;

  constructor(options: JobDispatcherOptions<TPayload>) {
    this.queue = options.queue;
    this.retryStrategy = options.retryStrategy;
    this.handler = options.handler;
    this.onDeadLetter = options.onDeadLetter;
  }

  public get pendingRetries(): number {
    return this.pendingTimers.size;
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public submit(id: string, payload: TPayload): void {
    if (this.closed) {
      throw new DispatcherClosedError();
    }
    this.queue.enqueue({ id, payload, attempts: 0 });
  }

  public async processNext(): Promise<boolean> {
    const job = this.queue.dequeue();
    if (job === undefined) {
      return false;
    }

    try {
      await this.handler(job.payload, job);
      return true;
    } catch (error) {
      const nextAttempt = job.attempts + 1;

      if (!this.closed && this.retryStrategy.shouldRetry(nextAttempt, error)) {
        this.scheduleRetry({ ...job, attempts: nextAttempt });
      } else {
        await this.sendToDeadLetter(job, error);
      }

      return false;
    }
  }

  /**
   * Encerra o dispatcher, cancela todos os timers de retry pendentes e encaminha os jobs
   * que aguardavam retry para a DLQ (com `DispatcherClosedError`), sem perdê-los em silêncio.
   * Ponto Sênior: sem `shutdown()`, timers pendentes mantêm o processo vivo ou disparam após encerramento.
   */
  public async shutdown(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    const orphanedJobs = Array.from(this.pendingTimers.values());
    for (const timer of this.pendingTimers.keys()) {
      clearTimeout(timer);
    }
    this.pendingTimers.clear();

    const reason = new DispatcherClosedError();
    await Promise.all(orphanedJobs.map((job) => this.sendToDeadLetterSafely(job, reason)));
  }

  private scheduleRetry(retryJob: Job<TPayload>): void {
    const delay = Math.max(0, this.retryStrategy.getDelayMs(retryJob.attempts));

    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      if (this.closed) {
        return;
      }

      // Ponto Sênior: protege contra `QueueOverflowError` em filas limitadas (ex: CircularQueue)
      // para nunca gerar exceção não tratada dentro do callback de timer
      try {
        this.queue.enqueue(retryJob);
      } catch (enqueueError) {
        void this.sendToDeadLetterSafely(retryJob, enqueueError);
      }
    }, delay);

    this.pendingTimers.set(timer, retryJob);
  }

  private async sendToDeadLetter(job: Job<TPayload>, error: unknown): Promise<void> {
    if (this.onDeadLetter) {
      await this.onDeadLetter(job, error);
      return;
    }
    console.error(`Job ${job.id} failed permanently after ${job.attempts} attempts:`, error);
  }

  // Ponto Sênior: usado fora do fluxo de `processNext` (timer/shutdown), onde uma rejeição de
  // `onDeadLetter` viraria `unhandledRejection` e derrubaria o processo Node
  private async sendToDeadLetterSafely(job: Job<TPayload>, error: unknown): Promise<void> {
    try {
      await this.sendToDeadLetter(job, error);
    } catch (deadLetterError) {
      console.error(`Dead letter handler failed for job ${job.id}:`, deadLetterError);
    }
  }
}
