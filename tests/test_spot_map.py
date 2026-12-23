import pytest

from tests.helpers import ARKLOW, SEAPOINT
from wing_alert.coast import load_coast
from wing_alert.compass import working_slice, working_wind
from wing_alert.config import Spot
from wing_alert.spot_map import GAP, spot_map, spread

ENNEREILLY = Spot("ennereilly", "Ennereilly", 52.837, -6.105, 45, 225)
BUCKRONEY = Spot("buckroney", "Buckroney", 52.8462, -6.0931, 90, 248)


def test_fr_26_1_working_wind_in_words_goes_clockwise():
    assert working_wind(ARKLOW) == "NNW round through E to SSW"  # past north
    assert working_wind(BUCKRONEY) == "E round through S to WSW"


def test_fr_26_1_yellow_part_is_the_working_wind():
    assert working_slice(BUCKRONEY) == "M0 0L27.0 -0.0A27 27 0 0 1 -25.0 10.1Z"
    assert "0 1 1" in working_slice(ARKLOW)  # more than half the compass


def test_fr_26_1_map_marks_every_spot_with_seapoint_in_the_corner():
    drawing = spot_map(load_coast(), [ARKLOW, ENNEREILLY, BUCKRONEY, SEAPOINT])
    marks = {mark["id"]: mark for mark in drawing["marks"]}
    assert set(marks) == {"arklow", "ennereilly", "buckroney", "seapoint"}
    assert marks["seapoint"]["in_corner"] and "in_corner" not in marks["arklow"]
    assert marks["arklow"]["words"] == ["Arklow", "South Beach"]
    assert drawing["land"].startswith("M") and drawing["corner_land"] and drawing["piers"]


def test_fr_26_1_compasses_of_close_spots_do_not_touch():
    marks = spot_map(load_coast(), [ARKLOW, ENNEREILLY, BUCKRONEY])["marks"]
    heights = sorted(mark["compass_y"] for mark in marks)
    assert all(b - a >= GAP - 0.2 for a, b in zip(heights, heights[1:], strict=False))


def test_fr_26_1_crowded_neighbours_move_as_a_group():
    assert spread([100, 300, 310], 50) == pytest.approx([100, 280, 330])
    assert spread([300, 100, 130, 160], 50) == pytest.approx([300, 80, 130, 180])
    assert spread([], 50) == []
