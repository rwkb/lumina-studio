# SeedReel

SeedReel is a five-step product video wizard for fashion and cosmetics brands. It keeps a local/demo path for development and exposes a BytePlus-native adapter boundary for asynchronous Seedance work.

## Local development

Requirements: Node.js 18+ and npm.

```bash
npm install
npm run dev
```

Without `ARK_API_KEY`, the wizard selects the local adapter. The checked-in fallback script, four keyframes, selected-keyframe video records, telemetry, and playable MP4 remain available. The Zustand persistence name is `lumina-studio-wizard` and its state version remains `1`.

## Migration architecture

- IGA Pages is the intended web surface, subject to App Router and route-handler support verification.
- BytePlus FaaS is the intended control plane for idempotent job creation, status reads, and dispatch.
- RDS MySQL is the intended durable store for projects, jobs, stages, provider task IDs, and artifact metadata.
- Private TOS is the intended artifact store. BytePlus CDN signed delivery URLs are resolved when job status is read.
- ECS or a compatible container worker is the intended runtime for ordered Seedance polling and FFmpeg assembly.
- ModelArk remains a server-only provider boundary. Browser code polls `/api/jobs/{jobId}` and never polls Seedance directly.

The direct live-demo path is opt-in per request with `liveDemo: true` and `BYTEPLUS_LIVE_DEMO_ENABLED=true`. It uses the existing ModelArk environment variables, skips RDS/TOS/CDN/FaaS/ECS and FFmpeg, creates one Seedance task from the first selected keyframe, and returns validated provider media plus an `/api/live-media` range proxy. Live output is stored only in the browser's Result & Library state and is not a durable cross-user archive.

In explicit `BYTEPLUS_PLATFORM_MODE=byteplus`, incomplete control-plane or artifact-delivery settings fail closed. Local `/generated/*` and checked-in `/fallbacks/*` URLs are compatibility-only and are not returned as configured production artifacts.

`netlify.toml` and `@netlify/plugin-nextjs` remain only as local compatibility configuration until a provider-compatible BytePlus build is verified. They are not the recommended deployment target.

## Verification

Run the full no-credential local verification pass:

```bash
npm run verify:byteplus-migration
npm run verify:phase2-assets
npm run typecheck
npm run lint
npm run build
```

Lint has the repository's existing five `no-img-element` warnings. These commands make no live provider request and do not verify deployment or account access.

## Deferred deployment work

The BytePlus region and account products, credentials and scoped IAM binding, FaaS limits, IGA Pages compatibility, RDS schema/networking, private TOS upload/signing, CDN range and signing behavior, ECS/container FFmpeg runtime, ModelArk endpoint/model/auth contract, ownership/authentication, cleanup timers, observability sinks, DNS cutover, and optional speech/TTS product remain unverified. No deployment, live smoke test, DNS cutover, credential validation, or provider verification has been performed.

See [`docs/byteplus-platform-migration.md`](docs/byteplus-platform-migration.md) for the deployment checklist and worker contract.
