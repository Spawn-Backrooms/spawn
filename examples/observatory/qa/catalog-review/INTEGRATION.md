# Candidate catalog integration review

The inherited candidate was isolated from the original workspace before review. Its base was `cfc341acdebaa52ec2af63dc41b40a72b345b8d3`; its initial staged tree was `344eb7c1b4d10f4649265e8703b0e9bb5be21fab`. The source pack and original four-master delivery remain unchanged. The candidate supplies 37 source-proposal models plus three explicit derivatives, with 120 GLBs and 64 renders of exported geometry.

Three independent reviewers examined export/payload validation, gallery/recovery behavior, and mapping/coverage. Each reported findings before being assigned its repair. The integration reviewer then inspected the repair diffs and reran the complete package gate. [integration-review.json](integration-review.json) records exact final source hashes, findings, evidence boundaries and executed results. The individual export receipt and gallery fault probes retain their original scopes.

| Finding | Before | Corrected behavior |
| --- | --- | --- |
| Material profile | A material texture reference could pass when texture/image arrays were absent. | Core and supported extension texture slots are rejected under the material-factor-only profile; unsupported material extensions fail. |
| Failed graphics parser | A rejected parse retained an unusable renderer, preventing Front/Right proof selection. | The renderer is disposed before fallback; exact proof views and subsequent model selection remain usable. |
| Workflow inputs and evidence | Mapping omitted 22 explicit input lists and 118 manual-evidence declarations. | All source values and property presence are retained, including seven explicit empty lists. No sequential dependency chain is invented. |
| Decision register | Three proposed design choices appeared only in Markdown. | Their authoritative records now include owners, consequences, evidence and affected paths, with proposed status preserved. |

The executed Blender 4.3.2 rebuild reproduced all three detail levels of `PORT_IN_ReceiptAirlock` and `derived_GRAIN_02_restoration` byte-for-byte. A separate curve-conversion probe preserved nested parent/child transforms to a maximum matrix error of `9.5367431640625e-7`. These results qualify the tested recipe path. They do not repair or qualify arbitrary imported-assembly normalization in the preserved source pack.

The gallery fault probes exercise actual application functions in JSDOM and explicitly do not claim browser or GPU execution. The real Chromium runner now includes 21 functional groups and a separate census of 120 parsed, mounted and rendered model/LOD identities. Hosted browser results belong to their exact source commit and are retained separately after execution. The earlier failed local launch remains historical evidence; it is not relabeled as a pass.

## Remaining acceptance

All 40 entries remain authored candidates. The 100 blueprint mappings are intentional source-preserving proposals; each bespoke work surface, station placement, interaction and production binding remains visible as required work. Source reference gaps, small hardware labels, firewall-strip intersection, detailed hardware interpretation, trim sheets/KTX2, animated rigs, hardware-GPU/device budgets, named campuses, shared facilities and installed identities remain open with their existing issue owners. No production acceptance, native installation, authority or live activity is inferred from model delivery or passing tests.

Owners: [#843](https://github.com/Spawn-Backrooms/spawn/issues/843), [#810](https://github.com/Spawn-Backrooms/spawn/issues/810), [#841](https://github.com/Spawn-Backrooms/spawn/issues/841), [#849](https://github.com/Spawn-Backrooms/spawn/issues/849), [#845](https://github.com/Spawn-Backrooms/spawn/issues/845), [#868](https://github.com/Spawn-Backrooms/spawn/issues/868).
