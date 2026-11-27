import { describe, expect, it } from 'vitest';
import { redactTelemetry } from '@/lib/selection/telemetry';
describe('telemetry redaction', () => { it('drops credentials, prompts, bytes, and signed query strings', () => { const result = redactTelemetry({ selected: { duration: 15 }, prompt: 'secret prompt', token: 'secret', imageBytes: 'raw', url: 'https://cdn.example.test/a.mp4?signature=secret' }) as Record<string, unknown>; expect(result.selected).toEqual({ duration: 15 }); expect(result.prompt).toBeUndefined(); expect(result.url).toBe('[redacted]'); }); });
