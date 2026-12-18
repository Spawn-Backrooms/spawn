# Public blueprint catalog admission

The public [Backrooms page](https://spawnbackrooms.com/backrooms) loads
[`catalog-BMntsbsg.js`](https://spawnbackrooms.com/assets/catalog-BMntsbsg.js).
The retained original response has 163,770 bytes and SHA-256
`a1d17b32a38019e963c33e837e7ecbc6f12b9d2f5a40e7303b0753917cd9b2ce`.
An independent Firecrawl retrieval returned identical catalog bytes. Original
HTTP HTML and rendered discovery HTML are separately retained and named.

The catalog adds public blueprint classification and proposed roles to the
deliberately smaller atlas export. All 100 full-definition hashes and every
exported atlas field match the existing atlas, including all 325 stages,
101 request declarations and eight native target references. It supplies ten
subject districts, 31 topics, 184 agent roles and 97 human roles. These are
blueprint definitions. They establish neither installed resident identities nor
controlling campus owners, shared facilities or currently available services.

`source-receipt.json` pins the discovery evidence and explains the extraction.
The original nine coverage source pins remain unchanged. The raw catalog,
exact browser metadata and admission receipt have new explicit source pins.
The browser metadata is an exact copy of the audited extraction and is bounded
and SHA-256 checked by `web/atlas/catalog.js`.

From `examples/observatory`, run:

```sh
node scripts/extract-public-catalog.mjs
node scripts/check-world-coverage.mjs
```

The Node validator uses only built-ins. It parses a restricted literal grammar
and reproduces the explicit instruction-text expansion as data processing. It
does not import or execute the public bundle. The preserved `audit-extractor.py`
is the original scratch audit script; its original path assumptions are retained
as evidence, and the Node validator is the reproducible in-repository entry point.
Ordinary checks never fetch the site or refresh pins. Any new public revision
requires a reviewed source, extraction and coverage diff.
