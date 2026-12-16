import React, { useEffect, useState } from 'react';
import { getLookId, introEnabled } from '../lib/looks';
import { isCustomLook } from '../lib/customLooks';
import { AvatarPortrait } from './AvatarPortrait';

let shownThisLaunch = false;

/**
 * Opening screen: her launch clip (seamless back-and-forth loop, muted) with her
 * name. Stays until you tap. Falls back to a gently moving still if video fails.
 */
export const IntroSplash: React.FC<{ name: string; avatarSrc?: string | null; onDone?: () => void }> = ({ name, avatarSrc, onDone }) => {
  const [show, setShow] = useState(() => !shownThisLaunch && introEnabled());
  const [leaving, setLeaving] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const base = import.meta.env.BASE_URL;

  useEffect(() => {
    if (show) shownThisLaunch = true;
  }, [show]);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setShow(false), 450);
    return () => clearTimeout(t);
  }, [leaving]);

  if (!show) return null;
  const still = avatarSrc || `${base}brand/logo.jpg`;
  // The bundled clip is her shipped face. Once he has chosen a picture of his own,
  // the opening screen shows that picture instead, so the splash and every other
  // portrait in the app are the same face.
  const [ownPicture] = useState(
    () => isCustomLook(getLookId()) || Boolean(avatarSrc && avatarSrc.startsWith('data:')),
  );
  const showClip = !videoFailed && !ownPicture;
  return (
    <div
      className={`fixed inset-0 z-[100] bg-black overflow-hidden ${leaving ? 'clara-intro-fade' : ''}`}
      onClick={() => setLeaving(true)}
      role="dialog"
      aria-label={`${name} intro. Tap to start`}
    >
      {showClip ? (
        <video
          src={`${base}brand/intro-sofey.mp4`}
          poster={`${base}brand/intro-sofey-poster.jpg`}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          onError={() => setVideoFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-[50%_30%]"
        />
      ) : (
        <>
          {ownPicture ? (
            <div className="absolute inset-0 sofey-breathe">
              <AvatarPortrait
                src={avatarSrc ?? null}
                name={name}
                sizeClass="w-full h-full"
                roundedClass="rounded-none"
                objectClass="object-[50%_20%]"
              />
            </div>
          ) : (
            <img src={still} alt="" className="absolute inset-0 w-full h-full object-cover object-[50%_20%] sofey-breathe" />
          )}
          <div className="absolute inset-0 sofey-glow bg-[radial-gradient(ellipse_at_50%_35%,rgba(255,200,120,0.35),transparent_60%)]" />
        </>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/25" />
      <div className="absolute inset-x-0 bottom-0 p-8 pb-14 text-center text-white">
        <p className="font-display text-5xl font-bold tracking-tight drop-shadow-lg">{name}</p>
        <p className="mt-2 text-base text-amber-100/95">Your AI companion</p>
        <p className="mt-6 text-sm text-white/80">Tap to start</p>
      </div>
    </div>
  );
};
