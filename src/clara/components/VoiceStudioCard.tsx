import React, { useEffect, useState } from 'react';
import { Play, Square, Mic2, RotateCcw } from 'lucide-react';
import type { AssistantMode } from '../types';
import { SoonTag } from './SoonTag';
import { DeviceVoice, deviceSpeechAvailable, listDeviceVoices, pickVoiceForLang, speakOnDevice, stopDeviceSpeech } from '../lib/deviceSpeech';
import {
  MODE_VOICE_EVENT,
  TONE_PRESETS,
  VOICE_MODES,
  getModeVoice,
  resetModeVoice,
  setModeVoice,
} from '../lib/modeVoices';

interface VoiceStudioCardProps {
  currentMode: AssistantMode;
  onBeforePreview?: () => void;
}

const SAMPLES: Record<AssistantMode, string> = {
  assistant: 'Good morning. You have an engineering call at ten. I can remind you before it starts.',
  companion: "Hey, it's me. How was your day? Tell me everything, I have time.",
  girlfriend: "I missed you today. Come sit with me and tell me about your day.",
  adaptive: "Hi, I'm here. Tell me what you need and I'll follow your mood.",
};

/**
 * Stage 10: offline voice studio. Pick a phone voice and tune pitch and speed
 * for each personality mode. Works with no internet because it only uses the
 * voices installed on the phone (Android text-to-speech).
 */
export const VoiceStudioCard: React.FC<VoiceStudioCardProps> = ({ currentMode, onBeforePreview }) => {
  const [mode, setMode] = useState<AssistantMode>(currentMode);
  const [cfg, setCfg] = useState(() => getModeVoice(currentMode));
  const [voices, setVoices] = useState<DeviceVoice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listDeviceVoices(undefined, true)
      .then((v) => {
        if (alive) setVoices(v);
      })
      .catch(() => undefined)
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
      void stopDeviceSpeech();
    };
  }, []);

  useEffect(() => {
    const h = () => setCfg(getModeVoice(mode));
    window.addEventListener(MODE_VOICE_EVENT, h);
    return () => window.removeEventListener(MODE_VOICE_EVENT, h);
  }, [mode]);

  const pick = (m: AssistantMode) => {
    void stopDeviceSpeech();
    setPlaying(false);
    setMode(m);
    setCfg(getModeVoice(m));
  };

  const update = (patch: Partial<typeof cfg>) => setCfg(setModeVoice(mode, patch));

  const test = async () => {
    if (playing) {
      await stopDeviceSpeech();
      setPlaying(false);
      return;
    }
    setError(null);
    onBeforePreview?.();
    setPlaying(true);
    try {
      await speakOnDevice(SAMPLES[mode], { mode, pitch: cfg.pitch, rate: cfg.rate });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not play the phone voice.');
    } finally {
      setPlaying(false);
    }
  };

  const chip = (active: boolean) =>
    `min-h-[36px] px-3 rounded-full text-xs font-medium border whitespace-nowrap ${
      active ? 'bg-fuchsia-500 border-fuchsia-500 text-white' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
    }`;
  const activePreset = TONE_PRESETS.find((p) => Math.abs(p.pitch - cfg.pitch) < 0.011 && Math.abs(p.rate - cfg.rate) < 0.011)?.id;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5" aria-label="Offline voice studio">
      <div className="flex items-center gap-2 mb-1">
        <Mic2 className="w-5 h-5 text-fuchsia-500" />
        <h3 className="font-display font-semibold">Offline voice studio</h3>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Works with no internet. Choose a voice and tone for each personality. Chat is in <b>{VOICE_MODES.find((m) => m.id === currentMode)?.label}</b> mode now.
      </p>

      <div className="flex flex-wrap gap-2 mb-4" role="radiogroup" aria-label="Personality mode">
        {VOICE_MODES.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => pick(m.id)} className={chip(mode === m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 -mt-2 mb-3">{VOICE_MODES.find((m) => m.id === mode)?.help}</p>

      {!deviceSpeechAvailable() && (
        <p className="text-xs text-amber-600 mb-3">This device has no text-to-speech engine, so offline voices cannot play.</p>
      )}

      <div className="text-xs mb-3 space-y-1">
        <p className="text-slate-500">One Sofey voice for every personality. Arabic or English is picked from what she says.</p>
        <p>English: <b>{pickVoiceForLang('en', voices as any[])?.name || 'none found on this phone'}</b></p>
        <p>Arabic: <b>{pickVoiceForLang('ar', voices as any[])?.name || 'none found on this phone'}</b></p>
        {loaded && voices.length === 0 && <span className="block text-[11px] text-amber-600">No phone voices found yet.</span>}
      </div>

      <p className="text-xs text-slate-500 mb-2">Tone</p>
      <div className="flex flex-wrap gap-2 mb-3">
        {TONE_PRESETS.map((p) => (
          <button key={p.id} type="button" aria-pressed={activePreset === p.id} onClick={() => update({ pitch: p.pitch, rate: p.rate })} className={chip(activePreset === p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs mb-3">
        <label className="block">
          <span className="text-slate-500">Pitch {cfg.pitch.toFixed(2)}</span>
          <input type="range" min={0.7} max={1.4} step={0.05} value={cfg.pitch} onChange={(e) => update({ pitch: Number(e.target.value) })} className="mt-2 w-full accent-fuchsia-500" />
        </label>
        <label className="block">
          <span className="text-slate-500">Speed {cfg.rate.toFixed(2)}</span>
          <input type="range" min={0.6} max={1.3} step={0.05} value={cfg.rate} onChange={(e) => update({ rate: Number(e.target.value) })} className="mt-2 w-full accent-fuchsia-500" />
        </label>
      </div>

      <div className="flex gap-2">
        <button type="button" onClick={() => void test()} className="flex-1 min-h-[44px] rounded-xl bg-fuchsia-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5">
          {playing ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          {playing ? 'Stop' : 'Test this voice'}
        </button>
        <button type="button" onClick={() => { setCfg(resetModeVoice(mode)); }} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1.5">
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
      </div>
      {error && <p className="text-xs text-rose-600 mt-2">{error}</p>}

      <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 text-[11px] text-slate-500 space-y-1">
        <p><b>Real today:</b> any voice installed on the phone, with pitch and speed saved per personality. The mode you chat in decides which one speaks offline.</p>
        <p><b>Needs voice packs:</b> only voices installed in Android Settings, Text-to-speech output, Install voice data will appear here. Arabic needs an Arabic voice installed. Quality depends on the phone's engine.</p>
        <p><b>Limit:</b> phone voices change pitch and speed, not emotion, so tone is an approximation.</p>
        <p>Rosie-like custom voice, voice cloning and Piper voice packs <SoonTag /></p>
      </div>
    </section>
  );
};
