#!/usr/bin/env python3
"""Verify proposal source pins, six-view packet scope, hashes and exact cover."""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OBS = ROOT.parent.parent
BASE = "34a793d0c86a8439881d630681f5a8f15e880fe1"
HANDOFF = "e9e4162a79e9eb440cff4738213ef9506800d153"
PRIMARY = {
    "backroom_07_acoustic": ("BEND-19", "DOGEAR-13"),
    "backroom_08_amphitheater": ("CONTRARY-33", "PETTY-25"),
    "backroom_09_galley": ("DAYBREAK-58", "EMBER-51"),
    "backroom_10_observatory": ("CHALKMARK-65", "FLYPOST-22"),
    "backroom_11_arena": ("ROUNDBELL-75", "SIGHTLINE-73"),
}
PACK = "production-pack/v2.0/source/01-3D-ART-AND-MODELING/"
INPUTS = (
    "authoring/asset-registry.json", "authoring/blueprint-assets.v1.json",
    "authoring/catalog-plan.v1.json", "authoring/catalog_work/family-design-notes.json",
    "authoring/catalog_work/families.py", "authoring/catalog_work/kit-socket-contract.v1.json",
    "web/assets/catalog-v1/catalog.json", "web/fixtures/bull-atlas.v1.json",
    "web/fixtures/atlas-metadata.v1.json", "ASSET-PRODUCTION.md", "OWNERSHIP.md",
    PACK + "neural-3d-generation-prompts.json", PACK + "asset-catalog.csv",
)
def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def read(path):
    return json.loads(path.read_text())

def sha(data):
    return hashlib.sha256(data).hexdigest()

def relative(path):
    return path.relative_to(ROOT).as_posix()

def git(*args):
    return subprocess.check_output(["git", "-C", str(OBS), *args])

def inventory():
    out = []
    for p in sorted(ROOT.rglob("*")):
        require(not p.is_symlink(), f"Symlink: {p}")
        if p.is_file() and p != ROOT/"qualification.json" and "__pycache__" not in p.parts:
            data = p.read_bytes()
            out.append({"path": relative(p), "sha256": sha(data), "bytes": len(data)})
    return out

def source_facts():
    bp = read(OBS / "authoring/blueprint-assets.v1.json")["blueprints"]
    plan = {x["sourceAssetId"]: x for x in read(OBS / "authoring/catalog-plan.v1.json")["assets"]}
    manifest = read(OBS / "web/assets/catalog-v1/catalog.json")
    require(manifest["units"] == "metres", "source units changed")
    catalog = {x["sourceAssetId"]: x for x in manifest["assets"]}
    inputs, groups = set(INPUTS), {}
    for family, ids in PRIMARY.items():
        mapping = [r for r in bp if r["architecture"]["familyAssetId"] == family]
        by_id = {x["blueprintId"]: x for x in mapping}
        require(set(ids) <= set(by_id), f"{family}: wrong source family")
        a, c = plan[family], catalog[family]
        require(a["reference"]["sourceSheet"] is None, "source classification changed")
        require(c["assetId"] == f"catalog-v1/{family}" and a["candidateAssetId"] == c["assetId"], "catalog join changed")
        require({x["name"] for x in c["anchors"]} == {"Anchor_" + r for r in ("IN","OUT","ECON","GOV")}, "source port roles changed")
        inputs.update("web/assets/catalog-v1/" + x["path"] for x in c["lods"] + c.get("proofs", []))
        w,h,d = map(float, a["sourceRow"]["footprint_m"].split("x"))
        groups[family] = {"sourceAssetId": family, "candidateAssetId": c["assetId"], "rootNode": c["rootNode"],
                          "dimensionsMetres": {"width":w,"height":h,"depth":d}, "triangleBudgets": a["triangleBudgets"],
                          "portFramesGltf": c["anchors"], "primaryBlueprints": [by_id[k] for k in ids],
                          "remainingMappings": [x["blueprintId"] for x in mapping if x["blueprintId"] not in ids]}
    require(sum(len(x["remainingMappings"]) for x in groups.values()) == 30, "remaining census drift")
    require(sum(len(b["interior"]["workflow"]) for x in groups.values() for b in x["primaryBlueprints"]) == 36, "source workflow count drift")
    pins = {}
    for f in sorted(inputs):
        p = OBS / f
        data = p.read_bytes()
        source = git("show", f"{BASE}:examples/observatory/{f}")
        require(data == source, f"protected source byte drift: {f}")
        pins[f] = {"bytes":len(data),"sha256":sha(data),"gitBlob":git("hash-object",str(p)).decode().strip()}
    return {"schema":"spawn.observatory.family-reference-sources.v1", "authoringBase":BASE,
            "handoffSource":HANDOFF, "status":"replacement-schematic-proposals",
            "productionApproved":False, "installed":False, "sourceFiles":pins, "families":groups}

