// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  Cpu,
  Mic,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  BRAIN_MODELS,
  assessBrainModel,
  brainModelId,
  brainReady,
  loadBrainPrefs,
  onBrainChange,
} from '../lib/offlineBrain';
import { dialectSpeechLanguage, loadDialect } from '../lib/dialect';

/**
 * Engine & Privacy (reference screen 5): light cards over the real engine
 * state — loaded GGUF tier, size, RAM guardrail, speech language, bridges.
 * Model management itself stays in EngineSheet (opened from here); Delete
 * Local Data clears the app's own local keys/databases after a confirm.
 */

const LOCAL_DB_NAMES = ['clara_custom_looks', 'sofey_local_gguf_v1'];

export function clearSofeyLocalData(): { keys: number; dbs: number } {
  let keys = 0;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('clara_') || k.startsWith('sofey_'))) doomed.push(k);
    }
    doomed.forEach((k) => localStorage.removeItem(k));
    keys = doomed.length;
  } catch {
    /* storage unavailable */
  }
  let dbs = 0;
  try {
    if (typeof indexedDB !== 'undefined') {
      LOCAL_DB_NAMES.forEach((name) => {
        indexedDB.deleteDatabase(name);
        dbs += 1;
      });
    }
  } catch {
    /* IndexedDB unavailable */
  }
  return { keys, dbs };
}

interface Props {
  personaName: string;
  online: boolean;
  googleConnected: boolean;
  routingLabel: string;
  onOpenEngine: () => void;
  onDeleted?: () => void;
}

