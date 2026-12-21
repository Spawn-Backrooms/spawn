# Lattice Sync Worker

A zero-dependency Cloudflare Worker that automatically syncs newly approved GLB assets from the SPAWN Bridge catalog (`spawnbackrooms.com/api/v1/spawn-bridge/assets/catalog.json`) into the live `@backroom/lattice` world on Spawn.co—without waiting on a manual developer pull.

## How it works

1. Runs on a 5-minute Cron Trigger (`*/5 * * * *`) or on demand via `POST /sync` (Bearer-authenticated with `SYNC_SECRET`; supports `?dry_run=1`).
2. Fetches `catalog.json` and reads the current `yardIndex.js` directly from `git.spawn.co/@backroom/lattice.git` over Git Smart-HTTP (`depth 1`).
3. For each unindexed SHA-256 hash (capped at `MAX_ASSETS_PER_RUN`):
   - Downloads and verifies exact `bytes`, `SHA-256`, and `glTF` v2 binary magic.
   - Rejects external URIs, Draco/meshopt compression, and `EXT_texture_webp` (returns structured skip reason `webp_requires_png_or_jpeg` because Spawn 7 prefers PNG/JPEG textures and Workers have no native WebP decoder).
   - Automatically promotes `emissiveTexture` → `pbrMetallicRoughness.baseColorTexture` (`baseColorFactor: [1, 1, 1, 1]`) on any material missing a base color texture so glowing screens never render black.
   - Computes bottom-center pivot `(x, y, z, h)`, bounds, and `yardGlow` WGSL shader material arrays.
   - Uploads to Spawn CDN via `POST /api/sdk/v1/{world}/assets/upload-target` or `PUT /api/sdk/v1/{world}/assets/{name}`.
4. When `SHARED_CATALOG_URL` is set, also reads the public reusable catalog (`lattice/catalog/shared-assets.v1.json`, schema `spawn.lattice.shared-catalog.v1`) and merges its approved entries after the hosted ones:
   - Each entry is validated on its own (`id`, `sha256`, `bytes <= 6 MiB`, `role`, `use: "shared_catalog"`, `room_id: "shared"`, allowed `license`). A bad entry is listed in `report.skipped` with `source: "shared"` and a `shared_*` reason; it never stops the run.
   - Each entry needs a `url` for its `.glb`: https only, on `spawnbackrooms.com`, `www.spawn.co`, or a `github.com` / `raw.githubusercontent.com` / `media.githubusercontent.com` path under `/Spawn-Backrooms/`. A missing URL is `shared_url_missing`; any other is `shared_url_rejected`.
   - Entries are deduplicated by `sha256` against the hosted catalog (`report.shared_duplicate_count`) and `yardIndex.js`. A shared id that matches a hosted id with a different hash is skipped as `shared_id_conflict` so it cannot overwrite `yard/<id>.js`.
   - Downloads get the same exact `bytes` + SHA-256 + GLB checks as hosted assets.
   - If the shared catalog can't be fetched or parsed, `report.shared_catalog_error` says why and the hosted sync carries on.

   It is off by default. To turn it on, add this to `vars` in `wrangler.jsonc` (leave `AUTO_PUBLISH` as it is):

   ```jsonc
   "SHARED_CATALOG_URL": "https://raw.githubusercontent.com/Spawn-Backrooms/spawn/main/lattice/catalog/shared-assets.v1.json"
   ```
5. Commits `yard/<id>.js` + updated `yardIndex.js` back to `@backroom/lattice` via `git-receive-pack` and (when `AUTO_PUBLISH="true"`) calls `POST /api/sdk/v1/{world}/agent/verb/publish`.

## Secrets

Set via `wrangler secret put` (never commit secrets):

- `SPAWN_TOKEN` — Spawn.co API bearer token for asset uploads and publish.
- `SPAWN_GIT_AUTH` — HTTP `Authorization` header value (e.g. `Basic ...`) for `git.spawn.co/@backroom/lattice.git`.
- `SYNC_SECRET` — Bearer token protecting `POST /sync`.

## Local checks

```sh
npm ci --ignore-scripts
npm run check:types
npm test
```

## Endpoints

- `GET /health` — returns `{ ok: true, service: "spawn-lattice-sync" }`.
- `POST /sync` (header `Authorization: Bearer <SYNC_SECRET>`, optional `?dry_run=1`) — runs one sync cycle and returns a structured JSON report.
