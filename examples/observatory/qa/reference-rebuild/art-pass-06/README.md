# GRAIN art pass 06

Review candidate only. The current SPAWN Observatory site and draft #802 are not changed. The reference build is commit `cf9d22ba28093ef4081d74fa7e280e0752dd3ab3`. All downloaded source blobs were verified against GitHub's tree before adding the isolated preview.

## Changes under review

- Left upper cluster: upright service risers with rain caps on two existing roof structures. Right upper cluster: two low canopies with visible ribs and supports. All four are additive roof geometry. Source room meshes, the four original masters, transforms and socket positions are unchanged.
- Matte graphite fittings terminate 30 existing work routes at 54 unique anchors. Mint status bands are local to the fittings, not a stronger bloom. Fittings obey the existing Work layer; economy routes and copper are untouched.
- Existing authored light and status surfaces on the GRAIN and kit assets retain clear SPAWN mint rather than tone-mapping toward white. Reduced point-light intensity keeps the fixtures from blowing out the surrounding ceiling. The source light colors remain unchanged so practical spill does not repaint the stone. No stone, wood, copper, glass or original-master material is replaced; the scene lighting intentionally changes, so some rendered surface values change.

## Run the local preview

With Node 24+, from the top of this package:

```sh
cd preview
PORT=4376 node scripts/serve.mjs
```

Open `http://127.0.0.1:4376/reference/art-r6-preview.html?art=1` for the candidate, or change `art=0` for the exact-source baseline. Both start at the same fixed World camera; the evidence supplied separately includes World, Room, Interior and Neutral. The preview locally verifies SHA-256 for scene geometry inputs before rendering. It is not a hosted preview or a replacement for the full reference comparison interface.

From the package root, install only the pinned test dependency and point the test at a local Chromium executable:

```sh
npm install --prefix tools --ignore-scripts --no-audit --no-fund playwright@1.62.1
GRAIN_CHROMIUM=/absolute/path/to/chromium node candidate/check-art.mjs
GRAIN_CHROMIUM=/absolute/path/to/chromium node candidate/board.mjs
```

This comparison runs both candidates using the same browser, viewport and software renderer. The official browser qualification suite remains a separate gate. Do not promote these images as hosted or physical-device evidence.

## Integrating the art

The additive implementation is `candidate/reference-art-r6.mjs`. The paired source patch shows the integration boundary; the prepared preview imports the candidate module only in the experimental renderer. After approval, reconcile with the advancing GRAIN branch instead of overwriting it. Decide which additions need to be baked into the canonical authoring source and which are browser-only presentation, then regenerate and repin only the evidence affected by those decisions. Rerun camera/route/host verification and keep visual acceptance pending until the owner signs off. Do not apply this presentation to the rest of the catalog automatically.

## Repository review packet

This committed directory contains the candidate sources and evidence only, not a running route. To run it from this repository, export the pinned base's `examples/observatory` directory to an untracked scratch directory named `preview`; copy this review directory into the same scratch root as `candidate`; write the full pinned base SHA to a sibling file named `head`; then run `python3 candidate/build-preview.py preview` before starting the local server. The run reads the same verified asset bytes. The bundled receipt was produced from the candidate renderer, not this evidence-only commit.
