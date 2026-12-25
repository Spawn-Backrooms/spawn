# Shell repair review

This review covers 24 repaired rooms. Eighteen gained measurable interior depth. Six received a clear approach from their registered sill into a standing bay. Two of the eighteen also received entrance work on a side wall.

Open the earlier room and its updated counterpart in Blender to inspect a change at full scale. The baseline register identifies the original issue for each room. [Earlier meshes and register](baseline/candidates.json) · [Updated meshes](../proxies/)

## Interior depth

The plans cut both meshes horizontally at the same height and scale. The front of each room is at the bottom. Gray marks the space inside solid material. Green spans mark clear space bounded by two physical surfaces, such as the inside of a pane and the interior face of a rear wall.

Across 18 rooms, the median clear depth rose from 0% to between 66% and 89% of the original front-to-back dimension. The measurements pair 5,827 rays across three heights within the opening. One additional ray on the earlier ELSEWHERE-16 mesh had an unmatched crossing and was excluded. A separate Blender triangle check repeated 910 rays.

![Before and after, CHALKMARK through DRAFTLOT](sections/overview-01.png)

![Before and after, EARWORM through RUSHES](sections/overview-02.png)

![Before and after, SIDECAR through The Backrooms](sections/overview-03.png)

Each detailed sheet shows the section at the middle of the opening. The CSV lists each room, its viewing direction, sample count and relative depth. [Measurements](sections/interior-depth.csv) · [Individual sheets](sections/)

## Six entrance repairs

Each revised entrance opens from its registered sill into a fitted bay. The entrance dimensions and the path along its centerline are in metres. The final column measures the longest supported interior span on a separate depth survey.

| Updated room | Earlier fit issue | Clear opening, W × H (m) | Sill-to-bay path (m) | Depth lanes of 11 | Longest supported span (m) |
| --- | --- | ---: | ---: | ---: | ---: |
| [CATGPT-00](../proxies/CATGPT-00.blend) | Door fit reduced shell height to 1.14 m | 0.95 × 2.09 | 2.12 | 11 | 6.04 |
| [INDEX-09](../proxies/INDEX-09.blend) | Ambiguous entrance orientation | 0.93 × 2.04 | 1.75 | 10 | 3.97 |
| [KINLOOM-27](../proxies/KINLOOM-27.blend) | Ambiguous entrance orientation | 0.93 × 2.05 | 2.14 | 3 | 1.93 |
| [NIGHTJAR-48](../proxies/NIGHTJAR-48.blend) | Door fit reduced shell height to 0.89 m | 0.93 × 2.04 | 2.74 | 4 | 4.74 |
| [ODDLIGHT-99](../proxies/ODDLIGHT-99.blend) | Door fit reduced shell height to 0.69 m | 0.93 × 2.05 | 1.88 | 8 | 3.66 |
| [TIEBREAK-97](../proxies/TIEBREAK-97.blend) | Door fit reduced shell height to 0.99 m | 0.93 × 2.04 | 2.02 | 9 | 6.57 |

In each room, 391 forward approach samples cleared the shell. All 1,297 standing samples found a floor and overhead enclosure, with zero obstructions at body height. These measurements cover the local approach and bay. [Detailed entrance measurements](sections/entrances.csv)

## Two return doors

Both entrances sit on angled side walls with a framed jamb and a transom. Mint lighting is present in the textured working files only. The separate door leaf is closed in the saved file. With that leaf omitted, all 30 probes across each opening cleared the surrounding geometry.

| Updated room | Return, viewed from front | Clear opening, W × H (m) | Inspection note |
| --- | --- | ---: | --- |
| [COVERS-53](../proxies/COVERS-53.blend) | Left | 0.895 × 2.01 | The former rear opening is closed with a fitted service panel. |
| [TOPLINE-30](../proxies/TOPLINE-30.blend) | Right | 0.815 × 2.15 | The entrance is on the angled east return beside the broad glazing. |

The individual plans show each doorway in relation to its chamber. [COVERS-53](sections/COVERS-53.png) · [TOPLINE-30](sections/TOPLINE-30.png) · [Return-door measurements](sections/return-doors.csv)
