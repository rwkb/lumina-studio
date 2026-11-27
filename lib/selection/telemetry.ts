const FORBIDDEN_KEYS = /(?:secret|token|password|authorization|prompt|raw|response|image|dataurl|signedurl|signed_url|query|header|bytes)/i;
const MAX_STRING = 512;
export function redactTelemetry(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length <= MAX_STRING && !/^data:/i.test(value) && !/[?&](?:sig|signature|token|expires)=/i.test(value) ? value : '[redacted]';
  if (Array.isArray(value)) return value.slice(0, 32).map((item) => redactTelemetry(item, depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) if (!FORBIDDEN_KEYS.test(key)) output[key] = redactTelemetry(item, depth + 1);
    return output;
  }
  return undefined;
}
export function buildSelectionTelemetry(input: Record<string, unknown>): Record<string, unknown> { return redactTelemetry(input) as Record<string, unknown>; }
export function publicJobProjection(value: Record<string, unknown>): Record<string, unknown> {
  const projected = buildSelectionTelemetry(value);
  delete projected.endpoint; delete projected.host; delete projected.deadline; delete projected.quota;
  return projected;
}
