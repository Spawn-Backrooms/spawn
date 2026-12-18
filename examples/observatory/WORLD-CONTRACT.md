# Observatory world contract v1

Implementation for [OBS-D01 / #828](https://github.com/Spawn-Backrooms/spawn/issues/828), with the ownership preparation in [#827](https://github.com/Spawn-Backrooms/spawn/issues/827) and deterministic journey in [#842](https://github.com/Spawn-Backrooms/spawn/issues/842).

The contract is a presentation projection over existing SPAWN identities. It supplies shared records and selectors for an interface; it does not install rooms, publish services, evaluate grants, launch work, sign transactions or settle obligations. Native source adapters and viewer authorization remain [#829–#840](https://github.com/Spawn-Backrooms/spawn/issues/818) work. The public-canonical ownership proposal and native adoption are explicitly pending in [OWNERSHIP.md](OWNERSHIP.md).

## Consumer surface and compatibility

The buildless browser implementation lives inside `web/`, so the standalone server and a static host serve the same modules. The package subpath `@spawn/observatory/contract` exports `web/contracts/index.js` with `types.d.ts`. A consumer in the standalone example can import the relative browser entry point:

```js
import {
  adaptIllustrativeWorld, applySnapshot, applyEvents,
  selectWorld, selectEntity, resolveSelection,
} from './contracts/index.js';

const state = applySnapshot(null, adaptIllustrativeWorld(authoredWorld));
const next = applyEvents(state, orderedEvents);
const view = selectWorld(next);
```

Snapshot version: `spawn-observatory.world/v1`. Event version: `spawn-observatory.event/v1`. Unknown versions reject with `WORLD_SCHEMA`; there is no best-effort field guessing. Future incompatible changes require a new explicit adapter/migration and conformance fixture. The existing `world.json` version 1 remains readable through its deliberately narrow illustrative adapter.

`world-snapshot.schema.json` and `world-event.schema.json` use JSON Schema draft 2020-12 and local URN references. They describe the closed structural records. Runtime validation additionally enforces identity joins, source cohorts, graph completeness, amounts, chronology and cross-record revisions. Resolving the schemas does not require a network request. `payload` is source-owned JSON detail: its domain meaning belongs to its source schema, not a generic authority interpreter in the renderer.

## Identity and source ownership

Every reference is `{ source_id, kind, id }`. IDs are opaque; names are mutable labels. Normalized keys serialize the complete tuple instead of concatenating delimiters. The snapshot provides one visibility scope `{ id, revision }`; selection is bound to that exact scope. Source IDs and scope revisions must be selected by the host adapter, not inferred from a name, wallet, location or asset hash.

| Field or record | Authoritative owner / input | Permitted evidence and unavailable behavior |
| --- | --- | --- |
| `snapshot_id`, `as_of`, `visibility_scope_ref`, `source_revisions`, cursors and completeness | The projection publisher; future viewer-scoped gateway #829 and observation feed #831 | Current illustrative and fixture adapters declare their own bounded cohorts. They cannot claim a complete installed-world census. Unknown sources retain availability `unknown`, not an empty-world assertion. |
| `visual_asset_id`, node bindings, model bounds and port transforms | Authored asset manifest, preservation receipt and #843 asset pipeline | Original authored geometry is illustrative. The four assets are not installed-room IDs. |
| `blueprint_id`, workflow definitions and ordered stages | Published blueprint atlas and source definition hashes; #830 | A definition is distinct from an installed room and from any instance's execution state. |
| `room_id`, project, installation and owner links | Existing room/workspace and installation source owners; `protocol/spawn-backend/src/room-contracts.ts`, identity/stewardship #48 | No inferred installation, owner independence, wallet control or grant. Fixture IDs remain synthetic. |
| `service_id`, `service_revision`, service/room binding | Existing service registry and service-card owner; `protocol/spawn-backend/src/external-work/bull-services.ts` | Service selection preserves origin room, work order, installed room, service ID and revision. Withdrawal does not erase historical work or manufacture a replacement identity. |
| Campus, district, family, variant, template and shared-facility references | Reviewed source exports and mappings under #826/#830/#844 | Separate kinds and typed links. Missing authoritative memberships remain gaps; the adapter does not populate them from similar labels. |
| Workflow, stage, job and participant facts | Retained workspace/job/conversation records and #832 | Contributor, handling, output, review and acceptance are distinct. Stage order is source-defined and can have three, four or five entries. |
| Artifacts, reviews and revisions | Existing artifact/commissioning sources; `protocol/spawn-backend/src/commissioning/contracts.ts` | A source record and exact artifact revision/digest identify the reviewed object. Fixture-specific constraints are checked by the creative harness. |
| Method releases and lineage | Knowledge/release owner and #837/#859 | A reference or fork does not inherit source access or live authority. Rights can be unavailable or unknown. |
| Amounts, accounts, obligations and economic movements | Existing commercial/accounting owners and #834/#835/#857 | Exact integer strings, explicit units/scale, declared ledger and finality. The contract never computes a spendable balance or infers settlement from acceptance. |
| Provenance/evidence and verification | The source adapter and its retained record references; #840 | Structural validation is not independent authentication of a live source. A synthetic input remains synthetic even when its fixture checks are independently verified. |
| Availability, redaction and visibility | Current source disclosure/authorization owner; #829 | Redacted entities retain no label, identity fields, links, source payload or record references. Redacted edges are omitted. Host filtering must happen before this client receives a snapshot. |
| Lifecycle and connectivity | Applicable domain source | Independent of ownership, visibility, freshness and action authority. Unknown remains unknown. |
| `action_authority`, capabilities | Existing native action owner and #838/#856 | Descriptors are not grants. This implementation mounts no action callback, credential or native effect endpoint. Synthetic `review_handoff` cannot be advertised as available. |
| Camera, animation time, layer choices and selection | Local transient interface | Kept outside normalized domain state. They cannot modify any source lifecycle, amount, owner or authority. |

The seven nullable identity fields are always explicit: `visual_asset_id`, `blueprint_id`, `room_id`, `project_ref`, `installation_ref`, `service_id`, `service_revision`. Known related identities require matching typed links. Architectural mappings use separate `asset_bindings`, allowing multiple representations of one room and multiple installations of one blueprint. An unavailable asset mapping has a null subject and role.

## Independent evidence axes

Each entity and relationship retains evidence class, verification, availability, freshness and completeness separately. Entities also retain independent ownership, visibility, lifecycle, connectivity and action-authority axes. A record can therefore be independently verified, stale and redacted at the same time. A display cannot flatten that combination into a single green status.

Source cohorts are `illustrative`, `synthetic` or `source_observed`; a source-observed record may also declare derived evidence. Snapshot mode is computed from its declared source cohorts: `illustrative`, `fixture`, `observed` or `mixed`. The validator rejects a mismatched mode. `source_observed` describes a source assertion, not a grant or an automatic verification result.

Semantic links and relationships cannot attach a source-observed claim to synthetic participants. Mixed snapshots can hold separate cohorts. An explicitly reviewed asset binding can attach an illustrative architectural asset to a subject in the binding owner's cohort; that exception does not apply to work, ownership or economic relationships.

The store retains a hash-keyed source-cohort history across scope changes. Removing and later reintroducing a source does not allow that source to relabel synthetic facts as observed. Those hashes encode the JSON identity string, preserving distinct opaque Unicode identities. A trusted host still has to establish which real source IDs and evidence levels an adapter may publish.

## Directed relationships

| Discriminator | Typed endpoints | Required semantic detail |
| --- | --- | --- |
| `capability_offer` | Room/installation → service | Availability/withdrawal and exact service revision |
| `permitted_contact` | Room, participant, installation or service → compatible participant endpoint | Declared message class and known/unknown/not-applicable authority interval |
| `observed_exchange` | Room, participant, installation, service, job or artifact → compatible exchange endpoint | State, message class, separately tagged authority interval and exact execution original |
| `work_dependency` | Room, job, workflow, stage or artifact → dependency endpoint | Dependency kind and state; illustrative authored assets are allowed only for proposed routes |
| `method_lineage` | Method release or artifact → release, artifact or room | Release/fork/derivation relation and rights availability; no fabricated execution original or grant |
| `economic_movement` | Account, obligation, room or job → economic endpoint | Tagged exact amount, ledger and finality; illustrative asset attachments remain proposed with unknown amounts |

Each relationship retains direction, source records, scope through its snapshot, evidence axes, and optional attachment roles. `IN`, `OUT`, `ECON` and `GOV` select authored interfaces; they are never authority scopes. Economic `value` is a canonical nonnegative base-10 integer string of at most 78 digits, with unit and scale 0–18. Unknown and not-applicable values are explicit tagged cases, not numeric zero.

## Atomic snapshots, events and recovery

`applySnapshot(previous, snapshot)` validates and copies the entire candidate before exposing its records and source cursors. Within a scope, an unchanged source watermark requires unchanged source content. An advancing source cursor requires a new source revision and cursor token. Existing entity, edge and asset-binding revisions cannot silently change their content. All retained sources must remain explicit until a scope replacement.

`applyEvents(state, events)` applies an ordered batch to an isolated candidate. Each event has a canonical event ID, source ID, expected and next source revision, exact base snapshot ID, scope, sequence, cursor, occurred time, recorded time and atomic record changes. A change binds the expected record revision; an event changes a particular reference at most once. Every event boundary must form a valid graph, so a later event cannot hide an invalid intermediate amount or missing relationship endpoint. The returned state is published only after the entire batch succeeds.

The state retains at most 2,048 compact SHA-256 duplicate/conflict fingerprints. It retains neither event payload text nor raw event IDs in that history. A matching redelivery is idempotent; changed bytes under the same event identity reject. A retry older than the retained window rejects by source order and requires a current source snapshot; this is not a durable event database. SHA-256 here detects conflicting presentation records and pins source content. It does not sign or authenticate the source.

A scope replacement removes the prior entities, relationships, mappings, source payloads, selection eligibility and duplicate history. A delayed event or snapshot cannot revive a previously revoked scope in that store. Redaction also removes previous payloads from current state and fingerprints. External files already exported by a user are outside this in-memory mechanism. The future gateway/cache policy remains #829 work.

`replay(snapshot, events, count)` creates an isolated state at a cursor. It cannot rewind the active store's cursors. Restarting from a serialized snapshot preserves mode, references and cursors; duplicate history is deliberately not serialized into snapshot exports. Current-source events can continue from that snapshot, while old events are rejected rather than producing new effects.

## Shared interface boundary

`web/app.js` adapts and atomically installs the preserved manifest before deriving its compatibility view. DOM inspection, the Three.js scene and Canvas2D diagram receive that same view. Selection resolves through the normalized record reference. Neither renderer contains an independent domain lifecycle or balance store.

The illustrative adapter checks the canonical manifest digest before attributing the original source pin. Geometry, node bindings and all sixteen port transforms round-trip unchanged. The diagram joins exact building IDs and directed route endpoints against the shared view, then verifies its canonical projection digest. Its baked architectural image is appropriate only for this complete public authored assembly; it is not a mechanism for redacting private geometry. A different scoped world must supply its own permitted rendering projection under the future gateway/renderer work.

`selectWorld` retains fixture mode and evidence axes for spatial, semantic, inspector and export consumers. The five-place creative journey is mounted at `web/journey.html` through [fixtures/creative-work-v1](fixtures/creative-work-v1/README.md), with exact artifact revisions and the same checkpoint projection across its scene, diagram and inspection panels. The original four-master viewer remains a separate route.

The full public blueprint explorer at `web/atlas.html` uses a bounded catalogue projection in `web/atlas/projection.js`. It preserves the atlas's 100 definitions, eight exact native target references and 101 **declared request definitions**, then joins the independently pinned public catalog's districts, topics, proposed roles and ordered actions. These declarations do not become `observed_exchange` records or installed `room` entities. The existing world/event schema remains unchanged; future observed native records must enter through their proper source and disclosure contracts.

## Verification and limits

```sh
npm run check:contract
npm run check:fixture
npm run check:ownership
node --test scripts/check-world-contract.test.mjs
node scripts/check-creative-fixture.mjs --scenario success --cursor 9
```

Regression coverage includes shared blueprints under two owners; renaming; service withdrawal; unknown sources; multiple representations; exact large amounts; invalid source/record revisions; atomic failures; replay/selection equivalence; redaction; stale-scope rejection; duplicate conflicts; mixed-cohort claims; opaque/prototype/Unicode identities; forged source pins; redirected diagram edges; and portable digest comparisons against Node and Web Crypto. The creative harness independently checks actual artifact bytes and workflow outcomes. The ownership guard rejects unclassified additions.

The structural input limits are 16 MiB serialized JSON, depth 24, 256 sources, 20,000 entities, 40,000 relationships/bindings and 20,000 changes per event. The store bounds retained cohort identities at 4,096 and revoked scopes at 1,024, rejecting further growth. These are validation ceilings, not rendering or performance claims. Live feed batching/backpressure, general media-preview safety, real-device performance, native source adoption and actual controlled actions remain separately tracked.

Read-only CI runs the conformance and fixture checks without provider credentials. `qa/world-schema-validation.json` records independent structural-schema and TypeScript checks; `qa/world-contract-validation.json` records the integrated adapter boundary. None of these receipts turns a fixture into a deployed service.
