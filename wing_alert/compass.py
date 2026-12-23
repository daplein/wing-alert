"""The wind that works at a spot, as a compass and in words (FR-26.1)."""

import math

from wing_alert.config import Spot
from wing_alert.scoring import compass_point

RADIUS = 27  # the yellow part, inside a rim of 30


def working_wind(spot: Spot) -> str:
    """W round through NNW to NNE"""
    middle = spot.direction_from + _span(spot) / 2
    first, through, last = (
        compass_point(degrees) for degrees in (spot.direction_from, middle, spot.direction_to)
    )
    return f"{first} round through {through} to {last}"


def working_slice(spot: Spot) -> str:
    """An SVG path around 0,0: clockwise from the first direction to the second."""
    start, end = _rim(spot.direction_from), _rim(spot.direction_to)
    large = int(_span(spot) > 180)
    return f"M0 0L{start}A{RADIUS} {RADIUS} 0 {large} 1 {end}Z"


def _span(spot: Spot) -> float:
    return (spot.direction_to - spot.direction_from) % 360


def _rim(degrees: float) -> str:
    angle = math.radians(degrees)
    return f"{RADIUS * math.sin(angle):.1f} {-RADIUS * math.cos(angle):.1f}"
