// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { CalendarClock, Mic, Phone, X } from 'lucide-react';
import { LivePortrait } from './LivePortrait';

interface Props {
  personaName: string;
  avatarSrc: string | null;
  mood: string;
  speaking: boolean;
  listening: boolean;
  onTalk: () => void;
  onCall: () => void;
  onWhatsNext: () => void;
  onExit: () => void;
}

/** Big-button, glanceable screen for driving. */
export const CarMode: React.FC<Props> = ({ personaName, avatarSrc, mood, speaking, listening, onTalk, onCall, onWhatsNext, onExit }) => {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  const big = 'min-h-[96px] rounded-3xl text-xl font-semibold inline-flex flex-col items-center justify-center gap-2';
  return (
    <div className="fixed inset-0 z-[80] bg-slate-950 text-white flex flex-col p-5 gap-4" role="dialog" aria-label="Car mode">
      <div className="flex items-center justify-between">
        <p className="font-mono text-4xl">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
        <button type="button" onClick={onExit} className="min-h-[56px] px-5 rounded-2xl bg-white/10 inline-flex items-center gap-2 text-lg">
          <X className="w-6 h-6" /> Exit
        </button>
      </div>
      <div className="flex items-center gap-4">
        <div className="w-24 shrink-0"><LivePortrait src={avatarSrc} name={personaName} speaking={speaking} mood={mood} size="sm" /></div>
        <p className="text-lg text-white/80">{listening ? `Listening... say "Hey ${personaName}"` : `${personaName} is riding with you. Eyes on the road.`}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1 content-center">
        <button type="button" onClick={onTalk} className={`${big} bg-rose-500`}><Mic className="w-9 h-9" /> Talk</button>
        <button type="button" onClick={onCall} className={`${big} bg-emerald-600`}><Phone className="w-9 h-9" /> Call {personaName}</button>
        <button type="button" onClick={onWhatsNext} className={`${big} bg-sky-600`}><CalendarClock className="w-9 h-9" /> What's next</button>
      </div>
    </div>
  );
};
