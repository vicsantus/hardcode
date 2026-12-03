export interface ConsistentHashOptions<T> {
  /** Quantidade de nós virtuais por nó físico para suavizar a distribuição (padrão: 150). */
  virtualNodes?: number;
  /** Extrator de identificador estável do nó físico (padrão: `String(node)`). */
  getNodeId?: (node: T) => string;
  /** Função de hash 32-bit unsigned (padrão: FNV-1a 32-bit com avalanche final). */
  hash?: (key: string) => number;
}

interface RingPoint<T> {
  hash: number;
  nodeId: string;
  node: T;
}

// FNV-1a 32-bit com mistura final estilo Murmur3 para melhor dispersão entre strings parecidas ("node-1", "node-2")
function defaultHash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * Consistent Hashing com Virtual Nodes (base de sharding em caches distribuídos, bancos e load balancers).
 * Ao adicionar ou remover um nó, apenas ~1/N das chaves mudam de dono em média.
 *
 * - `getNode`: O(log(N * V)) via busca binária no anel ordenado
 * - `getNodes`: retorna `count` nós físicos DISTINTOS (fator de replicação), pulando vnodes do mesmo host
 */
export class ConsistentHashRing<T = string> {
  private readonly virtualNodes: number;
  private readonly getNodeId: (node: T) => string;
  private readonly hashFn: (key: string) => number;
  private readonly nodes = new Map<string, T>();
  private ring: RingPoint<T>[] = [];

  constructor(options: ConsistentHashOptions<T> = {}) {
    const {
      virtualNodes = 150,
      getNodeId = (node: T) => String(node),
      hash = defaultHash32,
    } = options;

    if (!Number.isInteger(virtualNodes) || virtualNodes <= 0) {
      throw new RangeError('Virtual nodes must be a positive integer.');
    }

    this.virtualNodes = virtualNodes;
    this.getNodeId = getNodeId;
    this.hashFn = hash;
  }

  public get nodeCount(): number {
    return this.nodes.size;
  }

  public get pointCount(): number {
    return this.ring.length;
  }

  public hasNode(node: T): boolean {
    return this.nodes.has(this.getNodeId(node));
  }

  // O(V log(N*V)) | Adiciona o nó físico e seus `virtualNodes` mantendo o anel ordenado
  public addNode(node: T): boolean {
    const nodeId = this.getNodeId(node);
    if (this.nodes.has(nodeId)) {
      return false;
    }

    this.nodes.set(nodeId, node);
    for (let v = 0; v < this.virtualNodes; v++) {
      this.ring.push({
        hash: this.hashFn(`${nodeId}#${v}`),
        nodeId,
        node,
      });
    }

    // Ordena por hash e desempata por nodeId para determinismo em colisão de 32-bit
    this.ring.sort((a, b) => a.hash - b.hash || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0));
    return true;
  }

  // O(N * V) | Remove o nó físico e todos os seus pontos virtuais do anel
  public removeNode(node: T): boolean {
    const nodeId = this.getNodeId(node);
    if (!this.nodes.delete(nodeId)) {
      return false;
    }

    this.ring = this.ring.filter((point) => point.nodeId !== nodeId);
    return true;
  }

  // O(log(N * V)) | Retorna o nó responsável pela chave (sentido horário no anel)
  public getNode(key: string): T | undefined {
    if (this.ring.length === 0) {
      return undefined;
    }
    const index = this.findStartIndex(this.hashFn(key));
    return this.ring[index]!.node;
  }

  /**
   * Retorna até `count` nós físicos DISTINTOS para replicação da chave (ex: RF = 3).
   * Ponto Sênior: caminha no anel pulando virtual nodes pertencentes a hosts já selecionados
   * para evitar replicar o mesmo dado duas vezes no mesmo servidor físico.
   */
  public getNodes(key: string, count: number): T[] {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError('Count must be a non-negative integer.');
    }
    if (count === 0 || this.ring.length === 0) {
      return [];
    }

    const target = Math.min(count, this.nodes.size);
    const result: T[] = [];
    const seen = new Set<string>();
    const start = this.findStartIndex(this.hashFn(key));

    for (let offset = 0; offset < this.ring.length && result.length < target; offset++) {
      const point = this.ring[(start + offset) % this.ring.length]!;
      if (!seen.has(point.nodeId)) {
        seen.add(point.nodeId);
        result.push(point.node);
      }
    }

    return result;
  }

  // Lower bound no anel com wrap-around para o índice 0 quando `keyHash` excede o maior ponto
  private findStartIndex(keyHash: number): number {
    let low = 0;
    let high = this.ring.length;

    while (low < high) {
      const mid = low + ((high - low) >>> 1);
      if (this.ring[mid]!.hash < keyHash) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }

    return low === this.ring.length ? 0 : low;
  }
}
