// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { featuredBackground, useStageBackgroundId } from '../lib/stageBackground';
import { useCustomLooks } from '../lib/customLooks';

/**
 * Full-bleed Living Stage scene behind chat / call / Her.
 * Poster-first: the still paints immediately, one muted looping decoder
 * fades in over it, pauses when the page is hidden, and never starts at
 * all under prefers-reduced-motion. A user-imported background (IndexedDB
 * via customLooks) wins when selected; until it loads, the featured
 * poster shows so the stage is never blank.
 */
export const StageBackground: React.FC<{ className?: string }> = ({ className = '' }) => {
  const backgroundId = useStageBackgroundId();
  const customs = useCustomLooks();
  const custom = backgroundId.startsWith('custom:')
    ? customs.find((l) => l.id === backgroundId)
    : undefined;
  const featured = featuredBackground(backgroundId);
  const poster = custom && custom.kind === 'image' ? custom.url : featured.poster;
  const videoSrc = custom
    ? custom.kind === 'video'
      ? custom.url
      : undefined
    : featured.video;

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [videoReady, setVideoReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setVideoReady(false);
  }, [videoSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onVis = () => {
      if (document.hidden) v.pause();
      else void v.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [videoSrc]);

  return (
    <div className={`sofey-stage-bg ${className}`} aria-hidden="true">
      <img
        src={poster}
        alt=""
        width={540}
        height={960}
        decoding="async"
        className="sofey-stage-media"
      />
      {videoSrc && !reducedMotion && (
        <video
          key={videoSrc}
          ref={videoRef}
          src={videoSrc}
          poster={poster}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          onCanPlay={() => setVideoReady(true)}
          className="sofey-stage-media"
          style={{ opacity: videoReady ? 1 : 0, transition: 'opacity 600ms ease' }}
        />
      )}
      <div className="sofey-stage-shade" />
    </div>
  );
};
