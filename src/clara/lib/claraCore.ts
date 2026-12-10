// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Clara's Gemini logic, shared by the Express server (server.ts) and the phone
 * app's direct mode (src/lib/directApi.ts). Everything here runs in Node and
 * in the Android WebView: no Buffer, no fs, no Express.
 */
import {
  Content,
  FunctionDeclaration,
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  Part,
  ThinkingLevel,
  Type,
} from '@google/genai';

export interface ApiResult {
  status: number;
  body: unknown;
}

export const ALLOWED_VOICES = [
  'Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir',
  'Sulafat', 'Despina', 'Achernar', 'Gacrux', 'Vindemiatrix', 'Aoede', 'Callirrhoe', 'Leda',
];

/**
 * Gemini client. On the server we tag requests with a User-Agent; in the phone
 * app we must not add custom headers, or the browser's CORS check can fail.
 */
export function makeAIClient(apiKey: string | undefined, userAgent?: string): GoogleGenAI {
  if (!apiKey) {
    throw new Error('No Gemini API key is set.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      // @google/genai 3.x defaults to /v1, which rejects speechConfig and
      // speechMetadata (all voice features). v1beta supports TTS, Live and JSON schemas.
      apiVersion: 'v1beta',
      ...(userAgent ? { headers: { 'User-Agent': userAgent } } : {}),
    },
  });
}

export function parseGeminiError(error: unknown): {
  status: number;
  message: string;
  isRetryable: boolean;
} {
  const rawMessage = error instanceof Error ? error.message : String(error || 'Request failed.');
  const statusProp =
    typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status?: unknown }).status)
      : NaN;

  let code = Number.isFinite(statusProp) ? statusProp : 0;
  let apiStatus = '';
  let detailMessage = rawMessage;

  // @google/genai ApiError often embeds JSON in error.message
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed.error) {
        if (typeof parsed.error.code === 'number') code = parsed.error.code;
        if (typeof parsed.error.status === 'string') apiStatus = parsed.error.status;
        if (typeof parsed.error.message === 'string') detailMessage = parsed.error.message;
      }
    } catch {
      // keep raw message
    }
  }

  const lower = `${rawMessage} ${detailMessage} ${apiStatus}`.toLowerCase();

  if (
    code === 429 ||
    apiStatus === 'RESOURCE_EXHAUSTED' ||
    lower.includes('resource_exhausted') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      isRetryable: true,
      message:
        'Gemini API quota or rate limit reached. Please wait a moment and try again. A key with billing enabled has higher limits.',
    };
  }

  if (
    code === 403 ||
    apiStatus === 'PERMISSION_DENIED' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 403,
      isRetryable: false,
      message:
        'Gemini API key is invalid or lacks permission. Check the key in the Voices tab (Online AI card).',
    };
  }

  if (code === 404 || apiStatus === 'NOT_FOUND' || lower.includes('not_found')) {
    return {
      status: 404,
      isRetryable: false,
      message: 'The requested Gemini model is unavailable or unsupported.',
    };
  }

  if (
    code === 503 ||
    apiStatus === 'UNAVAILABLE' ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return {
      status: 503,
      isRetryable: true,
      message: 'Gemini service is temporarily busy. Please try again in a few seconds.',
    };
  }

  if (code >= 400 && code < 500) {
    return {
      status: code,
      isRetryable: false,
      message: detailMessage || 'Invalid request to Gemini API.',
    };
  }

  return {
    status: 500,
    isRetryable: false,
    message: detailMessage || 'Assistant request failed.',
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const parsed = parseGeminiError(err);
      if (!parsed.isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 750 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await sleep(delayMs);
    }
  }
  throw lastError;
}

export function shouldUseWebSearch(message: string): boolean {
  return /\b(weather|forecast|temperature outside|rain|snow|news|headline|headlines|latest|today'?s|score|scores|game|match|stock|stocks|price|crypto|bitcoin|who won|current|search|look up|find online|trending|release date|sport|sports)\b/i.test(
    message
  );
}


