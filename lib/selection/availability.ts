import { PLATFORM_PROFILES, type PlatformProfile } from './platform-profiles';
import { isDecisionApproved, isDecisionUnresolved } from './decision-gates';
import { resolveSelection } from './contract';
import { planScenes } from '@/lib/video/scene-planner';
import { admitExecution } from '@/lib/video/execution-admission';
import { SELECTION_CONTRACT_VERSION, type DurationLabel, type PlatformProfileId } from './contract';
import type { PlatformMode } from '@/lib/platform/contracts';
import type { SeedanceCapabilityManifest } from '@/lib/provider/seedance-capabilities';
import type { ExecutionCapabilityManifest } from '@/lib/platform/execution-capabilities';
export type AvailabilityStatus = 'available' | 'preview-only' | 'decision-required' | 'capability-unavailable';
export interface ProfileAvailability { status: AvailabilityStatus; reasonCode?: 'decision_required' | 'provider_capability_unverified' | 'selection_unavailable'; allowedDurations: Array<15 | 30 | 60>; outputs: Array<{ aspectRatio: string; width: number; height: number }>; }
export interface SelectionAvailability { contractVersion: typeof SELECTION_CONTRACT_VERSION; capabilityRevision?: string; executionRevision?: string; platformMode: PlatformMode; profiles: Record<PlatformProfileId, ProfileAvailability>; customEnabled: boolean; liveDemoAvailable?: boolean; }
const seconds = (value: DurationLabel): 15 | 30 | 60 => Number.parseInt(value, 10) as 15 | 30 | 60;
export function buildSelectionAvailability(platformMode: PlatformMode, capability?: SeedanceCapabilityManifest, execution?: ExecutionCapabilityManifest, dispatchApproved = false): SelectionAvailability {
  const profiles = Object.fromEntries(PLATFORM_PROFILES.map((profile: PlatformProfile) => {
    const productOutput = { aspectRatio: profile.output.aspectRatio, width: profile.output.width, height: profile.output.height };
    if (platformMode === 'demo' || platformMode === 'local') return [profile.id, { status: 'preview-only' as const, allowedDurations: [15, 30, 60], outputs: [productOutput] }];
    if ((profile.id === 'instagram-feed-v1' && isDecisionUnresolved('DEC-002')) || (profile.id === 'custom-v1' && isDecisionUnresolved('DEC-003'))) return [profile.id, { status: 'decision-required' as const, reasonCode: 'decision_required' as const, allowedDurations: [], outputs: [productOutput] }];
    const output = capability?.outputs.find((item) => item.aspectRatio === productOutput.aspectRatio && item.width === productOutput.width && item.height === productOutput.height);
    if (!dispatchApproved || !capability || !execution || !output) return [profile.id, { status: 'capability-unavailable' as const, reasonCode: 'provider_capability_unverified' as const, allowedDurations: [], outputs: [productOutput] }];
    const allowed = (isDecisionUnresolved('DEC-001') ? [15, 30] : [15, 30, 60] as Array<15 | 30 | 60>)
      .filter((value) => {
        const selection = resolveSelection({ platform: profile.label, style: 'Clean Luxury', duration: `${value}s`, language: 'English' });
        return [2, 3, 4].some((keyframeCount) => {
          const planned = planScenes({
            selection,
            keyframeIds: Array.from({ length: keyframeCount }, (_, index) => `availability-kf-${index + 1}`),
            capability,
            approvedProductMaxScenes: 12,
            decision001Approved: isDecisionApproved('DEC-001'),
            output,
          });
          return planned.ok && admitExecution(planned.plan, capability, execution).admitted;
        });
      });
    return [profile.id, { status: allowed.length > 0 ? 'available' as const : 'capability-unavailable' as const, ...(allowed.length > 0 ? {} : { reasonCode: 'selection_unavailable' as const }), allowedDurations: allowed, outputs: [productOutput] }];
  })) as Record<PlatformProfileId, ProfileAvailability>;
  return { contractVersion: SELECTION_CONTRACT_VERSION, capabilityRevision: capability?.revision, executionRevision: execution?.revision, platformMode, profiles, customEnabled: platformMode === 'demo' };
}
export function availabilityProfileForLabel(value: SelectionAvailability, label: string): ProfileAvailability | undefined { const profile = PLATFORM_PROFILES.find((item) => item.label === label); return profile ? value.profiles[profile.id] : undefined; }
export { seconds };
