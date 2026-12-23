// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Full offline AI: a small open model (GGUF) that runs on the phone through
 * llama.cpp compiled to WebAssembly (wllama). Downloaded once, then cached on
 * the device, so Clara can hold a real conversation with no internet.
 */
import { Wllama, ModelManager } from '@wllama/wllama';
import { cpuThreadsPref } from './cpuThreads';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { deleteNativeModelFile, downloadNativeModel, nativeModelFilesAvailable, nativeModelStatus, onNativeModelProgress, pickNativeModelFile } from './nativeModelFiles';
import { CHAT_STOPS, chatFamilyOf, formatChatPrompt, stripTurnMarkers } from './chatPrompt';

export interface BrainModel {
  id: string;
  label: string;
  sizeLabel: string;
  url: string;
  note: string;
  /** GGUF architecture the file declares; used to refuse models the bundled engine cannot load. */
  arch?: string;
  /** Exact size of the file, in bytes. Never derived from the label. */
  bytes?: number;
  legacy?: boolean;
}

export const BRAIN_MODELS: BrainModel[] = [
  {
    // Three tiers for a phone with room to spare. Every one of them is an
    // architecture the bundled llama.cpp (llama-cpp-pro 0.2.4) can load: qwen2 and
    // gemma3. Qwen3.5 is gone for good - that engine has no qwen35 support, so the
    // tier could download and then never load, which is the "Not supported yet" row
    // he kept seeing.
    id: 'qwen-1.5b',
    label: 'Light',
    sizeLabel: '1.1 GB',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    note: 'The fastest tier that still holds a real conversation, with good Arabic. Pick it when you want the quickest answers.',
    bytes: 1117320736,
    arch: 'qwen2',
  },
  {
    id: 'qwen2.5-3b',
    label: 'Balanced',
    sizeLabel: '2.1 GB',
    url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    note: 'The default for a cold phone: natural chat, good Arabic, and still quick. Keep this one loaded unless the phone is on a cooler.',
    bytes: 2104932768,
    arch: 'qwen2',
  },
  {
    id: 'gemma3-4b',
    label: 'Smart',
    sizeLabel: '2.5 GB',
    url: 'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf',
    note: 'The richest writing and the best English of the three. Slower than Balanced; fine for long sessions on a 12 GB phone with a cooling fan, which is what the GT 50 Pro has.',
    bytes: 2489758112,
    arch: 'gemma3',
  },
  // Older models: still usable if you already downloaded them.
  {
    id: 'qwen-0.5b',
    label: 'Light (old)',
    sizeLabel: '491 MB',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    note: 'Previous smallest tier.',
    bytes: 491400032,
    arch: 'qwen2',
    legacy: true,
  },
  {
    id: 'gemma3-1b',
    label: 'Balanced (old)',
    sizeLabel: '768 MB',
    url: 'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    note: 'Previous balanced model.',
    bytes: 806058496,
    arch: 'gemma3',
    legacy: true,
  },
  {
    id: 'llama-1b',
    label: 'Balanced (older)',
    sizeLabel: '808 MB',
    url: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    note: 'Previous balanced model.',
    bytes: 807694464,
    arch: 'llama',
    legacy: true,
  },
];

/** The tier this phone should run: sized by the memory it actually has. */
export function recommendedTier(ramGb: number): { id: string; label: string } {
  // 8 GB and up gets the 3B, everything smaller gets the 1.5B. A legacy tier is
  // never recommended: it may not even be on the phone.
  if (ramGb >= 8) return { id: 'qwen2.5-3b', label: 'Balanced' };
  return { id: 'qwen-1.5b', label: 'Light' };
}

const KEY = 'clara_brain_v1';
type Saved = { modelId: string | null; autoLoad: boolean };

