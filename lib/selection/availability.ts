import { PLATFORM_PROFILES, type PlatformProfile } from './platform-profiles';
import { isDecisionUnresolved } from './decision-gates';
import { SELECTION_CONTRACT_VERSION, type DurationLabel, type PlatformProfileId } from './contract';
import type { PlatformMode } from '@/lib/platform/contracts';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { ExecutionCapabilityManifest } from '@/lib/platform/execution-capabilities';
export type AvailabilityStatus = 'available' | 'preview-only' | 'decision-required' | 'capability-unavailable';
export interface ProfileAvailability { status: AvailabilityStatus; reasonCode?: 'decision_required' | 'provider_capability_unverified' | 'selection_unavailable'; allowedDurations: Array<15 | 30 | 60>; outputs: Array<{ aspectRatio: string; width: number; height: number }>; }
export interface SelectionAvailability { contractVersion: typeof SELECTION_CONTRACT_VERSION; capabilityRevision?: string; executionRevision?: string; platformMode: PlatformMode; profiles: Record<PlatformProfileId, ProfileAvailability>; customEnabled: boolean; }
const seconds = (value: DurationLabel): 15 | 30 | 60 => Number.parseInt(value, 10) as 15 | 30 | 60;
export function buildSelectionAvailability(platformMode: PlatformMode, capability?: SeedanceCapabilityManifest, execution?: ExecutionCapabilityManifest): SelectionAvailability {
  const profiles = Object.fromEntries(PLATFORM_PROFILES.map((profile: PlatformProfile) => {
    const productOutput = { aspectRatio: profile.output.aspectRatio, width: profile.output.width, height: profile.output.height };
    if (platformMode === 'demo' || platformMode === 'local') return [profile.id, { status: 'preview-only' as const, allowedDurations: [15, 30, 60], outputs: [productOutput] }];
    if ((profile.id === 'instagram-feed-v1' && isDecisionUnresolved('DEC-002')) || (profile.id === 'custom-v1' && isDecisionUnresolved('DEC-003'))) return [profile.id, { status: 'decision-required' as const, reasonCode: 'decision_required' as const, allowedDurations: [], outputs: [productOutput] }];
    const output = capability?.outputs.find((item) => item.aspectRatio === productOutput.aspectRatio && item.width === productOutput.width && item.height === productOutput.height);
    if (!capability || !execution || !output) return [profile.id, { status: 'capability-unavailable' as const, reasonCode: 'provider_capability_unverified' as const, allowedDurations: [], outputs: [productOutput] }];
    const allowed = isDecisionUnresolved('DEC-001') ? [15, 30] as Array<15 | 30 | 60> : [15, 30, 60] as Array<15 | 30 | 60>;
    return [profile.id, { status: 'available' as const, allowedDurations: allowed.filter((value) => capability.duration.acceptedValues.some((clip) => clip >= 1 && clip <= value)), outputs: [productOutput] }];
  })) as Record<PlatformProfileId, ProfileAvailability>;
  return { contractVersion: SELECTION_CONTRACT_VERSION, capabilityRevision: capability?.revision, executionRevision: execution?.revision, platformMode, profiles, customEnabled: platformMode === 'demo' };
}
export function availabilityProfileForLabel(value: SelectionAvailability, label: string): ProfileAvailability | undefined { const profile = PLATFORM_PROFILES.find((item) => item.label === label); return profile ? value.profiles[profile.id] : undefined; }
export { seconds };
