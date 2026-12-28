import React, { useEffect, useRef } from 'react';
import { CustomLook } from '../lib/customLooks';

/** Shows one of your own looks: a looping silent video, or a GIF/picture.
 *  The decoder pauses while the app is hidden; reduced motion gets no autoplay. */
export const CustomLookMedia: React.FC<{ look: CustomLook; className?: string; label: string }> = ({ look, className = '', label }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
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
  if (look.kind === 'video') {
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return (
      <video
        ref={videoRef}
        src={look.url}
        className={`${className} object-cover`}
        autoPlay={!reduced}
        loop
        muted
        playsInline
        preload="metadata"
        disablePictureInPicture
        aria-label={label}
      />
    );
  }
  return <img src={look.url} alt={label} width={512} height={512} loading="lazy" decoding="async" className={`${className} object-cover`} />;
};
