// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Full offline AI: a small open model (GGUF) that runs on the phone through
 * llama.cpp compiled to WebAssembly (wllama). Downloaded once, then cached on
 * the device, so Clara can hold a real conversation with no internet.
 */
import { Wllama, ModelManager } from '@wllama/wllama';
import { cpuThreadsPref } from './cpuThreads';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { deleteNativeModelFile, nativeModelFilesAvailable, pickNativeModelFile } from './nativeModelFiles';
import { assessCatalogModel, trimHistoryToBudget } from './brainBudget';

export interface BrainModel {
  id: string;
  label: string;
  sizeLabel: string;
  /** Model file size in MB, for the catalog RAM guardrail (brainBudget.ts). */
  sizeMb: number;
  url: string;
  note: string;
  legacy?: boolean;
}

export const BRAIN_MODELS: BrainModel[] = [
  {
    id: 'qwen35-0.8b',
    label: 'Light',
    sizeLabel: '507 MB',
    sizeMb: 507,
    url: 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf',
    note: 'Recommended starting point for phones with 6 GB RAM. Chat, quick answers and short rewrites; supports many languages, including Arabic.',
  },
  {
    id: 'gemma3-1b',
    label: 'Balanced',
    sizeLabel: '768 MB',
    sizeMb: 768,
    url: 'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    note: 'Warm, natural girlfriend chat and good writing.',
  },
  {
    id: 'qwen35-2b',
    label: 'Smart',
    sizeLabel: '1.2 GB',
    sizeMb: 1228,
    url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf',
    note: 'More capable for work tasks, but may cause memory pressure on a 6 GB phone. Test only after the Light model.',
  },
  // Older models: still usable if you already downloaded them.
  {
    id: 'qwen-0.5b',
    label: 'Light (old)',
    sizeLabel: '491 MB',
    sizeMb: 491,
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    note: 'Previous light model.',
    legacy: true,
  },
  {
    id: 'llama-1b',
    label: 'Balanced (old)',
    sizeLabel: '808 MB',
    sizeMb: 808,
    url: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    note: 'Previous balanced model.',
    legacy: true,
  },
  {
    id: 'qwen-1.5b',
    label: 'Best (old)',
    sizeLabel: '1.1 GB',
    sizeMb: 1126,
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    note: 'Previous best model.',
    legacy: true,
  },
];

const KEY = 'clara_brain_v1';
type Saved = { modelId: string | null; autoLoad: boolean };

export interface ImportedBrainModel { id: string; name: string; size: number; importedAt: number; nativePath?: string }
const LOCAL_DB = 'sofey_local_gguf_v1';
const LOCAL_STORE = 'models';

/** Keep the WebAssembly runtime conservative on phones with limited memory. */
export function assessImportedModel(modelBytes: number) {
  const modelGb = modelBytes / 1073741824;
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  const reportedRam = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
  // Keep WebAssembly conservative on Android, but never impose an app-level
  // file-size ceiling on native GGUF imports. Let the user attempt native loading.
  const lowMemory = isAndroid && (!reportedRam || reportedRam <= 6);
  // P2.10/P3.14: size the context window by device RAM (2048-4096); ~25% of it
  // stays reserved for the system prompt + profile layers.
  const ramTier = reportedRam >= 8 ? 4096 : reportedRam >= 6 ? 3072 : 2048;
  const context = lowMemory ? (modelGb >= 1.0 ? 512 : 1024) : (modelGb >= 5 ? 2048 : ramTier);
  const nativeModelLimitGb = Number.POSITIVE_INFINITY;
  const nativeLoadRecommended = true;
  let warning = '';
  if (isAndroid && modelGb > 1.5) {
    warning = 'Large model: Sofey will attempt loading with native llama.cpp. Available RAM, Android process limits, and storage determine whether it succeeds; a failed attempt may close the app. There is no Sofey file-size cap.';
  } else if (isAndroid && modelGb >= 1.0) {
    warning = 'Large model for this phone. Sofey will attempt native loading; success depends on available memory. There is no Sofey file-size cap.';
  }
  return { context, warning, isAndroid, modelGb, lowMemory, nativeModelLimitGb, nativeLoadRecommended, wasmLoadRecommended: !isAndroid || modelGb <= 1.5 };
}

function assertWasmLoadIsSafe(modelBytes: number) {
  const assessment = assessImportedModel(modelBytes);
  if (assessment.isAndroid && !assessment.wasmLoadRecommended) {
    throw new Error('This GGUF has been saved in Sofey’s local library, but it is too large for a safe WebAssembly load on this 6 GB Android phone. The native llama.cpp Android backend is required to attempt this model. Choose a smaller model for now; your imported file has not been deleted.');
  }
}

