// @ts-nocheck -- ported verbatim from the original Clara app
import { authFetch } from '../lib/backend';
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { toMediaSpeaker } from '../lib/audioOut';
import { withRecognizer } from '../lib/handsFree';
import { BubbleText, StatusDot, TypingBubble } from './primitives';
import { beginListening, reduceVoice, type VoicePhase } from '../lib/voicePhase';
import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Gamepad2,
  HeartHandshake,
  Image as ImageIcon,
  Mic,
  MicOff,
  Moon,
  Sun,
  Paperclip,
  Phone,
  Send,
  Smile,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VOICE_OPTIONS } from '../data/defaults';
import {
  ActivityResult,
  ActivityType,
  AssistantMode,
  ChatMessage,
  CompanionProfile,
  SentimentSnapshot,
  TaskItem,
} from '../types';
import { AvatarPortrait } from './AvatarPortrait';
import { EXPRESSION_SLOT } from '../lib/sofeyMedia';
import { useRestingExpression } from '../lib/looks';
import { TodayFocusCard } from './TodayFocusCard';

interface AssistantChatViewProps {
  profile: CompanionProfile;
  avatarSrc: string | null;
  mode: AssistantMode;
  onModeChange: (mode: AssistantMode) => void;
  messages: ChatMessage[];
  sentiment: SentimentSnapshot | null;
  sending: boolean;
  chatError?: string | null;
  /** Pending action that needs the user's OK, shown as an inline card in the thread. */
  approval?: { title: string; detail: string; chip?: { when?: string; where?: string } | null; busy?: boolean; onApprove: () => void; onEdit: () => void; onDismiss: () => void } | null;
  canRetry?: boolean;
  onRetry?: () => void;
  onDismissError?: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onPlaySpeech: (text: string, messageId: string) => Promise<void>;
  playingMessageId: string | null;
  onStopSpeech: () => void;
  activeActivity: ActivityResult | null;
  activityLoading: boolean;
  onLaunchActivity: (type: ActivityType) => Promise<void>;
  onCloseActivity: () => void;
  onStartCall: () => void;
  onOpenMultiVoice: () => void;
  /** Stage 8: today's focus card, memory callback strip. */
  focusTasks?: TaskItem[];
  onToggleFocusTask?: (id: string) => void;
  onOpenTasks?: () => void;
  memoryHighlight?: string | null;
  onOpenMemory?: () => void;
  /** Dev7: which engine is really answering, tap opens the engine sheet. */
  engine?: 'online' | 'device' | 'none';
  onOpenEngine?: () => void;
  online?: boolean;
  darkMode?: boolean;
  onToggleDark?: () => void;
}

const QUICK_PROMPTS = [
  "What's the weather today?",
  'Top tech & world news headlines',
  'Dim living room lights to 35%',
  'Remind me to stretch at 6 PM',
];

/** Ceiling for one chat-mic dictation. Generous on purpose: it only catches a dead start(). */
const CHAT_MIC_MAX_MS = 60000;

