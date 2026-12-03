/**
 * Mesmo contrato de `Array.prototype.sort`:
 * - `< 0`: `a` vem antes de `b`
 * - `0`: equivalentes (ordem relativa original preservada — algoritmo estável)
 * - `> 0`: `b` vem antes de `a`
 */
export type Comparator<T> = (a: T, b: T) => number;

// Segue o MIN_MERGE = 32 do TimSort em Java (produz minRun em [16..32])
const MIN_MERGE = 32;

interface Run {
  base: number;
  length: number;
}

// Fórmula de Tim Peters: escolhe minRun entre 16 e 32 para manter o número de runs próximo de uma potência de 2
function computeMinRun(n: number): number {
  let remainder = 0;
  while (n >= MIN_MERGE) {
    remainder |= n & 1;
    n >>>= 1;
  }
  return n + remainder;
}

function reverseRange<T>(array: T[], low: number, high: number): void {
  while (low < high) {
    const tmp = array[low] as T;
    array[low] = array[high] as T;
    array[high] = tmp;
    low++;
    high--;
  }
}

// Ponto Sênior: detecta runs naturais crescentes (`>= 0`) OU estritamente decrescentes (`< 0`).
// A inversão exige estritamente decrescente para nunca trocar a ordem relativa de elementos iguais
function countRunAndMakeAscending<T>(
  array: T[],
  low: number,
  high: number,
  compare: Comparator<T>,
): number {
  let runHi = low + 1;
  if (runHi === high) {
    return 1;
  }

  if (compare(array[runHi] as T, array[low] as T) < 0) {
    runHi++;
    while (runHi < high && compare(array[runHi] as T, array[runHi - 1] as T) < 0) {
      runHi++;
    }
    reverseRange(array, low, runHi - 1);
  } else {
    runHi++;
    while (runHi < high && compare(array[runHi] as T, array[runHi - 1] as T) >= 0) {
      runHi++;
    }
  }

  return runHi - low;
}

// Binary Insertion Sort: O(log k) comparações por elemento, preservando estabilidade com upper bound
function binaryInsertionSort<T>(
  array: T[],
  low: number,
  high: number,
  start: number,
  compare: Comparator<T>,
): void {
  if (start === low) {
    start++;
  }

  for (; start < high; start++) {
    const pivot = array[start] as T;
    let left = low;
    let right = start;

    while (left < right) {
      const mid = left + ((right - left) >>> 1);
      if (compare(pivot, array[mid] as T) < 0) {
        right = mid;
      } else {
        left = mid + 1;
      }
    }

    for (let k = start; k > left; k--) {
      array[k] = array[k - 1] as T;
    }
    array[left] = pivot;
  }
}

// Primeiro deslocamento em `[base, base + length)` onde `array[base + offset] > key`
function upperBound<T>(
  key: T,
  array: T[],
  base: number,
  length: number,
  compare: Comparator<T>,
): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = low + ((high - low) >>> 1);
    if (compare(key, array[base + mid] as T) < 0) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

