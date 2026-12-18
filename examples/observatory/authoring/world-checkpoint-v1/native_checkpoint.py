"""Prepare or locally rebind the two registered native Blender checkpoint scenes.

Run from Blender 4.3.2, with the .blend to operate on already open. All modes write
only explicitly named outputs. Binding uses the hash-checked, owner-held donor.
"""
import argparse
from array import array
import hashlib
import json
from pathlib import Path
import sys

import bpy

def digest(data):
    return hashlib.sha256(data).hexdigest()

def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()

def canonical(value):
    return digest(json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode())

def collection_db():
    for prop in bpy.data.bl_rna.properties:
        if prop.type == "COLLECTION":
            yield prop.identifier, getattr(bpy.data,prop.identifier)

def surface_buffers(mesh):
    h=hashlib.sha256()
    def field(tag,seq,prop,typecode,components):
        h.update(tag.encode());h.update(len(seq).to_bytes(8,"little"))
        if not len(seq):return
        buf=array(typecode,[0])*(len(seq)*components)
        seq.foreach_get(prop,buf)
        h.update(buf)
    field("vertices",mesh.vertices,"co","f",3)
    field("edges",mesh.edges,"vertices","i",2)
    field("loops",mesh.loops,"vertex_index","i",1)
    field("faces",mesh.polygons,"loop_start","i",1)
    field("face_sizes",mesh.polygons,"loop_total","i",1)
    field("face_slots",mesh.polygons,"material_index","i",1)
    field("smooth",mesh.polygons,"use_smooth","b",1)
    field("corner_normals",mesh.corner_normals,"vector","f",3)
    for uv in mesh.uv_layers:
        field("uv:"+uv.name,uv.uv,"vector","f",2)
    for col in mesh.color_attributes:
        field("color:"+col.name,col.data,"color","f",4)
    return h.hexdigest()

def surface_graph():
    meshes={m.name:[surface_buffers(m),[v.name if v else None for v in m.materials]] for m in bpy.data.meshes}
    transforms={o.name:[o.type,o.parent.name if o.parent else None,
                [list(row) for row in o.matrix_world],
                [o.hide_render,o.hide_viewport],
                [list((m.name,m.type)) for m in o.modifiers]] for o in bpy.data.objects}
    cameras={o.name:[o.data.type,o.data.lens,o.data.sensor_fit,o.data.sensor_width,o.data.sensor_height,
             o.data.shift_x,o.data.shift_y,o.data.clip_start,o.data.clip_end] for o in bpy.data.objects if o.type=="CAMERA"}
    scenes={s.name:{"camera":s.camera.name if s.camera else None,
             "objects":sorted(o.name for o in s.objects),"world":s.world.name if s.world else None} for s in bpy.data.scenes}
    hierarchy={c.name:[sorted(o.name for o in c.objects),sorted(o.name for o in c.children)] for c in bpy.data.collections}
    curves={}
    for curve in bpy.data.curves:
        paths=[]
        for spline in curve.splines:
            points=[[list(p.co),p.tilt,p.radius] for p in spline.points]
            bezier=[[list(p.co),list(p.handle_left),list(p.handle_right),p.handle_left_type,p.handle_right_type,p.tilt,p.radius]
                    for p in spline.bezier_points]
            paths.append([spline.type,spline.use_cyclic_u,spline.order_u,spline.resolution_u,points,bezier])
        curves[curve.name]=[curve.dimensions,curve.bevel_depth,curve.bevel_resolution,curve.resolution_u,
                            curve.extrude,getattr(curve,"body",None),getattr(curve,"size",None),paths]
    lights={l.name:[l.type,list(l.color),l.energy,l.use_shadow] for l in bpy.data.lights}
    object_data={o.name:o.data.name if o.data else None for o in bpy.data.objects}
    return {"curve_paths_text_bodies_sha256":canonical(curves),"curve_data_count":len(curves),
            "authored_lights_sha256":canonical(lights),"light_count":len(lights),"object_data_assignments_sha256":canonical(object_data),
            "mesh_count":len(meshes),"object_count":len(transforms),"scene_count":len(scenes),
            "vertices_on_unique_meshes":sum(len(m.vertices) for m in bpy.data.meshes),
            "scene_names":list(scenes),"camera_names":list(cameras),
            "mesh_geometry_slots_sha256":canonical(meshes),"object_transforms_visibility_modifiers_sha256":canonical(transforms),
            "cameras_sha256":canonical(cameras),"scene_occupancy_camera_world_sha256":canonical(scenes),"collection_tree_sha256":canonical(hierarchy)}

