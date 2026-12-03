// FNV-1a 32-bit
function hash1(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Segundo hash independente (djb2 + avalanche Murmur3), forçado ímpar/não-zero
// para evitar colapso de sondas no double hashing quando h2 === 0
function hash2(input: string): number {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = (Math.imul(h, 33) ^ input.charCodeAt(i)) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h | 1) >>> 0;
}

/**
 * Bloom Filter probabilístico em `Uint8Array` usando Double Hashing (Kirsch–Mitzenmacher):
 * apenas 2 hashes computam `k` posições independentes em O(k).
 *
 * Garantias:
 * - `mightContain(x) === false`: certeza de 100% que `x` NÃO foi inserido (zero falsos negativos).
 * - `mightContain(x) === true`: provavelmente inserido (taxa controlável de falsos positivos).
 *
 * Muito usado antes de consultar disco/banco (LSM-trees, caches negativos, detecção de URLs visitadas).
 */
export class BloomFilter {
  private readonly bits: Uint8Array;
  private readonly m: number;
  private readonly k: number;
  private insertedCount = 0;

  constructor(bitSize: number, hashCount: number) {
    if (!Number.isInteger(bitSize) || bitSize <= 0) {
      throw new RangeError('bitSize must be a positive integer.');
    }
    if (!Number.isInteger(hashCount) || hashCount <= 0) {
      throw new RangeError('hashCount must be a positive integer.');
    }

    this.m = bitSize;
    this.k = hashCount;
    this.bits = new Uint8Array(Math.ceil(bitSize / 8));
  }

  /**
   * Factory recomendada: calcula matematicamente o `bitSize` (m) e `hashCount` (k) ótimos
   * para suportar `expectedItems` com taxa alvo de falsos positivos `falsePositiveRate`.
   */
  public static forCapacity(expectedItems: number, falsePositiveRate = 0.01): BloomFilter {
    if (!Number.isInteger(expectedItems) || expectedItems <= 0) {
      throw new RangeError('expectedItems must be a positive integer.');
    }
    if (!Number.isFinite(falsePositiveRate) || falsePositiveRate <= 0 || falsePositiveRate >= 1) {
      throw new RangeError('falsePositiveRate must be strictly between 0 and 1.');
    }

    // Fórmulas ótimas: m = -n * ln(p) / (ln 2)^2 | k = (m / n) * ln 2
    const bitSize = Math.max(
      8,
      Math.ceil((-expectedItems * Math.log(falsePositiveRate)) / (Math.LN2 * Math.LN2)),
    );
    const hashCount = Math.max(1, Math.round((bitSize / expectedItems) * Math.LN2));
    return new BloomFilter(bitSize, hashCount);
  }

  public get bitSize(): number {
    return this.m;
  }

  public get byteSize(): number {
    return this.bits.byteLength;
  }

  public get hashCount(): number {
    return this.k;
  }

  public get count(): number {
    return this.insertedCount;
  }

  /** Taxa estimada atual de falsos positivos baseada em (1 - e^(-k*n/m))^k. */
  public get estimatedFalsePositiveRate(): number {
    if (this.insertedCount === 0) {
      return 0;
    }
    return (1 - Math.exp((-this.k * this.insertedCount) / this.m)) ** this.k;
  }

  // O(k) tempo | O(1) espaço auxiliar
  public add(value: string): void {
    const h1 = hash1(value);
    const h2 = hash2(value);

    for (let i = 0; i < this.k; i++) {
      const bitIndex = ((h1 + Math.imul(i, h2)) >>> 0) % this.m;
      this.bits[bitIndex >>> 3] = this.bits[bitIndex >>> 3]! | (1 << (bitIndex & 7));
    }

    this.insertedCount++;
  }

  // O(k) tempo | O(1) espaço auxiliar
  public mightContain(value: string): boolean {
    const h1 = hash1(value);
    const h2 = hash2(value);

    for (let i = 0; i < this.k; i++) {
      const bitIndex = ((h1 + Math.imul(i, h2)) >>> 0) % this.m;
      if ((this.bits[bitIndex >>> 3]! & (1 << (bitIndex & 7))) === 0) {
        return false;
      }
    }

    return true;
  }

  public clear(): void {
    this.bits.fill(0);
    this.insertedCount = 0;
  }
}
