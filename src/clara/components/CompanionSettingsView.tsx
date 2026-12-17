// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import {
  Download,
  Moon,
  Phone,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AVATAR_OPTIONS,
  VOICE_OPTIONS,
  VOICE_STYLE_PRESETS,
  VOICE_TONES,
} from '../data/defaults';
import {
  CompanionProfile,
  LearnedPreference,
  SmartDevice,
  TaskItem,
  VoiceName,
  VoiceStylePreset,
  VoiceTone,
} from '../types';
import { setLookId } from '../lib/looks';
import { AvatarPortrait } from './AvatarPortrait';
import { MultiVoiceBriefingCard } from './MultiVoiceBriefingCard';
import { GeminiKeyCard } from './GeminiKeyCard';
import { VoiceLoudnessCard } from './VoiceLoudnessCard';

interface CompanionSettingsViewProps {
  profile: CompanionProfile;
  avatarSrc: string | null;
  preferences: LearnedPreference[];
  tasks: TaskItem[];
  devices: SmartDevice[];
  calendarSummary: Array<{ summary: string; start: string }>;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  onAddPreference: (pref: Omit<LearnedPreference, 'id' | 'updatedAt'>) => void;
  onRemovePreference: (id: string) => void;
  onTestVoice: () => Promise<void>;
  testingVoice: boolean;
  onStartCall: () => void;
  onExportData: () => void;
  onRequestClearData: () => void;
}

