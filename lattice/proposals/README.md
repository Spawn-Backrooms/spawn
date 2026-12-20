# Lattice proposals

Drop one folder per pull request under `lattice/proposals/<proposal-id>/`.
Copy `lattice/examples/002-bench-example/` as a starting template, replace the GLB and preview PNGs, update `proposal.json` with exact `sha256`, `bytes`, `tris`, and `size_m`, and run:

```sh
node lattice/check.mjs
node --test lattice/check.test.mjs
```

See [lattice/README.md](../README.md) for orientation, budget, licensing, and review rules.
