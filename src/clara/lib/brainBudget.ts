/**
 * brainBudget.ts — pure guardrails for the on-device GGUF brain.
 *
 * No Capacitor, no wllama, no DOM beyond an optional navigator read, so
 * every rule here is unit-testable without a phone or a model file.
 *
 * Two jobs:
 *  1. Catalog-tier RAM guardrail. Catalog models run via wllama (llama.cpp
 *     WASM) INSIDE the WebView, competing with the UI for the same process
 *     memory — unlike imported GGUFs on native llama-cpp-pro. Loading the
 *     1.2 GB Smart tier into a 6 GB phone's WebView is how the app gets
 *     killed mid-call, so each tier declares the RAM it needs and the
 *     loader defaults DOWN to a tier the phone can hold (with a warning),
 *     unless the caller explicitly allows the heavy load.
 *  2. History trimming to a context budget: keep the system prompt plus
 *     the most recent turns that fit, dropping the oldest first, instead
 *     of resending a fixed last-10 turns however large they grew.
 */

export interface CatalogTierLike {
  id: string;
  label: string;
  /** Model file size in MB (507 / 768 / 1228 for Light/Balanced/Smart). */
  sizeMb: number;
}

export interface CatalogAssessment {
  /** The tier that should actually load. */
  effectiveId: string;
  /** True when the requested tier was defaulted down. */
  downgraded: boolean;
  /** Human-readable warning when downgraded ('' otherwise). */
  warning: string;
  /** RAM (GB) the requested tier wants for a safe WASM load. */
  requiredRamGb: number;
  /** RAM (GB) used for the decision (reported, or the assumed floor). */
  assumedRamGb: number;
  /** Context window to load with on this device. */
  context: number;
}

/**
 * Conservative WASM-in-WebView thresholds. The model file is only part of
 * the footprint: KV cache, activations, the WebView itself and Android's
 * per-process limits all come out of the same RAM.
 *   <= 600 MB (Light)    -> 4 GB
 *   <= 900 MB (Balanced) -> 6 GB
 *   >  900 MB (Smart)    -> 8 GB
 */
export function requiredRamGbForSize(sizeMb: number): number {
  if (sizeMb <= 600) return 4;
  if (sizeMb <= 900) return 6;
  return 8;
}

/**
 * Reported device RAM in GB. `navigator.deviceMemory` is capped (8 in
 * Chrome) and often missing in Android WebViews; unknown is treated as a
 * 6 GB phone — the conservative middle — never as "plenty".
 */
export function reportedRamGb(): number {
  const ram = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
  return ram > 0 ? ram : 6;
}

export function contextForRam(ramGb: number, sizeMb: number): number {
  const byRam = ramGb >= 8 ? 4096 : ramGb >= 6 ? 3072 : 2048;
  // A heavy model's KV cache is the first thing to squeeze.
  return sizeMb > 900 ? Math.min(byRam, 2048) : byRam;
}

/**
 * Assess a catalog tier for this device. When the requested tier needs
 * more RAM than the phone reports, the effective tier is the largest
 * catalog model that fits (default-down), with a warning naming both.
 * `ramGb` is injectable for tests; `allowHeavy` is the explicit
 * "load it anyway" override (e.g. after a user confirmation).
 */
export function assessCatalogModel<T extends CatalogTierLike>(
  requested: T,
  catalog: readonly T[],
  opts: { ramGb?: number; allowHeavy?: boolean } = {}
): CatalogAssessment {
  const assumedRamGb = opts.ramGb ?? reportedRamGb();
  const requiredRamGb = requiredRamGbForSize(requested.sizeMb);
  const fits = assumedRamGb >= requiredRamGb;
  if (fits || opts.allowHeavy) {
    return {
      effectiveId: requested.id,
      downgraded: false,
      warning: fits
        ? ''
        : `${requested.label} (${requested.sizeMb} MB) wants about ${requiredRamGb} GB RAM for a safe in-app load; this phone reports ${assumedRamGb} GB. Loading anyway as requested — it may be slow or the app may be closed by Android.`,
      requiredRamGb,
      assumedRamGb,
      context: contextForRam(assumedRamGb, requested.sizeMb),
    };
  }
  const fitting = [...catalog]
    .filter((m) => requiredRamGbForSize(m.sizeMb) <= assumedRamGb)
    .sort((a, b) => b.sizeMb - a.sizeMb)[0];
  const effective = fitting ?? [...catalog].sort((a, b) => a.sizeMb - b.sizeMb)[0] ?? requested;
  return {
    effectiveId: effective.id,
    downgraded: effective.id !== requested.id,
    warning:
      effective.id !== requested.id
        ? `${requested.label} (${requested.sizeMb} MB) wants about ${requiredRamGb} GB RAM for a safe in-app load; this phone reports ${assumedRamGb} GB, so ${effective.label} (${effective.sizeMb} MB) was loaded instead.`
        : '',
    requiredRamGb,
    assumedRamGb,
    context: contextForRam(assumedRamGb, effective.sizeMb),
  };
}

/* ------------------------------------------------------------------ *
 * History trimming
 * ------------------------------------------------------------------ */

/**
 * Rough token estimate. Arabic tokenises denser than English in these
 * small models, so chars/3 is deliberately conservative (over-counts
 * English, roughly right for Arabic) — trimming early beats overflowing
 * the context and losing the system prompt to truncation.
 */
export function approxTokens(text: string): number {
  return Math.ceil(String(text || '').length / 3);
}

export interface BudgetTurn {
  role: string;
  content: string;
}

/**
 * Keep the system prompt plus the most recent turns that fit the budget
 * (context minus the reply reserve). Oldest turns drop first. The most
 * recent turn is always kept — a call must never lose what the user just
 * said — even if it alone exceeds the budget.
 */
export function trimHistoryToBudget<T extends BudgetTurn>(
  system: string,
  history: readonly T[],
  contextTokens: number,
  replyReserveTokens: number = 220
): T[] {
  const budget = Math.max(256, contextTokens - replyReserveTokens - approxTokens(system) - 64);
  const kept: T[] = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i] as T;
    const cost = approxTokens(turn.content) + 8; // role/template overhead
    if (kept.length > 0 && used + cost > budget) break;
    kept.unshift(turn);
    used += cost;
  }
  return kept;
}
