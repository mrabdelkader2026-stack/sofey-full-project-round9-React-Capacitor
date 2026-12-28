import React, { useEffect, useRef, useState } from 'react';
import { Hand, Lightbulb, MessageSquare, Moon, Phone, Smile, Sun, ThumbsUp, User, X } from 'lucide-react';
import { AvatarPortrait } from './AvatarPortrait';
import { clipUrl, posterUrl, useLookId, type Expression } from '../lib/looks';

interface AmbientModeProps {
  open: boolean;
  personaName: string;
  avatarSrc: string | null;
  /** Next open reminder/task line, e.g. "10:00 · Team Sync". */
  nextUp: string | null;
  onGesture: (expr: Expression) => void;
  /** Opens the call screen from the home row. */
  onOpenCall?: () => void;
  onClose: () => void;
  onOpenChat?: () => void;
  onOpenPersona?: () => void;
  /** Night Calm: true when the app is in dark mode or it is late at night. */
  night?: boolean;
}

const GESTURES: Array<{ key: string; label: string; expr: Expression; line: string; Icon: React.ElementType }> = [
  { key: 'wave', label: 'Wave', expr: 'happy', line: 'She waves back at you.', Icon: Hand },
  { key: 'think', label: 'Think', expr: 'thinking', line: 'She thinks it over, eyes drifting up.', Icon: Lightbulb },
  { key: 'nod', label: 'Nod', expr: 'calm', line: 'She nods, calm and sure.', Icon: ThumbsUp },
  { key: 'smile', label: 'Smile', expr: 'joyful', line: 'She breaks into a real smile.', Icon: Smile },
];

/**
 * Stage 8 (market-ideas pass): the ambient screensaver from the mockups -
 * full-screen avatar, live clock, what is next, and gesture buttons that
 * change her expression. Tap the X or the backdrop to wake.
 */
