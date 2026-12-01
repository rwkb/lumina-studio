export type DecisionId = 'DEC-001' | 'DEC-002' | 'DEC-003' | 'DEC-005' | 'DEC-006' | 'DEC-007' | 'DEC-008';

export interface DecisionGate {
  id: DecisionId;
  status: 'approved' | 'unresolved';
  reasonCode?: 'decision_required';
  safeInterim: string;
}

export const DECISION_GATES: Readonly<Record<DecisionId, DecisionGate>> = Object.freeze({
  'DEC-001': { id: 'DEC-001', status: 'approved', safeInterim: '60-second configured generation is admitted when provider and execution evidence pass.' },
  'DEC-002': { id: 'DEC-002', status: 'approved', safeInterim: 'Instagram Feed configured output is admitted through the platform profile registry.' },
  'DEC-003': { id: 'DEC-003', status: 'approved', safeInterim: 'Custom dimensions are admitted through registry validation and runtime enforcement.' },
  'DEC-005': { id: 'DEC-005', status: 'approved', safeInterim: 'Configured Chinese script generation is admitted through structured prompts and language validation.' },
  'DEC-006': { id: 'DEC-006', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Direct local provider calls remain disabled.' },
  'DEC-007': { id: 'DEC-007', status: 'approved', safeInterim: 'Seedance encoder and output evidence are admitted only with the reviewed manifest.' },
  'DEC-008': { id: 'DEC-008', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Scene resume remains disabled and non-disclosing.' },
});

export const isDecisionApproved = (id: DecisionId): boolean => DECISION_GATES[id].status === 'approved';
export const isDecisionUnresolved = (id: DecisionId): boolean => DECISION_GATES[id].status === 'unresolved';
