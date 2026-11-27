import { describe, expect, it } from 'vitest';
import { STEP_LABELS, WIZARD_STEPS } from '@/lib/wizard/options';

describe('wizard selection compatibility', () => {
  it('retains the five-step flow', () => {
    expect(WIZARD_STEPS).toEqual([1, 2, 3, 4, 5]); expect(Object.values(STEP_LABELS)).toEqual(['Product Input', 'Script Review', 'Keyframes', 'Generate Video', 'Result & Library']);
  });
});