function runtimeContext(modelBytes: number) {
  return assessImportedModel(modelBytes).context;
}

function openLocalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LOCAL_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LOCAL_STORE)) db.createObjectStore(LOCAL_STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local model storage.'));
  });
}
async function localDbRequest<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOCAL_STORE, mode);
    const req = action(tx.objectStore(LOCAL_STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Local model storage operation failed.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Local model storage transaction failed.')); };
  });
}
export async function importedBrainModels(): Promise<ImportedBrainModel[]> {
  const rows = await localDbRequest<any[]>('readonly', (store) => store.getAll());
  return (rows || []).map(({ id, name, size, importedAt, nativePath }) => ({ id, name, size, importedAt, nativePath }));
}
async function getImportedBrain(id: string): Promise<any | undefined> {
  return localDbRequest<any>('readonly', (store) => store.get(id));
}

/** Import a GGUF through Android's native document picker. The bytes are copied
 * directly into app-private storage without creating a JS Blob or base64 string. */
export async function importNativeBrainFile(): Promise<ImportedBrainModel> {
  const selected = await pickNativeModelFile();
  const id = `native:${selected.path}`;
  const importedAt = Date.now();
  const record = { id, name: selected.name, size: selected.size, importedAt, nativePath: selected.path };
  await localDbRequest<IDBValidKey>('readwrite', (store) => store.put(record));
  emit();
  return { id, name: selected.name, size: selected.size, importedAt, nativePath: selected.path };
}

