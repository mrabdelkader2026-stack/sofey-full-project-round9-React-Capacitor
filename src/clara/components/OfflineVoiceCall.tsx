import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Mic, MicOff, PhoneOff, Settings, Volume2, AudioLines, X } from 'lucide-react';
import { AvatarPortrait } from './AvatarPortrait';
import { StageBackground } from './StageBackground';

const originalHaloMask = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="941" height="1672" preserveAspectRatio="none"><path fill="white" fill-rule="evenodd" d="M 0 0 H 100 V 100 H 0 Z M 44 2.4 C 36 2.8 29 5.8 24 9.8 C 18 15 17 20 16.5 25.5 C 16 32 15 37 12.5 43 C 11.8 46 9.2 48.8 7.2 52 C 5.2 56 7 65 6.5 74 C 5.8 82 7.4 90 9 100 H 98 C 95.5 95 94 91 91 86 C 89 78 90.2 69 91.5 62 C 92.7 54 89.3 48 84 45.3 C 80 43.7 77 43 75.2 41.4 C 76.8 36 72 32 72 28 C 72.8 21 70.8 16 66.9 11 C 63.5 6 55.7 2.2 44 2.4 Z"/></svg>')}")`;
import { listenOnce, stopListening } from '../lib/listenOnce';
import { speakOnDevice, stopDeviceSpeech } from '../lib/deviceSpeech';
import { splitForTts } from '../lib/speechText';
import { setSpeaking } from '../lib/looks';
import { holdHandsFree, handsFreeIdle } from '../lib/handsFree';
import { canInterrupt, runCallLoop, type CallLoopHandle } from '../lib/callLoop';
import { isLikelyEcho, startBargeProbe } from '../lib/bargeIn';
import { resetAudioFocus } from '../lib/audioFocus';
import {
  describeTiming,
  nowMs,
  recordBargeLatency,
  recordFirstAudio,
  saveTimingReport,
  setTimingEnabled,
  timingEnabled,
} from '../lib/voiceTiming';
import { clearCallSession, newCallId, restorableCallSession, saveCallSession, type CallSessionState } from '../lib/callSession';
import { voiceFromCall } from '../lib/voicePhase';
import type { LiveTranscriptEntry } from '../types';

type Phase = 'starting' | 'listening' | 'thinking' | 'speaking' | 'error';

