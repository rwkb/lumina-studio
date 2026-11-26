import type { PlatformConfig } from './config';
import type { PlatformMode } from './contracts';

const FALLBACK_PATH = /^\/fallbacks\/[A-Za-z0-9_./-]+$/;
const GENERATED_PATH = /^\/generated\//;

export function isLocalCompatibilityUrl(value: string): boolean {
  return GENERATED_PATH.test(value);
}

export function isFallbackUrl(value: string): boolean {
  return FALLBACK_PATH.test(value);
}

export function isRawProviderHost(value: URL | string): boolean {
  try {
    const url = typeof value === 'string' ? new URL(value) : value;
    const host = url.hostname.toLowerCase();
    return host.includes('ark.') || host.endsWith('.bytepluses.com') || host.endsWith('.volces.com');
  } catch {
    return false;
  }
}

export function isConfiguredBoundaryUrl(value: string, baseUrl: string | undefined): boolean {
  if (!baseUrl) return false;
  try {
    const actual = new URL(value);
    const expected = new URL(baseUrl);
    return (
      actual.protocol === 'https:' &&
      !isRawProviderHost(actual) &&
      actual.origin === expected.origin &&
      actual.pathname.startsWith(`${expected.pathname.replace(/\/$/, '')}/`)
    );
  } catch {
    return false;
  }
}

function isConfiguredDeliveryUrl(value: string, config: PlatformConfig): boolean {
  return isConfiguredBoundaryUrl(value, config.artifactDeliveryBaseUrl);
}

export function isArtifactUrlAllowed(
  value: string | null | undefined,
  modeOrConfig: PlatformMode | PlatformConfig,
): boolean {
  if (!value || value.startsWith('data:') || GENERATED_PATH.test(value)) return false;
  const config = typeof modeOrConfig === 'string' ? { mode: modeOrConfig } : modeOrConfig;
  if (config.mode === 'demo' || config.mode === 'local') return isFallbackUrl(value);
  return isConfiguredDeliveryUrl(value, config);
}

export function assertArtifactUrlAllowed(
  value: string | null | undefined,
  config: PlatformConfig,
): void {
  if (!isArtifactUrlAllowed(value, config)) {
    throw new Error('Artifact URL does not satisfy the configured delivery policy');
  }
}
