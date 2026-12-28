/**
 * Chat-prompt fallbacks for GGUFs whose template the engine cannot use.
 *
 * llama-cpp-pro renders a message array with the chat template stored in the
 * GGUF. When the engine reports no usable template it throws
 * "Cannot destructure property 'minja' of 'this.model.chatTemplates'" before a
 * single token is generated, so the reply never happens. These formatters
 * reproduce the template each model family ships with, so the app can send a
 * ready-made prompt instead of the message array.
 */
export type ChatFamily = 'chatml' | 'gemma' | 'llama3';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Turn markers that end a reply, so a model cannot run on into the next speaker. */
export const CHAT_STOPS: Record<ChatFamily, string[]> = {
  chatml: ['<|im_end|>', '<|im_start|>'],
  gemma: ['<end_of_turn>', '<start_of_turn>'],
  llama3: ['<|eot_id|>', '<|end_of_text|>', '<|start_header_id|>'],
};

const TURN_MARKERS =
  /<\|im_start\|>|<\|im_end\|>|<\|start_header_id\|>|<\|end_header_id\|>|<\|eot_id\|>|<\|end_of_text\|>|<start_of_turn>|<end_of_turn>/g;

/** Picks the template family from a model id, architecture, URL or file path. */
export function chatFamilyOf(...hints: Array<string | null | undefined>): ChatFamily {
  const tag = hints.filter(Boolean).join(' ').toLowerCase();
  if (tag.includes('gemma')) return 'gemma';
  if (tag.includes('llama')) return 'llama3';
  // Qwen 2, Qwen 2.5 and Qwen 3 all speak ChatML.
  return 'chatml';
}

/** Builds the prompt text the family's own template would produce. */
export function formatChatPrompt(family: ChatFamily, system: string, turns: ChatTurn[]): string {
  const sys = (system || '').trim();
  const clean = turns.map((turn) => ({ role: turn.role, content: String(turn.content ?? '').trim() }));
  if (family === 'gemma') {
    // Gemma has no system role: its template folds the system text into the first user turn.
    let firstUser = true;
    let prompt = '';
    for (const turn of clean) {
      if (turn.role === 'user') {
        const text = firstUser && sys ? `${sys}\n\n${turn.content}` : turn.content;
        firstUser = false;
        prompt += `<start_of_turn>user\n${text}<end_of_turn>\n`;
      } else {
        prompt += `<start_of_turn>model\n${turn.content}<end_of_turn>\n`;
      }
    }
    return `${prompt}<start_of_turn>model\n`;
  }
  if (family === 'llama3') {
    const block = (role: string, content: string) =>
      `<|start_header_id|>${role}<|end_header_id|>\n\n${content}<|eot_id|>`;
    return [
      block('system', sys),
      ...clean.map((turn) => block(turn.role, turn.content)),
      '<|start_header_id|>assistant<|end_header_id|>\n\n',
    ].join('');
  }
  const block = (role: string, content: string) => `<|im_start|>${role}\n${content}<|im_end|>\n`;
  return [
    block('system', sys),
    ...clean.map((turn) => block(turn.role, turn.content)),
    '<|im_start|>assistant\n',
  ].join('');
}

/** Drops turn markers a model sometimes leaks into its reply. */
export function stripTurnMarkers(text: string): string {
  return text.replace(TURN_MARKERS, '');
}
