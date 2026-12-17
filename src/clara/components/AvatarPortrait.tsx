// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import { User } from 'lucide-react';
import { useExpression, useLookId } from '../lib/looks';
import { SofeyFace } from './SofeyFace';
import { CustomLookMedia } from './CustomLookMedia';
import { isCustomLook, useCustomLooks } from '../lib/customLooks';
import { EXPRESSION_SLOT, stillFor, type Slot } from '../lib/sofeyMedia';

interface AvatarPortraitProps {
  src: string | null;
  name: string;
  sizeClass?: string;
  roundedClass?: string;
  /**
   * Where the still image should sit inside the frame. A full-length portrait
   * cropped into a circle loses the top of the head with a plain centre crop,
   * so the stage passes a face-centred position. Default keeps the old centre
   * crop, so no other screen changes.
   */
  objectClass?: string;
  /**
   * Show exactly the portrait handed in, ignoring the one app-wide appearance.
   * A grid that lists several faces must do this, otherwise every card shows the
   * same active look and the grid stops being a choice.
   */
  ignoreLook?: boolean;
  /**
   * Force one approved slot instead of her current expression: the home heart
   * plays her idle loop, both call screens play the call clip.
   */
  slot?: Slot;
  /** A tiny avatar (a 32 px header face) takes the still for that expression. */
  still?: boolean;
}

export const AvatarPortrait: React.FC<AvatarPortraitProps> = ({
  src,
  name,
  sizeClass = 'w-11 h-11',
  roundedClass = 'rounded-full',
  objectClass = '',
  ignoreLook = false,
  slot,
  still = false,
}) => {
  const [failed, setFailed] = useState(false);
  const lookId = useLookId();
  const expression = useExpression();
  const customs = useCustomLooks();
  const custom = !ignoreLook && isCustomLook(lookId) ? customs.find((l) => l.id === lookId) : undefined;

  if (custom) {
    return (
      <CustomLookMedia
        look={custom}
        label={`${name} avatar`}
        className={`${sizeClass} ${roundedClass} shrink-0 border border-slate-200 dark:border-slate-800`}
      />
    );
  }

  // The bundled set: the one approved picture or clip for this gesture
  // (lib/sofeyMedia.ts). One photo is never stretched across the other slots.
  if (!ignoreLook && lookId === 'sofey') {
    const chosen = slot || EXPRESSION_SLOT[expression];
    const asStill = still || chosen.kind === 'image';
    const media: Slot = asStill
      ? { kind: 'image', src: chosen.kind === 'image' ? chosen.src : stillFor(expression) }
      : chosen;
    return (
      <SofeyFace
        slot={media}
        label={`${name} avatar`}
        sizeClass={`${sizeClass} ${roundedClass} shrink-0 border border-slate-200 dark:border-slate-800`}
        objectClass={objectClass}
        poster={stillFor(expression)}
      />
    );
  }

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} ${roundedClass} flex items-center justify-center bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-display font-semibold shrink-0 border border-slate-300 dark:border-slate-700`}
        aria-label={name}
      >
        {name ? name.slice(0, 1).toUpperCase() : <User className="w-5 h-5" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${name} avatar portrait`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} ${roundedClass} object-cover ${objectClass} shrink-0 border border-slate-200 dark:border-slate-800`}
    />
  );
};
