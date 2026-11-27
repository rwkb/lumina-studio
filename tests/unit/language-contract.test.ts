import { describe, expect, it } from 'vitest';
import { countChineseWordLike, countEnglishWords, cleanLanguageText, validateLanguageFields, voiceoverMaxTokens } from '@/lib/selection/language';

describe('selection language contract', () => {
  it('normalizes NFC and removes controls without deleting Han text', () => {
    expect(cleanLanguageText(' e\u0301\u0000\n測試 ')).toBe('é測試');
  });
  it('uses the specified voiceover budgets and counting methods', () => {
    expect([voiceoverMaxTokens('15s'), voiceoverMaxTokens('30s'), voiceoverMaxTokens('60s')]).toEqual([35, 75, 150]);
    expect(countEnglishWords('one two three')).toBe(3);
    expect(countChineseWordLike('這是一段測試文字', 'zh-Hant')).toBeGreaterThan(0);
  });
  it('rejects material Han output for English without substitution', () => {
    const result = validateLanguageFields('en', { hook: 'Hello 測試', body: 'Hello', cta: 'Save', voiceover: 'Hello', caption: 'Hello', hashtags: '#one' });
    expect(result.valid).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'hook-text')).toBe(true);
  });
});
