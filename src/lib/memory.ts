// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Long-term conversation memory. The app keeps a rolling summary, a list of
 * facts about you and important moments. When online, the server condenses
 * recent messages into this memory and stores a copy for your account so it
 * follows you across devices. When offline, messages wait in a queue.
 */
import { authFetch } from './backend';
import { ChatMessage } from '../types';

export interface ConversationMemory {
  summary: string;
  facts: string[];
  moments: Array<{ date: string; text: string }>;
  /** Number of messages already condensed into the memory. */
  processedCount: number;
  lastMessageId?: string;
  /** Last chat message scanned by the offline, explicit-fact learner. */
  lastLocalLearnedMessageId?: string;
  enabled: boolean;
  updatedAt: string;
  /**
   * P2.8 fact expiry: facts saved as temporary states (mood, being sick,
   * a busy week) expire after a few days; permanent traits have no entry.
   * Maps fact text -> ISO expiry timestamp.
   */
  factExpiry?: Record<string, string>;
}

const KEY = 'clara_memory_v1';
const QUEUE_KEY = 'clara_offline_queue_v1';
export const MEMORY_BATCH = 8;

export const EMPTY_MEMORY: ConversationMemory = {
  summary: '',
  facts: [],
  moments: [],
  processedCount: 0,
  enabled: true,
  updatedAt: '',
  factExpiry: {},
};

/** Temporary states fade after four days; permanent traits never expire. */
const TEMPORARY_FACT_TTL_MS = 4 * 24 * 3600_000;
const TEMPORARY_HINT =
  /\b(today|tonight|this week|this weekend|feel(?:ing)?|sick|tired|exhausted|busy|stressed|headache|cold|flu|travelling|traveling|on leave|on vacation)\b|(?:مريض|تعبان|زهقان|مشغول|متوتر|النهاردة|النهارده|اليوم|الاسبوع ده|الأسبوع ده|مسافر)/i;

/** Drops expired temporary facts; returns true when anything changed. */
export function purgeExpiredFacts(memory: ConversationMemory, now = Date.now()): ConversationMemory {
  const expiry = memory.factExpiry || {};
  const live = memory.facts.filter((fact) => {
    const until = expiry[fact];
    return !until || Date.parse(until) > now;
  });
  if (live.length === memory.facts.length) return memory;
  const nextExpiry: Record<string, string> = {};
  for (const fact of live) if (expiry[fact]) nextExpiry[fact] = expiry[fact];
  return { ...memory, facts: live, factExpiry: nextExpiry };
}

export function loadMemory(): ConversationMemory {
  try {
    const raw = localStorage.getItem(KEY);
    const loaded = raw ? { ...EMPTY_MEMORY, ...JSON.parse(raw) } : EMPTY_MEMORY;
    const purged = purgeExpiredFacts(loaded);
    if (purged !== loaded) saveMemory(purged);
    return purged;
  } catch {
    return EMPTY_MEMORY;
  }
}

export function saveMemory(memory: ConversationMemory) {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // ignore
  }
}

/**
 * Learns only facts the user explicitly asks Sofey to remember, or clearly
 * states as stable personal details. This works entirely on-device and does
 * not send chat text to a server. It deliberately avoids guessing from mood
 * or one-off conversation context.
 */