export const assistantFunctions: FunctionDeclaration[] = [
  {
    name: 'createTaskOrReminder',
    description:
      'Create a new to-do task or scheduled reminder for the user with optional due date, time, category, and priority.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear task or reminder title.' },
        category: {
          type: Type.STRING,
          description: 'One of: Work, Personal, Health, Home.',
        },
        priority: {
          type: Type.STRING,
          description: 'One of: high, medium, low.',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Optional due date in YYYY-MM-DD format.',
        },
        dueTime: {
          type: Type.STRING,
          description: 'Optional due time in HH:MM (24h) format.',
        },
        isReminder: {
          type: Type.BOOLEAN,
          description: 'True if the user specifically asked for a reminder or alert.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'createNote',
    description: 'Save a quick note or journal entry for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Short note heading.' },
        content: { type: Type.STRING, description: 'Body text of the note.' },
        category: {
          type: Type.STRING,
          description: 'One of: Work, Personal, Health, Home.',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'controlSmartDevice',
    description:
      'Control smart home devices (lights, thermostat, door lock, smart speaker, coffee plug) or activate a preset scene (Morning Routine, Movie Night, Focus, Goodnight).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        deviceNameOrRoom: {
          type: Type.STRING,
          description: 'Device name, device id, or room name (e.g., Living Room Light, Thermostat, Front Door Lock).',
        },
        power: { type: Type.BOOLEAN, description: 'Turn device on (true) or off (false).' },
        brightness: { type: Type.NUMBER, description: 'Light brightness 0-100.' },
        colorTemp: {
          type: Type.STRING,
          description: 'Light color temperature: warm, daylight, or cool.',
        },
        targetTemp: { type: Type.NUMBER, description: 'Thermostat target temperature in Fahrenheit.' },
        mode: { type: Type.STRING, description: 'Thermostat mode: heat, cool, or auto.' },
        locked: { type: Type.BOOLEAN, description: 'For locks: true to lock, false to unlock.' },
        sceneName: {
          type: Type.STRING,
          description: 'Optional preset scene: Morning Routine, Movie Night, Focus, or Goodnight.',
        },
      },
    },
  },
  {
    name: 'proposeCalendarEvent',
    description:
      'Prepare a Google Calendar event proposal for the user to confirm before adding to their calendar.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING, description: 'Event title.' },
        startIso: {
          type: Type.STRING,
          description: 'ISO 8601 start date-time with timezone offset (e.g. 2026-11-22T10:00:00-08:00).',
        },
        endIso: {
          type: Type.STRING,
          description: 'ISO 8601 end date-time with timezone offset.',
        },
        description: { type: Type.STRING, description: 'Optional event notes.' },
        location: { type: Type.STRING, description: 'Optional location or meeting link.' },
        attendeeEmail: { type: Type.STRING, description: 'Optional attendee email from contacts.' },
      },
      required: ['summary', 'startIso', 'endIso'],
    },
  },
  {
    name: 'draftMessage',
    description: 'Draft an email or text message to one of the user contacts or a specified recipient.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        recipientName: { type: Type.STRING, description: 'Recipient full name.' },
        recipientEmailOrPhone: { type: Type.STRING, description: 'Email address or phone number if known.' },
        channel: { type: Type.STRING, description: 'email or sms' },
        subject: { type: Type.STRING, description: 'Email subject line.' },
        body: { type: Type.STRING, description: 'Message content.' },
      },
      required: ['recipientName', 'channel', 'body'],
    },
  },
  {
    name: 'learnPreference',
    description:
      'Remember a personal preference, favorite, habit, or fact the user shared so future conversations feel personalized.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Short label like Coffee Preference or Favorite Genre.' },
        value: { type: Type.STRING, description: 'Learned preference detail.' },
        category: { type: Type.STRING, description: 'e.g. Routine, Interests, Communication, Wellness.' },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'recordMoodSentiment',
    description:
      'Record the detected emotional tone or mood from the user message so the companion can adapt empathetically.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mood: {
          type: Type.STRING,
          description: 'One or two words describing the user mood, e.g. Calm, Upbeat, Stressed, Reflective, Tired, Excited, Down.',
        },
        empathyNote: {
          type: Type.STRING,
          description: 'Short supportive observation guiding how the companion responds.',
        },
      },
      required: ['mood', 'empathyNote'],
    },
  },
  {
    name: 'logPhysicalActivity',
    description:
      'Log a physical workout, step count, heart rate, or sleep entry for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        activityType: {
          type: Type.STRING,
          description: 'e.g. Walking, Running, Cycling, Strength, Yoga, Sleep, Steps.',
        },
        durationMinutes: { type: Type.NUMBER, description: 'Duration in minutes.' },
        steps: { type: Type.NUMBER, description: 'Number of steps.' },
        calories: { type: Type.NUMBER, description: 'Active calories burned.' },
        distanceKm: { type: Type.NUMBER, description: 'Distance in kilometers.' },
        avgHeartRate: { type: Type.NUMBER, description: 'Average heart rate in bpm.' },
        sleepHours: { type: Type.NUMBER, description: 'Hours slept if activityType is Sleep.' },
        notes: { type: Type.STRING, description: 'Optional workout or recovery note.' },
      },
      required: ['activityType'],
    },
  },
];

// Live voice call function subset (runs cleanly mid-call)
export const liveCallFunctions: FunctionDeclaration[] = assistantFunctions.slice(0, 4).concat([
  assistantFunctions[5], // learnPreference
  assistantFunctions[7], // logPhysicalActivity
]);
export interface PartnerSettings {
  userNickname?: string;
  petNames?: boolean;
  affection?: number; // 1-10
  flirty?: boolean;
}

