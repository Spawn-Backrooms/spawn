# Creative journey — Observatory 0.3.0

The fixture journey is mounted at `web/journey.html`, linked from the original architectural viewer. It uses the same versioned snapshot/event reducers and selectors, with on-demand artifact inspection and explicit fixture provenance. The original four-master model, world manifest and diagram remain unchanged.

## Open and inspect

```sh
cd examples/observatory
npm start
```

Open `http://127.0.0.1:4173/journey.html`. For the abstract diagram and full semantic controls without initializing WebGL, use `http://127.0.0.1:4173/journey.html?renderer=diagram`. **Try 3D** is an explicit opt-in from that route. A graphics failure leaves room, task, artifact, atlas and replay controls available.

The left room list, spatial selection and diagram selection use the same five `creative:room:*` identities. Each room has five inspectable functional zones: domain work, memory, stewardship, exchange and resources. These zones select information; they do not establish an assignment or cap the number of workflow stages. **Enter workspace** moves to the selected cutaway; **Overview** or Escape returns without replacing the selected room or task. Keyboard-triggered camera changes and reduced-motion preferences are immediate.

The scene's concrete, natural copper and `#4CFFA9` details follow the existing material direction. The five procedural workrooms, 25 stations and 20 local ports are an explicit **fixture architecture proposal under #843**. They are not an accepted production family catalog or bindings to native installations. Layout and recipe are in `web/journey/layout.js` and `scene.js`; no original master is renamed to impersonate an installed room.

## Follow the retained story

Select a scenario and use the previous/next controls, exact integer checkpoint slider or **All events**. The eight scenarios and 73 events are copied byte-for-byte from the original fixture. Each checkpoint rebuilds a fresh isolated shared state; displayed progress never comes from an animation. The event list distinguishes occurrence time from recording time, including the late observation in the lost-response scenario.

| Place | Useful inspection |
| --- | --- |
| Commissioner | Brief, commissioning exchange, related final decisions and exact accepted teaser |
| SPLICE | Commission and parallel coverage audit, separate specialist contributions, shot board and integrated animatic |
| GRAIN | Source, permitted edit mask, candidate one, correction request, candidate two and fresh exact-revision human decision |
| CLIPS | Selected and permitted source ranges, exact animatic, returned teaser, captions and independent payment state |
| Method destination | Inactive room, frozen method/import evidence, severed source channel and empty inherited authority |

Task receipt, queue, handling, contribution, human review, payment, attempts and review cycles remain distinct fields. The accepted coverage audit links its own output. A room's related decisions are explicitly broader than the currently selected task; selected-task review status is shown separately. Resource inspection uses room-related obligations and labels the overall fixture budget separately. A shared artifact archive is explicitly fixture-wide.

The initial checkpoint exposes only four inputs: source image, edit mask, brief and source footage. Later candidates, reviews, outputs and methods enter with their actual events. Rewinding removes future artifacts from selection and loading. Cancelled, refused, failed, queued and unknown outcomes retain their own state; the last checkpoint does not imply success or settlement.

## Exact artifacts and bounded previews

The restoration comparison displays the current task's exact source, mask and candidate with descriptions, revision and complete digest. A deep link to an earlier candidate continues to inspect that candidate even when a newer candidate is current. It cannot silently substitute the accepted revision.

Candidate captions and image descriptions remain neutral at every checkpoint. Human decisions appear separately as retained evidence for the exact revision; selecting source footage does not establish its approval. The original corpus and exported source metadata remain unchanged.

The artifact dialog displays PNG, the pinned silent VP9 WebM corpus, escaped JSON and WebVTT. Video has native keyboard-operable controls, captions and a readable caption transcript. Exact source and derived artifact links match ID, revision and digest. Specialist contribution, integrated board/animatic and final teaser remain separate records.

Only an available, inspect-permitted artifact in the current branded fixture session may load. The loader checks exact pinned metadata, same-origin fixed paths, no redirects, MIME, declared and streamed bytes, raw SHA-256 and supported media structure. PNG dimensions/chunk CRCs, VP9 dimensions/duration and UTF-8 text are checked before creating a preview. This fixture adapter permits at most 256 KiB per artifact, 64 KiB text, 512 pixels per side and ten seconds of video. It is deliberately limited to the immutable public corpus; it is not the future general media service.

