// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { CloudSun, Loader2, MoonStar, Square, Sunrise, Sunset, UtensilsCrossed, Volume2 } from 'lucide-react';
import { RhythmSettings, Weather, cachedWeather, getWeather, offlineBriefing, partOfDay, weatherAgeLabel } from '../lib/rhythm';
import { onlineFeaturesAllowed } from '../lib/connectivity';
import { SleepSound, isPlayingSleepSound, playSleepSound, stopSleepSound } from '../lib/sleepSounds';
import { TaskItem } from '../types';

interface Props {
  personaName: string;
  nick: string;
  tasks: TaskItem[];
  online: boolean;
  herLine: string;
  rhythm: RhythmSettings;
  onRhythmChange: (patch: Partial<RhythmSettings>) => void;
  requestActivity: (body: Record<string, unknown>) => Promise<{ title: string; body: string }>;
  onSpeak: (text: string, id: string) => void;
  onStopSpeech: () => void;
  playingId: string | null;
  onChatActivity: (activity: string, starter: string) => void;
  onEarn: (kind: 'story' | 'activity') => void;
  part?: 'day' | 'bedtime';
}

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const BED_STORIES = [
  'Once upon a time, in a village where the streetlights hummed lullabies, there lived a lighthouse keeper who collected the sounds of the sea in glass jars. Every night he opened one, just a little, and the whole village fell asleep to the hush of faraway waves. Tonight he opened a new jar, labelled with your name. Inside was the softest sound of all: rain on a warm roof, and someone whispering that you did well today. Close your eyes. The waves will carry you.',
  'There is a small boat made of moonlight that drifts along a quiet river. It never hurries. Fireflies sit on its edges like tiny lanterns, and the water is so calm you can see the stars twice. You are lying in the boat, wrapped in a heavy blanket, and with every breath it drifts a little further from the noise of the day. The river knows the way. All you need to do is breathe in slowly, and breathe out even slower.',
  'High in the mountains there is a cabin with a fireplace that never goes out. Snow falls outside, silent and endless. Inside, a kettle sings, a cat curls on the rug, and there is a chair by the fire that is exactly your shape. You sit, and the warmth soaks into your shoulders, your arms, your hands. The snow keeps falling, covering every worry in soft white. Nothing needs you now. Just rest.',
];
const SOUNDS: Array<{ id: SleepSound; label: string }> = [
  { id: 'rain', label: 'Rain' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'fire', label: 'Fireplace' },
  { id: 'brown', label: 'Soft noise' },
];

