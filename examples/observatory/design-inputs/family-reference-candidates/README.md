# Five Observatory family reference candidates

These are replacement **schematic proposals** from the published brief, not recovered drawings and not approved references. The previous team's reported file inventory and review verdict do not transfer to these files.

| Family | Primary workflows | Remaining mappings |
|---|---|---:|
| [Acoustic](backroom_07_acoustic/brief.md) | BEND-19, DOGEAR-13 | 6 |
| [Amphitheater](backroom_08_amphitheater/brief.md) | CONTRARY-33, PETTY-25 | 11 |
| [Galley](backroom_09_galley/brief.md) | DAYBREAK-58, EMBER-51 | 6 |
| [Observatory](backroom_10_observatory/brief.md) | CHALKMARK-65, FLYPOST-22 | 6 |
| [Arena](backroom_11_arena/brief.md) | ROUNDBELL-75, SIGHTLINE-73 | 1 |

Each packet includes a brief, functional requirements, review notes, editable geometry and views. The [source binding record](source-bindings.json) preserves the complete ten canonical blueprint records (36 stages), all 20 source port transforms, metres and axis order, and the exact remaining 30 IDs. Stage dependencies are not inferred from adjacency: omitted `inputStepIds` and explicit empty arrays remain distinct. Architectural zones do not renumber source workflow stages. No public/private runtime authority follows from a drawing.

## Review and integration

- These families have pinned prompts and catalog candidates, **not supplied approved reference sheets**. The candidate joins, dimension envelopes, natural nonemissive copper, neutral concrete, mint lighting and preserved port frames are the contractual references. Refer to the family review notes for proposed choices and qualification limits.
- Use the family-specific build entry points to regenerate the editable scenes and proofs. From this directory, run `python3 verify_packets.py` after checking out the recorded candidate. A passing receipt establishes provenance, required artifacts and scope, not independent visual acceptance, building performance or installation.
- Work only under this directory. Keep GRAIN, shared runtime, locked references, original masters and delivered catalog unchanged. GRAIN's acceptance is independent. Do not label any variant library-standard or production-ready.
- If any remaining mapping is commissioned, take the IDs for that family from the source record as a disjoint batch. Use a separate branch and draft into `feat/spawn-observatory`, and don't change these packets by implication.

Authoring base: `34a793d0c86a8439881d630681f5a8f15e880fe1`. [Exact parent design handoff](https://github.com/Spawn-Backrooms/spawn/blob/e9e4162a79e9eb440cff4738213ef9506800d153/examples/observatory/qa/reference-rebuild/parallel-family-handoff.md).
