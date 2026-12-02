const PREVIEW_AUTH_KEYS = ['iga_token', 'iga_time'] as const;

export function previewApiUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  const current = new URL(window.location.href);
  const target = new URL(path, current.origin);
  for (const key of PREVIEW_AUTH_KEYS) {
    const value = current.searchParams.get(key);
    if (value) target.searchParams.set(key, value);
  }
  return `${target.pathname}${target.search}${target.hash}`;
}