export const CompanionSettingsView: React.FC<CompanionSettingsViewProps> = ({
  profile,
  avatarSrc,
  preferences,
  tasks,
  devices,
  calendarSummary,
  darkMode,
  onToggleDarkMode,
  onUpdateProfile,
  onAddPreference,
  onRemovePreference,
  onTestVoice,
  testingVoice,
  onStartCall,
  onExportData,
  onRequestClearData,
}) => {
  const [prefKey, setPrefKey] = useState('');
  const [prefVal, setPrefVal] = useState('');
  const [prefCat, setPrefCat] = useState('Interests');

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        // The photo he just chose is the face: clear the app-wide look, or every
        // portrait keeps showing the older look instead of this photo.
        setLookId('photo');
        onUpdateProfile({ customAvatarDataUrl: reader.result, avatarId: 'custom' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePrefSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefKey.trim() || !prefVal.trim()) return;
    onAddPreference({
      key: prefKey.trim(),
      value: prefVal.trim(),
      category: prefCat,
    });
    setPrefKey('');
    setPrefVal('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Companion, Voices &amp; Memory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Customize your companion avatar, choose from 5 voice personas and call styles, run two-voice briefings, and manage learned memory.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onStartCall}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Phone className="w-4 h-4" />
            <span>Start Voice Call</span>
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </div>

      <GeminiKeyCard />
      <VoiceLoudnessCard />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Avatar & Identity */}
        <section className="lg:col-span-6 space-y-6">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-4">
              <AvatarPortrait
                src={avatarSrc}
                name={profile.name}
                sizeClass="w-16 h-16"
                roundedClass="rounded-2xl"
                still
              />
              <div className="flex-1 min-w-0">
                <label
                  htmlFor="companion-name"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Companion Name
                </label>
                <input
                  id="companion-name"
                  type="text"
                  value={profile.name}
                  onChange={(e) => onUpdateProfile({ name: e.target.value })}
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Personalized Avatar
                </h2>
                <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {profile.customAvatarDataUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setLookId('photo');
                      onUpdateProfile({ avatarId: 'custom' });
                    }}
                    className={`rounded-2xl border p-2.5 text-left transition-colors ${
                      profile.avatarId === 'custom'
                        ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <img
                      src={profile.customAvatarDataUrl}
                      alt="Your uploaded portrait"
                      className="w-full aspect-square rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                    />
                    <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      Your photo
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      What you uploaded
                    </p>
                  </button>
                )}
                {AVATAR_OPTIONS.map((option) => {
                  // Profiles saved before the approved set used the id 'original'
                  // for Sofey; keep that card showing as the chosen one.
                  const selected =
                    profile.avatarId === option.id ||
                    (option.id === 'sofey' && profile.avatarId === 'original');
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        // Picking a bundled face is a real choice: clear the app-wide
                        // look, or every screen keeps showing the last look and the tap
                        // looks like it did nothing.
                        // Sofey is the approved moving set; the other faces are stills.
                        setLookId(option.id === 'sofey' ? 'sofey' : 'photo');
                        onUpdateProfile({
                          avatarId: option.id,
                          customAvatarDataUrl: null,
                          name: option.label,
                        });
                      }}
                      className={`rounded-2xl border p-2.5 text-left transition-colors ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <AvatarPortrait
                        src={option.src}
                        name={option.label}
                        sizeClass="w-full aspect-square"
                        roundedClass="rounded-xl"
                        ignoreLook
                      />
                      <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {option.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {option.role}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Personality Sliders */}
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Personality Calibration
              </h2>
              {/* Stage 8: one-tap persona presets from the design mockups */}
              <div className="flex flex-wrap gap-2" role="group" aria-label="Persona presets">
                {(
                  [
                    { key: 'warm', label: 'Warm', patch: { warmth: 9, humor: 6, conciseness: 4 } },
                    { key: 'focused', label: 'Focused', patch: { warmth: 5, humor: 3, conciseness: 9 } },
                    { key: 'playful', label: 'Playful', patch: { warmth: 7, humor: 10, conciseness: 5 } },
                    { key: 'empathetic', label: 'Empathetic', patch: { warmth: 10, humor: 4, conciseness: 6 } },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => onUpdateProfile(p.patch)}
                    className="min-h-[40px] px-4 rounded-full border border-rose-200 dark:border-rose-900/50 bg-rose-50/60 dark:bg-rose-950/30 text-xs font-medium text-rose-700 dark:text-rose-300 hover:border-rose-400 transition-colors"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {(
                [
                  { key: 'warmth', label: 'Emotional Warmth', value: profile.warmth },
                  { key: 'humor', label: 'Playfulness & Humor', value: profile.humor },
                  { key: 'conciseness', label: 'Conciseness', value: profile.conciseness },
                ] as const
              ).map((slider) => (
                <div key={slider.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>{slider.label}</span>
                    <span className="font-mono tabular-nums">{slider.value}/10</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={slider.value}
                    onChange={(e) =>
                      onUpdateProfile({ [slider.key]: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-600 cursor-pointer"
                    aria-label={slider.label}
                  />
                </div>
              ))}
            </div>
          </div>

          <MultiVoiceBriefingCard
            primaryVoice={profile.voiceName}
            secondaryVoice={profile.secondaryVoiceName}
            tasks={tasks}
            devices={devices}
            preferences={preferences}
            calendarSummary={calendarSummary}
            onUpdateVoices={(voiceName, secondaryVoiceName) =>
              onUpdateProfile({ voiceName, secondaryVoiceName })
            }
          />
        </section>

        {/* Custom Voice & Learning */}
        <section className="lg:col-span-6 space-y-6">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Voice Personas &amp; Call Styles
              </h2>
              <button
                type="button"
                onClick={onTestVoice}
                disabled={testingVoice}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-4 h-4" />
                <span>{testingVoice ? 'Playing...' : 'Test Voice'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {VOICE_OPTIONS.map((voice) => {
                const selected = profile.voiceName === voice.id;
                return (
                  <button
                    key={voice.id}
                    type="button"
                    onClick={() => onUpdateProfile({ voiceName: voice.id as VoiceName })}
                    className={`min-h-[60px] px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {voice.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {voice.personaTag} · {voice.note}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Live Call Conversation Style
              </p>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onUpdateProfile({ voiceStyle: preset.id as VoiceStylePreset })
                    }
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      profile.voiceStyle === preset.id
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label
                htmlFor="voice-tone"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400"
              >
                Read-Aloud Tone
              </label>
              <select
                id="voice-tone"
                value={profile.voiceTone}
                onChange={(e) => onUpdateProfile({ voiceTone: e.target.value as VoiceTone })}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {VOICE_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {tone}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer min-h-[44px]">
              <span className="text-sm text-slate-700 dark:text-slate-200">
                Automatically speak text chat replies aloud
              </span>
              <input
                type="checkbox"
                checked={profile.autoSpeak}
                onChange={(e) => onUpdateProfile({ autoSpeak: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
          </div>

          {/* Learning & Memory */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Learning &amp; Memory
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Preferences learned from conversations are stored locally on your device.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked
                  disabled
                  readOnly
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Adaptive learning (always on)</span>
              </label>
            </div>

            <form onSubmit={handlePrefSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={prefKey}
                onChange={(e) => setPrefKey(e.target.value)}
                placeholder="Topic (e.g. Favorite Food)"
                className="sm:col-span-4 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={prefVal}
                onChange={(e) => setPrefVal(e.target.value)}
                placeholder="Detail (e.g. Spicy ramen)"
                className="sm:col-span-5 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
              <select
                value={prefCat}
                onChange={(e) => setPrefCat(e.target.value)}
                aria-label="Preference category"
                className="sm:col-span-2 min-h-[44px] px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="Interests">Interests</option>
                <option value="Routine">Routine</option>
                <option value="Communication">Style</option>
                <option value="Wellness">Wellness</option>
              </select>
              <button
                type="submit"
                aria-label="Add learned preference"
                className="sm:col-span-1 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
              {preferences.length === 0 ? (
                <p className="py-4 text-sm text-slate-500 dark:text-slate-400">
                  No saved preferences yet. Chat with {profile.name} or add one above.
                </p>
              ) : (
                preferences.map((pref) => (
                  <div
                    key={pref.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {pref.key}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {pref.value} · {pref.category}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemovePreference(pref.id)}
                      aria-label={`Remove ${pref.key}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Privacy & Security Controls */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Local-first storage · Memory-only Workspace tokens</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onExportData}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Data</span>
                </button>
                <button
                  type="button"
                  onClick={onRequestClearData}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
                >
                  Reset Memory
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
