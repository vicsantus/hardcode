export type Comparator<T> = (a: T, b: T) => number;

export class CycleError<T = unknown> extends Error {
  public readonly cycle: readonly T[];

  constructor(cycle: readonly T[]) {
    super(`Cyclic dependency detected: ${cycle.map(String).join(' -> ')}`);
    this.name = 'CycleError';
    this.cycle = cycle;
  }
}

export interface TopologicalSortOptions<T> {
  /** Nós opcionais (útil para incluir nós isolados que não participam de nenhuma aresta). */
  nodes?: Iterable<T>;
  /** Arestas direcionadas `[from, to]`, indicando que `from` precisa vir ANTES de `to`. */
  edges: Iterable<readonly [from: T, to: T]>;
  /**
   * Comparador opcional para ordem determinística (ex: lexicográfica) entre nós prontos simultaneamente.
   * Sem `compare`: O(V + E). Com `compare`: O((V + E) log V).
   */
  compare?: Comparator<T>;
}

// Min-heap interno compacto usado apenas quando o chamador solicita desempate determinístico
class MinHeap<T> {
  private readonly items: T[] = [];
  private readonly compare: Comparator<T>;

  constructor(compare: Comparator<T>) {
    this.compare = compare;
  }

  public get size(): number {
    return this.items.length;
  }

  public push(value: T): void {
    this.items.push(value);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      if (this.compare(value, this.items[parent] as T) >= 0) {
        break;
      }
      this.items[idx] = this.items[parent] as T;
      idx = parent;
    }
    this.items[idx] = value;
  }

  public pop(): T | undefined {
    const length = this.items.length;
    if (length === 0) {
      return undefined;
    }
    const top = this.items[0] as T;
    const last = this.items.pop() as T;
    if (length > 1) {
      let idx = 0;
      const half = (length - 1) >>> 1;
      while (idx < half) {
        let best = idx * 2 + 1;
        const right = best + 1;
        if (right < length - 1 && this.compare(this.items[right] as T, this.items[best] as T) < 0) {
          best = right;
        }
        if (this.compare(last, this.items[best] as T) <= 0) {
          break;
        }
        this.items[idx] = this.items[best] as T;
        idx = best;
      }
      this.items[idx] = last;
    }
    return top;
  }
}

// Ponto Sênior: DFS iterativa de 3 cores reconstrói o ciclo exato para diagnóstico real
// sem risco de stack overflow mesmo em grafos com dezenas de milhares de nós
function findCycle<T>(adjacency: Map<T, Set<T>>, inDegree: Map<T, number>): T[] {
  // 0 = não visitado, 1 = na pilha atual (em processamento), 2 = totalmente explorado
  const state = new Map<T, number>();

  for (const start of adjacency.keys()) {
    if ((inDegree.get(start) ?? 0) === 0 || state.get(start) === 2) {
      continue;
    }

    const path: T[] = [start];
    const stack: Array<{ node: T; iter: Iterator<T> }> = [
      { node: start, iter: adjacency.get(start)!.values() },
    ];
    state.set(start, 1);

    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const next = top.iter.next();

      if (next.done) {
        state.set(top.node, 2);
        stack.pop();
        path.pop();
        continue;
      }

      const neighbor = next.value;
      const neighborState = state.get(neighbor) ?? 0;

      if (neighborState === 1) {
        const cycleStart = path.indexOf(neighbor);
        return [...path.slice(cycleStart), neighbor];
      }

      if (neighborState === 0) {
        state.set(neighbor, 1);
        path.push(neighbor);
        stack.push({ node: neighbor, iter: adjacency.get(neighbor)!.values() });
      }
    }
  }

  return [];
}

/**
 * Ordenação Topológica via Algoritmo de Kahn (iterativo).
 * Ideal para grafos de dependência (builds, migrations, pipelines, resolução de pacotes).
 *
 * - Tempo: O(V + E) sem `compare` | O((V + E) log V) com `compare` determinístico
 * - Espaço auxiliar: O(V + E)
 * - Lança `CycleError<T>` contendo o caminho exato do ciclo se o grafo não for um DAG
 */
export function topologicalSort<T>(options: TopologicalSortOptions<T>): T[] {
  const { nodes, edges, compare } = options;

  if (compare !== undefined && typeof compare !== 'function') {
    throw new TypeError('Comparator must be a function.');
  }

  const adjacency = new Map<T, Set<T>>();
  const inDegree = new Map<T, number>();

  const ensureNode = (node: T): void => {
    if (!adjacency.has(node)) {
      adjacency.set(node, new Set<T>());
      inDegree.set(node, 0);
    }
  };

  if (nodes) {
    for (const node of nodes) {
      ensureNode(node);
    }
  }

  // Deduplica arestas repetidas com `Set` para manter `inDegree` sempre consistente
  for (const [from, to] of edges) {
    ensureNode(from);
    ensureNode(to);

    const neighbors = adjacency.get(from)!;
    if (!neighbors.has(to)) {
      neighbors.add(to);
      inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
    }
  }

  const result: T[] = [];

  if (compare !== undefined) {
    const ready = new MinHeap<T>(compare);
    for (const [node, degree] of inDegree) {
      if (degree === 0) {
        ready.push(node);
      }
    }

    while (ready.size > 0) {
      const current = ready.pop() as T;
      result.push(current);

      for (const neighbor of adjacency.get(current)!) {
        const nextDegree = inDegree.get(neighbor)! - 1;
        inDegree.set(neighbor, nextDegree);
        if (nextDegree === 0) {
          ready.push(neighbor);
        }
      }
    }
  } else {
    // Fila FIFO por índice (sem `Array.shift()` O(n)): cada nó entra e sai no máximo uma vez
    const ready: T[] = [];
    for (const [node, degree] of inDegree) {
      if (degree === 0) {
        ready.push(node);
      }
    }

    let head = 0;
    while (head < ready.length) {
      const current = ready[head++] as T;
      result.push(current);

      for (const neighbor of adjacency.get(current)!) {
        const nextDegree = inDegree.get(neighbor)! - 1;
        inDegree.set(neighbor, nextDegree);
        if (nextDegree === 0) {
          ready.push(neighbor);
        }
      }
    }
  }

  if (result.length !== adjacency.size) {
    throw new CycleError(findCycle(adjacency, inDegree));
  }

  return result;
}