export function loadBrainPrefs(): Saved {
  try {
    return { modelId: null, autoLoad: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { modelId: null, autoLoad: true };
  }
}
export function saveBrainPrefs(p: Saved) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

let wllama: Wllama | null = null;
let nativeLlamaContext: any = null;
let loadedId: string | null = null;
let loading: Promise<void> | null = null;
/** Context window the loaded model was actually opened with (history budget). */
let loadedContext = 2048;

const listeners = new Set<() => void>();
export const onBrainChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const emit = () => listeners.forEach((f) => f());

export const brainReady = () => (!!nativeLlamaContext && !!loadedId) || (!!wllama && !!loadedId && wllama.isModelLoaded());
export const brainModelId = () => loadedId;

function instance() {
  if (!wllama) wllama = new Wllama({ default: wasmUrl }, { allowOffline: true, suppressNativeLog: true, parallelDownloads: 3 });
  return wllama;
}

/** Ids of models already stored on this device. */
export async function downloadedModels(): Promise<string[]> {
  try {
    const mm = new ModelManager();
    const models = await mm.getModels();
    return BRAIN_MODELS.filter((b) => models.some((m) => m.url === b.url)).map((b) => b.id);
  } catch {
    return [];
  }
}

/**
 * RAM assessment for a catalog tier on this phone (see brainBudget.ts).
 * UI can call this before loading to warn/confirm; loadBrain enforces it.
 */
export function assessBrainModel(id: string, opts: { ramGb?: number; allowHeavy?: boolean } = {}) {
  const model = BRAIN_MODELS.find((m) => m.id === id);
  if (!model) throw new Error('Unknown model');
  return assessCatalogModel(model, BRAIN_MODELS.filter((m) => !m.legacy), opts);
}

/**
 * Load a catalog model via wllama WASM. Guardrail: a tier that wants more
 * RAM than the phone reports (Smart 1.2 GB on a 6 GB phone) defaults DOWN
 * to the largest tier that fits, with a console warning, unless
 * `allowHeavy` is passed (explicit user confirmation). Returns the id of
 * the model actually loaded.
 */
export async function loadBrain(
  id: string,
  onProgress?: (fraction: number) => void,
  opts: { allowHeavy?: boolean } = {}
): Promise<string> {
  const requested = BRAIN_MODELS.find((m) => m.id === id);
  if (!requested) throw new Error('Unknown model');
  const assessment = assessCatalogModel(requested, BRAIN_MODELS.filter((m) => !m.legacy), opts);
  if (assessment.warning) console.warn(`[offlineBrain] ${assessment.warning}`);
  const model = BRAIN_MODELS.find((m) => m.id === assessment.effectiveId) ?? requested;
  if (loadedId === model.id && brainReady()) return model.id;
  if (loading) await loading.catch(() => undefined);
  loading = (async () => {
    if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
    // Ask the system to keep the model (not evict it when space is low) and
    // make sure there is room before a large download.
    try {
      await navigator.storage?.persist?.();
      const est = await navigator.storage?.estimate?.();
      const have = (await downloadedModels()).includes(model.id);
      const needMb = model.sizeMb;
      if (!have && est?.quota && est.usage !== undefined && (est.quota - est.usage) / 1048576 < needMb * 1.05) {
        throw new Error(`Not enough free storage for this model (needs about ${model.sizeLabel}). Free up space or pick a smaller one.`);
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Not enough')) throw e;
    }
    const w = instance();
    if (w.isModelLoaded()) await w.exit().catch(() => undefined);
    const oldUrl = typeof window !== 'undefined' ? (window as any).__claraLocalModelUrl : null;
    if (oldUrl) { URL.revokeObjectURL(oldUrl); delete (window as any).__claraLocalModelUrl; }
    wllama = null;
    const fresh = instance();
    await fresh.loadModelFromUrl(model.url, {
      // Context sized by the RAM assessment (P2.10 + catalog guardrail).
      n_ctx: assessment.context,
      useCache: true,
      progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0),
    });
    loadedId = model.id;
    loadedContext = assessment.context;
    saveBrainPrefs({ ...loadBrainPrefs(), modelId: model.id });
  })();
  try {
    await loading;
  } finally {
    loading = null;
    emit();
  }
  return model.id;
}

/** Import a GGUF into local storage. Android's native picker stores large files privately without JS Blob conversion. */
export async function loadBrainFile(file: File, onProgress?: (fraction: number) => void) {
  if (!file || !file.name.toLowerCase().endsWith('.gguf')) throw new Error('Choose a .gguf model file.');
  if (/mmproj|projector/i.test(file.name)) throw new Error('This is a vision projector file, not a standalone chat model. Import the matching main GGUF model instead; vision-pair support is not yet available.');
  if (file.size < 1024 * 1024) throw new Error('The selected GGUF file is unexpectedly small.');
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (header.length !== 4 || String.fromCharCode(...header) !== 'GGUF') throw new Error('The file does not contain a valid GGUF header.');
  try {
    await navigator.storage?.persist?.();
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && estimate.usage !== undefined && estimate.quota - estimate.usage < file.size * 1.1) {
      throw new Error(`Not enough device storage to keep ${file.name}. Free up space and try again.`);
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Not enough')) throw e;
  }
  if (loading) await loading.catch(() => undefined);
  // Keep the imported file even when WebAssembly cannot safely map it. Android
  // uses the native SAF importer above for large files instead.
  const id = `imported:${file.name}:${file.size}:${file.lastModified}`;
  const importedAt = Date.now();
  await localDbRequest<IDBValidKey>('readwrite', (store) => store.put({ id, name: file.name, size: file.size, importedAt, blob: file }));
  assertWasmLoadIsSafe(file.size);
  loading = (async () => {
    if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
    const w = instance();
    if (w.isModelLoaded()) await w.exit().catch(() => undefined);
    const oldUrl = typeof window !== 'undefined' ? (window as any).__claraLocalModelUrl : null;
    if (oldUrl) { URL.revokeObjectURL(oldUrl); delete (window as any).__claraLocalModelUrl; }
    wllama = null;
    const fresh = instance();
    loadedId = null;
    const objectUrl = URL.createObjectURL(file);
    try {
      loadedContext = runtimeContext(file.size);
      await fresh.loadModelFromUrl(objectUrl, { n_ctx: loadedContext, useCache: false, progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0) });
      loadedId = id;
      saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
      (window as any).__claraLocalModelUrl = objectUrl;
    } catch (error) {
      await fresh.exit().catch(() => undefined);
      loadedId = null;
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
  })();
  try { await loading; } finally { loading = null; emit(); }
}

/** Load a previously imported local GGUF from IndexedDB after app restart. */
export async function loadImportedBrain(id: string, onProgress?: (fraction: number) => void) {
  const record = await getImportedBrain(id);
  if (record?.nativePath) {
    if (!nativeModelFilesAvailable()) throw new Error('This model was imported into Android private storage. Open Sofey on Android to run it with the native llama.cpp engine.');
    const assessment = assessImportedModel(record.size);
    // No artificial GGUF size limit: attempt native loading and let llama.cpp/
    // Android report genuine device, memory, or file errors to the user.
    if (loading) await loading.catch(() => undefined);
    loading = (async () => {
      if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
      if (wllama?.isModelLoaded()) await wllama.exit().catch(() => undefined);
      wllama = null;
      loadedId = null;
      const { initLlama } = await import('llama-cpp-pro');
      // P2.10/P3.14: context by device RAM (2048-4096); 4-6 threads by core count.
      const ramGb = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
      const contextSize = record.size > 850 * 1024 * 1024 ? 2048 : ramGb >= 8 ? 4096 : ramGb >= 6 ? 3072 : 2048;
      const autoThreads = Math.min(6, Math.max(4, (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4) - 2));
      const threadCount = cpuThreadsPref() || autoThreads;
      try {
        loadedContext = contextSize;
        nativeLlamaContext = await initLlama({
          model: record.nativePath,
          n_ctx: contextSize,
          n_threads: threadCount,
          n_batch: 64,
          n_gpu_layers: 0,
          use_mmap: true,
          use_mlock: false,
          embedding: false,
          ctx_shift: true,
        }, (fraction: number) => onProgress?.(fraction > 1 ? fraction / 100 : fraction));
      } catch (error) {
        if (nativeLlamaContext?.release) await nativeLlamaContext.release().catch(() => undefined);
        nativeLlamaContext = null;
        loadedId = null;
        throw error;
      }
      loadedId = id;
      saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
    })();
    try { await loading; } finally { loading = null; emit(); }
    return;
  }
  if (!record?.blob) throw new Error('This imported model is no longer stored on this device. Import the GGUF again.');
  const file = new File([record.blob], record.name, { type: 'application/octet-stream', lastModified: record.importedAt });
  assertWasmLoadIsSafe(record.size);
  if (loading) await loading.catch(() => undefined);
  loading = (async () => {
    if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
    const w = instance();
    if (w.isModelLoaded()) await w.exit().catch(() => undefined);
    const oldUrl = typeof window !== 'undefined' ? (window as any).__claraLocalModelUrl : null;
    if (oldUrl) { URL.revokeObjectURL(oldUrl); delete (window as any).__claraLocalModelUrl; }
    wllama = null;
    const fresh = instance();
    loadedId = null;
    const objectUrl = URL.createObjectURL(file);
    try {
      loadedContext = runtimeContext(record.size);
      await fresh.loadModelFromUrl(objectUrl, { n_ctx: loadedContext, useCache: false, progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0) });
      loadedId = id;
      (window as any).__claraLocalModelUrl = objectUrl;
      saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
    } catch (error) { await fresh.exit().catch(() => undefined); loadedId = null; URL.revokeObjectURL(objectUrl); throw error; }
  })();
  try { await loading; } finally { loading = null; emit(); }
}

