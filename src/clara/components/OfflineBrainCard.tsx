// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { Cpu, Download, Loader2, Trash2, CheckCircle2 } from 'lucide-react';
import { assessImportedModel, BRAIN_MODELS, brainArchSupported, brainModelId, brainReady, downloadedModels, importedBrainModels, importNativeBrainFile, loadBrain, loadBrainFile, loadImportedBrain, onBrainChange, recommendedTier, removeBrainModel, removeImportedBrain, unloadBrain } from '../lib/offlineBrain';
import { nativeModelFilesAvailable, stopNativeDownload } from '../lib/nativeModelFiles';
import { hasInternet } from '../lib/connectivity';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';

export const OfflineBrainCard: React.FC<{ personaName: string; online: boolean }> = ({ personaName, online }) => {
  const [have, setHave] = useState<string[]>([]);
  const [imported, setImported] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [, force] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Android caps the figure a WebView can read at 8 GB, so "8" here means 8 or more.
  const ramGb = Number((navigator as any).deviceMemory || 0);
  const rec = recommendedTier(ramGb);

  useEffect(() => {
    const refresh = () => { void downloadedModels().then(setHave); void importedBrainModels().then(setImported).catch(() => setImported([])); };
    refresh();
    return onBrainChange(() => {
      force((n) => n + 1);
      refresh();
    });
  }, []);

  const get = async (id: string) => {
    setError(null);
    setBusy(id);
    setProgress(0);
    try {
      await loadBrain(id, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the model.');
    } finally {
      setBusy(null);
    }
  };

  const tryLoadImported = async (id: string) => {
    setBusy(id); setError(null); setProgress(0);
    try { await loadImportedBrain(id, setProgress); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load this model.'); }
    finally { setBusy(null); }
  };

  // Android can only run a GGUF on llama.cpp when the file sits in app-private
  // storage, which the Android picker produces. A file imported through the
  // browser input has no native path, so the only way to move it is to copy it
  // in again with the picker.
  const reimportNative = async (id: string) => {
    setBusy(id); setError(null);
    try {
      await importNativeBrainFile();
      await removeImportedBrain(id);
      void importedBrainModels().then(setImported);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not import this GGUF.';
      if (!message.includes('cancelled')) setError(message);
    } finally { setBusy(null); }
  };

  const loaded = brainReady() ? brainModelId() : null;
  const [localName, setLocalName] = useState('');
  const nativeAndroid = nativeModelFilesAvailable();

  const chooseNativeModel = async () => {
    setError(null); setBusy('native-import'); setProgress(0);
    try { await importNativeBrainFile(); void importedBrainModels().then(setImported); }
    catch (e) { const message = e instanceof Error ? e.message : 'Could not import this GGUF.'; if (!message.includes('cancelled')) setError(message); }
    finally { setBusy(null); }
  };

  const chooseLocalModel = async (file?: File) => {
    if (!file) return;
    setError(null); setBusy('local'); setProgress(0); setLocalName(file.name);
    try { await loadBrainFile(file, setProgress); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load this GGUF file.'); }
    finally { setBusy(null); void importedBrainModels().then(setImported).catch(() => setImported([])); }
  };

  return (
    <section className={card} aria-labelledby="brain-h">
      <h3 id="brain-h" className="font-display font-semibold flex items-center gap-2">
        <Cpu className="w-5 h-5 text-amber-600" /> Full offline AI
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
        Import a GGUF model from this device. Imported files stay in this device's private library; copy and import a model separately on each device. Once a compatible model is loaded, {personaName} can reply locally without internet.
      </p>
      {ramGb > 0 && (
        <p className="text-xs mt-2 text-slate-600 dark:text-slate-300">
          This phone: <span className="font-medium">{ramGb >= 8 ? '8 GB or more' : `${ramGb} GB`} RAM</span> · recommended tier:{' '}
          <span className="font-medium">{rec.label}</span>
          {BRAIN_MODELS.find((m) => m.id === rec.id)?.sizeLabel ? ` (${BRAIN_MODELS.find((m) => m.id === rec.id)?.sizeLabel})` : ''}
        </p>
      )}
      <p className="text-xs text-slate-500 mt-2">Android GGUF imports use the native llama.cpp engine. There is no Sofey file-size cap: you can import and try any GGUF; actual loading success depends on your phone's available memory and the model.</p>
      <p className="text-xs mt-2">
        Status:{' '}
        {loaded ? (
          <span className="text-emerald-600 font-medium">Ready ({BRAIN_MODELS.find((m) => m.id === loaded)?.label || imported.find((m) => m.id === loaded)?.name || loaded}). Used automatically for offline chat. Imported models are saved on this device.</span>
        ) : (
          <span className="text-slate-500">Not loaded. Until a model is ready, simple built-in replies are used.</span>
        )}
      </p>
      {nativeAndroid && <button type="button" onClick={() => void chooseNativeModel()} disabled={!!busy} className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-amber-500 p-3 text-sm font-medium text-[#2a1707] dark:text-amber-200 disabled:opacity-50">{busy === 'native-import' ? 'Copying model into private storage…' : 'Import GGUF using Android file picker'}</button>}
      {/* On Android the picker above is the only import path: it copies the file into
          private storage, which is what the native engine needs. */}
      {!nativeAndroid && (
        <label className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-dashed border-amber-500 p-3 text-sm font-medium text-[#2a1707] dark:text-amber-200 cursor-pointer">
          <Download className="w-4 h-4" /> Import your GGUF file from this device (saved privately here)
          <input type="file" accept=".gguf,application/octet-stream" className="sr-only" onChange={(e) => { void chooseLocalModel(e.target.files?.[0]); e.currentTarget.value = ''; }} />
        </label>
      )}
      {busy === 'local' && <p className="text-xs text-slate-500">Loading {localName} · {Math.round(progress * 100)}%</p>}
      {busy && busy !== 'native-import' && busy !== 'local' && <p className="mt-2 text-xs text-slate-500">Loading native/local model · {Math.round(progress * 100)}%</p>}
      {imported.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Your imported GGUF models · stored on this device</p>
          {imported.map((m) => { const active = loaded === m.id; const assessment = assessImportedModel(m.size); const needsNative = !m.nativePath && assessment.isAndroid && !assessment.wasmLoadRecommended; return (
            <div key={m.id} className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${active ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-800'}`}>
              <div className="min-w-0"><p className="text-sm font-semibold truncate">{m.name} {active && <CheckCircle2 className="inline w-4 h-4 text-emerald-500" />}</p><p className="text-xs text-slate-500">{(m.size / 1073741824).toFixed(2)} GB · saved locally</p>{assessment.warning && <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{assessment.warning}</p>}{m.nativePath && <p className="mt-1 text-[11px] text-[#2a1707] dark:text-amber-200">Stored in private app storage · native llama.cpp engine</p>}</div>
              <div className="flex gap-1 shrink-0">{active ? <button type="button" onClick={() => unloadBrain()} className="min-h-[34px] px-3 rounded-full border text-xs">Unload</button> : <button type="button" disabled={!!busy} title={needsNative ? 'Copy this file into Sofey private storage with the Android file picker so the native engine can load it' : 'Attempt loading this local model with the native engine'} onClick={() => void (needsNative ? reimportNative(m.id) : tryLoadImported(m.id))} className="min-h-[34px] px-3 rounded-full bg-amber-500 disabled:opacity-50 text-white text-xs">{busy === m.id ? 'Loading…' : needsNative ? 'Re-import with the Android picker' : 'Try loading'}</button>}<button type="button" aria-label={`Delete ${m.name}`} onClick={() => void removeImportedBrain(m.id)} className="min-h-[34px] px-2 rounded-full border text-slate-500"><Trash2 className="w-3.5 h-3.5" /></button></div>
            </div>
          ); })}
        </div>
      )}
      <ul className="mt-3 space-y-2">
        {BRAIN_MODELS.filter((m) => !m.legacy || have.includes(m.id)).map((m) => {
          const isHave = have.includes(m.id);
          const isLoaded = loaded === m.id;
          // A tier this engine cannot load says so here, instead of downloading
          // several hundred MB and then refusing.
          const unsupported = !brainArchSupported(m.arch);
          return (
            <li key={m.id} className={`rounded-xl border p-3 ${isLoaded ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-800'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold flex items-center gap-1.5 flex-wrap">
                    {m.label} <span className="text-xs font-normal text-slate-500 whitespace-nowrap">{m.sizeLabel}</span>
                    {m.id === rec.id && <span className="text-[10px] uppercase tracking-wide rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 whitespace-nowrap">Recommended</span>}
                    {isLoaded && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                  </p>
                  <p className="text-xs text-slate-500">{m.note}</p>
                </div>
                <div className="flex gap-1 shrink-0">
                  {!isLoaded && unsupported && (
                    <span className="min-h-[34px] px-3 rounded-full border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-xs inline-flex items-center">Not supported yet</span>
                  )}
                  {!isLoaded && !unsupported && busy === m.id && (
                    // Stop is what keeps the downloaded part: without it a dropped
                    // connection was the only way out and it started again from zero.
                    <button type="button" onClick={() => void stopNativeDownload()} className="min-h-[34px] px-3 rounded-full border border-amber-500 text-amber-700 dark:text-amber-300 text-xs inline-flex items-center gap-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Stop
                    </button>
                  )}
                  {!isLoaded && !unsupported && busy !== m.id && (
                    <button type="button" disabled={!!busy || (!isHave && !hasInternet())} onClick={() => get(m.id)} className="min-h-[34px] px-3 rounded-full bg-amber-500 disabled:opacity-50 text-white text-xs inline-flex items-center gap-1">
                      {isHave ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                      {isHave ? 'Use' : 'Download'}
                    </button>
                  )}
                  {isLoaded && (
                    <button type="button" onClick={() => unloadBrain()} className="min-h-[34px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs">Unload</button>
                  )}
                  {isHave && (
                    <button type="button" aria-label={`Delete ${m.label} model`} onClick={() => removeBrainModel(m.id)} className="min-h-[34px] px-2 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {busy === m.id && (
                <div className="mt-2">
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-amber-500 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">{progress < 1 ? `${isHave ? 'Loading' : 'Downloading'} ${Math.round(progress * 100)}%. Use Wi-Fi.` : 'Warming up her brain...'}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="text-xs text-rose-600 mt-2">{error}</p>}
    </section>
  );
};
