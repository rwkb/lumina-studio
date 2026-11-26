# BytePlus platform migration checklist

This checklist records the FEAT-002 boundary. A checked item means the contract is documented, not that the BytePlus service has been verified.

## Target topology

- [ ] IGA Pages accepts the Next.js App Router web surface and route handlers.
- [ ] FaaS owns job creation, idempotency, dispatch, status, and bounded request validation.
- [ ] RDS MySQL persists project, job, stage, provider-task, and artifact records.
- [ ] Private TOS accepts worker uploads and keeps object keys private.
- [ ] ECS or a compatible container runs the worker, Seedance client, FFmpeg, and ffprobe.
- [ ] BytePlus CDN returns signed MP4 and poster URLs with range support.

## Account and runtime checks

- [ ] Approved BytePlus region and account access are confirmed for ModelArk, FaaS, RDS, TOS, CDN, and ECS/container.
- [ ] FaaS timeout, payload, concurrency, retry, and asynchronous-task limits are compatible with dispatch.
- [ ] RDS networking, schema, migration, uniqueness constraints, project ownership, and cleanup timers are approved.
- [ ] TOS multipart upload, checksums, retention, private ACLs, and signing integration are approved.
- [ ] CDN origin access, signed URL expiry, byte ranges, caching, and content types are approved.
- [ ] Worker egress, temporary storage, FFmpeg/ffprobe versions, and resource limits are approved.
- [ ] ModelArk endpoint, model, region, authentication, Seedance task lifecycle, and output media format are confirmed.
- [ ] Scoped secrets and IAM bindings are in place without exposing values to clients, records, or logs.
- [ ] A BytePlus speech product is approved before changing `tts.status` from `unavailable`.

## Implementation boundary

`POST /api/generate-video` is an immediate compatibility facade in demo/local mode. Explicit BytePlus mode creates or resumes an idempotent job, dispatches the worker, and returns `202`. The worker persists stage/task/artifact transitions, copies provider output into private TOS through the artifact adapter, and exposes only signed delivery URLs at status-read time. Step 4 polls the application status URL with bounded backoff, cancellation, and stale-response protection.

The local `/generated/[filename]` route and FFmpeg output directory are development compatibility paths only. Checked-in fallback assets remain available in demo/local mode. Configured mode never falls back to those paths and never stores a raw ModelArk URL as an artifact identity. The route fails closed outside explicit local compatibility mode: it rejects `BYTEPLUS_PLATFORM_MODE=byteplus` and any `NODE_ENV` other than `development`, regardless of whether `FFMPEG_OUTPUT_DIR` happens to be set. Every delivery URL the adapter projects into a job or artifact response passes through the shared configured artifact URL policy, which also rejects a raw provider host configured as `BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL`. A signed upload's durable record only becomes `ready` after the adapter's explicit, idempotent `completeArtifact` operation confirms the transition; a failed PUT advances the record to `failed` instead of leaving it ambiguous.

## Deferred release work

Account setup, live smoke tests, worker deployment, RDS/TOS/CDN provisioning, authentication and ownership, cleanup and retention jobs, observability sinks, DNS changes, IGA Pages cutover, and TTS integration are deferred. No deployment, live provider verification, DNS cutover, or credential validation was performed.
