import { describe, expect, it } from 'vitest';
import { matchesAssemblyMediaContract } from '@/lib/wizard/api/assembly';
import { durationTolerance, isWithinDurationTolerance } from '@/lib/video/assembly-plan';

describe('aligned assembly tolerance', () => {
  it('rejects missing or out-of-tolerance measurements', () => {
    expect(isWithinDurationTolerance(15, 15, 30)).toBe(true);
    expect(isWithinDurationTolerance(15.11, 15, 30)).toBe(false);
    expect(durationTolerance(24)).toBe(0.1);
  });

  it('rejects rehydrated media with an incompatible codec or pixel format', () => {
    const contract = { codec: 'h264', pixelFormat: 'yuv420p', frameRate: 30, width: 1080, height: 1920 };
    expect(matchesAssemblyMediaContract({ format: 'mp4', codec: 'h264', pixelFormat: 'yuv420p', frameRate: 30, width: 1080, height: 1920 }, contract)).toBe(true);
    expect(matchesAssemblyMediaContract({ format: 'mp4', codec: 'vp9', pixelFormat: 'yuv420p', frameRate: 30, width: 1080, height: 1920 }, contract)).toBe(false);
    expect(matchesAssemblyMediaContract({ format: 'mp4', codec: 'h264', pixelFormat: 'yuv444p', frameRate: 30, width: 1080, height: 1920 }, contract)).toBe(false);
  });
});
