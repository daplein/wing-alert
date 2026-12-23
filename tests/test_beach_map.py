from pathlib import Path

from wing_alert.beach_map import beach_map, load_beach_maps, with_signs
from wing_alert.coast import load_coast
from wing_alert.guides import read_guide

REPO = Path(__file__).parents[1]
MAPS = load_beach_maps(REPO / "config/spot_maps.yaml")
TOY = {
    "box": [[52.79, -6.15], [52.78, -6.14]],
    "pins": {
        "P1": {"at": [52.785, -6.145], "kind": "park", "go": [52.7, -6.1]},
        "1": {"at": [52.79, -6.15], "kind": "land"},
    },
    "labels": [{"text": "The Cove", "at": [52.785, -6.145]}],
    "lines": [{"kind": "rocks", "points": [[52.79, -6.15], [52.78, -6.14]]}],
}


def test_fr_26_3_the_map_fills_its_box():
    drawing = beach_map(TOY, load_coast())
    assert drawing["lines"][0]["path"].startswith("M0.0 0.0L640.0 ")
    assert drawing["pins"][0]["x"] == 320.0 and drawing["kinds"] == {"rocks"}
    assert drawing["roads"] == "" and drawing["rocks"] == []


def test_fr_26_3_table_rows_get_the_signs_of_the_map():
    row = "<tr>\n<td>{}</td>\n<td>Southerly</td>\n</tr>"
    parking = with_signs(row.format("P1"), TOY)
    assert '<span class="sign park">P1</span>' in parking
    assert "destination=52.7,-6.1" in parking and "Southerly <a" in parking
    landing = with_signs(row.format("1"), TOY)
    assert '<span class="sign land">1</span>' in landing and "<a" not in landing
    assert with_signs(row.format("P2"), TOY) == row.format("P2")


def test_fr_26_3_every_pin_is_explained_in_the_guide_and_on_the_map():
    for spot, config in MAPS.items():
        tables = "".join(s.html for s in read_guide(REPO / f"docs/spots/{spot}.md").sections)
        signed = with_signs(tables, config)
        drawing = beach_map(config, load_coast())
        for pin in drawing["pins"]:
            assert f">{pin['key']}</span></td>" in signed, (spot, pin["key"])
            assert 20 < pin["x"] < 620 and 20 < pin["y"] < drawing["height"] - 20


def test_fr_26_3_without_the_file_there_are_no_maps(tmp_path):
    assert load_beach_maps(tmp_path / "none.yaml") == {}