export function learnExplicitFactsOffline(
  memory: ConversationMemory,
  messages: ChatMessage[],
  learningAllowed = true
): ConversationMemory {
  if (messages.length === 0) return memory;

  const marker = memory.lastLocalLearnedMessageId;
  const markerIndex = marker ? messages.findIndex((message) => message.id === marker) : -1;
  // Chat history is capped in storage. If the marker has rolled off, inspect
  // only the newest few turns; duplicate checks below make this safe.
  const fresh = markerIndex >= 0 ? messages.slice(markerIndex + 1) : messages.slice(-8);
  const candidates: string[] = [];

  for (const message of (memory.enabled && learningAllowed ? fresh : [])) {
    if (message.role !== 'user' || !message.text) continue;
    const text = message.text.trim().replace(/\s+/g, ' ');
    // Explicit memory requests in English, French and Arabic. Keep the
    // captured value short and literal; the offline learner does not infer.
    const explicit = /^(?:please\s+)?remember(?:\s+that)?\s+(.{3,240})[.!?]?$/i.exec(text)
      || /^(?:souviens-toi(?:\s+que)?|rappelle-toi(?:\s+que)?)\s+(.{3,240})[.!?]?$/i.exec(text)
      || /^(?:تذكر(?:ي)?(?:\s+أن)?|افتكر(?:ي)?(?:\s+أن)?)\s+(.{3,240})[.!؟]?$/u.exec(text);
    if (explicit) {
      candidates.push(explicit[1].trim());
      continue;
    }

    // Conservative first-person facts; avoid capturing broad emotional or
    // temporary statements as permanent memories.
    const stable = /^(?:my name is|i work as|i work at|i live in|i am based in|i prefer|i like|i dislike|i hate|my birthday is|my job is|my profession is)\s+(.{2,160})[.!?]?$/i.exec(text)
      || /^(?:je m'appelle|j'habite à|je vis à|je travaille comme|je préfère|j'aime|je n'aime pas)\s+(.{2,160})[.!?]?$/i.exec(text)
      || /^(?:اسمي|أعمل ك|أعمل في|أسكن في|أعيش في|أفضل|أحب|لا أحب|عيد ميلادي)\s+(.{2,160})[.!؟]?$/u.exec(text);
    if (stable) candidates.push(text.replace(/[.!?؟]+$/, '').trim());
  }

  const facts = [...memory.facts];
  const factExpiry: Record<string, string> = { ...(memory.factExpiry || {}) };
  for (const candidate of candidates) {
    // Never retain credentials, financial identifiers, or access tokens.
    if (/(?:\b(password|passcode|pin code|credit card|card number|bank account|social security|ssn|api key|access token)\b|كلمة المرور|الرقم السري|رقم البطاقة|الحساب البنكي|mot de passe|numéro de carte|compte bancaire)/i.test(candidate)) continue;
    const normalized = candidate.toLocaleLowerCase();
    if (!facts.some((fact) => fact.toLocaleLowerCase() === normalized)) {
      facts.unshift(candidate);
      if (TEMPORARY_HINT.test(candidate)) {
        factExpiry[candidate] = new Date(Date.now() + TEMPORARY_FACT_TTL_MS).toISOString();
      } else {
        delete factExpiry[candidate];
      }
    }
  }

  const lastLocalLearnedMessageId = messages[messages.length - 1]?.id || marker;
  if (facts.length === memory.facts.length && lastLocalLearnedMessageId === marker) return memory;

  return {
    ...memory,
    facts: facts.slice(0, 80),
    factExpiry,
    lastLocalLearnedMessageId,
    updatedAt: new Date().toISOString(),
  };
}

/** Messages typed while offline that the online model should answer later. */
export function loadOfflineQueue(): string[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: string[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-20)));
}

/** Messages that have not yet been condensed into memory. */
export function unprocessed(messages: ChatMessage[], memory: ConversationMemory): ChatMessage[] {
  if (memory.lastMessageId) {
    const idx = messages.findIndex((m) => m.id === memory.lastMessageId);
    if (idx >= 0) return messages.slice(idx + 1);
  }
  return messages.slice(Math.min(memory.processedCount, messages.length));
}