export async function removeImportedBrain(id: string) {
  if (loadedId === id) await unloadBrain();
  const existing = await getImportedBrain(id);
  if (existing?.nativePath) await deleteNativeModelFile(existing.nativePath);
  await localDbRequest<undefined>('readwrite', (store) => store.delete(id));
  const prefs = loadBrainPrefs();
  if (prefs.modelId === id) saveBrainPrefs({ ...prefs, modelId: null });
  emit();
}

export async function unloadBrain() {
  if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
  if (wllama?.isModelLoaded()) await wllama.exit().catch(() => undefined);
  wllama = null;
  loadedId = null;
  const oldUrl = typeof window !== 'undefined' ? (window as any).__claraLocalModelUrl : null;
  if (oldUrl) { URL.revokeObjectURL(oldUrl); delete (window as any).__claraLocalModelUrl; }
  emit();
}

export async function removeBrainModel(id: string) {
  const model = BRAIN_MODELS.find((m) => m.id === id);
  if (!model) return;
  if (loadedId === id) await unloadBrain();
  const mm = new ModelManager();
  const models = await mm.getModels();
  await Promise.all(models.filter((m) => m.url === model.url).map((m) => m.remove()));
  const p = loadBrainPrefs();
  if (p.modelId === id) saveBrainPrefs({ ...p, modelId: null });
  emit();
}

export interface BrainTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface BrainOptions {
  maxTokens?: number;
  temperature?: number;
  /** How many past turns to keep at most (default 10), before budget trim. */
  turns?: number;
  /** Generation ceiling in ms (default 120s; 0 disables). Partial text is
   *  returned on timeout rather than losing the whole reply. */
  timeoutMs?: number;
  /** Context budget override (defaults to the loaded model's context). */
  contextTokens?: number;
}