export const AssistantChatView: React.FC<AssistantChatViewProps> = ({
  profile,
  avatarSrc,
  mode,
  onModeChange,
  messages,
  sentiment,
  sending,
  chatError,
  approval,
  canRetry,
  onRetry,
  onDismissError,
  onSendMessage,
  onPlaySpeech,
  playingMessageId,
  onStopSpeech,
  activeActivity,
  activityLoading,
  onLaunchActivity,
  onCloseActivity,
  onStartCall,
  onOpenMultiVoice,
  focusTasks,
  onToggleFocusTask,
  onOpenTasks,
  memoryHighlight,
  onOpenMemory,
  engine = 'none',
  onOpenEngine,
  online = true,
  darkMode = false,
  onToggleDark,
}) => {
  // The home portrait: her breathing loop at rest, and the approved picture for
  // whatever gesture a message just caused (lib/sofeyMedia.ts).
  const heartExpression = useRestingExpression();
  const [input, setInput] = useState('');
  // P5.26: attachment strip - JPG/DOC/PDF pills above the input bar.
  const [attachments, setAttachments] = useState<File[]>([]);
  // Dictation runs on the same voice phase machine as the offline call
  // (lib/voicePhase.ts): idle -> listening -> thinking -> idle, error on failure.
  const [dictation, setDictation] = useState<VoicePhase>('idle');
  const recording = dictation === 'listening';
  const transcribing = dictation === 'thinking';
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [selectedTriviaOption, setSelectedTriviaOption] = useState<string | null>(null);
  const [copiedDraftId, setCopiedDraftId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  // Synchronous in-flight guard: `transcribing` only lands a render later, so two quick
  // taps would both pass it and start two recognisers.
  const micBusyRef = useRef(false);
  const audioChunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const voiceLabel =
    VOICE_OPTIONS.find((v) => v.id === profile.voiceName)?.label || profile.voiceName;

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, sending, activeActivity]);

  useEffect(() => {
    setSelectedTriviaOption(null);
  }, [activeActivity]);

  const TEXTY_FILE = /\.(txt|md|csv|json|log)$/i;
  // Audio attachments are transcribed to text by the online transcriber: a text
  // model cannot listen, and the MP3 never goes to the model itself.
  const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|webm|flac|amr)$/i;
  const isAudioFile = (f: File) => f.type.startsWith('audio/') || AUDIO_FILE.test(f.name);
  const fmtSize = (bytes: number) =>
    bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;
    setInput('');
    let outgoing = trimmed;
    if (attachments.length) {
      const files = attachments;
      setAttachments([]);
      const parts: string[] = [];
      for (const f of files) {
        if (TEXTY_FILE.test(f.name) && f.size <= 200_000) {
          try {
            const content = (await f.text()).slice(0, 4000);
            parts.push(`[Attached file: ${f.name}]\n${content}`);
          } catch {
            parts.push(`[Attached file: ${f.name} - could not be read]`);
          }
        } else if (isAudioFile(f)) {
          // Turn the voice note into text with the transcriber the dictation button
          // already uses. Offline there is nothing to send it to, and that is said
          // plainly instead of pretending the model heard it.
          try {
            const said = await transcribeAttachment(f);
            parts.push(
              said
                ? `[Attached voice note: ${f.name}]\n${said}`
                : `[Attached voice note: ${f.name} - nothing was heard in it]`,
            );
          } catch {
            parts.push(`[Attached voice note: ${f.name} - could not be transcribed. Transcription needs the network; the file was not sent to the chat model.]`);
          }
        } else if (f.type.startsWith('image/')) {
          // P5.26: honest note - a text-only model cannot read a JPG.
          parts.push(`[Attached photo: ${f.name} - the on-device model cannot read photos; describe it in words or switch the engine to Online]`);
        } else {
          parts.push(`[Attached document: ${f.name} (${fmtSize(f.size)}) - the on-device model cannot open this format yet]`);
        }
      }
      outgoing = [trimmed, ...parts].filter(Boolean).join('\n\n');
      if (!outgoing.trim()) return;
    }
    await onSendMessage(outgoing);
  };

  /** Sends one audio file to the existing transcribe endpoint and returns the text. */
  const transcribeAttachment = async (file: File): Promise<string> => {
    const audioBase64 = await blobToBase64(file);
    const res = await authFetch('/api/assistant/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType: file.type || 'audio/mpeg' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data && data.error) || 'Could not transcribe the audio.');
    return String((data && data.text) || '').trim();
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const base64 = result.split(',')[1] || '';
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const toggleRecording = async () => {
    setVoiceError(null);
    if (recording) {
      mediaRecorderRef.current?.stop();
      setDictation((d) => reduceVoice(d, { type: 'reset' }));
      return;
    }
    if (micBusyRef.current) return;
    micBusyRef.current = true;

    try {
      // On Android, use the device speech-recognition service directly instead
      // of uploading a microphone recording for cloud transcription.
      if (Capacitor.isNativePlatform()) {
        const permission = await SpeechRecognition.checkPermissions();
        if (permission.speechRecognition !== 'granted') {
          const requested = await SpeechRecognition.requestPermissions();
          if (requested.speechRecognition !== 'granted') {
            throw new Error('Speech recognition permission was not granted.');
          }
        }
        setDictation((d) => reduceVoice(d, { type: 'heard' }));
        try {
          // Hold the shared recogniser so the hands-free loop is parked while the mic records.
          // Ceiling: a start() the plugin dropped may never settle, and without it the hold
          // would leak and hands-free would stay parked until the app restarts.
          const result = await withRecognizer('chat-mic', () => SpeechRecognition.start({
            language: navigator.language || 'en-US',
            maxResults: 1,
            partialResults: false,
            popup: false,
          }), CHAT_MIC_MAX_MS);
          const recognized = result?.matches?.[0]?.trim();
          if (recognized) await onSendMessage(recognized);
          else setVoiceError('No clear speech was recognized. Check that an offline language pack is installed and try again.');
        } finally {
          setDictation((d) => reduceVoice(d, { type: 'reset' }));
        }
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError('Microphone recording is not supported in this browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        void toMediaSpeaker();
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setVoiceError('Recording was too short. Try speaking a bit longer.');
          setDictation((d) => reduceVoice(d, { type: 'reset' }));
          return;
        }
        setDictation((d) => reduceVoice(d, { type: 'heard' }));
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await authFetch('/api/assistant/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not transcribe audio.');
          if (data.text) {
            await onSendMessage(data.text);
          } else {
            setVoiceError('Could not hear any clear speech. Please try again.');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setDictation((d) => reduceVoice(d, { type: 'reset' }));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setDictation((d) => beginListening(d));
    } catch (err) {
      setDictation((d) => reduceVoice(d, { type: 'fail' }));
      if (err instanceof Error && err.message === 'timeout') {
        setVoiceError('Voice input took too long. Tap the mic and try again.');
      } else {
        setVoiceError(
          err instanceof Error
            ? `Microphone unavailable: ${err.message}`
            : 'Microphone access was denied.'
        );
      }
    } finally {
      micBusyRef.current = false;
    }
  };

  const handleCopyDraft = async (id: string, body: string) => {
    await navigator.clipboard.writeText(body);
    setCopiedDraftId(id);
    setTimeout(() => setCopiedDraftId(null), 2000);
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-7.25rem)] lg:h-[calc(100vh-7.5rem)] min-h-[520px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Dev7 header: avatar, name, two engine pills, day/dark switch, then mode chips */}
      <div className="px-4 sm:px-6 pt-3 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <AvatarPortrait src={avatarSrc} name={profile.name} sizeClass="w-8 h-8" still />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-display font-semibold text-slate-900 dark:text-slate-100 truncate leading-tight">
              {profile.name}
            </h2>
            <button
              type="button"
              onClick={onOpenEngine}
              aria-label={`AI engine: ${engine === 'online' ? 'Online answering' : engine === 'device' ? 'On-Device AI answering' : 'basic replies only'}. Tap to change`}
              className="mt-0.5 min-h-[28px] flex items-center gap-1.5 flex-nowrap whitespace-nowrap text-[11px]"
            >
              {([
                { id: 'online', label: 'Online' },
                { id: 'device', label: 'On-Device AI' },
              ] as const).map((p) => {
                const on = engine === p.id;
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${
                      on
                        ? 'border-emerald-500/50 text-slate-800 dark:text-slate-100 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                    {p.label}
                  </span>
                );
              })}
            </button>
          </div>
          {onToggleDark && (
            <button
              type="button"
              onClick={onToggleDark}
              role="switch"
              aria-checked={darkMode}
              aria-label="Dark mode"
              className="shrink-0 relative w-[60px] h-8 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
            >
              <Sun className={`absolute left-2 top-1.5 w-4 h-4 ${darkMode ? 'text-slate-500' : 'text-amber-600'}`} />
              <Moon className={`absolute right-2 top-1.5 w-4 h-4 ${darkMode ? 'text-amber-400' : 'text-slate-400'}`} />
              <span
                className={`absolute top-0.5 w-7 h-7 rounded-full bg-white dark:bg-slate-600 shadow transition-all ${darkMode ? 'left-[30px]' : 'left-0.5'}`}
                aria-hidden="true"
                style={{ zIndex: 0, opacity: 0.35 }}
              />
            </button>
          )}
        </div>

        <div
          className="mt-2.5 grid grid-cols-[1fr_1.1fr_1.1fr_0.8fr_1.9fr] gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
          role="group"
          aria-label="Conversation mode"
        >
          {(
            [
              { id: 'adaptive', label: 'Balanced', short: 'Mix' },
              { id: 'assistant', label: 'Assistant', short: 'Assist' },
              { id: 'companion', label: 'Companion', short: 'Friend' },
              { id: 'girlfriend', label: 'Girlfriend', short: 'Her' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onModeChange(item.id)}
              aria-label={item.label}
              aria-pressed={mode === item.id}
              className={`min-h-[36px] min-w-0 px-1 py-1.5 text-[12px] font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === item.id
                  ? 'bg-amber-500 text-[#1E1815] shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.short}
            </button>
          ))}
          <span
            className="min-h-[36px] min-w-0 px-1 py-1.5 text-[12px] font-medium rounded-lg text-slate-400 dark:text-slate-500 whitespace-nowrap inline-flex items-center justify-center gap-1"
            aria-label="Incognito, coming soon"
          >
            Incognito
            <span className="text-[8px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1 py-0.5 leading-none shrink-0">Soon</span>
          </span>
        </div>
      </div>

      {/* Together stage: one fixed 236 dp band, so the chat under it always shows
          three full bubbles instead of one. His colours, his portrait. */}
      <div className="relative shrink-0 h-[236px] overflow-hidden border-b border-slate-200 dark:border-slate-800">
        <div className="absolute inset-0 bg-gradient-to-b from-rose-50/80 via-white/50 to-transparent dark:from-rose-950/45 dark:via-slate-900/50 dark:to-transparent" />
        <div className="absolute inset-0 flex items-center justify-center pt-1">
          <div className="sofey-heart-stage relative shrink-0">
            {/* The clip lives on a wrapper, so whatever the portrait renders - the
                shipped face, one of his own pictures, or a video look - is cut to the
                heart. Putting the mask on the <img> alone missed the custom-look path. */}
            <div className="sofey-heart-clip">
            <AvatarPortrait
              src={avatarSrc}
              name={profile.name}
              sizeClass="w-[150px] h-[162px]"
              roundedClass="rounded-none"
              objectClass="object-[50%_20%]"
              slot={EXPRESSION_SLOT[heartExpression]}
            />
            </div>
            <svg className="sofey-heart-outline" viewBox="0 0 150 162" aria-hidden="true" focusable="false">
              <path d="M 26.0 2.5 L 19.0 7.0 L 12.5 14.0 L 8.0 22.0 L 6.0 28.0 L 4.5 36.0 L 4.5 48.5 L 7.0 61.5 L 11.0 72.5 L 15.5 81.5 L 22.0 91.5 L 27.5 98.5 L 36.0 107.5 L 44.5 115.0 L 55.0 123.0 L 70.5 133.5 L 75.0 138.0 L 79.0 133.5 L 102.5 117.0 L 113.5 107.5 L 122.0 98.5 L 132.5 84.0 L 140.5 67.5 L 144.5 52.5 L 145.0 36.0 L 143.5 28.0 L 141.5 22.0 L 139.0 17.0 L 135.5 12.0 L 130.5 7.0 L 123.5 2.5 L 116.5 0.0 L 96.5 0.0 L 86.5 3.5 L 80.0 7.5 L 75.0 13.0 L 69.5 7.5 L 63.0 3.5 L 53.0 0.0 L 33.0 0.0 Z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>

      {/* Scrollable Feed - stage 8: soft gradient + her avatar faintly behind the chat */}
      <div className="relative flex-1 min-h-0 flex flex-col bg-gradient-to-b from-rose-50/50 via-transparent to-indigo-50/40 dark:from-rose-950/25 dark:via-transparent dark:to-indigo-950/20">
      <div ref={scrollRef} role="log" aria-live="polite" aria-relevant="additions text" className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
        {memoryHighlight && (
          <button
            type="button"
            onClick={onOpenMemory}
            className="w-full min-h-[40px] rounded-xl border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/60 dark:bg-indigo-950/30 px-4 py-2 text-left text-[11px] text-indigo-700 dark:text-indigo-300 flex items-center gap-2"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span dir="auto" className="truncate">
              She remembers: {memoryHighlight}
            </span>
          </button>
        )}

        {focusTasks && onToggleFocusTask && onOpenTasks && (
          <TodayFocusCard tasks={focusTasks} onToggle={onToggleFocusTask} onOpenTasks={onOpenTasks} />
        )}

        {sentiment && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-4">
            <span>
              Tone check: <strong className="text-slate-900 dark:text-slate-100">{sentiment.mood}</strong>
              {' · '}
              {sentiment.empathyNote}
            </span>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const isPlaying = playingMessageId === msg.id;

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                  isUser
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100'
                }`}
              >
                <BubbleText text={msg.text} className="break-words text-start" />

                {msg.actionSummaries && msg.actionSummaries.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/80 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {msg.actionSummaries.map((summary, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{summary}</span>
                      </div>
                    ))}
                  </div>
                )}

                {msg.draft && (
                  <div className="mt-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3.5 text-slate-900 dark:text-slate-100">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        Draft {msg.draft.channel.toUpperCase()} · To {msg.draft.recipientName}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyDraft(msg.draft!.id, msg.draft!.body)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 text-xs font-medium"
                      >
                        {copiedDraftId === msg.draft.id ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    {msg.draft.subject && (
                      <p className="mt-1.5 text-xs font-semibold">{msg.draft.subject}</p>
                    )}
                    <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      {msg.draft.body}
                    </p>
                  </div>
                )}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-700/80">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      Sources
                    </p>
                    <div className="flex flex-col gap-1">
                      {msg.sources.slice(0, 4).map((source) => (
                        <a
                          key={source.uri}
                          href={source.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">{source.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-1.5 flex items-center gap-3 px-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">{msg.timestamp}</span>
                {!isUser && (
                  <button
                    type="button"
                    onClick={() =>
                      isPlaying ? onStopSpeech() : onPlaySpeech(msg.text, msg.id)
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 min-h-[28px]"
                  >
                    {isPlaying ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span>Stop audio</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {activeActivity && (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 capitalize">
                  {activeActivity.type} Activity
                </p>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeActivity.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseActivity}
                className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                Dismiss
              </button>
            </div>

            {activeActivity.body && (
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {activeActivity.body}
              </p>
            )}

            {activeActivity.question && (
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {activeActivity.question}
              </p>
            )}

            {activeActivity.options && activeActivity.options.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {activeActivity.options.map((opt) => {
                  const chosen = selectedTriviaOption === opt;
                  const isCorrect = opt === activeActivity.answer;
                  let style =
                    'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-indigo-400';
                  if (selectedTriviaOption) {
                    if (isCorrect) {
                      style =
                        'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-800 dark:text-emerald-200';
                    } else if (chosen) {
                      style =
                        'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-800 dark:text-rose-200';
                    }
                  }
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={Boolean(selectedTriviaOption)}
                      onClick={() => setSelectedTriviaOption(opt)}
                      className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left text-sm font-medium transition-colors ${style}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {selectedTriviaOption && activeActivity.explanation && (
              <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                {activeActivity.explanation}
              </p>
            )}

            {activeActivity.items && activeActivity.items.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {activeActivity.items.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.subtitle}
                    </p>
                    <p className="text-sm text-slate-700 dark:text-slate-300 mt-1.5">
                      {item.reason}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(sending || activityLoading || transcribing) &&
          (transcribing || activityLoading ? (
            <div
              className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 px-1"
              role="status"
              aria-live="polite"
            >
              <span>{transcribing ? 'Transcribing voice command...' : 'Preparing activity...'}</span>
            </div>
          ) : (
            <TypingBubble label={`${profile.name} is thinking`} />
          ))}
      </div>
      </div>

      {/* Quick Prompts & Composer */}
      <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 px-4 sm:px-6 py-3 space-y-2.5">
        {approval && (
          <div
            className="rounded-2xl border border-amber-400/70 bg-white dark:bg-slate-900 p-3.5 shadow-sm"
            role="group"
            aria-label="Needs your OK"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Needs your OK</p>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">{approval.title}</p>
                {approval.detail && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{approval.detail}</p>}
              </div>
              {approval.chip && (approval.chip.when || approval.chip.where) && (
                <div className="shrink-0 max-w-[110px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-[11px] leading-tight text-slate-700 dark:text-slate-200">
                  {approval.chip.where && <p className="font-semibold truncate">{approval.chip.where}</p>}
                  {approval.chip.when && <p className="text-slate-500 dark:text-slate-400">{approval.chip.when}</p>}
                </div>
              )}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={approval.busy}
                onClick={approval.onApprove}
                className="min-h-[40px] px-4 rounded-full bg-amber-500 text-[#1E1815] text-sm font-bold disabled:opacity-60"
              >
                {approval.busy ? 'Saving...' : 'Approve'}
              </button>
              <button
                type="button"
                onClick={approval.onEdit}
                className="min-h-[40px] px-4 rounded-full border border-amber-500 text-slate-800 dark:text-amber-200 text-sm font-semibold"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={approval.onDismiss}
                className="min-h-[40px] px-3 text-sm text-slate-500 dark:text-slate-400"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {chatError && (
          <div
            role="alert"
            className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-100 flex flex-wrap items-center justify-between gap-2"
          >
            <span className="flex-1 min-w-[200px] leading-relaxed">{chatError}</span>
            <div className="flex items-center gap-2 shrink-0">
              {canRetry && onRetry && (
                <button
                  type="button"
                  disabled={sending}
                  onClick={onRetry}
                  className="min-h-[32px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-medium disabled:opacity-50"
                >
                  Retry
                </button>
              )}
              {onDismissError && (
                <button
                  type="button"
                  onClick={onDismissError}
                  className="min-h-[32px] px-2 font-medium underline"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        {voiceError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {!messages.some((m) => m.role === 'user') && (
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">Suggested Activities</p>
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 pr-6" style={{ WebkitMaskImage: 'linear-gradient(to right, #000 86%, transparent)', maskImage: 'linear-gradient(to right, #000 86%, transparent)', scrollbarWidth: 'none' }}>
              <button
                type="button"
                onClick={onOpenMultiVoice}
                className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                Two-Voice Briefing
              </button>
              {(
                [
                  { id: 'trivia', label: 'Trivia', Icon: Gamepad2 },
                  { id: 'story', label: 'Short Story', Icon: BookOpen },
                  { id: 'joke', label: 'Joke', Icon: Smile },
                  { id: 'encouragement', label: 'Support', Icon: HeartHandshake },
                  { id: 'recommendations', label: 'Movies & Books', Icon: Sparkles },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  disabled={activityLoading}
                  onClick={() => onLaunchActivity(id)}
                  className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap disabled:opacity-50"
                >
                  <Icon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  {label}
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2 overflow-x-auto pb-0.5 pr-6" style={{ WebkitMaskImage: 'linear-gradient(to right, #000 86%, transparent)', maskImage: 'linear-gradient(to right, #000 86%, transparent)', scrollbarWidth: 'none' }}>
              {QUICK_PROMPTS.filter((q) => online || !/weather|news/i.test(q)).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => onSendMessage(prompt)}
                  className="min-h-[36px] shrink-0 px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" aria-label="Attachments">
            {attachments.map((f, i) => (
              <span
                key={`${f.name}-${i}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 pl-2.5 pr-1 py-1 text-xs"
              >
                {f.type.startsWith('image/') ? (
                  <ImageIcon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                )}
                <span className="max-w-[140px] truncate">{f.name}</span>
                <span className="text-slate-400 shrink-0">{fmtSize(f.size)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setAttachments((cur) => cur.filter((_, j) => j !== i))}
                  className="w-6 h-6 rounded-full grid place-items-center hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {attachments.some((f) => f.type.startsWith('image/')) && (
              <p className="w-full text-[11px] text-amber-700 dark:text-amber-300">
                Photos can't be read by the on-device model - describe what you need in words, or switch the engine to Online.
              </p>
            )}
            {attachments.some((f) => isAudioFile(f)) && (
              <p className="w-full text-[11px] text-amber-700 dark:text-amber-300">
                Voice notes are turned into text by the online transcriber. That needs the network; without it the note is skipped and nothing else is sent.
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-3">
          <label
            aria-label="Attach a file"
            className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shrink-0 cursor-pointer"
          >
            <Paperclip className="w-5 h-5" />
            <input
              type="file"
              multiple
              accept="image/*,audio/*,.mp3,.m4a,.opus,.ogg,.wav,.pdf,.doc,.docx,.txt,.md,.csv,.json"
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length) setAttachments((cur) => [...cur, ...files].slice(0, 5));
                e.currentTarget.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={toggleRecording}
            disabled={sending || transcribing}
            aria-label={recording ? 'Stop voice recording' : 'Start voice command'}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
              recording
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {recording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <input
            type="text"
            dir="auto"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              recording
                ? 'Listening... tap mic again to send'
                : `Message ${profile.name}...`
            }
            disabled={sending || transcribing}
            className="flex-1 min-w-0 min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <button
            type="submit"
            disabled={!input.trim() || sending || transcribing}
            aria-label="Send message"
            className="min-h-[48px] min-w-[48px] px-4 py-2.5 rounded-xl shrink-0 bg-amber-500 hover:bg-amber-400 text-[#1E1815] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
