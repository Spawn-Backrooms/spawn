# GRAIN R6 visual inspection

## Finding and review boundary

The revised additions make the two distant hubs more distinct in the fixed World
and Room views: the left has unequal vertical service housings; the right has
broad, low canopy planes. The mint fixture surfaces and local work-endpoint
fittings are carried into the same candidate. This is a bounded improvement to
the GRAIN comparison, not owner acceptance of GRAIN as the catalog or family
standard. Production approval and installation remain false.

All four final CPU proofs have been inspected against the pinned baseline.
Actual-browser inspection is still pending and must be recorded below before
publication. A successful geometry or rendering check does not replace that
separate image inspection.

## Source and exact images

The candidate starts from Observatory source
`cf9d22ba28093ef4081d74fa7e280e0752dd3ab3` and the separate art-pass-06 review
packet. The [shared silhouette recipe](../../../source/reference-r3/art-silhouettes-r6.json)
used for these images has SHA-256
`d1876e57899791c092907be3e86e0e6803b3071e0991a31cd0c1a60e176e6e72`.
The existing instance transforms, four camera definitions, source stone,
original masters, and approved image bytes are preserved. “Further apart” is
implemented as stronger architectural contrast, without displacing the hubs or
their route sockets.

The two approved images were inspected directly. Their actual SHA-256 values
remain:

- Approved World: `b0f434b8804c4967f6d27c76ac888911f00e4cbe42cfbd4d03c451b4480ec78b`.
- Approved Room: `c0d0ed0a2322126fa99104f33989c542c5d4ba945687f7c781694d12bb766c79`.

The final CPU proofs use Blender 4.3.2, Cycles CPU, 1920 × 1080, AgX Medium
High Contrast and disabled denoising. All four inspected images match the exact
SHA-256 in their render receipts.

| View | Samples | Actual JPEG SHA-256 |
| --- | ---: | --- |
| World | 64 | `4be74c6b6ec0cb4aa791258ba0f8d0a86359454fc9ee2eae4db7daf35da14182` |
| Room | 64 | `6008c4abed42692b0c6df2d570212a9f4b5385086c82c24d84122e4090134ea4` |
| Interior | 256 | `855546255b6e5f94c47d2f4f5217973b1f264e26992d39002a9faa1d11c13be9` |
| Neutral | 64 | `490eb741be602181af48a923abc9f70ea3a11f476eaeb28ad6021148df91dea4` |

The baseline CPU proofs were also read directly from `cf9d22ba`, rather than
inferred from the approved artwork. Their World and Room image hashes are
`5a6b5e9cf2c54469ba30040375358d907fc69393902b08f3f042d8fe837561ad`
and `e86613772284824e6657fe061b1bc30fa2b752e6ae12a0dff47c5be87bc1f58f`.
Their Interior and Neutral hashes are
`1a55dfeef7e84ef38343c1252397d4ca8728e4d06e74c243b2a6767bdf342e0e`
and `343be9be891a525dff0dea9b8abcc8815743b1ded45cc585e233682848cb081e`.

## Fixed-view observations

### World

The two new left service bodies are visibly wider than antenna lines. Their
unequal capped heights make a vertical profile around the preserved pyramid;
the outboard body's carriers visibly return to the existing stack. Both tops
remain inside the frame with clear space above them. The right hub's shallow
front eave and longer outer canopy create a contrasting horizontal profile
without hiding the original pyramid and dome crowns.

The central open corridor, underlying room placements and long route layout
remain readable. Mint indicators replace the earlier warm fixture surfaces
within the authored candidate assets, while occupied interiors retain warm
illumination. Endpoint sleeves add local termination detail without introducing
larger blooms. At this distance many fittings remain only a few pixels wide;
this view does not establish detailed fabrication readability.

### Room

The fixed Room camera also distinguishes the upright left housings from the
low right planes. All new crowns remain within the frame. The right extensions
read as shallow supported shelters, rather than a second row of tall risers.
The additions stay in the distant cluster and introduce no observed obstruction
in the foreground GRAIN opening or the central sightline.

