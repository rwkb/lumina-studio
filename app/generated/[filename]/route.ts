import path from 'node:path';
import { readFile, realpath, stat } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { getPlatformConfig } from '@/lib/platform/config';

export const runtime = 'nodejs';

function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Serve only current local-development artifacts, and only in explicit local compatibility
 * mode. A configured BytePlus process must fail closed here even if a shared runtime or a
 * previously mounted volume still has an FFMPEG_OUTPUT_DIR set, so it never bypasses the
 * signed TOS/CDN artifact path. Legacy timestamp filenames are rejected.
 */
export async function GET(
  _request: Request,
  { params }: { params: { filename: string } },
) {
  const config = getPlatformConfig();
  const outputDir = process.env.FFMPEG_OUTPUT_DIR;
  const filename = params.filename;
  if (
    config.mode === 'byteplus' ||
    process.env.NODE_ENV !== 'development' ||
    !outputDir ||
    process.env.NETLIFY === 'true' ||
    !/^[a-f0-9]{64}\.mp4$/.test(filename)
  ) {
    return NextResponse.json({ error: 'Generated video not found' }, { status: 404 });
  }

  try {
    const root = await realpath(outputDir);
    const filePath = await realpath(path.resolve(root, filename));
    const info = await stat(filePath);
    if (!inside(root, filePath) || !info.isFile() || info.size < 1) {
      return NextResponse.json({ error: 'Generated video not found' }, { status: 404 });
    }
    const video = await readFile(filePath);
    return new Response(video, {
      headers: {
        'Cache-Control': 'private, max-age=3600',
        'Content-Length': String(video.byteLength),
        'Content-Type': 'video/mp4',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Generated video not found' }, { status: 404 });
  }
}
