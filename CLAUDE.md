# tablo

Personal Prague public-transport departures app. The client is the **native
iOS app** (`apps/ios/`, SwiftUI + MapKit). It runs on one Cloudflare Worker
(static assets + HTTP API + WebSocket + Durable Objects, Golemio upstream),
deployed with Alchemy V2, backend logic in Effect. The React PWA (`apps/web`)
was retired in December 2026. Production: https://tablo.run.
Dated design docs (historical, web-era) live in `docs/superpowers/`.

## Repo layout

- `packages/contract` — shared Effect schemas + `HttpApi` definition (the wire contract)
- `apps/worker` — the Worker: HTTP API, `/api/ws`, Durable Objects; serves
  `apps/worker/public/` as static assets (the stop index and trip plans that
  `build:index` writes to the gitignored `public/data/`, plus the tablo.run
  landing page, a static `index.html` with its fonts and icons, and the `sw.js`
  that retires the old PWA)
- `scripts/` — GTFS → stop index and trip plans (`build:index`), contract checks, phone install
- `apps/ios/` — the iOS app; XcodeGen project, **not** a Bun workspace package.
  App icon generator: `apps/ios/brand/gen_icon.py`
- `docs/DEPLOY.md` — CI deploys (backend only; never the iOS app)

## iOS app

- `cd apps/ios && xcodegen generate`. `Tablo.xcodeproj` and `Tablo/Info.plist` are
  generated and gitignored — edit `project.yml`, never the project.
- Test: `xcodebuild -project Tablo.xcodeproj -scheme Tablo -destination 'platform=iOS Simulator,name=iPhone 17' test`.
  More in `apps/ios/README.md`.
- Install on the phone: `bun run phone` (latest `origin/main`; `--here` for this checkout,
  `--check` for preflight only) on the Mac it's paired with. One-time setup in
  `apps/ios/README.md#on-your-iphone`.
- The app mirrors the contract by hand in `apps/ios/Tablo/API/Wire.swift` (no
  codegen). Changes to `packages/contract` (HTTP API, `/api/ws` protocol,
  stop-index format) must stay compatible with it: adding fields is safe;
  renaming, removing or retyping one breaks the app. Installed builds don't
  auto-update, so keep old shapes working. After a contract change run
  `bun run contract:write` and commit `packages/contract/wire-shape.json` and
  `apps/ios/TabloTests/ContractFixtures/`; `bun run contract:check` (CI on PRs)
  flags breaking changes against `origin/main`.

<!-- effect-solutions:start -->
## Effect Best Practices

**IMPORTANT:** Always consult effect-solutions before writing Effect code.

1. Run `effect-solutions list` to see available guides
2. Run `effect-solutions show <topic>...` for relevant patterns (supports multiple topics)
3. Search `~/.local/share/effect-solutions/effect` for real implementations

Topics: quick-start, project-setup, tsconfig, basics, services-and-layers,
data-modeling, error-handling, config, testing, cli.

Never guess at Effect patterns - check the guide first.
<!-- effect-solutions:end -->

## Local Effect Source

The Effect v4 repository is cloned to `~/.local/share/effect-solutions/effect`
for reference. Use this to explore APIs, find usage examples, and understand
implementation details when the documentation isn't enough.

## Effect v4 notes for this repo

- We use **Effect v4** (stable), pinned exactly in `package.json`.
- Everything lives in the single `effect` package — there is **no `@effect/platform`** on v4:
  - HttpApi → `effect/http-api`
  - HttpClient / FetchHttpClient / HttpServer → `effect/http`
  - Schema → **top-level** `effect/Schema` (`import { Schema } from "effect"`); `effect/schema` holds only `Model`/`VariantSchema`
  - RateLimiter → `effect/persistence`
- TypeScript 6 + the language-service patch work together. TS6 quirk: running `tsc <file>` with a tsconfig present needs `--ignoreConfig`.

## Commit Convention

Use [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<scope>): <summary>`.
Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf`, `style`.
Example: `feat(api): add departures endpoint`.
