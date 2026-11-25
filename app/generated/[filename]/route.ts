import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/** Serve only FFmpeg artifacts written to the configured assembly directory. */
export async function GET(
  _request: Request,
  { params }: { params: { filename: string } },
) {
  const outputDir = process.env.FFMPEG_OUTPUT_DIR;
  const filename = params.filename;

  if (!outputDir || path.basename(filename) !== filename || !/^[\w.-]+\.mp4$/i.test(filename)) {
    return NextResponse.json({ error: 'Generated video not found' }, { status: 404 });
  }

  const outputRoot = path.resolve(outputDir);
  const filePath = path.resolve(outputRoot, filename);
  if (!filePath.startsWith(`${outputRoot}${path.sep}`)) {
    return NextResponse.json({ error: 'Generated video not found' }, { status: 404 });
  }

  try {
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
