import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/jobs/[jobId]/resume-scenes/route';
describe('disabled scene resume', () => { it('returns a non-disclosing 404 without provider work', async () => { const response = await POST(new NextRequest('http://localhost/api/jobs/job-1/resume-scenes', { method: 'POST', body: JSON.stringify({ sceneIds: ['scene-1'] }) }), { params: { jobId: 'job-1' } }); expect(response.status).toBe(404); expect((await response.json()).error.code).toBe('resume_unavailable'); }); });
