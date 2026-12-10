// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Work tasks Clara can do with text: summarise, rewrite, translate, write
 * emails, pull out to-dos, explain, brainstorm and more.
 * Runs on the on-device model when offline (or when chosen), and on Gemini
 * when online. Long texts are split into parts, done part by part, then joined.
 */
import { brainReady, brainReply } from './offlineBrain';
import { authFetch, hasBackend } from './backend';
import { isNetworkError, isOnline, markBackendUnreachable } from './connectivity';

export type TaskId =
  | 'summarize'
  | 'notes'
  | 'todo'
  | 'email'
  | 'reply'
  | 'rewrite_formal'
  | 'rewrite_friendly'
  | 'shorten'
  | 'grammar'
  | 'translate'
  | 'explain'
  | 'brainstorm'
  | 'plan'
  | 'meeting'
  | 'ask';

export interface TaskDef {
  id: TaskId;
  label: string;
  hint: string;
  /** Instruction for the model. {lang} is replaced for translate. */
  prompt: string;
  maxTokens: number;
  temperature: number;
  /** Long input is handled in parts (map), then combined (reduce). */
  chunked?: boolean;
}

const SAME_LANG = 'Write in the same language as the text unless told otherwise.';

export const TASKS: TaskDef[] = [
  { id: 'summarize', label: 'Summarise', hint: 'Short summary of any text', prompt: `Summarise the text in 3-5 short bullet points with the key facts, numbers and deadlines. ${SAME_LANG} Output only the bullets.`, maxTokens: 260, temperature: 0.3, chunked: true },
  { id: 'notes', label: 'Study notes', hint: 'Clear notes with headings', prompt: `Turn the text into clear study notes: short headings and bullet points, keep every important fact. ${SAME_LANG} Output only the notes.`, maxTokens: 500, temperature: 0.3, chunked: true },
  { id: 'todo', label: 'To-do list', hint: 'Pull out tasks and deadlines', prompt: 'List every action item in the text, one per line, starting with "- ". Start each with a verb. Add the deadline in brackets if one is mentioned. Output only the list.', maxTokens: 300, temperature: 0.2, chunked: true },
  { id: 'email', label: 'Write email', hint: 'Describe what the email should say', prompt: `Write a clear, polite email based on the request. Include a subject line first as "Subject: ...". Keep it short. ${SAME_LANG}`, maxTokens: 380, temperature: 0.5 },
  { id: 'reply', label: 'Reply to message', hint: 'Paste a message you received', prompt: `Write a friendly, professional reply to this message. Answer every question in it. Keep it short. ${SAME_LANG} Output only the reply.`, maxTokens: 300, temperature: 0.5 },
  { id: 'rewrite_formal', label: 'Make formal', hint: 'Professional tone', prompt: `Rewrite the text in a professional, formal tone. Keep the meaning. ${SAME_LANG} Output only the rewritten text.`, maxTokens: 450, temperature: 0.4 },
  { id: 'rewrite_friendly', label: 'Make friendly', hint: 'Warm, casual tone', prompt: `Rewrite the text in a warm, friendly, natural tone. Keep the meaning. ${SAME_LANG} Output only the rewritten text.`, maxTokens: 450, temperature: 0.6 },
  { id: 'shorten', label: 'Shorten', hint: 'Half the length', prompt: `Rewrite the text at about half the length. Keep all key information. ${SAME_LANG} Output only the result.`, maxTokens: 350, temperature: 0.3 },
  { id: 'grammar', label: 'Fix grammar', hint: 'Spelling and grammar', prompt: `Correct the spelling, grammar and punctuation. Change nothing else. ${SAME_LANG} Output only the corrected text.`, maxTokens: 450, temperature: 0.1 },
  { id: 'translate', label: 'Translate', hint: 'To the language you pick', prompt: 'Translate the text into {lang}. Keep names, numbers and formatting. Output only the translation.', maxTokens: 500, temperature: 0.2, chunked: true },
  { id: 'explain', label: 'Explain simply', hint: 'Explain like I am new to it', prompt: `Explain this simply, as if to a smart beginner, in a short paragraph and one example. ${SAME_LANG}`, maxTokens: 320, temperature: 0.5 },
  { id: 'brainstorm', label: 'Ideas', hint: 'Brainstorm options', prompt: `Give 6 practical, varied ideas for this, one line each, starting with "- ". ${SAME_LANG}`, maxTokens: 300, temperature: 0.85 },
  { id: 'plan', label: 'Plan my day', hint: 'List what you need to do today', prompt: `Make a realistic time-blocked plan for today from this list. Put important and hard tasks first, add short breaks. Use lines like "09:00-10:00 Task". ${SAME_LANG}`, maxTokens: 380, temperature: 0.4 },
  { id: 'meeting', label: 'Meeting minutes', hint: 'Paste rough meeting notes', prompt: `Turn these rough notes into meeting minutes with three parts: Decisions, Action items (who, what, when), Open questions. ${SAME_LANG}`, maxTokens: 450, temperature: 0.3, chunked: true },
  { id: 'ask', label: 'Ask anything', hint: 'Any question or request', prompt: `Answer helpfully and accurately. If you are not sure, say so. ${SAME_LANG}`, maxTokens: 450, temperature: 0.6 },
];