export interface ImportedBrainModel { id: string; name: string; size: number; importedAt: number; nativePath?: string; arch?: string | null }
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
    throw new Error('This GGUF is too large to load in the browser engine on this phone. Import it again with the Android file picker so it runs on the native llama.cpp engine; your imported file has not been deleted.');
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
  return (rows || []).map(({ id, name, size, importedAt, nativePath, arch }) => ({ id, name, size, importedAt, nativePath, arch }));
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
  // The Android picker reads general.architecture out of the GGUF header, so the
  // library can name the model type instead of calling an unloadable file broken.
  const arch = (selected as { arch?: string }).arch || null;
  const record = { id, name: selected.name, size: selected.size, importedAt, nativePath: selected.path, arch };
  await localDbRequest<IDBValidKey>('readwrite', (store) => store.put(record));
  emit();
  return { id, name: selected.name, size: selected.size, importedAt, nativePath: selected.path, arch };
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
  const found = new Set<string>();
  try {
    const mm = new ModelManager();
    const models = await mm.getModels();
    BRAIN_MODELS.filter((b) => models.some((m) => m.url === b.url)).forEach((b) => found.add(b.id));
  } catch {
    // The WebAssembly cache is unreadable or empty; the native registry below
    // is a separate store and still counts.
  }
  // A tier downloaded with the native engine lives in app-private storage, not
  // in the WebAssembly cache. Without this the card offered "Download" for a
  // file that was already on the phone. Entries whose file is gone (wiped
  // install, failed copy, deleted file) are pruned so the card cannot offer
  // "Use" for something that is not there.
  const paths = loadNativePaths();
  for (const id of Object.keys(paths)) {
    if (!BRAIN_MODELS.some((b) => b.id === id)) continue;
    const path = paths[id] as string;
    const status = await nativeModelStatus(path);
    if (status === null) {
      // No native status API on this platform: trust the registry.
      found.add(id);
      continue;
    }
    if (status.exists && status.gguf) found.add(id);
    else forgetNativePath(id);
  }
  return [...found];
}

/** True when any on-device model file is on this phone, loaded or not. */
export async function hasLocalModelInstalled(): Promise<boolean> {
  if (brainReady()) return true;
  try {
    if (Object.keys(loadNativePaths()).length > 0) return true;
  } catch {
    // ignore
  }
  try {
    const imported = await importedBrainModels();
    if (imported.length > 0) return true;
  } catch {
    // ignore
  }
  return (await downloadedModels()).length > 0;
}

/* ------------------------------------------------------------------ *
 * Catalog models on the native engine
 *
 * The Light / Balanced / Smart tiers used to run only in WebAssembly inside
 * the WebView. They now download through the Android plugin into app-private
 * storage and load with llama.cpp (llama-cpp-pro), which is roughly three
 * times faster at generation and far faster at prompt processing on a phone.
 * The WebAssembly path is kept, unchanged, as the fallback: a device without
 * the arm64 native library, or a native load that fails, still has a working
 * on-device model instead of an error screen.
 * ------------------------------------------------------------------ */

const NATIVE_PATHS_KEY = 'sofey_native_model_paths_v1';