/** Isolated 1s timer leaf: ticking re-renders only this span, not the call screen. */
const CallTimer: React.FC<{ startedAt: number; running: boolean }> = ({ startedAt, running }) => {
  const [elapsed, setElapsed] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  useEffect(() => {
    setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    if (!running) return;
    const t = window.setInterval(() => {
      if (!document.hidden) setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(t);
  }, [startedAt, running]);
  const label = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  return <bdi dir="ltr" className="sofey-ltr">{label}</bdi>;
};
const LABEL: Record<Phase, string> = {
  starting: 'Connecting…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Voice problem',
};

const LISTEN_TIMEOUT_MS = 12000;
const LISTEN_GRACE_MS = 1500;
/** How often the call state is written to storage while it runs (a kill gives no warning). */
const SESSION_WRITE_MS = 300;

/**
 * listenOnce with a ceiling, so a recogniser start the system dropped can never
 * freeze the call on "Listening". On timeout we ask it to stop (which makes a real
 * recogniser deliver what it heard so far) and give it a short grace before giving up.
 */
async function listenWithTimeout(lang: string): Promise<string> {
  const p = listenOnce(lang);
  p.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), LISTEN_TIMEOUT_MS); });
  try {
    const first = await Promise.race([p, timeout]);
    if (first !== 'timeout') return first;
    void stopListening();
    const late = await Promise.race([p, new Promise<string>((r) => setTimeout(() => r(''), LISTEN_GRACE_MS))]).catch(() => '');
    return late;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Hands-free voice call that needs no server: listen -> Sofey answers (on-device
 * model first) -> phone voice speaks sentence by sentence -> listen again, until
 * you hang up. Talking over her cuts her off (barge-in) where the phone allows it,
 * and the speaker button always does. Mute pauses the mic, never her.
 *
 * A call that is killed with the app comes back paused, with its conversation,
 * and waits for Resume: a restored call must never hold the microphone.
 */
export const OfflineVoiceCall: React.FC<{
  open: boolean;
  name: string;
  avatarSrc: string | null;
  originalPortrait?: boolean;
  greeting: string;
  onAsk: (text: string, onToken?: (soFar: string) => void, signal?: AbortSignal) => Promise<string | undefined>;
  onHangUp: (transcript: LiveTranscriptEntry[]) => void;
  onOpenBackground?: () => void;
  backgroundLabel?: string;
}> = ({ open, name, avatarSrc, originalPortrait, greeting, onAsk, onHangUp, onOpenBackground, backgroundLabel }) => {
  const [phase, setPhase] = useState<Phase>('starting');
  const [lastHeard, setLastHeard] = useState('');
  const [lastSaid, setLastSaid] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [callLanguage, setCallLanguage] = useState(() => {
    try { return localStorage.getItem('clara_call_language') || (navigator.language || 'en-US'); } catch { return navigator.language || 'en-US'; }
  });
  const alive = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const transcriptRef = useRef<LiveTranscriptEntry[]>([]);
  const languageRef = useRef(callLanguage);
  languageRef.current = callLanguage;
  const askRef = useRef(onAsk);
  askRef.current = onAsk;
  const hangUpRef = useRef(onHangUp);
  hangUpRef.current = onHangUp;

  const loopRef = useRef<CallLoopHandle | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);
  // The greeting is frozen when the call opens. App.tsx builds it inline, so a
  // parent re-render with a different string must not restart the call.
  const greetingRef = useRef(greeting);
  // Bumped to restart the loop on the same open call (retry, language change after an error).
  // It only forces a restart: the greeting is gated by greetedRef below, so restarting never
  // repeats it. Do not "clean this up" by dropping it from the effect deps (StrictMode bug).
  const [attempt, setAttempt] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  // True once this open cycle has started its first loop (and so spoken the greeting).
  const greetedRef = useRef(false);

  /* ---------------- a call that survived a kill ---------------- */

  // Read once, on the first render with the call open. A restored call is shown
  // paused: no loop, no recogniser, no hold on the mic until the user resumes.
  const restoredInit = useRef<CallSessionState | null | undefined>(undefined);
  if (restoredInit.current === undefined) restoredInit.current = open ? restorableCallSession() : null;
  const [restored, setRestored] = useState<CallSessionState | null>(restoredInit.current ?? null);
  const [resumePending, setResumePending] = useState<boolean>(Boolean(restoredInit.current));
  const sessionIdRef = useRef<string>(restoredInit.current?.id || newCallId());
  const startedAtRef = useRef<number>(restoredInit.current?.startedAt || Date.now());
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;
  const saveTimer = useRef<number | null>(null);
  const lastSaveAt = useRef(0);
  // When the user tapped (call open / resume) — the start of the first-audio measurement.
  const firstAudioFrom = useRef<number | null>(null);

  /* ---------------- barge-in + timing status (shown in the call sheet) ---------------- */

  const [bargeState, setBargeState] = useState<'unknown' | 'on' | 'tap-only'>('tap-only');
  const [timingOn, setTimingOn] = useState(() => timingEnabled());
  const [timingLine, setTimingLine] = useState(() => describeTiming());
  const [timingPath, setTimingPath] = useState<string | null>(null);
  const [timingText, setTimingText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      greetedRef.current = false; // a real close: the next open greets again
      setRestored(null);
      setResumePending(false);
      setTimingPath(null);
      setTimingText(null);
      // The next open is a new call, not the one that just ended.
      restoredInit.current = null;
      sessionIdRef.current = newCallId();
      startedAtRef.current = Date.now();
      return;
    }
    greetingRef.current = greeting;
    transcriptRef.current = [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /**
   * Write the call to storage, throttled. Called on every transcript line, phase
   * change, mute and language change, so a process kill loses at most the last
   * few hundred milliseconds.
   */
  const persistCall = () => {
    const write = () => {
      saveTimer.current = null;
      lastSaveAt.current = Date.now();
      saveCallSession({
        id: sessionIdRef.current,
        open: true,
        phase: phaseRef.current,
        voicePhase: voiceFromCall(phaseRef.current),
        lang: languageRef.current,
        muted: mutedRef.current,
        startedAt: startedAtRef.current,
        transcript: transcriptRef.current.map((t) => ({ role: t.role, text: t.text })),
      });
    };
    if (saveTimer.current !== null) return;
    const since = Date.now() - lastSaveAt.current;
    if (since >= SESSION_WRITE_MS) write();
    else saveTimer.current = window.setTimeout(write, SESSION_WRITE_MS - since);
  };

  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
  }, []);

  useEffect(() => {
    if (!open) return;
    alive.current = true;
    // A restored call is only being displayed: it must not touch the mic at all.
    if (resumePending) {
      // A call that is only being displayed is not a running call: nothing here
      // may hold the microphone or keep hands-free parked.
      alive.current = false;
      // Resuming continues the conversation; it does not greet the user again.
      greetedRef.current = true;
      const s = restored;
      if (s) {
        transcriptRef.current = s.transcript.map((t, i) => ({ id: `restored-${i}-${t.role}`, role: t.role, text: t.text }));
        const lastUser = [...s.transcript].reverse().find((t) => t.role === 'user');
        const lastHer = [...s.transcript].reverse().find((t) => t.role === 'assistant');
        if (lastUser) setLastHeard(lastUser.text);
        if (lastHer) setLastSaid(lastHer.text);
        setMuted(Boolean(s.muted));
        startedAtRef.current = s.startedAt;
      }
      return;
    }
    // Own the one Android recogniser for the whole call: hands-free is parked until hang-up.
    const releaseHold = holdHandsFree('call');
    let parked = false;
    // Set by the loop's own silence count (see onSilence below); spoken before the next listen.
    let nudgePending = false;
    let partialCaption = '';
    let partialTimer: number | null = null;
    const FALLBACK = "Sorry, I didn't catch that. Say it again?";
    const NUDGE = "I'm still here whenever you want to talk.";
    const remember = (role: 'user' | 'assistant', text: string) => {
      const clean = text.trim();
      if (!clean) return;
      transcriptRef.current = [
        ...transcriptRef.current,
        { id: `call-${Date.now()}-${role}`, role, text: clean },
      ];
      persistCall();
    };
    // The language is the full BCP-47 tag (en-US, ar-EG, ...), read fresh every turn.
    const speakChunk = (chunk: string) => {
      if (firstAudioFrom.current !== null) {
        recordFirstAudio(firstAudioFrom.current, nowMs());
        firstAudioFrom.current = null;
      }
      return speakOnDevice(chunk, { language: languageRef.current });
    };
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // Start in a microtask. React StrictMode mounts, cleans up and mounts again in one
    // synchronous pass; the cleanup cancels the first start, so the greeting is spoken once.
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      // Greet once per open cycle; retries and language restarts do not repeat it.
      const opening = greetedRef.current ? '' : greetingRef.current;
      greetedRef.current = true;
      setError(null);
      setPhase('starting');
      firstAudioFrom.current = nowMs();
      if (opening) {
        setLastSaid(opening);
        remember('assistant', opening);
      }
      loopRef.current = runCallLoop({
        lang: languageRef.current,
        opening,
        // Barge-in OFF by default: Android has one recogniser, and a partial-
        // results probe sharing it with listenOnce churns ERROR_CLIENT/BUSY.
        // Tap-to-interrupt (dock button) is the default; probe stays opt-in.
        bargeIn: false,
        bargeProbe: ({ onSpeech, onUnavailable }) => {
          const probe = startBargeProbe({
            lang: languageRef.current,
            onSpeech,
            onUnavailable: (reason) => {
              setBargeState('tap-only');
              onUnavailable?.(reason);
            },
          });
          if (!probe.available) setBargeState('tap-only');
          else setBargeState((s) => (s === 'tap-only' ? s : 'on'));
          return probe;
        },
        isEcho: isLikelyEcho,
        onBargeUnavailable: () => setBargeState('tap-only'),
        // Mute here means "mic off": the loop waits instead of listening. She is never silenced by it.
        isMuted: () => false,
        listen: async () => {
          while (alive.current && mutedRef.current) await sleep(250);
          if (!alive.current) return '';
          // Speak the nudge before the mic opens, so she never hears herself.
          if (nudgePending) {
            nudgePending = false;
            setLastSaid(NUDGE);
            remember('assistant', NUDGE);
            setSpeaking(true);
            try { await speakChunk(NUDGE); } finally { setSpeaking(false); }
            // Same 400 ms settle as the loop: never open the mic on the nudge tail.
            await sleep(400);
            if (!alive.current) return '';
          }
          if (!parked) {
            // Wait for hands-free to finish parking before touching the one recogniser.
            await handsFreeIdle();
            parked = true;
            if (!alive.current) return '';
          }
          const heard = await listenWithTimeout(languageRef.current);
          if (!alive.current || mutedRef.current) return '';
          return heard;
        },
        stopListening: () => { void stopListening(); },
        // The loop owns the silence count: it sees both an empty result and a "no match"
        // error, which is how Android usually reports "nobody said anything". Nudge on
        // every third silent turn. There is no second counter in this component.
        onSilence: (consecutive) => {
          if (consecutive % 3 === 0) nudgePending = true;
        },
        ask: async (text, onToken, signal) => {
          try {
            return (await askRef.current(text, onToken, signal)) || FALLBACK;
          } catch (e) {
            // Interrupt/hang-up aborts generation: propagate so the loop
            // discards queued clauses instead of speaking the fallback.
            if ((e as Error)?.name === 'AbortError') throw e;
            return FALLBACK;
          }
        },
        speak: speakChunk,
        stopSpeaking: (reason) => {
          // The barge-in number the handoff asks for: first speech callback ->
          // audio actually stopped (the platform's own stop() resolving).
          const detected = nowMs();
          const stopped = stopDeviceSpeech();
          if (reason === 'barge') {
            void stopped.then(() => recordBargeLatency(detected, nowMs())).catch(() => undefined);
          }
        },
        split: splitForTts,
        maxChunk: 220,
        onPhase: (next, detail) => {
          setPhase(next);
          setSpeaking(next === 'speaking');
          if (next === 'error') setError(detail || 'Voice call failed.');
          else if (next === 'listening') setError(null);
          persistCall();
        },
        onHeard: (text) => {
          setLastHeard(text);
          remember('user', text);
        },
        onReplyPartial: (soFar) => {
          // Streamed GGUF caption, batched to ~55 ms so token rate never
          // re-renders the call screen per token.
          partialCaption = soFar;
          if (partialTimer === null) {
            partialTimer = window.setTimeout(() => {
              partialTimer = null;
              if (alive.current) setLastSaid(partialCaption);
            }, 55);
          }
        },
        onReply: (text) => {
          if (partialTimer !== null) { window.clearTimeout(partialTimer); partialTimer = null; }
          partialCaption = '';
          setLastSaid(text);
          remember('assistant', text);
        },
      });
    };
    queueMicrotask(start);
    return () => {
      cancelled = true;
      if (partialTimer !== null) { window.clearTimeout(partialTimer); partialTimer = null; }
      // Hang-up mid-reply: keep what she had already said in the transcript.
      if (partialCaption.trim()) remember('assistant', partialCaption);
      partialCaption = '';
      releaseHold();
      alive.current = false;
      loopRef.current?.stop();
      loopRef.current = null;
      void stopListening();
      void stopDeviceSpeech();
      setSpeaking(false);
      // A probe still open at teardown would otherwise leave her voice ducked.
      resetAudioFocus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, attempt, resumePending]);

  // Unmuting mid-listen restarts the recognizer cleanly; muting stops it.
  useEffect(() => {
    if (!open) return;
    if (muted) void stopListening();
    persistCall();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muted, open]);

  // Halo: rAF only while listening/speaking and visible; writes a CSS var,
  // never React state. Idle/hidden/reduced-motion = static ring, zero rAF.
  useEffect(() => {
    const el = haloRef.current;
    const live = open && !resumePending && (phase === 'listening' || phase === 'speaking');
    if (!el) return;
    if (!live || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.style.setProperty('--halo', phase === 'speaking' ? '0.55' : '0.15');
      return;
    }
    let raf = 0;
    let stopped = false;
    const tick = (t: number) => {
      if (stopped) return;
      const v = 0.5 + 0.5 * Math.sin(t / (phase === 'speaking' ? 420 : 900));
      el.style.setProperty('--halo', v.toFixed(3));
      raf = window.requestAnimationFrame(tick);
    };
    const onVis = () => {
      window.cancelAnimationFrame(raf);
      if (!document.hidden && !stopped) raf = window.requestAnimationFrame(tick);
    };
    if (!document.hidden) raf = window.requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [open, phase, resumePending]);

  // Keep the newest caption line in view inside its capped slot.
  useEffect(() => {
    const el = captionRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastHeard, lastSaid, phase]);

  if (!open) return null;

  const paused = resumePending;

  const interrupt = () => {
    loopRef.current?.interrupt();
  };

  const hangUp = () => {
    // Silence her and the recogniser first, then hand over the transcript.
    alive.current = false;
    loopRef.current?.stop();
    loopRef.current = null;
    void stopListening();
    void stopDeviceSpeech();
    setSpeaking(false);
    clearCallSession();
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    hangUpRef.current(transcriptRef.current);
  };
  const retry = () => setAttempt((a) => a + 1);

  /** Resume a restored call: from here on it is a real call again, and it saves again. */
  const resume = () => {
    firstAudioFrom.current = nowMs();
    setRestored(null);
    setResumePending(false);
    setAttempt((a) => a + 1);
  };

  const toggleTiming = (on: boolean) => {
    setTimingEnabled(on);
    setTimingOn(on);
    setTimingLine(describeTiming());
  };

  const saveTimings = async () => {
    const res = await saveTimingReport();
    setTimingPath(res.path);
    setTimingText(res.path ? null : res.text);
    setTimingLine(describeTiming());
  };

  const stateLabel = paused ? 'Paused' : muted ? 'Muted' : phase === 'listening' ? 'Listening' : phase === 'speaking' ? 'Speaking' : phase === 'thinking' ? 'Thinking' : phase === 'error' ? 'Issue' : 'Connecting';
  const stateColor = phase === 'error' ? '#E5484D' : paused || muted ? '#A89B8E' : phase === 'thinking' ? '#C9BBA9' : '#E2923E';
  // Single-language captions: the most recent line, whoever said it.
  const showHer = phase === 'speaking' || !lastHeard;
  const capText = showHer ? lastSaid : lastHeard;
  const capWho = showHer ? name : 'You';
  const isAr = /[\u0600-\u06FF]/.test(capText || '');
  const setLang = (code: string) => {
    setCallLanguage(code);
    try { localStorage.setItem('clara_call_language', code); } catch {}
    persistCall();
    // A dead (error) screen restarts in the new language instead of staying dead.
    if (phase === 'error') setAttempt((a) => a + 1);
  };
  const enOn = callLanguage.startsWith('en');
  const arOn = callLanguage.startsWith('ar');
  const dockBtn = 'sofey-press sofey-call-btn shrink-0';
  const pillTitle = paused ? 'Paused' : muted ? 'Muted' : phase === 'listening' ? 'Listening...' : phase === 'speaking' ? 'Speaking...' : phase === 'thinking' ? 'Thinking...' : phase === 'error' ? 'Voice problem' : 'Connecting...';
  const pillSub = paused ? 'Tap Resume when you are ready' : muted ? 'Your microphone is off' : phase === 'listening' ? `${name} is listening` : phase === 'speaking' ? `${name} is speaking` : phase === 'thinking' ? `${name} is thinking of a reply` : phase === 'error' ? 'Tap Try again below' : 'Opening the microphone';
  const restoredLines = restored ? restored.transcript.slice(-4) : [];

  return (
    <div className="sofey-call fixed inset-0 z-[70]" role="dialog" aria-label={`Voice call with ${name}`}>
      <StageBackground />
      {/* Header row */}
      <div className="relative z-10 px-4 pt-[max(14px,env(safe-area-inset-top))] pb-2 flex items-start justify-between gap-2">
        <button type="button" onClick={hangUp} aria-label="Back (ends the call)" className="sofey-press w-12 h-12 shrink-0 rounded-full grid place-items-center bg-[#0B1026]/55 border border-white/25 text-white">
          <ChevronLeft className="w-5 h-5 rtl:rotate-180" />
        </button>
        <div className="flex min-w-0 flex-col items-center gap-1.5 pt-0.5">
          <h2 className="max-w-full truncate text-2xl font-display font-bold text-white leading-none sofey-on-scene">{name}</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1026]/55 border border-white/25 px-3 py-1 text-xs text-white">
            <span className={`w-2 h-2 rounded-full ${phase === 'listening' || phase === 'speaking' ? 'sofey-state-live' : ''}`} style={{ background: stateColor }} aria-hidden="true" />
            <span>Voice Call</span>
            <span aria-hidden="true">·</span>
            <CallTimer key={`${paused ? 'paused' : 'live'}-${attempt}`} startedAt={startedAtRef.current} running={!paused} />
            <span aria-hidden="true">·</span>
            <span>{stateLabel}</span>
          </span>
        </div>
        <button type="button" onClick={() => { setTimingLine(describeTiming()); setSheetOpen(true); }} aria-label="Call settings" className="sofey-press w-12 h-12 shrink-0 rounded-full grid place-items-center bg-[#0B1026]/55 border border-white/25 text-white">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {/* Stage row: glowing blue voice ring over the full-bleed scene.
          Listening shows the mic in the ring (reference 2); speaking /
          thinking shows her portrait inside the halo ring (reference 4). */}
      <div className="sofey-call-stage relative z-10" aria-hidden="true">
        <div ref={haloRef} className="sofey-voice-ring">
          {phase === 'speaking' || phase === 'thinking' ? (
            <div className="absolute inset-[7%] overflow-hidden rounded-full border-2 border-white/70">
              <AvatarPortrait src={avatarSrc} name={name} sizeClass="w-full h-full" roundedClass="rounded-none" />
            </div>
          ) : (
            <span className="grid h-[38%] w-[38%] place-items-center rounded-full bg-white text-[#2563EB] shadow-[0_10px_30px_rgba(37,99,235,0.45)]">
              {muted ? <MicOff className="h-1/2 w-1/2" /> : <Mic className="h-1/2 w-1/2" />}
            </span>
          )}
        </div>
      </div>

      {/* Caption row: reserved slot, capped, scrolls internally; dock never moves */}
      <div className="relative z-10 px-4 pb-2.5 space-y-2.5">
        <div className="sofey-status-pill mx-auto w-fit max-w-full px-6 py-2.5" role="status">
          <p className="text-lg font-display font-bold leading-tight">{pillTitle}</p>
          <p className="text-xs text-white/85">{pillSub}</p>
        </div>
        {paused && (
          <div role="status" className="rounded-[20px] bg-[#0B1026]/70 border border-white/25 px-3.5 py-2.5 text-xs text-white">
            <p className="font-semibold">Call restored</p>
            <p className="mt-0.5 text-white/80">The app closed while this call was open. Nothing is listening until you tap Resume.</p>
            {restoredLines.length > 0 && (
              <ul className="mt-2 space-y-1">
                {restoredLines.map((t, i) => (
                  <li key={`${i}-${t.role}`} dir="auto" className="sofey-caption-ar text-[12px] text-[#E8DCCB]">
                    <span className="text-[#F0B070]">{t.role === 'user' ? 'You' : name}: </span>
                    {t.text}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex gap-2">
              <button type="button" onClick={resume} className="sofey-press min-h-[48px] px-5 rounded-full bg-[#F97316] text-sm font-semibold text-white">Resume</button>
              <button type="button" onClick={hangUp} className="sofey-press min-h-[48px] px-5 rounded-full bg-[#0B1026]/60 border border-white/30 text-sm text-white">End call</button>
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-[var(--sofey-radius-card)] bg-[#2A1414] border border-[#5C2326] px-3.5 py-2.5 text-xs text-[#F3C2C4] text-center">
            <p>{error}</p>
            {phase === 'error' && (
              <button type="button" onClick={retry} className="sofey-press mt-2 min-h-[48px] px-5 rounded-full bg-[#F97316] text-sm font-semibold text-white">Try again</button>
            )}
          </div>
        )}
        {!paused && (
          <div ref={captionRef} className="sofey-call-caption px-4 py-3" aria-live="polite">
            {capText ? (
              <>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">{capWho}</p>
                <p
                  dir={isAr ? 'rtl' : 'auto'}
                  lang={isAr ? 'ar' : undefined}
                  className={`sofey-caption-ar mt-1 text-[16px] ${isAr ? 'text-[#FFD9A8]' : 'text-white'}`}
                >
                  {capText}
                </p>
              </>
            ) : (
              <p className="py-2 text-center text-xs text-white/75">Captions appear here as you talk.</p>
            )}
          </div>
        )}
      </div>

      {/* Dock row: Mute / End / Speaker (reference), secondary EN/AR + VAD,
          then the Background card opening the ambience sheet. */}
      <div className="relative z-10 px-4 pb-[max(14px,env(safe-area-inset-bottom))] space-y-3">
        <div className="mx-auto flex max-w-md items-end justify-center gap-10">
          <span className="flex flex-col items-center gap-1.5">
            <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={muted} className={`${dockBtn} ${muted ? '!bg-[#F97316] !text-white' : ''}`}>
              {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
            </button>
            <span className="text-xs font-medium text-white sofey-on-scene">Mute</span>
          </span>
          <span className="flex flex-col items-center gap-1.5">
            <button type="button" onClick={hangUp} aria-label="Hang up" style={{ background: '#E11D2E' }} className="sofey-press grid h-[76px] w-[76px] shrink-0 place-items-center rounded-full text-white shadow-[0_12px_32px_rgba(225,29,46,0.5)]">
              <PhoneOff className="w-8 h-8" />
            </button>
            <span className="text-xs font-medium text-white sofey-on-scene">End</span>
          </span>
          <span className="flex flex-col items-center gap-1.5">
            <button type="button" onClick={interrupt} disabled={paused || !canInterrupt(phase)} aria-label="Interrupt her" title="Speaker: tap to stop her mid-reply" className={dockBtn}>
              <Volume2 className="w-6 h-6" />
            </button>
            <span className="text-xs font-medium text-white sofey-on-scene">Speaker</span>
          </span>
        </div>
        <div className="mx-auto flex max-w-md items-center justify-between gap-2">
          <div className="flex shrink-0 rounded-full bg-[#0B1026]/60 border border-white/25 p-0.5 text-[11px] font-semibold" role="group" aria-label="Call language">
            <button type="button" aria-pressed={enOn} onClick={() => setLang('en-US')} className={`min-h-[40px] min-w-[44px] rounded-full ${enOn ? 'bg-white text-[#1D4ED8]' : 'text-white/80'}`}>EN</button>
            <button type="button" aria-pressed={arOn} onClick={() => setLang('ar-EG')} className={`min-h-[40px] min-w-[44px] rounded-full ${arOn ? 'bg-white text-[#1D4ED8]' : 'text-white/80'}`}>AR</button>
          </div>
          <div className="relative flex items-center gap-1.5 rounded-full bg-[#0B1026]/60 border border-white/25 px-3 py-2 text-white" role="img" aria-label="Hands-free listening" title="Hands-free: she listens again after each reply. Tap Speaker to stop her.">
            <AudioLines className="w-4 h-4" />
            <span className="text-[10px] font-bold">VAD</span>
          </div>
        </div>
        {onOpenBackground && (
          <button
            type="button"
            onClick={onOpenBackground}
            aria-label={`Background: ${backgroundLabel || 'Dancing Together'}. Change background`}
            className="sofey-press mx-auto flex w-full max-w-md items-center gap-3 rounded-[20px] bg-[#0B1026]/65 border border-white/25 px-4 py-3 text-start text-white"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-white/70">Background</span>
              <span className="block truncate text-[15px] font-bold">{backgroundLabel || 'Dancing Together'}</span>
            </span>
            <ChevronRight className="w-5 h-5 shrink-0 text-white/80" aria-hidden="true" />
          </button>
        )}
      </div>

      {sheetOpen && (
        <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/70" onClick={() => setSheetOpen(false)}>
          <div className="max-h-[85%] overflow-y-auto rounded-t-[28px] border-t border-[#3A2E24] bg-[#1E1814] px-5 pt-4 pb-[max(24px,env(safe-area-inset-bottom))] space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F5EFE8]">Call settings</h3>
              <button type="button" onClick={() => setSheetOpen(false)} aria-label="Close" className="sofey-press grid h-12 w-12 place-items-center rounded-full bg-[#261F1A] border border-[#3A2E24]"><X className="w-4 h-4" /></button>
            </div>
            <label className="text-xs text-[#E8DCCB] flex items-center justify-between gap-3">
              Call language
              <select value={callLanguage} onChange={(e) => setLang(e.target.value)} className="min-h-[48px] rounded-lg border border-[#3A2E24] bg-[#261F1A] px-2 py-1 text-[#F5EFE8]">
                <option className="text-slate-900" value="en-US">English</option>
                <option className="text-slate-900" value="ar-EG">العربية (مصرى)</option>
                <option className="text-slate-900" value="ar-SA">العربية</option>
                <option className="text-slate-900" value="fr-FR">Français</option>
              </select>
            </label>
            <p className="text-[11px] text-[#C9BBA9]">On-device engine. Works offline and uses your phone's installed speech services. Captions show one language, as spoken. Tap Interrupt to stop her mid-reply; she listens again after each reply.</p>
            <div className="rounded-xl border border-[#3A2E24] bg-[#261F1A] px-3 py-2.5 space-y-1.5">
              <p className="text-[11px] text-[#E8DCCB]">
                Talk-over: <span className="font-semibold text-[#F5EFE8]">{bargeState === 'tap-only' ? 'tap only on this phone' : bargeState === 'on' ? 'on' : 'not tried yet'}</span>
              </p>
              <label className="flex min-h-[48px] items-center justify-between gap-3 text-[11px] text-[#E8DCCB]">
                Record voice timings (debug)
                <input type="checkbox" checked={timingOn} onChange={(e) => toggleTiming(e.target.checked)} aria-label="Record voice timings" className="h-5 w-5" />
              </label>
              <p className="text-[11px] text-[#C9BBA9]">{timingLine}</p>
              <button type="button" onClick={saveTimings} className="sofey-press min-h-[48px] px-3 rounded-full border border-[#3A2E24] bg-[#1E1814] text-[11px] font-semibold text-[#F5EFE8]">Save timing file</button>
              {timingPath && <p className="text-[11px] text-[#F0B070]">Saved to {timingPath}</p>}
              {timingText && (
                <textarea readOnly value={timingText} aria-label="Voice timing report" className="h-28 w-full rounded-lg border border-[#3A2E24] bg-[#120E0B] p-2 text-[10px] text-[#E8DCCB]" />
              )}
              <p className="text-[10px] text-[#A89B8E]">Recorded, not claimed: the numbers are what the app can see from JavaScript. Judge the pass lines on the phone.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
