// @ts-nocheck -- ported verbatim from the original Clara app
import { authFetch } from './lib/backend';
import { StatusDot } from './components/primitives';
import { exportBackup } from './lib/backup';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Calendar,
  CheckSquare,
  Cpu,
  Heart,
  Home,
  MessageSquare,
  Moon,
  Phone,
  Plug,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { User } from './lib/cloudAuth';
import {
  AVATAR_OPTIONS,
  DEFAULT_PROFILE,
  INITIAL_DEVICES,
  INITIAL_NOTES,
  INITIAL_PREFERENCES,
  INITIAL_TASKS,
  VOICE_OPTIONS,
} from './data/defaults';
import {
  ActivityEntry,
  ActivityResult,
  ActivityType,
  AppTab,
  AssistantMode,
  ChatMessage,
  CompanionProfile,
  FitnessGoals,
  GoogleCalendarEvent,
  GoogleContact,
  ItemCategory,
  LearnedPreference,
  LiveTranscriptEntry,
  MessageDraft,
  NoteItem,
  PendingCalendarAction,
  SentimentSnapshot,
  SmartDevice,
  TaskItem,
  TaskPriority,
  PartnerSettings,
} from './types';
import {
  createCalendarEvent,
  deleteCalendarEvent,
  fetchCalendarEvents,
  fetchGoogleContacts,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/cloudAuth';
import { AvatarPortrait } from './components/AvatarPortrait';
import { IntroSplash } from './components/IntroSplash';
import { HearHerNow, ToneCard, PersonasCard, MoodPackCard, BehaviorCard } from './components/PersonaExtras';
import { personaStyleLine, lengthLine, genOptions } from './lib/personaStyle';
import { PROACTIVE_EVENT, proactiveEnabled } from './lib/personaExtras';
import { expressionFor, react as reactFace, setSpeaking as setFaceSpeaking } from './lib/looks';
import { AssistantChatView } from './components/AssistantChatView';
import { SmartHomeView } from './components/SmartHomeView';
import { TasksNotesView } from './components/TasksNotesView';
import { GoogleWorkspaceView } from './components/GoogleWorkspaceView';
import { ConnectorsView } from './components/ConnectorsView';
import { AmbientMode } from './components/AmbientMode';
import { VoiceStudioCard } from './components/VoiceStudioCard';
import { setActiveVoiceMode } from './lib/modeVoices';
import { SettingsView } from './components/SettingsView';
import { SkillsView } from './components/SkillsView';
import { loadConnectorSettings } from './lib/connectors';
import { searchWeb, formatWebContext } from './lib/webSearch';
import { CompanionSettingsView } from './components/CompanionSettingsView';
import { ConfirmationDialog } from './components/ConfirmationDialog';
import { PersonaSlidersCard } from './components/PersonaSlidersCard';
import { LivePhoneCallModal } from './components/LivePhoneCallModal';
import { OfflineVoiceCall } from './components/OfflineVoiceCall';
import { isDirectMode } from './lib/backend';
import { providerKey } from './lib/aiProvider';
import { GirlfriendView } from './components/GirlfriendView';
import { CarMode } from './components/CarMode';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BondState, XP, addUsageMinute, bondPrompt, herMoodToday, loadBond, registerVisit, saveBond, usageToday } from './lib/bond';
import { RhythmSettings, loadRhythm, saveRhythm, syncRhythm } from './lib/rhythm';
import { StoryEntry, syncAnniversaries } from './lib/story';
import { Nudge, computeNudges } from './lib/nudges';
import { HandsFreeState, startHandsFree, stopHandsFree } from './lib/handsFree';
import { autoLoadBrain, BRAIN_MODELS, brainModelId, brainReady, brainReply, hasLocalModelInstalled, stripThinking } from './lib/offlineBrain';
import { ENGINE_ROUTING_EVENT, activeEngine, enginePillLabel, loadEngineRouting, setEngineRouting } from './lib/engineRouting';
import { EngineSheet } from './components/EngineSheet';
import { PersonaHubView } from './components/PersonaHubView';
import { PersonaStudioView } from './components/PersonaStudioView';
import { MemoryView } from './components/MemoryView';
import { DIALECT_EVENT, dialectPromptLine, dialectSpeechLanguage, loadDialect } from './lib/dialect';
import {
  PREF_KEYS,
  PREFS_CHANGED_EVENT,
  deletePref,
  learnPrefsFromText,
  prefsPrompt,
  seedDefaultPrefs,
  setPref,
} from './lib/prefs';
import { TASKS, detectTask, runTask } from './lib/offlineTasks';
import { CHANNEL_ID } from './lib/reminders';
import { loadPartnerSettings, savePartnerSettings } from './lib/partner';
import { syncDailyCheckIns, syncReminderNotifications } from './lib/reminders';
import { canUseOnline, isOnlineFallbackEnabled, markBudgetUsedUp, noteOnlineUse, ONLINE_FALLBACK_EVENT } from './lib/onlineBudget';
import { buildChatPayload, describeChatPayload } from './lib/chatPayload';
import { isContextSharingEnabled, recordOnlineRequest } from './lib/onlinePayload';
import { localActivity, localActivitySupported, noModelMessage } from './lib/offlineActivity';
import { isNetworkError, isOnline, markBackendReachable, markBackendUnreachable, onlineFeaturesAllowed, useOnline } from './lib/connectivity';
import { AMBIENT_IDLE_MS, ambientEnabled } from './lib/ambientPref';
import { speakOnDevice, stopDeviceSpeech } from './lib/deviceSpeech';
import { PlaybackHold } from './lib/playbackHold';
import { restorableCallSession } from './lib/callSession';
import { playLoud } from './lib/audioOut';
import { cleanForSpeech, createSentenceStream, splitForTts } from './lib/speechText';
import { offlineJoke, offlineReply, offlineSweet } from './lib/offlineCompanion';
import {
  ConversationMemory,
  MEMORY_BATCH,
  condenseMemory,
  deleteServerMemory,
  loadMemory,
  loadOfflineQueue,
  learnExplicitFactsOffline,
  memoryPrompt,
  memoryPromptForTurn,
  pullServerMemory,
  pushServerMemory,
  saveMemory,
  saveOfflineQueue,
  unprocessed,
} from './lib/memory';

const STORAGE_KEYS = {
  profile: 'clara_profile_v1',
  devices: 'clara_devices_v1',
  tasks: 'clara_tasks_v1',
  notes: 'clara_notes_v1',
  preferences: 'clara_prefs_v1',
  messages: 'clara_messages_v1',
  activity: 'clara_activity_v1',
  darkMode: 'clara_dark_v1',
};

// Sofey's primary conversation engine is local-first. Online integrations remain opt-in.
const OFFLINE_FIRST_CHAT = true;

const DEFAULT_GOALS: FitnessGoals = {
  dailySteps: 8000,
  dailyActiveMinutes: 45,
  dailyCalories: 450,
};

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...(typeof fallback === 'object' && !Array.isArray(fallback) ? fallback : {}), ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

function readStoredList<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** How long the on-device model gets before the app says something is wrong.
 *  A 0.5B model answers in a few seconds; a 2B one on a slow phone can take half a
 *  minute, so the hint comes early and the ceiling is generous. */
