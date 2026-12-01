import { describe, expect, it, vi } from 'vitest';

vi.mock('node:dns/promises', () => ({ default: { lookup: vi.fn(async () => [{ address: '93.184.216.34' }]) } }));

import { isAllowedLiveContentType, liveMediaProxyUrl, validateProviderMediaUrl } from '@/lib/live-demo/media';

describe('live-demo media boundary', () => {
  it('accepts only approved provider HTTPS media hosts', async () => {
    await expect(validateProviderMediaUrl('https://cdn.bytepluses.com/keyframe.png', 'image')).resolves.toBeInstanceOf(URL);
    await expect(validateProviderMediaUrl('https://evil.example/keyframe.png', 'image')).rejects.toMatchObject({ code: 'unsafe_host' });
    await expect(validateProviderMediaUrl('http://cdn.bytepluses.com/keyframe.png', 'image')).rejects.toMatchObject({ code: 'unsafe_host' });
    await expect(validateProviderMediaUrl('https://cdn.bytepluses.com/video.mp4', 'image')).rejects.toMatchObject({ code: 'unsupported_type' });
  });

  it('rejects credentials and private hosts without exposing a provider URL as a proxy target', async () => {
    await expect(validateProviderMediaUrl('https://user:pass@cdn.bytepluses.com/video.mp4')).rejects.toMatchObject({ code: 'unsafe_host' });
    await expect(validateProviderMediaUrl('https://127.0.0.1/video.mp4')).rejects.toMatchObject({ code: 'unsafe_host' });
    const proxy = liveMediaProxyUrl('https://preview.example/create?iga_token=preview-token&iga_time=123', 'https://cdn.bytepluses.com/video.mp4');
    expect(proxy).toContain('/api/live-media?');
    expect(proxy).toContain('iga_token=preview-token');
    expect(proxy).toContain('iga_time=123');
  });

  it('allows only bounded browser media content types', () => {
    expect(isAllowedLiveContentType('image/png', 'image')).toBe(true);
    expect(isAllowedLiveContentType('video/mp4', 'video')).toBe(true);
    expect(isAllowedLiveContentType('text/html', 'video')).toBe(false);
  });
});
