import type { WizardStep, StylePreset } from './types';
import { STYLE_PROFILES } from '@/lib/selection/style-profiles';

export const STEP_LABELS: Record<WizardStep, string> = { 1: 'Product Input', 2: 'Script Review', 3: 'Keyframes', 4: 'Generate Video', 5: 'Result & Library' };
export const WIZARD_STEPS: WizardStep[] = [1, 2, 3, 4, 5];
export const STYLE_OPTIONS: { id: StylePreset; description: string; swatchClass: string }[] = STYLE_PROFILES.map((profile) => ({ id: profile.label, description: profile.description, swatchClass: profile.swatchClass }));
