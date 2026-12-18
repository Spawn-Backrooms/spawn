# Observatory furnishings · F04

F04 accounts for **540 of 668 furnishing observations** across 111 rooms. The private assembly retains 144 placements and adds 43 room assemblies covering 142 more observations. Another 6 were verified in existing geometry.

All 141 equipment entries have a recorded outcome. 136 use new placements and 5 were already present. The 128 open records cover 97 supporting details and 31 items awaiting source evidence.

The [room register](FURNISHING-COVERAGE.csv) shows current totals and viewer routes. The [equipment register](FURNISHING-EQUIPMENT.csv) tracks the 141 equipment entries in 45 rooms at the start of F04. Each counts once, even when a retained part and an addition both contribute. These counts describe physical representation. Visual approval, interaction and walkability require separate review.

- DRUMHOUR-55 adds four machines, the cart and the chair around the retained mechanism. The dated plates use modeled engravings.
- WAYBILL-39 retains the projector and gearbox. The workbench, instruments and seating fit around them.
- BLINDSTAIR-42 already contains a curved guard and stair flight. NIGHTJAR-48 retains its reader and recessed entrance. Sightline shielding and the concealed functions remain unverified.
- SPLICE-01 keeps the cassettes and adds the selection reader only in the optional study.

## Open work

The [remaining work list](FURNISHING-OPEN.csv) covers 85 rooms. Filter by campus and room, then open the corresponding route in the private viewer. Check the existing shell and equipment before adding anything. For a supporting detail, review the item’s scale, attachment and visibility against the room portrait. For a source evidence hold, resolve the missing or ambiguous evidence before modeling. Keep all registered shells and previous placements unchanged. Exclude people and source photographs from equipment.

Run `python3 scripts/check-furnishings.py` from `examples/observatory` to reconcile the three public registers with the room registry. This check covers counts, room identity, campus, viewing mode and duplicate rows. The private package separately checks file integrity.

## Review F04

Extract the private F01 base, F03 interiors and F04 equipment archives as siblings. From their parent directory, run the following commands with Node.js 24.

```sh
node F04-Equipment/serve.mjs --verify-only
node F04-Equipment/serve.mjs
```

