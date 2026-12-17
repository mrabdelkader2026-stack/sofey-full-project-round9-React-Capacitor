import React, { useEffect, useRef } from 'react';
import type { Slot } from '../lib/sofeyMedia';

/**
 * Shows one slot of the approved set: a still picture, or a silent looping clip.
 * It renders the sized element itself, exactly like the plain <img> it replaces,
 * so the parent keeps owning the frame and nothing new is layered on top.
 */
export const SofeyFace: React.FC<{
  slot: Slot;
  sizeClass?: string;
  objectClass?: string;
  label?: string;
  poster?: string;
}> = ({ slot, sizeClass = '', objectClass = '', label, poster }) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  // Save battery: no clip plays while the app is in the background.
  useEffect(() => {
    const onVis = () => {
      const v = videoRef.current;
      if (!v) return;
      if (document.hidden) v.pause();
      else void v.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  if (slot.kind === 'image') {
    return (
      <img
        src={slot.src}
        alt={label || ''}
        draggable={false}
        className={`${sizeClass} object-cover ${objectClass}`}
      />
    );
  }

  return (
    <video
      ref={videoRef}
      src={slot.src}
      poster={poster}
      muted
      loop
      autoPlay
      playsInline
      preload="auto"
      disablePictureInPicture
      aria-label={label}
      className={`${sizeClass} object-cover ${objectClass}`}
    />
  );
};