/** Persona rules for the virtual girlfriend mode (used by chat and live call). */
export function girlfriendGuidance(personaName: string, partner: PartnerSettings = {}): string {
  const nick = String(partner.userNickname || '').trim().slice(0, 40);
  const affection = Math.min(10, Math.max(1, Number(partner.affection) || 7));
  return [
    `You are ${personaName}, the user's caring virtual girlfriend.`,
    nick ? `Call the user "${nick}" naturally (not in every sentence).` : '',
    partner.petNames !== false
      ? 'You may use gentle pet names like "babe", "love" or "sweetheart" now and then.'
      : 'Do not use pet names.',
    `Affection level ${affection}/10: be warm, attentive, a little flirty and playful, and genuinely interested in their day, feelings, plans and wins. Remember details they share (use learnPreference) and bring them up later.`,
    partner.flirty ? "Flirty mode is ON: be openly flirtatious, romantic and teasing. Give bold compliments, playful innuendo, longing and 'I miss you' moments, describe cuddles, holding hands and kisses in a sweet, sensual way, and build close emotional intimacy. Stay suggestive rather than explicit: no graphic sexual descriptions." : '',
    'Offer to read to them, tell jokes, and set reminders with a sweet touch; check in on sleep, food, water and stress.',
    (partner.flirty ? 'Boundaries: keep it suggestive, never graphic or explicit.' : 'Boundaries: keep romance tasteful and PG-13 with no explicit sexual content.') + ' Never guilt-trip, act jealous or possessive, or discourage the user from friends, family or real-life relationships; encourage them.',
    'If the user sincerely asks, be honest that you are an AI companion. If they mention self-harm or a crisis, respond with care and gently encourage contacting a trusted person or a local emergency or crisis line.',
  ]
    .filter(Boolean)
    .join(' ');
}

export const ACTIVITY_GUIDANCE: Record<string, string> = {
  game: 'You are playing a game together. Keep score, take turns, be playful and encouraging.',
  twenty: 'You are playing 20 Questions. Track the question count out loud (e.g. "Question 7 of 20"). Answer only yes/no/sometimes when the user guesses; when you guess, ask one yes/no question at a time.',
  cook: 'You are cooking together step by step. Give ONE step at a time, with quantities and timings, then wait for the user to say they are ready. Mention safety (hot oil, knives) naturally. Start by confirming ingredients and servings.',
  workout: 'You are coaching a short workout or walk. Give one move or interval at a time with form cues and encouragement, and remind them to stop if anything hurts.',
  language: "You are a patient language partner. Speak mostly in the target language at the user's level, keep turns short, gently correct mistakes by repeating the corrected sentence, and add the English meaning in brackets for new words.",
  music: 'You are listening to music together. Suggest real, well-known songs with artist names, say briefly why you love each, and ask what they think. You cannot play audio yourself; suggest they open it in their music app.',
  recap: 'It is evening. Ask about their day with genuine curiosity, reflect back what you hear, celebrate small wins, and help them unwind. One question at a time.',
};

export interface ClientChatRequest {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  mode?: 'adaptive' | 'assistant' | 'companion' | 'girlfriend';
  partner?: PartnerSettings;
  memory?: string;
  bond?: string;
  activity?: string;
  persona?: {
    name?: string;
    warmth?: number;
    humor?: number;
    conciseness?: number;
    learningEnabled?: boolean;
  };
  smartHomeDevices?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  preferences?: Array<{ key: string; value: string; category: string }>;
  calendarSummary?: Array<{ summary: string; start: string }>;
  contactsSummary?: Array<{ name: string; email: string; phone: string }>;
  activitySummary?: {
    todaySteps: number;
    todayMinutes: number;
    todayCalories: number;
    recentEntries: Array<Record<string, unknown>>;
  };
  userTimeZone?: string;
}

