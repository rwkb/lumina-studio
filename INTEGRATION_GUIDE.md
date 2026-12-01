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

## Live preview verification and deployment boundary

The approved live target is the linked IGA Pages project `bpgorjozwd`, from the `master` branch in the overseas scope. Deployment must use the repository's linked GitHub/IGA mechanism. This checkout does not contain an IGA CLI or another verified deployment command, so a deployment is not reported until that mechanism produces an exact preview URL.

Before `npm run smoke:live`, the preview must have these deployment-side prerequisites. Values stay in the IGA secret/environment configuration and must not be copied into this repository:

- `BYTEPLUS_PLATFORM_MODE=byteplus`, `BYTEPLUS_REGION` set to the approved overseas region, and `ARK_API_KEY`.
- `BYTEPLUS_API_BASE`, `BYTEPLUS_SEED_LLM_MODEL`, `BYTEPLUS_SEEDREAM_MODEL`, and `BYTEPLUS_SEEDANCE_MODEL` set to the verified ModelArk endpoint and models when they differ from the checked-in defaults.
- `BYTEPLUS_CONTROL_PLANE_BASE_URL`, `BYTEPLUS_ARTIFACT_UPLOAD_BASE_URL`, and `BYTEPLUS_ARTIFACT_DELIVERY_BASE_URL` pointing to the approved control-plane and signed TOS/CDN artifact boundaries.
- `SEEDREEL_SEEDREAM_OUTPUT_POLICY_JSON` or `SEEDREEL_SEEDREAM_OUTPUT_POLICY_FILE` containing a fresh reviewed Seedream output policy.
- `SEEDREEL_SEEDANCE_CAPABILITIES_JSON` or `SEEDREEL_SEEDANCE_CAPABILITIES_FILE`, plus `SEEDREEL_EXECUTION_CAPABILITIES_JSON` or `SEEDREEL_EXECUTION_CAPABILITIES_FILE`, containing fresh verified manifests.
- `SEEDREEL_ALLOW_VERIFIED_PROVIDER_DISPATCH=true`, after the provider and execution evidence has been reviewed. The application remains fail-closed without it.
- The worker runtime must have the verified Seedance task contract, durable job continuation, signed artifact upload/delivery, FFmpeg assembly, and network access to the approved provider hosts.

The smoke command requires `IGA_PREVIEW_URL` and `LIVE_SMOKE_SOURCE_IMAGE_URL` and makes real requests to `/api/artifacts/upload`, `/api/generate-script`, `/api/generate-keyframes`, `/api/generate-video`, and the returned application status URL. The source-image URL is supplied only at smoke time and is never printed or committed. It uses `projectId=bpgorjozwd`, carries the returned source-artifact ownership into keyframe/video generation, rejects `fallback` or `local` source values, polls only until a bounded deadline, and checks that keyframes, the assembled final video, and its poster resolve through scoped signed application artifact redirects. After the API checks, it seeds the existing `lumina-studio-wizard` browser persistence with the returned records and verifies that the deployed Result & Library experience renders the assembled result. It prints public status categories only. It never prints tokens or raw provider responses. `LIVE_SMOKE_DEADLINE_MS` may shorten the bounded deadline for a check; it is not a deployment credential.

A local build proves route shape, fail-closed behavior, and checked-in fallback compatibility only. A preview smoke proves provider calls, worker execution, signed artifact delivery, assembly, and the returned result record. Local proof must not be described as live provider success. TTS remains unavailable by design until an approved BytePlus speech product and capability evidence exist; a generated video can therefore be playable without voiceover audio.

The existing Result & Library experience archives a completed result in the browser's `generatedVideos` Zustand state and renders it with the static library items. The live smoke verifies the returned signed video artifact and seeds that existing browser state to check the deployed Result & Library flow; it does not turn the API into a durable archive. Durable, multi-user archive/search semantics remain an open point beyond this feature.

## Deferred work and verification boundary

Account setup, region selection, worker deployment, RDS/TOS/CDN provisioning, authentication and ownership, cleanup timers, observability sinks, DNS changes, and TTS integration remain unverified until the prerequisites above exist. No deployment, credential validation, live provider call, DNS cutover, or provider verification is reported without an exact preview smoke result.

The safe local commands are:

```bash
npm run verify:byteplus-migration
npm run verify:phase2-assets
npm run typecheck
npm run lint
npm run build
```
