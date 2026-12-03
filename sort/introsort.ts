/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a` vem antes de `b`
 * - `0`: equivalentes
 * - `> 0`: `b` vem antes de `a`
 */
export type Comparator<T> = (a: T, b: T) => number;

const INSERTION_THRESHOLD = 16;

function swap<T>(array: T[], a: number, b: number): void {
  const tmp = array[a] as T;
  array[a] = array[b] as T;
  array[b] = tmp;
}

function insertionSortRange<T>(
  array: T[],
  low: number,
  high: number,
  compare: Comparator<T>,
): void {
  for (let i = low + 1; i <= high; i++) {
    const current = array[i] as T;
    let j = i - 1;

    while (j >= low && compare(array[j] as T, current) > 0) {
      array[j + 1] = array[j] as T;
      j--;
    }

    array[j + 1] = current;
  }
}

// Max-heap in-place no intervalo `[offset, offset + size - 1]` com hole-shifting (1 escrita por nível)
function siftDown<T>(
  array: T[],
  offset: number,
  root: number,
  size: number,
  compare: Comparator<T>,
): void {
  const half = size >>> 1;
  const item = array[offset + root] as T;

  while (root < half) {
    let largest = root * 2 + 1;
    const right = largest + 1;

    if (
      right < size &&
      compare(array[offset + right] as T, array[offset + largest] as T) > 0
    ) {
      largest = right;
    }

    if (compare(item, array[offset + largest] as T) >= 0) {
      break;
    }

    array[offset + root] = array[offset + largest] as T;
    root = largest;
  }

  array[offset + root] = item;
}

function heapSortRange<T>(
  array: T[],
  low: number,
  high: number,
  compare: Comparator<T>,
): void {
  const count = high - low + 1;

  for (let i = (count >>> 1) - 1; i >= 0; i--) {
    siftDown(array, low, i, count, compare);
  }

  for (let end = count - 1; end > 0; end--) {
    swap(array, low, low + end);
    siftDown(array, low, 0, end, compare);
  }
}

// Particionamento de Hoare com mediana de 3: menos trocas e melhor desempenho em duplicados que Lomuto
function hoarePartition<T>(
  array: T[],
  low: number,
  high: number,
  compare: Comparator<T>,
): number {
  const mid = low + ((high - low) >>> 1);

  if (compare(array[mid] as T, array[low] as T) < 0) {
    swap(array, low, mid);
  }
  if (compare(array[high] as T, array[low] as T) < 0) {
    swap(array, low, high);
  }
  if (compare(array[high] as T, array[mid] as T) < 0) {
    swap(array, mid, high);
  }

  const pivot = array[mid] as T;
  let i = low - 1;
  let j = high + 1;

  while (true) {
    do {
      i++;
    } while (compare(array[i] as T, pivot) < 0);

    do {
      j--;
    } while (compare(array[j] as T, pivot) > 0);

    if (i >= j) {
      return j;
    }

    swap(array, i, j);
  }
}

function introSortLoop<T>(
  array: T[],
  low: number,
  high: number,
  depthLimit: number,
  compare: Comparator<T>,
): void {
  while (high - low + 1 > INSERTION_THRESHOLD) {
    // Ponto Sênior: quando a profundidade atinge 2*log2(n), alterna para HeapSort,
    // bloqueando ataques anti-quicksort e garantindo O(n log n) no pior caso absoluto
    if (depthLimit === 0) {
      heapSortRange(array, low, high, compare);
      return;
    }

    depthLimit--;
    const p = hoarePartition(array, low, high, compare);

    // Recursa sempre no menor lado para limitar a pilha a O(log n)
    if (p - low < high - p) {
      introSortLoop(array, low, p, depthLimit, compare);
      low = p + 1;
    } else {
      introSortLoop(array, p + 1, high, depthLimit, compare);
      high = p;
    }
  }

  if (low < high) {
    insertionSortRange(array, low, high, compare);
  }
}

/**
 * Introsort híbrido (arquitetura do `std::sort` do C++ / .NET):
 * QuickSort + fallback para HeapSort + Insertion Sort em blocos pequenos.
 * - Tempo: O(n log n) garantido no pior caso | velocidade de QuickSort no caso médio
 * - Espaço auxiliar: O(log n) in-place
 * - Estável: não
 */
export function introSortInPlace<T>(array: T[], compare: Comparator<T>): T[] {
  if (typeof compare !== 'function') {
    throw new TypeError('Comparator must be a function.');
  }

  if (array.length <= 1) {
    return array;
  }

  const maxDepth = 2 * (31 - Math.clz32(array.length));
  introSortLoop(array, 0, array.length - 1, maxDepth, compare);
  return array;
}

/** Versão imutável: retorna um novo array ordenado sem mutar a entrada. */
export function introSort<T>(items: readonly T[], compare: Comparator<T>): T[] {
  return introSortInPlace(items.slice(), compare);
}