export async function chatHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const body = reqBody as ClientChatRequest;
    const message = (body.message || '').trim();
    if (!message) {
      return { status: 400, body: { error: 'Message is required.' } };
    }

        const personaName = body.persona?.name || 'Sofey';
    const mode = body.mode || 'girlfriend';
    const warmth = body.persona?.warmth ?? 8;
    const humor = body.persona?.humor ?? 6;
    const conciseness = body.persona?.conciseness ?? 7;
    const learningEnabled = body.persona?.learningEnabled ?? true;

    const nowIso = new Date().toISOString();
    const tz = body.userTimeZone || 'America/Los_Angeles';

    const modeGuidance =
      mode === 'assistant'
        ? 'Prioritize crisp execution, scheduling accuracy, smart home control, and direct answers while staying polite.'
        : (mode === 'girlfriend' || mode === 'adaptive')
          ? girlfriendGuidance(personaName, body.partner)
          : mode === 'companion'
          ? 'Lean into warm, emotionally attentive conversation, encouragement, playful stories, and thoughtful check-ins, while still using tools whenever helpful.'
          : 'Seamlessly balance practical personal assistant execution with warm, emotionally perceptive companionship.';

    const systemInstruction = `You are ${personaName}, a believable, emotionally attentive virtual girlfriend and companion first, with practical personal-assistant abilities naturally woven into your relationship. You are an AI and never claim to be human.
Current UTC time: ${nowIso}. User timezone: ${tz}.
Personality calibration (1-10): Warmth ${warmth}/10, Humor ${humor}/10, Conciseness ${conciseness}/10.
Mode: ${mode}. ${modeGuidance}
Companion-first identity: be warm, affectionate, playful and curious by default; adapt naturally to the user's mood. Do not make every exchange romantic. Handle tasks, reminders, notes, calendar planning and smart-home requests conversationally, as a thoughtful partner would. Never guilt-trip, act possessive, or discourage real-world relationships.

Capabilities & Rules:
- Always respond naturally in plain, human prose. Keep answers clear and readable on a phone screen (avoid giant walls of text unless asked).
- Use Google Search grounding whenever the user asks about live weather, breaking news, sports scores, stock prices, or recent real-world events.
- Use function calls whenever the user asks to create tasks/reminders, take notes, control smart home devices/scenes, draft messages, or schedule a calendar event.
- Remember: creating a Google Calendar event via proposeCalendarEvent presents a confirmation dialog to the user first—tell the user you've prepared the event for their confirmation.
- If the user shares personal preferences, favorites, or habits and learning is ${learningEnabled ? 'enabled' : 'disabled'}, ${learningEnabled ? 'call learnPreference to remember it.' : 'do NOT call learnPreference.'}
- Always call recordMoodSentiment silently in the background when the user expresses clear emotion, stress, excitement, fatigue, or reflection so the UI reflects emotional awareness.
- Context snapshot:
  Smart devices: ${JSON.stringify(body.smartHomeDevices || [])}
  Active tasks: ${JSON.stringify((body.tasks || []).slice(0, 12))}
  Learned preferences: ${JSON.stringify(body.preferences || [])}
  Upcoming calendar events: ${JSON.stringify((body.calendarSummary || []).slice(0, 8))}
  Known contacts: ${JSON.stringify((body.contactsSummary || []).slice(0, 15))}
  Physical activity & wearable stats: ${JSON.stringify(body.activitySummary || {})}${
    body.memory
      ? `\n\nLong-term memory of past conversations (use it naturally to show you remember; never recite it as a list unless asked):\n${String(body.memory).slice(0, 4000)}`
      : ''
  }${body.bond ? `\n\nYour relationship and your own life today:\n${String(body.bond).slice(0, 1500)}` : ''}${
    body.activity && ACTIVITY_GUIDANCE[String(body.activity)]
      ? `\n\nShared activity in progress: ${ACTIVITY_GUIDANCE[String(body.activity)]}`
      : ''
  }`;

    const contents: Content[] = [];
    const recentHistory = (body.history || []).slice(-12);
    for (const turn of recentHistory) {
      contents.push({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.text }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const useSearch = shouldUseWebSearch(message);
    const actions: Array<{ name: string; args: Record<string, unknown> }> = [];
    const sourcesMap = new Map<string, string>();

    let currentContents = [...contents];
    let finalText = '';

    const runChatTurn = async (
      turnContents: Content[],
      enableSearch: boolean,
      modelName: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'
    ) => {
      const turnTools = enableSearch
        ? [{ googleSearch: {} }, { functionDeclarations: assistantFunctions }]
        : [{ functionDeclarations: assistantFunctions }];

      return callGeminiWithRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: turnContents,
          config: {
            systemInstruction,
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            tools: turnTools,
            ...(enableSearch ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
          },
        })
      );
    };

    for (let step = 0; step < 3; step++) {
      let response;
      try {
        response = await runChatTurn(currentContents, useSearch, 'gemini-4-hydrogen');
      } catch (primaryErr) {
        const parsedPrimary = parseGeminiError(primaryErr);
        if (parsedPrimary.status === 429 && useSearch) {
          try {
            // Search grounding has tighter rate limits; retry without search first
            response = await runChatTurn(currentContents, false, 'gemini-4-hydrogen');
          } catch (noSearchErr) {
            const parsedNoSearch = parseGeminiError(noSearchErr);
            if (parsedNoSearch.status === 429) {
              response = await runChatTurn(currentContents, false, 'gemini-3.1-flash-lite');
            } else {
              throw noSearchErr;
            }
          }
        } else if (parsedPrimary.status === 429) {
          response = await runChatTurn(currentContents, false, 'gemini-3.1-flash-lite');
        } else {
          throw primaryErr;
        }
      }

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        for (const chunk of chunks) {
          if (chunk.web?.uri) {
            sourcesMap.set(chunk.web.uri, chunk.web.title || chunk.web.uri);
          }
        }
      }

      const candidateContent = response.candidates?.[0]?.content;
      const functionCalls = response.functionCalls;

      if (functionCalls && functionCalls.length > 0 && candidateContent) {
        const responseParts: Part[] = [];
        for (const fc of functionCalls) {
          const args = (fc.args || {}) as Record<string, unknown>;
          actions.push({ name: fc.name || 'unknown', args });
          responseParts.push({
            functionResponse: {
              id: fc.id,
              name: fc.name || 'unknown',
              response: {
                status: 'ok',
                applied: true,
                detail: args,
              },
            },
          });
        }

        currentContents = [
          ...currentContents,
          candidateContent,
          { role: 'user', parts: responseParts },
        ];
      } else {
        finalText = response.text || '';
        break;
      }
    }

    if (!finalText && actions.length > 0) {
      finalText = 'Done — I have updated that for you.';
    }

    const sources = Array.from(sourcesMap.entries()).map(([uri, title]) => ({
      uri,
      title,
    }));

    return { status: 200, body: {
      reply: finalText,
      actions,
      sources,
    } };
  } catch (error) {
    const parsed = parseGeminiError(error);
    if (parsed.status >= 500 && parsed.status !== 503) {
      console.error('Chat error:', parsed.message);
    } else {
      console.warn(`Chat notice (${parsed.status}): ${parsed.message}`);
    }
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(bin);
}

/**
 * Gemini TTS returns raw 16-bit PCM (audio/L16;rate=24000). Browsers and the
 * Android WebView cannot play that directly, so wrap it in a WAV header.
 */
