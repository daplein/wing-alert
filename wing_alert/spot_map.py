"""The map of the spots, each with its compass out at sea (FR-26.1)."""

import math
from dataclasses import dataclass
from typing import Any

from wing_alert.coast import Coast, Point
from wing_alert.compass import working_slice, working_wind
from wing_alert.config import Spot

OUT_TO_SEA = 92  # from the beach to its compass
GAP = 88  # least distance between compasses down the coast


@dataclass(frozen=True)
class Frame:
    """A box on the drawing, and the place on the coast at its top left corner."""

    lon: float
    lat: float
    x: float
    y: float
    w: float
    h: float
    scale: float

    def place(self, point: Point) -> Point:
        across = self.scale * math.cos(math.radians(self.lat - 0.12))
        lon, lat = point
        return self.x + (lon - self.lon) * across, self.y + (self.lat - lat) * self.scale

    def clamp(self, point: Point, margin: float = 40) -> Point:
        x = min(max(point[0], self.x - margin), self.x + self.w + margin)
        y = min(max(point[1], self.y - margin), self.y + self.h + margin)
        return x, y

    def reaches(self, points: list[Point], margin: float = 0) -> bool:
        xs, ys = [x for x, _ in points], [y for _, y in points]
        across = max(xs) >= self.x - margin and min(xs) <= self.x + self.w + margin
        return across and max(ys) >= self.y - margin and min(ys) <= self.y + self.h + margin


COAST = Frame(-6.24, 53.01, 0, 0, 640, 640, 2560)  # Wicklow Harbour to Arklow
CORNER = Frame(-6.182, 53.3165, 14, 14, 232, 162, 5300)  # Seapoint, 40 km north


def spot_map(coast: Coast, spots: list[Spot]) -> dict[str, Any]:
    """What spots.html draws: land, harbour piers and one mark per spot."""
    north = [spot for spot in spots if spot.lat > COAST.lat]
    south = [spot for spot in spots if spot.lat <= COAST.lat]
    return {
        "land": land_path(COAST, coast),
        "corner": CORNER,
        "corner_land": land_path(CORNER, coast),
        "piers": shore_path(CORNER, coast),
        "marks": [_corner_mark(spot) for spot in north] + _coast_marks(south),
    }


def spread(positions: list[float], gap: float) -> list[float]:
    """The nearest places at least `gap` apart; crowded neighbours move as a group."""
    order = sorted(range(len(positions)), key=positions.__getitem__)
    groups: list[list[float]] = []  # each group's members, as if the gaps were taken out
    for rank, index in enumerate(order):
        groups.append([positions[index] - rank * gap])
        while len(groups) > 1 and _mean(groups[-2]) > _mean(groups[-1]):
            crowded = groups.pop()
            groups[-1].extend(crowded)
    settled = [_mean(group) for group in groups for _ in group]
    placed = [0.0] * len(positions)
    for rank, index in enumerate(order):
        placed[index] = settled[rank] + rank * gap
    return placed


def _mean(values: list[float]) -> float:
    return sum(values) / len(values)


def _coast_marks(spots: list[Spot]) -> list[dict[str, Any]]:
    beaches = [COAST.place((spot.lon, spot.lat)) for spot in spots]
    heights = spread([y for _, y in beaches], GAP)
    return [
        _mark(spot, beach, (beach[0] + OUT_TO_SEA, height), spot.name.split(" ", 1))
        for spot, beach, height in zip(spots, beaches, heights, strict=True)
    ]


def _corner_mark(spot: Spot) -> dict[str, Any]:
    x, y = CORNER.place((spot.lon, spot.lat))
    return _mark(spot, (x, y), (x, y - 58), [spot.name]) | {"in_corner": True}


def _mark(spot: Spot, beach: Point, compass: Point, words: list[str]) -> dict[str, Any]:
    return {
        "id": spot.id,
        "name": spot.name,
        "words": words,
        "x": round(beach[0], 1),
        "y": round(beach[1], 1),
        "compass_x": round(compass[0], 1),
        "compass_y": round(compass[1], 1),
        "slice": working_slice(spot),
        "works_from": working_wind(spot),
    }


def land_path(frame: Frame, coast: Coast) -> str:
    shapes = ([frame.place(point) for point in shape] for shape in coast.land)
    return "".join(
        line_path([frame.clamp(point) for point in shape]) + "Z"
        for shape in shapes
        if frame.reaches(shape)
    )


def shore_path(frame: Frame, coast: Coast) -> str:
    lines = ([frame.place(point) for point in line] for line in coast.lines)
    return "".join(line_path(line) for line in lines if frame.reaches(line, margin=20))


def line_path(points: list[Point]) -> str:
    """Points that round to the same place are drawn once, which keeps the page small."""
    places = [f"{x:.1f} {y:.1f}" for x, y in points]
    kept = [place for i, place in enumerate(places) if i == 0 or place != places[i - 1]]
    return "M" + "L".join(kept)
