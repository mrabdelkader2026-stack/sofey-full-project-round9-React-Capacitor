// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Groq speaks the OpenAI chat-completions API, while Clara's handlers call the
 * Gemini-shaped ai.models.generateContent(). This adapter maps one onto the
 * other for text chat. Voices, books, transcription and live calls still need
 * a Google Gemini key, and say so instead of failing silently.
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

export class GroqClient {
  private key: string;

  constructor(apiKey: string) {
    this.key = apiKey;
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
        throw new Error('Groq handles text chat only. Voices, books, transcription and live calls need a Google Gemini key.');
      }

      const body = {
        model: GROQ_MODEL,
        messages: toMessages(params?.contents, params?.config?.systemInstruction),
        temperature: 0.7,
        max_tokens: 1024,
      };

      const res = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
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
          detail = String(err?.error?.message || '');
        } catch {
          detail = '';
        }
        const error: any = new Error(detail || `Groq rejected the request (HTTP ${res.status}).`);
        error.status = res.status;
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

export function makeGroqClient(apiKey: string | undefined): GroqClient {
  if (!apiKey) throw new Error('No Groq API key is set.');
  return new GroqClient(apiKey);
}
