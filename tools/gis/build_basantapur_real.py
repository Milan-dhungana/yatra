#!/usr/bin/env python3
"""Build geographically-accurate Basantapur (Kathmandu) real-world assets.

Inputs
  --pbf   Nepal OSM PBF (Geofabrik: https://download.geofabrik.de/asia/nepal-latest.osm.pbf)
  --dem   Copernicus DEM GLO-30 DSM tile (public S3 bucket copernicus-dem-30m)
Outputs (frontend/public/data/real/)
  manifest.json, terrain.json, chunks/<cx>_<cz>.json  (500 m geographic chunks)
Also loads PostGIS tables osm_buildings/osm_roads/osm_water/osm_landmarks
when --pg-dsn is given (e.g. "host=/tmp/opencode/pgrun port=55432 user=milan dbname=postgres").

Honesty rules: heights/widths taken from OSM tags when present; every derived
value is flagged (height_source / width_source) and never presented as surveyed.
"""
import argparse, json, math, os, re, statistics, sys
from collections import defaultdict

ORIGIN = (85.30845, 27.7045)          # shared local tangent-plane origin in BasantapurWorld.tsx
METRES_PER_DEGREE = 111_320.0
COS_LAT = math.cos(math.radians(ORIGIN[1]))
# This is the exact lon/lat extent of the bundled Kathmandu OSM dataset. The
# Geofabrik PBF does not contain a Kathmandu Valley administrative relation,
# so this is intentionally described as a coverage crop, not an official edge.
BBOX = dict(min_lon=85.242748, max_lon=85.429859, min_lat=27.644454, max_lat=27.819797)
CHUNK = 500.0
ROAD_DEFAULTS = {
    'motorway': 9.0, 'motorway_link': 6.0, 'trunk': 9.0, 'trunk_link': 6.0,
    'primary': 8.0, 'primary_link': 5.0, 'secondary': 6.5, 'secondary_link': 4.5,
    'tertiary': 6.0, 'tertiary_link': 4.0, 'residential': 4.2, 'living_street': 3.5,
    'unclassified': 4.2, 'service': 4.2, 'track': 3.0, 'pedestrian': 2.4,
    'footway': 2.4, 'path': 2.4, 'cycleway': 2.4, 'steps': 1.8, 'bridleway': 2.4,
    'corridor': 2.0, 'crossing': 2.0,
}

def local(lon, lat):
    return ((lon - ORIGIN[0]) * METRES_PER_DEGREE * COS_LAT,
            -(lat - ORIGIN[1]) * METRES_PER_DEGREE)

def parse_num(v):
    if not v: return None
    m = re.search(r'-?\d+(?:[.,]\d+)?', str(v))
    if not m: return None
    try: return float(m.group(0).replace(',', '.'))
    except ValueError: return None

def parse_levels(v):
    n = parse_num(str(v).split(';')[0]) if v else None
    return n if (n is not None and 0 < n < 40) else None

def chunk_key(x, z):
    return (int(math.floor(x / CHUNK)), int(math.floor(z / CHUNK)))

def point_in_polygon(point, polygon):
    x, z = point
    inside = False
    for i, (ax, az) in enumerate(polygon):
        bx, bz = polygon[i - 1]
        dx, dz = bx - ax, bz - az
        cross = (x - ax) * dz - (z - az) * dx
        if abs(cross) <= 1e-8 and min(ax, bx) - 1e-8 <= x <= max(ax, bx) + 1e-8 and min(az, bz) - 1e-8 <= z <= max(az, bz) + 1e-8:
            return True
        if (az > z) != (bz > z) and x < (dx * (z - az) / dz) + ax:
            inside = not inside
    return inside

def segment_intersects_rect(start, end, min_x, min_z, max_x, max_z):
    x, z = start
    dx, dz = end[0] - x, end[1] - z
    t_min, t_max = 0.0, 1.0
    for p, q in (
        (-dx, x - min_x),
        (dx, max_x - x),
        (-dz, z - min_z),
        (dz, max_z - z),
    ):
        if abs(p) <= 1e-12:
            if q < 0:
                return False
            continue
        t = q / p
        if p < 0:
            t_min = max(t_min, t)
        else:
            t_max = min(t_max, t)
        if t_min > t_max:
            return False
    return True

