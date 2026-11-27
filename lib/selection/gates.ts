import type { Selection } from './contract';
import { isDecisionUnresolved } from './decision-gates';

export function selectionGate(selection: Selection, platformMode: 'demo' | 'local' | 'byteplus', stage: 'script' | 'keyframes' | 'video'): { code: string; message: string; status: number } | undefined {
  if (platformMode === 'demo') return undefined;
  if ((selection.locale === 'zh-Hant' || selection.locale === 'zh-Hans') && isDecisionUnresolved('DEC-005')) return { code: 'decision_required', message: 'Configured Chinese script generation is awaiting an approved language decision.', status: 422 };
  if (selection.platform === 'Instagram Feed' && isDecisionUnresolved('DEC-002') && stage === 'video') return { code: 'decision_required', message: 'This output profile is awaiting approval.', status: 422 };
  if (selection.platform === 'Custom' && isDecisionUnresolved('DEC-003') && stage === 'video') return { code: 'decision_required', message: 'Custom output settings are awaiting approval.', status: 422 };
  if (selection.duration === '60s' && isDecisionUnresolved('DEC-001') && stage === 'video') return { code: 'decision_required', message: '60-second configured generation is awaiting an approved scene policy.', status: 422 };
  return undefined;
}
