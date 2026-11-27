import type { SelectionAvailability } from '@/lib/selection/availability';
export async function fetchSelectionAvailability(demoMode: boolean, signal?: AbortSignal): Promise<SelectionAvailability> {
  const query = demoMode ? '?demoMode=true' : '';
  const response = await fetch(`/api/selection-availability${query}`, { method: 'GET', cache: 'no-store', signal, headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => null) as SelectionAvailability | null;
  if (!response.ok || !data) throw new Error('Selection availability could not be verified');
  return data;
}
