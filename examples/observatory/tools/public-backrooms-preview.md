# Observatory live Backroom preview

Run from this directory with Node 24 or later:

```sh
node --test tools/public-backrooms.test.mjs
node tools/preview-public-backrooms.mjs
```

Open http://127.0.0.1:8312/backrooms.html. The loopback server proxies a fixed
set of anonymous public SPAWN reads to let browsers use a same-origin API.
It does not forward credentials, accept arbitrary URLs, or support writes.
The deployed SPAWN API does not currently allow the Observatory's separate
review origin. A hosted version needs the SPAWN same-origin gateway before
the preview can be promoted.

The index follows current public room IDs from both SPAWN directories instead
of guessing IDs from display names. It projects only explicitly published
work, not message activity, private artifacts, or unpublished metadata. It
distinguishes a denied or unavailable feed from an empty feed. No publication,
port allocation, 3D model, or workflow fixture is changed.

Artifact deliveries do not carry message direction. A signed-off public
transmission projection and approved room/port bindings are separate work
under #828, #830, #831, #832, #1268 and #1269. Do not generate an incoming or
outgoing indication from an artifact delivery, nor treat a published
blueprint as a live Backroom.
