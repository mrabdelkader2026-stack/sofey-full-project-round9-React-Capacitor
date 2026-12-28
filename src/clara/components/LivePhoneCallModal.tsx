// @ts-nocheck -- ported verbatim from the original Clara app
import { openLiveSocket } from '../lib/backend';
import { boostChain, toCallSpeaker, toMediaSpeaker } from '../lib/audioOut';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Settings,
  Sparkles,
  Volume2,
  AudioLines,
  X,
} from 'lucide-react';
import { parseReminder } from '../lib/offlineCompanion';
import { handsFreeParked, holdHandsFree } from '../lib/handsFree';
import { directAi } from '../lib/directApi';
import { VOICE_OPTIONS, VOICE_STYLE_PRESETS } from '../data/defaults';
import {
  AssistantMode,
  CompanionProfile,
  LearnedPreference,
  LiveTranscriptEntry,
  SmartDevice,
  TaskItem,
  PartnerSettings,
  VoiceName,
  VoiceStylePreset,
} from '../types';
import { AvatarPortrait } from './AvatarPortrait';
import { getLookId } from '../lib/looks';

const originalHaloMask = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="941" height="1672" preserveAspectRatio="none"><path fill="white" fill-rule="evenodd" d="M 0 0 H 100 V 100 H 0 Z M 44 2.4 C 36 2.8 29 5.8 24 9.8 C 18 15 17 20 16.5 25.5 C 16 32 15 37 12.5 43 C 11.8 46 9.2 48.8 7.2 52 C 5.2 56 7 65 6.5 74 C 5.8 82 7.4 90 9 100 H 98 C 95.5 95 94 91 91 86 C 89 78 90.2 69 91.5 62 C 92.7 54 89.3 48 84 45.3 C 80 43.7 77 43 75.2 41.4 C 76.8 36 72 32 72 28 C 72.8 21 70.8 16 66.9 11 C 63.5 6 55.7 2.2 44 2.4 Z"/></svg>')}")`;

interface LivePhoneCallModalProps {
  onUnavailable?: () => void;
  open: boolean;
  profile: CompanionProfile;
  avatarSrc: string | null;
  originalPortrait?: boolean;
  mode: AssistantMode;
  partner?: PartnerSettings;
  memory?: string;
  devices: SmartDevice[];
  tasks: TaskItem[];
  preferences: LearnedPreference[];
  activitySummary?: {
    todaySteps: number;
    todayMinutes: number;
    todayCalories: number;
    recentEntries: Array<Record<string, unknown>>;
  };
  onUpdateProfile: (patch: Partial<CompanionProfile>) => void;
  onExecuteAction: (name: string, args: Record<string, unknown>) => string | null;
  onHangUp: (transcript: LiveTranscriptEntry[]) => void;
}

function float32ToPcmBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}


/** Isolated 1s timer leaf: ticking re-renders only this span. */
const LiveCallTimer: React.FC<{ running: boolean }> = ({ running }) => {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!running) { setElapsed(0); return; }
    const started = Date.now();
    const t = window.setInterval(() => {
      if (!document.hidden) setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, [running]);
  const label = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  return <bdi dir="ltr" className="sofey-ltr">{label}</bdi>;
};

