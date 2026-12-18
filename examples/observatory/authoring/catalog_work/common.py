"""Shared, local-only Blender geometry for the catalog-v1 authored candidates.

Blender authoring uses Z-up and front=-Y. The glTF exporter supplies Y-up.
The imported production pack and the four earlier masters are never edited.
"""
import math
from pathlib import Path

import bpy
from mathutils import Vector

FONT_PATH = Path(__file__).resolve().parents[1] / 'asset_work/fonts/DejaVuSansMono.ttf'


def linear(value):
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def rgba(rgb, alpha=1.0):
    return tuple(linear(channel) for channel in rgb) + (alpha,)


def material_bank():
    values = {
        'stone': ((0.54, 0.56, 0.53), 0.0, 0.72, 0.0),
        'dark': ((0.16, 0.19, 0.18), 0.15, 0.55, 0.0),
        'copper': ((0.61, 0.33, 0.17), 0.92, 0.30, 0.0),
        'green': ((76 / 255, 1.0, 169 / 255), 0.05, 0.34, 1.25),
        'glass': ((0.18, 0.30, 0.26), 0.50, 0.18, 0.0),
        'ink': ((0.055, 0.075, 0.065), 0.0, 0.85, 0.0),
        'screen': ((0.065, 0.11, 0.09), 0.0, 0.48, 0.0),
        'white': ((0.81, 0.83, 0.76), 0.0, 0.67, 0.0),
    }
    result = {}
    for key, (rgb, metallic, roughness, emission) in values.items():
        name = 'CATALOG_' + key
        material = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        material.use_nodes = True
        shader = material.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = rgba(rgb)
        shader.inputs['Metallic'].default_value = metallic
        shader.inputs['Roughness'].default_value = roughness
        shader.inputs['Emission Color'].default_value = rgba(rgb if emission else (0, 0, 0))
        shader.inputs['Emission Strength'].default_value = emission
        material.diffuse_color = rgba(rgb)
        material['catalog_material_role'] = key
        material['texture_profile'] = 'material-factors-only'
        result[key] = material
    return result


