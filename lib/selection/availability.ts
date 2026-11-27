import { PLATFORM_PROFILES, type PlatformProfile } from './platform-profiles';
import { DECISION_GATES, isDecisionUnresolved } from './decision-gates';
import { SELECTION_CONTRACT_VERSION, type DurationLabel, type PlatformProfileId } from './contract';
import type { PlatformMode } from '@/lib/platform/contracts';

export type AvailabilityStatus = 'available' | 'preview-only' | 'decision-required' | 'capability-unavailable';
export interface ProfileAvailability { status: AvailabilityStatus; reasonCode?: 'decision_required' | 'provider_capability_unverified' | 'selection_unavailable'; allowedDurations: Array<15 | 30 | 60>; outputs: Array<{ aspectRatio: string; width: number; height: number }>; }
export interface SelectionAvailability { contractVersion: typeof SELECTION_CONTRACT_VERSION; capabilityRevision?: string; executionRevision?: string; platformMode: PlatformMode; profiles: Record<PlatformProfileId, ProfileAvailability>; customEnabled: boolean; }

const seconds = (value: DurationLabel): 15 | 30 | 60 => Number.parseInt(value, 10) as 15 | 30 | 60;
export function buildSelectionAvailability(platformMode: PlatformMode): SelectionAvailability {
  const profiles = Object.fromEntries(PLATFORM_PROFILES.map((profile: PlatformProfile) => {
    const output = [{ aspectRatio: profile.output.aspectRatio, width: profile.output.width, height: profile.output.height }];
    if (platformMode === 'demo' || platformMode === 'local') return [profile.id, { status: 'preview-only', reasonCode: undefined, allowedDurations: [15, 30, 60], outputs: output }];
    if (profile.id === 'instagram-feed-v1' && isDecisionUnresolved('DEC-002')) return [profile.id, { status: 'decision-required', reasonCode: 'decision_required', allowedDurations: [], outputs: output }];
    if (profile.id === 'custom-v1' && isDecisionUnresolved('DEC-003')) return [profile.id, { status: 'decision-required', reasonCode: 'decision_required', allowedDurations: [], outputs: output }];
    if (isDecisionUnresolved('DEC-001')) return [profile.id, { status: 'capability-unavailable', reasonCode: 'provider_capability_unverified', allowedDurations: [], outputs: output }];
    return [profile.id, { status: 'capability-unavailable', reasonCode: 'provider_capability_unverified', allowedDurations: [], outputs: output }];
  })) as Record<PlatformProfileId, ProfileAvailability>;
  return { contractVersion: SELECTION_CONTRACT_VERSION, platformMode, profiles, customEnabled: platformMode === 'demo' };
}
export function availabilityProfileForLabel(value: SelectionAvailability, label: string): ProfileAvailability | undefined { const profile = PLATFORM_PROFILES.find((item) => item.label === label); return profile ? value.profiles[profile.id] : undefined; }
export { DECISION_GATES, seconds };
