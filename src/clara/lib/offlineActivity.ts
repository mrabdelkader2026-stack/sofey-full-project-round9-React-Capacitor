import { brainReady, brainReply } from './offlineBrain';

/**
 * Activities (a story, a joke, a bit of encouragement) used to be a cloud-only feature that
 * told the user to go and add a Gemini key. They now run on the local model the same way
 * chat does, and when no model is loaded the app says exactly that.
 */
export type LocalActivityType = 'story' | 'joke' | 'encouragement' | 'sweet' | 'trivia' | 'recommendations' | 'briefing';

const SYSTEM = [
  'You are a warm, playful companion writing a short piece for one person.',
  'Write only the piece itself: no headings, no lists, no commentary, no questions back.',
  'Keep it in the language the request is written in.',
].join(' ');

const PROMPTS: Partial<Record<LocalActivityType, string>> = {
  story:
    'Write a slow, soothing bedtime story of about 250 words, second person, calm imagery, nothing exciting. End on a resting note.',
  briefing:
    'Write a short morning briefing of 3 to 5 sentences using the details given. Warm, practical, no lists.',
  joke: 'Tell one short, clean joke.',
  encouragement: 'Write two warm sentences of encouragement for the person reading this.',
  sweet: 'Write two short, affectionate sentences.',
};

/** The plain truth when there is no local model: say so, do not point at the cloud. */
export function noModelMessage(type: LocalActivityType): string {
  const what = type === 'story' ? 'A story' : 'This';
  return `${what} needs an on-device model. Import a model in Voices, On-device brain, and it works with no connection at all.`;
}

export function localActivitySupported(type: LocalActivityType): boolean {
  return Boolean(PROMPTS[type]);
}

/**
 * Generates an activity on this phone. Returns null when no model is loaded or the model
 * produced nothing usable, so the caller can fall back to its own built-in copy.
 */
export async function localActivity(
  type: LocalActivityType,
  extra: { name?: string; nick?: string; context?: string; maxTokens?: number } = {}
): Promise<string | null> {
  const prompt = PROMPTS[type];
  if (!prompt || !brainReady()) return null;
  const who = [extra.name ? `Her name is ${extra.name}.` : '', extra.nick ? `She calls the user ${extra.nick}.` : '']
    .filter(Boolean)
    .join(' ');
  const request = [prompt, who, extra.context || ''].filter(Boolean).join('\n\n');
  try {
    const out = await brainReply(SYSTEM, [{ role: 'user', content: request }], undefined, undefined, {
      maxTokens: extra.maxTokens ?? 400,
      temperature: 0.85,
    });
    const text = (out || '').trim();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}