export const AmbientMode: React.FC<AmbientModeProps> = ({
  open,
  personaName,
  avatarSrc,
  nextUp,
  onGesture,
  onClose,
  onOpenChat,
  onOpenCall,
  night = false,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [gestureNote, setGestureNote] = useState<string | null>(null);
  const [playing, setPlaying] = useState<{ src: string; poster: string; label: string } | null>(null);
  // The clip fades in over her still, so the frame never shows the browser's empty-video box.
  const [clipReady, setClipReady] = useState(false);
  const lookId = useLookId();

  const runGesture = (expr: Expression, line: string) => {
    onGesture(expr);
    setGestureNote(line);
    // Her still shows immediately; the clip fades in on top once it has a frame.
    setClipReady(false);
    setPlaying({ src: clipUrl(lookId, expr), poster: posterUrl(lookId), label: line });
    window.setTimeout(() => setGestureNote((current) => (current === line ? null : current)), 2800);
  };

  const clipRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setNow(new Date()), 1000);
    const onVis = () => {
      const v = clipRef.current;
      if (!v) return;
      if (document.hidden) v.pause();
      else void v.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [open]);

  if (!open) return null;

  const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const date = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const moodLabel = night ? 'Night Calm' : 'Day';

  if (playing) {
    return (
      <div className="fixed inset-0 z-[85] bg-black" role="dialog" aria-label={`${personaName} ${playing.label}`} onClick={() => setPlaying(null)}>
        {/* Her still covers the whole wait: no black box, no media placeholder, no flicker. */}
        <img src={playing.poster} alt="" aria-hidden="true" width={720} height={1280} decoding="async" className="absolute inset-0 w-full h-full object-cover" />
        <video
          ref={clipRef}
          key={playing.src}
          src={playing.src}
          poster={playing.poster}
          preload="auto"
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-200"
          style={{ opacity: clipReady ? 1 : 0 }}
          onLoadedData={() => setClipReady(true)}
          onPlaying={() => setClipReady(true)}
          onEnded={() => setPlaying(null)}
          onError={() => {
            // No clip for this expression yet: keep her still and the line, do not flash.
            setClipReady(false);
            window.setTimeout(() => setPlaying((p) => (p && p.src === playing.src ? null : p)), 1600);
          }}
        />
        <div className="absolute inset-x-0 bottom-0 p-6 pb-14 bg-gradient-to-t from-black/80 to-transparent">
          <p className="text-center text-sm text-white/90">{playing.label}</p>
          <p className="mt-1 text-center text-xs text-white/50">Tap anywhere to go back</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-[80] flex flex-col items-center justify-between p-6 pb-safe overflow-hidden ${
        night ? 'bg-gradient-to-b from-[#3a2410] via-[#1d130b] to-[#110c07] text-[#f4e6d3]' : 'bg-gradient-to-b from-[#fde9cf] via-[#fff6ea] to-[#fbefe0] text-[#3a2410]'
      }`}
      role="dialog"
      aria-label="Ambient mode"
      onClick={onClose}
    >
      <div className="relative w-full flex items-start justify-between">
        <div className="pt-6 ps-2">
          <p className="font-display text-5xl font-light tracking-tight tabular-nums">{time}</p>
          <p className={`mt-1 text-sm ${night ? 'text-[#c9a57a]' : 'text-[#9a6a35]'}`}>{date}</p>
          {nextUp && (
            <span className={`mt-3 inline-block px-3 py-1.5 rounded-full border text-xs ${night ? 'bg-white/5 border-[#6b4a2a] text-[#d9c3a5]' : 'bg-white/60 border-[#e0bd8f] text-[#6b4a2a]'}`}>
              Next: {nextUp}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Wake"
          onClick={onClose}
          className={`min-h-[44px] min-w-[44px] grid place-items-center rounded-full border ${night ? 'bg-white/5 border-[#6b4a2a]' : 'bg-white/60 border-[#e0bd8f]'}`}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
        <div className="relative w-52 h-52 grid place-items-center">
          <span className="sofey-ring absolute -inset-6 rounded-full border border-amber-400/30" aria-hidden="true" />
          <span className="sofey-ring absolute -inset-3 rounded-full border border-amber-400/50" style={{ animationDelay: '1.2s' }} aria-hidden="true" />
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={personaName}
              width={416}
              height={416}
              decoding="async"
              className="w-52 h-52 rounded-full object-cover object-top border-[3px] border-amber-400 shadow-[0_0_28px_rgba(246,168,71,0.55)]"
              style={night ? { filter: 'brightness(0.85) sepia(0.12)' } : undefined}
            />
          ) : (
            <div className="w-52 h-52 rounded-full border-[3px] border-amber-400 grid place-items-center">
              <User className="w-16 h-16 text-amber-400" />
            </div>
          )}
        </div>
        <p className={`mt-8 text-sm inline-flex items-center gap-1.5 ${night ? 'text-[#c9a57a]' : 'text-[#9a6a35]'}`}>
          {night ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          {personaName} · {moodLabel}
        </p>
        <span className="mt-2 px-3 py-1 rounded-full border border-amber-400/70 bg-amber-400/10 text-xs text-amber-500">
          {night ? 'Night Calm · soft glow active' : 'Day mode · light theme'}
        </span>
        {gestureNote && (
          <p role="status" className={`mt-3 text-sm ${night ? 'text-[#e6d3b8]' : 'text-[#6b4a2a]'}`}>
            {gestureNote}
          </p>
        )}
        <div className="sofey-chip-rail mt-5 max-w-full">
          {GESTURES.map(({ key, label, expr, line, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => runGesture(expr, line)}
              className={`min-h-[44px] px-3.5 rounded-full border inline-flex items-center gap-1.5 text-xs font-medium transition-colors shrink-0 ${night ? 'bg-white/5 border-[#6b4a2a] hover:bg-white/10' : 'bg-white/60 border-[#e0bd8f] hover:bg-white'}`}
            >
              <Icon className="w-4 h-4 text-amber-500" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative w-full flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <div className="w-full max-w-xs flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => (onOpenCall ? onOpenCall() : onClose())}
            aria-label={`Call ${personaName}`}
            className="min-h-[52px] min-w-[64px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium opacity-90"
          >
            <Phone className="w-5 h-5" />
            Call
          </button>
          <button
            type="button"
            onClick={onOpenChat || onClose}
            aria-label={`Chat with ${personaName}`}
            className="w-20 h-20 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 grid place-items-center shadow-lg shadow-amber-500/40"
          >
            <MessageSquare className="w-8 h-8 text-[#3a2108]" />
          </button>
        </div>
        <p className="text-xs opacity-60">Tap to chat with {personaName}</p>
      </div>
    </div>
  );
};
