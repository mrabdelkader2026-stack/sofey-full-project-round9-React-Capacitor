// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { playLoud } from '../lib/audioOut';
import { Check, Loader2, Mic2, Play, Smartphone, Square } from 'lucide-react';
import { authFetch } from '../lib/backend';
import { isNetworkError, markBackendUnreachable } from '../lib/connectivity';
import {
  DeviceVoice,
  getDeviceVoicePrefs,
  listDeviceVoices,
  setDeviceVoicePrefs,
  speakOnDevice,
  pickVoiceForLang,
  stopDeviceSpeech,
} from '../lib/deviceSpeech';
import { HER_MOODS, HER_VOICES } from '../data/defaults';
import { CompanionProfile } from '../types';

interface Props {
  profile: CompanionProfile;
  nickname: string;
  online: boolean;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  onBeforePreview: () => void;
}

const sample = (persona: string, name: string) =>
  `Hey${name ? ` ${name}` : ''}, it's ${persona}. I've been waiting to hear from you. Come here and tell me about your day.`;

/**
 * "Her voice" picker: choose one of the female Gemini voices, how she speaks
 * (warm, sultry, seductive whisper, flirty, soothing), and an offline phone voice.
 * Every option has a preview. Previews are cached so replaying costs nothing.
 */
export const HerVoicePicker: React.FC<Props> = ({ profile, nickname, online, onUpdateProfile, onBeforePreview }) => {
  const currentMood = HER_MOODS.find((m) => m.tone === profile.voiceTone)?.id || 'warm';
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deviceVoices, setDeviceVoices] = useState<DeviceVoice[]>([]);
  const [prefs, setPrefs] = useState(getDeviceVoicePrefs);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cache = useRef(new Map<string, string>());

  useEffect(() => {
    listDeviceVoices(undefined, true).then(setDeviceVoices).catch(() => setDeviceVoices([]));
    return () => {
      audioRef.current?.pause();
      cache.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const stop = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    void stopDeviceSpeech();
    setPreviewing(null);
  };

  const previewDevice = async (key: string, text?: string) => {
    setPreviewing(key);
    try {
      await speakOnDevice(text ?? sample(profile.name, nickname));
    } finally {
      setPreviewing((k) => (k === key ? null : k));
    }
  };

  const preview = async (voiceName: string, moodId: string) => {
    const key = `${voiceName}:${moodId}`;
    if (previewing === key) return stop();
    stop();
    onBeforePreview();
    setError(null);
    const mood = HER_MOODS.find((m) => m.id === moodId) || HER_MOODS[0];
    if (!online) return previewDevice(key);
    try {
      let url = cache.current.get(key);
      if (!url) {
        setLoading(key);
        const res = await authFetch('/api/assistant/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: sample(profile.name, nickname), voiceName, style: mood.tone }),
        });
        const data = await res.json();
        if (!res.ok || !data.audioBase64) throw new Error(data.error || 'Preview failed.');
        const bin = atob(data.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        url = URL.createObjectURL(new Blob([bytes], { type: data.mimeType || 'audio/wav' }));
        cache.current.set(key, url);
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setPreviewing(null);
      setPreviewing(key);
      await playLoud(audio);
    } catch (err) {
      if (isNetworkError(err)) {
        markBackendUnreachable();
        return previewDevice(key);
      }
      setPreviewing(null);
      setError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setLoading(null);
    }
  };

  const chooseMood = (id: string) => {
    const mood = HER_MOODS.find((m) => m.id === id) || HER_MOODS[0];
    onUpdateProfile({ voiceTone: mood.tone, voiceStyle: mood.live });
    setPrefs(setDeviceVoicePrefs({ pitch: mood.pitch, rate: mood.rate }));
  };

  const updatePrefs = (patch: Parameters<typeof setDeviceVoicePrefs>[0]) => setPrefs(setDeviceVoicePrefs(patch));

  const chip = (active: boolean) =>
    `min-h-[36px] px-3 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
      active
        ? 'bg-rose-500 border-rose-500 text-white'
        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300'
    }`;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0">
      <div className="flex items-center gap-2 mb-1">
        <Mic2 className="w-5 h-5 text-rose-500" />
        <h3 className="font-display font-semibold">Her voice</h3>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Used for chat replies, jokes, sweet messages, audiobooks and calls. Tap play to hear her first.
      </p>

      <p className="text-xs font-medium text-slate-500 mb-2">How she speaks</p>
      <div className="flex flex-wrap gap-2 mb-4" role="radiogroup" aria-label="Voice mood">
        {HER_MOODS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={currentMood === m.id}
            onClick={() => chooseMood(m.id)}
            className={chip(currentMood === m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <p className="text-xs font-medium text-slate-500 mb-2">Voice {online ? '' : '(online voices need internet)'}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {HER_VOICES.map((v) => {
          const selected = profile.voiceName === v.id;
          const key = `${v.id}:${currentMood}`;
          return (
            <div
              key={v.id}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 min-w-0 ${
                selected ? 'border-rose-400 bg-rose-50/60 dark:bg-rose-950/30' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <button
                type="button"
                onClick={() => onUpdateProfile({ voiceName: v.id })}
                aria-pressed={selected}
                className="flex-1 min-w-0 text-left min-h-[40px]"
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {v.label}
                  <span className="text-[11px] font-medium text-rose-500">{v.trait}</span>
                  {selected && <Check className="w-3.5 h-3.5 text-rose-500" />}
                </span>
                <span className="block text-xs text-slate-500 truncate">{v.note}</span>
              </button>
              <button
                type="button"
                onClick={() => void preview(v.id, currentMood)}
                aria-label={previewing === key ? `Stop ${v.label}` : `Preview ${v.label}`}
                className="w-10 h-10 shrink-0 rounded-full bg-rose-500 hover:bg-rose-600 text-white grid place-items-center"
              >
                {loading === key ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : previewing === key ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-950 p-3">
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mb-2">
          <Smartphone className="w-3.5 h-3.5" /> Offline phone voice
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="block sm:col-span-3 space-y-1">
            <p className="text-slate-500">One Sofey voice. Arabic or English is chosen automatically from what she says.</p>
            <p>English: <b>{pickVoiceForLang('en', deviceVoices as any[])?.name || 'no English voice found on this phone'}</b></p>
            <p>Arabic: <b>{pickVoiceForLang('ar', deviceVoices as any[])?.name || 'no Arabic voice found on this phone'}</b></p>
          </div>
          <label className="block">
            <span className="text-slate-500">Pitch {prefs.pitch.toFixed(2)}</span>
            <input
              type="range"
              min={0.7}
              max={1.4}
              step={0.05}
              value={prefs.pitch}
              onChange={(e) => updatePrefs({ pitch: Number(e.target.value) })}
              className="mt-2 w-full accent-rose-500"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Speed {prefs.rate.toFixed(2)}</span>
            <input
              type="range"
              min={0.6}
              max={1.3}
              step={0.05}
              value={prefs.rate}
              onChange={(e) => updatePrefs({ rate: Number(e.target.value) })}
              className="mt-2 w-full accent-rose-500"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              if (previewing === 'device') return stop();
              stop();
              onBeforePreview();
              void previewDevice('device');
            }}
            className="min-h-[40px] self-end rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1.5"
          >
            {previewing === 'device' ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {previewing === 'device' ? 'Stop' : 'Test English'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (previewing === 'device-ar') return stop();
              stop();
              onBeforePreview();
              void previewDevice('device-ar', 'أهلاً، أنا هنا معك. احكي لي عن يومك.');
            }}
            className="min-h-[40px] self-end rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1.5"
          >
            {previewing === 'device-ar' ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {previewing === 'device-ar' ? 'Stop' : 'Test Arabic'}
          </button>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">
          No Arabic or English voice listed? Install it in Android Settings, then Text-to-speech output, then Install voice data. A bundled offline voice for both languages is next. <span className="inline-block text-[9px] font-bold uppercase rounded bg-amber-400 text-[#2a1707] px-1">Coming soon</span>
        </p>
      </div>
      {error && <p className="text-xs text-rose-600 mt-2">{error}</p>}
    </section>
  );
};
