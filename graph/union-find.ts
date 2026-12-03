/**
 * Disjoint Set / Union-Find genérico com Path Halving (compressão iterativa) e Union by Size.
 *
 * - Tempo: O(α(n)) amortizado por `find`, `union` e `connected` (praticamente O(1) — inversa de Ackermann)
 * - Espaço: O(n)
 * - Ideal para conectividade dinâmica, agrupamento de entidades (deduplicação), Kruskal MST
 *   e detecção de ciclos em grafos não direcionados.
 */
export class UnionFind<T> {
  private readonly parent = new Map<T, T>();
  private readonly sizes = new Map<T, number>();
  private componentCount = 0;

  constructor(elements?: Iterable<T>) {
    if (elements) {
      for (const element of elements) {
        this.add(element);
      }
    }
  }

  /** Total de elementos registrados. */
  public get size(): number {
    return this.parent.size;
  }

  /** Quantidade atual de componentes conexos distintos. */
  public get components(): number {
    return this.componentCount;
  }

  public has(element: T): boolean {
    return this.parent.has(element);
  }

  // O(1) tempo | Registra um novo conjunto unitário (idempotente)
  public add(element: T): boolean {
    if (this.parent.has(element)) {
      return false;
    }
    this.parent.set(element, element);
    this.sizes.set(element, 1);
    this.componentCount++;
    return true;
  }

  // O(α(n)) amortizado | Ponto Sênior: path halving iterativo achata a árvore em 1 passada sem recursão
  public find(element: T): T | undefined {
    if (!this.parent.has(element)) {
      return undefined;
    }

    let current = element;
    while (true) {
      const p = this.parent.get(current)!;
      if (p === current) {
        return current;
      }
      const grandParent = this.parent.get(p)!;
      this.parent.set(current, grandParent);
      current = grandParent;
    }
  }

  /**
   * Une os conjuntos de `a` e `b` (registrando automaticamente elementos ainda não adicionados).
   * Retorna `true` se houve fusão entre dois componentes distintos, ou `false` se já estavam conectados.
   */
  public union(a: T, b: T): boolean {
    this.add(a);
    this.add(b);

    let rootA = this.find(a)!;
    let rootB = this.find(b)!;

    if (rootA === rootB) {
      return false;
    }

    // Union by size: anexa a árvore menor sob a raiz da árvore maior para manter altura <= log2(n)
    const sizeA = this.sizes.get(rootA)!;
    const sizeB = this.sizes.get(rootB)!;

    if (sizeA < sizeB) {
      const tmp = rootA;
      rootA = rootB;
      rootB = tmp;
    }

    this.parent.set(rootB, rootA);
    this.sizes.set(rootA, sizeA + sizeB);
    this.componentCount--;
    return true;
  }

  // O(α(n)) amortizado | Não registra elementos inexistentes
  public connected(a: T, b: T): boolean {
    const rootA = this.find(a);
    if (rootA === undefined) {
      return false;
    }
    const rootB = this.find(b);
    return rootB !== undefined && rootA === rootB;
  }

  // O(α(n)) amortizado | Tamanho do componente conexo que contém `element`
  public componentSize(element: T): number {
    const root = this.find(element);
    return root === undefined ? 0 : this.sizes.get(root)!;
  }

  // O(n * α(n)) | Materializa todos os grupos atuais
  public groups(): T[][] {
    const byRoot = new Map<T, T[]>();

    for (const element of this.parent.keys()) {
      const root = this.find(element)!;
      let group = byRoot.get(root);
      if (group === undefined) {
        group = [];
        byRoot.set(root, group);
      }
      group.push(element);
    }

    return Array.from(byRoot.values());
  }
}
