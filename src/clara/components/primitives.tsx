/**
 * Sofey primitives: small, memoised, free of app state, and each one mapped to
 * exactly one `sf-*` class in clara.css. Taken from the design document's
 * primitives, adapted to Sofey: the props are generic text, because Sofey sends
 * English-only messages too, not only Arabic with an English gloss.
 */
import React, { memo, type ReactNode } from 'react';
import { dirOf, splitRuns } from '../lib/direction';

/* ---------- engine state ---------- */
export type EngineState = 'ready' | 'thinking' | 'error';

/** One dot, three states. Replaces the ad-hoc inline pill and "is thinking...". */
export const StatusDot = memo(function StatusDot({
  state = 'ready',
  label,
}: {
  state?: EngineState;
  label?: string;
}) {
  const cls = state === 'thinking' ? ' sf-dot--busy' : state === 'error' ? ' sf-dot--err' : '';
  const text = label ?? (state === 'thinking' ? 'Thinking' : state === 'error' ? 'Not available' : 'Ready');
  return <i className={`sf-dot${cls}`} role="img" aria-label={text} title={text} />;
});

/* ---------- message text ----------
   Every run of text declares its own direction. The Arabic run is dir="rtl"
   lang="ar"; a Latin run is a <bdi dir="ltr">, so an English sentence inside an
   Arabic message keeps its punctuation on the right side. dir="auto" on the
   whole paragraph could not do that: it guesses once, from the first letter. */
export const BubbleText = memo(function BubbleText({
  text,
  className = '',
  gloss,
}: {
  text: string;
  className?: string;
  gloss?: string;
}) {
  const runs = splitRuns(text || '');
  return (
    <p className={`sf-bubble__text ${className}`.trim()} dir={dirOf(text || '')}>
      {runs.map((run, i) =>
        run.dir === 'rtl' ? (
          <span key={i} dir="rtl" lang="ar">
            {run.text}
          </span>
        ) : (
          <bdi key={i} dir="ltr">
            {run.text}
          </bdi>
        )
      )}
      {gloss ? (
        <span className="sf-bubble__gloss">
          <bdi dir="ltr">{gloss}</bdi>
        </span>
      ) : null}
    </p>
  );
});

/* ---------- auto direction ----------
   For user content whose language is not known ahead of time: memory entries,
   transcripts, captions. */
export const AutoText = memo(function AutoText({
  text,
  className,
  as: Tag = 'span',
}: {
  text: string;
  className?: string;
  as?: 'span' | 'p' | 'div';
}) {
  return (
    <Tag className={className} dir={dirOf(text || '')}>
      {text}
    </Tag>
  );
});

/* ---------- typing indicator ---------- */
export const TypingBubble = memo(function TypingBubble({ label = 'Sofey is thinking' }: { label?: string }) {
  return (
    <div className="sf-bubble sf-bubble--in sf-typing-bubble" role="status" aria-live="polite">
      <span className="sf-typing" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span className="sf-sr">{label}</span>
    </div>
  );
});

/* ---------- waveform ----------
   15 bars with static heights. The animation is one keyframe on transform:
   scaleY, staggered by delay, so nothing reflows per frame while the model is
   generating or the voice is playing. */
const WAVE_HEIGHTS = [6, 12, 18, 9, 16, 22, 11, 17, 7, 14, 20, 10, 15, 8, 5];

export const Waveform = memo(function Waveform({
  active = true,
  label = 'Voice level',
}: {
  active?: boolean;
  label?: string;
}) {
  return (
    <div className={`sf-wave${active ? '' : ' sf-wave--idle'}`} role="img" aria-label={active ? label : 'Idle'}>
      {WAVE_HEIGHTS.map((h, i) => (
        <i
          key={i}
          aria-hidden
          style={{
            height: h,
            animationDelay: `${(i % 7) * 0.09}s`,
            animationDuration: `${0.9 + (i % 5) * 0.08}s`,
          }}
        />
      ))}
    </div>
  );
});

/* ---------- small shared bits ---------- */
export const ScreenReaderOnly = memo(function ScreenReaderOnly({ children }: { children: ReactNode }) {
  return <span className="sf-sr">{children}</span>;
});
