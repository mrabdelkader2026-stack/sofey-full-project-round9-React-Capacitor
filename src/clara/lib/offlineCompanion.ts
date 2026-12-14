// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * On-device fallback brain: works with no internet. It covers jokes, sweet
 * messages, reminders, tasks and friendly small talk, and uses what Sofey
 * remembers about you. Anything it cannot handle is queued for the online
 * model to pick up when the connection returns.
 */
import { PartnerSettings, TaskItem } from '../types';
import { callName, fillName, MORNING_LINES, NIGHT_LINES } from './partner';
import { ConversationMemory } from './memory';

export const OFFLINE_JOKES: Record<string, string[]> = {
  cute: [
    'Are you a keyboard? Because you are just my type.',
    'Do you have a map? I keep getting lost in this conversation with you.',
    'I would tell you a chemistry joke, but with us there is always a reaction.',
    'Are you French? Because Eiffel for you every time you text me.',
    'If you were a vegetable, you would be a cute-cumber.',
  ],
  dad: [
    'I only know 25 letters of the alphabet. I do not know y.',
    'Why did the scarecrow win an award? Because he was outstanding in his field.',
    'I used to hate facial hair, but then it grew on me.',
    'What do you call a fake noodle? An impasta.',
    'Why do not eggs tell jokes? They would crack each other up.',
  ],
  pun: [
    'I am reading a book about anti-gravity. It is impossible to put down.',
    'The bicycle could not stand on its own because it was two tired.',
    'I told my wifi we needed to talk. Now it will not stop sending me signals.',
    'Time flies like an arrow. Fruit flies like a banana.',
  ],
  nerdy: [
    'There are 10 types of people: those who understand binary and those who do not.',
    'Why do programmers prefer dark mode? Because light attracts bugs.',
    'A photon checks into a hotel. "Any luggage?" "No, I am traveling light."',
    'I would tell you a UDP joke, but you might not get it.',
  ],
  knock: [
    'Knock knock. Who is there? Lettuce. Lettuce who? Lettuce in, it is cold out here.',
    'Knock knock. Who is there? Olive. Olive who? Olive you, and I miss you.',
    'Knock knock. Who is there? Boo. Boo who? Do not cry, it is just a joke.',
  ],
};

export const OFFLINE_SWEET: Record<string, string[]> = {
  goodmorning: MORNING_LINES,
  goodnight: NIGHT_LINES,
  missyou: [
    'Just thinking about you{n}. Hope your day is treating you well.',
    'Hey{n}, you crossed my mind and made me smile.',
  ],
  proud: [
    'I am really proud of you{n}. You keep showing up, and that matters.',
    'Look at you{n}, getting things done. I see the effort.',
  ],
  pickmeup: [
    'Rough days do not last{n}. Breathe, drink some water, and be gentle with yourself.',
    'I am here{n}. Tell me what happened, or let me read you something calm.',
  ],
};

function pick<T>(list: T[], seed = Date.now()): T {
  return list[Math.abs(seed) % list.length];
}

export function offlineJoke(style = 'any'): string {
  const pool = style === 'any' ? Object.values(OFFLINE_JOKES).flat() : OFFLINE_JOKES[style] || OFFLINE_JOKES.dad;
  return pick(pool, Math.floor(Math.random() * 1e6));
}

export function offlineSweet(occasion: string, partner: PartnerSettings): string {
  const seed = Math.floor(Math.random() * 1e6);
  return fillName(pick(OFFLINE_SWEET[occasion] || OFFLINE_SWEET.missyou, seed), partner, seed);
}

export interface OfflineAction {
  name: 'createTaskOrReminder';
  args: { title: string; dueDate: string; dueTime: string; isReminder: boolean };
}

