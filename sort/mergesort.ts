/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a` vem antes de `b`
 * - `0`: equivalentes (ordem relativa original preservada — algoritmo estável)
 * - `> 0`: `b` vem antes de `a`
 */
export type Comparator<T> = (a: T, b: T) => number;

// Abaixo deste corte, Insertion Sort supera Merge Sort por localidade de cache e ausência de recursão
const INSERTION_THRESHOLD = 32;

function insertionSortRange<T>(
  array: T[],
  left: number,
  right: number,
  compare: Comparator<T>,
): void {
  for (let i = left + 1; i <= right; i++) {
    const current = array[i] as T;
    let j = i - 1;

    // `> 0` estrito preserva estabilidade em empates
    while (j >= left && compare(array[j] as T, current) > 0) {
      array[j + 1] = array[j] as T;
      j--;
    }

    array[j + 1] = current;
  }
}

// Ponto Sênior: copia apenas a metade esquerda para `aux`, reduzindo pela metade
// tanto a memória auxiliar (n/2) quanto as cópias em relação ao merge clássico
function merge<T>(
  array: T[],
  aux: Array<T | undefined>,
  left: number,
  mid: number,
  right: number,
  compare: Comparator<T>,
): void {
  const leftLen = mid - left + 1;

  for (let i = 0; i < leftLen; i++) {
    aux[i] = array[left + i];
  }

  let i = 0;
  let j = mid + 1;
  let k = left;

  while (i < leftLen && j <= right) {
    // `<= 0` garante estabilidade: elementos iguais da esquerda saem primeiro
    if (compare(aux[i] as T, array[j] as T) <= 0) {
      array[k++] = aux[i++] as T;
    } else {
      array[k++] = array[j++] as T;
    }
  }

  // Elementos restantes da direita já estão na posição final em `array`
  while (i < leftLen) {
    array[k++] = aux[i++] as T;
  }
}

function sortRange<T>(
  array: T[],
  aux: Array<T | undefined>,
  left: number,
  right: number,
  compare: Comparator<T>,
): void {
  if (right - left < INSERTION_THRESHOLD) {
    insertionSortRange(array, left, right, compare);
    return;
  }

  const mid = left + ((right - left) >>> 1);
  sortRange(array, aux, left, mid, compare);
  sortRange(array, aux, mid + 1, right, compare);

  // Ponto Sênior: fast-path O(1) quando as duas metades já estão ordenadas entre si
  if (compare(array[mid] as T, array[mid + 1] as T) <= 0) {
    return;
  }

  merge(array, aux, left, mid, right, compare);
}

/**
 * Merge Sort estável in-place (com buffer auxiliar único de tamanho ceil(n/2)).
 * - Tempo: O(n log n) pior caso garantido | O(n) em entradas já ordenadas
 * - Espaço auxiliar: O(n) — uma única alocação, sem criar subarrays com `.slice()`
 * - Estável: sim
 */
export function mergeSortInPlace<T>(array: T[], compare: Comparator<T>): T[] {
  if (typeof compare !== 'function') {
    throw new TypeError('Comparator must be a function.');
  }

  if (array.length <= 1) {
    return array;
  }

  const aux = new Array<T | undefined>((array.length + 1) >>> 1);
  sortRange(array, aux, 0, array.length - 1, compare);
  return array;
}

/** Versão imutável: retorna um novo array ordenado sem mutar a entrada. */
export function mergeSort<T>(items: readonly T[], compare: Comparator<T>): T[] {
  return mergeSortInPlace(items.slice(), compare);
}