export const LANGUAGES = ['English', 'Arabic', 'French', 'German', 'Spanish', 'Turkish', 'Italian', 'Russian', 'Chinese', 'Japanese'];

export type Engine = 'auto' | 'device' | 'online';
export type UsedEngine = 'device' | 'online';

const CHUNK = 2400;
const MAX_PARTS = 8;

function splitText(text: string): string[] {
  if (text.length <= CHUNK) return [text];
  const paras = text.split(/\n\s*\n|(?<=[.!?؟])\s+/);
  const parts: string[] = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + ' ' + p).length > CHUNK && cur) {
      parts.push(cur.trim());
      cur = '';
    }
    cur += (cur ? ' ' : '') + p;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.slice(0, MAX_PARTS);
}

/** Which engine will run, given the choice and what is available. */
export function pickEngine(choice: Engine): UsedEngine | null {
  const online = isOnline() && hasBackend();
  if (choice === 'device') return brainReady() ? 'device' : null;
  if (choice === 'online') return online ? 'online' : null;
  // Auto mode never sends task content to a cloud service. Online is an explicit opt-in.
  if (brainReady()) return 'device';
  return null;
}

async function runOnce(engine: UsedEngine, instruction: string, input: string, def: TaskDef, onToken?: (t: string) => void, signal?: AbortSignal) {
  if (engine === 'device') {
    return brainReply(
      `You are Clara, a capable personal assistant. ${instruction}`,
      [{ role: 'user', content: input }],
      onToken,
      signal,
      { maxTokens: def.maxTokens, temperature: def.temperature, turns: 1 }
    );
  }
  const res = await authFetch('/api/assistant/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      message: `${instruction}\n\nText:\n"""\n${input}\n"""`,
      history: [],
      mode: 'assistant',
      persona: { name: 'Clara', learningEnabled: false },
      userTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not finish the task.');
  const out = String(data.reply || '').trim();
  onToken?.(out);
  return out;
}

export interface TaskRun {
  text: string;
  engine: UsedEngine;
}

/** Runs a task. Streams partial output through onToken. */
export async function runTask(
  id: TaskId,
  input: string,
  opts: { lang?: string; engine?: Engine; onToken?: (t: string) => void; onStage?: (s: string) => void; signal?: AbortSignal } = {}
): Promise<TaskRun> {
  try {
    return await runTaskWith(id, input, opts);
  } catch (e) {
    // Online failed because the network or server is down: retry on the phone.
    if ((opts.engine || 'auto') === 'auto' && isNetworkError(e) && brainReady()) {
      markBackendUnreachable();
      return runTaskWith(id, input, { ...opts, engine: 'device' });
    }
    throw e;
  }
}

async function runTaskWith(
  id: TaskId,
  input: string,
  opts: { lang?: string; engine?: Engine; onToken?: (t: string) => void; onStage?: (s: string) => void; signal?: AbortSignal }
): Promise<TaskRun> {
  const def = TASKS.find((t) => t.id === id) || TASKS[TASKS.length - 1];
  const engine = pickEngine(opts.engine || 'auto');
  if (!engine) {
    throw new Error(
      opts.engine === 'online'
        ? 'Online AI is not available right now. Add your Gemini key in the Voices tab or use On-device.'
        : 'No AI is available offline yet. Download the on-device AI in the Her tab (Smart is best for work).'
    );
  }
  const instruction = def.prompt.replace('{lang}', opts.lang || 'English');
  const text = input.trim();
  if (!text) throw new Error('Type or paste some text first.');

  // Online models handle long text in one go; the phone model works part by part.
  const parts = engine === 'device' && def.chunked ? splitText(text) : [text];
  if (parts.length === 1) return { text: await runOnce(engine, instruction, parts[0], def, opts.onToken, opts.signal), engine };

  const outs: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    opts.onStage?.(`Part ${i + 1} of ${parts.length}`);
    const prefix = outs.join('\n');
    const out = await runOnce(engine, instruction, parts[i], def, (t) => opts.onToken?.(`${prefix}\n${t}`.trim()), opts.signal);
    outs.push(out);
  }
  if (id === 'translate' || id === 'todo') return { text: outs.join('\n'), engine };
  // Combine the partial results into one clean answer.
  opts.onStage?.('Combining');
  const combined = await runOnce(engine, `${instruction} The input is several partial results of one long text; merge them, remove repeats.`, outs.join('\n'), def, opts.onToken, opts.signal);
  return { text: combined, engine };
}

