# Lattice proposals

Drop one folder per pull request under `lattice/proposals/<proposal-id>/`.
Copy `lattice/examples/002-bench-example/` as a starting template. It is a
platform-room proposal; use the [platform-room 003–010 guide](../README.md#platform-room-upgrades-003-010)
for room fidelity upgrades or the [shared-catalog conversion guide](../README.md#reusable-shared-catalog-props)
for reusable props. Replace the example GLB and preview PNGs,
update the proposal metadata, then prepare and validate from the repository root:

```sh
node lattice/prepare.mjs lattice/proposals/<proposal-id>
node lattice/check.mjs
node --test lattice/check.test.mjs lattice/prepare.test.mjs
```

See [lattice/README.md](../README.md) for orientation, budget, licensing, and review rules.
