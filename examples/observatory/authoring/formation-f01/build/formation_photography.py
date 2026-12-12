"""Blender 4.3 native campus practicals."""
import bpy, json, math
from pathlib import Path
from mathutils import Matrix, Vector

def _read(value):
    return json.loads(Path(value).read_text()) if isinstance(value, (str, Path)) else value

def ensure_practicals(scene, layout, recipe):
    """Add the original native architectural work lamps at each room's exact placement matrix.

    Pass the absolute formation.json and practicals.json paths, or either parsed dictionary.
    Readback is idempotent; the already integrated GRAIN lamps stay in their registered frame.
    """
    layout = _read(layout)
    recipe = _read(recipe)['rooms']
    tag = 'F01 | Native in-room practicals'
    group = bpy.data.collections.get(tag)
    if group is None:
        group = bpy.data.collections.new(tag)
        scene.collection.children.link(group)
    present = {o.get('formation_source_light_id'): o for o in group.objects}
    created = 0
    for campus in layout['campuses']:
        for room in campus['rooms']:
            rid = room['id']
            if room['status'] == 'Retained':
                continue
            pose = Matrix(room['matrix'])
            for source in recipe[rid]:
                key = rid + ' / ' + source['name']
                if key in present:
                    continue
                name = 'F01 light | ' + key
                data = bpy.data.lights.new(name, 'AREA')
                data.shape = source['shape']
                data.energy = source['energy_w']
                data.color = source['color_linear']
                data.size = source['size_m']
                data.spread = source['spread_rad']
                if data.shape in ('RECTANGLE', 'ELLIPSE'):
                    data.size_y = source['size_y_m']
                ob = bpy.data.objects.new(name, data)
                group.objects.link(ob)
                ob.matrix_world = pose @ Matrix(source['matrix_local'])
                ob['formation_source_light_id'] = key
                ob['campus_id'] = campus['id']
                ob['room_id'] = rid
                ob['source_scene_light'] = source['name']
                created += 1
    group['photographic_rig_role'] = 'Original architectural area lamps from the furnished rooms. Exact source powers, colors, orientations and fixture positions at the F01 site transforms.'
    return {'created': created, 'total': len(group.objects), 'rooms': len(recipe), 'linked_collection': tag}
