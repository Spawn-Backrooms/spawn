"""Render JPEGs from the public world-checkpoint-v1 using Blender Workbench.

blender --offline-mode --disable-autoexec --factory-startup -b -t 1 -P build/render_public_rooms.py -- --checkpoint CHECKPOINT --out RELEASE
Run --worker 0 --workers 2 and --worker 1 --workers 2 to divide the roster.
python3 build/render_public_rooms.py --verify --checkpoint CHECKPOINT --out RELEASE
"""
import argparse
import hashlib
import json
import math
import sys
import tempfile
from pathlib import Path

PILOT_CAMERAS = {
    'GRAIN-02': ('04 Exterior | Three-point portrait registration', '06 Interior | Furnished work floor'),
    'DICEWELL-38': ('Exterior | selected portrait', 'Interior | participant eye'),
}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def metadata_free_jpeg(data):
    """Copy baseline JPEG coding tables and entropy bytes, using a fixed JFIF header."""
    if not data.startswith(b'\xff\xd8'):
        raise ValueError('Expected Blender baseline JPEG')
    # The fixed, thumbnail-free JFIF 1.01 marker declares a unit aspect ratio.
    result = bytearray(bytes.fromhex('ffd8 ffe0 0010 4a46494600 0101 00 0001 0001 0000'))
    offset = 2
    while offset + 4 <= len(data):
        if data[offset] != 255:
            raise ValueError('Invalid JPEG marker boundary')
        code = data[offset + 1]
        length = int.from_bytes(data[offset + 2:offset + 4], 'big')
        end = offset + 2 + length
        if length < 2 or end > len(data):
            raise ValueError('Invalid JPEG segment size')
        if code == 0xDA:
            # This writer produces one baseline scan. Only escapes and restart
            # markers may occur within its entropy data. Reject unparsed tails.
            pos = end
            while True:
                ff = data.find(b'\xff', pos)
                if ff < 0 or ff + 1 >= len(data):
                    raise ValueError('Missing JPEG end marker')
                marker = data[ff + 1]
                if marker == 0xD9:
                    if ff + 2 != len(data):
                        raise ValueError('Unexpected payload beyond JPEG image')
                    result.extend(data[offset:])
                    return bytes(result)
                if marker == 255:
                    pos = ff + 1
                elif marker == 0 or 0xD0 <= marker <= 0xD7:
                    pos = ff + 2
                else:
                    raise ValueError('Expected one complete baseline JPEG scan')
        elif code in (0xC0, 0xC4, 0xDB, 0xDD):
            result.extend(data[offset:end])
        elif code != 0xFE and not 0xE0 <= code <= 0xEF:
            raise ValueError(f'Unexpected JPEG marker 0x{code:02X}')
        offset = end
    raise ValueError('No JPEG image scan')


def decoded_rgb(data):
    from io import BytesIO
    from PIL import Image
    with Image.open(BytesIO(data)) as image:
        if image.format != 'JPEG':
            raise ValueError('Expected JPEG input')
        return image.size, image.convert('RGB').tobytes()


def publish_jpeg(source, target):
    """Drop Blender EXIF/application/comment markers without re-encoding pixels."""
    raw = source.read_bytes()
    cleaned = metadata_free_jpeg(raw)
    before = decoded_rgb(raw)
    after = decoded_rgb(cleaned)
    if before != after or metadata_free_jpeg(cleaned) != cleaned:
        raise ValueError('JPEG cleanup failed the lossless-pixel or canonical-header check')
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
        temporary.write(cleaned)
        stage = Path(temporary.name)
    stage.replace(target)
    return hashlib.sha256(after[1]).hexdigest()


def write_json(path, values):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(values, indent=2, allow_nan=False) + '\n')
    temp.replace(path)


def room_files(root):
    manifest = json.loads((root / 'manifest.json').read_text())
    rows = [row for row in manifest['files'] if row['relative_file'].split('/')[0] in ('rooms', 'featured')]
    assert len(rows) == 111
    return sorted(rows, key=lambda row: Path(row['relative_file']).stem)


