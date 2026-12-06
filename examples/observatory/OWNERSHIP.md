# Observatory ownership and contribution boundary

This package is a public feature-branch contribution under the repository's existing managed-export process. The owner has authorized implementation here. The proposed long-term home is public-canonical, consumed by native SPAWN at exact reviewed pins; **coordinator acceptance of that ownership transfer is still pending** under [#35](https://github.com/Spawn-Backrooms/spawn/issues/35) and [#827](https://github.com/Spawn-Backrooms/spawn/issues/827). This document records no invented maintainer approval or native adoption.

The controlling published conventions are [ownership and porting](../../docs/porting-contributions.md), the [OSS contribution map](../../docs/oss-contribution-map.md), and [build/release boundaries](../../docs/cloudflare-builds.md). The contribution map includes examples in managed exports. The porting guide describes public-canonical transfers as accepted **or proposed**, and requires public changes to be retained or ported before re-export. Until the coordinator accepts a transfer, the current contribution/retention procedure remains in force.

## Enforced path classification

[ownership/paths.v1.json](ownership/paths.v1.json) classifies all existing files and planned path families. `node scripts/check-ownership.mjs` rejects unclassified package files, ambiguous rules, missing tracked files, symlinks and malformed decision ownership. A new top-level family or document must receive an explicit reviewed classification. Files within an approved family inherit its role; a new unrelated purpose still requires review even if the directory already exists.

| Family | Responsibility and change direction |
| --- | --- |
| `web/`, including `web/contracts/` and `web/adapters/` | Portable presentation runtime and browser-compatible contract. Public PR first; accepted native overlay or exact pin before export. |
| `contracts/` | Reserved portable contract family. The initial contract implementation remains in `web/contracts/`, avoiding an unnecessary second package. |
| `fixtures/` | Redistributable synthetic artifacts and deterministic scenarios; fixture identities do not assert deployed services. |
| `authoring/`, `web/assets/`, `third_party/` | Reproducible authoring inputs, exact delivery bindings, licenses and notices reviewed together. |
| `coverage/`, `design-inputs/`, `production-pack/` | Reviewed public source preservation, source pins, scope accounting and reconciliation. |
| `scripts/`, `qa/`, package metadata | Credential-free checks, local helpers and evidence with exact scope and limitations. |
| `ownership/` and package documentation | Classification, decisions, compatibility and retention evidence. |
| `.github/workflows/observatory.yml` | Reviewed public overlay; carry the exact accepted workflow into native `public-export/overlay/` before re-export. |

The registry names accountable **roles**, not assigned people. Architecture/visual reviewers own asset fidelity; source-service and disclosure owners own authority semantics; economic source owners own units and accounting; native host/release owners own adoption and deployment.

## Consumer surface and compatibility

The initial runnable example remains `@spawn/observatory`, a private package. Public subpath exports identify the supported presentation contract, state reduction, selectors and illustrative adapter. Native consumers must select an immutable public commit and preserve its contract schema version, asset registry/model digests and dependency lockfile. A package version or matching filename alone is insufficient.

Every change to a contract has a versioned compatibility decision, round-trip fixtures and explicit unsupported-version behavior. An additive field must not change the interpretation of an existing field. Breaking schema changes require a new version and an explicit migration adapter; never reinterpret an old snapshot implicitly. Asset changes carry revised manifests, ports, projections and source/derivation evidence. Dependency updates include exact lockfile changes, notices, reproducible audit and compatibility results. Emergency fixes follow the same reviewed pin procedure with a focused regression.

The native adapter boundary is a **presentation projection** over existing identities and source records. Native services remain authoritative for identity, disclosure, grants, original effects, money, source cursors, provider/funding configuration and release. Unsupported fields and capabilities remain explicitly unavailable. Public code does not carry endpoint registrations, credentials, grants, private content or deployment identity. Generated MCP descriptors remain generator-owned.

## Preserve accepted changes through export

The baseline inventory [ownership/baseline.edb8cf2.json](ownership/baseline.edb8cf2.json) is generated from the exact public tree at `edb8cf250ac7003b630d1f606ce3bcce4937f767`. It records all **148** package/workflow files with Git blob identity and executable mode. This inventory is historical evidence, not a rule that freezes every source file forever.

For each newly accepted public revision, create a new inventory from its full immutable commit:

```sh
node examples/observatory/scripts/check-ownership.mjs \
  --inventory-ref FULL_40_CHARACTER_ACCEPTED_COMMIT \
  --write-inventory /tmp/observatory-accepted.json
```

Before an export replaces accepted public work:

1. Record the exact accepted public commit and the corresponding native overlay or public-canonical pin decision. Preserve authorship, DCO sign-offs and third-party notices.
2. In the authorized native repository, use its actual `scripts/public-export.mjs` `--check` and `--audit` in a disposable public checkout. Review each addition, removal, mode and byte change against the exact source and target. Use the existing `retain_target` mechanism for accepted newer public files that must survive. Carry accepted overlay changes into `public-export/overlay/`; carry accepted public-canonical pins into `public-export/manifest.json` once ownership is accepted.
3. Apply only the reviewed audit with `--apply-reviewed`. The next audit must retain exactly the reviewed differences, including modes. Begin a fresh audit before a later export.
4. Run this public comparator against the resulting candidate checkout:

```sh
node examples/observatory/scripts/check-ownership.mjs \
  --retention /tmp/observatory-accepted.json \
  --candidate-root /absolute/path/to/disposable-public-checkout
```

The comparator fails on a missing file, changed bytes, changed executable mode or a symlink replacing any retained path. It is read-only. It does not approve additions elsewhere, execute the private exporter, inspect native configuration or claim that the native manifest was updated. Legitimate intentional changes require a separately reviewed accepted revision and a new inventory; do not regenerate the inventory merely to make a failed export pass.

The retained [local receipt](ownership/retention-check.json) exercises actual baseline bytes in disposable directories and demonstrates loss, rewrite and mode-change rejection. The actual native exporter is absent from this public checkout. Its accepted ownership decision and two-pass export/adoption evidence remain with [#827](https://github.com/Spawn-Backrooms/spawn/issues/827), [#861](https://github.com/Spawn-Backrooms/spawn/issues/861) and [#864](https://github.com/Spawn-Backrooms/spawn/issues/864).

## Contributor workflow

Use an isolated checkout or worktree for each focused issue. Keep source masters, binary parts, manifests, projections, fixtures, notices and validation receipts consistent. Run the documented package checks without native credentials. Include the implementing issue, changed paths, exact tested source, commands actually run, failure cases and remaining limitations in the handoff. Sign every contributed commit with the contributor's legitimate DCO identity; retain original author/sign-off during ports.

Public merge, native adoption and production release are separate receipts. Public CI uses read-only permissions and does not deploy. Full new-feature two-pass export, configured native source consumption and rollback qualification remain integration/release work; they do not prevent useful public fixtures and presentation contracts from being implemented.