// Primeiro deslocamento em `[base, base + length)` onde `array[base + offset] >= key`
function lowerBound<T>(
  key: T,
  array: T[],
  base: number,
  length: number,
  compare: Comparator<T>,
): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = low + ((high - low) >>> 1);
    if (compare(array[base + mid] as T, key) < 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

// Merge da esquerda para a direita copiando run1 (o menor) para `aux`
function mergeLo<T>(
  array: T[],
  aux: Array<T | undefined>,
  base1: number,
  len1: number,
  base2: number,
  len2: number,
  compare: Comparator<T>,
): void {
  for (let idx = 0; idx < len1; idx++) {
    aux[idx] = array[base1 + idx];
  }

  let i = 0;
  let j = base2;
  let dest = base1;
  const end2 = base2 + len2;

  while (i < len1 && j < end2) {
    if (compare(aux[i] as T, array[j] as T) <= 0) {
      array[dest++] = aux[i++] as T;
    } else {
      array[dest++] = array[j++] as T;
    }
  }

  while (i < len1) {
    array[dest++] = aux[i++] as T;
  }
}

// Merge da direita para a esquerda copiando run2 (o menor) para `aux`
function mergeHi<T>(
  array: T[],
  aux: Array<T | undefined>,
  base1: number,
  len1: number,
  base2: number,
  len2: number,
  compare: Comparator<T>,
): void {
  for (let idx = 0; idx < len2; idx++) {
    aux[idx] = array[base2 + idx];
  }

  let i = base1 + len1 - 1;
  let j = len2 - 1;
  let dest = base2 + len2 - 1;

  while (i >= base1 && j >= 0) {
    // `< 0` estrito: em empate, o elemento da direita (`aux[j]`) vai para o final preservando estabilidade
    if (compare(aux[j] as T, array[i] as T) < 0) {
      array[dest--] = array[i--] as T;
    } else {
      array[dest--] = aux[j--] as T;
    }
  }

  while (j >= 0) {
    array[dest--] = aux[j--] as T;
  }
}

function mergeAt<T>(
  array: T[],
  runs: Run[],
  index: number,
  aux: Array<T | undefined>,
  compare: Comparator<T>,
): void {
  let base1 = runs[index]!.base;
  let len1 = runs[index]!.length;
  const base2 = runs[index + 1]!.base;
  let len2 = runs[index + 1]!.length;

  runs[index] = { base: base1, length: len1 + len2 };
  runs.splice(index + 1, 1);

  // Ponto Sênior: busca binária nas bordas descarta prefixos/sufixos que já estão no lugar final
  const skipLeft = upperBound(array[base2] as T, array, base1, len1, compare);
  base1 += skipLeft;
  len1 -= skipLeft;
  if (len1 === 0) {
    return;
  }

  len2 = lowerBound(array[base1 + len1 - 1] as T, array, base2, len2, compare);
  if (len2 === 0) {
    return;
  }

  // Copia sempre a run menor para o buffer auxiliar (<= n/2)
  // ponytail: omite o modo galloping adaptativo no meio do merge para manter o modelo enxuto;
  // se precisar otimizar merges com longas sequências intercaladas em milhões de itens, adicionar contador MIN_GALLOP aqui
  if (len1 <= len2) {
    mergeLo(array, aux, base1, len1, base2, len2, compare);
  } else {
    mergeHi(array, aux, base1, len1, base2, len2, compare);
  }
}

function mergeCollapse<T>(
  array: T[],
  runs: Run[],
  aux: Array<T | undefined>,
  compare: Comparator<T>,
): void {
  while (runs.length > 1) {
    let n = runs.length - 2;

    // Ponto Sênior: inclui a correção formal de de Gouw et al. (2015) checando também `n >= 2`
    // para manter os invariantes de Fibonacci na pilha de runs sem risco de estourar o limite de pilha
    const violatesFour =
      n >= 1 && runs[n - 1]!.length <= runs[n]!.length + runs[n + 1]!.length;
    const violatesThree =
      n >= 2 && runs[n - 2]!.length <= runs[n - 1]!.length + runs[n]!.length;

    if (violatesFour || violatesThree) {
      if (runs[n - 1]!.length < runs[n + 1]!.length) {
        n--;
      }
      mergeAt(array, runs, n, aux, compare);
    } else if (runs[n]!.length <= runs[n + 1]!.length) {
      mergeAt(array, runs, n, aux, compare);
    } else {
      break;
    }
  }
}

function mergeForceCollapse<T>(
  array: T[],
  runs: Run[],
  aux: Array<T | undefined>,
  compare: Comparator<T>,
): void {
  while (runs.length > 1) {
    let n = runs.length - 2;
    if (n > 0 && runs[n - 1]!.length < runs[n + 1]!.length) {
      n--;
    }
    mergeAt(array, runs, n, aux, compare);
  }
}

/**
 * Timsort adaptativo (base do `Array.prototype.sort` no V8, Python e Java):
 * explora runs naturais já ordenadas, estende runs curtas com Binary Insertion Sort e faz merge balanceado.
 * - Tempo: O(n) melhor caso (ordenado ou reverso) | O(n log n) pior caso garantido
 * - Espaço auxiliar: O(n) no pior caso (no máximo n/2 para a menor run), O(1) se já ordenado
 * - Estável: sim
 */
export function timSortInPlace<T>(array: T[], compare: Comparator<T>): T[] {
  if (typeof compare !== 'function') {
    throw new TypeError('Comparator must be a function.');
  }

  const length = array.length;
  if (length <= 1) {
    return array;
  }

  if (length < MIN_MERGE) {
    const initialRun = countRunAndMakeAscending(array, 0, length, compare);
    binaryInsertionSort(array, 0, length, initialRun, compare);
    return array;
  }

  const minRun = computeMinRun(length);
  const runs: Run[] = [];
  const aux: Array<T | undefined> = [];

  let low = 0;
  let remaining = length;

  while (remaining > 0) {
    let runLen = countRunAndMakeAscending(array, low, length, compare);

    if (runLen < minRun) {
      const force = Math.min(remaining, minRun);
      binaryInsertionSort(array, low, low + force, low + runLen, compare);
      runLen = force;
    }

    runs.push({ base: low, length: runLen });
    mergeCollapse(array, runs, aux, compare);

    low += runLen;
    remaining -= runLen;
  }

  mergeForceCollapse(array, runs, aux, compare);
  return array;
}

/** Versão imutável: retorna um novo array ordenado sem mutar a entrada. */
export function timSort<T>(items: readonly T[], compare: Comparator<T>): T[] {
  return timSortInPlace(items.slice(), compare);
}
