// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { Brain, ChefHat, Dumbbell, Gamepad2, Languages, Music, Pause, Play, Puzzle, Shuffle, Square } from 'lucide-react';
import { LANGUAGES, SCRAMBLE_WORDS, TRIVIA, TriviaQ, WORKOUTS, scramble } from '../lib/games';
import { onlineFeaturesAllowed } from '../lib/connectivity';

interface Props {
  online: boolean;
  requestActivity: (body: Record<string, unknown>) => Promise<{ title: string; body: string; question?: string; options?: string[]; answer?: string; explanation?: string }>;
  onSpeak: (text: string, id: string) => void;
  onChatActivity: (activity: string, starter: string) => void;
  onEarn: (kind: 'game' | 'activity') => void;
}

type Tab = 'trivia' | 'scramble' | 'twenty' | 'cook' | 'workout' | 'language' | 'music';
const TABS: Array<{ id: Tab; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'trivia', label: 'Trivia', Icon: Brain },
  { id: 'scramble', label: 'Word scramble', Icon: Shuffle },
  { id: 'twenty', label: '20 questions', Icon: Puzzle },
  { id: 'cook', label: 'Cook together', Icon: ChefHat },
  { id: 'workout', label: 'Workout', Icon: Dumbbell },
  { id: 'language', label: 'Language', Icon: Languages },
  { id: 'music', label: 'Music', Icon: Music },
];
const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const btn = 'min-h-[40px] px-4 rounded-xl text-sm font-medium';
const input = 'min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';