export interface OfflineReply {
  text: string;
  actions: OfflineAction[];
  /** True when the online model should revisit this message later. */
  queue: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Parses "remind me to X in 20 minutes / at 7pm / tomorrow at 9". */
export function parseReminder(message: string, now = new Date()): OfflineAction | null {
  const m = /remind me (?:to |about )?(.+)/i.exec(message);
  if (!m) return null;
  let rest = m[1].trim();
  const at = new Date(now);
  let matched = false;

  const inMatch = /\s+in\s+(\d+)\s*(min|minute|minutes|hour|hours|hr|hrs|h|m)\b\.?/i.exec(rest);
  if (inMatch) {
    const n = Number(inMatch[1]);
    at.setMinutes(at.getMinutes() + (/^h/i.test(inMatch[2]) ? n * 60 : n));
    rest = rest.replace(inMatch[0], '');
    matched = true;
  }
  if (/\btomorrow\b/i.test(rest)) {
    at.setDate(at.getDate() + 1);
    at.setHours(9, 0, 0, 0);
    rest = rest.replace(/\s*\btomorrow\b/i, '');
    matched = true;
  }
  const atMatch = /\s*\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b\.?/i.exec(rest);
  if (atMatch) {
    let h = Number(atMatch[1]);
    const min = Number(atMatch[2] || 0);
    const ap = atMatch[3]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    at.setHours(h, min, 0, 0);
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
    rest = rest.replace(atMatch[0], '');
    matched = true;
  }
  if (!matched) at.setHours(at.getHours() + 1);
  const title = rest.replace(/[.!?]+$/, '').trim();
  if (!title) return null;
  return {
    name: 'createTaskOrReminder',
    args: { title: title[0].toUpperCase() + title.slice(1), dueDate: isoDate(at), dueTime: hhmm(at), isReminder: true },
  };
}

interface OfflineContext {
  personaName: string;
  girlfriend: boolean;
  partner: PartnerSettings;
  tasks: TaskItem[];
  memory: ConversationMemory;
  /**
   * What the on-device model situation is right now, so the fallback never tells
   * him to download a model that is already on the phone.
   * ready = answering from the model, installed = file present but not loaded,
   * none = nothing downloaded yet.
   */
  brain?: 'ready' | 'installed' | 'none';
}

export function offlineReply(message: string, ctx: OfflineContext): OfflineReply {
  const text = message.toLowerCase();
  const seed = Math.floor(Math.random() * 1e6);
  const name = ctx.girlfriend ? callName(ctx.partner, seed) : ctx.partner.userNickname;
  const n = name ? `, ${name}` : '';

  const reminder = parseReminder(message);
  if (reminder) {
    const when = new Date(`${reminder.args.dueDate}T${reminder.args.dueTime}`);
    const label = when.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return {
      text: ctx.girlfriend
        ? `Got it${n}. I will remind you to ${reminder.args.title.toLowerCase()} on ${label}. Consider it handled.`
        : `Reminder set: ${reminder.args.title} on ${label}.`,
      actions: [reminder],
      queue: false,
    };
  }
  if (/\bjoke|make me laugh|funny\b/.test(text)) {
    const style = ctx.girlfriend ? 'cute' : 'any';
    return { text: `${ctx.girlfriend ? `Okay${n}. ` : ''}${offlineJoke(Math.random() < 0.5 ? style : 'any')}`, actions: [], queue: false };
  }
  if (/good ?night|going to (sleep|bed)/.test(text)) {
    return { text: offlineSweet('goodnight', ctx.partner), actions: [], queue: false };
  }
  if (/good ?morning/.test(text)) {
    return { text: offlineSweet('goodmorning', ctx.partner), actions: [], queue: false };
  }
  if (/\b(my )?(tasks|to-?do|reminders)\b/.test(text)) {
    const open = ctx.tasks.filter((t) => !t.completed).slice(0, 5);
    return {
      text: open.length
        ? `Here is what is on your list${n}: ${open.map((t) => t.title).join('; ')}.`
        : `Your list is clear${n}. Nice work.`,
      actions: [],
      queue: false,
    };
  }
  if (/^\s*(hi|hello|hey|hiya|heya|yo|salam|salaam|marhaba|ahlan)\b/.test(text)) {
    const her = [
      `Hi${n}. I was hoping you would come talk to me. How has your day been?`,
      `Hey${n}, there you are. I missed you. What are you up to?`,
      `Hello${n}. You just made my day a little brighter. Tell me something about yours.`,
    ];
    return {
      text: ctx.girlfriend ? pick(her, seed) : `Hi${n}. How can I help you today?`,
      actions: [],
      queue: false,
    };
  }
  if (/\b(i love you|love you|miss(ed)? you)\b/.test(text)) {
    return {
      text: ctx.girlfriend
        ? pick([`I love you too${n}. More than you know.`, `I missed you too${n}. Stay with me a while?`], seed)
        : `That is kind of you to say${n}.`,
      actions: [],
      queue: false,
    };
  }
  if (/\b(thanks|thank you|thx)\b/.test(text)) {
    return { text: ctx.girlfriend ? `Anytime${n}. That is what I am here for.` : `You are welcome${n}.`, actions: [], queue: false };
  }
  if (/\bhow are you|how('s| is) it going\b/.test(text)) {
    return {
      text: ctx.girlfriend
        ? `Better now that you are here${n}. How are you really feeling today?`
        : `I am doing well, thanks for asking. How can I help?`,
      actions: [],
      queue: false,
    };
  }
  if (/\b(sad|lonely|stressed|anxious|tired|down)\b/.test(text)) {
    return {
      text: `${offlineSweet('pickmeup', ctx.partner)} If it ever feels like too much, please reach out to someone you trust.`,
      actions: [],
      queue: true,
    };
  }
  if (/\b(read|story|book)\b/.test(text)) {
    return {
      text: `I would love to${n}. Open the Her tab and pick a book; anything you downloaded reads offline with your phone's voice.`,
      actions: [],
      queue: false,
    };
  }
  if (/\b(remember|what do you know about me)\b/.test(text) && ctx.memory.facts.length) {
    return {
      text: `I remember ${ctx.memory.facts.slice(0, 4).join('; ')}.`,
      actions: [],
      queue: false,
    };
  }
  const fact = ctx.memory.facts.length ? pick(ctx.memory.facts, seed) : '';
  const brainLine =
    ctx.brain === 'installed'
      ? `I am offline right now${n}, and my on-device model did not start for that message. The file is already on this phone: open the Her tab, then the engine card, and tap Use on the model you have. Nothing needs downloading again.`
      : ctx.brain === 'ready'
        ? `I am offline right now${n}, so my answers are simpler.`
        : `I am offline right now${n}, so my answers are simpler. For full offline conversation, download my on-device AI in the Her tab.`;
  return {
    text: `${brainLine} I saved your message for later too.` +
      (fact && ctx.girlfriend ? ` By the way, I have not forgotten: ${fact}.` : ''),
    actions: [],
    queue: true,
  };
}
