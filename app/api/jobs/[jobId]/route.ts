import { NextRequest, NextResponse } from 'next/server';
import { BytePlusClientError, readLiveSeedanceTask } from '@/lib/api/byteplus-client';
import { liveMediaErrorResponse, liveMediaProxyUrl, LiveMediaError, validateProviderMediaUrl, copyLivePreviewAuthQuery } from '@/lib/live-demo/media';
import { isAdapterError } from '@/lib/platform/adapters';
import { getPlatformConfig } from '@/lib/platform/config';
import { getPlatformAdapter } from '@/lib/platform';
import { errorResponse } from '@/lib/platform/http';

export async function GET(
  request: NextRequest,
  { params }: { params: { jobId: string } },
) {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const liveDemoRequested = request.nextUrl.searchParams.get('liveDemo') === 'true';
  const config = getPlatformConfig({ liveDemo: liveDemoRequested });
  const jobId = params.jobId;
  if (!/^[A-Za-z0-9._:-]{1,256}$/.test(jobId)) return errorResponse(requestId, startedAt, 'Job ID is invalid', 400, config.mode);
  if (liveDemoRequested && !config.liveDemo) return errorResponse(requestId, startedAt, 'Live demo mode is not enabled for this preview.', 503, config.mode, 'live_demo_unavailable');

  if (config.liveDemo) {
    try {
      const result = await readLiveSeedanceTask(jobId);
      const statusUrl = new URL(`/api/jobs/${encodeURIComponent(jobId)}`, request.url);
      copyLivePreviewAuthQuery(request.url, statusUrl);
      statusUrl.searchParams.set('liveDemo', 'true');
      const selectedDurationSeconds = Number(request.nextUrl.searchParams.get('selectedDurationSeconds'));
      const providerDurationSeconds = Number(request.nextUrl.searchParams.get('providerDurationSeconds'));
      const durationMetadata = Number.isFinite(selectedDurationSeconds)
        ? { selected: { durationSeconds: selectedDurationSeconds }, ...(Number.isFinite(providerDurationSeconds) ? { actualDurationSeconds: providerDurationSeconds } : {}) }
        : {};
      const response: Record<string, unknown> = {
        jobId,
        taskId: result.taskId,
        source: 'byteplus',
        platformMode: 'byteplus',
        status: result.status,
        liveDemo: true,
        ...durationMetadata,
        requestId,
        elapsedMs: Date.now() - startedAt,
        statusUrl: statusUrl.toString(),
        metadata: { source: 'byteplus', platformMode: 'byteplus', taskId: result.taskId, liveDemo: true, ...durationMetadata, disclosure: 'Live demo output uses provider URLs and is not a durable cross-user archive.' },
      };
      if (result.status === 'succeeded' && result.videoUrl) {
        const videoUrl = await validateProviderMediaUrl(result.videoUrl, 'video');
        const videoProxyUrl = liveMediaProxyUrl(request.url, videoUrl.toString());
        let posterUrl = '';
        const rawPosterUrl = request.nextUrl.searchParams.get('posterUrl');
        if (rawPosterUrl) {
          const parsedPosterUrl = new URL(rawPosterUrl);
          if (parsedPosterUrl.origin !== request.nextUrl.origin || parsedPosterUrl.pathname !== '/api/live-media' || parsedPosterUrl.searchParams.get('type') !== 'image') throw new LiveMediaError('unsafe_host', 'Live poster host is not approved.');
          const posterProviderUrl = parsedPosterUrl.searchParams.get('url');
          if (!posterProviderUrl) throw new LiveMediaError('invalid_url', 'Live poster URL is invalid.');
          const validatedPosterUrl = await validateProviderMediaUrl(posterProviderUrl, 'image');
          posterUrl = liveMediaProxyUrl(request.url, validatedPosterUrl.toString(), 'image');
        }
        response.videoUrl = videoProxyUrl;
        response.proxyUrl = videoProxyUrl;
        response.posterUrl = posterUrl;
        response.proxyPosterUrl = posterUrl;
        response.videos = [{ id: `live-${result.taskId}`, title: 'Live demo video', platform: 'TikTok', posterUrl, proxyPosterUrl: posterUrl, videoUrl: videoProxyUrl, proxyUrl: videoProxyUrl, caption: '', hashtags: '', createdAt: new Date().toISOString(), source: 'byteplus', status: 'success', taskId: result.taskId, ...durationMetadata }];
        response.assembly = { videoUrl: videoProxyUrl, proxyUrl: videoProxyUrl, posterUrl, proxyPosterUrl: posterUrl, source: 'byteplus', status: 'success', ...durationMetadata };
        response.disclosure = 'Live demo output uses provider URLs and is not a durable cross-user archive.';
      }
      if (result.status === 'failed' || result.status === 'cancelled') response.error = { code: 'provider_task_failed', message: 'The live video task failed.' };
      return NextResponse.json(response);
    } catch (error) {
      if (error instanceof LiveMediaError) {
        const mapped = liveMediaErrorResponse(error);
        return errorResponse(requestId, startedAt, mapped.message, mapped.status, config.mode, mapped.code);
      }
      if (error instanceof BytePlusClientError && error.code === 'provider') return errorResponse(requestId, startedAt, 'The live video task ID is invalid.', 400, config.mode, 'invalid_job_id');
      return errorResponse(requestId, startedAt, 'Live video status is unavailable.', 503, config.mode, 'generation_failed');
    }
  }

  try {
    const adapter = getPlatformAdapter(config);
    const result = await adapter.getJob(jobId, requestId);
    if (!result) return errorResponse(requestId, startedAt, 'Job not found', 404, config.mode);
    return NextResponse.json({
      ...result,
      ...(result.job.result ? result.job.result : {}),
      requestId,
      elapsedMs: Date.now() - startedAt,
      statusUrl: new URL(`/api/jobs/${encodeURIComponent(jobId)}`, request.url).toString(),
      metadata: { ...(result.metadata || {}), adapter: adapter.config.mode },
    });
  } catch (error) {
    if (isAdapterError(error)) return errorResponse(requestId, startedAt, error.publicMessage, error.statusCode, config.mode);
    return errorResponse(requestId, startedAt, 'Job status is unavailable', 503, config.mode);
  }
}
