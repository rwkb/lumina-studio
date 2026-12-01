const ARTIFACT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function artifactApplicationUrl(
  artifactId: string | undefined,
  projectId: string | undefined,
  jobId?: string,
): string | undefined {
  if (!artifactId || !ARTIFACT_ID_PATTERN.test(artifactId) || !projectId || !ARTIFACT_ID_PATTERN.test(projectId)) return undefined;
  if (jobId !== undefined && !ARTIFACT_ID_PATTERN.test(jobId)) return undefined;
  const query = new URLSearchParams({ projectId });
  if (jobId) query.set('jobId', jobId);
  return `/api/artifacts/${encodeURIComponent(artifactId)}/download?${query.toString()}`;
}
