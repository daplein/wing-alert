"""One small JSON file per day: its best window and weather (FR-23.3, FR-23.4)."""

from typing import Any

FALLBACK_SPOT = "brittas"
FALLBACK_HOURS = range(10, 16)  # 10:00 to 16:00
FALLBACK_HOUR = 12
SNOW = {71, 72, 73, 74, 75, 76, 77, 85, 86}


def day_summary(snapshot: dict[str, Any], day: str) -> dict[str, Any]:
    best = next((window for window in snapshot["windows"] if window["date"] == day), None)
    return {
        "date": day,
        "issued": snapshot["issued"],
        "best": best_window(best),
        "weather": _weather(snapshot, day, best),
    }


def sky(code: int | None) -> str | None:
    """WMO weather code in one word: https://open-meteo.com/en/docs"""
    if code is None:
        return None
    if code >= 95:
        return "storm"
    if code in SNOW:
        return "snow"
    if code >= 51:
        return "rain"
    return "clear" if code <= 1 else "cloudy"


def best_window(window: dict[str, Any] | None) -> dict[str, Any] | None:
    if window is None:
        return None
    return {
        "spot": window["spot"],
        "name": window["spot_name"],
        "start": window["start"][11:],
        "end": window["end"][11:],
        "wind_min": window["wind_min"],
        "wind_max": window["wind_max"],
        "gust": window["gust_max"],
        "direction": window["direction"],
        "shore_break": window.get("shore_break") or 0,
        "shore_break_reason": window.get("shore_break_reason") or "",
    }


def _weather(snapshot: dict[str, Any], day: str, best: dict | None) -> dict[str, Any] | None:
    spot = _spot(snapshot, best["spot"] if best else FALLBACK_SPOT)
    hours = _hours(spot, day, best)
    if not hours:
        return None
    middle = _middle(hours, best)
    gust = max(hour["gust"] for hour in hours)
    waves = [hour["wave_height"] for hour in hours if hour.get("wave_height") is not None]
    temperature = middle.get("temperature")
    stormy = gust > snapshot["settings"]["max_gust"]
    return {
        "spot": spot["id"],
        "at": middle["time"][11:],
        "temperature": None if temperature is None else round(temperature),
        "sky": "storm" if stormy else sky(middle.get("weather_code")),
        "wind": round(sum(hour["wind"] for hour in hours) / len(hours)),
        "gust": round(gust),
        "waves": max(waves, default=None),
    }


def _spot(snapshot: dict[str, Any], spot_id: str) -> dict[str, Any]:
    spots = snapshot["spots"]
    return next((spot for spot in spots if spot["id"] == spot_id), spots[0])


def _hours(spot: dict[str, Any], day: str, best: dict | None) -> list[dict[str, Any]]:
    hours = [hour for hour in spot["hours"] if hour["time"][:10] == day]
    if best:
        return [hour for hour in hours if best["start"] <= hour["time"] < best["end"]]
    return [hour for hour in hours if int(hour["time"][11:13]) in FALLBACK_HOURS] or hours


def _middle(hours: list[dict[str, Any]], best: dict | None) -> dict[str, Any]:
    if best:
        return hours[len(hours) // 2]
    return min(hours, key=lambda hour: abs(int(hour["time"][11:13]) - FALLBACK_HOUR))