/** Asks the server to fold new messages into the memory. */
export async function condenseMemory(
  memory: ConversationMemory,
  messages: ChatMessage[],
  personaName: string
): Promise<ConversationMemory> {
  const fresh = unprocessed(messages, memory).filter((m) => m.text && !m.id.startsWith('welcome'));
  if (!fresh.length) return memory;
  const res = await authFetch('/api/memory/condense', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personaName,
      memory: { summary: memory.summary, facts: memory.facts, moments: memory.moments },
      messages: fresh.slice(-40).map((m) => ({ role: m.role, text: m.text.slice(0, 1500), timestamp: m.timestamp })),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Memory update failed.');
  return {
    ...memory,
    summary: data.summary ?? memory.summary,
    facts: Array.isArray(data.facts) ? data.facts : memory.facts,
    moments: Array.isArray(data.moments) ? data.moments : memory.moments,
    processedCount: messages.length,
    lastMessageId: messages[messages.length - 1]?.id,
    updatedAt: new Date().toISOString(),
  };
}

/** Pulls the account copy (other devices) and keeps whichever is newer. */
/* ------------------------------------------------------------------ *
 * Per-turn retrieval (P6.x)
 *
 * The old prompt carried up to 40 facts plus 10 moments plus the summary, and
 * was allowed to reach 4,000 characters on every turn. On a phone that is pure
 * prefill cost before the first token exists. This keeps the summary and picks
 * the few facts that bear on what he just said.
 * ------------------------------------------------------------------ */

const STOP_WORDS = new Set([
  'the', 'and', 'you', 'your', 'are', 'was', 'for', 'with', 'that', 'this', 'have', 'has', 'but',
  'not', 'what', 'how', 'why', 'who', 'when', 'can', 'could', 'would', 'should', 'about', 'from',
  'they', 'them', 'his', 'her', 'she', 'him', 'its', 'were', 'been', 'being', 'just',
  'في', 'من', 'على', 'عن', 'إلى', 'الى', 'هو', 'هي', 'انا', 'أنا', 'انتي', 'إنتي', 'مش', 'و',
  'يا', 'ده', 'دي', 'اللي', 'ايه', 'إيه', 'ليه', 'كان', 'كانت', 'يكون',
]);

function keywords(text: string): string[] {
  return (text || '')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/** Facts most relevant to this turn: keyword matches first, then the newest. */
export function retrieveFacts(memory: ConversationMemory, query: string, limit = 4): string[] {
  if (!memory.enabled) return [];
  const facts = memory.facts || [];
  if (!facts.length) return [];
  const words = keywords(query);
  const scored = facts.map((fact, index) => {
    const lower = fact.toLocaleLowerCase();
    let score = 0;
    for (const word of words) if (lower.includes(word)) score += 2;
    score += Math.max(0, 1 - index / Math.max(1, facts.length));
    return { fact, score, index };
  });
  scored.sort((a, b) => (b.score === a.score ? a.index - b.index : b.score - a.score));
  return scored.slice(0, limit).map((s) => s.fact);
}

/** The per-turn memory block: summary, a few relevant facts, the newest moments. */
export function memoryPromptForTurn(memory: ConversationMemory, query: string, limit = 4): string {
  if (!memory.enabled) return '';
  const parts: string[] = [];
  if (memory.summary) parts.push(`Relationship so far: ${memory.summary}`);
  const facts = retrieveFacts(memory, query, limit);
  if (facts.length) parts.push(`Relevant facts: ${facts.join('; ')}`);
  const moments = (memory.moments || []).slice(-2);
  if (moments.length) parts.push(`Recent moments: ${moments.map((m) => `${m.date}: ${m.text}`).join('; ')}`);
  return parts.join('\n').slice(0, 1200);
}

export async function pullServerMemory(local: ConversationMemory): Promise<ConversationMemory> {
  const res = await authFetch('/api/memory');
  if (!res.ok) return local;
  const data = (await res.json()) as { memory?: Partial<ConversationMemory> };
  const remote = data.memory;
  if (!remote?.updatedAt || (local.updatedAt && local.updatedAt >= remote.updatedAt)) return local;
  return { ...local, summary: remote.summary || '', facts: remote.facts || [], moments: remote.moments || [], updatedAt: remote.updatedAt };
}

export async function pushServerMemory(memory: ConversationMemory): Promise<void> {
  await authFetch('/api/memory', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      memory: { summary: memory.summary, facts: memory.facts, moments: memory.moments, updatedAt: memory.updatedAt },
    }),
  });
}

export async function deleteServerMemory(): Promise<void> {
  await authFetch('/api/memory', { method: 'DELETE' });
}

/** Compact text for the system prompt. */
export function memoryPrompt(memory: ConversationMemory): string {
  if (!memory.enabled) return '';
  const parts = [];
  if (memory.summary) parts.push(`Relationship so far: ${memory.summary}`);
  if (memory.facts.length) parts.push(`Known facts: ${memory.facts.slice(0, 40).join('; ')}`);
  if (memory.moments.length)
    parts.push(`Important moments: ${memory.moments.slice(-10).map((m) => `${m.date}: ${m.text}`).join('; ')}`);
  return parts.join('\n').slice(0, 4000);
}