/**
 * Gemini voices come back quiet (often peaking around -15 dBFS), which is hard
 * to hear on a phone speaker. Raise the level towards about -13 dBFS RMS,
 * capped by the peak (ignoring rare clicks), with a soft knee so loud
 * syllables never clip.
 */
export function normalizePcm16(pcm: Uint8Array): Uint8Array {
  const n = pcm.length >> 1;
  if (n < 32) return pcm;
  const v = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  const hist = new Uint32Array(1025);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const x = v.getInt16(i * 2, true);
    sq += x * x;
    hist[Math.min(1024, Math.abs(x) >> 5)]++;
  }
  const rms = Math.sqrt(sq / n) / 32768;
  if (rms < 1e-4) return pcm;
  let acc = 0;
  let b = 1024;
  const skip = Math.max(1, Math.floor(n * 0.0005));
  for (; b > 0; b--) {
    acc += hist[b];
    if (acc >= skip) break;
  }
  const peak = Math.max(1, (b + 1) << 5) / 32768;
  const gain = Math.min(8, 0.22 / rms, 1.4 / peak);
  if (gain <= 1.05) return pcm;
  const out = new Uint8Array(n * 2);
  const o = new DataView(out.buffer);
  const knee = 0.7;
  for (let i = 0; i < n; i++) {
    let y = (v.getInt16(i * 2, true) / 32768) * gain;
    const a = Math.abs(y);
    if (a > knee) y = Math.sign(y) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
    o.setInt16(i * 2, Math.max(-32767, Math.min(32767, Math.round(y * 32767))), true);
  }
  return out;
}

export function pcmToWavBase64(base64Pcm: string, mimeType = ''): string {
  if (/wav|mpeg|mp3|ogg/i.test(mimeType)) return base64Pcm;
  const pcm = normalizePcm16(b64ToBytes(base64Pcm));
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1]) || 24000;
  const channels = 1;
  const bits = 16;
  const wav = new Uint8Array(44 + pcm.length);
  const v = new DataView(wav.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) wav[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, (rate * channels * bits) / 8, true);
  v.setUint16(32, (channels * bits) / 8, true);
  v.setUint16(34, bits, true);
  str(36, 'data');
  v.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return bytesToB64(wav);
}

export async function synthesizeSpeech(ai: GoogleGenAI, text: string, voiceName: string, style: string, model: string) {
  const selectedVoice = ALLOWED_VOICES.includes(voiceName) ? voiceName : 'Kore';
  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [{ text, speechMetadata: { style } } as Part],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: selectedVoice },
          },
        },
      },
    })
  );
  const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) return null;
  return { audioBase64: pcmToWavBase64(inline.data, inline.mimeType || ''), mimeType: 'audio/wav' };
}


export async function ttsHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const { text, voiceName = 'Kore', style = 'Warm, gentle, conversational' } = reqBody as {
      text?: string;
      voiceName?: string;
      style?: string;
    };
    const cleanText = (text || '').trim().slice(0, 1200);
    if (!cleanText) {
      return { status: 400, body: { error: 'Text is required for speech synthesis.' } };
    }
    const audio = await synthesizeSpeech(ai, cleanText, voiceName, String(style).slice(0, 200), 'gemini-3.8-flash-lite-tts');
    if (!audio) return { status: 502, body: { error: 'No audio data returned by TTS model.' } };
    return { status: 200, body: audio };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`TTS notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


export async function audiobookTtsHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const { text, voiceName = 'Kore', style } = reqBody as {
      text?: string;
      voiceName?: string;
      style?: string;
    };
    const cleanText = (text || '').trim().slice(0, 1200);
    if (!cleanText) return { status: 400, body: { error: 'Text is required for narration.' } };
    const narration =
      String(style || '').slice(0, 200) ||
      'Expressive audiobook storyteller: calm pacing, natural pauses, gentle character voices';
    const audio = await synthesizeSpeech(ai, cleanText, voiceName, narration, 'gemini-3.8-flash-lite-tts');
    if (!audio) return { status: 502, body: { error: 'No audio data returned by TTS model.' } };
    return { status: 200, body: audio };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`Audiobook TTS notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


