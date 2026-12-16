// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import { User } from 'lucide-react';
import { isVideoLook, useExpression, useLookId } from '../lib/looks';
import { AnimatedFace } from './AnimatedFace';
import { CustomLookMedia } from './CustomLookMedia';
import { isCustomLook, useCustomLooks } from '../lib/customLooks';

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
   * Show exactly the portrait handed in, ignoring the one app-wide "look".
   * A grid that lists several faces must do this, otherwise every card shows the
   * same active look and the grid stops being a choice.
   */
  ignoreLook?: boolean;
}

export const AvatarPortrait: React.FC<AvatarPortraitProps> = ({
  src,
  name,
  sizeClass = 'w-11 h-11',
  roundedClass = 'rounded-full',
  objectClass = '',
  ignoreLook = false,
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

  if (!ignoreLook && isVideoLook(lookId)) {
    return (
      <AnimatedFace
        lookId={lookId}
        expression={expression}
        effects={false}
        label={`${name} avatar`}
        className={`${sizeClass} ${roundedClass} shrink-0 border border-slate-200 dark:border-slate-800 [&_video]:object-[50%_22%]`}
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
