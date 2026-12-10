import React from 'react';
import { CustomLook } from '../lib/customLooks';

/** Shows one of your own looks: a looping silent video, or a GIF/picture. */
export const CustomLookMedia: React.FC<{ look: CustomLook; className?: string; label: string }> = ({ look, className = '', label }) =>
  look.kind === 'video' ? (
    <video src={look.url} className={`${className} object-cover`} autoPlay loop muted playsInline aria-label={label} />
  ) : (
    <img src={look.url} alt={label} className={`${className} object-cover`} />
  );
