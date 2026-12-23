"""The day in words, for the picture on the day page (FR-24.4)."""

from typing import Any

from wing_alert.scoring import compass_point, mean_direction

NAMES = {"N": "north", "E": "east", "S": "south", "W": "west"}
AIR = {
    "clear": "clear",
    "cloudy": "cloudy",
    "rain": "wet",
    "storm": "stormy",
    "snow": "snowy",
}
MIDDAY = range(10, 16)


def day_in_words(snapshot: dict[str, Any], day: str, summary: dict[str, Any]) -> str:
    best = summary["best"]
    wind = _window_wind(best) if best else why_no_wing(snapshot, day)
    return " ".join(part for part in (wind, _air(summary["weather"])) if part)


def compass_words(point: str) -> str:
    """SSW -> south-southwest, NE -> northeast."""
    if len(point) == 3:
        return f"{NAMES[point[0]]}-{compass_words(point[1:])}"
    return "".join(NAMES[letter] for letter in point)


def why_no_wing(snapshot: dict[str, Any], day: str) -> str:
    """Why no spot has a window, from the middle of the day at every spot."""
    hours = [
        hour
        for spot in snapshot["spots"]
        for hour in spot["hours"]
        if hour["time"][:10] == day and int(hour["time"][11:13]) in MIDDAY
    ]
    if not hours:
        return "There's no midday forecast for this day."
    settings = snapshot["settings"]
    winds, gusts = [h["wind"] for h in hours], [h["gust"] for h in hours]
    if max(winds) < settings["min_wind"]:
        return f"Not enough wind: {_knots(int(max(winds)))} at most."  # 9.7 isn't 10
    if all(h["wind"] > settings["max_wind"] or h["gust"] > settings["max_gust"] for h in hours):
        return f"Too much wind: gusts to {round(max(gusts))} knots."
    point = compass_point(mean_direction([hour["direction"] for hour in hours]))
    return (
        f"{_range(min(winds), max(winds))} from the {compass_words(point)}, "
        "but no spot is good for long enough."
    )


def _window_wind(best: dict[str, Any]) -> str:
    wind = _range(best["wind_min"], best["wind_max"])
    return f"{wind} from the {compass_words(best['direction'])}, gusts to {best['gust']}."


def _air(weather: dict[str, Any] | None) -> str:
    if not weather:
        return ""
    sky, temperature = AIR.get(weather["sky"] or ""), weather["temperature"]
    if temperature is None:
        return f"{sky.capitalize()}." if sky else ""
    return f"{temperature}° and {sky}." if sky else f"{temperature}°."


def _range(low: float, high: float) -> str:
    low, high = round(low), round(high)
    return _knots(high) if low == high else f"{low} to {_knots(high)}"


def _knots(wind: float) -> str:
    return f"{round(wind)} knot{'' if round(wind) == 1 else 's'}"
