# Observatory F01 · Empty shells

**109 of 111 shells placed in the working assembly** · 111 four-view sets ready · 110 models generated · 109 GLBs saved

Checkpoint at 2026-12-12 09:14 UTC. [11 campus sheets](campuses/) · [All 111 sites and depth measurements](rooms.csv) · [Original formation](../formation-f01/README.md) · [PR #802](https://github.com/Spawn-Backrooms/spawn/pull/802)

[Check out all three folders](BLENDER.md) and open [Observatory-Review.blend](Observatory-Review.blend) for the 109 geometry libraries in this revision. The **Public shell geometry** column identifies the libraries linked into this master.

Blender 4.3.2 reopened the working assembly and checked all 111 registered sites. All 85 earlier replacement transforms are unchanged. The original F01 rooms remain available for rollback. This checkpoint covers architecture only.

## What changed

[All 24 corrected rooms](review/) are now installed. See the [before and after sections](review/sections/) for the 18 interior depth corrections and the entry results for six refitted approaches. Two of the 18 interiors also needed return door corrections. The [previous meshes](review/baseline/) remain available for comparison.

[![One placed shell from each campus](campuses/overview.jpg)](campuses/)

[Browse all 109 placed shells and both blocked sites](campuses/) · [Compare six shells at one scale](installed-shell-geometry.jpg)

All 109 saved GLBs have 4096 × 4096 base color, normal and metallic-roughness maps in the private production workspace. The public libraries are untextured working meshes.

## Campus progress

Each column counts sites at that stage or beyond. Hold counts unresolved generation, export and geometry checks. The input count includes all completed four-view packs, including those already submitted.

| Campus | Sites | Inputs | Submitted | Generated | GLBs | Placed | Bound in Git | Hold |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Native Backrooms | 11 | 11 | 11 | 11 | 11 | 11 | 11 | 0 |
| Film & visual art | 14 | 14 | 14 | 14 | 14 | 14 | 14 | 0 |
| Writing & music | 12 | 12 | 12 | 12 | 12 | 12 | 12 | 0 |
| Research & public life | 9 | 9 | 9 | 9 | 9 | 9 | 9 | 0 |
| Learning & reflection | 10 | 10 | 10 | 10 | 10 | 10 | 10 | 0 |
| Games & worlds | 10 | 10 | 9 | 9 | 9 | 9 | 9 | 1 |
| Food & kitchens | 8 | 8 | 8 | 8 | 7 | 7 | 7 | 1 |
| Travel & places | 9 | 9 | 9 | 9 | 9 | 9 | 9 | 0 |
| Sport & clubs | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 0 |
| Engineering & making | 11 | 11 | 11 | 11 | 11 | 11 | 11 | 0 |
| Commerce & finance | 12 | 12 | 12 | 12 | 12 | 12 | 12 | 0 |
| **Total** | 111 | 111 | 110 | 110 | 109 | 109 | 109 | 2 |

## Original rooms still active

The two remaining sites use the original F01 rooms. Neither operation was resubmitted during repairs.

| Site | Room | Stage | Reason |
|---|---|---|---|
| F01-06-07 | SIDECANON-45 | Generation blocked | Provider content check unavailable. No generation accepted. |
| F01-07-02 | EMBER-51 | Export blocked | Account concurrency limit. No automatic resubmission. |

## Rear supports

**81 of 109 shells have paired extensions.** PRESSBOX-74 combines one extension with an existing seat. Another 26 sit within 100 mm of the rear envelope. **GRAIN-02 needs a foundation design.** The existing structure remains in place.

The [55-site review](supports/) documents the previous support flags. Blender confirmed two paths to the housing for 54 of those rooms. The [full site register](rooms.csv) also includes the 24 newly installed shells. The rear gap measures from a shell to its original site boundary. The bearing length includes the change in elevation. Proximity to the rear envelope alone does not prove contact. These geometry checks do not establish structural capacity.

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
