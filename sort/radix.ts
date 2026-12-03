// Detecta endianness da arquitetura uma única vez para mapear Float64 -> dois Uint32 de forma portável
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([0x00ff]).buffer)[0] === 0xff;
const HI_WORD = IS_LITTLE_ENDIAN ? 1 : 0;
const LO_WORD = IS_LITTLE_ENDIAN ? 0 : 1;

const RADIX = 256;
const BYTE_MASK = 0xff;

/**
 * LSD Radix Sort estável (base 256) para objetos indexados por chave numérica (`number` IEEE-754).
 * Suporta inteiros positivos/negativos, decimais, `-0`/`+0` e `±Infinity`; rejeita `NaN`.
 *
 * - Tempo: O(k * n) onde k <= 8 passadas de 1 byte (linear — quebra a barreira Ω(n log n) de comparações)
 * - Espaço auxiliar: O(n)
 * - Estável: sim
 */
export function radixSortBy<T>(
  items: readonly T[],
  getKey: (item: T) => number,
): T[] {
  if (typeof getKey !== 'function') {
    throw new TypeError('Key extractor must be a function.');
  }

  const length = items.length;
  if (length === 0) {
    return [];
  }

  // Ponto Sênior: mapeamento bijetivo de Float64 (IEEE-754) para inteiro 64-bit unsigned monotônico:
  // - Negativos: inverte todos os 64 bits (reverte a ordem e zera o bit de sinal)
  // - Positivos: inverte apenas o bit de sinal (ficam acima de todos os negativos)
  const f64 = new Float64Array(1);
  const u32 = new Uint32Array(f64.buffer);
  const keysLo = new Uint32Array(length);
  const keysHi = new Uint32Array(length);

  for (let i = 0; i < length; i++) {
    const raw = getKey(items[i] as T);
    if (Number.isNaN(raw)) {
      throw new RangeError(`Radix sort cannot sort NaN value at index ${i}.`);
    }

    // Normaliza -0 para +0 garantindo estabilidade idêntica a `(a, b) => a - b`
    f64[0] = raw === 0 ? 0 : raw;
    const hi = u32[HI_WORD]!;
    const lo = u32[LO_WORD]!;

    if ((hi & 0x80000000) !== 0) {
      keysHi[i] = ~hi >>> 0;
      keysLo[i] = ~lo >>> 0;
    } else {
      keysHi[i] = (hi ^ 0x80000000) >>> 0;
      keysLo[i] = lo;
    }
  }

  if (length === 1) {
    return [items[0] as T];
  }

  // Ping-pong de índices: permuta apenas Uint32Array durante as passadas e materializa `T[]` só no final
  let srcIdx = new Uint32Array(length);
  let dstIdx = new Uint32Array(length);
  for (let i = 0; i < length; i++) {
    srcIdx[i] = i;
  }

  const counts = new Uint32Array(RADIX);

  for (let pass = 0; pass < 8; pass++) {
    const word = pass < 4 ? keysLo : keysHi;
    const shift = (pass & 3) * 8;
    counts.fill(0);

    for (let i = 0; i < length; i++) {
      const bucket = (word[srcIdx[i]!]! >>> shift) & BYTE_MASK;
      counts[bucket] = counts[bucket]! + 1;
    }

    // Ponto Sênior: se todos os itens caem no mesmo bucket (comum em timestamps/preços próximos),
    // pula a passada inteira sem copiar memória
    const firstBucket = (word[srcIdx[0]!]! >>> shift) & BYTE_MASK;
    if (counts[firstBucket] === length) {
      continue;
    }

    // Converte histograma em prefix sums (offsets iniciais de cada bucket)
    let offset = 0;
    for (let b = 0; b < RADIX; b++) {
      const count = counts[b]!;
      counts[b] = offset;
      offset += count;
    }

    for (let i = 0; i < length; i++) {
      const idx = srcIdx[i]!;
      const bucket = (word[idx]! >>> shift) & BYTE_MASK;
      const pos = counts[bucket]!;
      counts[bucket] = pos + 1;
      dstIdx[pos] = idx;
    }

    const tmp = srcIdx;
    srcIdx = dstIdx;
    dstIdx = tmp;
  }

  const result = new Array<T>(length);
  for (let i = 0; i < length; i++) {
    result[i] = items[srcIdx[i]!] as T;
  }

  return result;
}

/**
 * LSD Radix Sort para arrays de números JS (`number`, incluindo negativos, decimais e `±Infinity`).
 * Rejeita `NaN` explicitamente com `RangeError`.
 */
export function radixSortNumbers(values: readonly number[]): number[] {
  return radixSortBy(values, (value) => value);
}

/**
 * LSD Radix Sort dedicado para `Int32Array` (4 passadas de 1 byte, sem boxing de objetos JS).
 * - Tempo: O(4 * n) | Pula automaticamente bytes uniformes
 * - Espaço auxiliar: O(n) (um único buffer de ping-pong)
 */
export function radixSortInt32(values: Int32Array): Int32Array {
  const length = values.length;
  if (length <= 1) {
    return new Int32Array(values);
  }

  let src = new Int32Array(values);
  let dst = new Int32Array(length);
  const counts = new Uint32Array(RADIX);

  for (let pass = 0; pass < 4; pass++) {
    const shift = pass * 8;
    // Na última passada (byte mais significativo), inverte o bit de sinal (`^ 0x80`) para ordenar negativos antes de positivos
    const signFlip = pass === 3 ? 0x80 : 0;
    counts.fill(0);

    for (let i = 0; i < length; i++) {
      const bucket = ((src[i]! >>> shift) ^ signFlip) & BYTE_MASK;
      counts[bucket] = counts[bucket]! + 1;
    }

    const firstBucket = ((src[0]! >>> shift) ^ signFlip) & BYTE_MASK;
    if (counts[firstBucket] === length) {
      continue;
    }

    let offset = 0;
    for (let b = 0; b < RADIX; b++) {
      const count = counts[b]!;
      counts[b] = offset;
      offset += count;
    }

    for (let i = 0; i < length; i++) {
      const value = src[i]!;
      const bucket = ((value >>> shift) ^ signFlip) & BYTE_MASK;
      const pos = counts[bucket]!;
      counts[bucket] = pos + 1;
      dst[pos] = value;
    }

    const tmp = src;
    src = dst;
    dst = tmp;
  }

  return src;
}
