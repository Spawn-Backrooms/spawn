"""Run after opening galley.blend; validate editable geometry and immutable root/ports."""
import bpy
import math
import json
from pathlib import Path

packet=Path(bpy.data.filepath).parent
req=json.loads((packet/"requirements.json").read_text())
root=bpy.data.objects[req["rootNode"]]
assert root.type=="EMPTY" and root.parent is None
assert list(root.location)==[0,0,0] and list(root.scale)==[1,1,1]
def equal(a,b):return all(abs(u-v)<1e-6 for u,v in zip(a,b))
for port in req["ports"]:
    anchor=bpy.data.objects[port["name"]]
    x,y,z=port["position"]
    assert anchor.parent==root and anchor.type=="EMPTY"
    assert equal(anchor.location,(x,-z,y)), port["name"]
    assert equal(anchor.rotation_quaternion,(1,0,0,0)), port["name"]
for m in bpy.data.materials:
    if "natural copper" in m.name or "concrete" in m.name:
        assert m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value==0
n={o.name for o in bpy.data.objects if o.type=="MESH" and o.parent==root}
assert len([x for x in n if x.startswith("Extractor structural brace")])==2
assert len([x for x in n if x.startswith("Thermal Bay") and x.endswith("cabinet")])==4
assert len([x for x in n if x.startswith("DAYBREAK") and "timing board" in x])==4
assert len([x for x in n if x.startswith("DAYBREAK") and "reusable yield tray" in x])==2
for i in (1,2,3):
    for label in ("independent anonymous record","opaque record pocket","independent note and vote slot","matched pan","measurement token"):
        assert f"EMBER | blind bay {i} {label}" in n
assert "EMBER | retained minority note drawer" in n and "EMBER | independent disclosure-choice key" in n
assert "DAYBREAK | accepted bake photo field" in n
print(json.dumps({"status":"PASS","blender":bpy.app.version_string,"root":root.name,"anchorFrames":4,"editableMeshObjects":len(n),"thermalBays":4,"blindTrialBays":3,"reviewOnly":True},sort_keys=True))