/** Removes hidden reasoning blocks that some models (Qwen 3/3.5) emit. */
export function stripThinking(t: string) {
  let out = t.replace(/<think>[\s\S]*?<\/think>/g, '');
  const open = out.indexOf('<think>');
  if (open >= 0) out = out.slice(0, open);
  return out.replace(/^\s+/, '');
}

/**
 * Generates a reply on-device. Streams cumulative tokens through onToken.
 *
 * Single-flight: concurrent callers (voice turn + rolling summary + chat)
 * queue behind the in-flight generation instead of running two decoders
 * against one context, which corrupts output and doubles memory pressure.
 * A caller aborted while queued never starts.
 */
let generationTail: Promise<unknown> = Promise.resolve();

export function brainReply(
  system: string,
  history: BrainTurn[],
  onToken?: (soFar: string) => void,
  signal?: AbortSignal,
  opts: BrainOptions = {}
): Promise<string> {
  const run = () => brainReplyInner(system, history, onToken, signal, opts);
  const result = generationTail.then(run, run);
  generationTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

async function brainReplyInner(
  system: string,
  history: BrainTurn[],
  onToken?: (soFar: string) => void,
  signal?: AbortSignal,
  opts: BrainOptions = {}
) {
  if (!brainReady()) throw new Error('Offline brain not loaded');
  if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
  // History trimmed to the context budget: system prompt always kept,
  // oldest turns dropped first (brainBudget.trimHistoryToBudget).
  const recent = history.slice(-(opts.turns ?? 10));
  const trimmed = trimHistoryToBudget(
    system,
    recent,
    opts.contextTokens ?? loadedContext,
    opts.maxTokens ?? 220
  );
  const messages = [{ role: 'system' as const, content: system }, ...trimmed];

  // One abort channel for caller cancellation AND the generation timeout.
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = opts.timeoutMs ?? 120000;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  let raw = '';
  try {
    if (nativeLlamaContext) {
      const stopNative = () => { void nativeLlamaContext?.stopCompletion?.().catch(() => undefined); };
      controller.signal.addEventListener('abort', stopNative, { once: true });
      try {
        const result = await nativeLlamaContext.completion({
          messages,
          n_predict: opts.maxTokens ?? 220,
          temperature: opts.temperature ?? 0.8,
          top_p: 0.9,
          top_k: 40,
          jinja: true,
          enable_thinking: false,
          chat_template_kwargs: { enable_thinking: false },
        }, (event: any) => {
          const token = typeof event?.token === 'string' ? event.token : '';
          if (token) {
            raw += token;
            const shown = stripThinking(raw);
            if (shown) onToken?.(shown);
          }
        });
        raw = result?.content || result?.text || raw;
      } finally {
        controller.signal.removeEventListener('abort', stopNative);
      }
    } else {
      if (!wllama) throw new Error('Offline brain runtime is not ready');
      const stream = await wllama.createChatCompletion({
        messages,
        stream: true,
        max_tokens: opts.maxTokens ?? 220,
        temperature: opts.temperature ?? 0.8,
        abortSignal: controller.signal,
        // Qwen 3.x: answer directly, without a long hidden "thinking" phase.
        chat_template_kwargs: { enable_thinking: false },
      });
      for await (const chunk of stream) {
        const t = chunk.choices?.[0]?.delta?.content;
        if (t) {
          raw += t;
          const shown = stripThinking(raw);
          if (shown) onToken?.(shown);
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
    if (!timedOut) throw err;
    // Timeout falls through: partial text below is better than no reply.
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
  if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
  const text = stripThinking(raw).trim();
  if (timedOut && !text) {
    throw new Error(`The on-device model did not answer within ${Math.round(timeoutMs / 1000)} seconds. Try the Light model or a shorter question.`);
  }
  if (timedOut) console.warn('[offlineBrain] generation timed out; returning partial reply');
  return text;
}

/** Restores the last model at startup (from the device cache, works offline). */
export async function autoLoadBrain() {
  const p = loadBrainPrefs();
  if (!p.autoLoad || !p.modelId) return;
  if (p.modelId.startsWith('imported:') || p.modelId.startsWith('native:')) {
    try { await loadImportedBrain(p.modelId); } catch (error) {
      // Keep the selected model and its file in the library; show the failure in UI.
      console.warn('Could not auto-load the last local GGUF model:', error);
    }
    return;
  }
  const have = await downloadedModels();
  if (have.includes(p.modelId)) await loadBrain(p.modelId).catch(() => undefined);
}
