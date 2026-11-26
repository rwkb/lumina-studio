import type { PlatformAdapter } from './adapters';
import { BytePlusPlatformAdapter } from './byteplus-adapter';
import { getPlatformConfig, type PlatformConfig } from './config';
import { LocalPlatformAdapter } from './local-adapters';

export function getPlatformAdapter(config: PlatformConfig = getPlatformConfig()): PlatformAdapter {
  return config.mode === 'byteplus'
    ? new BytePlusPlatformAdapter(config)
    : new LocalPlatformAdapter(config);
}
