import { FALLBACK_LIBRARY_THUMBNAIL } from './fallback-data';
import type { GeneratedVideo, LibraryItem, ProductDraft } from './types';

export function buildArchivedLibraryItem(
  video: GeneratedVideo,
  product: Pick<ProductDraft, 'name'>,
): LibraryItem | null {
  if (video.status === 'error') return null;

  const title = video.title.trim() || product.name.trim() || 'Untitled video';
  const thumbnailUrl = video.posterUrl.trim() || video.proxyPosterUrl?.trim() || FALLBACK_LIBRARY_THUMBNAIL;
  const status = video.status === 'success'
    ? 'Ready'
    : video.status === 'partial'
      ? 'Processing'
      : 'Draft';

  return {
    id: video.id,
    title,
    platform: video.platform,
    createdAt: video.createdAt,
    status,
    thumbnailUrl,
  };
}