Selection, room, scenario and checkpoint changes abort requests, detach old media and revoke Blob URLs. A late result cannot reopen a dismissed preview or survive a rewind. Preview failure retains permitted metadata and navigation. No response body, unverified document, active HTML/SVG or arbitrary source locator is inserted into the page. No model, provider, job, wallet or payment endpoint is called.

## The complete blueprint atlas

**Blueprint atlas** opens all 100 exact public definitions. Search input/deliverable/name or filter by three, four or five stages. Each definition retains its input, deliverable, acceptance, ordered stage IDs, contributor classifications, evidence types and directed request text. Both five-stage definitions, EMBER-51 and PETTY-25, are available in full. Selecting a known blueprint target follows that definition; a native target remains a reference with unverified installation/service availability.

The atlas is an exact 77,598-byte copy of `backrooms/catalogue/bull-atlas.v1.json`, raw SHA-256 `d082d0d3ba70e628c5e2f91ac42e6ecbf506febd22d2bb6ebd719afc0993ad0c`. The loader rejects altered bytes, including a prepended UTF-8 BOM. This view accounts for all 325 stages and 101 directed requests without constructing an invented campus roster. Three-/five-stage semantic inspection does not establish production interiors for every family.

## Routes, exports and graphics

Routes preserve scenario, cursor, room, zone, port, task, artifact, comparison and interior selection. Selection is validated against the current shared projection on reload and Back/Forward. Future or unknown artifacts are unavailable rather than loaded from the full corpus. Export state writes a local JSON projection with explicit fixture mode, the scenario/cursor and exact selection. It produces no native effect.

The spatial renderer uses pinned local Three.js r180 and on-demand rendering, with static geometry batched by material and bounded pixel ratio. Only current directed exchange records between visible fixture room refs create routes. No animation claims throughput, completed work or payments. The abstract SVG diagram uses its own explicit layout; it does not stretch the original four-building projection onto new identities. Complete inspection is available through DOM controls independently of either graphic.

The diagram preserves reciprocal requests and returns as separate directed connections. Overview room labels stay within the scene viewport, while entered workspaces reveal their functional zones and local port labels.

## Verification and reproduction

```sh
npm run check
npm run check:journey
node --test scripts/check-journey-data.test.mjs scripts/check-journey-atlas.test.mjs scripts/check-journey-layout.test.mjs
```

The normal checks validate, and never rewrite, the delivered fixture copies, atlas and pins. Explicit authoring commands are:

```sh
node scripts/prepare-journey.mjs --write
node scripts/prepare-atlas-view.mjs --write
```

Both original fixture documents are hard-pinned. An intentional source revision requires a reviewed change to source pins and delivery; ordinary CI cannot refresh its expected answer.

For actual browser qualification, install Playwright **1.62.1** in an isolated directory and its matching Chromium, then set `OBSERVATORY_PLAYWRIGHT_MODULE` to its absolute `index.mjs` and `OBSERVATORY_BROWSER_OUTPUT` to an evidence directory before running `npm run check:journey-browser`. The CI job does this on the exact PR head with read-only repository permissions. The receipt records actual source hashes, Git HEAD, browser version, GL renderer, each executed case, all 81 replay comparisons and screenshots. Failures remain failures. Software WebGL, viewport emulation and automated keyboard cases are not physical GPU/device or formal assistive-technology acceptance.

The local execution environment allowed official Chromium package extraction but rejected browser startup with `socket() failed: Operation not permitted`. No local browser pass is claimed. Hosted receipts establish the actual browser result for each published head.

[Retained hosted qualification](qa/journey-browser/README.md) contains the actual 20-case / 81-checkpoint result, eight unedited screenshots, exact input hashes, fixture export and the historical attempts. Evidence-only descendants keep the tested runtime bytes unchanged and receive their own CI checks.

## Scope still tracked

The broader programme remains open: #843 production family assets and explicit installation bindings; #849 interiors across the whole atlas and general media adapters; #851/#852/#853 complete accessible and physical-device acceptance; #826/#830 authoritative campus, topic, resident and facility mappings; #829–#840 native observation/disclosure adapters; #856 qualified actions; #827 ownership acceptance; and #861/#864 composed native qualification, adoption and release. The coverage register's ten owned gaps remain open.
