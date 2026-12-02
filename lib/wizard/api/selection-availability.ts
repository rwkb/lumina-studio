import type { SelectionAvailability } from '@/lib/selection/availability';
import { previewApiUrl } from './preview-auth';
export async function fetchSelectionAvailability(demoMode: boolean, signal?: AbortSignal, liveDemo = false): Promise<SelectionAvailability> {
  const params = new URLSearchParams();
  if (demoMode) params.set('demoMode', 'true');
  if (liveDemo) params.set('liveDemo', 'true');
  const query = params.toString() ? `?${params.toString()}` : '';
  const response = await fetch(previewApiUrl(`/api/selection-availability${query}`), { method: 'GET', cache: 'no-store', signal, headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => null) as SelectionAvailability | null;
  if (!response.ok || !data) throw new Error('Selection availability could not be verified');
  return data;
}
