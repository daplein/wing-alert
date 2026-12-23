"""The drawn map in a spot's guide: parking, landing, rocks (FR-26.3)."""

import math
import re
from pathlib import Path
from typing import Any

import yaml

from wing_alert.coast import Coast
from wing_alert.spot_map import Frame, land_path, line_path

WIDTH = 640
CONTEXT = ("roads", "piers", "sand", "green")
Place = list[float]  # [lat, lon], as in the config


def load_beach_maps(path: Path) -> dict[str, dict[str, Any]]:
    return yaml.safe_load(path.read_text()) if path.exists() else {}


def beach_map(config: dict[str, Any], coast: Coast) -> dict[str, Any]:
    """What _beachmap.html draws, in the drawing's own units."""
    frame = _frame(*config["box"])
    return {
        "height": round(frame.h),
        "land": land_path(frame, coast),
        **{name: "".join(_line(frame, way) for way in config.get(name, [])) for name in CONTEXT},
        "rocks": [_spot(frame, place) for place in config.get("rocks", [])],
        "lines": [
            {"kind": line["kind"], "path": _line(frame, line["points"])} for line in config["lines"]
        ],
        "kinds": {line["kind"] for line in config["lines"]},
        "labels": [{**label, **_spot(frame, label["at"])} for label in config["labels"]],
        "pins": [_pin(frame, key, pin) for key, pin in config["pins"].items()],
    }


def with_signs(html: str, config: dict[str, Any]) -> str:
    """Table rows that start with a pin's key get its sign, and parking its directions."""
    for key, pin in config["pins"].items():
        row = re.compile(rf"<td>{re.escape(key)}</td>\s*<td>(.*?)</td>", re.S)
        link = f'href="{directions(pin)}" aria-label="Directions to {key}"'
        go = f' <a class="go" {link}>Directions</a>'
        sign = f'<td><span class="sign {pin["kind"]}">{key}</span></td><td>\\1'
        html = row.sub(sign + (go if pin["kind"] == "park" else "") + "</td>", html)
    return html


def directions(pin: dict[str, Any]) -> str:
    place = pin.get("go", pin["at"])
    return f"https://www.google.com/maps/dir/?api=1&amp;destination={place[0]},{place[1]}"


def _frame(top_left: Place, bottom_right: Place) -> Frame:
    (north, west), (south, east) = top_left, bottom_right
    scale = WIDTH / ((east - west) * math.cos(math.radians(north - 0.12)))
    return Frame(west, north, 0, 0, WIDTH, (north - south) * scale, scale)


def _line(frame: Frame, places: list[Place]) -> str:
    return line_path([frame.place((lon, lat)) for lat, lon in places])


def _spot(frame: Frame, place: Place) -> dict[str, float]:
    x, y = frame.place((place[1], place[0]))
    return {"x": round(x, 1), "y": round(y, 1)}


def _pin(frame: Frame, key: str, pin: dict[str, Any]) -> dict[str, Any]:
    return {"key": key, "kind": pin["kind"], **_spot(frame, pin["at"])}