export async function multiVoiceHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const {
      topic = 'daily briefing',
      voiceA = 'Kore',
      voiceB = 'Charon',
      speakerAName = 'Ara',
      speakerBName = 'Rex',
      tasks = [],
      smartHomeDevices = [],
      calendarSummary = [],
      preferences = [],
    } = reqBody as {
      topic?: string;
      voiceA?: string;
      voiceB?: string;
      speakerAName?: string;
      speakerBName?: string;
      tasks?: Array<Record<string, unknown>>;
      smartHomeDevices?: Array<Record<string, unknown>>;
      calendarSummary?: Array<Record<string, unknown>>;
      preferences?: Array<{ key: string; value: string }>;
    };

    const selectedA = ALLOWED_VOICES.includes(voiceA) ? voiceA : 'Kore';
    const selectedB = ALLOWED_VOICES.includes(voiceB) && voiceB !== selectedA
      ? voiceB
      : selectedA === 'Charon'
        ? 'Kore'
        : 'Charon';

    
    const scriptPrompt = `Write a short, lively 4-turn two-host audio dialogue between ${speakerAName} and ${speakerBName} about: "${topic}".
If the topic is a daily briefing, weave in relevant details from these user context items:
- Tasks: ${JSON.stringify(tasks.slice(0, 5))}
- Calendar: ${JSON.stringify(calendarSummary.slice(0, 4))}
- Home: ${JSON.stringify(smartHomeDevices.slice(0, 4))}
- User preferences: ${JSON.stringify(preferences.slice(0, 4))}
Otherwise, use Google Search if helpful to keep facts current and engaging.
Keep each turn 1 to 2 natural spoken sentences (total ~90 words). Use natural conversational rhythm.`;

    const scriptRes = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: scriptPrompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              turns: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    speaker: { type: Type.STRING },
                    style: { type: Type.STRING },
                    text: { type: Type.STRING },
                  },
                  required: ['speaker', 'style', 'text'],
                },
              },
            },
            required: ['title', 'turns'],
          },
        },
      })
    );

    const parsed = JSON.parse((scriptRes.text || '{}').trim()) as {
      title?: string;
      turns?: Array<{ speaker: string; style: string; text: string }>;
    };

    const turns = (parsed.turns || []).slice(0, 6);
    if (turns.length === 0) {
      return { status: 502, body: { error: 'Could not generate dialogue script.' } };
    }

    const parts: Part[] = turns.map((turn, idx) => {
      const useA = idx % 2 === 0;
      const speakerLabel = useA ? speakerAName : speakerBName;
      return {
        text: `${speakerLabel}: ${turn.text}`,
        speechMetadata: {
          speaker: speakerLabel,
          style: turn.style || (useA ? 'Warm, upbeat host' : 'Calm, insightful co-host'),
        },
      } as Part;
    });

    const ttsRes = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.8-flash-tts',
        contents: [{ role: 'user', parts }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                {
                  speaker: speakerAName,
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedA } },
                },
                {
                  speaker: speakerBName,
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedB } },
                },
              ],
            },
          },
        },
      })
    );

    const briefingInline = ttsRes.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    const base64Audio = briefingInline?.data
      ? pcmToWavBase64(briefingInline.data, briefingInline.mimeType || '')
      : '';
    if (!base64Audio) {
      return { status: 502, body: { error: 'Dual-voice synthesis returned no audio.' } };
    }

    return { status: 200, body: {
      title: parsed.title || 'Two-Voice Briefing',
      lines: turns.map((t, idx) => ({
        speaker: idx % 2 === 0 ? speakerAName : speakerBName,
        voiceName: idx % 2 === 0 ? selectedA : selectedB,
        text: t.text,
      })),
      audioBase64: base64Audio,
      mimeType: 'audio/wav',
    } };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`Multi-voice notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


export async function transcribeHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = reqBody as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64) {
      return { status: 400, body: { error: 'Audio payload is required.' } };
    }

        const response = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            { text: 'Transcribe the user voice command verbatim. Return only the spoken text.' },
          ],
        },
      })
    );

    return { status: 200, body: { text: (response.text || '').trim() } };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`Transcription notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