def linear(hex_code):
    srgb = [int(hex_code[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in srgb)


def flat_color(material):
    name = material.name.casefold()
    if any(w in name for w in ('mint', '4cff', 'spawn_green', 'indicator-green')):
        return linear('4CFFA9')
    if any(w in name for w in ('screen', 'display', 'contact sheet', 'plate image', 'registered image')):
        return linear('354B4D')
    if any(w in name for w in ('graphite', 'charcoal', 'rubber', 'black', 'gasket', 'ink', 'dark metal')):
        return linear('454B4C')
    if any(w in name for w in ('copper', 'bronze', 'brass', 'birch', 'timber')):
        return linear('AD805B')
    if any(w in name for w in ('dark stone', 'basalt', 'dark concrete', 'stone_dark')):
        return linear('767B79')
    if any(w in name for w in ('concrete', 'stone', 'aggregate', 'cement', 'cast slab')):
        return linear('B9BCB5')
    if any(w in name for w in ('steel', 'alloy', 'silver', 'metal', 'alumin')):
        return linear('878E91')
    return tuple(material.diffuse_color[:3])


def render_room(args, row):
    import bpy
    source = args.checkpoint / row['relative_file']
    assert sha(source) == row['sha256']
    room_id = source.stem
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    assert not bpy.data.libraries
    assert not [i for i in bpy.data.images if i.type not in ('RENDER_RESULT', 'COMPOSITING')]
    scene.use_nodes = False
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.use_stamp = False
    for cam in bpy.data.cameras:
        assert not [b for b in cam.background_images if b.image]
        cam.show_background_images = False
    for mat in bpy.data.materials:
        color = flat_color(mat)
        mat.use_nodes = False
        mat.diffuse_color = (*color, 1.0)
        mat.roughness = .82
        mat.metallic = .02
    # Workbench draws solid surfaces. Suppress only explicitly named clear window
    # meshes so the real furniture remains visible through each glazed opening.
    glass = []
    for ob in scene.objects:
        if ob.type != 'MESH' or ob.hide_render:
            continue
        slots = [s.material.name.lower() for s in ob.material_slots if s.material]
        if slots and all(any(token in n for token in ('glass_thin_transmission', 'low-iron', 'low iron', 'clear glass', 'window glass', 'glass | architectural', 'glazing | optical', 'glass | green-grey')) for n in slots):
            ob.hide_render = True
            glass.append(ob.name)
    render = scene.render
    render.engine = 'BLENDER_WORKBENCH'
    render.resolution_percentage = 100
    render.use_border = False
    render.film_transparent = False
    ratio = render.resolution_x / render.resolution_y
    render.resolution_x = 720
    render.resolution_y = round(720 / ratio)
    render.image_settings.file_format = 'JPEG'
    render.image_settings.color_mode = 'RGB'
    render.image_settings.quality = 88
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    if scene.world is None:
        scene.world = bpy.data.worlds.new('Studio background')
    scene.world.color = linear('273237')
    scene.display.render_aa = 'FXAA'
    sh = scene.display.shading
    sh.type = 'SOLID'
    sh.light = 'STUDIO'
    sh.studio_light = 'paint.sl'
    sh.studiolight_rotate_z = math.radians(24)
    sh.color_type = 'MATERIAL'
    sh.background_type = 'WORLD'
    sh.show_cavity = True
    sh.cavity_type = 'BOTH'
    sh.curvature_ridge_factor = .55
    sh.curvature_valley_factor = .65
    sh.cavity_ridge_factor = .35
    sh.cavity_valley_factor = .82
    sh.show_shadows = True
    sh.show_object_outline = False
    sh.show_specular_highlight = True
    if room_id in PILOT_CAMERAS:
        names = PILOT_CAMERAS[room_id]
    else:
        detail = scene.objects.get('Work floor | Interior detail')
        working = detail or scene.objects['Work floor | Interior']
        names = ('Portrait | Source facing', working.name)
    distinct = set()
    fields = {}
    for kind, name in zip(('facing', 'working'), names):
        camera = scene.objects[name]
        scene.camera = camera
        bpy.context.view_layer.update()
        matrix = [list(r) for r in camera.matrix_world]
        distinct.add((tuple(v for r in matrix for v in r), camera.data.lens, camera.data.clip_start))
        path = args.out / 'atlas' / 'rooms' / room_id.replace(' ', '_') / (kind + '.jpg')
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='room-studio-') as scratch:
            raw = Path(scratch) / 'render.jpg'
            render.filepath = str(raw)
            bpy.ops.render.render(write_still=True)
            rgb_hash = publish_jpeg(raw, path)
        fields[kind] = {'file': str(path.relative_to(args.out)), 'sha256': sha(path), 'decoded_rgb_sha256': rgb_hash, 'size_px': [render.resolution_x, render.resolution_y], 'camera': name, 'matrix_world': matrix, 'lens_mm': camera.data.lens, 'near_clip_m': camera.data.clip_start}
    assert len(distinct) == 2, room_id
    record = {'room_id':room_id, 'source':row['relative_file'], 'source_sha256':row['sha256'], 'blender':bpy.app.version_string, 'clear_panes_omitted':sorted(glass), 'image_inputs':0, 'views':fields}
    write_json(args.work / (room_id.replace(' ', '_') + '.json'), record)
    print('STUDIO_ROOM', room_id, flush=True)


def verify(args):
    from PIL import Image, ImageStat
    rooms = {}
    for row in room_files(args.checkpoint):
        room = Path(row['relative_file']).stem
        record = json.loads((args.work / (room.replace(' ', '_') + '.json')).read_text())
        assert sha(args.checkpoint / row['relative_file']) == record['source_sha256'] == row['sha256']
        assert record['image_inputs'] == 0 and record['room_id'] == room
        assert set(record['views']) == {'facing','working'}
        assert record['views']['facing']['sha256'] != record['views']['working']['sha256']
        for view in record['views'].values():
            path = args.out / view['file']
            assert sha(path) == view['sha256']
            encoded = path.read_bytes()
            assert metadata_free_jpeg(encoded) == encoded, path
            assert hashlib.sha256(decoded_rgb(encoded)[1]).hexdigest() == view['decoded_rgb_sha256'], path
            with Image.open(path) as im:
                im.load()
                assert im.format == 'JPEG' and list(im.size) == view['size_px']
                assert sum(ImageStat.Stat(im.convert('RGB')).stddev) > 8, path
        rooms[room] = record
    write_json(args.out / 'checks' / 'public-room-views.json', {
        'render_mode':'Blender Workbench studio lighting, material diffuse colors and named architectural palette. Saved cameras. All input scenes have zero image datablocks and zero linked libraries.',
        'jpeg_metadata':'Only a fixed thumbnail-free JFIF header and JPEG coding segments are retained. Blender comments and ancillary application segments are stripped without re-encoding. Each decoded RGB buffer is compared before and after and hashed.',
        'source_manifest_sha256':sha(args.checkpoint / 'manifest.json'),
        'batch_script_sha256':sha(Path(__file__)),
        'studio':{'light':'paint.sl', 'rotation_degrees':24, 'material_textures':False, 'compositor':False, 'image_camera_backgrounds':False, 'shadows':True, 'cavity':'BOTH', 'display_transform':'Standard', 'antialiasing':'FXAA', 'jpeg_quality':88},
        'geometry_display':'Clear glazing panes are omitted from the solid inspection where individually identified. The roof and exterior of the enclosed NIGHTJAR remain in the native model. A photographed compartment can be occluded by real geometry.',
        'room_count':len(rooms), 'view_count':sum(len(r['views']) for r in rooms.values()), 'rooms':rooms})
    print('VERIFIED',len(rooms),2*len(rooms))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkpoint', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--work', type=Path)
    parser.add_argument('--worker', type=int, default=0)
    parser.add_argument('--workers', type=int, default=1)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else None)
    args.out = args.out.resolve()
    args.checkpoint = args.checkpoint.resolve()
    args.work = (args.work or args.out / '.room-photo-work').resolve()
    if args.verify:
        verify(args)
    else:
        for row in room_files(args.checkpoint)[args.worker::args.workers]:
            render_room(args, row)


if __name__ == '__main__':
    main()
