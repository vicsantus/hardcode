export interface WeightedEdge<T> {
  readonly to: T;
  readonly weight: number;
}

export type WeightedGraph<T> = ReadonlyMap<T, Iterable<WeightedEdge<T>>>;

export interface DijkstraResult<T> {
  readonly distances: Map<T, number>;
  readonly previous: Map<T, T>;
}

interface HeapItem<T> {
  node: T;
  distance: number;
}

// Min-heap interno compacto por distância
class DistanceMinHeap<T> {
  private readonly items: Array<HeapItem<T>> = [];

  public get size(): number {
    return this.items.length;
  }

  public push(item: HeapItem<T>): void {
    this.items.push(item);
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >>> 1;
      if (item.distance >= this.items[parent]!.distance) {
        break;
      }
      this.items[idx] = this.items[parent]!;
      idx = parent;
    }
    this.items[idx] = item;
  }

  public pop(): HeapItem<T> | undefined {
    const length = this.items.length;
    if (length === 0) {
      return undefined;
    }
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (length > 1) {
      let idx = 0;
      const newLen = length - 1;
      const half = newLen >>> 1;
      while (idx < half) {
        let best = idx * 2 + 1;
        const right = best + 1;
        if (right < newLen && this.items[right]!.distance < this.items[best]!.distance) {
          best = right;
        }
        if (last.distance <= this.items[best]!.distance) {
          break;
        }
        this.items[idx] = this.items[best]!;
        idx = best;
      }
      this.items[idx] = last;
    }
    return top;
  }
}

/**
 * Algoritmo de Dijkstra para menor caminho em grafos com pesos NÃO negativos.
 *
 * - Tempo: O((V + E) log V) usando binary min-heap com lazy deletion (descarta entradas obsoletas)
 * - Encerra antecipadamente quando `target` opcional é liquidado
 * - Lança `RangeError` se encontrar aresta com peso negativo ou não finito
 */
export function dijkstra<T>(
  graph: WeightedGraph<T>,
  start: T,
  target?: T,
): DijkstraResult<T> {
  const distances = new Map<T, number>([[start, 0]]);
  const previous = new Map<T, T>();
  const heap = new DistanceMinHeap<T>();
  heap.push({ node: start, distance: 0 });

  while (heap.size > 0) {
    const { node, distance } = heap.pop()!;

    // Ponto Sênior: lazy deletion — ignora entradas antigas no heap já superadas por rota menor
    const bestKnown = distances.get(node);
    if (bestKnown !== undefined && distance > bestKnown) {
      continue;
    }

    if (target !== undefined && node === target) {
      break;
    }

    const edges = graph.get(node);
    if (edges === undefined) {
      continue;
    }

    for (const edge of edges) {
      if (!Number.isFinite(edge.weight) || edge.weight < 0) {
        throw new RangeError(`Dijkstra requires non-negative finite edge weights (got ${edge.weight}).`);
      }

      const candidate = distance + edge.weight;
      const currentBest = distances.get(edge.to);

      if (currentBest === undefined || candidate < currentBest) {
        distances.set(edge.to, candidate);
        previous.set(edge.to, node);
        heap.push({ node: edge.to, distance: candidate });
      }
    }
  }

  return { distances, previous };
}

/** Reconstrói o menor caminho `[start, ..., target]` a partir do mapa `previous` retornado por `dijkstra`. */
export function reconstructPath<T>(
  previous: ReadonlyMap<T, T>,
  start: T,
  target: T,
): T[] | undefined {
  if (start === target) {
    return [start];
  }
  if (!previous.has(target)) {
    return undefined;
  }

  const path: T[] = [];
  let current: T | undefined = target;
  while (current !== undefined) {
    path.push(current);
    if (current === start) {
      path.reverse();
      return path;
    }
    current = previous.get(current);
  }

  return undefined;
}
