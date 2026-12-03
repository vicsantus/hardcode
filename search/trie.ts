export interface TrieEntry<V> {
  readonly key: string;
  readonly value: V;
}

interface TrieNode<V> {
  children: Map<string, TrieNode<V>>;
  hasValue: boolean;
  value: V | undefined;
}

function createNode<V>(): TrieNode<V> {
  return {
    children: new Map<string, TrieNode<V>>(),
    hasValue: false,
    value: undefined,
  };
}

/**
 * Trie (Prefix Tree) genérica com suporte a Unicode (code points), poda automática na remoção
 * (sem vazamento de nós órfãos), autocomplete iterativo e `longestPrefixMatch`.
 *
 * - `set` / `get` / `has` / `delete` / `hasPrefix`: O(L), onde L = tamanho da chave
 * - Ideal para autocomplete, roteamento por prefixo, dicionários e tabelas de prefixos (CIDR/telefonia)
 */
export class Trie<V = true> {
  private readonly root: TrieNode<V> = createNode<V>();
  private count = 0;

  public get size(): number {
    return this.count;
  }

  public get isEmpty(): boolean {
    return this.count === 0;
  }

  // O(L) tempo | Itera por code points (`for..of`) para não quebrar pares substitutos UTF-16
  public set(key: string, value: V): void {
    let node = this.root;

    for (const char of key) {
      let next = node.children.get(char);
      if (next === undefined) {
        next = createNode<V>();
        node.children.set(char, next);
      }
      node = next;
    }

    if (!node.hasValue) {
      this.count++;
    }
    node.hasValue = true;
    node.value = value;
  }

  // O(L) tempo
  public get(key: string): V | undefined {
    const node = this.findNode(key);
    return node !== undefined && node.hasValue ? node.value : undefined;
  }

  // O(L) tempo | Distingue chave ausente de chave armazenada com valor `undefined`
  public has(key: string): boolean {
    const node = this.findNode(key);
    return node !== undefined && node.hasValue;
  }

  // O(L) tempo | Verifica se existe pelo menos uma chave começando com `prefix`
  public hasPrefix(prefix: string): boolean {
    return this.findNode(prefix) !== undefined;
  }

  // O(L) tempo | Ponto Sênior: poda nós órfãos de baixo para cima para não vazar memória após deleções
  public delete(key: string): boolean {
    const trail: Array<{ parent: TrieNode<V>; char: string; node: TrieNode<V> }> = [];
    let current = this.root;

    for (const char of key) {
      const next = current.children.get(char);
      if (next === undefined) {
        return false;
      }
      trail.push({ parent: current, char, node: next });
      current = next;
    }

    if (!current.hasValue) {
      return false;
    }

    current.hasValue = false;
    current.value = undefined;
    this.count--;

    for (let i = trail.length - 1; i >= 0; i--) {
      const step = trail[i]!;
      if (step.node.hasValue || step.node.children.size > 0) {
        break;
      }
      step.parent.children.delete(step.char);
    }

    return true;
  }

  /**
   * Autocomplete iterativo (sem risco de stack overflow em chaves muito longas).
   * Retorna até `limit` entradas cujas chaves começam com `prefix`.
   */
  public findByPrefix(prefix: string, limit = Infinity): Array<TrieEntry<V>> {
    if (limit !== Infinity && (!Number.isInteger(limit) || limit < 0)) {
      throw new RangeError('Limit must be a non-negative integer or Infinity.');
    }
    if (limit === 0) {
      return [];
    }

    const startNode = this.findNode(prefix);
    if (startNode === undefined) {
      return [];
    }

    const results: Array<TrieEntry<V>> = [];
    const stack: Array<{ node: TrieNode<V>; key: string }> = [
      { node: startNode, key: prefix },
    ];

    while (stack.length > 0 && results.length < limit) {
      const { node, key } = stack.pop()!;

      if (node.hasValue) {
        results.push({ key, value: node.value as V });
        if (results.length >= limit) {
          break;
        }
      }

      // Empilha filhos em ordem reversa para manter ordem natural de inserção na saída
      const children = Array.from(node.children.entries());
      for (let i = children.length - 1; i >= 0; i--) {
        const [char, child] = children[i]!;
        stack.push({ node: child, key: key + char });
      }
    }

    return results;
  }

  /**
   * Longest Prefix Match (O(len(text))): encontra a chave mais longa armazenada na Trie
   * que é prefixo de `text` (padrão clássico de roteadores de URL, DDD/DDI e parsers).
   */
  public longestPrefixMatch(text: string): TrieEntry<V> | undefined {
    let node = this.root;
    let currentKey = '';
    let bestMatch: TrieEntry<V> | undefined = node.hasValue
      ? { key: '', value: node.value as V }
      : undefined;

    for (const char of text) {
      const next = node.children.get(char);
      if (next === undefined) {
        break;
      }
      currentKey += char;
      node = next;
      if (node.hasValue) {
        bestMatch = { key: currentKey, value: node.value as V };
      }
    }

    return bestMatch;
  }

  public clear(): void {
    this.root.children.clear();
    this.root.hasValue = false;
    this.root.value = undefined;
    this.count = 0;
  }

  private findNode(prefix: string): TrieNode<V> | undefined {
    let node = this.root;
    for (const char of prefix) {
      const next = node.children.get(char);
      if (next === undefined) {
        return undefined;
      }
      node = next;
    }
    return node;
  }
}
