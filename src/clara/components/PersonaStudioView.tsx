import React, { useEffect, useState } from 'react';
import { Check, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { CompanionProfile } from '../types';
import { LooksCard } from './LooksCard';
import { HerVoicePicker } from './HerVoicePicker';
import { SofeyVoiceCard } from './SofeyVoiceCard';
import { BehaviorCard, MoodPackCard, ToneCard } from './PersonaExtras';
import {
  PERSONA_EVENT,
  activePersonaId,
  allPersonas,
  loadCustomPersonas,
  saveCustomPersonas,
  setActivePersonaId,
  type SavedPersona,
} from '../lib/personaExtras';

interface PersonaStudioViewProps {
  profile: CompanionProfile;
  avatarSrc: string | null;
  online: boolean;
  nickname: string;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  onRename: (name: string) => void;
  onBeforePreview: () => void;
}

const section = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 min-w-0';
const h3 = 'font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-2';
const field =
  'w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';

/**
 * Persona tab, in the layout-board order: Choose Persona (tiles), Active Persona,
 * Avatar Theme, Conversation Tone, then the scrolled half - Mood Video Pack,
 * Voice Tuning & Audio, Companion Behavior & Playback with the reset row.
 * Every control keeps its original wiring; this is the board's composition.
 */
export const PersonaStudioView: React.FC<PersonaStudioViewProps> = ({
  profile, avatarSrc, online, nickname, onUpdateProfile, onRename, onBeforePreview,
}) => {
  const [personas, setPersonas] = useState<SavedPersona[]>(allPersonas);
  const [activeId, setActive] = useState<string | null>(activePersonaId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    const refresh = () => { setPersonas(allPersonas()); setActive(activePersonaId()); };
    window.addEventListener(PERSONA_EVENT, refresh);
    return () => window.removeEventListener(PERSONA_EVENT, refresh);
  }, []);

  const apply = (p: SavedPersona) => {
    onUpdateProfile({ ...p.tone, ...(p.voiceName ? { voiceName: p.voiceName } : {}), ...(p.voiceTone ? { voiceTone: p.voiceTone } : {}) });
    setActivePersonaId(p.id);
    setActive(p.id);
  };

  const create = () => {
    const nm = name.trim().slice(0, 24);
    if (!nm) return;
    const p: SavedPersona = {
      id: `p-${Date.now()}`,
      name: nm,
      note: note.trim().slice(0, 160),
      tone: {
        warmth: profile.warmth, humor: profile.humor, playfulness: profile.playfulness ?? 7,
        expressiveness: profile.expressiveness ?? 6, conciseness: profile.conciseness,
      },
      voiceName: profile.voiceName,
      voiceTone: profile.voiceTone,
    };
    saveCustomPersonas([...loadCustomPersonas(), p]);
    setActivePersonaId(p.id);
    setActive(p.id);
    setPersonas(allPersonas());
    setName('');
    setNote('');
    setAdding(false);
  };

  const remove = (id: string) => {
    saveCustomPersonas(loadCustomPersonas().filter((p) => p.id !== id));
    if (activeId === id) { setActivePersonaId(null); setActive(null); }
    setPersonas(allPersonas());
  };

  const active = personas.find((p) => p.id === activeId);

  return (
    <div className="max-w-2xl mx-auto space-y-4 pb-4">
      {/* Choose Persona: two columns of tiles, dashed Add New last. */}
      <section aria-label="Choose persona" className="sofey-cv space-y-2">
        <h3 className={h3}>Choose Persona</h3>
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
          {personas.map((p) => {
            const on = activeId === p.id;
            return (
              <div key={p.id} className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => apply(p)}
                  aria-pressed={on}
                  className={`w-full h-full min-h-[86px] rounded-xl border p-2.5 text-start flex gap-2 min-w-0 ${
                    on
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <span className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 grid place-items-center shrink-0">
                    {on ? <Check className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      <span className="block text-sm font-semibold truncate">{p.name}</span>
                      {!p.builtin && <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">Custom</span>}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500 dark:text-slate-400 line-clamp-2">
                      {p.note || 'Balanced tone and voice'}
                    </span>
                  </span>
                </button>
                {!p.builtin && (
                  <button
                    type="button"
                    onClick={() => remove(p.id)}
                    aria-label={`Delete ${p.name}`}
                    className="absolute top-1 end-1 w-6 h-6 rounded-full grid place-items-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            aria-expanded={adding}
            className="min-h-[86px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 grid place-items-center text-center px-2"
          >
            <span className="block text-sm font-semibold inline-flex items-center gap-1.5 justify-center">
              <Plus className="w-4 h-4 text-amber-600" /> Add New
            </span>
            <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">Add Custom Persona</span>
          </button>
        </div>
        {adding && (
          <div className={`${section} space-y-2`}>
            <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Persona name" className={field} />
            <input value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} placeholder="About her (optional), e.g. a calm study partner" className={field} />
            <button
              type="button"
              onClick={create}
              disabled={!name.trim()}
              className="min-h-[44px] px-4 rounded-xl bg-amber-500 text-[#2a1707] text-sm font-semibold disabled:opacity-50"
            >
              Save persona
            </button>
          </div>
        )}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
          <p className="text-sm font-semibold">
            Active Persona: {active ? active.name : profile.name}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {active?.note?.trim() || 'Warm, empathetic conversational style with natural, witty banter and deep context recall.'}
          </p>
        </div>
      </section>

      {/* Avatar Theme */}
      <LooksCard personaName={profile.name} photoSrc={avatarSrc} onRename={onRename} />

      {/* Conversation tone */}
      <ToneCard profile={profile} onUpdateProfile={onUpdateProfile} />

      {/* Scrolled half of the board: mood clips, voice, behavior. */}
      <MoodPackCard />
      <HerVoicePicker profile={profile} nickname={nickname} online={online} onUpdateProfile={onUpdateProfile} onBeforePreview={onBeforePreview} />
      <SofeyVoiceCard />
      <BehaviorCard personaName={profile.name} onUpdateProfile={onUpdateProfile} />
    </div>
  );
};
