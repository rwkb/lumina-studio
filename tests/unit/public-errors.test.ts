import { describe, expect, it } from 'vitest';
import { publicErrorResponse } from '@/lib/platform/http';

describe('public error envelope', () => {
  it('separates source from platform mode and does not echo details', async () => {
    const response = publicErrorResponse('req-1', Date.now(), 'invalid_selection', 'The selected video settings are invalid.', 400, 'byteplus', { fieldIssues: [{ field: 'duration', code: 'invalid_enum' }] });
    const body = await response.json();
    expect(body).toMatchObject({ source: 'byteplus', platformMode: 'byteplus', status: 'error', error: { code: 'invalid_selection' }, requestId: 'req-1' });
    expect(body.error.message).not.toContain('invalid_enum'); expect(body.errorMessage).toBe(body.error.message);
  });
});
