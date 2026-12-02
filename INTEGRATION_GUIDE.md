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

## Direct live-demo mode

The explicit live-demo path is a separate, opt-in preview contract. A request must send `liveDemo: true`, and the server must set `BYTEPLUS_LIVE_DEMO_ENABLED=true`; otherwise the request stays on the existing demo/local or configured control-plane path. Live mode calls Seed LLM and Seedream directly, creates one Seedance task from the first selected keyframe, and polls that task through `/api/jobs/{taskId}?liveDemo=true`. It does not call FaaS, RDS, TOS, CDN, ECS, FFmpeg, or the control-plane adapter. The browser receives validated provider URLs and an `/api/live-media` proxy fallback for range playback, never `ARK_API_KEY`. Live results are browser-local and are not a durable cross-user archive.

Live preview requires only the server-side `ARK_API_KEY`, `BYTEPLUS_API_BASE`, `BYTEPLUS_SEED_LLM_MODEL`, `BYTEPLUS_SEEDREAM_MODEL`, `BYTEPLUS_SEEDANCE_MODEL`, and `BYTEPLUS_LIVE_DEMO_ENABLED=true`. Live video additionally requires an explicit, server-only `BYTEPLUS_SEEDANCE_DURATION_MAP` JSON object, for example `{"15":15,"30":30,"60":60}`, whose values must be verified against the approved Seedance model before use. The selected 15s/30s/60s value is preserved in metadata; without its mapping, text and keyframes can run but video creation fails closed before a paid Seedance task. Provider model quota, provider media host/content-type behavior, and a public HTTPS source-image URL remain manual prerequisites. The live path is intentionally unavailable when the server flag or required provider variables are absent.

## Required control-plane contract

The following boundaries apply only to the existing configured `BYTEPLUS_PLATFORM_MODE=byteplus` path, not to direct live-demo mode:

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

Before `npm run smoke:live`, the preview must have the direct live-demo prerequisites below. Values stay in the IGA secret/environment configuration and must not be copied into this repository:

- `BYTEPLUS_LIVE_DEMO_ENABLED=true`, `BYTEPLUS_REGION` set to the approved overseas region when required by the provider, and `ARK_API_KEY`.
- `BYTEPLUS_API_BASE`, `BYTEPLUS_SEED_LLM_MODEL`, `BYTEPLUS_SEEDREAM_MODEL`, and `BYTEPLUS_SEEDANCE_MODEL` set to the verified ModelArk endpoint and models.
- `BYTEPLUS_SEEDANCE_DURATION_MAP` set to an explicit JSON mapping for each live duration the provider has verified, such as `{"15":15,"30":30,"60":60}`. No default mapping is supplied by the app.
- A public HTTPS `LIVE_SMOKE_SOURCE_IMAGE_URL` supplied only when running the smoke.

The smoke command requires `IGA_PREVIEW_URL` and `LIVE_SMOKE_SOURCE_IMAGE_URL` and makes real requests to `/api/generate-script`, `/api/generate-keyframes`, `/api/generate-video`, and the returned live application status URL with `liveDemo: true`. It uses `projectId=bpgorjozwd` only as smoke metadata, rejects `fallback` or `local` source values, polls only until a bounded deadline, and checks validated direct and proxy media URLs. After the API checks, it seeds the existing `lumina-studio-wizard` browser persistence with provider media references and verifies that the deployed Result & Library experience renders the live result. It prints public status categories only. It never prints tokens or raw provider responses. The smoke does not require source artifacts, RDS/TOS/CDN records, a worker assembly, or an artifact archive.

A local build proves route shape, fail-closed behavior, and checked-in fallback compatibility only. A preview smoke proves direct provider calls, server-side task polling, validated media delivery, and the returned browser result. Local proof must not be described as live provider success. TTS remains unavailable by design until an approved BytePlus speech product and capability evidence exist; a generated video can therefore be playable without voiceover audio.

The existing Result & Library experience archives a completed result in the browser's `generatedVideos` Zustand state and renders it with the static library items. The live smoke verifies validated direct/proxy video media and seeds that existing browser state to check the deployed Result & Library flow; it does not turn the API into a durable archive. Durable, multi-user archive/search semantics remain an open point beyond this feature.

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
