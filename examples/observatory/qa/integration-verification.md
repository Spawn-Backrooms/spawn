# Feature-branch integration verification

Date: 2026-12-06. This record covers the public-repository import of SPAWN
Observatory. It supplements the original browser record in
[`verification.md`](verification.md); it does not extend that record's WebGL
qualification.

## Source and scope

The source was recovered from the published SPAWN Observatory revision
`bf2bee088d357726ec80e85ad2eb834093a7d6e8`. The published version record identifies
that exact commit. The existing public target is
`Spawn-Backrooms/spawn`, branch `feat/spawn-observatory`.

The integration was prepared in an isolated checkout on public main
`773d8ee8cda1244959e6fa0ba916df6ec89e389f`. Its predecessor is the original feature
branch head, `f568306776460c98860fa215b3505a1db1e852a3`, so the import can advance
the feature branch without rewriting its history.

Changes are limited to `examples/observatory/`, its entry in `examples/README.md`,
and `.github/workflows/observatory.yml`. The package is a standalone experimental
viewer. Its work routes, economic attachments and playback are illustrative.

## Preservation against the published source

An independent byte comparison established the following:

| Item | Result |
| --- | --- |
| Reassembled optimized GLB | Exact byte equality with the published GLB |
| GLB length | 21,328,124 bytes |
| GLB SHA-256 | `e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0` |
| Scene triangles | 624,394 |
| Buildings and authored ports | Four buildings and 16 ports |
| `app.js`, `diagram.js`, `index.html`, `style.css` | Unchanged |
| Poster, fallback render and diagram projections | Unchanged |
| Existing vendored runtime files | Unchanged |

The only renderer adaptation replaces a single GLB download with verified
reassembly from three binary parts, then passes the original bytes to
`GLTFLoader.parseAsync()`. `world.json` changes the delivery URL and describes
that packaging. The model loader checks each part and the whole file before
parsing. Diagram fallback uses its independent, unchanged render assets.

The import also includes portable procedural authoring inputs, rebuild
instructions, a localhost preview server, package checks, pinned development
dependencies, complete included third-party notices and package-specific CI.
Hosted account configuration, credentials and generated authoring outputs are
excluded.

## Checks run for this import

Runtime: Node.js 24.22.3. Commands run from `examples/observatory/` unless noted.

| Check | Result |
| --- | --- |
| `npm run check` before dependency installation | Passed: 624,394 triangles, 16 anchors, 178 decoded Meshopt views, 17 modules and five HTTP/asset tests |
| `npm ci --ignore-scripts --offline` | Passed: installed all 22 packages from the available cache and committed lockfile |
| `npm run vendor:check` | Passed: nine runtime files and notices match the pinned source after documented import adaptations |
| `npm audit --audit-level=high --fetch-timeout=20000 --fetch-retries=0` | Passed: zero reported vulnerabilities |
| Authoring input inventory | All 13 file sizes and SHA-256 values match `authoring/source-inputs.json` |
| Python source syntax | All ten authoring modules parse |
| Independent package and runtime reviews | No blocking findings |
| Staged whitespace review | Twelve inherited whitespace notices in the preserved authoring source, font notice and vendor files; retained to preserve their recorded bytes. Integration documentation, package scripts and application files pass the scoped check |

The HTTP/asset tests cover real entry-point and asset delivery, MIME and HEAD
metadata, traversal and malformed-path rejection, method restrictions,
directory isolation, symlink confinement, actual model reassembly and rejection
of a same-length corrupted part. The model checks decode the committed bytes
using the actual bundled browser decoder.

## Verification boundaries

The original desktop and portrait diagram observations remain in
[`verification.md`](verification.md). This import did not repeat those browser
checks or the Blender rebuild. The preserved source inputs and delivered model
were checked directly; retained rebuild observations are in
[`../authoring/verification.json`](../authoring/verification.json).

Interactive WebGL appearance, GPU performance and physical mobile touch behavior
remain unqualified in the provided browser environment. Verified model loading
requires HTTPS or localhost for Web Crypto. The package retains its interactive
diagram fallback when 3D is unavailable or loading fails.

Feature-branch publication is separate from a merge to public main, native SPAWN
adoption and any production deployment.
