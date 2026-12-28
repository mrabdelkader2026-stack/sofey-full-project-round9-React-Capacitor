// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { EXPRESSION_FX, Expression, clipUrl, posterUrl } from '../lib/looks';
import { CLIPS_EVENT } from '../lib/personaExtras';

/**
 * Plays a look's clip for the current expression and crossfades to the next
 * clip when her expression changes. Mood effects (blush, hearts, sparkle,
 * tint, sleepy dimming) are drawn on top.
 */
export const AnimatedFace: React.FC<{
  lookId: string;
  expression: Expression;
  className?: string;
  effects?: boolean;
  label?: string;
}> = ({ lookId, expression, className = '', effects = true, label }) => {
  const [, bump] = useState(0);
  useEffect(() => {
    const h = () => bump((n) => n + 1);
    window.addEventListener(CLIPS_EVENT, h);
    return () => window.removeEventListener(CLIPS_EVENT, h);
  }, []);
  const url = clipUrl(lookId, expression);
  const fx = EXPRESSION_FX[expression];
  const refs = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)];
  const [srcs, setSrcs] = useState<[string, string]>([url, '']);
  const [front, setFront] = useState(0);
  const [videoUnavailable, setVideoUnavailable] = useState(false);
  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    setVideoUnavailable(false);
  }, [url, lookId]);

  // New clip: load it on the hidden layer, then fade it in once it is playing.
  useEffect(() => {
    if (srcs[front] === url) return;
    const back = 1 - front;
    setSrcs((s) => {
      const n = [...s] as [string, string];
      n[back] = url;
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    refs.forEach((r) => {
      if (r.current) r.current.playbackRate = fx.rate;
    });
  });

  // Save battery: pause when the app is in the background.
  useEffect(() => {
    const onVis = () =>
      refs.forEach((r) => {
        if (!r.current) return;
        if (document.hidden) r.current.pause();
        else void r.current.play().catch(() => undefined);
      });
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPlaying = (i: number) => {
    if (i !== front && srcs[i] === url) {
      setFront(i);
      // Stop the old layer after the fade.
      window.setTimeout(() => refs[1 - i].current?.pause(), 500);
    }
  };

  return (
    <div className={`relative overflow-hidden ${className}`} role="img" aria-label={label}>
      {(videoUnavailable || reducedMotion) && (
        <img src={posterUrl(lookId)} alt="" width={720} height={720} decoding="async" className="absolute inset-0 h-full w-full object-cover object-[50%_15%]" />
      )}
      {!videoUnavailable && !reducedMotion && [0, 1].map((i) =>
        srcs[i] ? (
          <video
            key={i}
            ref={refs[i]}
            src={srcs[i]}
            poster={posterUrl(lookId)}
            muted
            loop
            autoPlay
            playsInline
            preload={i === front ? "auto" : "metadata"}
            disablePictureInPicture
            onError={() => setVideoUnavailable(true)}
            onPlaying={() => onPlaying(i)}
            onLoadedData={(e) => {
              e.currentTarget.playbackRate = fx.rate;
              void e.currentTarget.play().catch(() => undefined);
            }}
            className="absolute inset-0 w-full h-full object-cover object-[50%_15%] transition-opacity duration-500"
            style={{ opacity: i === front ? 1 : 0, filter: fx.dim ? 'brightness(0.8) saturate(0.85)' : undefined }}
          />
        ) : null
      )}
      {effects && fx.tint && <div className="absolute inset-0 pointer-events-none" style={{ background: fx.tint }} />}
      {effects && fx.blush && <div className="absolute inset-0 pointer-events-none clara-blush" />}
      {effects && fx.hearts && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
          {[0, 1, 2, 3].map((k) => (
            <span key={k} className="clara-heart" style={{ left: `${18 + k * 20}%`, animationDelay: `${k * 0.9}s` }}>
              ♥
            </span>
          ))}
        </div>
      )}
      {effects && fx.sparkle && <div className="absolute inset-0 pointer-events-none clara-sparkle" aria-hidden />}
    </div>
  );
};
