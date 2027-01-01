#!/usr/bin/env python3
"""Reindex bundled OSM feature chunks without requiring the original source files."""
import argparse
import csv
import json
import os
import tempfile
from collections import defaultdict
from pathlib import Path

from build_basantapur_real import chunk_key, chunk_keys_for_points, local

CATEGORIES = ("buildings", "roads", "water", "landmarks", "signals")
SIGNAL_SOURCE = (
    "OpenStreetMap Overpass API, node[highway=traffic_signals] within the bundled "
    "coverage bbox; queried 2027-01-01 (ODbL)"
)


def _chunk_keys(category, feature):
    if category in ("buildings", "roads", "water"):
        points = feature.get("pts")
        if not isinstance(points, list) or not points:
            raise ValueError(f"{category} feature {feature.get('id')} has no geometry")
        closed = category == "buildings" or (category == "water" and feature.get("closed", False))
        return chunk_keys_for_points(points, closed=closed)
    if category in ("landmarks", "signals"):
        if "lon" not in feature or "lat" not in feature:
            raise ValueError(f"{category} feature {feature.get('id')} has no coordinates")
        return {chunk_key(*local(feature["lon"], feature["lat"]))}
    raise ValueError(f"Unknown feature category: {category}")


def reindex_chunks(chunks_dir, *, signals_csv=None, write=False):
    """Distribute each bundled feature to all tiles touched by its geometry."""
    chunks_dir = Path(chunks_dir)
    files = sorted(chunks_dir.glob("*.json"))
    if not files:
        raise ValueError(f"No chunk JSON files found in {chunks_dir}")

    original = {}
    features = {category: {} for category in CATEGORIES}
    targets = {category: defaultdict(set) for category in CATEGORIES}

    for path in files:
        try:
            cx, cz = (int(value) for value in path.stem.split("_"))
        except ValueError as error:
            raise ValueError(f"Invalid chunk filename: {path.name}") from error
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("chunk") != [cx, cz]:
            raise ValueError(f"Chunk coordinates do not match filename: {path.name}")
        original[(cx, cz)] = data

        for category in CATEGORIES:
            for feature in data.get(category, []):
                feature_id = feature.get("id")
                if feature_id is None:
                    raise ValueError(f"{category} feature in {path.name} has no id")
                previous = features[category].get(feature_id)
                if previous is not None and previous != feature:
                    raise ValueError(f"Conflicting {category} feature id {feature_id}")
                features[category].setdefault(feature_id, feature)

    if signals_csv:
        with open(signals_csv, newline="", encoding="utf-8") as stream:
            reader = csv.DictReader(stream, delimiter=";")
            required_columns = {"@id", "@lat", "@lon"}
            if not reader.fieldnames or not required_columns.issubset(reader.fieldnames):
                raise ValueError(f"{signals_csv} must contain @id, @lat and @lon columns")
            for row in reader:
                feature = {
                    "id": int(row["@id"]),
                    "lon": float(row["@lon"]),
                    "lat": float(row["@lat"]),
                }
                previous = features["signals"].get(feature["id"])
                if previous is not None:
                    if abs(previous["lon"] - feature["lon"]) > 0.00001 or abs(previous["lat"] - feature["lat"]) > 0.00001:
                        raise ValueError(f"Conflicting signal coordinates for OSM node {feature['id']}")
                    feature = {**previous, **feature}
                features["signals"][feature["id"]] = feature

    for category, items in features.items():
        for feature_id, feature in items.items():
            for key in _chunk_keys(category, feature):
                targets[category][feature_id].add(key)

    all_keys = set(original)
    target_features = {
        category: defaultdict(list) for category in CATEGORIES
    }
    for category in CATEGORIES:
        for feature_id, keys in targets[category].items():
            all_keys.update(keys)
            for key in keys:
                target_features[category][key].append((feature_id, features[category][feature_id]))

    changed = {}
    occupied_keys = set()
    for key in sorted(all_keys):
        data = dict(original.get(key, {"chunk": list(key)}))
        data["chunk"] = list(key)
        for category in CATEGORIES:
            incoming = target_features[category].get(key, [])
            if incoming:
                occupied_keys.add(key)
            target_ids = {feature_id for feature_id, _ in incoming}
            rows = []
            seen = set()
            for feature in data.get(category, []):
                feature_id = feature["id"]
                if feature_id in target_ids and feature_id not in seen:
                    rows.append(feature)
                    seen.add(feature_id)
            for feature_id, feature in incoming:
                if feature_id not in seen:
                    rows.append(feature)
                    seen.add(feature_id)
            if category in data or rows:
                data[category] = rows
        if data != original.get(key):
            changed[key] = data

    removable_keys = {
        key for key in all_keys - occupied_keys
        if set(original.get(key, {"chunk": list(key)})).issubset({"chunk", *CATEGORIES})
    }
    output_keys = all_keys - removable_keys
    manifest_path = chunks_dir.parent / "manifest.json"
    manifest_changed = False
    manifest = None
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        counts = manifest.setdefault("counts", {})
        manifest_changed = counts.get("chunks") != len(output_keys)
        if manifest_changed:
            counts["chunks"] = len(output_keys)
        if "traffic_signals" in counts or signals_csv:
            signal_count = len(features["signals"])
            manifest_changed |= counts.get("traffic_signals") != signal_count
            counts["traffic_signals"] = signal_count
        if signals_csv:
            sources = manifest.setdefault("sources", {})
            manifest_changed |= sources.get("osm_signals") != SIGNAL_SOURCE
            sources["osm_signals"] = SIGNAL_SOURCE

    if write:
        for (cx, cz), data in changed.items():
            if (cx, cz) in removable_keys:
                continue
            path = chunks_dir / f"{cx}_{cz}.json"
            fd, temp_path = tempfile.mkstemp(prefix=f".{path.name}.", dir=chunks_dir)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as stream:
                    json.dump(data, stream, separators=(",", ":"))
                os.replace(temp_path, path)
            finally:
                if os.path.exists(temp_path):
                    os.unlink(temp_path)
        for cx, cz in removable_keys:
            path = chunks_dir / f"{cx}_{cz}.json"
            if path.exists():
                path.unlink()
        if manifest_changed:
            fd, temp_path = tempfile.mkstemp(prefix=f".{manifest_path.name}.", dir=manifest_path.parent)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as stream:
                    json.dump(manifest, stream, indent=1)
                os.replace(temp_path, manifest_path)
            finally:
                if os.path.exists(temp_path):
                    os.unlink(temp_path)

    return {
        "files": len(files),
        "output_files": len(output_keys),
        "occupied_chunks": len(occupied_keys),
        "features": {category: len(items) for category, items in features.items()},
        "placements": {
            category: sum(len(keys) for keys in category_targets.values())
            for category, category_targets in targets.items()
        },
        "changed_chunks": len(changed),
        "manifest_changed": manifest_changed,
        "write": write,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chunks", default="frontend/public/data/real/chunks")
    parser.add_argument("--signals-csv", help="optional OSM traffic-signal export (semicolon-delimited)")
    parser.add_argument("--write", action="store_true", help="replace bundled chunks (default: report only)")
    args = parser.parse_args()
    print(json.dumps(reindex_chunks(args.chunks, signals_csv=args.signals_csv, write=args.write), sort_keys=True))


if __name__ == "__main__":
    main()
