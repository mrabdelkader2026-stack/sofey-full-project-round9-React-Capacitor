// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { Car, Ear, EarOff, Smartphone } from 'lucide-react';
import { HandsFreeState, isHandsFreeSupported, HANDSFREE_EVENT, handsFreeInfo, getWakeName, setWakeName } from '../lib/handsFree';

interface Props {
  personaName: string;
  state: HandsFreeState;
  onToggle: () => void;
  onCarMode: () => void;
  lockScreen: boolean;
  onLockScreenToggle: (v: boolean) => void;
  native: boolean;
}
const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';

export const HandsFreeCard: React.FC<Props> = ({ personaName, state, onToggle, onCarMode, lockScreen, onLockScreenToggle, native }) => {
  const on = state === 'listening' || state === 'awake';
  const [info, setInfo] = useState(handsFreeInfo);
  const [wake, setWake] = useState(() => getWakeName(personaName));
  useEffect(() => {
    const h = () => setInfo(handsFreeInfo());
    window.addEventListener(HANDSFREE_EVENT, h);
    return () => window.removeEventListener(HANDSFREE_EVENT, h);
  }, []);
  return (
    <section className={card} aria-labelledby="hf-h">
      <h3 id="hf-h" className="font-display font-semibold flex items-center gap-2 mb-2">
        <Ear className="w-5 h-5 text-teal-500" /> Hands-free
      </h3>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-teal-50 dark:bg-teal-950/30 p-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">"Hey {personaName}"</p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {state === 'awake' ? "I'm listening..." : on ? `Listening for "Hey ${personaName}" while the app is open.` : state === 'error' ? 'Microphone permission is needed.' : 'Say her name to talk without touching the phone.'}
          </p>
        </div>
        <button type="button" disabled={!isHandsFreeSupported()} onClick={onToggle} aria-pressed={on} className={`shrink-0 min-h-[40px] px-4 rounded-xl text-sm font-medium inline-flex items-center gap-1.5 ${on ? 'bg-teal-500 text-white' : 'border border-teal-300 text-teal-700 dark:text-teal-300'} disabled:opacity-50`}>
          {on ? <Ear className="w-4 h-4" /> : <EarOff className="w-4 h-4" />} {on ? 'On' : 'Off'}
        </button>
      </div>
      <div className="mt-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 text-xs space-y-2">
        <label className="block">
          <span className="text-slate-500">Wake name (how your phone writes it, e.g. Sofey, Sofi, Sophie)</span>
          <input
            type="text"
            dir="auto"
            value={wake}
            onChange={(e) => { setWake(e.target.value); setWakeName(e.target.value); }}
            className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </label>
        <p className="text-slate-500">
          Heard: {info.heard.length ? info.heard.map((h) => `"${h}"`).join(' · ') : on ? 'nothing yet. Say "Hi ' + wake + '".' : 'turn hands-free on, then speak.'}
        </p>
        {info.lastMatch && <p className="text-emerald-600 dark:text-emerald-400">Wake phrase matched: "{info.lastMatch}"</p>}
        {info.error && <p className="text-rose-600 dark:text-rose-400" role="alert">Speech service problem: {info.error}</p>}
        <p className="text-slate-400">The phone may play a small system beep each time it starts listening. That comes from Android and can be reduced, not removed.</p>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" className="accent-teal-500 w-4 h-4 mt-0.5" checked={lockScreen} onChange={(e) => onLockScreenToggle(e.target.checked)} disabled={!native} />
        <span>
          <span className="font-medium inline-flex items-center gap-1"><Smartphone className="w-4 h-4" /> Lock-screen button</span>
          <span className="block text-xs text-slate-500">A quiet notification with Talk and Call buttons you can tap from the lock screen.{!native && ' Android app only.'}</span>
        </span>
      </label>
      <p className="text-xs text-slate-500 mt-2">Home-screen widget: long-press your home screen, choose Widgets, then drag "{personaName}" onto it.</p>
      <button type="button" onClick={onCarMode} className="mt-3 w-full min-h-[48px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2">
        <Car className="w-5 h-5" /> Car mode
      </button>
    </section>
  );
};
