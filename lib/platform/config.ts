import { isRawProviderHost } from './artifact-url-policy';
import type { PlatformMode } from './contracts';

export type LiveSeedanceDuration = 5 | 10 | 15 | 20 | 30 | 60;
export type LiveSeedanceDurationMap = Partial<Record<'15' | '30' | '60', LiveSeedanceDuration>>;

export interface PlatformConfig {
  mode: PlatformMode;
  liveDemo?: boolean;
  liveSeedanceDurationMap?: LiveSeedanceDurationMap;
  localProviderEnabled?: boolean;
  region?: string;
  controlPlaneBaseUrl?: string;
  artifactUploadBaseUrl?: string;
  artifactDeliveryBaseUrl?: string;
  configurationError?: string;
}
export interface PlatformConfigInput { demoMode?: boolean; liveDemo?: boolean; env?: NodeJS.ProcessEnv; }
function cleanUrl(value: string | undefined, options: { rejectProviderHost?: boolean } = {}): string | undefined {
  if (!value) return undefined;
  try { const parsed = new URL(value); if (parsed.protocol !== 'https:') return undefined; if (options.rejectProviderHost && isRawProviderHost(parsed)) return undefined; return parsed.toString().replace(/\/$/, ''); } catch { return undefined; }
}
function parseLiveSeedanceDurationMap(value: string | undefined): LiveSeedanceDurationMap | undefined {
  if (!value?.trim()) return undefined;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const result: LiveSeedanceDurationMap = {};
    for (const key of ['15', '30', '60'] as const) {
      const mapped = (parsed as Record<string, unknown>)[key];
      if (mapped === undefined) continue;
      if (![5, 10, 15, 20, 30, 60].includes(mapped as number)) return undefined;
      result[key] = mapped as LiveSeedanceDuration;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  } catch {
    return undefined;
  }
}
export function getPlatformConfig(input: PlatformConfigInput = {}): PlatformConfig {
  const env = input.env || process.env;
  if (input.demoMode || env.DEMO_MODE === 'true') return { mode: 'demo' };
  const liveDemo = input.liveDemo === true && env.BYTEPLUS_LIVE_DEMO_ENABLED === 'true';
  const localProviderEnabled = env.SEEDREEL_ENABLE_LOCAL_PROVIDER === 'true' && env.NODE_ENV !== 'production';
  if (liveDemo) {
    const apiBase = cleanUrl(env.BYTEPLUS_API_BASE);
    const missing: string[] = [];
    if (!apiBase) missing.push('BYTEPLUS_API_BASE');
    if (!env.ARK_API_KEY?.trim()) missing.push('ARK_API_KEY');
    if (!env.BYTEPLUS_SEED_LLM_MODEL?.trim()) missing.push('BYTEPLUS_SEED_LLM_MODEL');
    if (!env.BYTEPLUS_SEEDREAM_MODEL?.trim()) missing.push('BYTEPLUS_SEEDREAM_MODEL');
    if (!env.BYTEPLUS_SEEDANCE_MODEL?.trim()) missing.push('BYTEPLUS_SEEDANCE_MODEL');
    return {
      mode: 'byteplus',
      liveDemo: true,
      liveSeedanceDurationMap: parseLiveSeedanceDurationMap(env.BYTEPLUS_SEEDANCE_DURATION_MAP),
      region: env.BYTEPLUS_REGION?.trim(),
      ...(missing.length > 0 ? { configurationError: `Live demo configuration is incomplete (${missing.join(', ')})` } : {}),
    };
  }
  if (env.BYTEPLUS_PLATFORM_MODE !== 'byteplus') return { mode: 'local', localProviderEnabled };
  const controlPlaneBaseUrl = cleanUrl(env.BYTEPLUS_CONTROL_PLANE_BASE_URL);
  const artifactUploadBaseUrl = cleanUrl(env.BYTEPLUS_ARTIFACT_UPLOAD_BASE_URL);
  const artifactDeliveryBaseUrl = cleanUrl(env.BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL, { rejectProviderHost: true });
  const region = env.BYTEPLUS_REGION?.trim();
  const missing: string[] = [];
  if (!controlPlaneBaseUrl) missing.push('BYTEPLUS_CONTROL_PLANE_BASE_URL');
  if (!region) missing.push('BYTEPLUS_REGION');
  if (!artifactUploadBaseUrl) missing.push('BYTEPLUS_ARTIFACT_UPLOAD_BASE_URL');
  if (!artifactDeliveryBaseUrl) missing.push('BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL');
  return { mode: 'byteplus', region, controlPlaneBaseUrl, artifactUploadBaseUrl, artifactDeliveryBaseUrl, ...(missing.length > 0 ? { configurationError: `BytePlus platform configuration is incomplete (${missing.join(', ')})` } : {}) };
}
export function isConfiguredBytePlus(config: PlatformConfig): boolean { return config.mode === 'byteplus' && !config.configurationError; }
export function hasCompleteLiveSeedanceDurationMap(config: PlatformConfig): boolean {
  const map = config.liveSeedanceDurationMap;
  return Boolean(map && ['15', '30', '60'].every((duration) => map[duration as '15' | '30' | '60'] !== undefined));
}
export function isLocalProviderEnabled(config: PlatformConfig): boolean { return config.mode === 'local' && config.localProviderEnabled === true; }
export function publicConfigurationError(config: PlatformConfig): string | undefined { return config.mode === 'byteplus' ? config.configurationError : undefined; }
