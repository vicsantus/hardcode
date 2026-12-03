export type Graph<T> = ReadonlyMap<T, Iterable<T>>;

/**
 * Busca em Largura (BFS) iterativa em O(V + E).
 *
 * Ponto Sênior: usa fila por ponteiro `head` em vez de `Array.shift()`, evitando
 * degradação O(V²) em grafos grandes. Retorna os nós na ordem de descoberta por camadas.
 */
export function bfs<T>(
  graph: Graph<T>,
  start: T,
  visit?: (node: T, depth: number) => boolean | void,
): T[] {
  const visited = new Set<T>([start]);
  const order: T[] = [];
  const queue: Array<{ node: T; depth: number }> = [{ node: start, depth: 0 }];
  let head = 0;

  while (head < queue.length) {
    const { node, depth } = queue[head++]!;
    order.push(node);

    // Permite encerramento antecipado se `visit` retornar explicitamente `false`
    if (visit?.(node, depth) === false) {
      break;
    }

    const neighbors = graph.get(node);
    if (neighbors === undefined) {
      continue;
    }

    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push({ node: neighbor, depth: depth + 1 });
      }
    }
  }

  return order;
}

/**
 * Menor caminho em grafo sem pesos via BFS em O(V + E).
 * Encerra assim que `target` é descoberto, retornando o caminho completo ou `undefined` se inalcançável.
 */
export function shortestPathBFS<T>(
  graph: Graph<T>,
  start: T,
  target: T,
): T[] | undefined {
  if (start === target) {
    return [start];
  }

  const visited = new Set<T>([start]);
  const parent = new Map<T, T>();
  const queue: T[] = [start];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++] as T;
    const neighbors = graph.get(current);
    if (neighbors === undefined) {
      continue;
    }

    for (const neighbor of neighbors) {
      if (visited.has(neighbor)) {
        continue;
      }

      visited.add(neighbor);
      parent.set(neighbor, current);

      if (neighbor === target) {
        const path: T[] = [target];
        let step: T | undefined = current;
        while (step !== undefined) {
          path.push(step);
          step = parent.get(step);
        }
        path.reverse();
        return path;
      }

      queue.push(neighbor);
    }
  }

  return undefined;
}

/**
 * Busca em Profundidade (DFS) estritamente iterativa em O(V + E).
 *
 * Ponto Sênior: pilha explícita na heap elimina qualquer risco de `Maximum call stack size exceeded`
 * em grafos profundos (ex: cadeias de 100.000+ nós), preservando a ordem da DFS recursiva
 * ao empilhar vizinhos de trás para frente.
 */
export function dfs<T>(
  graph: Graph<T>,
  start: T,
  visit?: (node: T) => boolean | void,
): T[] {
  const visited = new Set<T>();
  const order: T[] = [];
  const stack: T[] = [start];

  while (stack.length > 0) {
    const node = stack.pop() as T;
    if (visited.has(node)) {
      continue;
    }

    visited.add(node);
    order.push(node);

    if (visit?.(node) === false) {
      break;
    }

    const neighbors = graph.get(node);
    if (neighbors === undefined) {
      continue;
    }

    const list = Array.isArray(neighbors) ? neighbors : Array.from(neighbors);
    for (let i = list.length - 1; i >= 0; i--) {
      const neighbor = list[i] as T;
      if (!visited.has(neighbor)) {
        stack.push(neighbor);
      }
    }
  }

  return order;
}
