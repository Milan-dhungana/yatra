import unittest

from build_basantapur_real import chunk_keys_for_points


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

    def test_single_point_is_assigned_to_its_chunk(self):
        self.assertEqual(chunk_keys_for_points([(-1, 501)]), {(-1, 1)})


if __name__ == '__main__':
    unittest.main()
