import React, { useEffect, useMemo, useState } from 'react';
import { hasInternet, useOnlineState } from '../lib/connectivity';
import { CheckCircle2, Cpu, Download, Loader2, Trash2, X } from 'lucide-react';
import {
  assessImportedModel,
  BRAIN_MODELS,
  brainModelId,
  brainReady,
  downloadedModels,
  importNativeBrainFile,
  importedBrainModels,
  loadBrain,
  loadBrainFile,
  loadImportedBrain,
  onBrainChange,
  removeBrainModel,
  removeImportedBrain,
  unloadBrain,
} from '../lib/offlineBrain';
import { nativeModelFilesAvailable } from '../lib/nativeModelFiles';
import { ROUTING_HELP, type EngineRouting } from '../lib/engineRouting';

interface EngineSheetProps {
  open: boolean;
  personaName: string;
  online: boolean;
  routing: EngineRouting;
  onRoutingChange: (routing: EngineRouting) => void;
  onClose: () => void;
}

function sizeToGb(sizeLabel: string): number {
  const n = parseFloat(sizeLabel);
  if (!Number.isFinite(n)) return 0;
  return sizeLabel.includes('GB') ? n : n / 1024;
}

function quantOf(url: string, name?: string): string {
  const m = /(q[0-9]+(?:_[a-z0-9]+)?)/i.exec(`${url} ${name || ''}`);
  const group = m?.[1];
  return group ? group.toUpperCase() : 'GGUF';
}

function arabicQuality(id: string, label: string): string {
  const hay = `${id} ${label}`.toLowerCase();
  if (hay.includes('qwen')) return 'Strong Arabic';
  if (hay.includes('gemma')) return 'Good Arabic';
  return 'Basic Arabic';
}

function deviceRamGb(): number {
  return typeof navigator !== 'undefined' ? Number((navigator as any).deviceMemory || 0) : 0;
}

const TAB_ORDER: EngineRouting[] = ['auto', 'on-device', 'online'];
const TAB_LABEL: Record<EngineRouting, string> = { auto: 'Auto', 'on-device': 'On-Device', online: 'Online' };

/**
 * P4.17-21 + layout E: the AI Engine bottom sheet - routing tabs, tappable
 * model cards with chips and a single Active badge, downloads with progress,
 * and a low-key import action with a trust note.
 */
