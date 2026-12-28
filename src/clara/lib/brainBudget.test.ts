import { describe, expect, it } from 'vitest';
import {
  approxTokens,
  assessCatalogModel,
  requiredRamGbForSize,
  trimHistoryToBudget,
} from './brainBudget';

const CATALOG = [
  { id: 'qwen35-0.8b', label: 'Light', sizeMb: 507 },
  { id: 'gemma3-1b', label: 'Balanced', sizeMb: 768 },
  { id: 'qwen35-2b', label: 'Smart', sizeMb: 1228 },
];
const smart = CATALOG[2]!;
const balanced = CATALOG[1]!;
const light = CATALOG[0]!;

describe('catalog RAM guardrail', () => {
  it('tiers need increasing RAM: Smart the most', () => {
    expect(requiredRamGbForSize(507)).toBe(4);
    expect(requiredRamGbForSize(768)).toBe(6);
    expect(requiredRamGbForSize(1228)).toBe(8);
  });

  it('defaults Smart down to Balanced on a 6 GB phone, with a warning', () => {
    const a = assessCatalogModel(smart, CATALOG, { ramGb: 6 });
    expect(a.effectiveId).toBe('gemma3-1b');
    expect(a.downgraded).toBe(true);
    expect(a.warning).toMatch(/Smart/);
    expect(a.warning).toMatch(/Balanced/);
  });

  it('defaults Balanced down to Light on a 4 GB phone', () => {
    const a = assessCatalogModel(balanced, CATALOG, { ramGb: 4 });
    expect(a.effectiveId).toBe('qwen35-0.8b');
    expect(a.downgraded).toBe(true);
  });

  it('loads Smart as requested on an 8 GB phone, context squeezed', () => {
    const a = assessCatalogModel(smart, CATALOG, { ramGb: 8 });
    expect(a.effectiveId).toBe('qwen35-2b');
    expect(a.downgraded).toBe(false);
    expect(a.warning).toBe('');
    expect(a.context).toBe(2048);
  });

  it('allowHeavy loads anyway but still warns', () => {
    const a = assessCatalogModel(smart, CATALOG, { ramGb: 6, allowHeavy: true });
    expect(a.effectiveId).toBe('qwen35-2b');
    expect(a.downgraded).toBe(false);
    expect(a.warning).toMatch(/Loading anyway/);
  });

  it('Light always fits', () => {
    const a = assessCatalogModel(light, CATALOG, { ramGb: 4 });
    expect(a.effectiveId).toBe('qwen35-0.8b');
    expect(a.warning).toBe('');
  });
});

describe('history budget trim', () => {
  const turn = (role: string, words: number) => ({
    role,
    content: Array.from({ length: words }, () => 'كلمة').join(' '),
  });

  it('keeps the most recent turns and drops the oldest first', () => {
    const history = [turn('user', 200), turn('assistant', 200), turn('user', 10), turn('assistant', 10)];
    const kept = trimHistoryToBudget('system', history, 768, 220);
    expect(kept.length).toBeLessThan(history.length);
    expect(kept[kept.length - 1]).toBe(history[history.length - 1]);
    expect(kept).not.toContain(history[0]);
  });

  it('always keeps the latest turn, even if it alone busts the budget', () => {
    const history = [turn('user', 5000)];
    expect(trimHistoryToBudget('system', history, 2048)).toEqual(history);
  });

  it('keeps everything when it fits', () => {
    const history = [turn('user', 5), turn('assistant', 5)];
    expect(trimHistoryToBudget('system', history, 4096)).toEqual(history);
  });

  it('approxTokens is conservative', () => {
    expect(approxTokens('')).toBe(0);
    expect(approxTokens('abcdef')).toBe(2);
  });
});
