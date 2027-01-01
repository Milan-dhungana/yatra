import json
import tempfile
import unittest
from pathlib import Path

from build_basantapur_real import chunk_keys_for_points
from reindex_bundled_chunks import reindex_chunks


class ChunkCoverageTests(unittest.TestCase):
    def test_long_road_is_indexed_in_each_crossed_chunk(self):
        cells = chunk_keys_for_points([(-100, 25), (1100, 25)])
        self.assertEqual(cells, {(-1, 0), (0, 0), (1, 0), (2, 0)})

    def test_diagonal_corner_crossing_includes_touching_cells(self):
        cells = chunk_keys_for_points([(100, 100), (900, 900)])
        self.assertEqual(cells, {(0, 0), (1, 0), (0, 1), (1, 1)})

    def test_closed_building_footprint_covers_all_intersected_cells(self):
        cells = chunk_keys_for_points(
            [(400, 400), (600, 400), (600, 600), (400, 600), (400, 400)],
            closed=True,
        )
        self.assertEqual(cells, {(0, 0), (0, 1), (1, 0), (1, 1)})

    def test_concave_footprint_skips_empty_bbox_tiles(self):
        cells = chunk_keys_for_points(
            [
                (100, 100), (2100, 100), (2100, 2100), (1600, 2100),
                (1600, 600), (600, 600), (600, 2100), (100, 2100), (100, 100),
            ],
            closed=True,
        )
        self.assertNotIn((2, 2), cells)
        self.assertIn((0, 0), cells)
        self.assertIn((4, 4), cells)

    def test_single_point_is_assigned_to_its_chunk(self):
        self.assertEqual(chunk_keys_for_points([(-1, 501)]), {(-1, 1)})

    def test_existing_chunk_data_is_reindexed_by_geometry(self):
        road = {"id": 1, "pts": [[100, 25], [1100, 25]], "cls": "primary"}
        building = {
            "id": 2,
            "pts": [[450, 450], [550, 450], [550, 550], [450, 550], [450, 450]],
            "h": 9,
        }
        with tempfile.TemporaryDirectory() as temp_dir:
            chunks = Path(temp_dir) / "chunks"
            chunks.mkdir()
            (chunks.parent / "manifest.json").write_text(json.dumps({"counts": {"chunks": 1}}))
            signals_csv = chunks.parent / "signals.csv"
            signals_csv.write_text("@id;@lat;@lon\n3;27.7045;85.30845\n")
            (chunks / "2_0.json").write_text(json.dumps({
                "chunk": [2, 0],
                "roads": [road, road],
                "buildings": [building],
                "water": [],
                "landmarks": [],
                "signals": [],
            }))
            (chunks / "9_9.json").write_text(json.dumps({
                "chunk": [9, 9],
                "buildings": [],
                "roads": [],
                "water": [],
                "landmarks": [],
                "signals": [],
            }))

            report = reindex_chunks(chunks, signals_csv=signals_csv, write=True)

            self.assertEqual(report["features"]["roads"], 1)
            self.assertEqual(report["features"]["signals"], 1)
            self.assertEqual(report["placements"]["roads"], 3)
            self.assertEqual(report["placements"]["buildings"], 4)
            self.assertEqual(report["occupied_chunks"], 5)
            self.assertEqual(report["output_files"], 5)
            self.assertFalse((chunks / "9_9.json").exists())
            for key in ("0_0", "1_0", "2_0"):
                data = json.loads((chunks / f"{key}.json").read_text())
                self.assertEqual([feature["id"] for feature in data["roads"]], [1])
            self.assertEqual(
                json.loads((chunks / "2_0.json").read_text())["chunk"],
                [2, 0],
            )
            manifest = json.loads((chunks.parent / "manifest.json").read_text())
            self.assertEqual(manifest["counts"]["chunks"], 5)
            self.assertEqual(manifest["counts"]["traffic_signals"], 1)
            self.assertEqual(
                json.loads((chunks / "0_0.json").read_text())["signals"],
                [{"id": 3, "lon": 85.30845, "lat": 27.7045}],
            )


if __name__ == '__main__':
    unittest.main()
