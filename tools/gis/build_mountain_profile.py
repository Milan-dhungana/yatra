#!/usr/bin/env python3
"""Extract real Himalayan skyline profiles from Copernicus GLO-30 DEM tiles.

Usage: python tools/gis/build_mountain_profile.py --n27 /path/to/N27.tif \
       --n28 /path/to/N28.tif --out frontend/public/data/real/mountain_profiles.json
The small JSON output is a compressed silhouette profile; the 30 m source tiles
are not bundled with the game.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds


def read_profile(path: str, south: float, north: float, samples: int = 241) -> list[float]:
    with rasterio.open(path) as dataset:
        window = from_bounds(85.0, south, 86.0, north, dataset.transform)
        elevation = dataset.read(1, window=window, out_dtype="float32")
    profile = np.nanmax(np.where(elevation > -1000, elevation, np.nan), axis=0)
    indexes = np.linspace(0, len(profile) - 1, samples).round().astype(int)
    return [round(float(profile[index]), 1) for index in indexes]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--n27", required=True)
    parser.add_argument("--n28", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    result = {
        "source": "Copernicus DEM GLO-30 Public",
        "attribution": "Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014 and Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA",
        "longitude": [85.0, 86.0],
        "foothills": read_profile(args.n27, 27.65, 28.0),
        "himalaya": read_profile(args.n28, 28.5, 29.0),
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    print(f"Wrote {out}: {len(result['himalaya'])} samples per range")


if __name__ == "__main__":
    main()
