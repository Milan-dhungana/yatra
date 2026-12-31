"""Register the Kathmandu Valley GLB pack into the Yatra manifest.

Reads metric GLBs under frontend/public/models/yatra/kathmandu/<group>/*.glb
and appends manifest entries using the same schema as the original v4 pack so
`yatraAssets.ts` can load them through `useYatraSpawn` without code changes.
"""
from __future__ import annotations

import json
import os
import struct

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PUBLIC = os.path.join(ROOT, 'frontend', 'public', 'models', 'yatra')
PACK = os.path.join(PUBLIC, 'kathmandu')
MANIFEST = os.path.join(PUBLIC, 'manifest.json')

GROUP_CATEGORY = {
    '1_newari': 'building',
    '2_modern': 'building',
    '3_shops': 'prop',
    '4_characters': 'person',
    '5_street': 'prop',
    '6_landmarks': 'landmark',
}


def inspect_glb(path: str) -> tuple[int, list[float], list[float]]:
    with open(path, 'rb') as f:
        magic, version, _ = struct.unpack('<III', f.read(12))
        if magic != 0x46546C67 or version != 2:
            raise ValueError(f'Invalid GLB: {path}')
        clen, ctype = struct.unpack('<II', f.read(8))
        if ctype != 0x4E4F534A:
            raise ValueError(f'Missing JSON chunk: {path}')
        gltf = json.loads(f.read(clen))
    tris = 0
    mins = [float('inf')] * 3
    maxs = [float('-inf')] * 3
    for mesh in gltf.get('meshes', []):
        for prim in mesh.get('primitives', []):
            pos = gltf['accessors'][prim['attributes']['POSITION']]
            if 'indices' in prim:
                tris += gltf['accessors'][prim['indices']]['count'] // 3
            else:
                tris += pos['count'] // 3
            if 'min' in pos and 'max' in pos:
                for i in range(3):
                    mins[i] = min(mins[i], pos['min'][i])
                    maxs[i] = max(maxs[i], pos['max'][i])
    if not tris:
        raise ValueError(f'Empty geometry: {path}')
    size = [round(maxs[i] - mins[i], 3) for i in range(3)]
    center = [round((maxs[i] + mins[i]) / 2, 3) for i in range(3)]
    return tris, size, center


def main() -> None:
    with open(MANIFEST, encoding='utf-8') as f:
        manifest = json.load(f)
    original = len(manifest)
    added = 0
    for group in sorted(os.listdir(PACK)):
        gdir = os.path.join(PACK, group)
        if not os.path.isdir(gdir):
            continue
        category = GROUP_CATEGORY.get(group, 'prop')
        for fn in sorted(os.listdir(gdir)):
            if not fn.endswith('.glb'):
                continue
            name = fn[:-4]
            if name in manifest:
                # Keep the original v4 asset intact; namespace the new one.
                name = f'kathmandu_{name}'
            if name in manifest:
                raise ValueError(f'Manifest collision: {name}')
            path = os.path.join(gdir, fn)
            tris, size, center = inspect_glb(path)
            rel = os.path.relpath(path, PUBLIC).replace(os.sep, '/')
            manifest[name] = {
                'file': rel,
                'category': category,
                'size_m': size,
                'center': center,
                'triangles': tris,
                'wheels': [],
                'animations': [],
            }
            added += 1
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=1)
        f.write('\n')
    print(f'Manifest: {original} v4 assets + {added} Kathmandu pack assets = {len(manifest)} entries')


if __name__ == '__main__':
    main()