def owners():
    for plural in ("materials","worlds","lights","scenes","node_groups"):
        for owner in getattr(bpy.data,plural):
            nt=owner if plural=="node_groups" else owner.node_tree if hasattr(owner,"node_tree") else None
            if nt:yield plural,owner,nt

def packed_hash(item):
    packed=item.packed_file
    if packed is None:raise RuntimeError(f"Expected packed owner-held media for {item.name}")
    return digest(packed.data)

def fallback(image_name,material_name):
    n=image_name.lower()
    if "normal" in n:return (.5,.5,1.,1.)
    if "rough" in n:return (.65,.65,.65,1.)
    if "environment" in n:return (.38,.41,.45,1.)
    if "timber" in n:return (.21,.14,.082,1.)
    if any(t in n for t in ("reference","interface","plate","observed insert")):return (.035,.049,.052,1.)
    if "dark" in n or "service" in material_name.lower():return (.14,.145,.15,1.)
    return (.34,.335,.32,1.)

def inputs():
    return {im.name:{"sha256":packed_hash(im),"size_px":list(im.size),"colorspace":im.colorspace_settings.name} for im in bpy.data.images}

def input_graph():
    graph={}
    for kind,ob,tree in owners():
        vals=[]
        for n in tree.nodes:
            image=getattr(n,"image",None)
            if image is None:continue
            links=sorted([int(list(n.outputs).index(e.from_socket)),e.to_node.name,int(list(e.to_node.inputs).index(e.to_socket))] for s in n.outputs for e in s.links)
            vals.append([n.name,image.name,links])
        if vals:graph[kind+"/"+ob.name]=sorted(vals)
    return canonical(graph)

def clear_append_origins():
    count=0
    for plural,db in collection_db():
        for old in list(db):
            if not getattr(old,"library_weak_reference",None):continue
            assert plural in {"meshes","materials","collections"}, (plural,old.name)
            name=old.name; clone=old.copy()
            assert not clone.library_weak_reference
            old.user_remap(clone); bpy.data.batch_remove(ids=[old]);clone.name=name
            assert clone.name==name
            count+=1
    return count

def verify_surface_packet():
    assert not bpy.data.libraries,"External library datablocks present"
    assert not list(bpy.data.images),"Image datablocks present"
    assert not bpy.data.texts and not bpy.data.sounds and not bpy.data.movieclips and not bpy.data.cache_files
    for kind,db in collection_db():
        for item in db:
            assert not getattr(item,"packed_file",None), (kind,item.name)
            pr=getattr(item,"preview",None)
            if pr:assert not any(pr.image_size) and not any(pr.icon_size),(kind,item.name)
    for font in bpy.data.fonts:
        assert font.filepath=="<builtin>",font.name
    assert not list(bpy.utils.blend_paths(absolute=False,packed=False,local=True)),list(bpy.utils.blend_paths(absolute=False,packed=False,local=True))

def strip(source,output,manifest):
    if output.exists() or manifest.exists():raise ValueError("Checkpoint output already exists")
    recipe={"format":"spawn-native-surface-bindings/v1","source_name":source.name,"source_sha256":file_hash(source),
            "images":inputs(),"fonts":{},"bindings":[],"font_bindings":[],"saved_camera_backgrounds":[],
            "original_image_graph_sha256":input_graph(),"geometry":surface_graph()}
    i=0
    for plural,ob,tree in owners():
        for node in list(tree.nodes):
            im=getattr(node,"image",None)
            if im is None:continue
            b={"owner_kind":plural,"owner":ob.name,"image_node":node.name,"image":im.name,"outputs":[]}
            for idx,socket in enumerate(node.outputs):
                links=list(socket.links)
                if not links:continue
                name=f"Checkpoint surface fallback {i:03d}";i+=1
                assert not tree.nodes.get(name)
                constant=tree.nodes.new("ShaderNodeValue" if socket.name=="Alpha" else "ShaderNodeRGB")
                constant.name=name;constant.label="Offline surface fallback";constant.location=(node.location.x,node.location.y-180)
                constant.outputs[0].default_value=1. if socket.name=="Alpha" else fallback(im.name,ob.name)
                targets=[[li.to_node.name,int(list(li.to_node.inputs).index(li.to_socket))] for li in links]
                for target,index in targets:tree.links.new(constant.outputs[0],tree.nodes[target].inputs[index])
                b["outputs"].append({"index":idx,"fallback_node":name,"targets":targets})
            b["image_node"]=node.name;node.image=None;recipe["bindings"].append(b)
    # There are no image empties or camera background images in either signed source.
    assert not any(o.type=="EMPTY" and o.empty_display_type=="IMAGE" and o.data for o in bpy.data.objects)
    assert not any(s.image for c in bpy.data.cameras for s in c.background_images)
    bpy.data.batch_remove(ids=list(bpy.data.images))
    external=[f for f in bpy.data.fonts if f.filepath!="<builtin>"]
    builtin=next((f for f in bpy.data.fonts if f.filepath=="<builtin>"),None)
    for f in external:recipe["fonts"][f.name]={"sha256":packed_hash(f)}
    for curve in bpy.data.curves:
        if not isinstance(curve,bpy.types.TextCurve):continue
        for prop in ("font","font_bold","font_italic","font_bold_italic"):
            font=getattr(curve,prop)
            if font in external:
                if builtin is None:raise ValueError("Missing built-in fallback font")
                recipe["font_bindings"].append([curve.name,prop,font.name]);setattr(curve,prop,builtin)
    bpy.data.batch_remove(ids=external)
    recipe["removed_text_block_count"]=len(bpy.data.texts)
    bpy.data.batch_remove(ids=list(bpy.data.texts))
    recipe["removed_external_append_provenance_ids"]=clear_append_origins()
    for sc in bpy.data.scenes:sc.render.filepath="//render/"
    bpy.context.preferences.filepaths.file_preview_type="NONE"
    bpy.context.preferences.filepaths.save_version=0
    verify_surface_packet()
    geom=surface_graph()
    assert recipe["geometry"]==geom,[(k,recipe["geometry"][k],v) for k,v in geom.items() if recipe["geometry"][k]!=v]
    bpy.ops.wm.save_as_mainfile(filepath=str(output),compress=True,relative_remap=False)
    recipe["offline_native_sha256"]=file_hash(output)
    manifest.write_text(json.dumps(recipe,indent=2)+"\n")

