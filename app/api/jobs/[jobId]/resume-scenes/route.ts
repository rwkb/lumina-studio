import { NextRequest, NextResponse } from 'next/server';
import { getPlatformConfig } from '@/lib/platform/config';

/** Resume is intentionally disabled until DEC-008 supplies server-verified ownership. */
export async function POST(_request: NextRequest, { params }: { params: { jobId: string } }) {
  const config = getPlatformConfig();
  return NextResponse.json({ source: config.mode === 'byteplus' ? 'byteplus' : 'fallback', platformMode: config.mode, status: 'error', error: { code: 'resume_unavailable', message: 'Resume is unavailable.' }, errorMessage: 'Resume is unavailable.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
}
