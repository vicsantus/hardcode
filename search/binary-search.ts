/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a < b`
 * - `0`: `a == b`
 * - `> 0`: `a > b`
 */
export type Comparator<T> = (a: T, b: T) => number;

/**
 * Lower bound (O(log n)): retorna o primeiro índice `i` em `[0, array.length]` onde `array[i] >= target`.
 * Útil para encontrar o início de um intervalo de chaves duplicadas ou o ponto de inserção ordenado.
 */
export function lowerBound<T>(
  array: readonly T[],
  target: T,
  compare: Comparator<T>,
): number {
  let low = 0;
  let high = array.length;

  while (low < high) {
    // Ponto Sênior: `low + ((high - low) >>> 1)` evita overflow de `(low + high) / 2`
    const mid = low + ((high - low) >>> 1);
    if (compare(array[mid] as T, target) < 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
}

/**
 * Upper bound (O(log n)): retorna o primeiro índice `i` em `[0, array.length]` onde `array[i] > target`.
 * Combinado com `lowerBound`, permite contar ocorrências de `target` em O(log n): `upper - lower`.
 */
export function upperBound<T>(
  array: readonly T[],
  target: T,
  compare: Comparator<T>,
): number {
  let low = 0;
  let high = array.length;

  while (low < high) {
    const mid = low + ((high - low) >>> 1);
    if (compare(array[mid] as T, target) <= 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
}

/**
 * Busca binária determinística (O(log n)): retorna o PRIMEIRO índice igual a `target`, ou `-1` se ausente.
 * Diferente da busca clássica que retorna um índice arbitrário em chaves duplicadas, esta sempre
 * retorna a primeira ocorrência via `lowerBound`.
 */
export function binarySearch<T>(
  array: readonly T[],
  target: T,
  compare: Comparator<T>,
): number {
  const index = lowerBound(array, target, compare);
  return index < array.length && compare(array[index] as T, target) === 0 ? index : -1;
}

/**
 * Busca binária sobre espaço de busca monotônico (O(log(high - low))):
 * encontra o menor inteiro em `[low, high]` (suporta inclusive intervalos negativos e 53 bits seguros)
 * para o qual `predicate(x)` retorna `true`, ou `undefined` se nenhum satisfizer.
 *
 * Ideal para problemas de otimização ("qual o menor batchSize / timeout / capacidade que satisfaz X?").
 */
export function findFirstTrue(
  low: number,
  high: number,
  predicate: (value: number) => boolean,
): number | undefined {
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high)) {
    throw new RangeError('Bounds must be safe integers.');
  }
  if (low > high) {
    return undefined;
  }

  let left = low;
  let right = high;
  let answer: number | undefined = undefined;

  while (left <= right) {
    // Usa divisão em ponto flutuante + floor para suportar limites negativos e inteiros até 2^53 - 1
    const mid = Math.floor(left + (right - left) / 2);
    if (predicate(mid)) {
      answer = mid;
      right = mid - 1;
    } else {
      left = mid + 1;
    }
  }

  return answer;
}
