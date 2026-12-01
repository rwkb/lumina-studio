import dns from 'node:dns/promises';
import net from 'node:net';

export const LIVE_MEDIA_MAX_BYTES = 100 * 1024 * 1024;
const PROVIDER_SUFFIXES = ['.bytepluses.com', '.volces.com', '.volccdn.com', '.volcengine.com'];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

export class LiveMediaError extends Error {
  readonly code: 'invalid_url' | 'unsafe_host' | 'unsupported_type' | 'too_large' | 'unavailable';
  constructor(code: LiveMediaError['code'], message: string) {
    super(message);
    this.name = 'LiveMediaError';
    this.code = code;
  }
}

function privateIp(value: string): boolean {
  const ip = value.toLowerCase().replace(/^::ffff:/, '');
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80') || ip.startsWith('ff');
}

function providerHost(host: string): boolean {
  const apiHost = process.env.BYTEPLUS_API_BASE ? (() => { try { return new URL(process.env.BYTEPLUS_API_BASE).hostname.toLowerCase(); } catch { return ''; } })() : '';
  return host === apiHost || PROVIDER_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export async function validateProviderMediaUrl(value: string, kind: 'image' | 'video' = 'video'): Promise<URL> {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new LiveMediaError('invalid_url', 'Provider media URL is invalid.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !providerHost(parsed.hostname.toLowerCase())) throw new LiveMediaError('unsafe_host', 'Provider media host is not approved.');
  if (net.isIP(parsed.hostname) && privateIp(parsed.hostname)) throw new LiveMediaError('unsafe_host', 'Provider media host is private.');
  if (parsed.hostname === 'localhost' || parsed.hostname.endsWith('.localhost') || parsed.hostname.endsWith('.internal')) throw new LiveMediaError('unsafe_host', 'Provider media host is private.');
  try {
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (!records.length || records.some((record) => privateIp(record.address))) throw new LiveMediaError('unsafe_host', 'Provider media host is private.');
  } catch (error) {
    if (error instanceof LiveMediaError) throw error;
    throw new LiveMediaError('unsafe_host', 'Provider media host could not be resolved.');
  }
  if (kind === 'image' && parsed.pathname.toLowerCase().endsWith('.mp4')) throw new LiveMediaError('unsupported_type', 'Provider media type is unsupported.');
  return parsed;
}

/** Resolve a provider URL from a browser-facing proxy reference without exposing it to the browser. */
export async function resolveLiveProviderMediaUrl(value: string, requestUrl: string, kind: 'image' | 'video' = 'video'): Promise<URL> {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new LiveMediaError('invalid_url', 'Provider media URL is invalid.'); }
  const requestOrigin = new URL(requestUrl).origin;
  if (parsed.pathname === '/api/live-media') {
    if (parsed.origin !== requestOrigin) throw new LiveMediaError('unsafe_host', 'Live media proxy host is not approved.');
    const rawProviderUrl = parsed.searchParams.get('url');
    if (!rawProviderUrl) throw new LiveMediaError('invalid_url', 'Provider media URL is invalid.');
    return validateProviderMediaUrl(rawProviderUrl, kind);
  }
  return validateProviderMediaUrl(value, kind);
}

export function validateSourceImageUrl(value: string): URL {
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new LiveMediaError('invalid_url', 'The live-demo source image URL is invalid.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || privateIp(parsed.hostname) || parsed.hostname === 'localhost' || parsed.hostname.endsWith('.internal')) throw new LiveMediaError('unsafe_host', 'The live-demo source image host is not approved.');
  return parsed;
}

export function copyLivePreviewAuthQuery(sourceUrl: string, targetUrl: URL): void {
  const source = new URL(sourceUrl);
  for (const key of ['iga_token', 'iga_time']) {
    const value = source.searchParams.get(key);
    if (value) targetUrl.searchParams.set(key, value);
  }
}

export function liveMediaProxyUrl(requestUrl: string, providerUrl: string, kind: 'image' | 'video' = 'video'): string {
  const url = new URL('/api/live-media', requestUrl);
  copyLivePreviewAuthQuery(requestUrl, url);
  url.searchParams.set('url', providerUrl);
  url.searchParams.set('type', kind);
  return url.toString();
}

export function isAllowedLiveContentType(value: string, kind: 'image' | 'video'): boolean {
  const type = value.split(';', 1)[0].trim().toLowerCase();
  return (kind === 'image' ? IMAGE_TYPES : VIDEO_TYPES).has(type);
}

export function liveMediaErrorResponse(error: LiveMediaError): { code: string; message: string; status: number } {
  const status = error.code === 'too_large' ? 413 : error.code === 'unavailable' ? 502 : 400;
  return { code: `live_media_${error.code}`, message: error.message, status };
}