def polygon_intersects_rect(points, min_x, min_z, max_x, max_z):
    if any(min_x <= x <= max_x and min_z <= z <= max_z for x, z in points):
        return True
    corners = ((min_x, min_z), (min_x, max_z), (max_x, min_z), (max_x, max_z))
    if any(point_in_polygon(corner, points) for corner in corners):
        return True
    return any(
        segment_intersects_rect(start, end, min_x, min_z, max_x, max_z)
        for start, end in zip(points, points[1:] + points[:1])
    )

def chunk_keys_for_points(points, closed=False):
    """Return chunk cells touched by a feature, including long segments between vertices."""
    if not points:
        return set()
    if closed:
        min_x = min(point[0] for point in points)
        max_x = max(point[0] for point in points)
        min_z = min(point[1] for point in points)
        max_z = max(point[1] for point in points)
        return {
            (cx, cz)
            for cx in chunk_range(min_x, max_x)
            for cz in chunk_range(min_z, max_z)
            if polygon_intersects_rect(
                points, cx * CHUNK, cz * CHUNK, (cx + 1) * CHUNK, (cz + 1) * CHUNK
            )
        }

    cells = set()
    for start, end in zip(points, points[1:]):
        x, z = start
        dx, dz = end[0] - x, end[1] - z
        cx, cz = chunk_key(x, z)
        end_cx, end_cz = chunk_key(*end)
        cells.add((cx, cz))
        step_x = (dx > 0) - (dx < 0)
        step_z = (dz > 0) - (dz < 0)
        t_delta_x = CHUNK / abs(dx) if dx else math.inf
        t_delta_z = CHUNK / abs(dz) if dz else math.inf
        next_x = (cx + (1 if step_x > 0 else 0)) * CHUNK
        next_z = (cz + (1 if step_z > 0 else 0)) * CHUNK
        t_max_x = (next_x - x) / dx if dx else math.inf
        t_max_z = (next_z - z) / dz if dz else math.inf
        while (cx, cz) != (end_cx, end_cz):
            if math.isclose(t_max_x, t_max_z, abs_tol=1e-12):
                cells.add((cx + step_x, cz))
                cells.add((cx, cz + step_z))
                cx += step_x
                cz += step_z
                t_max_x += t_delta_x
                t_max_z += t_delta_z
            elif t_max_x < t_max_z:
                cx += step_x
                t_max_x += t_delta_x
            else:
                cz += step_z
                t_max_z += t_delta_z
            cells.add((cx, cz))
    return cells or {chunk_key(*points[0])}

def chunk_range(minimum, maximum):
    return range(math.floor(minimum / CHUNK), math.floor(maximum / CHUNK) + 1)

def extract_osm(pbf):
    import osmium
    m = 0.004
    nodes = {}
    signals = {}
    relations = {}
    rel_member_ways = set()
    class NodeH(osmium.SimpleHandler):
        def node(self, n):
            if (BBOX['min_lon']-m <= n.location.lon <= BBOX['max_lon']+m and
                    BBOX['min_lat']-m <= n.location.lat <= BBOX['max_lat']+m):
                nodes[n.id] = (n.location.lon, n.location.lat)
                tags = {t.k: t.v for t in n.tags}
                if tags.get('highway') == 'traffic_signals' or tags.get('traffic_signals'):
                    signals[n.id] = { 'id': n.id, 'lon': n.location.lon, 'lat': n.location.lat, 'tags': tags }
    class RelH(osmium.SimpleHandler):
        def relation(self, r):
            tags = {t.k: t.v for t in r.tags}
            if tags.get('building') or tags.get('building:part'):
                members = [(mem.ref, mem.role) for mem in r.members if mem.type == 'w' and mem.role in ('outer', 'inner', '')]
                if members:
                    relations[r.id] = (tags, members)
                    rel_member_ways.update(ref for ref, _role in members)
    class WayH(osmium.SimpleHandler):
        def __init__(self): self.ways = []
        def way(self, w):
            ids = [nd.ref for nd in w.nodes]
            if not ids or not any(i in nodes for i in ids): return
            tags = {t.k: t.v for t in w.tags}
            if not tags and w.id not in rel_member_ways: return
            if w.id in rel_member_ways or tags:
                self.ways.append((w.id, ids, tags))
    for cls in (NodeH, RelH, WayH):
        h = cls()
        h.apply_file(pbf, locations=False)
        if isinstance(h, WayH): ways = h.ways
    print(f'nodes={len(nodes)} ways={len(ways)} relations={len(relations)}', file=sys.stderr)
    return nodes, ways, relations, signals

