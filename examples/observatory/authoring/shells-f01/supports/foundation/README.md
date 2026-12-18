# GRAIN-02 rear transfer frame

At site **F01-02-14**, two steel girders bridge a gap between the existing utility-stack crown and the GRAIN-02 shell. The crown sits behind the original rear slot, where its upper surface is close enough to the shell floor to avoid the approximately six-metre drop at the previously surveyed lower ledge. The replacement shell, site transform, sockets and threshold remain in their registered positions.

![Dimensioned plan and section of the rear transfer frame](transfer-frame.svg)

| Measured in the local site frame | West girder | East girder |
| --- | ---: | ---: |
| Lateral offset from rear-slot centre | −4.40 m | −1.20 m |
| Foot centre behind the slot | 1.86 m | 1.86 m |
| Head centre forward of the slot | 2.10 m | 1.42 m |
| Horizontal span between contact centres | 3.96 m | 3.28 m |
| Rise between contact centres | 0.490 m | 0.543 m |
| Shell underside height range across the head plate | 4.5 mm | 5.6 mm |

The two sole plates sit 3.20 m apart. Each foot and head plate measures 300 × 200 mm. Two transverse ties join the girders. The furthest plate edge extends **1.96 m behind the slot**. All dimensions describe modeled geometry.

## What passed

Two independent Blender readbacks of the 109-shell baseline found the same four contacts. A 5 × 5 ray grid on each plate found the concrete crown or shell underside at every sample. Triangle-intersection checks detected contact only at those four plates among 40 nearby evaluated renderable shapes. The closest of the four registered socket centres was 4.631 m from the frame. The registered entrance witness was 9.141 m away. The 16 protected objects retained their transforms and visibility. These measurements apply to the saved pose. Fasteners, reinforcement inside the concrete, deflection, load capacity and changes over time require separate engineering evaluation.

The released placement plan is recorded under `foundation_study` in [placements.json](../../placements.json). The assembled checkpoint’s verification is recorded in [readback.json](../../readback.json).

## Switch the study off

In Blender’s Outliner, find the scene-root collection **F03 | GRAIN-02 | Rear transfer frame**. Disable the collection in both the viewport and render columns to see the original gap. Enable both columns to restore the frame. The collection contains one mesh and has no children or links to the site hierarchy. For a permanently separate variant, use **Save As**, then remove that collection and its one mesh from the copy.
