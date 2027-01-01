"""Extract and register the supplied Nepal asset packs with Yatra."""
from __future__ import annotations

import json
import os
import re
import struct
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PUBLIC = os.path.join(ROOT, "frontend", "public", "models", "yatra")
MANIFEST = os.path.join(PUBLIC, "manifest.json")
PACK_DIR = os.path.join(PUBLIC, "nepal-pack")
DOWNLOADS = os.path.expanduser("~/Downloads")
LIGHT_ZIP = os.path.join(DOWNLOADS, "Nepal pack light (1).zip")
FULL_ZIP = os.path.join(DOWNLOADS, "Nepal pack full shops people streets vehicles (2).zip")
BUILDING_ZIP = os.path.join(DOWNLOADS, "Nepal pack full buildings (1).zip")

CATEGORIES = {
    "A Newari architecture": "building",
    "B Modern buildings": "building",
    "C Shops": "prop",
    "D People": "person",
    "E Street environment": "prop",
    "F Cultural landmarks": "landmark",
    "G Vehicles": "car",
}


def slug(value: str) -> str:
    value = os.path.splitext(value)[0]
    value = re.sub(r"^\d+\s+", "", value)
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")


def inspect_glb(path: str) -> tuple[int, list[float], list[float], list[str]]:
    with open(path, "rb") as f:
        magic, version, length = struct.unpack("<III", f.read(12))
        if magic != 0x46546C67 or version != 2:
            raise ValueError(f"Invalid GLB: {path}")
        clen, ctype = struct.unpack("<II", f.read(8))
        if ctype != 0x4E4F534A:
            raise ValueError(f"Missing JSON chunk: {path}")
        gltf = json.loads(f.read(clen))

    tris = 0
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            pos = gltf["accessors"][prim["attributes"]["POSITION"]]
            tris += (gltf["accessors"][prim["indices"]]["count"] // 3) if "indices" in prim else pos["count"] // 3
            if "min" in pos:
                for i in range(3):
                    mins[i] = min(mins[i], pos["min"][i])
                    maxs[i] = max(maxs[i], pos["max"][i])
    if not tris:
        raise ValueError(f"Empty geometry: {path}")

    size = [round(maxs[i] - mins[i], 3) for i in range(3)]
    center = [round((maxs[i] + mins[i]) / 2, 3) for i in range(3)]
    wheels = [
        node["name"]
        for node in gltf.get("nodes", [])
        if re.match(r"wheel(_|$)|wheel(f|r)", node.get("name", ""), re.I)
    ]
    return tris, size, center, wheels


def extract_variant(archive: str, variant: str) -> dict[str, str]:
    found: dict[str, str] = {}
    prefix = f"Nepal asset pack/{variant}/"
    with zipfile.ZipFile(archive) as zf:
        for member in zf.namelist():
            if not member.startswith(prefix) or not member.lower().endswith(".glb"):
                continue
            category_name = member[len(prefix):].split("/", 1)[0]
            filename = os.path.basename(member)
            name = f"nepal_{variant}_{slug(filename)}"
            dest_dir = os.path.join(PACK_DIR, variant, slug(category_name))
            os.makedirs(dest_dir, exist_ok=True)
            dest = os.path.join(dest_dir, filename)
            with zf.open(member) as src, open(dest, "wb") as dst:
                dst.write(src.read())
            found[name] = dest
    return found


def main() -> None:
    os.makedirs(PACK_DIR, exist_ok=True)
    assets: dict[str, tuple[str, str]] = {}

    for archive in (LIGHT_ZIP, FULL_ZIP, BUILDING_ZIP):
        if not os.path.exists(archive):
            raise FileNotFoundError(archive)

    for archive in (LIGHT_ZIP,):
        # Light files cover people, streets, shops, landmarks, buildings and vehicles.
        with zipfile.ZipFile(archive) as zf:
            for member in zf.namelist():
                if "/light/" not in member or not member.lower().endswith(".glb"):
                    continue
                category_name = member.rsplit("/light/", 1)[1].split("/", 1)[0]
                filename = os.path.basename(member)
                dest_dir = os.path.join(PACK_DIR, "light", slug(category_name))
                os.makedirs(dest_dir, exist_ok=True)
                dest = os.path.join(dest_dir, filename)
                with zf.open(member) as src, open(dest, "wb") as dst:
                    dst.write(src.read())
                name = f"nepal_light_{slug(filename)}"
                assets[name] = (dest, category_name)

    for archive in (FULL_ZIP, BUILDING_ZIP):
        with zipfile.ZipFile(archive) as zf:
            for member in zf.namelist():
                if "/full/" not in member or not member.lower().endswith(".glb"):
                    continue
                category_name = member.rsplit("/full/", 1)[1].split("/", 1)[0]
                filename = os.path.basename(member)
                dest_dir = os.path.join(PACK_DIR, "full", slug(category_name))
                os.makedirs(dest_dir, exist_ok=True)
                dest = os.path.join(dest_dir, filename)
                with zf.open(member) as src, open(dest, "wb") as dst:
                    dst.write(src.read())
                name = f"nepal_full_{slug(filename)}"
                assets[name] = (dest, category_name)

    with open(MANIFEST, encoding="utf-8") as f:
        manifest = json.load(f)
    manifest = {name: entry for name, entry in manifest.items() if not name.startswith("nepal_")}

    added = 0
    for name, (path, category_name) in sorted(assets.items()):
        if name in manifest:
            continue
        tris, size, center, wheels = inspect_glb(path)
        rel = os.path.relpath(path, PUBLIC).replace(os.sep, "/")
        manifest[name] = {
            "file": rel,
            "category": CATEGORIES.get(category_name, "prop"),
            "size_m": size,
            "center": center,
            "triangles": tris,
            "wheels": wheels,
            "animations": [],
        }
        added += 1

    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
        f.write("\n")
    print(f"Registered {added} new Nepal pack assets; manifest has {len(manifest)} entries")


if __name__ == "__main__":
    main()