const BRAIN_FIRST_TOKEN_MS = 4000;
/** No single chat reply may run past this, however slowly the phone writes. */
const CHAT_DEADLINE_MS = 20000;
const BRAIN_CEILING_MS = 180000;

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('assistant');
  // Stage 8: ambient screensaver (full-screen avatar, clock, gestures).
  const [ambientOpen, setAmbientOpen] = useState(() => ambientEnabled()); // stage 9: the living-avatar home, switchable in Settings
  const [dailySection, setDailySection] = useState<'tasks' | 'reminders' | 'notes' | 'fitness'>('tasks');
  const [mode, setMode] = useState<AssistantMode>(() => {
    const saved = localStorage.getItem('clara_mode_v1');
    return saved === 'assistant' || saved === 'companion' ? saved : 'girlfriend';
  });
  useEffect(() => {
    setActiveVoiceMode(mode);
  }, [mode]);
  const [partner, setPartner] = useState<PartnerSettings>(() => loadPartnerSettings());
  const online = useOnline();
  const [onlineFallbackEnabled, setOnlineFallbackEnabled] = useState(() => isOnlineFallbackEnabled());
  useEffect(() => {
    const refresh = () => setOnlineFallbackEnabled(isOnlineFallbackEnabled());
    window.addEventListener(ONLINE_FALLBACK_EVENT, refresh);
    return () => window.removeEventListener(ONLINE_FALLBACK_EVENT, refresh);
  }, []);
  // P4.21: engine routing (auto / on-device / online), persisted per device.
  const [engineRouting, setEngineRoutingState] = useState(() => loadEngineRouting());
  useEffect(() => {
    const refresh = () => setEngineRoutingState(loadEngineRouting());
    window.addEventListener(ENGINE_ROUTING_EVENT, refresh);
    return () => window.removeEventListener(ENGINE_ROUTING_EVENT, refresh);
  }, []);
  const [engineOpen, setEngineOpen] = useState(false);
  // P5.25: dialect (Warm Arabic / Natural Mix / Clear English), persisted per device.
  const [dialect, setDialect] = useState(() => loadDialect());
  useEffect(() => {
    const refresh = () => setDialect(loadDialect());
    window.addEventListener(DIALECT_EVENT, refresh);
    return () => window.removeEventListener(DIALECT_EVENT, refresh);
  }, []);
  const [memory, setMemory] = useState<ConversationMemory>(() => loadMemory());
  const [offlineQueue, setOfflineQueue] = useState<string[]>(() => loadOfflineQueue());
  const [memoryBusy, setMemoryBusy] = useState(false);
  const memoryBusyRef = useRef(false);
  /** True while an on-device generation is streaming. Keeps the per-token UI cheap,
   *  and stops a background job from queueing in front of a turn he is waiting for. */
  const streamingRef = useRef(false);
  const messageSaveTimerRef = useRef<number | null>(null);
  /** The background summary's generation, so a user turn can cancel it. */
  const backgroundBrainRef = useRef<AbortController | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    readStoredList(STORAGE_KEYS.darkMode, false)
  );

  const [profile, setProfile] = useState<CompanionProfile>(() =>
    (() => { const p = { ...DEFAULT_PROFILE, ...readStored(STORAGE_KEYS.profile, DEFAULT_PROFILE) }; return p.name === 'Clara' || !p.name ? { ...p, name: 'Sofey' } : p; })()
  );
  const [devices, setDevices] = useState<SmartDevice[]>(() =>
    readStoredList(STORAGE_KEYS.devices, INITIAL_DEVICES)
  );
  const [tasks, setTasks] = useState<TaskItem[]>(() =>
    readStoredList(STORAGE_KEYS.tasks, INITIAL_TASKS)
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    readStoredList(STORAGE_KEYS.notes, INITIAL_NOTES)
  );
  const [preferences, setPreferences] = useState<LearnedPreference[]>(() =>
    readStoredList(STORAGE_KEYS.preferences, INITIAL_PREFERENCES)
  );
  const [activityEntries, setActivityEntries] = useState<ActivityEntry[]>(() =>
    readStoredList(STORAGE_KEYS.activity, [])
  );
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    readStoredList(STORAGE_KEYS.messages, [
      {
        id: 'welcome-1',
        role: 'assistant',
        text: `Good to see you. Tap Voice Call anytime for a real-time phone-style conversation, or message me here to manage your smart home, tasks, physical activity, live news, and Google Calendar.`,
        timestamp: nowTimeLabel(),
      },
    ])
  );

  const [sentiment, setSentiment] = useState<SentimentSnapshot | null>(null);
  const [sending, setSending] = useState(false);
  // P2.6: "Memory updated" pill - inspect or delete the thing just learned.
  const [memoryPill, setMemoryPill] = useState<{ id: number; text: string; fact?: string; prefKey?: string } | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [activeActivity, setActiveActivity] = useState<ActivityResult | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);

  // Live Phone Call Modal
  const [callOpen, setCallOpen] = useState(false);
  // Set when the offline call hands its microphone to the online voice path because
  // the phone's own recogniser cannot hear the language he is speaking.
  const [forceOnlineCall, setForceOnlineCall] = useState(false);
  const [liveCallFailed, setLiveCallFailed] = useState(false);

  // A call that was open when the app was killed comes back so the conversation is
  // not lost. It comes back PAUSED: OfflineVoiceCall shows it and waits for Resume,
  // and nothing takes the microphone until the user taps it.
  useEffect(() => {
    if (restorableCallSession()) setCallOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Round 5: bond, daily rhythm, story, nudges, hands-free, car mode
  const [bond, setBond] = useState<BondState>(() => registerVisit(loadBond()));
  const [rhythm, setRhythm] = useState<RhythmSettings>(loadRhythm);
  const [storyEntries, setStoryEntries] = useState<StoryEntry[]>([]);
  const [dismissedNudges, setDismissedNudges] = useState<string[]>([]);
  const [lastWater, setLastWater] = useState<string | null>(() => localStorage.getItem('clara_water_v1'));
  const [usageMinutes, setUsageMinutes] = useState(usageToday);
  const [handsFree, setHandsFree] = useState<HandsFreeState>('off');
  const [carMode, setCarMode] = useState(false);
  const [lockScreen, setLockScreen] = useState(() => localStorage.getItem('clara_lockscreen_v1') === '1');
  const isNative = Capacitor.isNativePlatform();

  // Audio playback
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speechTokenRef = useRef(0);
  const playbackHoldRef = useRef<PlaybackHold | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);

  // Her face reacts to the conversation (animated looks).
  const reactedTo = useRef('');
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last) return;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (last.role === 'user') {
      reactFace(expressionFor(last.text, 'user') || 'thinking', 15000);
      return;
    }
    if (!last.text || last.text === '...' || !lastUser) return;
    const key = `${last.id}:${last.text.length}`;
    if (reactedTo.current === key) return;
    // React right away to what he said, then to her finished reply.
    if (reactedTo.current.split(':')[0] !== last.id) reactFace(expressionFor(lastUser.text, 'user') || 'thinking', 15000);
    const t = window.setTimeout(() => {
      reactedTo.current = key;
      reactFace(expressionFor(last.text, 'her') || expressionFor(lastUser.text, 'user') || 'happy', 9000);
    }, 500);
    return () => clearTimeout(t);
  }, [messages]);
  useEffect(() => setFaceSpeaking(!!playingMessageId), [playingMessageId]);
  const [testingVoice, setTestingVoice] = useState(false);

  // Google Workspace Auth & Data
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalendarEvent[]>([]);
  const [contacts, setContacts] = useState<GoogleContact[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Confirmation dialogs
  const [calendarReviewOpen, setCalendarReviewOpen] = useState(false);
  const [pendingCalendarAction, setPendingCalendarAction] =
    useState<PendingCalendarAction | null>(null);
  const [confirmingCalendar, setConfirmingCalendar] = useState(false);
  useEffect(() => {
    if (!pendingCalendarAction) setCalendarReviewOpen(false);
  }, [pendingCalendarAction]);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_KEYS.darkMode, JSON.stringify(darkMode));
  }, [darkMode]);

  // Persist local state
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
  }, [profile]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.devices, JSON.stringify(devices));
  }, [devices]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
  }, [tasks]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
  }, [notes]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.preferences, JSON.stringify(preferences));
  }, [preferences]);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activity, JSON.stringify(activityEntries));
  }, [activityEntries]);
  // Messages used to be stringified and written to localStorage on every change of
  // `messages`, which during a reply is every token: a synchronous JSON write on the
  // same thread that receives the tokens. While a reply streams it now writes at most
  // once a second, and immediately whenever the thread is not streaming.
  useEffect(() => {
    if (streamingRef.current) {
      if (messageSaveTimerRef.current !== null) return;
      messageSaveTimerRef.current = window.setTimeout(() => {
        messageSaveTimerRef.current = null;
        try {
          localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(messages.slice(-40)));
        } catch {
          // storage full: the in-memory thread is still correct
        }
      }, 1000);
      return;
    }
    if (messageSaveTimerRef.current !== null) {
      window.clearTimeout(messageSaveTimerRef.current);
      messageSaveTimerRef.current = null;
    }
    try {
      localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(messages.slice(-40)));
    } catch {
      // storage full: the in-memory thread is still correct
    }
  }, [messages]);
  useEffect(() => saveBond(bond), [bond]);
  useEffect(() => saveRhythm(rhythm), [rhythm]);

  const earn = useCallback((kind: keyof typeof XP) => {
    setBond((b) => ({ ...b, xp: b.xp + XP[kind] }));
  }, []);
  useEffect(() => {
    if (callOpen) earn('call');
  }, [callOpen, earn]);

  // Ambient screen: it opens after the welcome page and when the app sits idle,
  // unless he turned it off in Settings, a call is running, or he is chatting.
  useEffect(() => {
    if (!ambientEnabled()) return;
    let timer: number | undefined;
    const arm = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (callOpen || activeTab === 'assistant') return;
        setAmbientOpen(true);
      }, AMBIENT_IDLE_MS);
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((event) => window.addEventListener(event, arm, { passive: true }));
    arm();
    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, arm));
    };
  }, [callOpen, activeTab]);

  // Never leave the ambient screen on top of a call.
  useEffect(() => {
    if (callOpen) setAmbientOpen(false);
  }, [callOpen]);

  // Count minutes spent with her today (only while the app is visible).
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        addUsageMinute();
        setUsageMinutes(usageToday());
      }
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  // Restore the on-device AI model (if downloaded) so offline chat is smart.
  useEffect(() => {
    const t = window.setTimeout(() => void autoLoadBrain(), 2500);
    return () => clearTimeout(t);
  }, []);

  const avatarSrc = useMemo(() => {
    if (profile.avatarId === 'custom' && profile.customAvatarDataUrl) {
      return profile.customAvatarDataUrl;
    }
    return (
      AVATAR_OPTIONS.find((a) => a.id === profile.avatarId)?.src ||
      AVATAR_OPTIONS[0].src
    );
  }, [profile.avatarId, profile.customAvatarDataUrl]);

  const activitySummary = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const todayItems = activityEntries.filter((e) => e.date === today);
    return {
      todaySteps: todayItems.reduce((sum, e) => sum + (e.steps || 0), 0),
      todayMinutes: todayItems.reduce((sum, e) => sum + (e.durationMinutes || 0), 0),
      todayCalories: todayItems.reduce((sum, e) => sum + (e.calories || 0), 0),
      recentEntries: activityEntries.slice(0, 8) as unknown as Array<Record<string, unknown>>,
    };
  }, [activityEntries]);

  const loadWorkspaceData = useCallback(async (token: string) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [eventsRes, contactsRes] = await Promise.allSettled([
        fetchCalendarEvents(token),
        fetchGoogleContacts(token),
      ]);
      const errors: string[] = [];
      if (eventsRes.status === 'fulfilled') {
        setCalendarEvents(eventsRes.value);
      } else {
        errors.push(eventsRes.reason?.message || 'Unable to load Calendar events.');
      }
      if (contactsRes.status === 'fulfilled') {
        setContacts(contactsRes.value);
      } else {
        errors.push(contactsRes.reason?.message || 'Unable to load Google Contacts.');
      }
      if (errors.length > 0) {
        setWorkspaceError(errors.join(' '));
      }
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        loadWorkspaceData(token);
      },
      (existingUser) => {
        setUser(existingUser);
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, [loadWorkspaceData]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setNeedsAuth(false);
        await loadWorkspaceData(res.accessToken);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logout();
    setUser(null);
    setNeedsAuth(true);
    setCalendarEvents([]);
    setContacts([]);
  };

  const handleRefreshWorkspace = async () => {
    const token = getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    await loadWorkspaceData(token);
  };

  const stopSpeech = useCallback(() => {
    speechTokenRef.current++;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    void stopDeviceSpeech();
    setPlayingMessageId(null);
    // A paused element fires neither 'ended' nor 'error', and a stopped phone voice may never
    // settle, so the wait inside playSpeech would never end and its finally would never
    // release the hands-free hold. Release it here, where the stop actually happens.
    playbackHoldRef.current?.stop();
  }, []);

  const playSpeech = useCallback(
    async (text: string, messageId: string, isAuto = false) => {
      // Take the recogniser hold synchronously, before any audio can start. An effect keyed
      // on playingMessageId fires a commit later, which left a window where hands-free was
      // still listening while she began to speak.
      const hold = new PlaybackHold();
      hold.start();
      // Ends the previous playback's wait and releases its hold before this one takes over.
      stopSpeech();
      playbackHoldRef.current = hold;
      setPlayingMessageId(messageId);
      const token = ++speechTokenRef.current;
      const alive = () => token === speechTokenRef.current;
      const finish = () => setPlayingMessageId((cur) => (cur === messageId ? null : cur));
      try {
        const cleaned = cleanForSpeech(text);
        if (!cleaned) {
          finish();
          return;
        }
        const parts = splitForTts(cleaned, 900);
        let nextPart = 0;
        // Same Gemini voice as the phone call (profile.voiceName, e.g. Leda).
        if (online && onlineFallbackEnabled) {
          try {
            for (let i = 0; i < parts.length; i++) {
              if (!alive()) return;
              const res = await authFetch('/api/assistant/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: parts[i], voiceName: profile.voiceName, style: profile.voiceTone, dialect }),
              });
              const data = await res.json();
              // A stop that arrived while the voice was being fetched means stop: do not
              // start playing into a hands-free session that has already taken over.
              if (!alive() || hold.isStopped) return;
              if (!res.ok || !data.audioBase64) throw new Error(data.error || 'Voice request failed.');
              recordOnlineRequest({
                kind: 'voice',
                sent: [`her reply text (${parts[i].length} chars)`, 'voice name and style'],
              });
              const bin = atob(data.audioBase64);
              const bytes = new Uint8Array(bin.length);
              for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
              const url = URL.createObjectURL(new Blob([bytes], { type: data.mimeType || 'audio/wav' }));
              const audio = new Audio(url);
              audioRef.current = audio;
              try {
                await hold.wait(
                  new Promise<void>((resolve, reject) => {
                    audio.onended = () => resolve();
                    audio.onerror = () => reject(new Error('Playback error'));
                    playLoud(audio).catch(reject);
                  })
                );
              } finally {
                URL.revokeObjectURL(url);
                if (audioRef.current === audio) audioRef.current = null;
              }
              nextPart = i + 1;
            }
            if (alive()) finish();
            return;
          } catch (err) {
            // Cloud voice unreachable: fall through to the phone's own voice
            // for whatever has not been spoken yet.
            if (isNetworkError(err)) markBackendUnreachable();
            if (!alive()) return;
          }
        }
        if (nextPart < parts.length && !hold.isStopped && alive()) {
          await hold.wait(speakOnDevice(parts.slice(nextPart).join(' '), { language: dialectSpeechLanguage(dialect) }));
        }
        if (alive()) finish();
      } catch (err) {
        if (alive()) setPlayingMessageId(null);
        if (!isAuto) {
          setChatError(err instanceof Error ? err.message : 'Voice playback failed.');
        }
      } finally {
        hold.stop();
      }
    },
    [stopSpeech, online, onlineFallbackEnabled, profile.voiceName, profile.voiceTone, dialect]
  );

  const handleTestVoice = async () => {
    setTestingVoice(true);
    try {
      await playSpeech(
        `Hi, I'm ${profile.name}. You can switch voices anytime or start a live phone call whenever you want to talk.`,
        'voice-test'
      );
    } finally {
      setTestingVoice(false);
    }
  };

  const applySmartScene = useCallback((sceneName: string) => {
    const normalized = sceneName.toLowerCase();
    setDevices((prev) =>
      prev.map((d) => {
        if (normalized.includes('morning')) {
          if (d.kind === 'light') return { ...d, power: true, brightness: 80, colorTemp: 'daylight' };
          if (d.kind === 'thermostat') return { ...d, power: true, targetTemp: 70, mode: 'auto' };
          if (d.kind === 'plug') return { ...d, power: true };
          return d;
        }
        if (normalized.includes('movie')) {
          if (d.id === 'dev-living-light') return { ...d, power: true, brightness: 25, colorTemp: 'warm' };
          if (d.kind === 'light') return { ...d, power: false };
          if (d.kind === 'speaker') return { ...d, power: true, volume: 55 };
          if (d.kind === 'lock') return { ...d, locked: true };
          return d;
        }
        if (normalized.includes('focus')) {
          if (d.id === 'dev-living-light') return { ...d, power: true, brightness: 90, colorTemp: 'daylight' };
          if (d.kind === 'speaker') return { ...d, power: false };
          return d;
        }
        if (normalized.includes('goodnight') || normalized.includes('night')) {
          if (d.kind === 'light' || d.kind === 'plug' || d.kind === 'speaker') {
            return { ...d, power: false };
          }
          if (d.kind === 'thermostat') return { ...d, power: true, targetTemp: 67, mode: 'auto' };
          if (d.kind === 'lock') return { ...d, locked: true };
          return d;
        }
        return d;
      })
    );
  }, []);

  const updateDevice = useCallback((id: string, patch: Partial<SmartDevice>) => {
    setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  const addTask = useCallback((task: Omit<TaskItem, 'id' | 'createdAt' | 'completed'>) => {
    setTasks((prev) => [
      {
        ...task,
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        completed: false,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  }, []);

  useEffect(() => {
    localStorage.setItem('clara_mode_v1', mode);
  }, [mode]);

  useEffect(() => {
    savePartnerSettings(partner);
  }, [partner]);

  useEffect(() => {
    saveMemory(memory);
  }, [memory]);

  // Keep a small, explicit-fact memory locally even when the app is offline.
  // This never uploads conversation text and only stores facts the user
  // explicitly asks us to remember or states as stable personal details.
  useEffect(() => {
    const next = learnExplicitFactsOffline(memory, messages, profile.learningEnabled);
    if (next !== memory) setMemory(next);
  }, [messages, memory, profile.learningEnabled]);

  // P2.6: seed the persistent preference store once per install.
  useEffect(() => {
    seedDefaultPrefs();
  }, []);

  // P2.6: show the "Memory updated" pill when a new fact is learned.
  const prevFactsRef = useRef<string[]>(memory.facts);
  useEffect(() => {
    const prev = prevFactsRef.current;
    const added = memory.facts.filter((f) => !prev.includes(f));
    prevFactsRef.current = memory.facts;
    if (added.length) setMemoryPill({ id: Date.now(), text: added[0], fact: added[0] });
  }, [memory]);

  // P2.6: the pill also reacts to standing-preference saves.
  useEffect(() => {
    const onPrefsChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ entry: { key: string; label: string } | null }>).detail;
      if (detail?.entry) setMemoryPill({ id: Date.now(), text: detail.entry.label, prefKey: detail.entry.key });
    };
    window.addEventListener(PREFS_CHANGED_EVENT, onPrefsChanged);
    return () => window.removeEventListener(PREFS_CHANGED_EVENT, onPrefsChanged);
  }, []);

  useEffect(() => {
    if (!memoryPill) return;
    const t = window.setTimeout(() => setMemoryPill(null), 9000);
    return () => clearTimeout(t);
  }, [memoryPill]);

  // P2.7: offline rolling summary every 20 messages, computed on-device and
  // only once speech has finished so it never stalls a reply mid-sentence.
  const localSummaryAttemptRef = useRef(0);
  useEffect(() => {
    // Never start a summary while a turn is in flight: it would queue in front of the
    // next message on the one llama context.
    if (!memory.enabled || !brainReady() || sending || playingMessageId || memoryBusyRef.current || streamingRef.current) return;
    if (!messages.length || localSummaryAttemptRef.current === messages.length) return;
    const fresh = unprocessed(messages, memory).filter((m) => m.text && !m.id.startsWith('welcome'));
    if (fresh.length < 20) return;
    localSummaryAttemptRef.current = messages.length;
    memoryBusyRef.current = true;
    setMemoryBusy(true);
    const controller = new AbortController();
    backgroundBrainRef.current = controller;
    void (async () => {
      try {
        const convo = fresh
          .slice(-30)
          .map((m) => `${m.role === 'user' ? 'User' : profile.name}: ${m.text.slice(0, 400)}`)
          .join('\n');
        const out = await brainReply(
          'You maintain a short running summary of a companionship chat. Merge the existing summary with the new conversation into one updated summary. Keep stable facts, plans, preferences and important moments; drop small talk. Reply in English, under 120 words, third person, plain text only.',
          [
            {
              role: 'user',
              content: `Existing summary:\n${memory.summary || '(none)'}\n\nNew conversation:\n${convo}`,
            },
          ],
          undefined,
          controller.signal,
          { maxTokens: 220, temperature: 0.3, turns: 1 }
        );
        const summary = stripThinking(out || '').trim();
        if (summary) {
          setMemory((cur) => ({
            ...cur,
            summary,
            processedCount: messages.length,
            lastMessageId: messages[messages.length - 1]?.id,
            updatedAt: new Date().toISOString(),
          }));
        }
      } catch {
        // local summary is best-effort; the next batch retries
      } finally {
        if (backgroundBrainRef.current === controller) backgroundBrainRef.current = null;
        memoryBusyRef.current = false;
        setMemoryBusy(false);
      }
    })();
  }, [messages, sending, playingMessageId, memory, profile.name]);

  // Pull the account copy of memory once we are online (other devices).
  useEffect(() => {
    if (!online || !onlineFallbackEnabled || needsAuth) return;
    pullServerMemory(loadMemory())
      .then((m) => setMemory((cur) => (m.updatedAt !== cur.updatedAt ? { ...cur, ...m } : cur)))
      .catch(() => undefined);
  }, [online, onlineFallbackEnabled, needsAuth]);

  const refreshMemory = useCallback(
    async (force = false) => {
      if (!onlineFallbackEnabled || memoryBusyRef.current || !isOnline() || brainReady() || !canUseOnline()) return;
      const current = loadMemory();
      if (!current.enabled) return;
      const pending = unprocessed(messages, current).length;
      if (!pending || (!force && pending < MEMORY_BATCH)) return;
      memoryBusyRef.current = true;
      setMemoryBusy(true);
      try {
        const next = await condenseMemory(current, messages, profile.name);
        setMemory(next);
      } catch (err) {
        if (isNetworkError(err)) markBackendUnreachable();
      } finally {
        memoryBusyRef.current = false;
        setMemoryBusy(false);
      }
    },
    [messages, profile.name, onlineFallbackEnabled]
  );

  // Condense every few messages so the companion keeps learning about you.
  useEffect(() => {
    if (!online || !onlineFallbackEnabled || sending) return;
    const t = window.setTimeout(() => void refreshMemory(false), 1500);
    return () => clearTimeout(t);
  }, [messages, online, onlineFallbackEnabled, sending, refreshMemory]);

  // Keep real device notifications in sync with every reminder, however it
  // was created (Her tab, Daily tab, chat or voice call).
  useEffect(() => {
    const t = window.setTimeout(() => {
      void syncReminderNotifications(tasks, {
        personaName: profile.name,
        girlfriend: mode === 'girlfriend' || mode === 'adaptive',
        partner,
      }).catch((err) => console.warn('Reminder scheduling failed', err));
    }, 400);
    return () => clearTimeout(t);
  }, [tasks, mode, partner, profile.name]);

  useEffect(() => {
    void syncDailyCheckIns(partner, profile.name, (mode === 'girlfriend' || mode === 'adaptive')).catch(() => undefined);
  }, [partner, profile.name, mode]);

  useEffect(() => {
    const t = window.setTimeout(() => void syncRhythm(rhythm, profile.name, partner.userNickname).catch(() => undefined), 600);
    return () => clearTimeout(t);
  }, [rhythm, profile.name, partner.userNickname]);

  useEffect(() => {
    void syncAnniversaries(storyEntries, profile.name, partner.userNickname).catch(() => undefined);
  }, [storyEntries, profile.name, partner.userNickname]);

  const [proactiveOn, setProactiveOn] = useState(proactiveEnabled);
  useEffect(() => {
    const h = () => setProactiveOn(proactiveEnabled());
    window.addEventListener(PROACTIVE_EVENT, h);
    return () => window.removeEventListener(PROACTIVE_EVENT, h);
  }, []);
  const nudges: Nudge[] = useMemo(() => {
    if (!proactiveOn) return [];
    const sleep = activityEntries.find((e) => e.sleepHours && e.date >= new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10))?.sleepHours;
    return computeNudges({
      steps: activitySummary.todaySteps,
      sleepHours: sleep,
      usageMinutes,
      lastWater,
      nick: partner.userNickname,
      bedtime: rhythm.bedtime,
    }).filter((n) => !dismissedNudges.includes(n.id));
  }, [activitySummary.todaySteps, activityEntries, usageMinutes, lastWater, partner.userNickname, rhythm.bedtime, proactiveOn, dismissedNudges]);

  const addNote = useCallback((note: Omit<NoteItem, 'id' | 'updatedAt'>) => {
    setNotes((prev) => [
      {
        ...note,
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  }, []);

  const addPreference = useCallback((pref: Omit<LearnedPreference, 'id' | 'updatedAt'>) => {
    setPreferences((prev) => {
      const existingIndex = prev.findIndex(
        (p) => p.key.toLowerCase() === pref.key.toLowerCase()
      );
      const entry: LearnedPreference = {
        ...pref,
        id:
          existingIndex >= 0
            ? prev[existingIndex].id
            : `pref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: new Date().toISOString(),
      };
      if (existingIndex >= 0) {
        const next = [...prev];
        next[existingIndex] = entry;
        return next;
      }
      return [entry, ...prev];
    });
  }, []);

  const addActivityEntry = useCallback(
    (entry: Omit<ActivityEntry, 'id' | 'createdAt'>) => {
      setActivityEntries((prev) => [
        {
          ...entry,
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    []
  );

  const importActivityEntries = useCallback(
    (items: Array<Omit<ActivityEntry, 'id' | 'createdAt'>>) => {
      const now = new Date().toISOString();
      const mapped: ActivityEntry[] = items.map((item, idx) => ({
        ...item,
        id: `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: now,
      }));
      setActivityEntries((prev) => [...mapped, ...prev]);
    },
    []
  );

  const syncActivityBridge = useCallback(async (): Promise<number> => {
    const res = await authFetch('/api/activity/sync');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to check Android bridge.');
    const incoming = (data.entries || []) as ActivityEntry[];
    if (incoming.length === 0) return 0;

    setActivityEntries((prev) => {
      const seen = new Set(prev.map((e) => e.id));
      const fresh = incoming.filter((e) => !seen.has(e.id));
      return [...fresh, ...prev];
    });
    await authFetch('/api/activity/sync', { method: 'DELETE' });
    return incoming.length;
  }, []);

  const executeAssistantAction = useCallback(
    (
      name: string,
      args: Record<string, unknown>,
      onDraft?: (draft: MessageDraft) => void
    ): string | null => {
      if (name === 'createTaskOrReminder' && args.title) {
        const validCats: ItemCategory[] = ['Work', 'Personal', 'Health', 'Home'];
        const cat = validCats.includes(args.category as ItemCategory)
          ? (args.category as ItemCategory)
          : 'Personal';
        const validPrio: TaskPriority[] = ['high', 'medium', 'low'];
        const prio = validPrio.includes(args.priority as TaskPriority)
          ? (args.priority as TaskPriority)
          : 'medium';

        addTask({
          title: String(args.title),
          category: cat,
          priority: prio,
          dueDate: args.dueDate ? String(args.dueDate) : '',
          dueTime: args.dueTime ? String(args.dueTime) : '',
          isReminder: Boolean(args.isReminder),
        });
        return `${args.isReminder ? 'Reminder' : 'Task'} added: "${String(args.title)}"`;
      }

      if (name === 'createNote' && args.title && args.content) {
        const validCats: ItemCategory[] = ['Work', 'Personal', 'Health', 'Home'];
        const cat = validCats.includes(args.category as ItemCategory)
          ? (args.category as ItemCategory)
          : 'Personal';
        addNote({
          title: String(args.title),
          content: String(args.content),
          category: cat,
        });
        return `Note saved: "${String(args.title)}"`;
      }

      if (name === 'controlSmartDevice') {
        if (args.sceneName) {
          applySmartScene(String(args.sceneName));
          return `Scene activated: ${String(args.sceneName)}`;
        }
        if (args.deviceNameOrRoom) {
          const needle = String(args.deviceNameOrRoom).toLowerCase();
          setDevices((prev) =>
            prev.map((d) => {
              const hit =
                d.id.toLowerCase() === needle ||
                d.name.toLowerCase().includes(needle) ||
                d.room.toLowerCase().includes(needle) ||
                (needle.includes('thermostat') && d.kind === 'thermostat') ||
                (needle.includes('lock') && d.kind === 'lock') ||
                (needle.includes('light') && d.kind === 'light');
              if (!hit) return d;
              return {
                ...d,
                power: typeof args.power === 'boolean' ? args.power : d.power,
                brightness:
                  typeof args.brightness === 'number' ? args.brightness : d.brightness,
                colorTemp:
                  args.colorTemp === 'warm' ||
                  args.colorTemp === 'daylight' ||
                  args.colorTemp === 'cool'
                    ? args.colorTemp
                    : d.colorTemp,
                targetTemp:
                  typeof args.targetTemp === 'number' ? args.targetTemp : d.targetTemp,
                mode:
                  args.mode === 'heat' || args.mode === 'cool' || args.mode === 'auto'
                    ? args.mode
                    : d.mode,
                locked: typeof args.locked === 'boolean' ? args.locked : d.locked,
              };
            })
          );
          return `Updated ${String(args.deviceNameOrRoom)}`;
        }
      }

      if (name === 'proposeCalendarEvent' && args.summary && args.startIso && args.endIso) {
        setPendingCalendarAction({
          id: `cal-ai-${Date.now()}`,
          type: 'create',
          summary: String(args.summary),
          startIso: String(args.startIso),
          endIso: String(args.endIso),
          description: args.description ? String(args.description) : undefined,
          location: args.location ? String(args.location) : undefined,
          attendeeEmail: args.attendeeEmail ? String(args.attendeeEmail) : undefined,
        });
        return `Prepared calendar event "${String(args.summary)}" for confirmation`;
      }

      if (name === 'draftMessage' && args.body) {
        const draft: MessageDraft = {
          id: `draft-${Date.now()}`,
          recipientName: String(args.recipientName || 'Recipient'),
          recipientEmailOrPhone: String(args.recipientEmailOrPhone || ''),
          channel: args.channel === 'sms' ? 'sms' : 'email',
          subject: String(args.subject || ''),
          body: String(args.body),
        };
        onDraft?.(draft);
        return `Drafted message to ${draft.recipientName}`;
      }

      if (name === 'learnPreference' && true && args.key && args.value) {
        addPreference({
          key: String(args.key),
          value: String(args.value),
          category: String(args.category || 'Interests'),
        });
        return `Remembered preference: ${String(args.key)}`;
      }

      if (name === 'recordMoodSentiment' && args.mood) {
        setSentiment({
          mood: String(args.mood),
          empathyNote: String(args.empathyNote || ''),
          updatedAt: new Date().toISOString(),
        });
      }

      if (name === 'logPhysicalActivity' && args.activityType) {
        addActivityEntry({
          date: new Date().toISOString().slice(0, 10),
          activityType: String(args.activityType),
          durationMinutes:
            typeof args.durationMinutes === 'number' ? args.durationMinutes : undefined,
          steps: typeof args.steps === 'number' ? args.steps : undefined,
          calories: typeof args.calories === 'number' ? args.calories : undefined,
          distanceKm: typeof args.distanceKm === 'number' ? args.distanceKm : undefined,
          avgHeartRate:
            typeof args.avgHeartRate === 'number' ? args.avgHeartRate : undefined,
          sleepHours: typeof args.sleepHours === 'number' ? args.sleepHours : undefined,
          notes: args.notes ? String(args.notes) : undefined,
          source: 'manual',
        });
        return `Logged activity: ${String(args.activityType)}`;
      }

      return null;
    },
    [
      addActivityEntry,
      addNote,
      addPreference,
      addTask,
      applySmartScene,
      true,
    ]
  );

  const handleSendMessage = async (
    text: string,
    options?: {
      skipUserAppend?: boolean;
      activity?: string;
      speak?: boolean;
      onSentence?: (sentence: string) => void;
      onToken?: () => void;
    }
  ) => {
    setChatError(null);
    const shouldSpeak = options?.speak ?? profile.autoSpeak;
    if (!options?.skipUserAppend) earn('chat');
    setLastFailedPrompt(null);

    if (!options?.skipUserAppend) {
      // P2.6: catch explicit standing preferences ("call me ...", "from now on ...")
      // into the persistent store; each save raises the "Memory updated" pill.
      for (const learned of learnPrefsFromText(text)) {
        setPref(learned.key, learned.value, learned.label);
        if (learned.key === PREF_KEYS.nickname) {
          setPartner((prevPartner) =>
            prevPartner.userNickname === learned.value ? prevPartner : { ...prevPartner, userNickname: learned.value }
          );
        }
      }
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: nowTimeLabel(),
      };
      setMessages((prev) => [...prev, userMsg]);
    }

    const answerOffline = async () => {
      // A restart leaves the model on disk but unloaded. Load it before the first
      // turn, otherwise the first message after opening the app gets the scripted
      // fallback even though the model is sitting right there.
      if (!brainReady()) {
        // The model can still be loading from this launch. Say so in the thread after a
        // moment rather than leaving him with a silent wait and no explanation.
        const loadId = `a-load-${Date.now()}`;
        let shown = false;
        const loadHint = window.setTimeout(() => {
          shown = true;
          setMessages((prev) => [
            ...prev,
            { id: loadId, role: 'assistant', text: 'Loading the on-device model…', timestamp: nowTimeLabel() },
          ]);
        }, 400);
        try {
          await autoLoadBrain();
        } catch {
          // Reported through the fallback text below; the app must not stall here.
        } finally {
          window.clearTimeout(loadHint);
          if (shown) setMessages((prev) => prev.filter((m) => m.id !== loadId));
        }
      }
      // Work requests ("summarize: ...", "translate to French: ...", "write an email ...")
      // go to the on-device task engine, which allows longer, structured answers.
      const work = detectTask(text);
      if (work && brainReady()) {
        const id = `a-task-${Date.now()}`;
        setMessages((prev) => [...prev, { id, role: 'assistant', text: '...', timestamp: nowTimeLabel() }]);
        try {
          const r = await runTask(work.id, work.input, {
            lang: work.lang,
            engine: 'device',
            onToken: (t) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: t } : m))),
          });
          const label = TASKS.find((t) => t.id === work.id)?.label || 'Task';
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: r.text, actionSummaries: [`${label} · on-device AI`] } : m)));
          return r.text;
        } catch {
          setMessages((prev) => prev.filter((m) => m.id !== id));
        }
      }
      const reply = offlineReply(text, {
        personaName: profile.name,
        girlfriend: mode === 'girlfriend' || mode === 'adaptive',
        partner,
        tasks,
        memory,
        brain: brainReady() ? 'ready' : (await hasLocalModelInstalled()) ? 'installed' : 'none',
      });
      reply.actions.forEach((a) => executeAssistantAction(a.name, a.args));
      // A downloaded on-device model answers open conversation for real.
      if (!reply.actions.length && brainReady()) {
        const id = `a-brain-${Date.now()}`;
        setMessages((prev) => [...prev, { id, role: 'assistant', text: '...', timestamp: nowTimeLabel() }]);
        try {
          // Every on-device turn re-reads its whole prompt (this binding has no
          // cache_prompt), so the history is the most expensive part of the wait.
          // Six turns instead of eight, and a cap on each one's length.
          // Latency on a phone is mostly tokens: every past turn is re-read by the
          // engine before the first new token (this engine keeps no prompt cache),
          // so the window is short on purpose: four turns, 260 characters each.
          const history = (options?.skipUserAppend ? messages.slice(0, -1) : messages)
            .slice(-4)
            .map((m) => ({
              role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
              content: m.text.slice(0, 260),
            }));
          const herMood = herMoodToday();
          const role =
            mode === 'girlfriend' || mode === 'adaptive'
              ? `the user's loving, playful, caring virtual girlfriend. Today you feel ${herMood.mood.toLowerCase()}. Be affectionate and flirty in a sweet, tasteful way, ask about his day, and remember what he tells you${partner.flirty ? '. Flirty mode is on: be openly flirtatious, teasing and romantic, with bold compliments and sweet talk about cuddles and kisses, suggestive but never explicit' : ''}`
              : mode === 'assistant'
                ? 'a sharp, efficient personal assistant. Give direct, correct, practical answers. You can use short lists when they help'
                : mode === 'companion'
                  ? "the user's warm, attentive friend. Be encouraging and curious about his life"
                  : 'a warm personal assistant and companion. Help with tasks precisely and talk kindly';
          // P2.5: four prompt layers on every turn - core identity & safety,
          // active mode, persistent profile (prefs + memory), then right-now context.
          const layer1Core = [
            `You are ${profile.name}, ${role}.`,
            'Always reply in the same language the user writes in. Supported conversation languages are Arabic, English, and French; detect the user language automatically and stay consistent unless asked to switch.',
            // He was called "sis" once. Family words from a companion read as a mistake.
            'Never call him brother, sis, bro, buddy, mate or any family word unless he calls you that first; use his name or no address at all.',
            dialectPromptLine(dialect),
          ].join('\n');
          const layer2Mode = `${lengthLine(profile, mode)}\n${personaStyleLine(profile)}`;
          const layer3Profile = [
            partner.userNickname ? `Call the user ${partner.userNickname}.` : '',
            prefsPrompt(),
            // Four relevant facts per turn instead of the whole memory dump:
            // same persona and mode layers, a much smaller prompt.
            memoryPromptForTurn(memory, text),
          ]
            .filter(Boolean)
            .join('\n');
          const layer4Now = [
            `Now: ${new Date().toLocaleString([], { weekday: 'long', hour: '2-digit', minute: '2-digit' })}.`,
            bondPrompt(bond),
            options?.activity ? `You are doing this together right now: ${options.activity}. Keep it interactive, one step or question at a time.` : '',
          ]
            .filter(Boolean)
            .join('\n');
          const system = [
            `[Core identity & safety]\n${layer1Core}`,
            `[Active mode]\n${layer2Mode}`,
            layer3Profile ? `[Persistent profile]\n${layer3Profile}` : '',
            `[Right now]\n${layer4Now}`,
          ]
            .filter(Boolean)
            .join('\n\n');
          // Sentence streaming: the call speaks the first sentence while the model
          // is still generating the rest. `onSentence` is absent in plain chat.
          const stream = options?.onSentence ? createSentenceStream(options.onSentence) : null;
          let shownLen = 0;
          // A stalled on-device turn used to sit on "..." for ever: no ceiling, no
          // abort, no message. That is exactly what reads as "she is waiting for
          // something". Two timers now: a hint if the first token never arrives, and
          // a hard ceiling that aborts the generation and says what happened.
          // A background summary on the same context must not make him wait for it.
          backgroundBrainRef.current?.abort();
          backgroundBrainRef.current = null;
          streamingRef.current = true;
          const controller = new AbortController();
          let firstTokenSeen = false;
          // Honest progress: the model really is computing, and on a phone that can
          // take tens of seconds. Say how long it has been instead of a bare "...".
          const startedAt = Date.now();
          const tick = () => {
            if (firstTokenSeen) return;
            const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
            setMessages((prev) =>
              prev.map((m) => (m.id === id ? { ...m, text: `Thinking on this phone… ${secs}s` } : m)),
            );
          };
          const hintTimer = window.setTimeout(tick, BRAIN_FIRST_TOKEN_MS);
          const progressTimer = window.setInterval(tick, 5000);
          // One paint per frame instead of one React render per token: the whole app
          // was re-rendering dozens of times a second while the model streamed.
          let pendingText: string | null = null;
          let paintRaf: number | null = null;
          const paint = (shown: string) => {
            pendingText = shown;
            if (paintRaf !== null) return;
            paintRaf = window.requestAnimationFrame(() => {
              paintRaf = null;
              const next = pendingText;
              pendingText = null;
              if (next === null) return;
              setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: next } : m)));
            });
          };
          const baseGen = genOptions(profile, mode);
          // A two-word message does not need a 250-token answer. Shorter generation is
          // the wait he actually feels. Work mode keeps its full budget.
          // The very first reply in a conversation is the one that sets the tone, and a
          // high temperature there is what turns it into rambling. Hold it at 0.8.
          const priorTurns = options?.skipUserAppend ? messages.slice(0, -1) : messages;
          const firstReply = !priorTurns.some((m) => m.role === 'assistant');
          const gen = mode === 'assistant'
            ? baseGen
            : {
                ...baseGen,
                maxTokens: Math.min(baseGen.maxTokens, text.trim().length > 24 ? 80 : 56),
                temperature: firstReply ? Math.min(baseGen.temperature, 0.8) : baseGen.temperature,
              };
          // What the engine reported about this turn: which one ran it, and how fast.
          let engineStats: { engine: 'native' | 'web'; predictedPerSecond?: number; predictedN?: number; promptN?: number; timedOut?: boolean } | null = null;
          // Even inside that budget, stop at the first finished sentence once there is
          // a real one. The persona asks for one to three sentences; letting the model
          // run to the cap was the other half of the wait.
          const softStop = (soFar: string) => {
            const t = soFar.trim();
            return t.length >= 90 && /[.!?…]["'”’)]?$/.test(t);
          };
          const promptChars = system.length + history.reduce((n, h) => n + h.content.length, 0) + text.length;
          let firstTokenAt = 0;
          let ceilingTimer: number | undefined;
          const ceiling = new Promise<never>((_, reject) => {
            ceilingTimer = window.setTimeout(() => {
              controller.abort();
              reject(new Error('on-device-timeout'));
            }, BRAIN_CEILING_MS);
          });
          let out = '';
          try {
            const generation = brainReply(
              system,
              [...history, { role: 'user', content: text }],
              (soFar) => {
                if (!firstTokenAt) firstTokenAt = Date.now();
                firstTokenSeen = true;
                if (!stream) {
                  // Plain chat: live typing, coalesced to one paint per frame.
                  paint(soFar);
                  return;
                }
                // Streaming call: React state updates once per finished sentence, not
                // per token. The tokens themselves go straight to the speaker.
                options?.onToken?.();
                if (soFar.length > shownLen) {
                  const emitted = stream.push(soFar.slice(shownLen));
                  shownLen = soFar.length;
                  if (emitted) setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: soFar } : m)));
                }
              },
              controller.signal,
              { ...gen, softStop, deadlineMs: CHAT_DEADLINE_MS, onStats: (stats) => { engineStats = stats; } }
            );
            // Abandoned on a timeout: the generation may still be running, and its
            // rejection must never surface as an unhandled one.
            generation.catch(() => undefined);
            out = await Promise.race([generation, ceiling]);
          } finally {
            streamingRef.current = false;
            window.clearTimeout(hintTimer);
            window.clearInterval(progressTimer);
            if (paintRaf !== null) window.cancelAnimationFrame(paintRaf);
            if (ceilingTimer !== undefined) window.clearTimeout(ceilingTimer);
          }
          stream?.end();
          const final = (out || '').trim();
          if (!final) {
            // The model finished without a word. That is its own state: say it
            // plainly instead of silently swapping in the scripted reply.
            // Say what the engine did, not just that nothing came back: zero tokens means
            // it closed the turn at once, more than zero means it wrote and we lost it.
            const st = engineStats as { engine?: string; predictedN?: number } | null;
            const detail = `engine ${st?.engine || 'unknown'}, ${st?.predictedN ?? 0} tokens`;
            const emptyText = `The on-device model finished without saying anything (${detail}). Try rephrasing, or load a different model in the Her tab.`;
            setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: emptyText, actionSummaries: [`On-device AI - empty answer (${detail})`] } : m)));
            setChatError('The on-device model returned an empty answer. It may have run out of context; try a shorter message or reload the model.');
            if (shouldSpeak) void playSpeech(emptyText, id, true);
            return emptyText;
          }
          // What the wait was actually made of, in the thread: how much text the
          // engine had to read before its first token, then how long the writing
          // took. Without this the next report is a guess again.
          const prefillS = firstTokenAt ? ((firstTokenAt - startedAt) / 1000).toFixed(0) : '';
          const totalS = ((Date.now() - startedAt) / 1000).toFixed(0);
          // Only slow turns carry the numbers; a quick one stays uncluttered. When the
          // engine never handed a token over, say that plainly instead of printing "?".
          const readPart = prefillS
            ? `${promptChars} chars read in ${prefillS}s`
            : `${promptChars} chars read in one piece`;
          // Name the engine and its speed: "native" and "web" are six times apart, and
          // without this the wait cannot be told from the wrong engine.
          const speed = (engineStats as { engine: 'native' | 'web'; predictedPerSecond?: number } | null);
          const enginePart = speed
            ? `${speed.engine === 'native' ? 'native' : 'web (slow)'}${speed.predictedPerSecond ? `, ${speed.predictedPerSecond.toFixed(1)} tok/s` : ''}`
            : 'engine unknown';
          const cut = (engineStats as { timedOut?: boolean } | null)?.timedOut ? ' · stopped at the time limit' : '';
          const summary = Number(totalS) >= 15
            ? `On-device AI (${enginePart}) · ${readPart} · reply ${final.length} chars, ${totalS}s total${cut}`
            : `On-device AI (${enginePart})${cut}`;
          setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: final, actionSummaries: [summary] } : m)));
          if (shouldSpeak) void playSpeech(final, id, true);
          return final;
        } catch (err) {
          // A failed on-device turn used to disappear without a trace, which read
          // as the model silently refusing. Show the real reason instead.
          const reason = err instanceof Error ? err.message : String(err || '');
          if (reason === 'on-device-timeout') {
            // Say it in the thread, where he is looking, not only in a strip.
            const slow = `The on-device model did not answer in ${Math.round(BRAIN_CEILING_MS / 1000)} seconds, so I stopped it. The model is still loaded: a shorter message usually gets an answer, or switch the engine to Online in the header.`;
            setMessages((prev) =>
              prev.map((m) => (m.id === id ? { ...m, text: slow, actionSummaries: ['On-device AI · no answer in time'] } : m)),
            );
            setChatError(slow);
            return slow;
          }
          setMessages((prev) => prev.filter((m) => m.id !== id));
          setChatError(
            `The on-device model could not answer: ${reason || 'it stopped without reporting a reason'}. The model is still loaded, so try again, or reload it in the Her tab.`,
          );
          return '';
        }
      }
      if (reply.queue) {
        setOfflineQueue((q) => {
          const next = [...q, text];
          saveOfflineQueue(next);
          return next;
        });
      }
      const id = `a-offline-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        { id, role: 'assistant', text: reply.text, timestamp: nowTimeLabel(), actionSummaries: reply.actions.length ? ['Reminder saved on this device'] : undefined },
      ]);
      if (shouldSpeak) void playSpeech(reply.text, id, true);
      return reply.text;
    };

    // P4.21 routing: On-Device never touches the cloud; Auto keeps chat local when a
    // model is loaded and only allows the cloud when the user enabled the fallback;
    // Online prefers the cloud (still guarded by the daily budget).
    const brainLoadedNow = brainReady();
    const preferCloud =
      online &&
      (engineRouting === 'online'
        ? true
        : engineRouting === 'auto'
          ? onlineFallbackEnabled && !brainLoadedNow
          : false);
    if (!preferCloud || !canUseOnline()) {
      return answerOffline();
    }
    noteOnlineUse();
    setSending(true);

    try {
      // Stage 7 connectors: live web search grounding (online path only). The
      // results ride inside the message text so no server code changes; a note
      // on the reply says when the web was used. Failures never block the chat.
      let webNote: string | null = null;
      let outgoingText = text;
      try {
        const ws = loadConnectorSettings().webSearch;
        if (ws.enabled && ws.apiKey.trim()) {
          const results = await searchWeb(text, ws);
          if (results.length) {
            outgoingText = `${text}\n\n[Live web results fetched just now - use them when relevant and prefer the most recent ones]\n${formatWebContext(results)}`;
            webNote = 'Used live web search';
          }
        }
      } catch {
        webNote = null;
      }
      const historySource = options?.skipUserAppend ? messages.slice(0, -1) : messages;
      // Calendar titles/times and contact details are NOT part of the default request; they
      // ride along only when the user turned that on in the online settings.
      const chatBody = buildChatPayload(
        {
          message: outgoingText,
          history: historySource.slice(-10).map((m) => ({ role: m.role, text: m.text })),
          mode,
          partner: (mode === 'girlfriend' || mode === 'adaptive') ? partner : undefined,
          memory: memoryPrompt(memory) || undefined,
          standingPrefs: prefsPrompt() || undefined,
          dialect,
          bond: (mode === 'girlfriend' || mode === 'adaptive') ? bondPrompt(bond) : undefined,
          activity: options?.activity,
          persona: {
            name: profile.name,
            warmth: profile.warmth,
            humor: profile.humor,
            conciseness: profile.conciseness,
            playfulness: profile.playfulness,
            expressiveness: profile.expressiveness,
            learningEnabled: true,
          },
          smartHomeDevices: devices,
          tasks: tasks.filter((t) => !t.completed),
          preferences,
          activitySummary,
          userTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        {
          calendar: calendarEvents.map((ev) => ({
            summary: ev.summary,
            start: ev.start.dateTime || ev.start.date || '',
          })),
          contacts: contacts.map((c) => ({ name: c.name, email: c.email, phone: c.phone })),
        },
        isContextSharingEnabled()
      );
      recordOnlineRequest({ kind: 'chat', sent: describeChatPayload(chatBody) });
      const res = await authFetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chatBody),
      });

      const data = await res.json();
      if (res.status === 429) {
        markBudgetUsedUp();
        return answerOffline();
      }
      if (!res.ok) {
        throw new Error(data.error || 'Assistant could not reply right now.');
      }

      const actionSummaries: string[] = [];
      if (webNote) actionSummaries.push(webNote);
      let attachedDraft: MessageDraft | undefined;

      for (const action of (data.actions || []) as Array<{
        name: string;
        args: Record<string, unknown>;
      }>) {
        const summary = executeAssistantAction(action.name, action.args || {}, (draft) => {
          attachedDraft = draft;
        });
        if (summary) actionSummaries.push(summary);
      }

      const replyId = `a-${Date.now()}`;
      const assistantMsg: ChatMessage = {
        id: replyId,
        role: 'assistant',
        text: data.reply || 'Done.',
        timestamp: nowTimeLabel(),
        sources: data.sources || [],
        actionSummaries,
        draft: attachedDraft,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (shouldSpeak && assistantMsg.text) {
        playSpeech(assistantMsg.text, replyId, true);
      }
      return assistantMsg.text;
    } catch (err) {
      if (isNetworkError(err) && !(err instanceof Error && err.message.startsWith('No online provider could reply.'))) {
        markBackendUnreachable();
        return answerOffline();
      }
      const errMsg = err instanceof Error ? err.message : 'Something went wrong.';
      setChatError(errMsg);
      setLastFailedPrompt(text);
    } finally {
      setSending(false);
    }
  };

  // --- Round 5 helpers ---
  const sendRef = useRef(handleSendMessage);
  sendRef.current = handleSendMessage;

  const startChatActivity = useCallback((activity: string, starter: string) => {
    earn('activity');
    setActiveTab('assistant');
    void sendRef.current(starter, { activity });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earn]);

  const whatsNext = useCallback(() => {
    const upcoming = tasks
      .filter((t) => !t.completed && t.dueDate)
      .map((t) => ({ t, at: new Date(`${t.dueDate}T${t.dueTime || '09:00'}:00`) }))
      .filter((x) => x.at.getTime() > Date.now() - 15 * 60_000)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .slice(0, 3);
    const nick = partner.userNickname ? `, ${partner.userNickname}` : '';
    const text = upcoming.length
      ? `Coming up${nick}: ${upcoming.map((x) => `${x.t.title} at ${x.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`).join(', then ')}.`
      : `Nothing scheduled right now${nick}. Enjoy the drive.`;
    void playSpeech(text, 'whats-next');
  }, [tasks, partner.userNickname, playSpeech]);

  const toggleHandsFree = useCallback(async () => {
    if (handsFree === 'listening' || handsFree === 'awake') {
      await stopHandsFree();
      return;
    }
    await startHandsFree(profile.name, {
      onState: setHandsFree,
      onWake: () => void playSpeech('Yes?', 'wake-ack'),
      onCommand: (cmd) => {
        if (/\b(call me|start a call|phone call)\b/i.test(cmd)) {
          setCallOpen(true);
          earn('call');
          return;
        }
        if (/what('?s| is) next|my schedule|my day/i.test(cmd)) {
          whatsNext();
          return;
        }
        void sendRef.current(cmd, { speak: true });
      },
    });
  }, [handsFree, profile.name, playSpeech, earn, whatsNext]);

  const handleNudgeAction = useCallback((n: Nudge) => {
    setDismissedNudges((d) => [...d, n.id]);
    if (n.action === 'water') {
      const now = new Date().toISOString();
      localStorage.setItem('clara_water_v1', now);
      setLastWater(now);
      earn('activity');
      void playSpeech(`Good${partner.userNickname ? ' ' + partner.userNickname : ''}. That's my favourite kind of obedience.`, 'nudge');
    } else if (n.action === 'walk' || n.action === 'workout') {
      startChatActivity('workout', 'Coach me through a short walk, one step at a time.');
    } else if (n.action === 'friend') {
      startChatActivity('recap', 'Help me write a warm, short message to a friend or family member I have not talked to in a while.');
    } else if (n.action === 'sleep') {
      setActiveTab('partner');
    }
  }, [earn, playSpeech, partner.userNickname, startChatActivity]);

  // Deep links (clara://talk, clara://call, clara://car) from the home-screen
  // widget, and taps on the lock-screen notification buttons.
  useEffect(() => {
    const open = (url: string) => {
      if (/clara:\/\/call/.test(url)) {
        setActiveTab('partner');
        setCallOpen(true);
      } else if (/clara:\/\/car/.test(url)) setCarMode(true);
      else if (/clara:\/\/talk/.test(url)) setActiveTab('assistant');
    };
    if (!isNative) return;
    void CapApp.getLaunchUrl().then((r) => r?.url && open(r.url)).catch(() => undefined);
    const subs = [
      CapApp.addListener('appUrlOpen', (e) => open(e.url)),
      LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
        if (e.actionId === 'call') open('clara://call');
        else if (e.actionId === 'talk' || e.notification.id === 900020) open('clara://talk');
        else if (e.notification.id === 900004) setActiveTab('assistant');
        else setActiveTab('partner');
      }),
    ];
    return () => {
      subs.forEach((p) => void p.then((h) => h.remove()));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNative]);

  // Lock-screen "Talk to Clara" notification with Talk / Call buttons.
  useEffect(() => {
    localStorage.setItem('clara_lockscreen_v1', lockScreen ? '1' : '0');
    if (!isNative) return;
    void (async () => {
      await LocalNotifications.registerActionTypes({
        types: [{ id: 'clara-quick', actions: [{ id: 'talk', title: 'Talk' }, { id: 'call', title: 'Call' }] }],
      }).catch(() => undefined);
      await LocalNotifications.cancel({ notifications: [{ id: 900020 }] }).catch(() => undefined);
      if (!lockScreen) return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 900020,
            title: `${profile.name} \u2665`,
            body: 'Tap to talk, or call me.',
            channelId: CHANNEL_ID,
            actionTypeId: 'clara-quick',
            ongoing: true,
            autoCancel: false,
            schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
          },
        ],
      }).catch(() => undefined);
    })();
  }, [lockScreen, isNative, profile.name]);

  // When the connection returns, let the online model catch up on messages
  // that were only answered by the offline companion.
  const catchingUp = useRef(false);
  useEffect(() => {
    if (!online || !onlineFallbackEnabled || sending || catchingUp.current || offlineQueue.length === 0) return;
    catchingUp.current = true;
    const queued = offlineQueue;
    setOfflineQueue([]);
    saveOfflineQueue([]);
    markBackendReachable();
    void handleSendMessage(
      `(I'm back online. While we were disconnected I said: ${queued.map((q) => `"${q}"`).join(' ')}. Please respond to anything that still needs a proper answer.)`,
      { skipUserAppend: true }
    ).finally(() => {
      catchingUp.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, onlineFallbackEnabled, sending, offlineQueue]);

  const updateMemory = (patch: Partial<ConversationMemory>) => {
    setMemory((cur) => {
      const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
      if (onlineFallbackEnabled && isOnline()) {
        recordOnlineRequest({ kind: 'memory', sent: ['her memory of you'] });
        void pushServerMemory(next).catch(() => undefined);
      }
      return next;
    });
  };

  const forgetEverything = () => {
    setMemory((cur) => ({
      ...cur,
      summary: '',
      facts: [],
      moments: [],
      processedCount: messages.length,
      lastMessageId: messages[messages.length - 1]?.id,
      updatedAt: new Date().toISOString(),
    }));
    if (onlineFallbackEnabled && isOnline()) void deleteServerMemory().catch(() => undefined);
  };

  const handleRetryLastMessage = () => {
    if (lastFailedPrompt && !sending) {
      void handleSendMessage(lastFailedPrompt, { skipUserAppend: true });
    }
  };

  const [postCall, setPostCall] = useState<{ lastUserLine: string } | null>(null);
  const handleHangUpCall = (callTranscript: LiveTranscriptEntry[] = []) => {
    setCallOpen(false);
    setLiveCallFailed(false);
    const lastUserLine = [...callTranscript].reverse().find((t) => t.role === 'user')?.text || '';
    if (callTranscript.length > 0) setPostCall({ lastUserLine });
    if (callTranscript.length > 0) {
      const formatted = callTranscript
        .slice(-8)
        .map((t) => `${t.role === 'user' ? 'You' : profile.name}: ${t.text}`)
        .join('\n');
      setMessages((prev) => [
        ...prev,
        {
          id: `call-recap-${Date.now()}`,
          role: 'assistant',
          text: `Voice call summary:\n${formatted}`,
          timestamp: nowTimeLabel(),
        },
      ]);
    }
  };

  /**
   * An activity runs on this phone first. The cloud is a bonus that needs the user's online
   * switch; when nothing local can produce it, the app says so instead of sending the user to
   * a cloud key.
   */
  const handleLaunchActivity = async (type: ActivityType) => {
    setActivityLoading(true);
    setChatError(null);
    const localTitle = type === 'story' ? 'Bedtime story' : type === 'joke' ? 'Offline joke' : 'A note for you';
    const builtIn = (): ActivityResult =>
      ({
        type,
        title: localTitle,
        body: type === 'joke' ? offlineJoke() : offlineSweet('pickmeup', partner),
      }) as ActivityResult;
    const fromModel = async (): Promise<ActivityResult | null> => {
      if (!localActivitySupported(type)) return null;
      const text = await localActivity(type, { name: profile.name, nick: partner.userNickname });
      return text ? ({ type, title: localTitle, body: text } as ActivityResult) : null;
    };
    try {
      if (!onlineFeaturesAllowed()) {
        const local = (await fromModel()) || (type === 'joke' || type === 'encouragement' || type === 'sweet' ? builtIn() : null);
        if (local) {
          setActiveActivity(local);
          return;
        }
        setChatError(noModelMessage(type));
        return;
      }
      recordOnlineRequest({ kind: 'activity', sent: [`activity request (${type})`, 'her persona and mood'] });
      const res = await authFetch('/api/assistant/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          preferences,
          mood: sentiment?.mood || 'Calm',
          personaName: profile.name,
          mode,
          partner,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load activity.');
      setActiveActivity(data as ActivityResult);
    } catch (err) {
      if (isNetworkError(err)) markBackendUnreachable();
      const local = (await fromModel()) || (type === 'joke' || type === 'encouragement' || type === 'sweet' ? builtIn() : null);
      if (local) {
        setActiveActivity(local);
        return;
      }
      setChatError(isNetworkError(err) ? noModelMessage(type) : err instanceof Error ? err.message : 'Activity failed to load.');
    } finally {
      setActivityLoading(false);
    }
  };

  const handleConfirmCalendarAction = async () => {
    if (!pendingCalendarAction) return;
    let token = getAccessToken();
    if (!token) {
      setConfirmingCalendar(true);
      try {
        const res = await googleSignIn();
        token = res?.accessToken || null;
        if (res) {
          setUser(res.user);
          setNeedsAuth(false);
        }
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : 'Google Sign-In is required to update your calendar.'
        );
        setConfirmingCalendar(false);
        setPendingCalendarAction(null);
        return;
      }
    }

    if (!token) {
      setConfirmingCalendar(false);
      setPendingCalendarAction(null);
      return;
    }

    setConfirmingCalendar(true);
    setWorkspaceError(null);
    try {
      if (pendingCalendarAction.type === 'create' && pendingCalendarAction.startIso && pendingCalendarAction.endIso) {
        await createCalendarEvent(token, {
          summary: pendingCalendarAction.summary,
          startIso: pendingCalendarAction.startIso,
          endIso: pendingCalendarAction.endIso,
          description: pendingCalendarAction.description,
          location: pendingCalendarAction.location,
          attendeeEmail: pendingCalendarAction.attendeeEmail,
        });
      } else if (pendingCalendarAction.type === 'delete' && pendingCalendarAction.eventId) {
        await deleteCalendarEvent(token, pendingCalendarAction.eventId);
      }
      await loadWorkspaceData(token);
      setPendingCalendarAction(null);
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Calendar update failed.'
      );
      setPendingCalendarAction(null);
    } finally {
      setConfirmingCalendar(false);
    }
  };

  const handleExportData = async () => {
    // One file, the same one Back up writes: settings and Sofey history in two
    // sections. Export used to write a different, settings-only file that Restore
    // then refused, which made the pair useless together.
    try {
      const result = await exportBackup();
      window.alert(`Saved ${result.fileName}: ${result.summary.keys} entries and ${result.summary.messages} chat messages. Restore accepts this same file.`);
    } catch (err) {
      window.alert(`Could not save the file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleResetMemory = () => {
    setPreferences([]);
    setMessages([
      {
        id: `reset-${Date.now()}`,
        role: 'assistant',
        text: 'Conversation history and learned preferences have been cleared.',
        timestamp: nowTimeLabel(),
      },
    ]);
    setSentiment(null);
    setConfirmResetOpen(false);
  };

  const renderGf = (part: 'all' | 'persona' | 'tasks' | 'settings-memory' | 'settings-extras' | 'settings-ai', slots: Record<string, React.ReactNode> = {}) => (
    <GirlfriendView
            profile={profile}
            onUpdateProfile={(patch) => setProfile((p) => ({ ...p, ...patch }))}
            avatarSrc={avatarSrc}
            mode={mode}
            onModeChange={setMode}
            partner={partner}
            onPartnerChange={(patch) => setPartner((p) => ({ ...p, ...patch }))}
            tasks={tasks}
            onAddReminder={(title, dueDate, dueTime) =>
              addTask({
                title,
                category: 'Personal',
                priority: 'medium',
                dueDate,
                dueTime,
                isReminder: true,
              })
            }
            onCompleteTask={(id) =>
              setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed: true } : t)))
            }
            onSpeak={(text, id) => void playSpeech(text, id)}
            onStopSpeech={stopSpeech}
            playingId={playingMessageId}
            mood={sentiment?.mood || 'Calm'}
            preferences={preferences}
            onOpenChat={() => setActiveTab('assistant')}
            onStartCall={() => {
              stopSpeech();
              setCallOpen(true);
            }}
            online={online}
            memory={memory}
            memoryBusy={memoryBusy}
            onMemoryChange={updateMemory}
            onForgetMemory={forgetEverything}
            onRefreshMemory={() => void refreshMemory(true)}
            bond={bond}
            onBondChange={setBond}
            onEarn={earn}
            rhythm={rhythm}
            onRhythmChange={(patch) => setRhythm((r) => ({ ...r, ...patch }))}
            nudges={nudges}
            onNudgeAction={handleNudgeAction}
            onNudgeDismiss={(id) => setDismissedNudges((d) => [...d, id])}
            onChatActivity={startChatActivity}
            onStoryChanged={setStoryEntries}
            handsFreeState={handsFree}
            onHandsFreeToggle={() => void toggleHandsFree()}
            onCarMode={() => setCarMode(true)}
            lockScreen={lockScreen}
            onLockScreenToggle={setLockScreen}
            native={isNative}
            part={part}
      {...slots}
    />
  );

  const navItems: Array<{ id: AppTab; label: string; mobileLabel: string; Icon: React.ElementType }> = [
    { id: 'assistant', label: 'Assistant', mobileLabel: 'Chat', Icon: MessageSquare },
    { id: 'persona', label: 'Persona', mobileLabel: 'Persona', Icon: Heart },
    { id: 'memory', label: 'Memory', mobileLabel: 'Memory', Icon: Brain },
    { id: 'partner', label: 'Girlfriend', mobileLabel: 'Her', Icon: Heart },
    { id: 'home', label: 'Smart Home', mobileLabel: 'Home', Icon: Home },
    { id: 'tasks', label: 'Tasks', mobileLabel: 'Tasks', Icon: CheckSquare },
    { id: 'google', label: 'Google Sync', mobileLabel: 'Google', Icon: Calendar },
    { id: 'connectors', label: 'Connectors', mobileLabel: 'Apps', Icon: Plug },
    { id: 'companion', label: 'Voices & Avatar', mobileLabel: 'Voices', Icon: Sliders },
    { id: 'settings', label: 'Settings', mobileLabel: 'Settings', Icon: Cpu },
  ];

  const thermostat = devices.find((d) => d.kind === 'thermostat');
  const activeLights = devices.filter((d) => d.kind === 'light' && d.power).length;
  const openTasks = tasks.filter((t) => !t.completed).slice(0, 3);
  const currentVoiceLabel =
    VOICE_OPTIONS.find((v) => v.id === profile.voiceName)?.label || profile.voiceName;

  return (
    <div className="min-h-screen max-w-[100vw] overflow-x-hidden flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pt-[env(safe-area-inset-top)] lg:pt-0">
      <IntroSplash
        name={profile.name || DEFAULT_PROFILE.name}
        avatarSrc={avatarSrc}
        onDone={() => {
          if (ambientEnabled()) setAmbientOpen(true);
        }}
      />
      {/* 3-Zone Top Bar */}
      <header className="hidden lg:block sticky top-0 z-30 h-13 sm:h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('assistant')}
            className="flex items-center gap-2 text-lg font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 min-w-0"
          >
            <img src={`${import.meta.env.BASE_URL}brand/logo.jpg`} alt="" className="w-8 h-8 rounded-full object-cover ring-2 ring-rose-400/70" />
            <span className="hidden sm:inline">{profile.name || DEFAULT_PROFILE.name}</span>
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden lg:flex items-center gap-6" aria-label="Primary navigation">
            {navItems.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-indigo-600 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400'
                      : 'text-slate-600 dark:text-slate-300 border-transparent hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="min-w-0 flex items-center justify-end gap-1.5 sm:gap-2">
            {!online && (
              <span
                className="px-2 py-1 rounded-full shrink-0 bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 text-[11px] font-medium whitespace-nowrap"
                title="No connection: jokes, reminders, saved books and simple chat still work on this device"
              >
                <span className="sm:hidden">Offline</span><span className="hidden sm:inline">Offline mode</span>
              </span>
            )}
            {/* Layout A: tappable engine pill */}
            <button
              type="button"
              onClick={() => setEngineOpen(true)}
              className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/70 text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap min-w-0 shrink"
              title="AI Engine settings"
            >
              <StatusDot
                state={brainReady() ? 'ready' : online ? 'ready' : 'error'}
                label={
                  brainReady()
                    ? 'On-device model ready'
                    : online
                      ? 'Online model ready'
                      : 'No engine: offline and no on-device model loaded'
                }
              />
              <span className="max-w-[90px] sm:max-w-[220px] truncate">
                {enginePillLabel({
                  routing: engineRouting,
                  brainLoaded: brainReady(),
                  brainLabel: (() => {
                    const id = brainReady() ? brainModelId() : null;
                    const m = id ? BRAIN_MODELS.find((b) => b.id === id) : null;
                    return m ? `${m.label} · ${m.sizeLabel}` : id;
                  })(),
                  online,
                })}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setAmbientOpen(true)}
              className="min-h-[40px] min-w-[40px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/70 inline-flex items-center justify-center transition-colors hover:border-rose-400 shrink-0"
              title="Ambient mode (screensaver)"
              aria-label="Ambient mode"
            >
              <Moon className="w-4 h-4 text-rose-500" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                setCallOpen(true);
              }}
              className="min-h-[40px] px-3 sm:px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Phone className="w-3.5 h-3.5" />
              <span className="hidden min-[420px]:inline">Voice Call</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
        {activeTab === 'assistant' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8">
              <AssistantChatView
                profile={profile}
                avatarSrc={avatarSrc}
                mode={mode}
                onModeChange={setMode}
                messages={messages}
                sentiment={sentiment}
                sending={sending}
                chatError={chatError}
                approval={
                  pendingCalendarAction
                    ? {
                        title:
                          pendingCalendarAction.type === 'delete'
                            ? `Delete from calendar: ${pendingCalendarAction.summary}`
                            : `Add to calendar: ${pendingCalendarAction.summary}`,
                        detail: '',
                        chip: {
                          when: pendingCalendarAction.startIso
                            ? (() => {
                                const d = new Date(pendingCalendarAction.startIso);
                                if (Number.isNaN(d.getTime())) return undefined;
                                return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
                              })()
                            : undefined,
                          where: pendingCalendarAction.location ? pendingCalendarAction.location.split(',')[0].trim().slice(0, 24) : undefined,
                        },
                        busy: confirmingCalendar,
                        onApprove: () => { void handleConfirmCalendarAction(); },
                        onEdit: () => setCalendarReviewOpen(true),
                        onDismiss: () => { setCalendarReviewOpen(false); setPendingCalendarAction(null); },
                      }
                    : null
                }
                canRetry={Boolean(lastFailedPrompt)}
                onRetry={handleRetryLastMessage}
                onDismissError={() => {
                  setChatError(null);
                  setLastFailedPrompt(null);
                }}
                onSendMessage={async (t) => {
                  await handleSendMessage(t);
                }}
                onPlaySpeech={playSpeech}
                playingMessageId={playingMessageId}
                onStopSpeech={stopSpeech}
                activeActivity={activeActivity}
                activityLoading={activityLoading}
                onLaunchActivity={handleLaunchActivity}
                onCloseActivity={() => setActiveActivity(null)}
                onStartCall={() => {
                  stopSpeech();
                  setCallOpen(true);
                }}
                onOpenMultiVoice={() => setActiveTab('companion')}
                focusTasks={tasks}
                onToggleFocusTask={(id) =>
                  setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)))
                }
                onOpenTasks={() => setActiveTab('tasks')}
                memoryHighlight={(() => {
                  const facts = memory.facts || [];
                  if (!facts.length) return null;
                  const dayIdx = Math.floor(Date.now() / 86400000) % facts.length;
                  return facts[dayIdx];
                })()}
                onOpenMemory={() => setActiveTab('memory')}
                engine={activeEngine({ routing: engineRouting, online, brainLoaded: brainReady(), fallbackEnabled: onlineFallbackEnabled, budgetOk: canUseOnline() })}
                onOpenEngine={() => setEngineOpen(true)}
                online={online}
                darkMode={darkMode}
                onToggleDark={() => setDarkMode((d) => !d)}
              />
            </div>

            {/* Desktop Daily Snapshot Rail */}
            <aside className="hidden lg:flex lg:col-span-4 flex-col gap-4">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center gap-3.5">
                  <AvatarPortrait
                    src={avatarSrc}
                    name={profile.name}
                    sizeClass="w-14 h-14"
                    roundedClass="rounded-2xl"
                  />
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {profile.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {currentVoiceLabel} · {profile.voiceStyle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setProfile((p) => ({ ...p, autoSpeak: !p.autoSpeak }))
                    }
                    className="min-h-[40px] flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
                  >
                    {profile.autoSpeak ? (
                      <>
                        <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>Auto-Speak On</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="w-4 h-4" />
                        <span>Auto-Speak Off</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('companion')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    Voices
                  </button>
                </div>
              </div>

              {/* Activity & Watch Snapshot */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Activity &amp; Watch
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setDailySection('fitness');
                      setActiveTab('tasks');
                    }}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Link / Log
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Steps</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activitySummary.todaySteps.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Active Min</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activitySummary.todayMinutes}
                    </p>
                  </div>
                </div>
              </div>

              {/* Home Snapshot */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Home Snapshot
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    Manage
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Thermostat</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {thermostat?.targetTemp ?? 70}°F
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 p-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Lights On</p>
                    <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeLights}
                    </p>
                  </div>
                </div>
              </div>

              {/* Open Tasks Snapshot */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Focus Tasks
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setDailySection('tasks');
                      setActiveTab('tasks');
                    }}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    View all
                  </button>
                </div>
                {openTasks.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All caught up for today.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {openTasks.map((t) => (
                      <li
                        key={t.id}
                        className="text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{t.title}</span>
                        {t.dueTime && (
                          <span className="font-mono tabular-nums text-slate-400 shrink-0">
                            {t.dueTime}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'home' && (
          <SmartHomeView
            devices={devices}
            onUpdateDevice={updateDevice}
            onApplyScene={applySmartScene}
          />
        )}

        {activeTab === 'tasks' && (
          <div className="max-w-2xl mx-auto mb-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold">Tasks &amp; Routines</h2>
              <button
                type="button"
                onClick={() => {
                  document.getElementById('my-tasks-top')?.scrollIntoView({ behavior: 'smooth' });
                  window.setTimeout(() => (document.querySelector('input[placeholder^="Add a task"]') as HTMLInputElement | null)?.focus(), 450);
                }}
                className="min-h-[48px] px-4 rounded-full text-sm font-semibold bg-amber-500 text-white dark:text-slate-900 whitespace-nowrap"
              >
                + New Task
              </button>
            </div>
          </div>
        )}
        {activeTab === 'tasks' && renderGf('tasks')}
        {activeTab === 'tasks' && <div id="my-tasks-top" className="h-4" />}
        {activeTab === 'tasks' && (
          <TasksNotesView
            tasks={tasks}
            notes={notes}
            fitnessEntries={activityEntries}
            fitnessGoals={DEFAULT_GOALS}
            initialSection={dailySection}
            onAddTask={addTask}
            onToggleTask={(id) =>
              setTasks((prev) =>
                prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
              )
            }
            onDeleteTask={(id) => setTasks((prev) => prev.filter((t) => t.id !== id))}
            onAddNote={addNote}
            onDeleteNote={(id) => setNotes((prev) => prev.filter((n) => n.id !== id))}
            onAddFitnessEntry={addActivityEntry}
            onImportFitnessEntries={importActivityEntries}
            onDeleteFitnessEntry={(id) =>
              setActivityEntries((prev) => prev.filter((e) => e.id !== id))
            }
            onSyncBridge={syncActivityBridge}
          />
        )}

        {activeTab === 'google' && (
          <GoogleWorkspaceView
            user={user}
            needsAuth={needsAuth}
            isLoggingIn={isLoggingIn}
            authError={authError}
            events={calendarEvents}
            contacts={contacts}
            loadingData={loadingWorkspace}
            dataError={workspaceError}
            onLogin={handleGoogleLogin}
            onLogout={handleGoogleLogout}
            onRefresh={handleRefreshWorkspace}
            onRequestCalendarAction={setPendingCalendarAction}
            onAskAssistantToDraft={(contact) => {
              setActiveTab('assistant');
              handleSendMessage(
                `Draft a friendly message to ${contact.name}${
                  contact.email ? ` (${contact.email})` : contact.phone ? ` (${contact.phone})` : ''
                } checking in.`
              );
            }}
          />
        )}


        {activeTab === 'settings' && (
          <SettingsView
            engineLabel={enginePillLabel({ routing: engineRouting, brainLoaded: brainReady(), brainLabel: brainReady() ? brainModelId() : null, online })}
            routing={engineRouting}
            onRoutingChange={(r) => { setEngineRouting(r); setEngineRoutingState(r); }}
            profile={profile}
            onUpdateProfile={(patch) => setProfile((p) => ({ ...p, ...patch }))}
            googleConnected={!!user}
            onExportData={handleExportData}
            onNavigate={setActiveTab}
            onOpenSkills={() => setActiveTab('skills')}
            onOpenEngine={() => setEngineOpen(true)}
            onOpenHome={() => setAmbientOpen(true)}
            aiSlot={renderGf('settings-ai')}
            learningSlot={renderGf('settings-memory')}
            extrasSlot={renderGf('settings-extras')}
            advancedSlot={<VoiceStudioCard currentMode={mode} onBeforePreview={stopSpeech} />}
          />
        )}
        {activeTab === 'skills' && (
          <SkillsView onBack={() => setActiveTab('settings')} onNavigate={setActiveTab} />
        )}

        {/* Layout F: memory view */}
        {activeTab === 'memory' && (
          <MemoryView
            personaName={profile.name}
            memory={memory}
            busy={memoryBusy}
            online={online}
            onChange={updateMemory}
            onForget={forgetEverything}
            onRefresh={() => void refreshMemory(true)}
          />
        )}

        {/* Stage 7: connectors (web search, Gmail, honest WhatsApp/Facebook notes) */}
        {activeTab === 'connectors' && (
          <ConnectorsView
            online={online}
            onSendToChat={(text) => {
              setActiveTab('assistant');
              void sendRef.current(text);
            }}
          />
        )}

        {activeTab === 'partner' && renderGf('all')}

        {/* Persona tab: her look, tone, voice, personas, story and behavior. Memory lives in Settings. */}
        {activeTab === 'persona' && (
          <PersonaStudioView
            profile={profile}
            avatarSrc={avatarSrc}
            online={online}
            nickname={(partner as { nickname?: string }).nickname || ''}
            onUpdateProfile={(patch) => setProfile((p) => ({ ...p, ...patch }))}
            onRename={(nextName) => setProfile((p) => ({ ...p, name: nextName }))}
            onBeforePreview={stopSpeech}
          />
        )}

        {activeTab === 'companion' && (
          <CompanionSettingsView
            profile={profile}
            avatarSrc={avatarSrc}
            preferences={preferences}
            tasks={tasks}
            devices={devices}
            calendarSummary={calendarEvents.map((ev) => ({
              summary: ev.summary,
              start: ev.start.dateTime || ev.start.date || '',
            }))}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onUpdateProfile={(patch) => setProfile((p) => ({ ...p, ...patch }))}
            onAddPreference={addPreference}
            onRemovePreference={(id) =>
              setPreferences((prev) => prev.filter((p) => p.id !== id))
            }
            onTestVoice={handleTestVoice}
            testingVoice={testingVoice}
            onStartCall={() => {
              stopSpeech();
              setCallOpen(true);
            }}
            onExportData={handleExportData}
            onRequestClearData={() => setConfirmResetOpen(true)}
          />
        )}
      </main>

      {/* Layout B: four bottom tabs only - Chat, Call, Persona, Engine.
          Every other section stays reachable inside Persona. */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[56px] pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-[repeat(5,minmax(0,1fr))] items-stretch"
        aria-label="Mobile navigation"
      >
        {(
          [
            { key: 'chat', label: 'Together', Icon: MessageSquare, tab: 'assistant' as AppTab },
            { key: 'call', label: 'Talk', Icon: Phone, action: () => { stopSpeech(); setCallOpen(true); } },
            { key: 'persona', label: 'Her', Icon: Heart, tab: 'persona' as AppTab },
            { key: 'tasks', label: 'Routines', Icon: CheckSquare, tab: 'tasks' as AppTab },
            { key: 'settings', label: 'Engine', Icon: Cpu, tab: 'settings' as AppTab },
          ] as Array<{ key: string; label: string; Icon: React.ElementType; tab?: AppTab; action?: () => void }>
        ).map(({ key, label, Icon, tab, action }) => {
          const groups: Record<string, AppTab[]> = {
            assistant: ['assistant'],
            persona: ['persona', 'memory', 'partner'],
            tasks: ['tasks'],
            settings: ['settings', 'skills', 'connectors', 'google', 'home', 'companion'],
          };
          const active = tab ? (groups[tab] || [tab]).includes(activeTab) : false;
          return (
            <button
              key={key}
              type="button"
              onClick={() => (tab ? setActiveTab(tab) : action?.())}
              aria-current={active ? 'page' : undefined}
              className={`relative min-h-[56px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {active && (
                <span aria-hidden className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-6 rounded-full bg-indigo-600 dark:bg-indigo-400" />
              )}
              <Icon className="w-5 h-5" />
              <span className="max-w-full truncate text-[10px] leading-tight font-medium tracking-tight">{label}</span>
            </button>
          );
        })}
      </nav>

      {carMode && (
        <CarMode
          personaName={profile.name}
          avatarSrc={avatarSrc}
          mood={herMoodToday().mood}
          speaking={!!playingMessageId}
          listening={handsFree === 'listening' || handsFree === 'awake'}
          onTalk={() => {
            if (handsFree === 'off' || handsFree === 'error') void toggleHandsFree();
            else void playSpeech("I'm listening. Say hey " + profile.name + ' and talk to me.', 'car-hint');
          }}
          onCall={() => {
            stopSpeech();
            setCallOpen(true);
          }}
          onWhatsNext={whatsNext}
          onExit={() => setCarMode(false)}
        />
      )}

      {/* Real-Time Phone Call Conversation Modal (Gemini Live API) */}
      {/* Without the user's own Gemini key, calls run fully on the device. */}
      <OfflineVoiceCall
        open={callOpen && !forceOnlineCall && (!online || !isDirectMode() || !providerKey('google') || liveCallFailed)}
        onSwitchToOnline={online && isDirectMode() && !!providerKey('google') ? () => setForceOnlineCall(true) : undefined}
        name={profile.name}
        avatarSrc={avatarSrc}
        originalPortrait={profile.avatarId === 'original'}
        greeting={(() => {
          const hour = new Date().getHours();
          const daypart = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
          return mode === 'girlfriend' || mode === 'adaptive'
            ? `Good ${daypart}${partner.userNickname ? ` ${partner.userNickname}` : ''}, I missed you. How are you?`
            : `Good ${daypart}, it's ${profile.name}. What can I do for you?`;
        })()}
        onAsk={(text) => sendRef.current(text, { speak: false })}
        onAskStream={(text, opts) =>
          sendRef.current(text, { speak: false, onSentence: opts.onSentence, onToken: opts.onToken })
        }
        onHangUp={handleHangUpCall}
      />
      <LivePhoneCallModal
        open={callOpen && (forceOnlineCall || (online && isDirectMode() && !!providerKey('google') && !liveCallFailed))}
        onUnavailable={() => setLiveCallFailed(true)}
        originalPortrait={profile.avatarId === 'original'}
        profile={profile}
        avatarSrc={avatarSrc}
        mode={mode}
        partner={partner}
        memory={[memoryPrompt(memory), (mode === 'girlfriend' || mode === 'adaptive') ? bondPrompt(bond) : ''].filter(Boolean).join('\n')}
        devices={devices}
        tasks={tasks}
        preferences={preferences}
        activitySummary={activitySummary}
        onUpdateProfile={(patch) => setProfile((p) => ({ ...p, ...patch }))}
        onExecuteAction={(name, args) => executeAssistantAction(name, args)}
        onHangUp={handleHangUpCall}
      />

      {/* Mandatory Google Calendar Mutation Confirmation Dialog */}
      <ConfirmationDialog
        open={Boolean(pendingCalendarAction) && (calendarReviewOpen || activeTab !== 'assistant' || callOpen)}
        title={
          pendingCalendarAction?.type === 'delete'
            ? 'Delete Google Calendar event?'
            : 'Add event to Google Calendar?'
        }
        description={
          pendingCalendarAction?.type === 'delete'
            ? 'This will permanently remove the event from your primary Google Calendar.'
            : needsAuth
              ? 'Confirming will prompt you to sign in with Google and add this event to your primary Google Calendar.'
              : 'Review the event details below before saving to your primary Google Calendar.'
        }
        details={
          pendingCalendarAction
            ? [
                { label: 'Event', value: pendingCalendarAction.summary },
                ...(pendingCalendarAction.startIso
                  ? [
                      {
                        label: 'Starts',
                        value: new Date(pendingCalendarAction.startIso).toLocaleString(),
                      },
                    ]
                  : []),
                ...(pendingCalendarAction.location
                  ? [{ label: 'Location', value: pendingCalendarAction.location }]
                  : []),
                ...(pendingCalendarAction.attendeeEmail
                  ? [{ label: 'Guest', value: pendingCalendarAction.attendeeEmail }]
                  : []),
              ]
            : []
        }
        confirmLabel={
          pendingCalendarAction?.type === 'delete' ? 'Delete Event' : 'Save to Calendar'
        }
        destructive={pendingCalendarAction?.type === 'delete'}
        loading={confirmingCalendar}
        onConfirm={handleConfirmCalendarAction}
        onCancel={() => { setCalendarReviewOpen(false); setPendingCalendarAction(null); }}
      />

      {/* Stage 8: ambient screensaver (mockups: full-screen living avatar) */}
      <AmbientMode
        open={ambientOpen}
        personaName={profile.name}
        avatarSrc={avatarSrc}
        nextUp={(() => {
          const next = tasks.find((t) => !t.completed && (t.dueTime || t.dueDate)) || tasks.find((t) => !t.completed);
          return next ? `${next.dueTime ? `${next.dueTime} · ` : ''}${next.title}` : null;
        })()}
        onGesture={(expr) => reactFace(expr)}
        onClose={() => setAmbientOpen(false)}
        onOpenChat={() => { setAmbientOpen(false); setActiveTab('assistant'); }}
        onOpenCall={() => { setAmbientOpen(false); stopSpeech(); setCallOpen(true); }}
        night={darkMode || new Date().getHours() >= 21 || new Date().getHours() < 6}
      />

      {/* P4.17 + layout E: AI Engine bottom sheet */}
      <EngineSheet
        open={engineOpen}
        personaName={profile.name}
        online={online}
        routing={engineRouting}
        onRoutingChange={(r) => {
          setEngineRouting(r);
          setEngineRoutingState(r);
        }}
        onClose={() => setEngineOpen(false)}
      />

      {/* P2.6: "Memory updated" pill - inspect or delete what was just learned */}
      {memoryPill && (
        <div
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] flex items-center gap-2 rounded-full bg-slate-900 dark:bg-slate-800 text-white text-xs pl-4 pr-1.5 py-1.5 shadow-xl border border-white/10"
          role="status"
        >
          <span className="truncate max-w-[55vw]">Memory updated: {memoryPill.text}</span>
          <button
            type="button"
            className="min-h-[36px] px-3 rounded-full bg-white/10 hover:bg-white/20 font-medium whitespace-nowrap"
            onClick={() => {
              setMemoryPill(null);
              setActiveTab('partner');
            }}
          >
            Inspect
          </button>
          <button
            type="button"
            className="min-h-[36px] px-3 rounded-full bg-white/10 hover:bg-rose-600 font-medium whitespace-nowrap"
            onClick={() => {
              if (memoryPill.fact) {
                const fact = memoryPill.fact;
                setMemory((cur) => ({ ...cur, facts: cur.facts.filter((f) => f !== fact) }));
              }
              if (memoryPill.prefKey) deletePref(memoryPill.prefKey);
              setMemoryPill(null);
            }}
          >
            Delete
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            className="min-h-[36px] px-2 text-white/70"
            onClick={() => setMemoryPill(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* P5.27: Post-call sheet - next step after hanging up */}
      {postCall && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm"
          role="dialog"
          aria-label="Call ended"
          onClick={() => setPostCall(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-5 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
            <h3 className="font-display font-semibold text-base">Call ended</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              A short summary was added to your chat. What next?
            </p>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                className="min-h-[48px] w-full rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
                onClick={() => {
                  addTask({
                    title: postCall.lastUserLine
                      ? `Follow up on call: ${postCall.lastUserLine.slice(0, 80)}`
                      : `Follow up on call with ${profile.name}`,
                    category: 'Personal',
                    priority: 'medium',
                    dueDate: '',
                    dueTime: '',
                    isReminder: false,
                  });
                  setPostCall(null);
                  setActiveTab('tasks');
                }}
              >
                Create Daily Task
              </button>
              <button
                type="button"
                className="min-h-[48px] w-full rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                onClick={() => {
                  setPostCall(null);
                  setActiveTab('assistant');
                }}
              >
                Continue in Chat
              </button>
              <button
                type="button"
                className="min-h-[48px] w-full rounded-xl text-sm text-slate-500 dark:text-slate-400"
                onClick={() => setPostCall(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Memory Reset Confirmation Dialog */}
      <ConfirmationDialog
        open={confirmResetOpen}
        title="Reset conversation & learned memory?"
        description="This clears your saved preferences and chat history stored locally on this device. Your tasks, notes, and smart home settings will remain."
        confirmLabel="Clear Memory"
        destructive
        onConfirm={handleResetMemory}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
        }
