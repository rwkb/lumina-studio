const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const imagePaths = [
  'public/fallbacks/keyframes/hero.jpg',
  'public/fallbacks/keyframes/lifestyle.jpg',
  'public/fallbacks/keyframes/dynamic.jpg',
  'public/fallbacks/keyframes/end.jpg',
  'public/fallbacks/library-placeholder.jpg',
];

function jpegDimensions(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (offset + 2 > buffer.length) return null;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return null;
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xc3;
    if (isStartOfFrame) {
      return {
        height: buffer.readUInt16BE(offset + 3),
        width: buffer.readUInt16BE(offset + 5),
      };
    }
    offset += segmentLength;
  }
  return null;
}

function hasAtom(buffer, name) {
  return buffer.indexOf(Buffer.from(name, 'ascii')) >= 4;
}

const failures = [];
for (const relativePath of imagePaths) {
  const filePath = path.join(root, relativePath);
  const buffer = fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
  const dimensions = buffer && jpegDimensions(buffer);
  if (!buffer || !dimensions || dimensions.width <= 1 || dimensions.height <= 1) {
    failures.push(`${relativePath}: expected a valid JPEG larger than 1x1`);
  }
}

const videoPath = path.join(root, 'public/fallbacks/sample-video.mp4');
const video = fs.existsSync(videoPath) ? fs.readFileSync(videoPath) : null;
if (!video || video.length < 1024 || video.toString('ascii', 4, 8) !== 'ftyp' || !hasAtom(video, 'moov') || !hasAtom(video, 'mdat')) {
  failures.push('public/fallbacks/sample-video.mp4: expected a non-empty MP4 with ftyp, moov, and mdat atoms');
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified ${imagePaths.length} fallback JPEGs and one MP4.`);
}
