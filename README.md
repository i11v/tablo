# tablo

Live Prague public-transport departures (PID, via Golemio), each scored against
your walk time — can you still catch it?

The client is the **native iOS app** in [`apps/ios/`](apps/ios/README.md). It runs on a
Cloudflare Worker API at https://tablo.run. (There used to be a React PWA too;
it was retired in December 2026.)

## Layout

| Path | What |
| --- | --- |
| `apps/ios/` | The iOS app — SwiftUI + MapKit, XcodeGen project (not a Bun workspace package) |
| `packages/contract` | Shared Effect schemas + `HttpApi` definition — the wire contract |
| `apps/worker` | The Cloudflare Worker (Alchemy V2, Effect): HTTP API, `/api/ws` WebSocket, Durable Objects, static assets (stop index, trip plans); Golemio upstream |
| `scripts/` | GTFS → stop index and trip plans build, contract checks, phone install, WebSocket probe |
| `docs/` | [`DEPLOY.md`](docs/DEPLOY.md); dated design specs and plans under `superpowers/` |

## Run

- **iOS app** — Xcode + XcodeGen; see [`apps/ios/README.md`](apps/ios/README.md). Not on
  the App Store: built from source and installed with your own development
  team. Talks to production by default.
- **Backend** — `bun install`, then `bun run dev` (`alchemy dev`; needs
  `GOLEMIO_API_TOKEN` in `.env`). `bun run typecheck`, `bun run test`,
  `bun run build` (stop index + trip plans). Local-dev caveats:
  [`docs/DEPLOY.md`](docs/DEPLOY.md#local-development).
- **Deploys** — CI only, the backend (never the iOS app); see
  [`docs/DEPLOY.md`](docs/DEPLOY.md).

Contract changes must stay compatible with the iOS app's hand-written mirror,
`apps/ios/Tablo/API/Wire.swift`: add fields freely; don't rename, remove or retype
them.

## Live

| What | URL |
| --- | --- |
| Production (API) | https://tablo.run |
| PR preview | https://preview-`<N>`.tablo.run |