export const EngineSheet: React.FC<EngineSheetProps> = ({
  open,
  personaName,
  online,
  routing,
  onRoutingChange,
  onClose,
}) => {
  const onlineState = useOnlineState();
  const [have, setHave] = useState<string[]>([]);
  const [imported, setImported] = useState<any[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [, force] = useState(0);

  useEffect(() => {
    if (!open) return;
    const refresh = () => {
      void downloadedModels().then(setHave);
      void importedBrainModels().then(setImported).catch(() => setImported([]));
    };
    refresh();
    return onBrainChange(() => {
      force((n) => n + 1);
      refresh();
    });
  }, [open]);

  const ramGb = useMemo(() => deviceRamGb(), []);
  const loaded = brainReady() ? brainModelId() : null;

  if (!open) return null;

  const recommendedFor = (sizeGb: number) => (ramGb ? sizeGb <= Math.max(0.55, ramGb * 0.15) : sizeGb <= 1);
  const heavyFor = (sizeGb: number) => (ramGb ? sizeGb > ramGb * 0.4 : sizeGb > 2);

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

  const chooseLocalModel = async (file?: File) => {
    if (!file) return;
    setError(null);
    setBusy('local');
    setProgress(0);
    try {
      await loadBrainFile(file, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this GGUF file.');
    } finally {
      setBusy(null);
      void importedBrainModels().then(setImported).catch(() => setImported([]));
    }
  };

  const chooseNativeModel = async () => {
    setError(null);
    setBusy('native-import');
    setProgress(0);
    try {
      await importNativeBrainFile();
      void importedBrainModels().then(setImported);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not import this GGUF.';
      if (!message.includes('cancelled')) setError(message);
    } finally {
      setBusy(null);
    }
  };

  const catalog = BRAIN_MODELS.filter((m) => !m.legacy || have.includes(m.id));

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm"
      role="dialog"
      aria-label="AI Engine"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 pt-3 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle (E) */}
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-base flex items-center gap-2">
            <Cpu className="w-5 h-5 text-indigo-500" /> AI Engine
          </h2>
          {/* P1.4: Done button on sheets */}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-full bg-slate-100 dark:bg-slate-800 text-sm font-medium"
          >
            Done
          </button>
        </div>

        {/* P4.17: routing tabs with one-line help */}
        <div className="mt-3 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800" role="tablist" aria-label="Engine routing">
          {TAB_ORDER.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={routing === tab}
              onClick={() => onRoutingChange(tab)}
              className={`min-h-[40px] rounded-lg text-xs font-medium transition-colors ${
                routing === tab
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {TAB_LABEL[tab]}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{ROUTING_HELP[routing]}</p>
        {routing === 'online' && onlineState !== 'ready' && (
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-300" role="status">
            {onlineState === 'no-key'
              ? 'Online mode needs a key: add a Google Gemini or Groq key in Settings, then the online engine answers.'
              : onlineState === 'no-internet'
                ? 'Your phone has no internet right now - the online engine answers again once you reconnect.'
                : 'Online mode is off. Turn it on to use the online engine.'}
          </p>
        )}
        {routing === 'on-device' && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            On-device models use battery and may warm the phone during long chats.
          </p>
        )}

        {routing !== 'online' && (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              On-device models
            </h3>

            {/* P4.18: model cards */}
            <ul className="mt-2 space-y-2">
              {catalog.map((m) => {
                const isHave = have.includes(m.id);
                const isLoaded = loaded === m.id;
                const sizeGb = sizeToGb(m.sizeLabel);
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      disabled={!!busy || (!isHave && !hasInternet())}
                      onClick={() => (isLoaded ? unloadBrain() : void get(m.id))}
                      className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                        isLoaded
                          ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                      } disabled:opacity-60`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold flex items-center gap-1.5">
                            <span
                              className={`inline-block w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                                isLoaded ? 'border-emerald-500 bg-emerald-500' : 'border-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                            {m.label}
                            {isLoaded && (
                              <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold px-2 py-0.5">
                                <CheckCircle2 className="w-3 h-3" /> Active
                              </span>
                            )}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">{quantOf(m.url)}</span>
                            <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">{m.sizeLabel}</span>
                            <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">{arabicQuality(m.id, m.label)}</span>
                            {recommendedFor(sizeGb) && (
                              <span className="rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] px-2 py-0.5">
                                Recommended for your device
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{m.note}</p>
                          {heavyFor(sizeGb) && (
                            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                              Heavy model for this phone - expect slower replies and more heat.
                            </p>
                          )}
                          {busy === m.id && (
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {isHave ? 'Loading' : 'Downloading'} · {Math.round(progress * 100)}%
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 text-xs font-medium text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 mt-0.5">
                          {busy === m.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : isLoaded ? (
                            'Unload'
                          ) : isHave ? (
                            'Use'
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" /> Download
                            </>
                          )}
                        </span>
                      </div>
                    </button>
                    {isHave && !isLoaded && (
                      <div className="mt-1 flex justify-end">
                        <button
                          type="button"
                          aria-label={`Delete ${m.label} model`}
                          onClick={() => void removeBrainModel(m.id)}
                          className="min-h-[36px] px-3 rounded-full text-xs text-slate-500 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove download
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Imported GGUF models */}
            {imported.length > 0 && (
              <div className="mt-3 space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Your imported models</p>
                {imported.map((m) => {
                  const active = loaded === m.id;
                  const assessment = assessImportedModel(m.size);
                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                        active ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20' : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">
                          {m.name}{' '}
                          {active && (
                            <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white text-[10px] font-semibold px-2 py-0.5">
                              <CheckCircle2 className="w-3 h-3" /> Active
                            </span>
                          )}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">{quantOf('', m.name)}</span>
                          <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">
                            {(m.size / 1073741824).toFixed(2)} GB
                          </span>
                          <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5">{arabicQuality('', m.name)}</span>
                        </div>
                        {assessment.warning && (
                          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{assessment.warning}</p>
                        )}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        {active ? (
                          <button type="button" onClick={() => unloadBrain()} className="min-h-[40px] px-3 rounded-full border text-xs">
                            Unload
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={async () => {
                              setBusy(m.id);
                              setError(null);
                              setProgress(0);
                              try {
                                await loadImportedBrain(m.id, setProgress);
                              } catch (e) {
                                setError(e instanceof Error ? e.message : 'Could not load this model.');
                              } finally {
                                setBusy(null);
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-full bg-indigo-600 disabled:opacity-50 text-white text-xs"
                          >
                            {busy === m.id ? `Loading ${Math.round(progress * 100)}%` : 'Use'}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Delete ${m.name}`}
                          onClick={() => void removeImportedBrain(m.id)}
                          className="min-h-[40px] px-2 rounded-full border text-slate-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* P4.20: import as a secondary text button with a trust note */}
            <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3">
              {nativeModelFilesAvailable() && (
                <button
                  type="button"
                  onClick={() => void chooseNativeModel()}
                  disabled={!!busy}
                  className="min-h-[40px] w-full text-sm font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-4 disabled:opacity-50"
                >
                  {busy === 'native-import' ? 'Copying model into private storage…' : 'Import a GGUF with the Android file picker'}
                </button>
              )}
              {!nativeModelFilesAvailable() && (
                <label className="min-h-[40px] w-full text-sm font-medium text-indigo-600 dark:text-indigo-400 underline underline-offset-4 cursor-pointer flex items-center justify-center">
                  {busy === 'local' ? `Loading ${Math.round(progress * 100)}%` : 'Import your own GGUF file'}
                  <input
                    type="file"
                    accept=".gguf,application/octet-stream"
                    className="sr-only"
                    onChange={(e) => {
                      void chooseLocalModel(e.target.files?.[0]);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              )}
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Imported files stay in this device's private storage and are never uploaded.
              </p>
            </div>
          </div>
        )}

        {routing === 'online' && (
          <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300">
            <p>
              Cloud replies use {personaName}'s online assistant with your daily budget guard. When the budget is
              used up or you go offline, chat falls back to this device.
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="min-h-[32px] px-2">
              <X className="w-3.5 h-3.5" />
            </button>
          </p>
        )}
      </div>
    </div>
  );
};