/** Detects a work request typed in chat, e.g. "summarize: ...", "translate to French: ...". */
export function detectTask(message: string): { id: TaskId; input: string; lang?: string } | null {
  const m = message.trim();
  const rules: Array<[RegExp, TaskId]> = [
    [/^(summari[sz]e|tl;?dr|لخص)\b[:\s-]*/i, 'summarize'],
    [/^(make|write|create)?\s*(a\s+)?to-?do( list)?\b( from)?[:\s-]*/i, 'todo'],
    [/^(write|draft|compose)\s+(an?\s+)?email\b[:\s-]*/i, 'email'],
    [/^(reply to|answer) (this|the) (message|email)\b[:\s-]*/i, 'reply'],
    [/^(make (this|it) )?(more )?formal\b[:\s-]*/i, 'rewrite_formal'],
    [/^(fix|correct) (the )?(grammar|spelling)\b[:\s-]*/i, 'grammar'],
    [/^(shorten|make (this|it) shorter)\b[:\s-]*/i, 'shorten'],
    [/^explain\b[:\s-]*/i, 'explain'],
    [/^(brainstorm|give me ideas|ideas for)\b[:\s-]*/i, 'brainstorm'],
    [/^plan my day\b[:\s-]*/i, 'plan'],
    [/^(meeting (minutes|notes))\b[:\s-]*/i, 'meeting'],
  ];
  const tr = /^translate( (this|it))?( (to|into) ([a-zA-Z]+))?[:\s-]*/i.exec(m);
  if (tr && m.length > tr[0].length + 1) {
    const lang = tr[5] ? tr[5][0].toUpperCase() + tr[5].slice(1).toLowerCase() : 'English';
    return { id: 'translate', input: m.slice(tr[0].length), lang };
  }
  for (const [re, id] of rules) {
    const r = re.exec(m);
    if (r && m.length > r[0].length + 2) return { id, input: m.slice(r[0].length) || m };
  }
  return null;
}