Open the [local studio](http://127.0.0.1:3000/) and try [DRUMHOUR](http://127.0.0.1:3000/#room/DRUMHOUR-55) or the [SPLICE study](http://127.0.0.1:3000/#study/SPLICE-01). Use **Return to original** to compare SPLICE with its registered shell. The public checkout contains the registers and viewer code. Private artwork, models and inventory remain separate.

The SHA-256 digest of `SPAWN-F04-Equipment.zip` is `e0ff1c44ac51727ac9115e616c583cf55d7b96f32f173aedbb475c539c405919`. The package checks 376 viewer files across the three folders and 61 documents. For a local Blender rebuild, follow the private package’s `START-HERE.txt`.

## Verification in Blender and Chromium

The linked master reopened in Blender 4.3.2 with all 113 libraries resolved. Both scenes preserve 111 sites. The counts below include earlier equipment.

| Scene | Furnished rooms | Placements | New assemblies |
| --- | ---: | ---: | ---: |
| Registered world | 92 | 160 | 42 |
| Interior studies, including registered rooms | 110 | 187 | 43 |

The private comparison gallery contains 43 before-and-after pairs. Each WebGL 2 capture uses the same 1.5× camera for both frames and hides only the new assembly for the earlier view. Forty-two rooms show a change from the default angle. In KINLOOM-27 the panel is hidden there, so the gallery shows the entrance from 38° to the side. SPLICE-01 uses its optional study. The comparisons confirm that each new assembly is visible from the recorded angle. Check individual details and finish against the approved portraits separately.

<details>
<summary>F03 historical checkpoint and earlier reports</summary>

## Observatory furnishings · F03

December 12, 2026

The [111-room register](FURNISHING-COVERAGE.csv) tracks current progress. The table below records F03 at handoff. A covered observation links a named physical object or assembly to a placed model. It may still need surface work, small parts or art review.

| Mode | Rooms | Furniture placements | Observations linked |
| --- | ---: | ---: | ---: |
| Registered shell with equipment | 92 | 118 | 305 |
| Optional interior study | 18 | 26 | 87 |
| Preserved shell without added equipment | 1 | 0 | 0 |
| All sites | 111 | 144 | 392 |

F03 adds 67 room-specific assemblies from the native Blender files. Their placement records cover 320 additional observations. The original 77 placements remain in place. The 12 newly recovered interiors bring the optional set to 18. The 111 registered shell files and site transforms remain unchanged.

The one exception is **NIGHTJAR-48**. Its reader already projects about 32 mm from the right jamb. The intake reference ends before the loose leads reach a receiver. Keep the original reader and service housings, and leave its five concealed functions on hold.

## Open a room

Extract the F01 base and F03 update as siblings. From the parent folder run `node F03-Interiors/serve.mjs` with Node.js 24, then open `http://127.0.0.1:3000/`. This update includes F02. The public checkout provides code and tracking data. Asset files stay within private distribution.

- Inspect `/#room/GRAIN-02` for the optical workbench and drawer pedestals.
- Inspect `/#room/DICEWELL-38` for the table, seating, lore kiosks and referee dais.
- Inspect `/#room/PRESSBOX-74` for separately supported work on two original levels.
- Compare `/#study/CLIPS-00` with `/#room/CLIPS-00` using **Return to original**.

## Verification

Both scenes in the linked Cloud Blender master reopened in Blender 4.3.2 with all 111 sites. **Registered world** has 118 furnishings across 92 rooms. **Interior studies** includes all 144 furnishings across 110 rooms. Their placement matrices match the browser manifests within 0.000004 per component. Keep the master in the existing delivery folder so its libraries resolve. The private cumulative update includes a portable build script for separate machines.

The 67 F03 assemblies passed same-camera visible and hidden comparisons in Chromium WebGL 2 at fit and 1.5× zoom. Restoring the original framing produced zero differing pixels at the comparison threshold of eight values per channel. The browser loaded 55 sets against original shells and 12 against optional studies. These checks establish visibility at room level. They do not certify every object, texture or access route.

## Next review

The private workbook tracks 276 unbound records, including 31 evidence holds. A record can describe a detail, a machine or an architectural service. These counts are separate from the earlier 50 high-priority production slots. Start with the fittings and displays that are visible from the inspection camera. Where the earlier Blender collection included a human figure or a source photograph, the new registration retains the physical housing and leaves the insert unprinted. Keep artwork, final finish, interactions and walking clearance as separate reviews.

<details>
<summary>F02 historical report and 50-item production register</summary>

### F02

December 12, 2026

The private viewer has placements in **37 of 111 original rooms**. Six more rooms have **optional interior studies**. These modes cover **43 distinct rooms** and all **50 planned H and S items**. The PARCEL trial is tracked separately. All 111 registered shell files and their world placements are preserved.

| Mode | Rooms | H and S items | Prop placements |
| --- | ---: | ---: | ---: |
| Original rooms | 37 | 42 | 63 |
| Optional studies | 6 | 8 | 14 |
| Combined | 43 | 50 | 77 |

The counts describe a first placement pass. A placement may contain several objects, and a source observation may cover several parts. The private inventory links 72 of 668 observations to placements. The remaining 596 still need review or placement. Some have earlier native models. Across the inventory, 31 records have an evidence hold. Another 68 rooms have no dedicated placement in either viewer mode.

### Review the nine F02 changes

The private F02 update reads the [F01 studio](CONSTELLATION.md#optional-studio-props) alongside the new files. Extract both packages side by side and run `node F02-Interiors/serve.mjs` from their parent directory. Open `http://127.0.0.1:3000/`. The public source tree carries viewer code and status only. The package owner distributes private assets separately.

Start with `/#room/SCENESHOP-44`, `/#room/CUTDECK-46` and `/#room/DAYBREAK-58`. All three use the registered room. In the six rooms below, the registered front obscures the work area. Select **View interior study** from the room panel or use a link such as `/#study/SPLICE-01`. **Return to original** restores the registered view. Each study uses an archived room-specific interior at the same world transform. Keep the study separate until its facade and contents have been reviewed against the approved image.

| Study | Inspect |
| --- | --- |
| EARWORM-20 | Listening desk, cassette dock, empty chair and thirteen waveform plates |
| FLIGHTCASE-63 | Clearance between the case, 27 tag positions and the oversize cradle |
| RELIEF-04 | Contour table, loose inserts, guided clamp and rolls. Map graphics are illustrative. |
| SPLICE-01 | Work lamp, drawer rack, film strip and paired monitors |
| THUMBPRINT-81 | Overhead camera axis, sample plate, tray, monitor and archive |
| TOUCHLINE-41 | Jersey rack, board, scales, ledger and rear passage |

### F02 verification and handoff

The F01 pass checked 35 rooms with 60 placements. F02 checked the nine changed rooms in Chromium WebGL 2 at default framing and 1.5× zoom. Hiding the furnishing layer changed visible pixels in each. Returning from all six studies restored the original views within the image comparison tolerance. These checks establish visibility. Final component fidelity and interaction still require review.

The F02 Blender file reopened with nine room collections, 18 prop placements including the existing SCENESHOP portal, and packed textures. Each placement matrix matched its viewer counterpart within 0.000002 per component. The full viewer uses the original constellation layout.

Keep all fittings local to their measured rooms. Leave uncertain marks blank, keep moving parts independently editable and check the front-to-back fit against the actual shell. Review the VARIANT loupe, SIGHTLINE optics and PINCH microphone at close range. Start the next pass from unbound observations with source evidence and reusable native collections.

### F02 item register

Each row describes the primary item or station. Additional props and repeated instances do not create extra slots.

| Slot | Room | Station | State | Source or next step |
| --- | --- | --- | --- | --- |
| G01 | PARCEL-90 | Three trial parcels | Installed | Shared tray display |
| H01 | SHELFTEST-93 | Garment revision frame | Installed | Generated |
| H02 | CURBSIDE-88 | Condition turntable cradle | Installed | Generated |
| H03 | WAYBILL-39 | Cinema projector and gated alcove | Installed | Generated |
| H04 | CHIMERA-00 | Habitat core cassettes | Installed | Generated |
| H05 | SCENESHOP-44 | Place-and-conflict portal inserts | Installed | Generated |
| H06 | RELIEF-04 | Editable contour strata | Interior study | Fitted contour layers and support legs |
| H07 | FLYPOST-22 | Venue relief plate | Installed | Generated |
| H08 | DRUMHOUR-55 | Inspectable roaster cutaway | Installed | Local or reused |
| H09 | CATGPT-00 | Motif tile press | Installed | Generated |
| H10 | DERMIS-05 | Perspective proof gimbal | Installed | Generated |
| H11 | NEEDLEDROP-18 | Dual chain sampler | Installed | Generated |
| H12 | PARCEL-90 | Constraint carousel | Installed | Generated |
| H13 | INDEX-09 | Ambiguity range drum | Installed | Generated |
| H14 | MOTH-07 | Chosen-family alignment jig | Installed | Generated |
| H15 | GUTTER-07 | Blind order hood | Installed | Generated |
| H16 | HALFROLL-11 | Contact-strip scanner | Installed | Generated |
| H17 | BEND-19 | Learner archive latch | Installed | Generated |
| H18 | EARWORM-20 | Evidence pointer lens | Interior study | Adjustable lens above the listening desk |
| H19 | HOTMIC-15 | Timing flag spool | Installed | Local or reused |
| H20 | FIELDNOTE-26 | Snapshot drum | Installed | Generated |
| H21 | NIGHTWIRE-32 | Dual time register | Installed | Generated |
| H22 | CONTRARY-33 | Objection yoke | Installed | Local or reused |
| H23 | CUTDECK-46 | Public template stamp | Installed | Transverse spindle and downward shoe. The hidden die face is blank. |
| H24 | COINOP-40 | One-button player cabinet | Installed | Generated |
| H25 | WAYBILL-39 | Branch replay gearbox | Installed | Local or reused |
| H26 | DAYBREAK-58 | Deviation/reject diverter | Installed | Two copper guides, pivot and wheeled bin |
| H27 | LASTEGG-57 | Diet confirmation lock | Installed | Local or reused |
| H28 | PINCH-52 | Gesture cue resonator | Installed | Generated |
| H29 | FLIGHTCASE-63 | Case dimension cage | Interior study | Touring case and inspection cage |
| H30 | SIGHTLINE-73 | Seated-eye datum rig | Installed | Local or reused |
| H31 | BREADBOARD-78 | Instrument-setting tower | Installed | Generated |
| H32 | DYELOT-92 | Pack-rounding wheel | Installed | Local or reused |
| H33 | RIGBAY-91 | Owner benchmark block | Installed | Local or reused |
| H34 | BACKLABEL-84 | Version leaf carousel | Installed | Generated |
| H35 | BAROMETER-96 | Pre-outcome registration press | Installed | Generated |
| H36 | NAMEPLATE-87 | Spelling plate wheel | Installed | Local or reused |
| S01 | SCENESHOP-44 | Character role masks | Installed | Three locally built hollow stage masks on wall pegs, without wearers |
| S02 | CHILANGO-60 | Visitor backpack | Installed | Generated |
| S03 | BEND-19 | Practice guitar and stool | Installed | Generated |
| S04 | FOURTRACK-17 | Instrument and amplifier | Installed | Generated |
| S05 | TOUCHLINE-41 | Reserve jerseys | Interior study | Jersey rack with clearance to both portals |
| S06 | EARWORM-20 | Listening chair and headset | Interior study | Headset and stand beside an empty chair |
| S07 | PARCEL-90 | Trailing plant on shelf | Installed | Generated |
| S08 | ROUNDBELL-75 | Recessed shelf and planter | Installed | Generated |
| S09 | THUMBPRINT-81 | Overhead instrument camera | Interior study | Ceiling mount over the inspection plate |
| S10 | VARIANT-89 | Examiner seating and loupe | Installed | Local or reused |
| S11 | CHILANGO-60 | Small desk lamp and stationery | Installed | Generated |
| S12 | FALSEWALL-66 | Lidded equipment case | Installed | Generated |
| S13 | FLIGHTCASE-63 | Inspection lamp | Interior study | Inspection lamp at the case station |
| S14 | SPLICE-01 | Articulated work lamp | Interior study | Articulated lamp on the drawer rack |

</details>

</details>
