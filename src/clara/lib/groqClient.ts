// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Adapter for every OpenAI-compatible provider (Groq, OpenAI, OpenRouter,
 * Together, Qwen, Z.ai, anything else he adds with a base URL).
 *
 * Clara's handlers call the Gemini-shaped ai.models.generateContent(), so this
 * maps one onto the other for text chat. Voices, books, transcription and live
 * calls still need a Google Gemini key, and say so instead of failing silently.
 */
import { GROQ_BASE_URL, GROQ_MODEL } from './aiProvider';

const VOICE_ONLY = /tts|transcribe|live/i;

function textOfParts(parts: any[]): string {
  return (parts || [])
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n');
}

function toMessages(contents: any, systemInstruction: any): Array<{ role: string; content: string }> {
  const messages: Array<{ role: string; content: string }> = [];
  const system =
    typeof systemInstruction === 'string'
      ? systemInstruction
      : Array.isArray(systemInstruction?.parts)
        ? textOfParts(systemInstruction.parts)
        : '';
  if (system) messages.push({ role: 'system', content: system });

  const list = Array.isArray(contents)
    ? contents
    : [{ role: 'user', parts: [{ text: String(contents ?? '') }] }];

  for (const turn of list) {
    const role = turn?.role === 'model' ? 'assistant' : 'user';
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    const text = textOfParts(parts);
    const toolNotes = parts
      .filter((p) => p?.functionResponse)
      .map((p) => `${p.functionResponse?.name}: ${JSON.stringify(p.functionResponse?.response)}`);
    const content = [text, ...toolNotes].filter(Boolean).join('\n');
    if (content) messages.push({ role, content });
  }

  if (!messages.some((m) => m.role !== 'system')) messages.push({ role: 'user', content: 'Hello' });
  return messages;
}

/** Turns the provider's own words into something he can act on. */
function explain(status: number, detail: string, label: string): string {
  const d = (detail || '').toLowerCase();
  if (status === 401) return `${label} did not accept this key. Copy it again from the provider's dashboard.`;
  if (status === 403 && /country|region|territory|not available|blocked|forbidden/.test(d)) {
    return `${label} refuses this region. Turn on a VPN and try again, or add another provider below this one.`;
  }
  if (status === 403) return `${label} refused the key (HTTP 403). ${detail}`.trim();
  if (status === 404 || /model_not_found|does not exist|no such model/.test(d)) {
    return `${label} does not have this model. Open the provider's model list and put its exact id in the Model field. ${detail}`.trim();
  }
  if (status === 429) return `${label} is rate-limited right now. Sofey will use the next provider and come back to this one.`;
  if (status >= 500) return `${label} had a server error (HTTP ${status}).`;
  return `${label} rejected the request (HTTP ${status}). ${detail}`.trim();
}

export class OpenAiCompatClient {
  private key: string;
  private baseUrl: string;
  private model: string;
  private label: string;

  constructor(apiKey: string, baseUrl: string, model: string, label = 'This provider') {
    this.key = apiKey;
    this.baseUrl = (baseUrl || '').replace(/\/$/, '');
    this.model = model;
    this.label = label;
  }

  readonly live = {
    connect: async () => {
      throw new Error('Live voice calls need a Google Gemini key. Add one in Settings, or switch the provider back to Google.');
    },
  };

  readonly models = {
    generateContent: async (params: any) => {
      const model = String(params?.model || '');
      if (VOICE_ONLY.test(model)) {
        throw new Error('This provider handles text chat only. Voices, books, transcription and live calls need a Google Gemini key.');
      }
      if (!this.baseUrl) throw new Error(`${this.label} has no base URL set. Add it in Settings.`);

      const body = {
        model: this.model || GROQ_MODEL,
        messages: toMessages(params?.contents, params?.config?.systemInstruction),
        temperature: 0.7,
        max_tokens: 1024,
      };

      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.key}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        let detail = '';
        try {
          const err = await res.json();
          detail = String(err?.error?.message || err?.message || '');
        } catch {
          detail = '';
        }
        const error: any = new Error(explain(res.status, detail, this.label));
        error.status = res.status;
        error.retryAfterMs = Number(res.headers.get('retry-after') || 0) * 1000 || 0;
        throw error;
      }

      const data = await res.json();
      const text = String(data?.choices?.[0]?.message?.content || '');
      return {
        text,
        candidates: [
          {
            content: { role: 'model', parts: [{ text }] },
            finishReason: data?.choices?.[0]?.finish_reason,
          },
        ],
        usageMetadata: data?.usage,
      };
    },
  };
}

export function makeOpenAiClient(apiKey: string | undefined, baseUrl: string, model: string, label?: string): OpenAiCompatClient {
  if (!apiKey) throw new Error('No API key is set for this provider.');
  return new OpenAiCompatClient(apiKey, baseUrl, model, label);
}

/** Older callers asked for Groq by name. */
export function makeGroqClient(apiKey: string | undefined, model = GROQ_MODEL): OpenAiCompatClient {
  return makeOpenAiClient(apiKey, GROQ_BASE_URL, model, 'Groq');
}