def restore(checkpoint,donor,manifest,output):
    recipe=json.loads(manifest.read_text())
    if file_hash(donor)!=recipe["source_sha256"]:raise ValueError("Donor checksum mismatch")
    if file_hash(checkpoint)!=recipe["offline_native_sha256"]:raise ValueError("Checkpoint checksum mismatch")
    # Read data only from an explicitly supplied local Blender file.
    with bpy.data.libraries.load(str(donor),link=False) as (available,data):
        data.images=list(recipe["images"])
        data.fonts=list(recipe["fonts"])
    for name,desc in recipe["images"].items():assert packed_hash(bpy.data.images[name])==desc["sha256"],name
    for name,desc in recipe["fonts"].items():assert packed_hash(bpy.data.fonts[name])==desc["sha256"],name
    for b in recipe["bindings"]:
        ob=getattr(bpy.data,b["owner_kind"])[b["owner"]];tree=ob if b["owner_kind"]=="node_groups" else ob.node_tree
        n=tree.nodes[b["image_node"]];n.image=bpy.data.images[b["image"]]
        for s in b["outputs"]:
            tree.nodes.remove(tree.nodes[s["fallback_node"]])
            for name,k in s["targets"]:tree.links.new(n.outputs[s["index"]],tree.nodes[name].inputs[k])
    for curve,prop,font in recipe["font_bindings"]:setattr(bpy.data.curves[curve],prop,bpy.data.fonts[font])
    assert input_graph()==recipe["original_image_graph_sha256"]
    assert surface_graph()==recipe["geometry"]
    if output:
        if output.exists():raise ValueError("Restore output already exists")
        bpy.context.preferences.filepaths.file_preview_type="NONE";bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(output),compress=True,relative_remap=False)
    print("Verified local surface and font rebind",checkpoint.name,len(recipe["bindings"]))

def main():
    ap=argparse.ArgumentParser();ap.add_argument("mode",choices=["strip","verify","rebind"])
    ap.add_argument("--bindings",required=True,type=Path)
    ap.add_argument("--output",type=Path);ap.add_argument("--owner-local-donor",type=Path)
    args=ap.parse_args(sys.argv[sys.argv.index("--")+1:]);opened=Path(bpy.data.filepath).resolve()
    if args.output and opened==args.output.resolve():raise ValueError("Use a separate output")
    if args.mode=="strip":
        if not args.output:raise ValueError("Choose a new .blend output")
        strip(opened,args.output.resolve(),args.bindings.resolve())
    elif args.mode=="verify":
        verify_surface_packet();m=json.loads(args.bindings.read_text())
        assert file_hash(opened)==m["offline_native_sha256"]
        assert surface_graph()==m["geometry"]
        print("Verified pixel-free native checkpoint",opened.name)
    else:
        if not args.owner_local_donor:raise ValueError("Supply the matching local donor .blend")
        restore(opened,args.owner_local_donor.resolve(),args.bindings,args.output)
if __name__=="__main__":main()
