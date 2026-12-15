import { describe, expect, it } from 'vitest';
import { CHAT_STOPS, chatFamilyOf, formatChatPrompt, stripTurnMarkers } from './chatPrompt';

describe('chat prompt fallbacks', () => {
  it('formats ChatML for Qwen models', () => {
    const prompt = formatChatPrompt('chatml', 'You are Sofey.', [{ role: 'user', content: 'Hi there' }]);
    expect(prompt).toBe(
      '<|im_start|>system\nYou are Sofey.<|im_end|>\n<|im_start|>user\nHi there<|im_end|>\n<|im_start|>assistant\n',
    );
    expect(CHAT_STOPS.chatml).toContain('<|im_end|>');
  });

  it('formats Gemma turns with the system text on the first user turn', () => {
    const prompt = formatChatPrompt('gemma', 'You are Sofey.', [{ role: 'user', content: 'Hi there' }]);
    expect(prompt).toBe('<start_of_turn>user\nYou are Sofey.\n\nHi there<end_of_turn>\n<start_of_turn>model\n');
    expect(CHAT_STOPS.gemma).toContain('<end_of_turn>');
  });

  it('formats Llama 3 headers', () => {
    const prompt = formatChatPrompt('llama3', 'You are Sofey.', [{ role: 'user', content: 'Hi there' }]);
    expect(prompt).toContain('<|start_header_id|>user<|end_header_id|>\n\nHi there<|eot_id|>');
    expect(prompt.endsWith('<|start_header_id|>assistant<|end_header_id|>\n\n')).toBe(true);
  });

  it('keeps assistant turns inside the history', () => {
    const prompt = formatChatPrompt('chatml', 'S', [
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
    ]);
    expect(prompt).toContain('<|im_start|>assistant\nb<|im_end|>\n<|im_start|>user\nc<|im_end|>');
  });

  it('picks the family from the model id, arch, url or file path', () => {
    expect(
      chatFamilyOf('qwen-0.5b', 'qwen2', 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/x.gguf'),
    ).toBe('chatml');
    expect(chatFamilyOf('gemma3-1b', '/models/google_gemma-3-1b-it-Q4_K_M.gguf')).toBe('gemma');
    expect(chatFamilyOf('llama-1b', 'llama')).toBe('llama3');
    expect(chatFamilyOf('imported:unknown.gguf:12')).toBe('chatml');
  });

  it('strips turn markers a model leaks into its reply', () => {
    expect(stripTurnMarkers('hello<|im_end|> world<end_of_turn>')).toBe('hello world');
  });
});
