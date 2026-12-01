import { NextRequest, NextResponse } from 'next/server';
import { readBoundedBytes } from '@/lib/platform/http';
import { isAllowedLiveContentType, LIVE_MEDIA_MAX_BYTES, liveMediaErrorResponse, LiveMediaError, validateProviderMediaUrl } from '@/lib/live-demo/media';

const FORWARDED_RESPONSE_HEADERS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'] as const;

export async function GET(request: NextRequest) {
  return forwardMedia(request, 'GET');
}

export async function HEAD(request: NextRequest) {
  return forwardMedia(request, 'HEAD');
}

async function forwardMedia(request: NextRequest, method: 'GET' | 'HEAD'): Promise<NextResponse> {
  try {
    const rawUrl = request.nextUrl.searchParams.get('url');
    const kind = request.nextUrl.searchParams.get('type') === 'image' ? 'image' : 'video';
    if (!rawUrl) throw new LiveMediaError('invalid_url', 'Media URL is required.');
    const providerUrl = await validateProviderMediaUrl(rawUrl, kind);
    const headers: HeadersInit = {};
    const range = request.headers.get('range');
    if (range) headers.Range = range;
    const upstream = await fetch(providerUrl.toString(), { method, headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!upstream.ok && upstream.status !== 206) throw new LiveMediaError('unavailable', 'Provider media is unavailable.');
    const contentType = upstream.headers.get('content-type') || '';
    if (!isAllowedLiveContentType(contentType, kind)) throw new LiveMediaError('unsupported_type', 'Provider media type is unsupported.');
    const declaredLength = Number(upstream.headers.get('content-length') || 0);
    if (declaredLength > LIVE_MEDIA_MAX_BYTES) throw new LiveMediaError('too_large', 'Provider media exceeds the allowed size.');
    const responseHeaders = new Headers();
    FORWARDED_RESPONSE_HEADERS.forEach((name) => {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    });
    responseHeaders.set('Cache-Control', 'private, no-store');
    if (method === 'HEAD') return new NextResponse(null, { status: upstream.status, headers: responseHeaders });
    const body = await readBoundedBytes(upstream.body, LIVE_MEDIA_MAX_BYTES);
    if (!responseHeaders.has('content-length')) responseHeaders.set('content-length', String(body.byteLength));
    return new NextResponse(body as unknown as BodyInit, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    const mapped = error instanceof LiveMediaError
      ? liveMediaErrorResponse(error)
      : error instanceof Error && error.message === 'bounded_read_exceeded'
        ? liveMediaErrorResponse(new LiveMediaError('too_large', 'Provider media exceeds the allowed size.'))
        : { code: 'live_media_unavailable', message: 'Provider media is unavailable.', status: 502 };
    return NextResponse.json({ error: { code: mapped.code, message: mapped.message } }, { status: mapped.status, headers: { 'Cache-Control': 'no-store' } });
  }
}