export const EnginePrivacy: React.FC<Props> = ({
  personaName,
  online,
  googleConnected,
  routingLabel,
  onOpenEngine,
  onDeleted,
}) => {
  const [, setTick] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [deleted, setDeleted] = useState<string | null>(null);

  useEffect(() => onBrainChange(() => setTick((t) => t + 1)), []);

  const loadedId = brainReady() ? brainModelId() : null;
  const prefs = loadBrainPrefs();
  const shownId = loadedId || prefs.modelId;
  const model = shownId ? BRAIN_MODELS.find((m) => m.id === shownId) : undefined;
  const modelName = model
    ? `${model.label} · ${model.id}`
    : shownId
      ? shownId.replace(/^(imported|native):/, '')
      : 'No model loaded yet';
  let ramLine = 'RAM guardrail checks your phone before loading';
  if (model) {
    try {
      const a = assessBrainModel(model.id);
      ramLine = a.downgraded
        ? `Guardrail: needs ~${a.requiredRamGb} GB RAM, phone reports ${a.assumedRamGb} GB — a lighter tier loads instead`
        : `Needs ~${a.requiredRamGb} GB RAM · phone reports ${a.assumedRamGb || '—'} GB`;
    } catch {
      /* keep the generic line */
    }
  }
  const speechLang = (() => {
    try {
      return dialectSpeechLanguage(loadDialect(), 'ar-EG');
    } catch {
      return 'ar-EG';
    }
  })();
  const callLang = (() => {
    try {
      return localStorage.getItem('clara_call_language') || speechLang;
    } catch {
      return speechLang;
    }
  })();

  const row =
    'w-full min-h-[52px] flex items-center gap-3 px-1 py-2 text-start';
  const card = 'rounded-[20px] bg-white border border-[#E5EAF3] shadow-[0_2px_14px_rgba(15,35,80,0.06)] px-4 py-3';

  return (
    <section aria-label="Engine and privacy" className="mx-auto w-full max-w-2xl space-y-3">
      <header className="sofey-engine-hero rounded-[20px] px-4 py-4 text-white">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <ShieldCheck className="w-6 h-6" aria-hidden="true" />
          Engine &amp; Privacy
        </h2>
        <p className="mt-0.5 text-[13px] text-white/85">Your data. Your choice.</p>
      </header>

      <div className={card}>
        <h3 className="text-sm font-bold text-[#1D4ED8]">On-Device Model (GGUF)</h3>
        <p className="mt-1 flex items-center gap-1.5 text-[13px] font-medium text-slate-700">
          <span
            className={`w-2 h-2 rounded-full ${loadedId ? 'bg-emerald-500' : 'bg-slate-300'}`}
            aria-hidden="true"
          />
          {loadedId ? 'Running locally' : 'Not loaded — activate a model below'}
        </p>
        <div className="mt-2.5 flex items-center gap-3 rounded-2xl border border-[#E5EAF3] bg-[#F8FAFF] px-3 py-2.5">
          <Cpu className="w-6 h-6 text-[#2563EB] shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-900">{modelName}</p>
            <p className="text-xs text-slate-500">
              {model ? `Model size ${model.sizeLabel} · ` : ''}
              {ramLine}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
            GGUF
          </span>
        </div>
        <button type="button" onClick={onOpenEngine} className={row}>
          <Zap className="w-5 h-5 text-[#2563EB] shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">Model &amp; Performance</span>
            <span className="block truncate text-xs text-slate-500">
              {routingLabel} · download, load or remove tiers
            </span>
          </span>
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
        </button>
      </div>

      <div className={card}>
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#1D4ED8]">
          <Volume2 className="w-4 h-4" aria-hidden="true" /> Voice &amp; Speech
        </h3>
        <div className={row}>
          <Mic className="w-5 h-5 text-[#2563EB] shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">Voice</span>
            <span className="block text-xs text-slate-500">Warm &amp; Natural (Female) · {personaName}</span>
          </span>
        </div>
        <div className={row}>
          <Volume2 className="w-5 h-5 text-[#2563EB] shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">Speech</span>
            <span className="block text-xs text-slate-500">
              {callLang === 'ar-EG' || speechLang === 'ar-EG'
                ? 'Egyptian Arabic (ar-EG)'
                : callLang}
              {' · on-device voices first'}
            </span>
          </span>
        </div>
      </div>

      <div className={card}>
        <h3 className="text-sm font-bold text-[#1D4ED8]">Bridges (Optional)</h3>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[#E5EAF3] bg-[#F8FAFF] px-3 py-3 text-center">
            <Cloud className="mx-auto w-6 h-6 text-[#2563EB]" aria-hidden="true" />
            <p className="mt-1 text-[13px] font-semibold text-slate-900">Cloud Bridge</p>
            <p className="text-xs text-slate-500">
              {googleConnected ? 'Google connected' : 'Not Connected'}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E5EAF3] bg-[#F8FAFF] px-3 py-3 text-center">
            <MonitorSmartphone className="mx-auto w-6 h-6 text-[#2563EB]" aria-hidden="true" />
            <p className="mt-1 text-[13px] font-semibold text-slate-900">Device Bridge</p>
            <p className="text-xs text-slate-500">{online ? 'Online now' : 'Not Connected'}</p>
          </div>
        </div>
      </div>

      <div className="rounded-[20px] bg-[#FFF5F5] border border-[#FBD5D5] px-4 py-3">
        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="w-full min-h-[52px] flex items-center gap-3 text-start"
          >
            <Trash2 className="w-5 h-5 text-[#DC2626] shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm font-bold text-[#DC2626]">Delete Local Data</span>
              <span className="block text-xs text-slate-500">
                Remove local chats, memories, uploads and model choices on this device.
              </span>
            </span>
          </button>
        ) : (
          <div role="alert">
            <p className="text-sm font-bold text-[#DC2626]">Delete all local data?</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Chats, memories, routines, backgrounds and imported files stored by Sofey on this
              device will be removed. This cannot be undone.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                className="min-h-[48px] flex-1 rounded-full bg-[#DC2626] text-white text-sm font-bold"
                onClick={() => {
                  const r = clearSofeyLocalData();
                  setConfirming(false);
                  setDeleted(`Deleted ${r.keys} local settings and ${r.dbs} local stores. Restart Sofey to finish.`);
                  onDeleted?.();
                }}
              >
                Delete everything
              </button>
              <button
                type="button"
                className="min-h-[48px] flex-1 rounded-full border border-slate-300 bg-white text-sm font-semibold text-slate-700"
                onClick={() => setConfirming(false)}
              >
                Keep my data
              </button>
            </div>
          </div>
        )}
        {deleted && (
          <p role="status" className="mt-2 text-xs font-medium text-slate-700">
            {deleted}
          </p>
        )}
      </div>
    </section>
  );
};
