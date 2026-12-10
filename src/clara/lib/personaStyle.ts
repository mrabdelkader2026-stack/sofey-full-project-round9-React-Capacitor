import type { CompanionProfile, AssistantMode } from '../types';
import { activePersonaNote } from './personaExtras';

/** One line that shapes the on-device model's style from the tone sliders. */
export function personaStyleLine(p: Partial<CompanionProfile>): string {
  const w = p.warmth ?? 8;
  const h = p.humor ?? 6;
  const pl = p.playfulness ?? 7;
  const ex = p.expressiveness ?? 6;
  const parts = [
    w >= 8 ? 'very warm and caring' : w >= 5 ? 'friendly and kind' : 'calm and a bit reserved',
    h >= 8 ? 'witty, jokes often' : h >= 5 ? 'light humor now and then' : 'serious, little joking',
    pl >= 8 ? 'playful and charming' : pl >= 5 ? 'a little playful' : 'steady, no teasing',
    ex >= 8 ? 'expressive and descriptive' : ex >= 5 ? 'moderately expressive' : 'plain and to the point',
  ];
  const note = activePersonaNote();
  return `Personality: ${parts.join('; ')}.${note ? ` About you: ${note}` : ''}`;
}

/** Sentence-length instruction from the conciseness and expressiveness sliders. */
export function lengthLine(p: Partial<CompanionProfile>, mode: AssistantMode): string {
  const c = p.conciseness ?? 7;
  const ex = p.expressiveness ?? 6;
  const score = c - (ex - 5) * 0.5; // higher = shorter
  if (mode === 'assistant') {
    const words = score >= 8 ? 80 : score >= 5 ? 120 : 200;
    return `Keep answers under ${words} words unless asked for more. If you do not know something, say so; you are offline so you cannot check the internet.`;
  }
  const n = score >= 8 ? '1-2 short' : score >= 5 ? '1-3 short' : '3-5 fuller';
  return `Reply in ${n}, natural spoken-style sentences. No lists, no emojis.`;
}

/** Token budget and temperature for the on-device model. */
export function genOptions(p: Partial<CompanionProfile>, mode: AssistantMode): { maxTokens: number; temperature: number } {
  const c = p.conciseness ?? 7;
  const ex = p.expressiveness ?? 6;
  const pl = p.playfulness ?? 7;
  const score = c - (ex - 5) * 0.5;
  if (mode === 'assistant') {
    return { maxTokens: Math.round(Math.min(480, Math.max(220, 480 - score * 25))), temperature: 0.5 };
  }
  const maxTokens = Math.round(Math.min(260, Math.max(90, 250 - score * 15)));
  const temperature = Math.min(0.95, Math.max(0.6, 0.6 + pl * 0.035));
  return { maxTokens, temperature };
}
