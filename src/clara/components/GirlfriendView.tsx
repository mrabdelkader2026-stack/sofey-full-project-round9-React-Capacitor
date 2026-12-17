// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  BookHeart,
  Check,
  Heart,
  Laugh,
  Loader2,
  MessageCircleHeart,
  Moon,
  Phone,
  Settings2,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { authFetch } from '../lib/backend';
import { isNetworkError, markBackendUnreachable, useOnlineState } from '../lib/connectivity';
import { ConversationMemory } from '../lib/memory';
import { offlineJoke, offlineSweet } from '../lib/offlineCompanion';
import { MemoryCard } from './MemoryCard';
import { HerVoicePicker } from './HerVoicePicker';
import { DialectCard } from './DialectCard';
import { callName } from '../lib/partner';
import {
  NotificationPermission,
  getNotificationPermission,
  reminderDate,
  requestNotificationPermission,
} from '../lib/reminders';
import {
  AssistantMode,
  CompanionProfile,
  LearnedPreference,
  PartnerSettings,
  TaskItem,
} from '../types';
import { AvatarPortrait } from './AvatarPortrait';
import { AudiobookPlayer } from './AudiobookPlayer';
import { LivePortrait } from './LivePortrait';
import { LooksCard } from './LooksCard';
import { react as reactFace } from '../lib/looks';
import { BondCard } from './BondCard';
import { NudgesCard } from './NudgesCard';
import { HerDayCard } from './HerDayCard';
import { ActivitiesCard } from './ActivitiesCard';
import { StoryTimeline } from './StoryTimeline';
import { OfflineBrainCard } from './OfflineBrainCard';
import { HandsFreeCard } from './HandsFreeCard';
import { BondState, herMoodToday } from '../lib/bond';
import { Nudge } from '../lib/nudges';
import { RhythmSettings } from '../lib/rhythm';
import { StoryEntry } from '../lib/story';
import { HandsFreeState } from '../lib/handsFree';

interface GirlfriendViewProps {
  profile: CompanionProfile;
  avatarSrc: string | null;
  mode: AssistantMode;
  onModeChange: (mode: AssistantMode) => void;
  partner: PartnerSettings;
  onPartnerChange: (patch: Partial<PartnerSettings>) => void;
  tasks: TaskItem[];
  onAddReminder: (title: string, dueDate: string, dueTime: string) => void;
  onCompleteTask: (id: string) => void;
  onSpeak: (text: string, id: string) => void;
  onStopSpeech: () => void;
  playingId: string | null;
  mood: string;
  preferences: LearnedPreference[];
  onOpenChat: () => void;
  onStartCall: () => void;
  online: boolean;
  memory: ConversationMemory;
  memoryBusy: boolean;
  onMemoryChange: (patch: Partial<ConversationMemory>) => void;
  onForgetMemory: () => void;
  onRefreshMemory: () => void;
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  bond: BondState;
  onBondChange: (b: BondState) => void;
  onEarn: (kind: 'chat' | 'call' | 'game' | 'story' | 'activity' | 'moment') => void;
  rhythm: RhythmSettings;
  onRhythmChange: (patch: Partial<RhythmSettings>) => void;
  nudges: Nudge[];
  onNudgeAction: (n: Nudge) => void;
  onNudgeDismiss: (id: string) => void;
  onChatActivity: (activity: string, starter: string) => void;
  onStoryChanged: (entries: StoryEntry[]) => void;
  handsFreeState: HandsFreeState;
  onHandsFreeToggle: () => void;
  onCarMode: () => void;
  lockScreen: boolean;
  onLockScreenToggle: (v: boolean) => void;
  native: boolean;
  part?: 'all' | 'persona' | 'tasks' | 'settings-memory' | 'settings-extras' | 'settings-ai';
  slotTop?: React.ReactNode;
  slotAfterLooks?: React.ReactNode;
  slotAfterVoice?: React.ReactNode;
  slotBottom?: React.ReactNode;
}