The near upper-left fixture now reads green, with its warm shelving still
visible behind the glazing. The near GRAIN endpoint shows a local sleeve at
the route origin; work links keep their prior paths. Copper bundles remain
separate curved connections. A bright small rectangular patch in the left hub
also exists in the pinned baseline CPU Room proof; it is not introduced by the
new silhouette recipe.

### Interior

The two ceiling diffusers read mint instead of the pinned baseline's warm white.
Their frames remain defined, and the surrounding ceiling and wall retain warm,
neutral-brown illumination rather than a broad green wash. Desks, monitors,
shelving, labeled cases, columns and the central aisle retain their composition;
no roof addition or endpoint fitting enters this view. There is no new large
virtual-emitter image or geometry obstruction.

The ambient appearance is slightly dimmer than the baseline, consistent with
the bounded practical-light reduction. The chair, lower shelving and far
corners remain dark, and visible grain persists at the unchanged 256 samples.
The fixture color is legible, but this CPU image alone does not qualify the
browser's displayed mint or imply a uniformly bright workspace.

### Neutral

The oblique GRAIN view retains the existing stone texture, roof outline, side
partition, openings, and readable central desk/monitor arrangement. No distant
roof addition intrudes into the room. The work endpoint now has a visible dark
connector sleeve and a narrow mint status band at the existing port; the two
departing work routes retain their positions. Copper bundles remain separate,
nonemissive curves below the room.

The neighboring service-stack indicators have changed from warm points to
mint, while the GRAIN interior retains warm desk illumination. Stone remains
visually neutral. The small glazed side room and several shadowed details still
lose definition in the noisy CPU proof. This is a continuing readability limit,
not evidence that the new fittings or fixtures require a change to stone or
camera.

## Diagnostic trials and remedies

The first 960 px, eight-sample CPU World diagnostic was rejected as a final
silhouette treatment. Although its geometry was valid, the narrow service
risers read as antenna strokes, and the right canopy edges were too slight at
the actual fixed distance. The new left tops also sat close to the frame edge.
The original recipe hash was
`50f29ec16d480cb31411a6cc4d47d77350b6239ca66da03fe383a809dad07921`.

The selected revision broadens the left casings to 1.15–1.8 m, retains their
unequal heights, and lowers their tops. It thickens the right canopy sections
to 0.4/0.55 m and strengthens the edge beams and fascia. The casings use the
existing nonemissive metal palette. No stone, camera, source placement or
acceptance threshold was changed to obtain this result. The second diagnostic
showed substantial casings and legible horizontal planes; the full-resolution
World and Room images preserve that distinction.

The original art-pass-06 implementation used whole-root bounding-box tops for
its additive caps. The root bounds include antennas and other equipment; some
selected roofs also sit below preserved master crowns. The integrated recipe
instead uses explicit authored support coordinates. The outboard left riser
clears the preserved pyramid, and the low right eave remains below its master
crowns. A support audit also found and corrected a 0.06 m rain-cap gap before
the first diagnostic recipe was frozen.

For the selected recipe, 37 boxes add 444 triangles. A separate conservative
audit finds no overlap in 518 box-versus-preserved-master world-bound pairs,
nine declared source-support contacts, and a continuous contact graph from
every new box to a support. This is an audit of master bounds and declared
authoring support planes, not a full-scene collision, triangle-clearance or
structural-load qualification. Mathematical fixed-camera projection places
the two left crowns 21.100 and 22.012 pixels below the World frame's top at
1280 × 720; actual image inspection remains the relevant appearance check.

## Remaining fidelity findings

The exact approved artwork still has richer fine service architecture, more
irregular solid/void relationships, stronger reflected-light and atmospheric
depth, and more developed connection treatment. The candidate still repeats
slab/window rhythms across the broader kit. The requested silhouette contrast
improves the selected distant hubs without resolving the entire library's
family diversity.

The CPU proofs retain visible grain in dark glazed interiors and very small
details at the unchanged sample settings. The large straight work links still
have a diagrammatic quality at this scale. CPU AgX and the browser's untone-
mapped mint presentation must be inspected separately; sharing the same source
color or geometry does not imply equal displayed pixels or equal light spill.

## Actual-browser inspection

Pending the source-bound four-view browser captures. This document does not yet
claim browser qualification, hosted verification, physical-device performance,
owner visual acceptance, or readiness to apply this treatment across the
catalog.