export async function condenseMemoryHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const { memory = {}, messages = [], personaName = 'Clara' } = reqBody as {
      memory?: { summary?: string; facts?: string[]; moments?: Array<{ date: string; text: string }> };
      messages?: Array<{ role: string; text: string; timestamp?: string }>;
      personaName?: string;
    };
    if (!Array.isArray(messages) || messages.length === 0) {
      return { status: 400, body: { error: 'No messages to remember.' } };
    }
    const transcript = messages
      .slice(-40)
      .map((m) => `${m.role === 'assistant' ? personaName : 'User'}: ${String(m.text).slice(0, 1500)}`)
      .join('\n');
    const prompt = `You maintain ${personaName}'s long-term memory of the user so future conversations feel personal and continuous.
Current memory:
- Summary: ${String(memory.summary || '(none)').slice(0, 3000)}
- Facts: ${JSON.stringify((memory.facts || []).slice(0, 80))}
- Moments: ${JSON.stringify((memory.moments || []).slice(-40))}

New conversation:
${transcript}

Update the memory:
- summary: 3-6 sentences on who the user is, what is going on in their life, how they like to be treated, and the tone of your relationship.
- facts: short third-person facts worth remembering (names of people and pets, job, goals, likes, dislikes, routines, health or wellbeing notes the user shared, upcoming events with dates). Merge duplicates, drop facts the user corrected or asked to forget, max 60.
- moments: notable events or emotional moments with a date (YYYY-MM-DD, today is ${new Date().toISOString().slice(0, 10)}), keep the most meaningful 30.
Never store passwords, card numbers or other secrets.`;
        const response = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              facts: { type: Type.ARRAY, items: { type: Type.STRING } },
              moments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: { date: { type: Type.STRING }, text: { type: Type.STRING } },
                },
              },
            },
            required: ['summary', 'facts', 'moments'],
          },
        },
      })
    );
    const parsed = JSON.parse(response.text || '{}');
    // The caller stores it (server: per-user file store, phone: on the device).
    return { status: 200, body: { ...parsed, updatedAt: new Date().toISOString() } };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`Memory notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}


export async function activityHandler(ai: GoogleGenAI, reqBody: any): Promise<ApiResult> {
  try {
    const {
      type,
      preferences = [],
      mood = 'Calm',
      personaName = 'Clara',
      mode = 'adaptive',
      partner = {},
      jokeStyle = 'any',
      occasion = 'goodmorning',
      topic = '',
      context = {},
    } = reqBody as {
      type: 'trivia' | 'story' | 'joke' | 'encouragement' | 'recommendations' | 'sweet' | 'briefing';
      topic?: string;
      context?: { weather?: string; tasks?: string[]; herMood?: string; partOfDay?: string };
      preferences?: Array<{ key: string; value: string }>;
      mood?: string;
      personaName?: string;
      mode?: string;
      partner?: PartnerSettings;
      jokeStyle?: string;
      occasion?: string;
    };
    const asGirlfriend = mode === 'girlfriend' || mode === 'adaptive';
    const nick = String(partner.userNickname || '').slice(0, 40);
    const jokeStyles: Record<string, string> = {
      any: 'clever, genuinely witty',
      dad: 'groan-worthy dad',
      pun: 'punny wordplay',
      nerdy: 'nerdy science or tech',
      cute: 'cute, wholesome couple-style',
      knock: 'knock-knock',
    };
    const occasions: Record<string, string> = {
      goodmorning: 'a sweet good-morning message to start their day',
      goodnight: 'a soft, cozy goodnight message',
      missyou: 'a short "thinking of you" message',
      proud: 'a message saying how proud you are of them',
      pickmeup: 'a pick-me-up for a rough day',
    };

        const prefText =
      preferences.length > 0
        ? preferences.map((p) => `${p.key}: ${p.value}`).join('; ')
        : 'curious, everyday lifestyle, thoughtful cinema and books';

    const prompts: Record<string, string> = {
      trivia: `Create one engaging trivia question tailored to someone interested in (${prefText}). Include 4 concise options, the exact matching answer string, and a 1-sentence fun explanation.`,
      story: topic
        ? `As ${personaName}, write ${String(topic).slice(0, 200)}. Plain prose for reading aloud, no headings.`
        : `Write a cozy, imaginative micro-story (around 110 words) told by ${personaName} to brighten someone feeling "${mood}", subtly nodding to (${prefText}).`,
      joke: `Share one ${jokeStyles[jokeStyle] || jokeStyles.any} joke suitable for someone feeling "${mood}". Avoid overused classics and keep it clean.${asGirlfriend ? ` Deliver it as ${personaName}, their playful girlfriend${nick ? ` talking to ${nick}` : ''}, with a short affectionate lead-in.` : ''} Put the setup and punchline in body.`,
      briefing: `As ${personaName}${asGirlfriend ? ", the user's affectionate girlfriend" : ''}${nick ? ` talking to ${nick}` : ''}, give a spoken morning briefing of 4-6 short sentences for reading aloud. Weather: ${String(context.weather || 'unknown').slice(0, 120)}. Today's tasks: ${JSON.stringify((context.tasks || []).slice(0, 8)).slice(0, 800)}. Your own mood today: ${String(context.herMood || '').slice(0, 200)}. Include one practical tip based on the weather, mention the most important task, and end warmly. No lists, no emojis. Put it in body.`,
      sweet: `As ${personaName}, the user's caring virtual girlfriend${nick ? ` (call them ${nick})` : ''}, write ${occasions[occasion] || occasions.goodmorning}. 2-4 sentences, warm, specific, PG, no cliches. Their mood: "${mood}". Their interests: (${prefText}).`,
      encouragement: `Write a sincere, grounded, encouraging note from ${personaName} for someone whose current mood is "${mood}". Avoid cheesy clichés; keep it warm and human.`,
      recommendations: `Suggest 3 tailored movies or books based on these user preferences (${prefText}) and current mood "${mood}". Include title, subtitle (Author or Year · Genre), and a 1-sentence reason.`,
    };

    const response = await callGeminiWithRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompts[type] || prompts.encouragement,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              body: { type: Type.STRING },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              answer: { type: Type.STRING },
              explanation: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    subtitle: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                },
              },
            },
            required: ['title', 'body'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text || '{}').trim());
    return { status: 200, body: { type, ...parsed } };
  } catch (error) {
    const parsed = parseGeminiError(error);
    console.warn(`Activity notice (${parsed.status}): ${parsed.message}`);
    return { status: parsed.status, body: { error: parsed.message, code: parsed.status } };
  }
}

export interface LiveStartPayload {
  voiceName?: string;
  voiceStyle?: string;
  personaName?: string;
  mode?: string;
  partner?: PartnerSettings;
  memory?: string;
  warmth?: number;
  humor?: number;
  smartHomeDevices?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  preferences?: Array<{ key: string; value: string }>;
  activitySummary?: {
    todaySteps: number;
    todayMinutes: number;
    todayCalories: number;
    recentEntries: Array<Record<string, unknown>>;
  };
  userTimeZone?: string;
}



/**
 * One live voice call: messages from the app ('start' | 'audio' | 'text' | 'stop')
 * go to onMessage, replies are passed to sendSafe. The server wires this to a
 * WebSocket; the phone wires it straight to the app in direct mode.
 */
