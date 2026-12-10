const KEY = 'sofey_cpu_threads_v1';
/** 0 = automatic (the old rule: 4 to 6 by core count). */
export function cpuThreadsPref(): number {
  try {
    const n = Number(localStorage.getItem(KEY) || 0);
    return Number.isFinite(n) && n >= 2 && n <= 8 ? n : 0;
  } catch {
    return 0;
  }
}
export function setCpuThreadsPref(n: number) {
  try {
    n >= 2 ? localStorage.setItem(KEY, String(n)) : localStorage.removeItem(KEY);
  } catch {
    // storage full
  }
}