def relation_outer_rings(relations, ways, nodes):
    """Assemble closed OSM building-relation outer rings from member ways."""
    way_nodes = {wid: ids for wid, ids, _tags in ways}
    result = []
    for relation_id, (tags, members) in relations.items():
        pieces = [way_nodes[ref][:] for ref, role in members if role != 'inner' and ref in way_nodes and len(way_nodes[ref]) >= 2]
        rings = []
        while pieces:
            ring = pieces.pop()
            changed = True
            while changed and ring[0] != ring[-1]:
                changed = False
                for i, part in enumerate(pieces):
                    if ring[-1] == part[0]:
                        ring.extend(part[1:])
                    elif ring[-1] == part[-1]:
                        ring.extend(reversed(part[:-1]))
                    elif ring[0] == part[-1]:
                        ring = part[:-1] + ring
                    elif ring[0] == part[0]:
                        ring = list(reversed(part[1:])) + ring
                    else:
                        continue
                    pieces.pop(i)
                    changed = True
                    break
            if len(ring) >= 4 and ring[0] == ring[-1] and all(node_id in nodes for node_id in ring):
                rings.append(ring)
        for ring_index, ring in enumerate(rings):
            result.append((-(relation_id * 10 + ring_index + 1), ring, tags))
    return result

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pbf', default='/tmp/opencode/nepal-latest.osm.pbf')
    ap.add_argument('--dem', default='/tmp/opencode/Copernicus_DSM_COG_10_N27_00_E085_00_DEM.tif')
    ap.add_argument('--out', default='frontend/public/data/real')
    ap.add_argument('--pg-dsn', default='host=/tmp/opencode/pgrun port=55432 user=milan dbname=postgres')
    ap.add_argument('--skip-postgis', action='store_true')
    args = ap.parse_args()

    nodes, ways, relations, signals = extract_osm(args.pbf)
    relation_buildings = relation_outer_rings(relations, ways, nodes)
    relation_way_ids = {ref for _tags, members in relations.values() for ref, role in members if role != 'inner'}
    ways = [way for way in ways if way[0] not in relation_way_ids] + relation_buildings

    # ---- DEM: smoothed ground approximation (DSM -> median+gaussian), sampled bilinearly
    import rasterio
    from rasterio.windows import from_bounds
    from scipy import ndimage
    import numpy as np
    with rasterio.open(args.dem) as ds:
        win = from_bounds(BBOX['min_lon'], BBOX['min_lat'], BBOX['max_lon'], BBOX['max_lat'], ds.transform)
        arr = ds.read(1, window=win).astype('float64')
        tr = ds.window_transform(win)
        res_x, res_y = tr.a, -tr.e
        min_lon, max_lat = tr.c, tr.f
    arr = np.where(np.isfinite(arr), arr, np.nanmedian(arr[np.isfinite(arr)]))
    arr = ndimage.median_filter(arr, size=5)
    arr = ndimage.gaussian_filter(arr, sigma=1.5)
    rows, cols = arr.shape
    def dem_at(lon, lat):
        fx = (lon - min_lon) / res_x - 0.5; fy = (max_lat - lat) / res_y - 0.5
        fx = min(max(fx, 0), cols - 1.001); fy = min(max(fy, 0), rows - 1.001)
        x0, y0 = int(fx), int(fy); tx, ty = fx - x0, fy - y0
        return float((arr[y0, x0]*(1-tx) + arr[y0, x0+1]*tx)*(1-ty) + (arr[y0+1, x0]*(1-tx) + arr[y0+1, x0+1]*tx)*ty)
    origin_elev = dem_at(*ORIGIN)
    def rel_elev(lon, lat): return dem_at(lon, lat) - origin_elev

    # terrain.json on a 25 m grid over bbox (local coords, row 0 = minZ)
    min_x, min_z = local(BBOX['min_lon'], BBOX['max_lat']); max_x, max_z = local(BBOX['max_lon'], BBOX['min_lat'])
    tx0, tz0 = math.floor(min_x/25)*25, math.floor(min_z/25)*25
    tcols = int(math.ceil((max_x-tx0)/25))+1; trows = int(math.ceil((max_z-tz0)/25))+1
    heights = []
    for r in range(trows):
        for c in range(tcols):
            x, z = tx0 + c*25, tz0 + r*25
            lon = ORIGIN[0] + x/(METRES_PER_DEGREE*COS_LAT); lat = ORIGIN[1] - z/METRES_PER_DEGREE
            heights.append(round(rel_elev(lon, lat), 2))

    # ---- features
    buildings, roads, waters, landmarks = [], [], [], []
    def pts_of(ids):
        return [(nodes[i][0], nodes[i][1]) for i in ids if i in nodes]
    def centroid(pp):
        return (sum(p[0] for p in pp)/len(pp), sum(p[1] for p in pp)/len(pp))
    heights_by_type = defaultdict(list)
    raw_b = []
    for wid, ids, tags in ways:
        pp = pts_of(ids)
        if len(pp) < 2: continue
        clon, clat = centroid(pp)
        if not (BBOX['min_lon'] <= clon <= BBOX['max_lon'] and BBOX['min_lat'] <= clat <= BBOX['max_lat']):
            continue
        is_bld = bool(tags.get('building'))  # building:part-only ways excluded (would double-extrude parent)
        closed = len(ids) >= 4 and ids[0] == ids[-1]
        if is_bld and len(pp) >= 4:
            h = parse_num(tags.get('height')); lv = parse_levels(tags.get('building:levels'))
            if h and 2 < h < 120: rec = (h, 'osm_height')
            elif lv: rec = (min(lv*3.0, 60), 'osm_levels_x3.0')
            else: rec = (None, 'estimated')
            if rec[0]: heights_by_type[tags.get('building', 'yes')].append(rec[0])
            raw_b.append((wid, pp, tags, rec, lv, clon, clat))
        if tags.get('highway'):
            w = parse_num(tags.get('width'))
            if w and 0.8 < w < 40: wd, ws = w, 'osm_width'
            else: wd, ws = ROAD_DEFAULTS.get(tags['highway'], 3.6), 'class_default'
            roads.append(dict(id=wid, pts=[[round(x,1), round(z,1)] for x, z in (local(a,b) for a,b in pp)],
                              cls=tags['highway'], w=float(wd), ws=ws,
                              bridge=bool(tags.get('bridge') or tags.get('man_made')=='bridge'),
                              name=tags.get('name',''), lonlat=pp, clon=clon, clat=clat))
        wkind = None
        if tags.get('natural') == 'water' or tags.get('water'): wkind = 'water'
        elif tags.get('waterway'): wkind = 'waterway'
        if wkind:
            waters.append(dict(id=wid, pts=[[round(x,1), round(z,1)] for x, z in (local(a,b) for a,b in pp)],
                               closed=closed, kind=wkind, name=tags.get('name',''), lonlat=pp, clon=clon, clat=clat))
        if tags.get('name') and (tags.get('tourism') or tags.get('historic') or tags.get('amenity') in ('place_of_worship',)):
            landmarks.append(dict(id=wid, name=tags['name'],
                                  kind=tags.get('tourism') or tags.get('historic') or tags.get('amenity'),
                                  lon=round(clon,6), lat=round(clat,6),
                                  building=tags.get('building','')))
    all_h = [h for v in heights_by_type.values() for h in v] or [6.0]
    global_med = statistics.median(all_h); by_type_med = {k: statistics.median(v) for k, v in heights_by_type.items() if len(v) >= 10}
    for wid, pp, tags, (h, hs), lv, clon, clat in raw_b:
        if h is None:
            bt = tags.get('building', 'yes')
            if bt in by_type_med: h, hs = by_type_med[bt], 'median_by_type'
            else: h, hs = global_med, 'median_global'
        loc = [[round(x,1), round(z,1)] for x, z in (local(a,b) for a,b in pp)]
        cx = sum(p[0] for p in loc)/len(loc); cz = sum(p[1] for p in loc)/len(loc)
        buildings.append(dict(id=wid, pts=loc, h=round(float(min(max(h,2.5),60)),2), hs=hs,
                              be=round(rel_elev(clon, clat),2), bt=tags.get('building','yes'),
                              levels=lv, name=tags.get('name',''), tags=tags,
                              lonlat=pp, clon=clon, clat=clat))

    # ---- PostGIS
    pg_ok, pg_msg = False, 'skipped (--skip-postgis)'
    if not args.skip_postgis:
        try:
            import psycopg
            from shapely import wkt as _w  # noqa
            with psycopg.connect(args.pg_dsn) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT PostGIS_Version()")
                    pg_ver = cur.fetchone()[0]
                    cur.execute("DROP TABLE IF EXISTS osm_buildings, osm_roads, osm_water, osm_landmarks, processing_runs")
                    cur.execute("""CREATE TABLE osm_buildings(osm_id bigint PRIMARY KEY, building text, name text,
                        height_m double precision, height_source text, levels double precision, base_elev_m double precision,
                        geom geometry(Polygon,4326), geom_merc geometry(Polygon,3857))""")
                    cur.execute("""CREATE TABLE osm_roads(osm_id bigint PRIMARY KEY, highway text, name text,
                        width_m double precision, width_source text, bridge boolean,
                        geom geometry(LineString,4326), geom_merc geometry(LineString,3857))""")
                    cur.execute("""CREATE TABLE osm_water(osm_id bigint PRIMARY KEY, kind text, name text,
                        geom geometry(Geometry,4326), geom_merc geometry(Geometry,3857))""")
                    cur.execute("""CREATE TABLE osm_landmarks(osm_id bigint PRIMARY KEY, name text, kind text,
                        geom geometry(Point,4326), geom_merc geometry(Point,3857))""")
                    cur.execute("CREATE TABLE processing_runs(run_at timestamptz DEFAULT now(), source_pbf text, source_dem text, bbox text, origin_elev_m double precision)")
                    def lin_wkt(pp): return "LINESTRING(" + ", ".join(f"{a} {b}" for a, b in pp) + ")"
                    def poly_wkt(pp):
                        q = pp if (len(pp) > 1 and pp[0] == pp[-1]) else pp + [pp[0]]
                        return "POLYGON((" + ", ".join(f"{a} {b}" for a, b in q) + "))"
                    for b in buildings:
                        cur.execute("""INSERT INTO osm_buildings VALUES (%s,%s,%s,%s,%s,%s,%s,
                            ST_Transform(ST_GeomFromText(%s,4326),4326), ST_Transform(ST_GeomFromText(%s,4326),3857))""",
                            (b['id'], b['bt'], b['name'], b['h'], b['hs'], b['levels'], b['be']+origin_elev,
                             poly_wkt(b['lonlat']), poly_wkt(b['lonlat'])))
                    for r in roads:
                        cur.execute("""INSERT INTO osm_roads VALUES (%s,%s,%s,%s,%s,%s,
                            ST_GeomFromText(%s,4326), ST_Transform(ST_GeomFromText(%s,4326),3857))""",
                            (r['id'], r['cls'], r['name'], r['w'], r['ws'], r['bridge'], lin_wkt(r['lonlat']), lin_wkt(r['lonlat'])))
                    for w in waters:
                        g = poly_wkt(w['lonlat']) if w['closed'] else lin_wkt(w['lonlat'])
                        cur.execute("""INSERT INTO osm_water VALUES (%s,%s,%s,
                            ST_GeomFromText(%s,4326), ST_Transform(ST_GeomFromText(%s,4326),3857))""",
                            (w['id'], w['kind'], w['name'], g, g))
                    for lm in landmarks:
                        cur.execute("""INSERT INTO osm_landmarks VALUES (%s,%s,%s,
                            ST_GeomFromText(%s,4326), ST_Transform(ST_GeomFromText(%s,4326),3857))""",
                            (lm['id'], lm['name'], lm['kind'], f"POINT({lm['lon']} {lm['lat']})", f"POINT({lm['lon']} {lm['lat']})"))
                    cur.execute("CREATE INDEX ON osm_buildings USING GIST(geom); CREATE INDEX ON osm_roads USING GIST(geom); CREATE INDEX ON osm_water USING GIST(geom)")
                    cur.execute("INSERT INTO processing_runs(source_pbf, source_dem, bbox, origin_elev_m) VALUES (%s,%s,%s,%s)",
                                (os.path.basename(args.pbf), os.path.basename(args.dem), json.dumps(BBOX), origin_elev))
                conn.commit()
            pg_ok, pg_msg = True, f'PostGIS {pg_ver}'
        except Exception as e:
            pg_msg = f'PostGIS unavailable: {e}'

    # ---- chunk export (500 m local cells; features are included where geometry intersects)
    chunks = defaultdict(lambda: dict(buildings=[], roads=[], water=[], landmarks=[], signals=[]))
    for b in buildings:
        record = {k: b[k] for k in ('id','pts','h','hs','be','bt','name','tags') if k in b}
        for key in chunk_keys_for_points(b['pts'], closed=True):
            chunks[key]['buildings'].append(record)
    for r in roads:
        record = {k: r[k] for k in ('id','pts','cls','w','ws','bridge','name') if k in r}
        for key in chunk_keys_for_points(r['pts']):
            chunks[key]['roads'].append(record)
    for w in waters:
        record = {k: w[k] for k in ('id','pts','closed','kind','name') if k in w}
        for key in chunk_keys_for_points(w['pts'], closed=w['closed']):
            chunks[key]['water'].append(record)
    for lm in landmarks:
        key = chunk_key(*local(lm['lon'], lm['lat']))
        chunks[key]['landmarks'].append(lm)
    for signal in signals.values():
        key = chunk_key(*local(signal['lon'], signal['lat']))
        chunks[key]['signals'].append(signal)

    os.makedirs(f"{args.out}/chunks", exist_ok=True)
    for name in os.listdir(f"{args.out}/chunks"):
        if name.endswith('.json'):
            os.remove(f"{args.out}/chunks/{name}")
    for (cx, cz), data in sorted(chunks.items()):
        if not any(data.values()): continue
        with open(f"{args.out}/chunks/{cx}_{cz}.json", 'w') as f:
            json.dump(dict(chunk=[cx, cz], **data), f, separators=(',', ':'))

    hs_counts = defaultdict(int)
    for b in buildings: hs_counts[b['hs']] += 1
    manifest = dict(
        area='Kathmandu Valley OSM coverage crop (rectangle; source extent, not an administrative boundary)',
        boundary_type='rectangular crop from the bundled OSM dataset extent; no administrative Kathmandu Valley relation was present in the source PBF',
        bbox=BBOX, origin=list(ORIGIN), origin_elev_m=round(origin_elev, 2),
        chunk_m=CHUNK, grid_step_m=25, terrain_grid=[tcols, trows],
        sources=dict(osm='OpenStreetMap via Geofabrik nepal-latest.osm.pbf (ODbL)',
                     dem='Copernicus DEM GLO-30 DSM, tile N27E085 (smoothed median5+gaussian1.5 to approximate ground)'),
        postgis=pg_msg, postgis_ok=pg_ok,
        counts=dict(buildings=len(buildings), roads=len(roads), water=len(waters), landmarks=len(landmarks),
                    traffic_signals=len(signals), chunks=len(chunks)),
        height_sources=dict(hs_counts),
        height_note='osm_height/osm_width are surveyed tags; osm_levels_x3.0, median_* and class_default are estimates (see per-feature source flags).',
        attribution='© OpenStreetMap contributors (ODbL) · Copernicus DEM GLO-30',
    )
    with open(f"{args.out}/terrain.json", 'w') as f:
        json.dump(dict(origin=list(ORIGIN), originElev=round(origin_elev,2), minX=tx0, minZ=tz0, step=25,
                       cols=tcols, rows=trows, heights=heights), f, separators=(',', ':'))
    with open(f"{args.out}/manifest.json", 'w') as f:
        json.dump(manifest, f, indent=1)
    print(json.dumps(manifest['counts']), dict(hs_counts), f"originElev={origin_elev:.2f}", pg_msg)

if __name__ == '__main__':
    main()
