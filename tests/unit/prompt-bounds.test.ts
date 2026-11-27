import { describe, expect, it } from 'vitest';
import { MAX_PROMPT_CODE_POINTS, buildScriptPrompt } from '@/lib/selection/prompts';
import { resolveSelection } from '@/lib/selection/contract';

describe('prompt bounds', () => {
  it('never lets untrusted context exceed the fixed prompt boundary', () => {
    const selection = resolveSelection({ platform: 'TikTok', style: 'Clean Luxury', duration: '60s', language: 'English' });
    const prompt = buildScriptPrompt({ selection, product: { name: 'x'.repeat(10_000), description: 'y'.repeat(30_000), brandNotes: 'z'.repeat(10_000) } });
    expect(Array.from(prompt).length).toBeLessThanOrEqual(MAX_PROMPT_CODE_POINTS);
  });
});
