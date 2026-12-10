// @ts-nocheck -- adapter between Clara's untyped Gemini-shaped calls and Lovable AI
/**
 * Lets Clara's original handlers (src/clara/lib/claraCore.ts) run on Lovable AI.
 * It exposes the one method they use, ai.models.generateContent(), and routes:
 *  - audio output (speechConfig)  -> Gemini TTS via the gateway's speech surface
 *  - audio input (inlineData)     -> transcription
 *  - everything else              -> text model on the Responses surface, with function tools
 */
import { generateResponse, generateSpeech, transcribeAudio } from "@lovable.dev/ai-gateway";

const TEXT_MODEL = "openai/gpt-6-astra";
const SPEECH_MODEL = "google/gemini-2.5-flash-tts";
const TRANSCRIBE_MODEL = "openai/gpt-transcribe";

/** Gemini schema (Type.OBJECT etc.) -> JSON schema. */
function toJsonSchema(s: any): any {
  if (!s || typeof s !== "object") return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "type" && typeof v === "string") out.type = v.toLowerCase();
    else if (k === "properties") out.properties = Object.fromEntries(Object.entries(v as object).map(([pk, pv]) => [pk, toJsonSchema(pv)]));
    else if (k === "items") out.items = toJsonSchema(v);
    else if (["description", "enum", "required", "nullable", "format"].includes(k)) out[k] = v;
  }
  return out;
}

function normContents(contents: any): any[] {
  if (typeof contents === "string") return [{ role: "user", parts: [{ text: contents }] }];
  if (!Array.isArray(contents)) return [contents];
  return contents.map((c) => (typeof c === "string" ? { role: "user", parts: [{ text: c }] } : c));
}

const b64 = (buf: ArrayBuffer) => Buffer.from(buf).toString("base64");

async function speech(contents: any[], config: any) {
  const voice =
    config.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName ||
    config.speechConfig?.multiSpeakerVoiceConfig?.speakerVoiceConfigs?.[0]?.voiceConfig?.prebuiltVoiceConfig?.voiceName ||
    "Kore";
  const text = contents.flatMap((c) => c.parts || []).map((p) => p.text || "").join("\n");
  const style = contents.flatMap((c) => c.parts || []).map((p) => p.speechMetadata?.style).find(Boolean);
  const audio = await generateSpeech({
    model: SPEECH_MODEL,
    contents: [{ role: "user", parts: [{ text: style ? `${style}: ${text}` : text }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: config.speechConfig?.multiSpeakerVoiceConfig ? config.speechConfig : { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  });
  const data = b64(await audio.arrayBuffer());
  const mimeType = audio.contentType || "audio/wav";
  return { text: "", functionCalls: undefined, candidates: [{ content: { role: "model", parts: [{ inlineData: { data, mimeType } }] } }] };
}

async function transcribe(part: any) {
  const bytes = Buffer.from(part.inlineData.data, "base64");
  const type = part.inlineData.mimeType || "audio/webm";
  const ext = type.split("/")[1]?.split(";")[0] || "webm";
  const res: any = await transcribeAudio({ model: TRANSCRIBE_MODEL, file: new File([bytes], `audio.${ext}`, { type }) });
  const text = typeof res === "string" ? res : res?.text || "";
  return { text, functionCalls: undefined, candidates: [{ content: { role: "model", parts: [{ text }] } }] };
}

async function text(contents: any[], config: any) {
  const input: any[] = [];
  let callSeq = 0;
  const pending: Record<string, string[]> = {};
  for (const c of contents) {
    const role = c.role === "model" ? "assistant" : "user";
    for (const p of c.parts || []) {
      if (p.functionCall) {
        const id = p.functionCall.id || `call_${callSeq++}`;
        (pending[p.functionCall.name] ||= []).push(id);
        input.push({ type: "function_call", call_id: id, name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) });
      } else if (p.functionResponse) {
        const id = p.functionResponse.id || pending[p.functionResponse.name]?.shift() || `call_${callSeq++}`;
        input.push({ type: "function_call_output", call_id: id, output: JSON.stringify(p.functionResponse.response ?? {}) });
      } else if (p.text) {
        input.push({ role, content: p.text });
      }
    }
  }
  const tools = (config.tools || [])
    .flatMap((t: any) => t.functionDeclarations || [])
    .map((f: any) => ({ type: "function", name: f.name, description: f.description || "", parameters: toJsonSchema(f.parameters) || { type: "object", properties: {} }, strict: false }));
  const wantsJson = config.responseMimeType === "application/json";
  if (wantsJson) {
    input.push({ role: "user", content: `Respond only with JSON matching this schema: ${JSON.stringify(toJsonSchema(config.responseSchema) || {})}` });
  }
  const sys = typeof config.systemInstruction === "string" ? config.systemInstruction : config.systemInstruction?.parts?.map((p: any) => p.text).join("\n");
  const res: any = await generateResponse({
    model: TEXT_MODEL,
    input,
    ...(sys ? { instructions: sys } : {}),
    ...(tools.length ? { tools } : {}),
    ...(wantsJson ? { text: { format: { type: "json_object" } } } : {}),
  });
  const parts: any[] = [];
  const functionCalls: any[] = [];
  let outText = "";
  for (const item of res.output || []) {
    if (item.type === "function_call") {
      let args = {};
      try { args = JSON.parse(item.arguments || "{}"); } catch { /* keep empty */ }
      const fc = { id: item.call_id, name: item.name, args };
      functionCalls.push(fc);
      parts.push({ functionCall: fc });
    } else if (item.type === "message") {
      for (const c of item.content || []) if (c.type === "output_text") outText += c.text;
    }
  }
  if (outText) parts.unshift({ text: outText });
  return { text: outText, functionCalls: functionCalls.length ? functionCalls : undefined, candidates: [{ content: { role: "model", parts } }] };
}

export function makeGatewayAI() {
  return {
    models: {
      async generateContent({ contents, config = {} }: any) {
        const list = normContents(contents);
        if (config.responseModalities?.includes?.("AUDIO") || config.speechConfig) return speech(list, config);
        const audioPart = list.flatMap((c) => c.parts || []).find((p) => p.inlineData?.mimeType?.startsWith?.("audio"));
        if (audioPart) return transcribe(audioPart);
        return text(list, config);
      },
    },
    live: {
      connect() {
        throw new Error("Live calls are not available on this server.");
      },
    },
  };
}
