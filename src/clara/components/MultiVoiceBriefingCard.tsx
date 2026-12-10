// @ts-nocheck -- ported verbatim from the original Clara app
import { authFetch } from '../lib/backend';
import React, { useState } from 'react';
import { Headphones, Play, Users } from 'lucide-react';
import { VOICE_OPTIONS } from '../data/defaults';
import {
  LearnedPreference,
  MultiVoiceBriefingResult,
  SmartDevice,
  TaskItem,
  VoiceName,
} from '../types';

interface MultiVoiceBriefingCardProps {
  primaryVoice: VoiceName;
  secondaryVoice: VoiceName;
  tasks: TaskItem[];
  devices: SmartDevice[];
  preferences: LearnedPreference[];
  calendarSummary: Array<{ summary: string; start: string }>;
  onUpdateVoices: (primary: VoiceName, secondary: VoiceName) => void;
}

const TOPIC_PRESETS = [
  'My daily tasks, home status, and schedule briefing',
  'Debate: Should we spend the weekend outdoors or reading at home?',
  'Late-night calm recap and positive outlook for tomorrow',
];

export const MultiVoiceBriefingCard: React.FC<MultiVoiceBriefingCardProps> = ({
  primaryVoice,
  secondaryVoice,
  tasks,
  devices,
  preferences,
  calendarSummary,
  onUpdateVoices,
}) => {
  const [topic, setTopic] = useState(TOPIC_PRESETS[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MultiVoiceBriefingResult | null>(null);

  const voiceAInfo = VOICE_OPTIONS.find((v) => v.id === primaryVoice) || VOICE_OPTIONS[0];
  const voiceBInfo = VOICE_OPTIONS.find((v) => v.id === secondaryVoice) || VOICE_OPTIONS[3];

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const speakerAName = voiceAInfo.label.split(' ')[0];
      const speakerBName =
        voiceBInfo.label.split(' ')[0] === speakerAName
          ? 'Co-Host'
          : voiceBInfo.label.split(' ')[0];

      const res = await authFetch('/api/assistant/multi-voice-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim() || TOPIC_PRESETS[0],
          voiceA: primaryVoice,
          voiceB: secondaryVoice,
          speakerAName,
          speakerBName,
          tasks: tasks.filter((t) => !t.completed),
          smartHomeDevices: devices,
          calendarSummary,
          preferences,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate two-voice briefing.');
      setResult(data as MultiVoiceBriefingResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Two-voice briefing failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Multi-Voice Podcast &amp; Briefing
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate a two-speaker spoken dialogue between any two voice personas.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="speaker-a"
            className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
          >
            Host Voice
          </label>
          <select
            id="speaker-a"
            value={primaryVoice}
            onChange={(e) => onUpdateVoices(e.target.value as VoiceName, secondaryVoice)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} — {v.personaTag}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="speaker-b"
            className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
          >
            Co-Host Voice
          </label>
          <select
            id="speaker-b"
            value={secondaryVoice}
            onChange={(e) => onUpdateVoices(primaryVoice, e.target.value as VoiceName)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} — {v.personaTag}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {TOPIC_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setTopic(preset)}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors text-left ${
                topic === preset
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Enter any topic for a two-voice conversation..."
            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {loading ? <Headphones className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{loading ? 'Synthesizing...' : 'Generate Two-Voice Audio'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {result && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {result.title}
          </p>
          <audio
            controls
            autoPlay
            src={`data:${result.mimeType};base64,${result.audioBase64}`}
            className="w-full h-10"
          />
          <div className="space-y-1.5 pt-1 text-xs text-slate-600 dark:text-slate-300">
            {result.lines.map((line, idx) => (
              <p key={idx} className="leading-relaxed">
                <strong className="text-slate-900 dark:text-slate-100 mr-1.5">
                  {line.speaker}:
                </strong>
                {line.text}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
