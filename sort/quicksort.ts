/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a` vem antes de `b`
 * - `0`: equivalentes
 * - `> 0`: `b` vem antes de `a`
 */
export type Comparator<T> = (a: T, b: T) => number;

const INSERTION_THRESHOLD = 24;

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

// Mediana de três evita degradação O(n²) em entradas já ordenadas ou reversas
function medianOfThree<T>(
  array: T[],
  low: number,
  mid: number,
  high: number,
  compare: Comparator<T>,
): T {
  if (compare(array[mid] as T, array[low] as T) < 0) {
    swap(array, low, mid);
  }
  if (compare(array[high] as T, array[low] as T) < 0) {
    swap(array, low, high);
  }
  if (compare(array[high] as T, array[mid] as T) < 0) {
    swap(array, mid, high);
  }
  return array[mid] as T;
}

function sortRange<T>(
  array: T[],
  low: number,
  high: number,
  compare: Comparator<T>,
): void {
  while (high - low >= INSERTION_THRESHOLD) {
    const mid = low + ((high - low) >>> 1);
    const pivot = medianOfThree(array, low, mid, high, compare);

    // Ponto Sênior: particionamento 3-way (Dutch National Flag) separa `< pivot`, `== pivot` e `> pivot`.
    // Em dados com muitos valores repetidos, reduz complexidade de O(n²) para O(n)
    let lt = low;
    let i = low;
    let gt = high;

    while (i <= gt) {
      const cmp = compare(array[i] as T, pivot);
      if (cmp < 0) {
        swap(array, lt, i);
        lt++;
        i++;
      } else if (cmp > 0) {
        swap(array, i, gt);
        gt--;
      } else {
        i++;
      }
    }

    // Ponto Sênior: recursa sempre na menor partição e itera na maior (tail-call elimination),
    // garantindo profundidade de pilha O(log n) mesmo sob sequências adversariais
    const leftSize = lt - low;
    const rightSize = high - gt;

    if (leftSize < rightSize) {
      if (leftSize > 1) {
        sortRange(array, low, lt - 1, compare);
      }
      low = gt + 1;
    } else {
      if (rightSize > 1) {
        sortRange(array, gt + 1, high, compare);
      }
      high = lt - 1;
    }
  }

  if (low < high) {
    insertionSortRange(array, low, high, compare);
  }
}

/**
 * 3-Way QuickSort in-place com mediana de 3, cutoff para Insertion Sort e pilha limitada a O(log n).
 * - Tempo: O(n log n) esperado | O(n) com alta duplicidade | O(n²) pior caso teórico (use Introsort se precisar de garantia estrita)
 * - Espaço auxiliar: O(log n) na call stack
 * - Estável: não
 */
export function quickSortInPlace<T>(array: T[], compare: Comparator<T>): T[] {
  if (typeof compare !== 'function') {
    throw new TypeError('Comparator must be a function.');
  }

  if (array.length <= 1) {
    return array;
  }

  sortRange(array, 0, array.length - 1, compare);
  return array;
}

/** Versão imutável: retorna um novo array ordenado sem mutar a entrada. */
export function quickSort<T>(items: readonly T[], compare: Comparator<T>): T[] {
  return quickSortInPlace(items.slice(), compare);
}