class AssetBuilder:
    def __init__(self, spec, lod=0):
        if lod not in (0, 1, 2):
            raise ValueError('LOD must be 0, 1 or 2')
        self.spec = spec
        self.asset_id = spec['asset_id']
        self.lod = lod
        if spec['footprint_m'].endswith('_max_h'):
            self.width, self.height, self.depth = 4.2, float(spec['footprint_m'].split('_')[0]), 1.6
        else:
            self.width, self.height, self.depth = map(float, spec['footprint_m'].split('x'))
        self.materials = material_bank()
        self.segments = (24, 12, 8)[lod]
        self.rings = (12, 6, 4)[lod]
        self.root = bpy.data.objects.new('Root_' + self.asset_id, None)
        bpy.context.collection.objects.link(self.root)
        self.root['source_asset_id'] = self.asset_id
        self.root['asset_revision'] = 'catalog-v1'
        self.root['representation_status'] = 'authored-candidate'
        self.root['production_approved'] = False
        self.root['installed'] = False
        self.root['lod'] = lod
        self.current_group = self.root
        self._groups = {self.root.name: self.root}

    def group(self, name, parent=None):
        if name in self._groups:
            return self._groups[name]
        obj = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent if parent is not None else self.current_group
        self._groups[name] = obj
        return obj

    def use_group(self, group):
        self.current_group = self._groups[group] if isinstance(group, str) else group
        if self.current_group is None:
            self.current_group = self.root
        return self.current_group

    def _finish(self, obj, name, material):
        obj.name = name
        obj.parent = self.current_group
        if obj.type == 'MESH':
            obj.data.materials.clear()
            obj.data.materials.append(self.materials[material] if isinstance(material, str) else material)
        obj['source_asset_id'] = self.asset_id
        return obj

    def box(self, name, center, size, material='stone', bevel=0.025):
        if min(size) <= 0:
            raise ValueError('Box dimensions must be positive: ' + name)
        bpy.ops.mesh.primitive_cube_add(size=1, location=center)
        obj = self._finish(bpy.context.object, name, material)
        obj.dimensions = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        if bevel > 0 and self.lod < 2:
            modifier = obj.modifiers.new('Machined_edges', 'BEVEL')
            modifier.width = min(bevel, min(size) * 0.18)
            modifier.segments = 2 if self.lod == 0 else 1
            modifier.affect = 'EDGES'
            bpy.ops.object.modifier_apply(modifier=modifier.name)
            obj.modifiers.new('Weighted_surface_normals', 'WEIGHTED_NORMAL')
        return obj

    def cylinder(self, name, center, radius, depth, material='stone', vertices=None):
        bpy.ops.mesh.primitive_cylinder_add(vertices=vertices or self.segments,
            radius=radius, depth=depth, end_fill_type='NGON', location=center)
        return self._finish(bpy.context.object, name, material)

    def cone(self, name, center, radius1, radius2, depth, material='stone', vertices=None):
        bpy.ops.mesh.primitive_cone_add(vertices=vertices or self.segments,
            radius1=radius1, radius2=radius2, depth=depth, end_fill_type='NGON', location=center)
        return self._finish(bpy.context.object, name, material)

    def sphere(self, name, center, radius, material='stone', segments=None, rings=None):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segments or self.segments,
            ring_count=rings or self.rings, radius=radius, location=center)
        obj = self._finish(bpy.context.object, name, material)
        for face in obj.data.polygons:
            face.use_smooth = True
        return obj

    def torus(self, name, center, major_radius, minor_radius, material='copper',
              major_segments=None, minor_segments=None):
        bpy.ops.mesh.primitive_torus_add(major_segments=major_segments or self.segments,
            minor_segments=minor_segments or (8, 6, 4)[self.lod],
            major_radius=major_radius, minor_radius=minor_radius, location=center)
        obj = self._finish(bpy.context.object, name, material)
        for face in obj.data.polygons:
            face.use_smooth = True
        return obj

    def mesh(self, name, vertices, faces, material='stone'):
        data = bpy.data.meshes.new(name + '_geometry')
        data.from_pydata(vertices, [], faces)
        data.update()
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        return self._finish(obj, name, material)

    def beam(self, name, start, end, radius, material='copper', vertices=None):
        start, end = Vector(start), Vector(end)
        direction = end - start
        if direction.length <= 0:
            raise ValueError('Zero length beam: ' + name)
        obj = self.cylinder(name, (start + end) * 0.5, radius, direction.length, material, vertices)
        obj.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()
        return obj

    def anchor(self, name, location, rotation=None):
        if bpy.data.objects.get(name):
            raise ValueError('Duplicate anchor: ' + name)
        obj = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(obj)
        obj.parent = self.root
        obj.location = location
        if rotation:
            obj.rotation_euler = rotation
        obj.empty_display_type = 'ARROWS'
        obj.empty_display_size = 0.12
        obj['attachment_role'] = name
        obj['installed'] = False
        return obj

    def label(self, name, text, location, size, rotation=None, material='ink'):
        if self.lod == 2:
            obj = bpy.data.objects.new(name, None)
            bpy.context.collection.objects.link(obj)
            obj.parent = self.current_group
            obj.location = location
            obj['label'] = text
            return obj
        curve = bpy.data.curves.new(name, 'FONT')
        curve.body = text
        curve.align_x = 'CENTER'
        curve.align_y = 'CENTER'
        curve.size = size
        curve.extrude = 0.0005
        curve.resolution_u = 1
        if FONT_PATH.exists():
            curve.font = bpy.data.fonts.load(str(FONT_PATH), check_existing=True)
        obj = bpy.data.objects.new(name, curve)
        bpy.context.collection.objects.link(obj)
        obj.location = location
        obj.rotation_euler = rotation or (math.pi / 2, 0, 0)
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target='MESH')
        return self._finish(bpy.context.object, name, material)
