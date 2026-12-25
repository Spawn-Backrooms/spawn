"""Clear Blender 4.3.2's machine-local library path caches while preserving portable links.

Use ordinary Python 3 with the zstd CLI. Specify separate input and output files.
This tool handles the 64-bit, little-endian 4.3.2 native schema used for F01.
"""
import argparse
import hashlib
import os
from pathlib import Path
import struct
import subprocess
import tempfile


DNA_SHA256 = '26245ba53e256375178f5cd806cdcfdbed9a3b1d40e3a5f7f525afefd6eeceaa'
HEADER = struct.Struct('<4sIQII')
LINK_PREFIX = '//../../world-checkpoint-v1/'
# Checked against this exact SDNA: Library.name[1024] and Library.runtime.filepath_abs[1024].
LINK_START = 208
CACHE_START = 1256
FIELD_SIZE = 1024


def normalize(source, destination):
    if source.resolve() == destination.resolve():
        raise ValueError('Choose a separate output file.')
    with source.open('rb') as stream:
        magic = stream.read(4)
    if magic == b'\x28\xb5\x2f\xfd':
        payload = subprocess.check_output(['zstd', '-qdc', str(source)])
    else:
        payload = source.read_bytes()
    data = bytearray(payload)
    if data[:12] != b'BLENDER-v403':
        raise ValueError('Expected native, little-endian Blender 4.3 with 64-bit pointers.')
    start = 12
    library_blocks = []
    schema_hash = None
    while start + HEADER.size <= len(data):
        tag, size, _, _, count = HEADER.unpack_from(data, start)
        first = start + HEADER.size
        start = first + size
        if start > len(data):
            raise ValueError('Truncated native block.')
        if tag == b'DNA1':
            schema_hash = hashlib.sha256(data[first:start]).hexdigest()
        elif tag == b'LI\0\0':
            if size != 2304 or count != 1:
                raise ValueError('Unexpected native Library dimensions.')
            library_blocks.append(first)
        elif tag == b'ENDB':
            break
    if schema_hash != DNA_SHA256 or start != len(data) or tag != b'ENDB':
        raise ValueError('Unrecognized native schema or block framing.')
    if len(library_blocks) != 110:
        raise ValueError('Expected all 110 external room owners.')
    for first in library_blocks:
        def text_field(offset):
            field = data[first + offset:first + offset + FIELD_SIZE]
            return bytes(field).split(b'\0', 1)[0].decode('utf-8')
        relative = text_field(LINK_START)
        cached = text_field(CACHE_START).replace('\\', '/')
        if not relative.startswith(LINK_PREFIX) or not relative.endswith('.blend'):
            raise ValueError('The persistent library name is not a portable checkpoint room link.')
        suffix = relative[len(LINK_PREFIX):]
        if suffix.split('/')[0] not in {'rooms', 'featured'} or '..' in suffix.split('/'):
            raise ValueError('Unexpected linked owner inside the checkpoint.')
        if cached and not cached.endswith('/world-checkpoint-v1/' + suffix):
            raise ValueError('Cached owner and persistent owner differ.')
        data[first + CACHE_START:first + CACHE_START + FIELD_SIZE] = bytes(FIELD_SIZE)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as tmp:
        pending = Path(tmp.name)
        try:
            subprocess.run(['zstd', '-q', '-T1', '-4', '-c'], input=data, stdout=tmp, check=True)
            tmp.flush()
            os.replace(pending, destination)
        finally:
            pending.unlink(missing_ok=True)
    return len(library_blocks)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    print('Verified relative links and normalized cache fields:', normalize(args.source, args.destination))