export const HerDayCard: React.FC<Props> = (p) => {
  const [weather, setWeather] = useState<Weather | null>(cachedWeather);
  const [wLoading, setWLoading] = useState(false);
  const [briefing, setBriefing] = useState('');
  const [bLoading, setBLoading] = useState(false);
  const [story, setStory] = useState('');
  const [sLoading, setSLoading] = useState(false);
  const [sound, setSound] = useState<SleepSound>('rain');
  const [timer, setTimer] = useState(30);
  const [volume, setVolume] = useState(0.5);
  const [soundOn, setSoundOn] = useState(isPlayingSleepSound());
  const part = partOfDay();

  // No online mode, no network, no spinner: the cached reading stands, labelled with its age.
  const refreshWeather = async () => {
    if (!onlineFeaturesAllowed()) return;
    setWLoading(true);
    try {
      setWeather(await getWeather());
    } finally {
      setWLoading(false);
    }
  };
  useEffect(() => {
    const c = cachedWeather();
    const stale = !c || Date.now() - new Date(c.fetchedAt).getTime() > 3 * 3600_000;
    if (stale && onlineFeaturesAllowed()) void refreshWeather();
    // Runs once on mount on purpose: this is the only unrequested weather check in the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const todays = () => {
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return p.tasks.filter((t) => !t.completed && (!t.dueDate || t.dueDate === iso)).slice(0, 6);
  };

  const playBriefing = async () => {
    setBLoading(true);
    const t = todays();
    const fallback = offlineBriefing({ personaName: p.personaName, nick: p.nick, weather, tasks: t, herLine: p.herLine });
    let text = fallback;
    if (onlineFeaturesAllowed()) {
      try {
        const r = await p.requestActivity({
          type: 'briefing',
          context: { weather: weather ? `${weather.temp}°${weather.unit}, ${weather.text}, high ${weather.high}°, low ${weather.low}°` : 'unknown', tasks: t.map((x) => `${x.title}${x.dueTime ? ' at ' + x.dueTime : ''}`), herMood: p.herLine, partOfDay: part },
        });
        text = r.body || fallback;
      } catch {
        text = fallback;
      }
    }
    setBriefing(text);
    setBLoading(false);
    p.onSpeak(text, 'herday-briefing');
    p.onEarn('activity');
  };

  const bedtimeStory = async () => {
    setSLoading(true);
    let text = BED_STORIES[new Date().getDate() % BED_STORIES.length];
    if (onlineFeaturesAllowed()) {
      try {
        const r = await p.requestActivity({ type: 'story', topic: 'a slow, soothing bedtime story to fall asleep to, calm imagery, second person, about 250 words' });
        text = r.body || text;
      } catch {
        // offline story
      }
    }
    setStory(text);
    setSLoading(false);
    if (!isPlayingSleepSound()) {
      await playSleepSound(sound, volume * 0.6, timer);
      setSoundOn(true);
    }
    p.onSpeak(text, 'herday-story');
    p.onEarn('story');
  };

  const toggleSound = async () => {
    if (soundOn) {
      stopSleepSound();
      setSoundOn(false);
    } else {
      await playSleepSound(sound, volume, timer);
      setSoundOn(true);
      if (timer) setTimeout(() => setSoundOn(isPlayingSleepSound()), timer * 60_000 + 1500);
    }
  };

  const field = 'min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs';

  if (p.part === 'bedtime') {
    return (
    <section className={card} aria-labelledby="bedtime-h">
      <h3 id="bedtime-h" className="sr-only">Bedtime</h3>
      <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/30 p-3">
        <p className="text-sm font-semibold flex items-center gap-1.5"><MoonStar className="w-4 h-4 text-indigo-500" /> Bedtime</p>
        <div className="flex flex-wrap gap-2 mt-2" role="radiogroup" aria-label="Sleep sound">
          {SOUNDS.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={sound === s.id} onClick={() => setSound(s.id)} className={`min-h-[34px] px-3 rounded-full text-xs border ${sound === s.id ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-indigo-200 dark:border-indigo-800'}`}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-2 text-xs">
          <label className="flex items-center gap-1.5">
            Timer
            <select value={timer} onChange={(e) => setTimer(Number(e.target.value))} className={field}>
              {[15, 30, 45, 60, 90, 0].map((m) => <option key={m} value={m}>{m ? `${m} min` : 'All night'}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 flex-1 min-w-0 basis-full sm:basis-0">
            Volume
            <input type="range" min={0.1} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="flex-1 min-w-0 w-full accent-indigo-500" />
          </label>
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" onClick={toggleSound} className="min-h-[38px] px-3 rounded-full border border-indigo-300 dark:border-indigo-700 text-xs">
            {soundOn ? 'Stop sounds' : 'Play sleep sounds'}
          </button>
          <button type="button" onClick={() => (p.playingId === 'herday-story' ? p.onStopSpeech() : bedtimeStory())} disabled={sLoading} className="min-h-[38px] px-3 rounded-full bg-indigo-500 text-white text-xs inline-flex items-center gap-1.5">
            {sLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {p.playingId === 'herday-story' ? 'Stop story' : 'Tell me a bedtime story'}
          </button>
        </div>
        {story && <p className="text-sm mt-3 leading-relaxed text-slate-700 dark:text-slate-200">{story}</p>}
      </div>
    </section>
    );
  }

  return (
    <section className={card} aria-labelledby="herday-h">
      <h3 id="herday-h" className="font-display font-semibold flex items-center gap-2 mb-3">
        <CloudSun className="w-5 h-5 text-amber-500" /> Her day with you
      </h3>

      {/* Morning */}
      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold flex items-center gap-1.5"><Sunrise className="w-4 h-4 text-amber-600" /> Morning briefing</p>
          <button
            type="button"
            onClick={refreshWeather}
            disabled={wLoading || !onlineFeaturesAllowed()}
            title={onlineFeaturesAllowed() ? 'Refresh the weather' : 'Online mode is off, so the last saved reading is shown'}
            className="sofey-btn-secondary min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-70"
          >
            {wLoading && <Loader2 className="w-3 h-3 animate-spin" />}
            {weather ? `${weather.temp}°${weather.unit} · ${weather.text}` : 'Get weather'}
          </button>
        </div>
        {weather && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{weatherAgeLabel(weather)}</p>}
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">Weather, your plan for today and a little love, read in her voice.</p>
        {briefing && <p className="text-sm mt-2">{briefing}</p>}
        <button type="button" onClick={() => (p.playingId === 'herday-briefing' ? p.onStopSpeech() : playBriefing())} disabled={bLoading} className="sofey-btn-secondary mt-2 min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5">
          {bLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : p.playingId === 'herday-briefing' ? <Square className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          {p.playingId === 'herday-briefing' ? 'Stop' : 'Play my briefing'}
        </button>
      </div>

      {/* Daytime + evening + nudges */}
      <div className="space-y-2 mt-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-semibold min-w-0 flex-1">
              <input type="checkbox" className="accent-amber-500 w-4 h-4 shrink-0" checked={p.rhythm.lunch} onChange={(e) => p.onRhythmChange({ lunch: e.target.checked })} />
              <UtensilsCrossed className="w-4 h-4 text-amber-600 shrink-0" /> <span>Lunch check-in</span>
            </label>
            <input type="time" aria-label="Lunch check-in time" value={p.rhythm.lunchTime} onChange={(e) => p.onRhythmChange({ lunchTime: e.target.value })} className={`${field} w-[7rem] shrink-0`} />
          </div>
          <p className="mt-1 ml-6 text-xs text-slate-500 dark:text-slate-400">A daily check-in notification at this time.</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-semibold min-w-0 flex-1">
              <input type="checkbox" className="accent-amber-500 w-4 h-4 shrink-0" checked={p.rhythm.evening} onChange={(e) => p.onRhythmChange({ evening: e.target.checked })} />
              <Sunset className="w-4 h-4 text-amber-600 shrink-0" /> <span>Evening chat</span>
            </label>
            <input type="time" aria-label="Evening chat time" value={p.rhythm.eveningTime} onChange={(e) => p.onRhythmChange({ eveningTime: e.target.value })} className={`${field} w-[7rem] shrink-0`} />
          </div>
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={() => p.onChatActivity('recap', 'Ask me how my day went, then help me unwind.')} className="min-h-[36px] px-4 rounded-lg bg-amber-500 text-[#2a1707] text-xs font-semibold whitespace-nowrap">
              Talk now
            </button>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <label className="flex items-start gap-2 text-sm font-semibold">
            <input type="checkbox" className="accent-amber-500 w-4 h-4 mt-0.5 shrink-0" checked={!!p.rhythm.nudges} onChange={(e) => p.onRhythmChange({ nudges: e.target.checked })} />
            <span className="min-w-0">
              Gentle caring nudges
              <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">Reminders for water, movement and breaks.</span>
            </span>
          </label>
        </div>
      </div>
    </section>
  );
};