export const LivePhoneCallModal: React.FC<LivePhoneCallModalProps> = ({
  onUnavailable,
  originalPortrait,
  open,
  profile,
  avatarSrc,
  mode,
  partner,
  memory,
  devices,
  tasks,
  preferences,
  activitySummary,
  onUpdateProfile,
  onExecuteAction,
  onHangUp,
}) => {
  const [status, setStatus] = useState<'connecting' | 'listening' | 'speaking' | 'error'>(
    'connecting'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const callRootRef = useRef<HTMLDivElement | null>(null);
  const [transcript, setTranscript] = useState<LiveTranscriptEntry[]>([]);
  const [callActions, setCallActions] = useState<string[]>([]);
  const [textNudge, setTextNudge] = useState('');
  const [audioLevels, setAudioLevels] = useState<number[]>([
    0.15, 0.2, 0.25, 0.3, 0.35, 0.3, 0.25, 0.2, 0.15,
  ]);
  // The halo around her face follows the real voice level: his mic while he talks,
  // her audio while she talks. It decays back to rest when nobody is speaking.

  const unavailableRef = useRef(onUnavailable);
  unavailableRef.current = onUnavailable;

  // Refs for callbacks to avoid stale closures inside onaudioprocess / ws.onmessage
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outBoostRef = useRef<AudioNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const mutedRef = useRef<boolean>(false);
  const levelRef = useRef(0);
  const lastVoiceAtRef = useRef(0);
  const pushVoiceLevel = useCallback((raw: number) => {
    lastVoiceAtRef.current = Date.now();
    levelRef.current = Math.max(levelRef.current * 0.55, Math.min(1, Math.max(0, raw)));
  }, []);
  const transcriptRef = useRef<LiveTranscriptEntry[]>([]);
  const captionEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Own the one Android recogniser for the whole Gemini call, exactly like the offline
  // call does: hands-free is parked until hang-up, so the two never fight for the mic.
  useEffect(() => {
    if (!open) return;
    return holdHandsFree('live-call');
  }, [open]);

  useEffect(() => {
    transcriptRef.current = transcript;
    captionEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const cleanupCall = useCallback(() => {
    stopPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
    outBoostRef.current = null;
    void toMediaSpeaker();
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, [stopPlaybackQueue]);

  const sendStartSession = useCallback(
    (voiceName: VoiceName, voiceStyle: VoiceStylePreset) => {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      setStatus('connecting');
      wsRef.current.send(
        JSON.stringify({
          type: 'start',
          config: {
            voiceName,
            voiceStyle,
            personaName: profile.name,
            mode,
            partner: mode === 'girlfriend' ? partner : undefined,
            memory: memory || undefined,
            warmth: profile.warmth,
            humor: profile.humor,
            smartHomeDevices: devices,
            tasks: tasks.filter((t) => !t.completed),
            preferences,
            activitySummary,
            userTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        })
      );
    },
    [activitySummary, devices, memory, mode, partner, preferences, profile.humor, profile.name, profile.warmth, tasks]
  );

  useEffect(() => {
    if (!open) {
      cleanupCall();
      return;
    }

    let cancelled = false;
    setStatus('connecting');
    setErrorMsg(null);
    setTranscript([]);
    setCallActions([]);
    setMuted(false);
    mutedRef.current = false;
    levelRef.current = 0;
    lastVoiceAtRef.current = 0;
    callRootRef.current?.style.setProperty('--ring', '0');

    // Smooth the ring via a CSS variable on the root: no React re-render per
    // level tick, and the ticker pauses while the app is hidden.
    const levelTicker = window.setInterval(() => {
      if (document.hidden) return;
      if (Date.now() - lastVoiceAtRef.current > 140) levelRef.current *= 0.7;
      if (levelRef.current < 0.01) levelRef.current = 0;
      callRootRef.current?.style.setProperty('--ring', levelRef.current.toFixed(3));
    }, 70);

    const startCall = async () => {
      try {
        // Wait for hands-free to actually let go of the mic before opening it here,
        // otherwise both capture for as long as the recogniser takes to stop.
        await handsFreeParked();
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access is not available in this browser.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        outBoostRef.current = boostChain(outputCtx);
        nextStartTimeRef.current = outputCtx.currentTime;
        // Keep the call on the loudspeaker, not the earpiece.
        void toCallSpeaker();

        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }

        const ws = await openLiveSocket('/ws/live-call');
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) return;
          sendStartSession(profile.voiceName, profile.voiceStyle);

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          // Route through silent gain so mic doesn't echo back to speaker
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;

          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);

          processor.onaudioprocess = (e) => {
            const channel = e.inputBuffer.getChannelData(0);

            // Compute RMS for the mic bars and for the halo around her face
            let sum = 0;
            for (let i = 0; i < channel.length; i += 8) {
              sum += channel[i] * channel[i];
            }
            const rms = Math.min(1, Math.sqrt(sum / (channel.length / 8)) * 5.5);
            // Muted means he is not being heard, so the ring reads silence.
            pushVoiceLevel(mutedRef.current ? 0 : rms);
            if (mutedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
              return;
            }
            if (rms > 0.05) {
              setAudioLevels([
                Math.max(0.15, rms * 0.5),
                Math.max(0.2, rms * 0.75),
                Math.max(0.25, rms * 0.9),
                Math.max(0.3, rms),
                Math.max(0.35, rms * 1.1),
                Math.max(0.3, rms),
                Math.max(0.25, rms * 0.9),
                Math.max(0.2, rms * 0.75),
                Math.max(0.15, rms * 0.5),
              ]);
            }

            const base64 = float32ToPcmBase64(channel);
            wsRef.current.send(JSON.stringify({ type: 'audio', audio: base64 }));
          };
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          const msg = JSON.parse(event.data) as {
            type: string;
            audio?: string;
            role?: 'user' | 'assistant';
            text?: string;
            name?: string;
            args?: Record<string, unknown>;
            error?: string;
          };

          if (msg.type === 'ready') {
            setStatus('listening');
          } else if (msg.type === 'audio' && msg.audio && outputCtxRef.current) {
            setStatus('speaking');
            const outCtx = outputCtxRef.current;
            const float32 = base64PcmToFloat32(msg.audio);
            const buffer = outCtx.createBuffer(1, float32.length, 24000);
            buffer.copyToChannel(float32, 0);

            // Drive reactive bars from output amplitude
            let outSum = 0;
            for (let i = 0; i < float32.length; i += 16) {
              outSum += float32[i] * float32[i];
            }
            const outRms = Math.min(1, Math.sqrt(outSum / (float32.length / 16)) * 4.5);
            pushVoiceLevel(outRms);
            setAudioLevels([
              Math.max(0.18, outRms * 0.55),
              Math.max(0.25, outRms * 0.8),
              Math.max(0.35, outRms * 0.95),
              Math.max(0.4, outRms * 1.1),
              Math.max(0.45, outRms * 1.2),
              Math.max(0.4, outRms * 1.1),
              Math.max(0.35, outRms * 0.95),
              Math.max(0.25, outRms * 0.8),
              Math.max(0.18, outRms * 0.55),
            ]);

            const sourceNode = outCtx.createBufferSource();
            sourceNode.buffer = buffer;
            sourceNode.connect(outBoostRef.current || outCtx.destination);

            const startAt = Math.max(nextStartTimeRef.current, outCtx.currentTime);
            sourceNode.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;

            activeSourcesRef.current.push(sourceNode);
            sourceNode.onended = () => {
              activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== sourceNode);
              if (activeSourcesRef.current.length === 0) {
                setStatus('listening');
                setAudioLevels([0.15, 0.2, 0.25, 0.3, 0.35, 0.3, 0.25, 0.2, 0.15]);
              }
            };
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
            setStatus('listening');
          } else if (msg.type === 'transcript' && msg.text && msg.role) {
            const role = msg.role;
            const chunkText = msg.text;
            setTranscript((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === role) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: `${last.text}${chunkText}` },
                ];
              }
              return [
                ...prev,
                {
                  id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  role,
                  text: chunkText,
                },
              ];
            });
          } else if (msg.type === 'action' && msg.name) {
            const summary = onExecuteAction(msg.name, msg.args || {});
            if (summary) {
              setCallActions((prev) => [...prev.slice(-3), summary]);
            }
          } else if (msg.type === 'error') {
            if (unavailableRef.current) { unavailableRef.current(); return; }
            setStatus('error');
            setErrorMsg(msg.error || 'Live voice call encountered an error.');
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            if (unavailableRef.current) { unavailableRef.current(); return; }
            setStatus('error');
            setErrorMsg('WebSocket voice connection failed.');
          }
        };
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            err instanceof TypeError && /no Clara server/i.test(err.message)
              ? 'Live calls need online AI. Add your Gemini API key in the Voices tab (Online AI card). Until then you can still talk to me by voice: tap the mic in Chat, or use Car mode.'
              : err instanceof Error ? err.message : 'Unable to start live voice call.'
          );
        }
      }
    };

    startCall();

    return () => {
      cancelled = true;
            window.clearInterval(levelTicker);
      cleanupCall();
    };
    // Intentionally initialize once when `open` flips true; voice/style switches call sendStartSession directly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);


  // Dev8c call design state
  // Captions: one line in the language actually spoken (like the offline call),
  // a forced language when the user asks for one, and a master on/off.
  const [captionMode, setCaptionMode] = useState<'auto' | 'en' | 'ar'>('auto');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dismissedReminder, setDismissedReminder] = useState<string | null>(null);
  const [savedReminder, setSavedReminder] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<string, { src: string; text: string }>>({});
  const translatingRef = useRef<Record<string, string>>({});
  const isArabic = (t: string) => /[\u0600-\u06FF]/.test(t);
  const lastEntry = transcript.length ? transcript[transcript.length - 1] : null;
  const lastUser = [...transcript].reverse().find((t) => t.role === 'user');
  const reminder = lastUser ? parseReminder(lastUser.text) : null;
  const reminderKey = lastUser && reminder ? `${lastUser.id}:${lastUser.text}` : null;


  // Translate the newest line once it stops changing (online only; needs the Gemini key).
  useEffect(() => {
    if (!open || !lastEntry || !showCaptions || captionMode === 'auto') return;
    const id = lastEntry.id;
    const text = lastEntry.text;
    // Nothing to translate when the line is already in the language he asked for.
    if (captionMode === 'en' && !isArabic(text)) return;
    if (captionMode === 'ar' && isArabic(text)) return;
    if (translatingRef.current[id] === text) return;
    const handle = window.setTimeout(async () => {
      translatingRef.current[id] = text;
      const toLang = captionMode === 'en' ? 'English' : 'Egyptian Arabic (colloquial, natural, written in Arabic script)';
      try {
        const ai = await directAi();
        const res = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: `Translate into ${toLang}. Reply with only the translation, no notes.\n\n${text}`,
        });
        const out = (res.text || '').trim();
        if (out) setTranslations((prev) => ({ ...prev, [id]: { src: text, text: out } }));
      } catch {
        // translation is best-effort; the original line stays visible
      }
    }, 1400);
    return () => window.clearTimeout(handle);
  }, [open, lastEntry?.id, lastEntry?.text, captionMode, showCaptions]);


  if (!open) return null;


  const handleSwitchVoice = (voiceName: VoiceName) => {
    stopPlaybackQueue();
    onUpdateProfile({ voiceName });
    sendStartSession(voiceName, profile.voiceStyle);
  };

  const handleSwitchStyle = (voiceStyle: VoiceStylePreset) => {
    stopPlaybackQueue();
    onUpdateProfile({ voiceStyle });
    sendStartSession(profile.voiceName, voiceStyle);
  };

  const handleSendNudge = (e: React.FormEvent) => {
    e.preventDefault();
    const text = textNudge.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'text', text }));
    setTranscript((prev) => [
      ...prev,
      { id: `tr-u-${Date.now()}`, role: 'user', text },
    ]);
    setTextNudge('');
  };

  const handleEndCall = () => {
    const snapshot = [...transcriptRef.current];
    cleanupCall();
    onHangUp(snapshot);
  };

  const currentVoice = VOICE_OPTIONS.find((v) => v.id === profile.voiceName);

  const stateLabel =
    status === 'connecting' ? 'Connecting' : status === 'speaking' ? 'Speaking' : status === 'error' ? 'Issue' : muted ? 'Muted' : 'Listening';
  const stateColor =
    status === 'error' ? '#E5484D' : status === 'connecting' || muted ? '#A89B8E' : '#E2923E';
  const glow = 'radial-gradient(ellipse at 50% 42%, rgba(226,146,62,calc(0.14 + var(--ring, 0) * 0.24)) 0%, transparent 62%)';

  const entryText = lastEntry?.text || '';
  const entryArabic = isArabic(entryText);
  const tr = lastEntry ? translations[lastEntry.id] : undefined;
  const trText = tr && tr.src === entryText ? tr.text : '';
  // Auto keeps whatever was spoken, mixed included; EN/AR force one language.
  const captionLine = captionMode === 'auto' ? entryText : trText || entryText;
  const captionIsArabic = captionMode === 'auto' ? entryArabic : captionMode === 'ar';
  const pending =
    !!entryText &&
    captionMode !== 'auto' &&
    !trText &&
    (captionMode === 'en' ? entryArabic : !entryArabic);

  const reminderLabel = (() => {
    if (!reminder) return '';
    const when = new Date(`${reminder.args.dueDate}T${reminder.args.dueTime}`);
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(when).setHours(0, 0, 0, 0) - t0.getTime()) / 86400000);
    const dayWord = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : when.toLocaleDateString([], { weekday: 'short' });
    return `${dayWord} ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  })();
  const showReminder = !!reminder && reminderKey !== dismissedReminder;

  const saveReminder = () => {
    if (!reminder || !reminderKey) return;
    onExecuteAction(reminder.name, reminder.args);
    setSavedReminder(reminderKey);
    setDismissedReminder(reminderKey);
    window.setTimeout(() => setSavedReminder(null), 3000);
  };

  const dockBtn = 'sofey-press w-12 h-12 shrink-0 rounded-full grid place-items-center border border-[#3A2E24] bg-[#261F1A] text-[#F5EFE8]';

  return (
    <div
      ref={callRootRef}
      className="fixed inset-0 z-50 text-[#F5EFE8] overflow-hidden"
      style={{ background: '#120E0B' }}
      role="dialog"
      aria-modal="true"
      aria-label="Live phone call conversation"
    >
      {/* Portrait zone: full-bleed, with state vignette and bottom scrim */}
      <div className="absolute inset-x-0 top-0 h-[78%] pointer-events-none" aria-hidden="true">
        <div className="absolute inset-0" style={{ background: glow }} />
        <div className="absolute inset-x-0 top-0 bottom-0 overflow-hidden">
          <AvatarPortrait src={avatarSrc} name={profile.name} sizeClass="w-full h-full" roundedClass="rounded-none" />
        </div>
        {/* The original portrait is opaque, so knock out the rings along its silhouette. */}
        {originalPortrait && getLookId() === 'photo' && <div className="absolute inset-0 pointer-events-none" style={{ WebkitMask: `${originalHaloMask} center / cover no-repeat`, mask: `${originalHaloMask} center / cover no-repeat` }}>
          <svg
            viewBox="0 0 300 400"
            preserveAspectRatio="none"
            className="absolute inset-x-0 top-[3%] w-full h-[57%] pointer-events-none"
            style={{ transform: 'scale(calc(1 + var(--ring, 0) * 0.15))', transition: 'transform 90ms linear' }}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="haloRose" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FFD9A8" stopOpacity="0.95" />
                <stop offset="0.55" stopColor="#E2923E" stopOpacity="0.5" />
                <stop offset="1" stopColor="#E2923E" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="haloMint" x1="1" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#FFBF70" stopOpacity="0.95" />
                <stop offset="0.55" stopColor="#E2923E" stopOpacity="0.45" />
                <stop offset="1" stopColor="#E2923E" stopOpacity="0" />
              </linearGradient>
              <filter id="haloGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="4.5" />
              </filter>
            </defs>
            <g fill="none" strokeLinecap="round">
              {/* soft glow pass behind the fine loops */}
              <g filter="url(#haloGlow)" style={{ opacity: 'calc(0.3 + var(--ring, 0) * 0.55)', strokeWidth: 'calc(2.6 + var(--ring, 0) * 3.4)' }}>
                <ellipse cx="150" cy="196" rx="104" ry="126" stroke="url(#haloRose)" className="sofey-loop-a" style={{ transformOrigin: '150px 196px' }} />
                <ellipse cx="150" cy="196" rx="112" ry="120" stroke="url(#haloMint)" className="sofey-loop-b" style={{ transformOrigin: '150px 196px' }} />
              </g>
              {/* the fine loops themselves */}
              <ellipse cx="150" cy="196" rx="104" ry="126" stroke="url(#haloRose)" style={{ opacity: '0.9', strokeWidth: 'calc(1.1 + var(--ring, 0) * 0.9)', transformOrigin: '150px 196px' }} className="sofey-loop-a" />
              <ellipse cx="150" cy="196" rx="112" ry="120" stroke="url(#haloMint)" style={{ opacity: '0.85', strokeWidth: 'calc(1 + var(--ring, 0) * 0.9)', transformOrigin: '150px 196px' }} className="sofey-loop-b" />
              <ellipse cx="150" cy="196" rx="120" ry="132" stroke="url(#haloRose)" style={{ opacity: 'calc(0.4 + var(--ring, 0) * 0.35)', strokeWidth: 'calc(0.8 + var(--ring, 0) * 0.5)', transformOrigin: '150px 196px' }} className="sofey-loop-c" />
              <ellipse cx="150" cy="196" rx="96" ry="118" stroke="url(#haloMint)" style={{ opacity: 'calc(0.3 + var(--ring, 0) * 0.3)', strokeWidth: 'calc(0.7 + var(--ring, 0) * 0.4)', transformOrigin: '150px 196px' }} className="sofey-loop-d" />
              {/* the small lights that drift with her voice */}
              <g fill="#fff1e8" style={{ opacity: 'calc(0.2 + var(--ring, 0) * 0.65)' }}>
                <circle cx="56" cy="148" r="1.5" style={{ r: 'calc(1.5px + var(--ring, 0) * 1.5px)' }} />
                <circle cx="248" cy="126" r="1.2" style={{ r: 'calc(1.2px + var(--ring, 0) * 1.3px)' }} />
                <circle cx="234" cy="270" r="1.4" style={{ r: 'calc(1.4px + var(--ring, 0) * 1.4px)' }} />
                <circle cx="70" cy="264" r="1.1" style={{ r: 'calc(1.1px + var(--ring, 0) * 1.2px)' }} />
                <circle cx="150" cy="62" r="1.3" style={{ r: 'calc(1.3px + var(--ring, 0) * 1.2px)' }} />
              </g>
            </g>
          </svg>
        </div>}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[48%] pointer-events-none" style={{ background: 'linear-gradient(to top,#120E0B 35%,rgba(18,14,11,0))' }} aria-hidden="true" />
      <style>{`
        @keyframes sofeyLoopA{0%{transform:rotate(-19deg) scale(1)}50%{transform:rotate(-13deg) scale(1.02)}100%{transform:rotate(-19deg) scale(1)}}
        @keyframes sofeyLoopB{0%{transform:rotate(13deg) scale(1.01)}50%{transform:rotate(7deg) scale(0.99)}100%{transform:rotate(13deg) scale(1.01)}}
        @keyframes sofeyLoopC{0%{transform:rotate(26deg) scale(0.99)}50%{transform:rotate(31deg) scale(1.03)}100%{transform:rotate(26deg) scale(0.99)}}
        @keyframes sofeyLoopD{0%{transform:rotate(-31deg) scale(1.02)}50%{transform:rotate(-24deg) scale(1)}100%{transform:rotate(-31deg) scale(1.02)}}
        .sofey-loop-a{animation:sofeyLoopA 7s ease-in-out infinite}
        .sofey-loop-b{animation:sofeyLoopB 9s ease-in-out infinite}
        .sofey-loop-c{animation:sofeyLoopC 11s ease-in-out infinite}
        .sofey-loop-d{animation:sofeyLoopD 13s ease-in-out infinite}
        @media (prefers-reduced-motion: reduce){.sofey-loop-a,.sofey-loop-b,.sofey-loop-c,.sofey-loop-d{animation:none}}
      `}</style>

      {/* Top zone */}
      <div className="absolute inset-x-0 top-0 z-10 px-4 pt-[max(14px,env(safe-area-inset-top))] flex items-start justify-between">
        <button type="button" onClick={handleEndCall} aria-label="Back (ends the call)" className="sofey-press w-12 h-12 shrink-0 rounded-full grid place-items-center bg-[#261F1A] border border-[#3A2E24]">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="flex flex-col items-center gap-1.5 pt-0.5">
          <h2 className="text-2xl font-display font-bold text-white leading-none">{profile.name}</h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#261F1A] border border-[#3A2E24] px-3 py-1 text-xs text-[#E8DCCB]" role="status">
            <span className="w-2 h-2 rounded-full" style={{ background: stateColor }} />
            <LiveCallTimer running={open} /> · {stateLabel}
          </span>
        </div>
        <button type="button" onClick={() => setSheetOpen(true)} aria-label="Call settings" className="sofey-press w-12 h-12 shrink-0 rounded-full grid place-items-center bg-[#261F1A] border border-[#3A2E24]">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {/* Lower zone: caption card + one smart-action pill */}
      <div className="absolute inset-x-0 bottom-[104px] z-10 px-4 space-y-2.5">
        {errorMsg && (
          <div className="rounded-2xl bg-rose-950/80 border border-rose-800 px-3.5 py-2.5 text-xs text-rose-200 text-center">{errorMsg}</div>
        )}
        {showCaptions && (
          <div className="rounded-[24px] bg-[#1E1814]/95 border border-[#3A2E24] px-4 py-3">
            <div
              className="overflow-hidden space-y-1.5"
              style={{ maxHeight: '32dvh', minHeight: 96, overflowY: 'auto', scrollbarWidth: 'none' }}
            >
              {!entryText ? (
                <p className="text-xs text-slate-400 text-center py-3">Captions appear here as you talk.</p>
              ) : (
                <>
                  {lastEntry && (
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#F0B070]">{lastEntry.role === 'user' ? 'You' : profile.name}</p>
                  )}
                  <p
                    dir={captionIsArabic ? 'rtl' : 'auto'}
                    lang={captionIsArabic ? 'ar' : undefined}
                    className={`sofey-caption-ar text-[16px] ${captionIsArabic ? 'text-[#FFD9A8] text-start' : 'text-[#F5EFE8]'}`}
                  >
                    {captionLine}
                  </p>
                  {captionMode === 'auto' && trText && trText !== entryText && (
                    <p dir="auto" className="sofey-gloss text-[13px] leading-snug">{trText}</p>
                  )}
                  {pending && <p className="text-[10px] text-slate-500">Translating…</p>}
                </>
              )}
            </div>
          </div>
        )}
        {(showReminder || savedReminder) && (
          <div className="flex items-center gap-2 rounded-2xl bg-[#1E1814]/95 border border-[#3A2E24] ps-3 pe-1.5 py-1.5 text-xs text-slate-100">
            <Sparkles className="w-4 h-4 text-amber-200 shrink-0" />
            <span className="flex-1 min-w-0 truncate">
              {savedReminder ? 'Saved to your reminders' : `Reminder: ${reminderLabel}`}
            </span>
            {!savedReminder && (
              <>
                <button type="button" onClick={saveReminder} className="shrink-0 min-h-[32px] px-3.5 rounded-full bg-amber-100/15 border border-amber-100/40 text-amber-50 font-medium">Save</button>
                <button type="button" onClick={() => setDismissedReminder(reminderKey)} aria-label="Dismiss" className="shrink-0 w-8 h-8 grid place-items-center text-slate-400"><X className="w-4 h-4" /></button>
              </>
            )}
          </div>
        )}
        {!showReminder && !savedReminder && callActions.length > 0 && (
          <div className="flex items-center gap-2 rounded-2xl bg-white/10 border border-white/10 px-3 py-2 text-xs text-slate-100">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">{callActions[callActions.length - 1]}</span>
          </div>
        )}
      </div>

      {/* Bottom dock */}
      <div className="absolute inset-x-0 bottom-0 z-10 px-3 pb-[max(14px,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md flex items-center justify-between gap-1.5 rounded-full bg-[#1E1814]/95 border border-[#3A2E24] px-3 py-2.5">
          <div className="flex items-center rounded-full bg-black/30 p-0.5 text-[11px] font-semibold" role="group" aria-label="Captions">
            <button
              type="button"
              aria-pressed={showCaptions}
              onClick={() => setShowCaptions((v) => !v)}
              aria-label={showCaptions ? 'Hide captions' : 'Show captions'}
              className={`px-2.5 py-1.5 rounded-full ${showCaptions ? 'bg-white/20 text-white' : 'text-slate-400'}`}
            >
              CC
            </button>
            {showCaptions &&
              (['auto', 'en', 'ar'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={captionMode === m}
                  onClick={() => setCaptionMode(m)}
                  className={`px-2 py-1.5 rounded-full ${captionMode === m ? 'bg-white/20 text-white' : 'text-slate-400'}`}
                >
                  {m === 'auto' ? 'Auto' : m.toUpperCase()}
                </button>
              ))}
          </div>
          <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} aria-pressed={muted} className={`${dockBtn} ${muted ? '!bg-amber-500 !text-slate-950' : ''}`}>
            {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>
          <button type="button" onClick={handleEndCall} aria-label="End voice call" style={{ background: "#C62F3B" }} className="sofey-press w-[72px] h-[72px] -my-3 shrink-0 rounded-full text-white grid place-items-center">
            <span className="flex flex-col items-center gap-0.5 text-[10px] font-semibold"><PhoneOff className="w-6 h-6" />End Call</span>
          </button>
          <button type="button" onClick={stopPlaybackQueue} aria-label="Skip her current reply" className={dockBtn}>
            <Volume2 className="w-5 h-5" />
          </button>
          <div className={`${dockBtn} relative !cursor-default`} role="img" aria-label="Open mic, hands-free voice detection is on" title="Hands-free: voice detection is on">
            <AudioLines className="w-5 h-5" />
            <span className="absolute -bottom-1 -end-1 text-[9px] font-bold rounded-full bg-[#3A2E24] px-1 py-px">VAD</span>
          </div>
        </div>
      </div>

      {/* Settings sheet: voices, style, silent text, coming-soon items */}
      {sheetOpen && (
        <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/60" onClick={() => setSheetOpen(false)}>
          <div className="rounded-t-[28px] bg-[#1E1814] border-t border-[#3A2E24] px-5 pt-4 pb-[max(24px,env(safe-area-inset-bottom))] max-h-[85%] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Call settings</h3>
              <button type="button" onClick={() => setSheetOpen(false)} aria-label="Close" className="w-9 h-9 rounded-full grid place-items-center bg-white/10"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-400">Voice ({currentVoice?.label || profile.voiceName})</p>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_OPTIONS.map((v) => (
                  <button key={v.id} type="button" onClick={() => handleSwitchVoice(v.id)} className={`min-h-[36px] px-3 rounded-xl text-xs font-medium ${profile.voiceName === v.id ? 'bg-indigo-600 text-white' : 'bg-white/10 text-slate-200'}`}>{v.label}</button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-400">Conversation style</p>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_STYLE_PRESETS.map((st) => (
                  <button key={st.id} type="button" onClick={() => handleSwitchStyle(st.id)} className={`min-h-[36px] px-3 rounded-xl text-xs font-medium ${profile.voiceStyle === st.id ? 'bg-slate-100 text-slate-900' : 'bg-white/10 text-slate-200'}`}>{st.label}</button>
                ))}
              </div>
            </div>
            <form onSubmit={handleSendNudge} className="flex items-center gap-2">
              <input type="text" value={textNudge} onChange={(e) => setTextNudge(e.target.value)} placeholder="Send a silent text prompt…" className="flex-1 min-h-[44px] px-4 rounded-xl bg-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              <button type="submit" disabled={!textNudge.trim()} aria-label="Send silent prompt" className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 grid place-items-center disabled:opacity-40"><Send className="w-4 h-4" /></button>
            </form>
            <div className="flex items-center justify-between rounded-2xl bg-white/5 px-4 py-2.5 text-xs text-slate-300">
              <span>Post-call summary</span>
              <span className="text-[9px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1.5 py-0.5">Coming soon</span>
            </div>
            <p className="text-[11px] text-slate-500">The speaker button skips her current reply. The VAD badge shows that hands-free voice detection is on; it is not a switch yet.</p>
          </div>
        </div>
      )}
    </div>
  );
};
