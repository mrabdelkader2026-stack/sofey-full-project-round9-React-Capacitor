// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import { Flame, Heart, Plus, Sparkles, X } from 'lucide-react';
import { BondState, herMoodToday, herStoryToday, levelOf, LEVELS } from '../lib/bond';

interface Props {
  personaName: string;
  bond: BondState;
  onChange: (b: BondState) => void;
  onSpeak: (text: string, id: string) => void;
}

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';

export const BondCard: React.FC<Props> = ({ personaName, bond, onChange, onSpeak }) => {
  const lvl = levelOf(bond.xp);
  const mood = herMoodToday();
  const [storyOffset, setStoryOffset] = useState(0);
  const [joke, setJoke] = useState('');
  const story = herStoryToday(new Date(), storyOffset);

  const addJoke = (e: React.FormEvent) => {
    e.preventDefault();
    const j = joke.trim();
    if (!j) return;
    onChange({ ...bond, insideJokes: [j, ...bond.insideJokes.filter((x) => x !== j)].slice(0, 20) });
    setJoke('');
  };

  return (
    <section className={card} aria-labelledby="bond-h">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 id="bond-h" className="font-display font-semibold flex items-center gap-2">
          <Heart className="w-5 h-5 text-rose-500 fill-rose-500" /> Our bond
        </h3>
        <span className="text-xs inline-flex items-center gap-1 px-2 py-1 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300">
          <Flame className="w-3.5 h-3.5" /> {bond.streak}-day streak
        </span>
      </div>
      <p className="text-sm">
        <span className="font-semibold">Level {lvl.level}: {lvl.name}</span>
        {lvl.next && <span className="text-slate-500"> · {lvl.toNext} XP to {lvl.next}</span>}
      </p>
      <div className="mt-2 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(lvl.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-gradient-to-r from-rose-400 to-pink-500" style={{ width: `${Math.round(lvl.progress * 100)}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-400">
        {LEVELS.map((l, i) => (
          <span key={l.name} className={i < lvl.level ? 'text-rose-500' : ''}>{l.name.split(' ')[0]}</span>
        ))}
      </div>
      <p className="text-xs text-slate-500 mt-2">She opens up more as you grow closer: more personal stories, more inside jokes, more teasing.</p>

      <div className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 p-3">
        <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1">
          <Sparkles className="w-3.5 h-3.5" /> {personaName}'s mood today: {mood.mood}
        </p>
        <p className="text-sm mt-1">{mood.line} {story}</p>
        <div className="flex gap-2 mt-2">
          <button type="button" onClick={() => onSpeak(`${mood.line} ${story}`, 'bond-story')} className="min-h-[36px] px-3 rounded-full border border-rose-200 dark:border-rose-800 text-xs">
            Hear it
          </button>
          {lvl.level >= 2 && (
            <button type="button" onClick={() => setStoryOffset((o) => o + 1)} className="min-h-[36px] px-3 rounded-full border border-rose-200 dark:border-rose-800 text-xs">
              Tell me another
            </button>
          )}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-xs font-semibold text-slate-500 mb-2">Our inside jokes</p>
        <div className="flex flex-wrap gap-2">
          {bond.insideJokes.length === 0 && <p className="text-xs text-slate-400">None yet. Add one and she'll bring it up now and then.</p>}
          {bond.insideJokes.map((j) => (
            <span key={j} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 max-w-full">
              <span className="truncate">{j}</span>
              <button type="button" aria-label={`Remove ${j}`} onClick={() => onChange({ ...bond, insideJokes: bond.insideJokes.filter((x) => x !== j) })}>
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
        <form onSubmit={addJoke} className="mt-2 flex gap-2">
          <input value={joke} onChange={(e) => setJoke(e.target.value)} maxLength={80} placeholder="e.g. the pancake disaster" className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm" />
          <button type="submit" aria-label="Add inside joke" className="min-h-[40px] px-3 rounded-xl bg-rose-500 text-white">
            <Plus className="w-4 h-4" />
          </button>
        </form>
      </div>
    </section>
  );
};
