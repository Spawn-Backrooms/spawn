# Observatory F01 · Empty shells

**85 of 111 shells placed in the working assembly** · 111 four-view sets ready · 110 models generated · 109 GLBs saved

Checkpoint at 2026-12-12 07:14 UTC. [11 campus sheets](campuses/) · [All 111 sites and depth measurements](rooms.csv) · [Original formation](../formation-f01/README.md) · [PR #802](https://github.com/Spawn-Backrooms/spawn/pull/802)

[Check out all three folders](BLENDER.md) and open [Observatory-Review.blend](Observatory-Review.blend) for the 85 geometry libraries in this revision. The **Public shell geometry** column identifies the libraries linked into this master.

Blender 4.3.2 reopened the working assembly and checked all 111 registered sites. Original rooms remain available for rollback. The shell pass covers empty architecture. Entrances, scale, art, equipment and gameplay still need review.

[![One placed shell from each of the 11 campuses](campuses/overview.jpg)](campuses/)

[Browse every campus and its room libraries](campuses/) · [Compare six shells at the same scale](installed-shell-geometry.jpg)

All 109 saved GLBs have 4096 × 4096 base color, normal and metallic-roughness maps in the private production workspace. The public libraries are untextured working meshes.

## Campus progress

Each column counts sites at that stage or beyond. Hold counts unresolved generation, export and geometry checks. The input count includes all completed four-view packs, including those already submitted.

| Campus | Sites | Inputs | Submitted | Generated | GLBs | Placed | Bound in Git | Hold |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Native Backrooms | 11 | 11 | 11 | 11 | 11 | 6 | 6 | 5 |
| Film & visual art | 14 | 14 | 14 | 14 | 14 | 10 | 10 | 4 |
| Writing & music | 12 | 12 | 12 | 12 | 12 | 9 | 9 | 3 |
| Research & public life | 9 | 9 | 9 | 9 | 9 | 5 | 5 | 4 |
| Learning & reflection | 10 | 10 | 10 | 10 | 10 | 9 | 9 | 1 |
| Games & worlds | 10 | 10 | 9 | 9 | 9 | 7 | 7 | 3 |
| Food & kitchens | 8 | 8 | 8 | 8 | 7 | 6 | 6 | 2 |
| Travel & places | 9 | 9 | 9 | 9 | 9 | 7 | 7 | 2 |
| Sport & clubs | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 0 |
| Engineering & making | 11 | 11 | 11 | 11 | 11 | 10 | 10 | 1 |
| Commerce & finance | 12 | 12 | 12 | 12 | 12 | 11 | 11 | 1 |
| **Total** | 111 | 111 | 110 | 110 | 109 | 85 | 85 | 26 |

## Original rooms retained for review

[Open the separate review libraries](review/) to inspect held meshes. Blocked generation and export operations have no local geometry.

| Site | Room | Stage | Reason |
|---|---|---|---|
| F01-01-01 | CATGPT-00 | Held | Door fit would shrink the shell to 1.91 × 1.92 × 1.14 m. Review the footprint and entrance. |
| F01-01-02 | The Backrooms | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-01-03 | INDEX-09 | Held | Manual orientation check. No dominant recessed face. |
| F01-01-04 | CLIPS-00 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-01-09 | RAVEL-12 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-02-01 | RUSHES-03 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-02-02 | SPLICE-01 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-02-06 | RELIEF-04 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-02-08 | SIDECAR-08 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-03-06 | CURFEW-23 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-03-07 | EARWORM-20 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-03-11 | ELSEWHERE-16 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-04-01 | TOPLINE-30 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-04-06 | ODDLIGHT-99 | Held | Door fit would shrink the shell to 1.36 × 0.92 × 0.69 m. Review the footprint and entrance. |
| F01-04-07 | KINLOOM-27 | Held | Manual orientation check. No dominant recessed face. |
| F01-04-09 | DOCKET-28 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-05-09 | NIGHTJAR-48 | Held | Door fit would shrink the shell to 2.02 × 1.86 × 0.89 m. Review the footprint and entrance. |
| F01-06-07 | SIDECANON-45 | Generation blocked | Provider content check unavailable. No generation accepted. |
| F01-06-08 | TOUCHLINE-41 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-06-09 | DRAFTLOT-71 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-07-02 | EMBER-51 | Export blocked | Account concurrency limit. No automatic resubmission. |
| F01-07-03 | COVERS-53 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-08-07 | FLIGHTCASE-63 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-08-08 | CHALKMARK-65 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-10-07 | THUMBPRINT-81 | Held | No room-sized hollow span verified in the Tripo mesh. |
| F01-11-01 | TIEBREAK-97 | Held | Door fit would shrink the shell to 2.12 × 2.04 × 0.99 m. Review the footprint and entrance. |

## Rear supports

Of the 85 placements, 12 have paired extensions and 18 sit within 100 mm of the rear envelope. The remaining **55 need support review**. Filter [rooms.csv](rooms.csv) by *Rear support* for 52 long spans and 3 sites with unconfirmed contacts.

The rear gap measures from the shell to the original site boundary. Bearing length measures from a shoe to the housing, including the change in elevation. Where either measured span exceeded 0.50 m or paired contacts could not be established, the builder left the original supports in place without adding extensions. A placement check alone cannot establish load-bearing contact.

## How to read the depth samples

Width and outer depth include the most distant edges of the housing. Center outer depth is the local section halfway across the facade. The 11 clear measurements run horizontally from front to rear at 5% to 95% of the width. Each records the longest observed free span between opposing floor and ceiling surfaces at that station. A blank indicates an unmeasured or unsupported span. Adjacent samples may be at different levels. They do not establish a route through a doorway.

The preliminary check looks for at least two adjacent spans reaching 35% of their local outer depth. It also compares the mesh footprint with the side and front views. These are screening thresholds. The original portraits do not provide surveyed metric dimensions. The assembly fits each new room uniformly into its existing site, which can reduce clear depth. Review human scale before placing equipment.

The final three columns compare the exterior depth-to-width ratios of the generated views and the mesh. A positive percentage means the mesh is deeper relative to its width. These are silhouette comparisons with the four inputs. They cannot establish the exact depth of the original reference.

## Where to record changes

- [Layout #1268](https://github.com/Spawn-Backrooms/spawn/issues/1268) owns campus placement. Keep the original site IDs and matrices.
- [Installation #1269](https://github.com/Spawn-Backrooms/spawn/issues/1269) tracks shell bindings, clearances and supports. Include the room, site, commit and affected depth samples.
- [Travel #1270](https://github.com/Spawn-Backrooms/spawn/issues/1270) needs a measured sill and a tested round trip before an entrance can count as playable.
- [Art and equipment #1271](https://github.com/Spawn-Backrooms/spawn/issues/1271) tracks room-specific visual exceptions. Keep artifacts separate during the empty-shell pass.
- [Viewer #1272](https://github.com/Spawn-Backrooms/spawn/issues/1272) needs a pinned geometry revision for runtime tests.

This public record omits source photographs, generation inputs, textured assets and service identifiers. Keep private captures out of reviews.