const JOKE_STYLES = [
  { id: 'any', label: 'Surprise me' },
  { id: 'cute', label: 'Cute' },
  { id: 'dad', label: 'Dad joke' },
  { id: 'pun', label: 'Puns' },
  { id: 'nerdy', label: 'Nerdy' },
  { id: 'knock', label: 'Knock-knock' },
];

const OCCASIONS = [
  { id: 'goodmorning', label: 'Good morning', Icon: Sun },
  { id: 'goodnight', label: 'Goodnight', Icon: Moon },
  { id: 'missyou', label: 'Thinking of you', Icon: Heart },
  { id: 'proud', label: 'Proud of you', Icon: Check },
  { id: 'pickmeup', label: 'Rough day', Icon: MessageCircleHeart },
];

function todayIso(offsetMinutes = 0): { date: string; time: string } {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Still awake';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

const card =
  'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const chip = (active: boolean) =>
  `min-h-[36px] px-3 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${
    active
      ? 'bg-rose-500 border-rose-500 text-white'
      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-300'
  }`;

export const GirlfriendView: React.FC<GirlfriendViewProps> = ({
  profile,
  avatarSrc,
  mode,
  onModeChange,
  partner,
  onPartnerChange,
  tasks,
  onAddReminder,
  onCompleteTask,
  onSpeak,
  onStopSpeech,
  playingId,
  mood,
  preferences,
  onOpenChat,
  onStartCall,
  online,
  memory,
  memoryBusy,
  onMemoryChange,
  onForgetMemory,
  onRefreshMemory,
  onUpdateProfile,
  bond,
  onBondChange,
  onEarn,
  rhythm,
  onRhythmChange,
  nudges,
  onNudgeAction,
  onNudgeDismiss,
  onChatActivity,
  onStoryChanged,
  handsFreeState,
  onHandsFreeToggle,
  onCarMode,
  lockScreen,
  onLockScreenToggle,
  native,
  part = 'all',
  slotTop,
  slotAfterLooks,
  slotAfterVoice,
  slotBottom,
}) => {
  const onlineState = useOnlineState();
  const herMood = herMoodToday();
  const speaking = !!playingId;
  const active = mode === 'girlfriend';
  const name = callName(partner, new Date().getDate());

  const [jokeStyle, setJokeStyle] = useState('any');
  const [joke, setJoke] = useState<{ title: string; body: string } | null>(null);
  const [jokeLoading, setJokeLoading] = useState(false);
  const [autoRead, setAutoRead] = useState(true);

  const [sweet, setSweet] = useState<{ title: string; body: string } | null>(null);
  const [sweetLoading, setSweetLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const initial = todayIso(60);
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(initial.date);
  const [remTime, setRemTime] = useState(initial.time);
  const [permission, setPermission] = useState<NotificationPermission>('prompt');
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    getNotificationPermission().then(setPermission).catch(() => setPermission('unsupported'));
  }, []);

  const upcoming = useMemo(
    () =>
      tasks
        .filter((t) => !t.completed && (t.isReminder || t.dueTime))
        .map((t) => ({ t, at: reminderDate(t) }))
        .filter((x) => x.at && x.at.getTime() > Date.now() - 3600_000)
        .sort((a, b) => a.at!.getTime() - b.at!.getTime())
        .slice(0, 5),
    [tasks]
  );

  const activity = async (body: Record<string, unknown>) => {
    const res = await authFetch('/api/assistant/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preferences,
        mood,
        personaName: profile.name,
        mode: active ? 'girlfriend' : mode,
        partner,
        ...body,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data as { title: string; body: string; question?: string; options?: string[]; answer?: string; explanation?: string };
  };

  const tellJoke = async () => {
    reactFace('thinking', 6000);
    setJokeLoading(true);
    setError(null);
    try {
      const data = online ? await activity({ type: 'joke', jokeStyle }) : { title: 'Joke', body: offlineJoke(jokeStyle) };
      setJoke(data);
      reactFace('joyful', 10000);
      if (autoRead) onSpeak(data.body, 'gf-joke');
    } catch (err) {
      if (isNetworkError(err)) {
        markBackendUnreachable();
        const body = offlineJoke(jokeStyle);
        setJoke({ title: 'Joke', body });
        reactFace('joyful', 10000);
        if (autoRead) onSpeak(body, 'gf-joke');
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not get a joke.');
    } finally {
      setJokeLoading(false);
    }
  };

  const sendSweet = async (occasion: string) => {
    setSweetLoading(occasion);
    setError(null);
    try {
      const data = online
        ? await activity({ type: 'sweet', occasion })
        : { title: 'For you', body: offlineSweet(occasion, partner) };
      setSweet(data);
      reactFace('affectionate', 10000);
      if (autoRead) onSpeak(data.body, 'gf-sweet');
    } catch (err) {
      if (isNetworkError(err)) {
        markBackendUnreachable();
        const body = offlineSweet(occasion, partner);
        setSweet({ title: 'For you', body });
        reactFace('affectionate', 10000);
        if (autoRead) onSpeak(body, 'gf-sweet');
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not write a message.');
    } finally {
      setSweetLoading(null);
    }
  };

  const enableNotifications = async () => {
    setPermission(await requestNotificationPermission());
  };

  const addReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    if (permission === 'prompt') await enableNotifications();
    onAddReminder(remTitle.trim(), remDate, remTime);
    setRemTitle('');
  };

  const quickReminder = (title: string, minutes: number) => {
    const t = todayIso(minutes);
    onAddReminder(title, t.date, t.time);
    if (permission === 'prompt') void enableNotifications();
  };

  const SpeakButton = ({ text, id }: { text: string; id: string }) => (
    <button
      type="button"
      onClick={() => (playingId === id ? onStopSpeech() : onSpeak(text, id))}
      className="min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1.5"
    >
      {playingId === id ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
      {playingId === id ? 'Stop' : 'Hear it'}
    </button>
  );

  const b_hero = (
<>
        {/* Hero */}
        <section className={`${card} bg-gradient-to-br from-rose-50 to-white dark:from-rose-950/30 dark:to-slate-900`}>
          <div className="flex items-center gap-4">
            <div className="w-20 shrink-0 lg:hidden">
              <LivePortrait src={avatarSrc} name={profile.name} speaking={speaking} mood={herMood.mood} size="sm" />
            </div>
            <div className="hidden lg:block">
              <AvatarPortrait src={avatarSrc} name={profile.name} sizeClass="w-16 h-16" roundedClass="rounded-2xl" still />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-wide text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-2 flex-wrap">
                {active ? 'Girlfriend mode on' : 'Girlfriend mode off'}
                <span
                  className={`normal-case tracking-normal font-medium px-2 py-0.5 rounded-full text-[11px] ${
                    onlineState === 'ready'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : onlineState === 'no-internet'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  }`}
                >
                  {onlineState === 'ready'
                    ? 'Online'
                    : onlineState === 'no-internet'
                      ? 'No internet'
                      : onlineState === 'no-key'
                        ? 'Add a key'
                        : 'On this phone'}
                </span>
              </p>
              <h2 className="font-display text-xl font-bold leading-tight">
                {greeting()}
                {name ? `, ${name}` : ''}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {active
                  ? `I'm here. Want a story, a joke, or should I remind you of something?`
                  : `Turn on girlfriend mode and ${profile.name} becomes your affectionate companion in chat and calls.`}
              </p>
              {active && (
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Girlfriend mode changes how she talks in chat and calls: affectionate and playful, morning and
                  night check-ins, and she remembers your moments together.
                  {partner.flirty ? ' Flirty mode adds bolder teasing - suggestive, never explicit.' : ''}
                  {' '}Everything stays on this phone unless the online fallback is on.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <button
              type="button"
              onClick={() => onModeChange(active ? 'adaptive' : 'girlfriend')}
              aria-pressed={active}
              className={`min-h-[44px] px-4 rounded-xl text-sm font-medium inline-flex items-center gap-2 ${
                active
                  ? 'sofey-selected bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-100'
                  : 'bg-white dark:bg-slate-800 border border-rose-300 text-rose-600'
              }`}
            >
              <Heart className={`w-4 h-4 ${active ? 'fill-current' : ''}`} />
              {active ? 'On' : 'Turn on girlfriend mode'}
            </button>
            <button
              type="button"
              onClick={onOpenChat}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm inline-flex items-center gap-2"
            >
              <MessageCircleHeart className="w-4 h-4" /> Talk to me
            </button>
            <button
              type="button"
              onClick={onStartCall}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm inline-flex items-center gap-2"
            >
              <Phone className="w-4 h-4" /> Call me
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              aria-expanded={showSettings}
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm inline-flex items-center gap-2"
            >
              <Settings2 className="w-4 h-4" /> Personalize
            </button>
          </div>

          {showSettings && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="block">
                <span className="text-xs text-slate-500">What should she call you?</span>
                <input
                  value={partner.userNickname}
                  maxLength={40}
                  onChange={(e) => onPartnerChange({ userNickname: e.target.value })}
                  placeholder="Your name or nickname"
                  className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-500">Affection: {partner.affection}/10</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={partner.affection}
                  onChange={(e) => onPartnerChange({ affection: Number(e.target.value) })}
                  className="mt-3 w-full accent-rose-500"
                />
              </label>
              <label className="flex items-center gap-2 sm:col-span-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2">
                <input
                  type="checkbox"
                  checked={!!partner.flirty}
                  onChange={(e) => onPartnerChange({ flirty: e.target.checked })}
                  className="w-4 h-4 accent-rose-500"
                />
                <span className="text-sm">
                  <span className="font-semibold">Flirty mode</span>
                  <span className="block text-xs text-slate-500">She gets more romantic, teasing and intimate in chat and calls.</span>
                </span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={partner.petNames}
                  onChange={(e) => onPartnerChange({ petNames: e.target.checked })}
                  className="accent-rose-500 w-4 h-4"
                />
                Use pet names (babe, love...)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={partner.sweetReminders}
                  onChange={(e) => onPartnerChange({ sweetReminders: e.target.checked })}
                  className="accent-rose-500 w-4 h-4"
                />
                Sweet wording on reminders
              </label>
              <label className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={partner.dailyCheckIns}
                  onChange={(e) => onPartnerChange({ dailyCheckIns: e.target.checked })}
                  className="accent-rose-500 w-4 h-4"
                />
                Daily good-morning and goodnight notifications
              </label>
              {partner.dailyCheckIns && (
                <>
                  <label className="block">
                    <span className="text-xs text-slate-500">Morning</span>
                    <input
                      type="time"
                      value={partner.morningTime}
                      onChange={(e) => onPartnerChange({ morningTime: e.target.value })}
                      className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-slate-500">Night</span>
                    <input
                      type="time"
                      value={partner.nightTime}
                      onChange={(e) => onPartnerChange({ nightTime: e.target.value })}
                      className="mt-1 w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </label>
                </>
              )}
              <p className="text-xs text-slate-500 sm:col-span-2">
                {profile.name} is an AI companion. She keeps things sweet and respectful, and will always
                encourage your real-life friends, family and wellbeing.
              </p>
            </div>
          )}
        </section>
</>
  );
  const b_nudges = (
<>
        <NudgesCard nudges={nudges} onAction={onNudgeAction} onDismiss={onNudgeDismiss} />
</>
  );
  const b_herday = (
<>
        <HerDayCard
          personaName={profile.name}
          nick={partner.userNickname}
          tasks={tasks}
          online={online}
          herLine={herMood.line}
          rhythm={rhythm}
          onRhythmChange={onRhythmChange}
          requestActivity={activity}
          onSpeak={onSpeak}
          onStopSpeech={onStopSpeech}
          playingId={playingId}
          onChatActivity={onChatActivity}
          onEarn={onEarn}
        />
</>
  );
  const b_bedtime = (
<>
        <HerDayCard
          part="bedtime"
          personaName={profile.name}
          nick={partner.userNickname}
          tasks={tasks}
          online={online}
          herLine={herMood.line}
          rhythm={rhythm}
          onRhythmChange={onRhythmChange}
          requestActivity={activity}
          onSpeak={onSpeak}
          onStopSpeech={onStopSpeech}
          playingId={playingId}
          onChatActivity={onChatActivity}
          onEarn={onEarn}
        />
</>
  );
  const b_activities = (
<>
        <ActivitiesCard online={online} requestActivity={activity} onSpeak={onSpeak} onChatActivity={onChatActivity} onEarn={onEarn} />
</>
  );
  const b_voicepicker = (
<>
        <HerVoicePicker
          profile={profile}
          nickname={partner.userNickname}
          online={online}
          onUpdateProfile={onUpdateProfile}
          onBeforePreview={onStopSpeech}
        />
</>
  );
  const b_audio = (
<>
        {/* Audiobooks */}
        <section className={card}>
          <div className="flex items-center gap-2 mb-4">
            <BookHeart className="w-5 h-5 text-rose-500" />
            <h3 className="font-display font-semibold">Read to me</h3>
          </div>
          <AudiobookPlayer
            voiceName={profile.voiceName}
            tone={profile.voiceTone}
            personaName={profile.name}
            girlfriend={active}
            online={online}
            onBeforePlay={onStopSpeech}
          />
        </section>
</>
  );
  const b_story = (
<>
        <StoryTimeline personaName={profile.name} onChanged={onStoryChanged} onEarn={() => onEarn('moment')} />
</>
  );
  const b_memory = (
<>
        <MemoryCard
          personaName={profile.name}
          memory={memory}
          busy={memoryBusy}
          online={online}
          onChange={onMemoryChange}
          onForget={onForgetMemory}
          onRefresh={onRefreshMemory}
        />
</>
  );
  const b_portrait = (
<>
        <section className={card} aria-label={`${profile.name} portrait`}>
          <LivePortrait src={avatarSrc} name={profile.name} speaking={speaking} mood={herMood.mood} editable />
        </section>
</>
  );
  const b_looks = (
<>
        <LooksCard personaName={profile.name} photoSrc={avatarSrc} onRename={(name) => onUpdateProfile({ name })} />
</>
  );
  const b_bond = (
<>
        <BondCard personaName={profile.name} bond={bond} onChange={onBondChange} onSpeak={onSpeak} />
</>
  );
  const b_handsfree = (
<>
        <HandsFreeCard
          personaName={profile.name}
          state={handsFreeState}
          onToggle={onHandsFreeToggle}
          onCarMode={onCarMode}
          lockScreen={lockScreen}
          onLockScreenToggle={onLockScreenToggle}
          native={native}
        />
</>
  );
  const b_error = (
<>
        {error && (
          <p className="text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-xl p-3">{error}</p>
        )}
</>
  );
  const b_jokes = (
<>
        {/* Jokes */}
        <section className={card}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Laugh className="w-5 h-5 text-amber-500" />
              <h3 className="font-display font-semibold">Make me laugh</h3>
            </div>
            <label className="text-xs text-slate-500 flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={autoRead}
                onChange={(e) => setAutoRead(e.target.checked)}
                className="accent-rose-500"
              />
              Read aloud
            </label>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {JOKE_STYLES.map((s) => (
              <button key={s.id} type="button" onClick={() => setJokeStyle(s.id)} className={chip(jokeStyle === s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={tellJoke}
            disabled={jokeLoading}
            className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            {jokeLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Laugh className="w-4 h-4" />}
            Tell me a joke
          </button>
          {joke && (
            <div className="mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30">
              <p className="text-sm whitespace-pre-line">{joke.body}</p>
              <div className="mt-2">
                <SpeakButton text={joke.body} id="gf-joke" />
              </div>
            </div>
          )}
        </section>
</>
  );
  const b_sweet = (
<>
        {/* Sweet messages */}
        <section className={card}>
          <div className="flex items-center gap-2 mb-3">
            <Heart className="w-5 h-5 text-rose-500" />
            <h3 className="font-display font-semibold">Sweet messages</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {OCCASIONS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => void sendSweet(id)}
                disabled={Boolean(sweetLoading)}
                className={`${chip(false)} inline-flex items-center gap-1.5`}
              >
                {sweetLoading === id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Icon className="w-3.5 h-3.5" />}
                {label}
              </button>
            ))}
          </div>
          {sweet && (
            <div className="mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30">
              <p className="text-sm whitespace-pre-line">{sweet.body}</p>
              <div className="mt-2">
                <SpeakButton text={sweet.body} id="gf-sweet" />
              </div>
            </div>
          )}
        </section>
</>
  );
  const b_reminders = (
<>
        {/* Reminders */}
        <section className={card}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-5 h-5 text-indigo-500" />
              <h3 className="font-display font-semibold">Remind me</h3>
            </div>
            {permission !== 'granted' && permission !== 'unsupported' && (
              <button
                type="button"
                onClick={enableNotifications}
                className="min-h-[32px] px-3 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs inline-flex items-center gap-1"
              >
                <Bell className="w-3.5 h-3.5" /> {permission === 'denied' ? 'Notifications blocked' : 'Allow notifications'}
              </button>
            )}
          </div>
          <form onSubmit={addReminder} className="space-y-2">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="e.g. Call mom, take vitamins"
              aria-label="Reminder"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <input
                type="date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                aria-label="Date"
                className="min-h-[44px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm min-w-0"
              />
              <input
                type="time"
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                aria-label="Time"
                className="min-h-[44px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm min-w-0"
              />
              <button
                type="submit"
                disabled={!remTitle.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium"
              >
                Add
              </button>
            </div>
          </form>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => quickReminder('Drink a glass of water', 60)} className={chip(false)}>
              Water in 1h
            </button>
            <button type="button" onClick={() => quickReminder('Take a stretch break', 30)} className={chip(false)}>
              Stretch in 30m
            </button>
            <button type="button" onClick={() => quickReminder('Time to get ready for bed', 120)} className={chip(false)}>
              Bedtime in 2h
            </button>
          </div>
          <ul className="mt-4 space-y-2">
            {upcoming.length === 0 && <li className="text-sm text-slate-500">No upcoming reminders.</li>}
            {upcoming.map(({ t, at }) => (
              <li key={t.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <button
                  type="button"
                  aria-label={`Mark ${t.title} done`}
                  onClick={() => onCompleteTask(t.id)}
                  className="w-6 h-6 rounded-full border-2 border-indigo-400 shrink-0 grid place-items-center hover:bg-indigo-100"
                >
                  <Check className="w-3 h-3 text-indigo-500 opacity-0 hover:opacity-100" />
                </button>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm truncate">{t.title}</span>
                  <span className="block text-xs text-slate-500">
                    {at!.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-400 mt-3">
            Reminders you set in chat or calls appear here too, and notify you even when the app is closed.
          </p>
        </section>
</>
  );
  const b_brain = (
<>
        <OfflineBrainCard personaName={profile.name} online={online} />
</>
  );

  if (part === 'persona') {
    return (
      <div className="max-w-2xl mx-auto space-y-6 min-w-0">
        {slotTop}
        {b_hero}
        {b_portrait}
        {b_looks}
        {slotAfterLooks}
        {b_voicepicker}
        {slotAfterVoice}
        <DialectCard />
        {b_bond}
        {b_story}
        {slotBottom}
      </div>
    );
  }
  if (part === 'tasks') {
    return (
      <div className="max-w-2xl mx-auto space-y-6 min-w-0">
        {b_error}
        {b_herday}
        {b_audio}
        {b_bedtime}
        {b_activities}
        {b_nudges}
        {b_reminders}
      </div>
    );
  }
  if (part === 'settings-memory') return <>{b_memory}</>;
  if (part === 'settings-extras') {
    return (
      <div className="space-y-6 min-w-0">
        {b_handsfree}
        {b_jokes}
        {b_sweet}
      </div>
    );
  }
  if (part === 'settings-ai') return <>{b_brain}</>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 space-y-6 min-w-0">
        {b_hero}{b_nudges}{b_herday}{b_bedtime}{b_activities}{b_voicepicker}{b_audio}{b_story}{b_memory}
      </div>
      <div className="lg:col-span-5 space-y-6 min-w-0">
        {b_portrait}{b_looks}{b_bond}{b_handsfree}{b_error}{b_jokes}{b_sweet}{b_reminders}{b_brain}
      </div>
    </div>
  );
};