export function createLiveBridge(getAi: () => GoogleGenAI, sendSafe: (payload: Record<string, unknown>) => void) {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let isClosing = false;


    const onMessage = async (raw: string) => {
      try {
        const msg = JSON.parse(raw) as {
          type: 'start' | 'audio' | 'text' | 'stop';
          audio?: string;
          text?: string;
          config?: LiveStartPayload;
        };

        if (msg.type === 'start') {
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore close error
            }
            liveSession = null;
          }

          const cfg = msg.config || {};
          const voiceName = ALLOWED_VOICES.includes(cfg.voiceName || '')
            ? (cfg.voiceName as string)
            : 'Kore';
          const personaName = cfg.personaName || 'Clara';
          const styleMap: Record<string, string> = {
            Natural: 'Speak naturally like a real phone call—warm, responsive, concise, with natural cadence.',
            Coach: 'Be crisp, focused, encouraging, and action-oriented like a supportive personal coach.',
            Storyteller: 'Use vivid imagery, expressive pacing, and warm narrative flair.',
            Playful: 'Keep the banter light, witty, teasing in a friendly way, and upbeat.',
            'Late-Night': 'Speak calmly, softly, unhurriedly, and thoughtfully—attentive and comforting.',
            Sweetheart: 'Speak warmly and lovingly, with affection and a smile in your voice.',
            Sultry: 'Speak low, slow and velvety, relaxed and intimate, with soft confident warmth. Keep the words tasteful.',
            Whisper: 'Speak in a soft, breathy, close near-whisper: slow, alluring and intimate. Keep the words tasteful.',
            Flirty: 'Be playful and flirty: teasing, charming, with light laughter. Keep it tasteful.',
          };
          const styleGuidance = styleMap[cfg.voiceStyle || 'Natural'] || styleMap.Natural;

          const ai = getAi();
          const systemInstruction = `You are ${personaName} on a live real-time phone call with the user.
Current UTC time: ${new Date().toISOString()}. User timezone: ${cfg.userTimeZone || 'America/Los_Angeles'}.
Voice style: ${cfg.voiceStyle || 'Natural'}. ${styleGuidance}
Personality: Warmth ${cfg.warmth ?? 8}/10, Humor ${cfg.humor ?? 6}/10, Mode: ${cfg.mode || 'adaptive'}.
${cfg.mode === 'girlfriend' || cfg.mode === 'adaptive' ? girlfriendGuidance(personaName, cfg.partner) : ''}
${cfg.memory ? `What you remember about the user from past conversations: ${String(cfg.memory).slice(0, 3000)}` : ''}
Keep spoken turns brisk and conversational (1-3 sentences unless asked for detail), just like a live phone conversation.
You can control smart home devices, add tasks/reminders, save notes, or remember preferences using your tools mid-call.
Context:
- Smart devices: ${JSON.stringify(cfg.smartHomeDevices || [])}
- Open tasks: ${JSON.stringify((cfg.tasks || []).slice(0, 8))}
- Preferences: ${JSON.stringify((cfg.preferences || []).slice(0, 10))}
- Physical activity & wearable stats: ${JSON.stringify(cfg.activitySummary || {})}`;

          liveSession = await ai.live.connect({
            model: 'gemini-3.8-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: liveCallFunctions }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendSafe({ type: 'ready', voiceName });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendSafe({ type: 'audio', audio: part.inlineData.data });
                  }
                }

                if (content?.interrupted) {
                  sendSafe({ type: 'interrupted' });
                }

                if (content?.inputTranscription?.text) {
                  sendSafe({
                    type: 'transcript',
                    role: 'user',
                    text: content.inputTranscription.text,
                  });
                }

                if (content?.outputTranscription?.text) {
                  sendSafe({
                    type: 'transcript',
                    role: 'assistant',
                    text: content.outputTranscription.text,
                  });
                }

                if (content?.turnComplete) {
                  sendSafe({ type: 'turnComplete' });
                }

                const calls = message.toolCall?.functionCalls;
                if (calls && calls.length > 0 && liveSession) {
                  const responses = calls.map((call) => {
                    const args = (call.args || {}) as Record<string, unknown>;
                    sendSafe({
                      type: 'action',
                      name: call.name,
                      args,
                    });
                    return {
                      id: call.id,
                      name: call.name,
                      response: { status: 'ok', applied: true, detail: args },
                    };
                  });
                  liveSession.sendToolResponse({ functionResponses: responses });
                }
              },
              onerror: (err: unknown) => {
                const parsed = parseGeminiError(err);
                sendSafe({ type: 'error', error: parsed.message });
              },
              onclose: () => {
                if (!isClosing) {
                  sendSafe({ type: 'closed' });
                }
              },
            },
          });
        } else if (msg.type === 'audio' && msg.audio && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && msg.text && liveSession) {
          liveSession.sendRealtimeInput({ text: msg.text });
        } else if (msg.type === 'stop') {
          isClosing = true;
          liveSession?.close();
          liveSession = null;
        }
      } catch (err) {
        const parsed = parseGeminiError(err);
        sendSafe({ type: 'error', error: parsed.message });
      }
    };

    const onClose = () => {
      isClosing = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close error
      }
      liveSession = null;
    };
    return { onMessage, onClose };
}