export const ActivitiesCard: React.FC<Props> = ({ online, requestActivity, onSpeak, onChatActivity, onEarn }) => {
  const [tab, setTab] = useState<Tab>('trivia');

  // Trivia
  const [q, setQ] = useState<TriviaQ | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [tLoading, setTLoading] = useState(false);
  const nextTrivia = async () => {
    setPicked(null);
    setTLoading(true);
    let next: TriviaQ = TRIVIA[Math.floor(Math.random() * TRIVIA.length)];
    // The cloud question is a bonus, never the default: it needs the user's online switch.
    if (online && onlineFeaturesAllowed()) {
      try {
        const r = await requestActivity({ type: 'trivia' });
        if (r.question && r.options?.length && r.answer) next = { question: r.question, options: r.options, answer: r.answer, explanation: r.explanation || '' };
      } catch {
        // offline bank
      }
    }
    setQ(next);
    setTLoading(false);
    onSpeak(next.question, 'game-trivia');
  };
  const answer = (o: string) => {
    if (!q || picked) return;
    setPicked(o);
    const ok = o === q.answer;
    setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }));
    onSpeak(ok ? `Yes! ${q.explanation}` : `Close, but it's ${q.answer}. ${q.explanation}`, 'game-trivia');
    if (ok) onEarn('game');
  };

  // Scramble
  const [word, setWord] = useState('');
  const [mixed, setMixed] = useState('');
  const [guess, setGuess] = useState('');
  const [sMsg, setSMsg] = useState('');
  const newWord = () => {
    const w = SCRAMBLE_WORDS[Math.floor(Math.random() * SCRAMBLE_WORDS.length)];
    setWord(w);
    setMixed(scramble(w));
    setGuess('');
    setSMsg('');
  };
  const checkWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (guess.trim().toLowerCase() === word) {
      setSMsg('You got it. Smart and cute.');
      onSpeak('You got it. Smart and cute.', 'game-scramble');
      onEarn('game');
    } else setSMsg(`Not quite. Hint: it starts with "${word[0]}".`);
  };

  // Chat-based
  const [dish, setDish] = useState('');
  const [lang, setLang] = useState(LANGUAGES[0]);
  const [vibe, setVibe] = useState('chill');

  // Workout coach (works fully offline)
  const [plan, setPlan] = useState<keyof typeof WORKOUTS>('seven');
  const [step, setStep] = useState(-1);
  const [left, setLeft] = useState(0);
  const [paused, setPaused] = useState(false);
  const tick = useRef<number | null>(null);
  const steps = WORKOUTS[plan].steps;
  const cb = useRef({ onSpeak, onEarn });
  cb.current = { onSpeak, onEarn };
  useEffect(() => {
    if (step < 0 || paused) return;
    tick.current = window.setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => {
      if (tick.current) clearInterval(tick.current);
    };
  }, [step, paused]);
  useEffect(() => {
    if (step < 0 || paused) return;
    if (left === 3) cb.current.onSpeak('Three, two, one', 'workout-count');
    if (left > 0) return;
    const n = step + 1;
    if (n >= steps.length) {
      cb.current.onSpeak('Done! I am so proud of you. Drink some water.', 'workout');
      cb.current.onEarn('activity');
      setStep(-1);
      return;
    }
    cb.current.onSpeak(`${steps[n].name}. ${steps[n].cue}`, 'workout');
    setStep(n);
    setLeft(steps[n].seconds);
  }, [left, step, paused, steps]);
  const startWorkout = () => {
    setStep(0);
    setLeft(steps[0].seconds);
    setPaused(false);
    onSpeak(`Let's go. ${steps[0].name}. ${steps[0].cue}`, 'workout');
  };

  return (
    <section className={card} aria-labelledby="act-h">
      <h3 id="act-h" className="font-display font-semibold flex items-center gap-2 mb-3">
        <Gamepad2 className="w-5 h-5 text-violet-500" /> Things to do together
      </h3>
      <div className="flex flex-wrap gap-2 pb-1" role="tablist">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`shrink-0 min-h-[36px] px-3 rounded-full text-xs border inline-flex items-center gap-1.5 ${tab === id ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-200 dark:border-slate-700'}`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      <div className="mt-4 min-h-[140px]">
        {tab === 'trivia' && (
          <div>
            <p className="text-xs text-slate-500 mb-2">Score {score.right}/{score.total}{(!online || !onlineFeaturesAllowed()) && ' · offline question bank'}</p>
            {q ? (
              <>
                <p className="font-medium">{q.question}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                  {q.options.map((o) => (
                    <button key={o} type="button" onClick={() => answer(o)} className={`${btn} border text-left ${picked ? (o === q.answer ? 'bg-emerald-500 text-white border-emerald-500' : o === picked ? 'bg-rose-100 dark:bg-rose-950 border-rose-300' : 'border-slate-200 dark:border-slate-700 opacity-60') : 'border-slate-200 dark:border-slate-700 hover:border-violet-400'}`}>
                      {o}
                    </button>
                  ))}
                </div>
                {picked && <p className="text-sm mt-2 text-slate-600 dark:text-slate-300">{q.explanation}</p>}
              </>
            ) : (
              <p className="text-sm text-slate-500">Quick-fire questions. She cheers when you're right and teases when you're not.</p>
            )}
            <button type="button" onClick={nextTrivia} disabled={tLoading} className={`${btn} mt-3 bg-violet-500 text-white`}>
              {q ? 'Next question' : 'Start trivia'}
            </button>
          </div>
        )}

        {tab === 'scramble' && (
          <div>
            {word ? (
              <form onSubmit={checkWord}>
                <p className="font-mono text-2xl tracking-[0.3em] uppercase">{mixed}</p>
                <div className="flex gap-2 mt-3">
                  <input value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="Your guess" aria-label="Your guess" className={`${input} flex-1 min-w-0`} />
                  <button type="submit" className={`${btn} bg-violet-500 text-white`}>Check</button>
                </div>
                {sMsg && <p className="text-sm mt-2">{sMsg}</p>}
              </form>
            ) : (
              <p className="text-sm text-slate-500">Unscramble the word. Works offline.</p>
            )}
            <button type="button" onClick={newWord} className={`${btn} mt-3 border border-slate-200 dark:border-slate-700`}>{word ? 'New word' : 'Start'}</button>
          </div>
        )}

        {tab === 'twenty' && (
          <div>
            <p className="text-sm text-slate-500">She thinks of something; you have 20 yes-or-no questions to guess it. Or flip it and she guesses yours.</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" onClick={() => onChatActivity('twenty', "Let's play 20 questions. You think of something and I'll guess.")} className={`${btn} bg-violet-500 text-white`}>She thinks, I guess</button>
              <button type="button" onClick={() => onChatActivity('twenty', "Let's play 20 questions. I'm thinking of something, you guess.")} className={`${btn} border border-slate-200 dark:border-slate-700`}>I think, she guesses</button>
            </div>
          </div>
        )}

        {tab === 'cook' && (
          <div>
            <p className="text-sm text-slate-500">Tell her what you want to make or what's in the fridge. She'll walk you through it one step at a time and wait for you.</p>
            <div className="flex gap-2 mt-3">
              <input value={dish} onChange={(e) => setDish(e.target.value)} placeholder="e.g. shakshuka, or eggs + spinach + feta" aria-label="Dish or ingredients" className={`${input} flex-1 min-w-0`} />
              <button type="button" onClick={() => onChatActivity('cook', `Let's cook together: ${dish || 'something easy and delicious with what I have'}. One step at a time please.`)} className={`${btn} bg-violet-500 text-white`}>Start</button>
            </div>
          </div>
        )}

        {tab === 'workout' && (
          <div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(WORKOUTS).map(([id, w]) => (
                <button key={id} type="button" onClick={() => step < 0 && setPlan(id as keyof typeof WORKOUTS)} className={`min-h-[34px] px-3 rounded-full text-xs border ${plan === id ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-200 dark:border-slate-700'}`}>
                  {w.label}
                </button>
              ))}
            </div>
            {step >= 0 ? (
              <div className="mt-4 text-center">
                <p className="text-xs text-slate-500">Step {step + 1} of {steps.length}</p>
                <p className="font-display text-xl font-bold">{steps[step].name}</p>
                <p className="font-mono text-4xl my-2">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
                <p className="text-sm text-slate-600 dark:text-slate-300">{steps[step].cue}</p>
                <div className="flex justify-center gap-2 mt-3">
                  <button type="button" onClick={() => setPaused((v) => !v)} className={`${btn} border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5`}>
                    {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />} {paused ? 'Resume' : 'Pause'}
                  </button>
                  <button type="button" onClick={() => setStep(-1)} className={`${btn} border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5`}>
                    <Square className="w-4 h-4" /> Stop
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-500 mt-3">She counts you through every move out loud. Works offline.</p>
                <button type="button" onClick={startWorkout} className={`${btn} mt-3 bg-violet-500 text-white`}>Start {WORKOUTS[plan].label}</button>
              </>
            )}
          </div>
        )}

        {tab === 'language' && (
          <div>
            <p className="text-sm text-slate-500">Practise a language with her: short conversations, gentle corrections, new words each day.</p>
            <div className="flex gap-2 mt-3">
              <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language" className={`${input} flex-1 min-w-0`}>
                {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
              </select>
              <button type="button" onClick={() => onChatActivity('language', `Let's practise ${lang}. I'm a beginner. Start a simple conversation and correct me gently.`)} className={`${btn} bg-violet-500 text-white`}>Practise</button>
            </div>
          </div>
        )}

        {tab === 'music' && (
          <div>
            <p className="text-sm text-slate-500">Pick a vibe and she'll build a playlist with you, share why she loves each song, and talk about it while you listen.</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {['chill', 'romantic', 'focus', 'workout', 'throwback', 'rainy day'].map((v) => (
                <button key={v} type="button" onClick={() => setVibe(v)} className={`min-h-[34px] px-3 rounded-full text-xs border capitalize ${vibe === v ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-200 dark:border-slate-700'}`}>{v}</button>
              ))}
            </div>
            <button type="button" onClick={() => onChatActivity('music', `Let's listen to music together. Make me a ${vibe} playlist and tell me why you picked each song.`)} className={`${btn} mt-3 bg-violet-500 text-white`}>Listen together</button>
          </div>
        )}
      </div>
    </section>
  );
};
