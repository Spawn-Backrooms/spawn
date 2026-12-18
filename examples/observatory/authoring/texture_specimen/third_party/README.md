# Texture specimen decoder licenses

`../vendor-decoder.mjs` copies the seven decoder files from the existing pinned
`three@0.180.0` npm package. It verifies the lockfile package pin and each source
SHA-256 before making the two explicit local Three import adaptations. It also
copies four complete license texts and emits source and output identities in
`web/texture-specimen/vendor/provenance.json`. The existing shared runtime vendor
directory is unchanged.

| Component | Retained provenance | License |
| --- | --- | --- |
| Three.js loader, worker pool and color utilities | Existing `three@0.180.0` package; license copied from that exact package | MIT |
| Basis Universal JavaScript and WASM transcoder | [Three's Basis 1.50 update](https://github.com/mrdoob/three.js/commit/302240259d4ae8ae54557f7be6f0515a662f256d); exact runtime bytes pinned from Three r180; license from [Basis 1.50 release commit](https://github.com/BinomialLLC/basis_universal/blob/051ad6d8a64bb95a79e8601c317055fd1782ad3e/LICENSE) | Apache-2.0 |
| ktx-parse | [Three's ktx-parse 1.1 update](https://github.com/mrdoob/three.js/commit/c06699ee2549ba0bc73f9007f985f8ac742cecc9); license from the existing pinned `ktx-parse@1.1.0` npm package | MIT |
| zstddec and embedded Zstandard | [Three's Zstandard decoder integration](https://github.com/mrdoob/three.js/commit/b7143ee77ed2f9534cf4585a55894b73da013c5e); exact runtime bytes pinned from Three r180; combined license from [zstddec 0.0.2 release commit](https://github.com/donmccurdy/zstddec-wasm/blob/06a6f6b30f7052bdf5d2b887a6b0916f9a9ba45e/LICENSE) | MIT and BSD-3-Clause |

The bundled Basis and Zstandard decoder binaries are identified by their exact
Three r180 file hashes. These are not rebuilt from the license-source commits.
The Zstandard license includes both Don McCurdy's wrapper notice and the
underlying Zstandard notice.

From `examples/observatory`, regenerate or verify only this isolated vendor tree:

```sh
node authoring/texture_specimen/vendor-decoder.mjs
node authoring/texture_specimen/vendor-decoder.mjs --check
```

The authoring encoder is the official KTX-Software 4.4.2 Linux x86_64 release.
Its download, archive hash, executable hash, packaged `libktx` hash, and canonical
encoding arguments are recorded in `../encoder-toolchain.json`. The release
archive remains in the caller's scratch tool directory; it is not a runtime
asset or committed binary. Recreate that tool directory with Python 3.12+:

```sh
python authoring/texture_specimen/bootstrap-encoder.py --directory /ABSOLUTE/SCRATCH/texture-tools
```

The bootstrap verifies existing cache entries and rejects mismatches. It does
not install system packages or replace another version on `PATH`.
