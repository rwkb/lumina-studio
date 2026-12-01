import { isRawProviderHost } from './artifact-url-policy';
import type { PlatformMode } from './contracts';

export interface PlatformConfig {
  mode: PlatformMode;
  liveDemo?: boolean;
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
export function getPlatformConfig(input: PlatformConfigInput = {}): PlatformConfig {
  const env = input.env || process.env;
  if (input.demoMode || env.DEMO_MODE === 'true') return { mode: 'demo' };
  const liveDemo = input.liveDemo === true && env.BYTEPLUS_LIVE_DEMO_ENABLED === 'true';
  const localProviderEnabled = env.SEEDREEL_ENABLE_LOCAL_PROVIDER === 'true' && env.NODE_ENV !== 'production';
  if (liveDemo) return { mode: 'byteplus', liveDemo: true, region: env.BYTEPLUS_REGION?.trim() };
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
export function isLocalProviderEnabled(config: PlatformConfig): boolean { return config.mode === 'local' && config.localProviderEnabled === true; }
export function publicConfigurationError(config: PlatformConfig): string | undefined { return config.mode === 'byteplus' ? config.configurationError : undefined; }
