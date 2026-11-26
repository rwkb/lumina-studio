# SeedReel BytePlus integration guide

This guide describes the unverified BytePlus target boundary. It is an implementation contract, not a deployment confirmation.

## Runtime flow

The five-step wizard remains unchanged visually:

1. Product input keeps the resized data-URL preview. In configured mode it requests a signed source-image upload and keeps the preview if that endpoint is unavailable.
2. Script generation remains product-aware and retains its local fallback.
3. Keyframes remain ordered, sequential, selectable, and individually regenerable.
4. `/api/generate-video` keeps the immediate demo/local envelope. In explicit BytePlus mode it creates or resumes an idempotent job, dispatches the worker, and returns `202` with `jobId` and `statusUrl`.
5. Step 4 polls the application job status endpoint with bounded backoff and cancellation protection. The browser never polls Seedance.

The worker boundary (`lib/platform/worker/video-job.ts`) owns ordered Seedance calls, provider task metadata, bounded retries supplied by the server client, media trust checks, FFmpeg assembly, TTS-unavailable metadata, and artifact publication. Configured records contain signed TOS/CDN URLs or no URL until delivery is ready. Provider URLs and credentials never become browser artifact identities.

## Required control-plane contract

The configured adapter expects these server-side boundaries:

- `POST {controlPlane}/jobs` accepts `type`, `requestId`, `idempotencyKey`, and project metadata.
- `POST {controlPlane}/jobs/{jobId}/dispatch` starts the worker with the validated Seedance payload.
- `GET {controlPlane}/jobs/{jobId}` returns the serializable job, stage, and artifact records.
- `PATCH {controlPlane}/jobs/{jobId}` accepts worker stage transitions and the terminal result.
- The artifact service creates signed private TOS upload contracts and resolves short-lived CDN delivery URLs.
- `POST {artifactUpload}/artifacts/{artifactId}/complete` is an explicit, idempotent completion operation. The app adapter calls it with `outcome: 'ready'` after a successful signed PUT and `outcome: 'failed'` after a failed one, and treats any response that does not echo the same `artifactId` and `status` as a remote failure. This closes the seam where a signed PUT alone left the durable artifact record's transition unverified; the worker's subsequent `getArtifact` read never assumes readiness without this confirmation.

The current app adapter requires explicit `BYTEPLUS_CONTROL_PLANE_BASE_URL`, `BYTEPLUS_ARTIFACT_UPLOAD_BASE_URL`, `BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL`, and `BYTEPLUS_REGION` before it enters configured mode. `BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL` is rejected outright if it resolves to a raw ModelArk/Volces/BytePlus provider host; only every resolved delivery URL that also passes the shared configured artifact URL policy (`lib/platform/artifact-url-policy.ts`) is projected into a job or artifact response. Do not place credentials in browser code, job records, logs, or documentation. Existing direct ModelArk access remains server-only until an account test establishes whether an official SDK is appropriate.

## Local compatibility

No-credential and demo mode select the local adapter without provider, FaaS, RDS, TOS, CDN, worker, or billing calls. The checked-in fallback JPEGs and MP4 remain in use. `app/generated/[filename]` and local FFmpeg output are restricted to local development compatibility: the route itself now reads the platform config and fails closed whenever `BYTEPLUS_PLATFORM_MODE=byteplus` or `NODE_ENV` is not `development`, so a configured process can never serve an ephemeral local artifact even if a shared runtime left `FFMPEG_OUTPUT_DIR` set. The persistence key `lumina-studio-wizard` and `STATE_VERSION=1` remain unchanged.

## Exact checks before deployment

- Confirm the approved BytePlus region and account access to ModelArk, FaaS, RDS, TOS, CDN, and ECS or container products.
- Confirm IGA Pages supports this Next.js App Router build, route handlers, streaming/static assets, and required environment binding.
- Confirm FaaS request, payload, timeout, concurrency, retry, and asynchronous-task limits.
- Confirm an RDS MySQL schema, private networking, migrations, ownership model, idempotency uniqueness, and cleanup strategy.
- Confirm private TOS multipart upload, object-key ownership, retention, checksum, and server-side signing behavior.
- Confirm CDN signed URL expiry, range requests for MP4, origin access, cache behavior, and media content types.
- Confirm an ECS/container worker has the Seedance runtime, FFmpeg and ffprobe binaries, network egress, bounded temporary storage, and safe provider URL handling.
- Confirm the ModelArk endpoint, model names, authentication contract, regional availability, Seedance task lifecycle, and response media format.
- Confirm scoped secret/IAM bindings, rotation, audit logs, and that no secret reaches client bundles or public error responses.
- Confirm an approved BytePlus speech product before changing `tts.status`, which remains `unavailable`.

## Deferred work and verification boundary

Account setup, region selection, live smoke tests, worker deployment, RDS/TOS/CDN provisioning, authentication and ownership, cleanup timers, observability sinks, DNS changes, and TTS integration are intentionally deferred. No deployment, credential validation, live provider call, DNS cutover, or provider verification was performed for this migration.

The safe local commands are:

```bash
npm run verify:byteplus-migration
npm run verify:phase2-assets
npm run typecheck
npm run lint
npm run build
```
