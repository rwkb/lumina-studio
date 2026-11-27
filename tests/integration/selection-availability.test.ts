import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/selection-availability/route';

describe('selection availability route', () => {
  it('returns private redacted demo availability', async () => {
    const response = await GET(new NextRequest('http://localhost/api/selection-availability?demoMode=true'));
    const body = await response.json();
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toBe('private, no-store'); expect(body.platformMode).toBe('demo');
  });
  it('rejects duplicate or non-boolean query values', async () => {
    const response = await GET(new NextRequest('http://localhost/api/selection-availability?demoMode=true&demoMode=true'));
    expect(response.status).toBe(400); expect((await response.json()).error.code).toBe('invalid_body');
  });
});