/** Where a downloaded catalog model lives, per model id. */
function loadNativePaths(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(NATIVE_PATHS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveNativePath(id: string, path: string) {
  try {
    const all = loadNativePaths();
    all[id] = path;
    localStorage.setItem(NATIVE_PATHS_KEY, JSON.stringify(all));
  } catch {
    // storage full: the file is still usable for this session
  }
}

function forgetNativePath(id: string) {
  try {
    const all = loadNativePaths();
    delete all[id];
    localStorage.setItem(NATIVE_PATHS_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

/** Stable file name for a catalog tier, so a re-download resumes the same file. */
function catalogFileName(id: string) {
  return `sofey-${id.replace(/[^a-z0-9._-]/gi, '_')}.gguf`;
}

/** 'native' when the loaded model runs on llama.cpp, 'web' when it runs in WebAssembly. */
export type BrainEngine = 'native' | 'web' | null;
let engine: BrainEngine = null;
export const brainEngine = (): BrainEngine => engine;

/** Why the native engine was not used, for the Engine sheet. Null when it was. */
let nativeFailure: string | null = null;
export const brainNativeFailure = () => nativeFailure;

/** Context window sized by device RAM, shared by both engines. */
function contextForDevice(): number {
  const ram = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
  return ram >= 8 ? 4096 : ram >= 6 ? 3072 : 2048;
}

/** Loads a GGUF from an absolute path with the native engine. */
async function loadNativeFromPath(path: string, onProgress?: (fraction: number) => void) {
  const { initLlama } = await import('llama-cpp-pro');
  // Four threads on an eight-core chip: llama.cpp spreads six threads across the little
  // cores and loses more than it gains. Two on a small phone, never more than four.
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const autoThreads = cores >= 8 ? 4 : Math.max(2, Math.min(4, cores - 2));
  const threadCount = cpuThreadsPref() || autoThreads;
  return initLlama({
    model: path,
    n_ctx: contextForDevice(),
    n_threads: threadCount,
    n_batch: 256,
    n_gpu_layers: 0,
    use_mmap: true,
    use_mlock: false,
    embedding: false,
    ctx_shift: true,
  }, (fraction: number) => onProgress?.(fraction > 1 ? fraction / 100 : fraction));
}

/** One download per model at a time, shared by every caller that asks for it. */
const downloadsInFlight = new Map<string, Promise<string>>();

/** How long a native download may go without a single progress byte before we stop waiting. */
const DOWNLOAD_STALL_MS = 120000;

/** Downloads a catalog tier natively (resuming if needed) and returns its path. */
async function ensureCatalogModelNative(model: BrainModel, onProgress?: (fraction: number) => void) {
  const running = downloadsInFlight.get(model.id);
  if (running) {
    // A second tap joins the download already running instead of starting a
    // parallel copy of the same file.
    const path = await running;
    onProgress?.(1);
    return path;
  }
  const task = downloadCatalogModelNative(model, onProgress);
  downloadsInFlight.set(model.id, task);
  try {
    return await task;
  } finally {
    downloadsInFlight.delete(model.id);
  }
}

async function downloadCatalogModelNative(model: BrainModel, onProgress?: (fraction: number) => void) {
  const fileName = catalogFileName(model.id);
  const known = loadNativePaths()[model.id];
  if (known) {
    // Already on disk: no network at all.
    return known;
  }
  // The exact file size, from the catalogue. A figure derived from the label is a
  // rounded number and used to make a finished download look incomplete.
  const bytes = model.bytes;
  // The plugin reports bytes as it goes. Without this listener the card sits at
  // 0% for the whole file, which reads as a stalled download.
  let lastProgressAt = Date.now();
  const handle = await onNativeModelProgress(({ received, total }) => {
    lastProgressAt = Date.now();
    if (total > 0) onProgress?.(Math.min(1, received / total));
  });
  // The button used to sit on "Loading" forever when the native download stopped
  // reporting. Give up on a download that has made no progress for two minutes,
  // keeping the .part file so tapping Use again resumes it.
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    watchdog = setInterval(() => {
      if (Date.now() - lastProgressAt > DOWNLOAD_STALL_MS) {
        // Say only what is true on every path: a network stop keeps the part, a bad
        // file does not, and the card cannot tell which from here.
        reject(new Error('The download stopped responding. Tap Use again: whatever arrived is reused if the file on disk is still valid.'));
      }
    }, 5000);
  });
  try {
    const result = await Promise.race([
      downloadNativeModel({ url: model.url, fileName, ...(bytes ? { bytes } : {}) }),
      stalled,
    ]);
    saveNativePath(model.id, result.path);
    onProgress?.(1);
    return result.path;
  } finally {
    if (watchdog) clearInterval(watchdog);
    await handle?.remove();
  }
}

/** Architectures the bundled llama.cpp build cannot load.
 *
 * Measured, not guessed: the arm64 library shipped inside llama-cpp-pro 0.2.4
 * contains qwen2, qwen3, qwen3moe, gemma3, gemma3n, glm4, hunyuan, ernie4,
 * exaone4, lfm2, nemotron, llama4, deepseek2, gpt-oss, smollm3 and granite, and
 * no qwen35 at all. A Qwen3.5 file therefore fails inside llama.cpp with
 * "unknown model architecture", which the plugin then reports as a corrupt file.
 */
const NATIVE_UNSUPPORTED_ARCHS = new Set(['qwen35', 'qwen3_5', 'qwen3next']);

/** True when the bundled engine can load this architecture (unknown counts as "try it"). */
export function brainArchSupported(arch: string | null | undefined): boolean {
  return !arch || !NATIVE_UNSUPPORTED_ARCHS.has(arch);
}

/** A plain refusal when the arch is one we know the native engine cannot load. */
function nativeArchRefusal(arch: string | null | undefined): string | null {
  if (!arch || !NATIVE_UNSUPPORTED_ARCHS.has(arch)) return null;
  const tier = BRAIN_MODELS.find((m) => m.arch === arch)?.label;
  const which = tier ? `The ${tier} tier runs a ${arch} model, and ` : `This is a ${arch} model, and `;
  return `${which}Sofey's bundled llama.cpp engine cannot load that architecture yet. Use Light or Balanced, or import a Gemma 3, Llama 3.x or Qwen2.5 model. Nothing was downloaded.`;
}

export async function loadBrain(id: string, onProgress?: (fraction: number) => void) {
  const model = BRAIN_MODELS.find((m) => m.id === id);
  if (!model) throw new Error('Unknown model');
  if (loadedId === id && brainReady()) return;
  if (loading) await loading.catch(() => undefined);
  loading = (async () => {
    if (nativeLlamaContext) { await nativeLlamaContext.release().catch(() => undefined); nativeLlamaContext = null; }
    // Ask the system to keep the model (not evict it when space is low) and
    // make sure there is room before a large download.
    try {
      await navigator.storage?.persist?.();
      const est = await navigator.storage?.estimate?.();
      const have = (await downloadedModels()).includes(id);
      const needMb = parseFloat(model.sizeLabel) * (model.sizeLabel.includes('GB') ? 1024 : 1);
      if (!have && est?.quota && est.usage !== undefined && (est.quota - est.usage) / 1048576 < needMb * 1.05) {
        throw new Error(`Not enough free storage for this model (needs about ${model.sizeLabel}). Free up space or pick a smaller one.`);
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Not enough')) throw e;
    }
    // Native first: same GGUF, llama.cpp instead of WebAssembly.
    if (nativeModelFilesAvailable()) {
      const refusal = nativeArchRefusal(model.arch);
      if (refusal) throw new Error(refusal);
      try {
        const path = await ensureCatalogModelNative(model, onProgress);
        nativeLlamaContext = await loadNativeFromPath(path, onProgress);
        engine = 'native';
        nativeFailure = null;
        loadedId = id;
        // autoLoad: true is what brings the tier back after a restart. Without
        // it the app reopened with no engine and the card showed a half state.
        saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
        return;
      } catch (error) {
        if (nativeLlamaContext?.release) await nativeLlamaContext.release().catch(() => undefined);
        nativeLlamaContext = null;
        loadedId = null;
        nativeFailure = error instanceof Error ? error.message : String(error);
        // Above a gigabyte the WebAssembly path cannot work: the whole file has to be
        // held in browser memory and any drop ends as the browser's "Failed to fetch".
        // Falling back there replaced a real reason with a worse one, so the tier says
        // what actually happened instead.
        const tierBytes = model.bytes
          ?? Math.round(parseFloat(model.sizeLabel) * (model.sizeLabel.includes('GB') ? 1073741824 : 1048576));
        if (Number.isFinite(tierBytes) && tierBytes > 1073741824) {
          throw new Error(`${nativeFailure} (A ${model.sizeLabel} model cannot be loaded in the browser fallback, so it was not attempted.)`);
        }
        // Small enough to try in the browser. The file on disk is kept.
        console.warn('Native model load failed, falling back to WebAssembly:', nativeFailure);
      }
    }
    const w = instance();
    if (w.isModelLoaded()) await w.exit().catch(() => undefined);
    const oldUrl = typeof window !== 'undefined' ? (window as any).__claraLocalModelUrl : null;
    if (oldUrl) { URL.revokeObjectURL(oldUrl); delete (window as any).__claraLocalModelUrl; }
    wllama = null;
    const fresh = instance();
    await fresh.loadModelFromUrl(model.url, {
      // Context sized by device RAM (P2.10); modest on 6 GB Android devices.
      n_ctx: (() => { const ram = typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0; return ram >= 8 ? 4096 : ram >= 6 ? 3072 : 2048; })(),
      useCache: true,
      progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0),
    });
    engine = 'web';
    loadedId = id;
    saveBrainPrefs({ ...loadBrainPrefs(), modelId: id });
  })();
  try {
    await loading;
  } finally {
    loading = null;
    emit();
  }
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
    try {
      // wllama 4 refuses object URLs (it requires a path ending in .gguf), so the
      // Blob goes in directly.
      await fresh.loadModel([file], { n_ctx: runtimeContext(file.size), progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0) });
      loadedId = id;
      saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
    } catch (error) {
      await fresh.exit().catch(() => undefined);
      loadedId = null;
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
    const refusal = nativeArchRefusal(record.arch);
    if (refusal) throw new Error(refusal);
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
        nativeLlamaContext = await initLlama({
          model: record.nativePath,
          n_ctx: contextSize,
          n_threads: threadCount,
          n_batch: 256,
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
        const text = error instanceof Error ? error.message : String(error);
        if (/corrupted or incompatible/i.test(text)) {
          throw new Error(nativeArchRefusal(record.arch) || `This engine cannot load ${record.arch ? '"' + record.arch + '" models' : 'this model'}. llama.cpp rejected the file and its architecture is the usual reason, so the file is not necessarily corrupt.`);
        }
        throw error;
      }
      engine = 'native';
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
    try {
      await fresh.loadModel([file], { n_ctx: runtimeContext(record.size), progressCallback: ({ loaded, total }: { loaded: number; total: number }) => onProgress?.(total ? loaded / total : 0) });
      loadedId = id;
      saveBrainPrefs({ ...loadBrainPrefs(), modelId: id, autoLoad: true });
    } catch (error) { await fresh.exit().catch(() => undefined); loadedId = null; throw error; }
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
  engine = null;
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
  // The native copy is the big one; delete it too, or storage never comes back.
  const nativePath = loadNativePaths()[id];
  if (nativePath) {
    await deleteNativeModelFile(nativePath).catch(() => undefined);
    forgetNativePath(id);
  }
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
  /** How many past turns to keep (default 10). */
  turns?: number;
  /** Hard wall-clock limit for one reply, in ms. The text so far is kept. */
  deadlineMs?: number;
  /** How the reply was produced: which engine, and how fast it wrote. */
  onStats?: (stats: { engine: 'native' | 'web'; promptPerSecond?: number; predictedPerSecond?: number; predictedN?: number; promptN?: number; timedOut?: boolean }) => void;
  /**
   * Called with the text shown so far; returning true ends the reply there. Used to
   * stop a phone-sized model at a finished sentence instead of letting it run to its
   * token budget, which is where most of the wait came from.
   */
  softStop?: (soFar: string) => boolean;
}

/** Removes hidden reasoning blocks that some models (Qwen 3/3.5) emit. */
export function stripThinking(t: string) {
  // Called on every token, so the common case must be cheap: a model that never emits a
  // reasoning block pays one substring scan, not a regex over the whole reply so far.
  if (!t.includes('<think')) return t.replace(/^\s+/, '');
  let out = t.replace(/<think>[\s\S]*?<\/think>/g, '');
  const open = out.indexOf('<think>');
  if (open >= 0) out = out.slice(0, open);
  return out.replace(/^\s+/, '');
}

/** True when the loaded engine can render the chat template stored in the GGUF. */
function engineCanFormatChat(context: any) {
  const templates = context?.model?.chatTemplates;
  if (!templates) return false;
  return !!(templates.minja?.default || templates.minja?.toolUse || templates.llamaChat);
}

/** Everything we know about the loaded model, used to pick a prompt family. */
function loadedModelHint() {
  const catalog = BRAIN_MODELS.find((m) => m.id === loadedId);
  const path = typeof nativeLlamaContext?.model?.path === 'string' ? nativeLlamaContext.model.path : '';
  return [loadedId, catalog?.arch, catalog?.url, path].filter(Boolean).join(' ');
}

/** Generates a reply on-device. Streams tokens through onToken. */
export async function brainReply(
  system: string,
  history: BrainTurn[],
  onToken?: (soFar: string) => void,
  signal?: AbortSignal,
  opts: BrainOptions = {}
) {
  if (!brainReady()) throw new Error('Offline brain not loaded');
  const messages = [{ role: 'system' as const, content: system }, ...history.slice(-(opts.turns ?? 10))];
  if (nativeLlamaContext) {
    if (signal?.aborted) throw new DOMException('Generation cancelled', 'AbortError');
    let raw = '';
    const stopNative = () => { void nativeLlamaContext?.stopCompletion?.().catch(() => undefined); };
    signal?.addEventListener('abort', stopNative, { once: true });
    const onEvent = (event: any) => {
      const token = typeof event?.token === 'string' ? event.token : '';
      if (token) {
        raw += token;
        const shown = stripThinking(raw);
        if (shown) onToken?.(shown);
        if (!softStopped && shown && opts.softStop?.(shown)) {
          softStopped = true;
          // Stop at the next token boundary; the reply so far is kept.
          void nativeLlamaContext?.stopCompletion?.().catch(() => undefined);
        }
      }
    };
    const sampling = {
      n_predict: opts.maxTokens ?? 220,
      temperature: opts.temperature ?? 0.8,
      top_p: 0.9,
      top_k: 40,
      // Without this a confused model loops on the same fragment for the whole reply.
      penalty_repeat: 1.1,
      penalty_last_n: 64,
    };
    let softStopped = false;
    let hitDeadline = false;
    // A phone can be slow enough that a token budget alone is not a time limit, and
    // asking the engine to stop is not enough on its own: on a slow phone the call
    // never came back and the turn sat there past 80 seconds. So the deadline races
    // the completion and wins, keeping whatever has been written so far.
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const callWithDeadline = async (params: any): Promise<any> => {
      const run = nativeLlamaContext.completion(params, onEvent);
      run.catch(() => undefined);
      if (!opts.deadlineMs || opts.deadlineMs <= 0) return run;
      const raced = await Promise.race([
        run,
        new Promise<'deadline'>((resolve) => {
          deadlineTimer = setTimeout(() => {
            softStopped = true;
            void nativeLlamaContext?.stopCompletion?.().catch(() => undefined);
            resolve('deadline');
          }, opts.deadlineMs);
        }),
      ]);
      if (raced === 'deadline') { hitDeadline = true; return null; }
      return raced;
    };
    const withOwnPrompt = () => {
      const family = chatFamilyOf(loadedModelHint());
      return {
        ...sampling,
        prompt: formatChatPrompt(family, system, history.slice(-(opts.turns ?? 10))),
        stop: CHAT_STOPS[family],
      };
    };
    try {
      // The engine renders the template stored in the GGUF when it has one. When
      // it does not, handing it a message array throws before generating a token
      // ("chatTemplates is undefined"), so the prompt is built here instead.
      let result;
      if (engineCanFormatChat(nativeLlamaContext)) {
        try {
          result = await callWithDeadline({
            ...sampling,
            messages,
            jinja: true,
            // Without this the template stops after the user's turn and the model is
            // handed a document to continue instead of a question to answer, which is
            // how a reply turns into mixed-language soup.
            add_generation_prompt: true,
            enable_thinking: false,
            chat_template_kwargs: { enable_thinking: false },
          });
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          if (!/chatTemplates|chat_template/i.test(text)) throw error;
          raw = '';
          result = await callWithDeadline(withOwnPrompt());
        }
      } else {
        result = await callWithDeadline(withOwnPrompt());
      }
      let text = String((result as any)?.content || (result as any)?.text || raw || '');
      // Two things send us to the app's own prompt: a template the engine did not really
      // apply (our markers come back in the reply), and an empty reply - the engine's
      // template ended the turn before the model said anything. The engine's template is
      // tried first and stays in place; this is the second path, not a replacement.
      const stripped = stripTurnMarkers(stripThinking(text)).trim();
      const markerLeak = /<\|im_start\|>|<\|im_end\|>|<start_of_turn>|<\|start_header_id\|>/.test(text);
      if (!stripped || markerLeak) {
        raw = '';
        const retry = await callWithDeadline(withOwnPrompt());
        const retryText = String((retry as any)?.content || (retry as any)?.text || raw || '');
        if (stripTurnMarkers(stripThinking(retryText)).trim() || markerLeak) {
          result = retry;
          text = retryText;
        }
      }
      // Cut at a finished sentence rather than mid-word when the clock won.
      if (hitDeadline) {
        const cut = stripTurnMarkers(stripThinking(text)).trim();
        const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('…'));
        text = end > 30 ? cut.slice(0, end + 1) : cut;
      }
      const timings = (result as any)?.timings;
      if (timings) {
        opts.onStats?.({
          engine: 'native',
          promptPerSecond: Number(timings.prompt_per_second) || 0,
          predictedPerSecond: Number(timings.predicted_per_second) || 0,
          predictedN: Number(timings.predicted_n) || 0,
          promptN: Number(timings.prompt_n) || 0,
          timedOut: hitDeadline,
        });
      }
      return stripTurnMarkers(stripThinking(text)).trim();
    } finally {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      signal?.removeEventListener('abort', stopNative);
    }
  }
  if (!wllama) throw new Error('Offline brain runtime is not ready');
  const stream = await wllama.createChatCompletion({
    messages,
    stream: true,
    max_tokens: opts.maxTokens ?? 220,
    temperature: opts.temperature ?? 0.8,
    abortSignal: signal,
    // Qwen 3.x: answer directly, without a long hidden "thinking" phase.
    chat_template_kwargs: { enable_thinking: false },
  });
  let raw = '';
  for await (const chunk of stream) {
    const t = chunk.choices?.[0]?.delta?.content;
    if (t) {
      raw += t;
      const shown = stripThinking(raw);
      if (shown) onToken?.(shown);
      if (shown && opts.softStop?.(shown)) break;
    }
  }
  opts.onStats?.({ engine: 'web' });
  return stripThinking(raw).trim();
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
