# hardcode

Repositório de modelos autocontidos em TypeScript (zero dependências externas, compatíveis com Node 24 nativo) para consulta rápida e reuso direto em projetos.

## `queue/` — Filas

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`queue/circular.ts`](./queue/circular.ts) | `enqueue`/`dequeue` O(1), espaço fixo | Fila FIFO limitada com alocação fixa e erro explícito em overflow |
| [`queue/linked.ts`](./queue/linked.ts) | `enqueue`/`dequeue` O(1) pior caso | Fila FIFO ilimitada sem picos de latência de resize |
| [`queue/deque.ts`](./queue/deque.ts) | Push/pop nas 2 pontas O(1) amortizado | Sliding window, work-stealing e acesso `at()` em O(1) com shrink por histerese |
| [`queue/priority.ts`](./queue/priority.ts) | `enqueue`/`dequeue` O(log n), heapify O(n) | Agendamento por prioridade, Top-K (`replace`) e algoritmos gulosos |
| [`queue/async.ts`](./queue/async.ts) | O(1) por operação | Canal producer/consumer assíncrono com backpressure, rendezvous (`capacity: 0`) e `AsyncIterable` |
| [`queue/task.ts`](./queue/task.ts) | O(1) por agendamento | Execução assíncrona com limite de concorrência, load shedding, `pause`/`resume` e `onIdle` |

## `sort/` — Ordenação

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`sort/mergesort.ts`](./sort/mergesort.ts) | O(n log n) pior caso, estável, aux `n/2` | Ordenação estável previsível sem degradação no pior caso |
| [`sort/quicksort.ts`](./sort/quicksort.ts) | O(n log n) esperado, O(n) com duplicados | In-place rápido em dados com alta repetição (3-Way + pilha O(log n)) |
| [`sort/introsort.ts`](./sort/introsort.ts) | O(n log n) pior caso, in-place | Velocidade de QuickSort com fallback de HeapSort (arquitetura do `std::sort`) |
| [`sort/timsort.ts`](./sort/timsort.ts) | O(n) melhor caso, O(n log n) pior caso, estável | Dados reais parcialmente ordenados (arquitetura do V8/Python/Java) |
| [`sort/radix.ts`](./sort/radix.ts) | O(k·n) linear, estável | Ordenação massiva por chave numérica (`Float64`, negativos, `Int32Array`) sem comparações |
| [`sort/topological.ts`](./sort/topological.ts) | O(V + E) ou O((V + E) log V) | Ordenação de dependências (DAGs: builds, migrations, pipelines) com reconstrução de ciclo |

## `cache/` — Cache em Memória

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`cache/lru.ts`](./cache/lru.ts) | O(1) em `get`/`set`/`delete` | Cache limitado por recência com TTL opcional e hook `onEvict` |
| [`cache/lfu.ts`](./cache/lfu.ts) | O(1) em `get`/`set`/`delete` | Cache limitado por frequência de acesso com desempate por LRU |
| [`cache/singleflight.ts`](./cache/singleflight.ts) | O(1) por chave em voo | Evitar *cache stampede* deduplicando chamadas assíncronas concorrentes da mesma chave |

## `resilience/` — Resiliência e Controle de Tráfego

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`resilience/retry.ts`](./resilience/retry.ts) | — | Retentativa assíncrona com *exponential backoff*, *full jitter* e `AbortSignal` |
| [`resilience/circuit-breaker.ts`](./resilience/circuit-breaker.ts) | O(1) por chamada | Falhar rápido quando uma dependência externa degrada (`closed` / `open` / `half-open`) |
| [`resilience/rate-limiter.ts`](./resilience/rate-limiter.ts) | O(1) amortizado | Controle de taxa via `TokenBucket` (burst controlado) e `SlidingWindowRateLimiter` por chave |
| [`resilience/semaphore.ts`](./resilience/semaphore.ts) | O(1) por operação | Exclusão mútua (`Mutex`) e pools de permissão (`Semaphore`) com proteção contra double-release |
| [`resilience/job-dispatcher.ts`](./resilience/job-dispatcher.ts) | O(1) por dispatch | Processador de jobs desacoplado sobre `IQueue` com retry exponencial, DLQ e `shutdown()` seguro |

## `search/` — Busca e Filtragem

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`search/binary-search.ts`](./search/binary-search.ts) | O(log n) | `binarySearch`, `lowerBound`, `upperBound` e `findFirstTrue` sobre predicados monotônicos |
| [`search/trie.ts`](./search/trie.ts) | O(L) por chave | Autocomplete, roteamento por prefixo e `longestPrefixMatch` com poda na deleção |
| [`search/bloom-filter.ts`](./search/bloom-filter.ts) | O(k) por consulta | Teste probabilístico de ausência em memória mínima antes de consultar disco/banco |

## `graph/` — Grafos

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`graph/traversal.ts`](./graph/traversal.ts) | O(V + E) | `bfs`, `shortestPathBFS` (menor caminho sem peso) e `dfs` iterativo sem stack overflow |
| [`graph/dijkstra.ts`](./graph/dijkstra.ts) | O((V + E) log V) | Menor caminho em grafos com pesos não negativos e reconstrução de rota |
| [`graph/union-find.ts`](./graph/union-find.ts) | O(α(n)) amortizado | Conectividade dinâmica, agrupamento de entidades e detecção de ciclos não direcionados |

## `concurrency/` — Coordenação Assíncrona

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`concurrency/batcher.ts`](./concurrency/batcher.ts) | O(1) por `load` | Micro-batcher estilo DataLoader para agrupar chamadas no mesmo tick e eliminar N+1 |
| [`concurrency/rate-control.ts`](./concurrency/rate-control.ts) | O(1) por chamada | `debounce` (com `maxWaitMs`) e `throttle` completos com `leading`/`trailing`, `cancel` e `flush` |
| [`concurrency/event-emitter.ts`](./concurrency/event-emitter.ts) | O(1) `on`/`off`, O(k) `emit` | Pub/Sub fortemente tipado com `unsubscribe`, snapshot na emissão e `waitFor` cancelável |

## `distributed/` — Sistemas Distribuídos e Telemetria

| Arquivo | Complexidade | Quando usar |
| --- | --- | --- |
| [`distributed/consistent-hash.ts`](./distributed/consistent-hash.ts) | O(log(N·V)) por lookup | Sharding com virtual nodes e seleção de réplicas em hosts físicos distintos (`getNodes`) |
| [`distributed/ring-buffer.ts`](./distributed/ring-buffer.ts) | O(1) por operação | Buffer circular sobrescrevível de capacidade fixa para logs recentes e janelas de métricas |