def review_packets(facts):
    groups = {}
    atlas = {x["id"]:x for x in read(OBS / "web/fixtures/bull-atlas.v1.json")["rooms"]}
    meta = {x["id"]:x for x in read(OBS / "web/fixtures/atlas-metadata.v1.json")["blueprints"]}
    for family, ids in PRIMARY.items():
        p = ROOT / family
        paths = [x for x in p.rglob("*") if x.is_file()]
        for name in ("brief.md","requirements.json","review.md"):
            require((p/name).stat().st_size > 100, f"{family}: missing substantive {name}")
        req = (p/"requirements.json").read_text()
        parsed = json.loads(req)
        require(isinstance(parsed,dict), f"{family}: requirement object")
        f = facts["families"][family]
        port_data = parsed.get("portFrames", parsed.get("ports"))
        require(isinstance(port_data,list),f"{family}: missing local port frames")
        normalized = [{k:p[k] for k in ("name","position","rotation")} for p in port_data]
        require(sorted(normalized,key=lambda x:x["name"]) == sorted(f["portFramesGltf"],key=lambda x:x["name"]), f"{family}: exact port frame mismatch")
        require(all(p.get("scale",[1,1,1])==[1,1,1] for p in port_data), f"{family}: local port scale drift")
        expected_rows = {r["blueprintId"]:r for r in f["primaryBlueprints"]}
        local_rows = parsed.get("blueprints", [])
        require(len(local_rows)==2 and {r["blueprintId"] for r in local_rows}==set(ids), f"{family}: requirement identities")
        for row in local_rows:
            key = row["blueprintId"]
            ref = expected_rows[key]
            require(row["definitionHash"] == ref["definitionHash"] == atlas[key]["definition_hash"], f"{key}: definition hash")
            mapped = row.get("sourceMapping",row).get("interior",{}).get("workflow")
            raw = row.get("sourceWorkflowWithDependencies",row.get("workflow"))
            require(mapped == ref["interior"]["workflow"] or raw == meta[key]["workflow"], f"{key}: no exact workflow in requirements")
            if raw is not None:
                require(raw == meta[key]["workflow"], f"{key}: raw workflow order/dependencies differ")
            for k in ("sourceAtlasStages","atlasStages"):
                if k in row:
                    require(row[k] == atlas[key]["stages"], f"{key}: atlas stages differ")
        for pin in parsed.get("sourcePins",[]):
            path = (OBS / pin["path"]).resolve()
            require(path.is_relative_to(OBS), f"{family}: unsafe source pin")
            data = path.read_bytes()
            require(sha(data)==pin["sha256"] and len(data)==pin["bytes"], f"{family}: source pin drift")
        blends = [x for x in paths if x.suffix==".blend" and x.stat().st_size>1000]
        require(blends, f"{family}: missing editable Blender scene")
        require(any(x.suffix==".py" for x in paths), f"{family}: missing parametric source")
        visuals = [str(x.relative_to(p)).lower() for x in paths if x.suffix.lower() in {".png",".jpg",".svg"}]
        checks = {v:any(re.search(pattern,x) for x in visuals) for v,pattern in {
            "front":r"front", "rear":r"rear|back", "side":r"side|right|left", "top":r"top|plan",
            "isometric":r"iso|axon", "occupied cutaway":r"cutaway|section|occupied", "detail":r"detail|close|workfaces|envelope|workstations"
        }.items()}
        require(all(checks.values()), f"{family}: missing views: {checks}")
        receipt = read(ROOT/"editable-audits"/(family+".json"))
        require(receipt["family"]==family and receipt["root"]==f["rootNode"] and len(receipt["ports"])==4, f"{family}: incomplete editable evidence")
        require(receipt["sourceSHA256"]==sha((ROOT/"source-bindings.json").read_bytes()),f"{family}: stale editable source receipt")
        require(any(sha(x.read_bytes())==receipt["fileSHA256"] for x in blends),f"{family}: stale editable file receipt")
        require(all(max(r["positionErrorMetres"],r["maxTransformError"])<=1e-5 for r in receipt["ports"].values()),f"{family}: editable frame drift")
        groups[family] = {"blueprints":list(ids), "viewPresence":checks, "visualFileCount":len(visuals),
                          "editableBlenderScenes":[relative(x) for x in blends]}
    return groups

def preservation():
    prefix = "examples/observatory/"
    baseline = git("ls-tree", "--full-tree", "-r", "-z", BASE, "--", prefix).split(b"\0")
    count = 0
    for item in filter(None, baseline):
        meta, raw_path = item.split(b"\t", 1)
        mode, obj_type, blob = meta.decode().split()
        repo_path = raw_path.decode()
        relative_path = repo_path[len(prefix):]
        p = OBS / relative_path
        require(p.is_file() and not p.is_symlink() and obj_type == "blob", f"Missing preserved source: {repo_path}")
        raw = p.read_bytes()
        current = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
        require(current == blob, f"Changed pre-existing file: {repo_path}")
        executable = bool(p.stat().st_mode & 0o111)
        require(executable == (mode == "100755"), f"Mode drift: {repo_path}")
        count += 1
    require(count >= 700, "preservation inventory was not enumerated")
    return count

def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("--write-sources",action="store_true")
    a.add_argument("--record",action="store_true")
    opt=a.parse_args()
    facts=source_facts()
    src_path=ROOT/"source-bindings.json"
    if opt.write_sources:
        src_path.write_text(json.dumps(facts,indent=2)+"\n")
        return
    require(read(src_path)==facts, "source bindings or pin drift")
    observed=review_packets(facts)
    data = {"status":"PASS", "scope":"source pins, artifact integrity and required view presence; not visual acceptance",
            "base":BASE, "productionApproved":False, "installed":False,
            "primaryBlueprints":10, "workflowStages":36, "preservedSourcePortFrames":20,
            "remainingMappings":30, "preservedExistingObservatoryFiles":preservation(), "sourceFileCount":len(facts["sourceFiles"]), "packets":observed,
            "files":inventory()}
    receipt=ROOT/"qualification.json"
    if opt.record:
        receipt.write_text(json.dumps(data,indent=2)+"\n")
    else:
        require(read(receipt)==data, "qualification inventory mismatch")
    print(json.dumps({k:v for k,v in data.items() if k not in ("files","packets")},sort_keys=True))

if __name__=="__main__":
    main()
