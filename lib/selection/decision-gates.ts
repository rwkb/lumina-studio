export type DecisionId = 'DEC-001' | 'DEC-002' | 'DEC-003' | 'DEC-005' | 'DEC-006' | 'DEC-007' | 'DEC-008';

export interface DecisionGate {
  id: DecisionId;
  status: 'unresolved';
  reasonCode: 'decision_required';
  safeInterim: string;
}

export const DECISION_GATES: Readonly<Record<DecisionId, DecisionGate>> = Object.freeze({
  'DEC-001': { id: 'DEC-001', status: 'unresolved', reasonCode: 'decision_required', safeInterim: '60-second configured generation remains visible but is not admitted.' },
  'DEC-002': { id: 'DEC-002', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Instagram Feed configured output remains unavailable pending profile approval.' },
  'DEC-003': { id: 'DEC-003', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Custom values remain schema-compatible but configured generation is disabled.' },
  'DEC-005': { id: 'DEC-005', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Configured Chinese script generation is blocked; authored demo copy remains available.' },
  'DEC-006': { id: 'DEC-006', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Direct local provider calls remain disabled.' },
  'DEC-007': { id: 'DEC-007', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Seedance encoder and output evidence remains unverified; configured dispatch remains blocked.' },
  'DEC-008': { id: 'DEC-008', status: 'unresolved', reasonCode: 'decision_required', safeInterim: 'Scene resume remains disabled and non-disclosing.' },
});

export const isDecisionApproved = (_id: DecisionId): false => false;
export const isDecisionUnresolved = (id: DecisionId): boolean => DECISION_GATES[id].status === 'unresolved';
