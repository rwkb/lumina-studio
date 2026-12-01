import { FALLBACK_LIBRARY_THUMBNAIL } from './fallback-data';
import type { GeneratedVideo, LibraryItem, ProductDraft } from './types';

export function buildArchivedLibraryItem(
  video: GeneratedVideo,
  product: Pick<ProductDraft, 'name'>,
): LibraryItem {
  const title = video.title.trim() || product.name.trim() || 'Untitled video';
  const thumbnailUrl = video.posterUrl.trim() || FALLBACK_LIBRARY_THUMBNAIL;

  return {
    id: video.id,
    title,
    platform: video.platform,
    createdAt: video.createdAt,
    status: 'Ready',
    thumbnailUrl,
  };
}
