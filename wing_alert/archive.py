"""Save every run's forecast, scores and windows as plain JSON (FR-2.1)."""

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from wing_alert.config import Settings
from wing_alert.forecast import HourForecast, SpotForecast
from wing_alert.marine import SeaHour
from wing_alert.scoring import Window, find_windows, is_good_hour, rank
from wing_alert.shorebreak import rate_window
from wing_alert.tides import StationTides


class Archive:
    def __init__(self, root: Path) -> None:
        self._root = root

    def save(self, snapshot: dict[str, Any]) -> Path:
        issued = datetime.fromisoformat(snapshot["issued"])
        path = self._root / f"{issued:%Y/%m/%Y-%m-%dT%H}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(snapshot, indent=1, ensure_ascii=False) + "\n")
        return path


def build_snapshot(
    issued: datetime,
    forecasts: list[SpotForecast],
    settings: Settings,
    stations: dict[str, StationTides] | None = None,
) -> dict[str, Any]:
    """Windows here cover whole days (past hours included), unlike the alert."""
    start_of_day = issued.replace(hour=0, minute=0, second=0, microsecond=0)
    windows = [
        rate_window(window, forecast, settings)
        for forecast in forecasts
        for window in find_windows(forecast, settings, start_of_day)
    ]
    return {
        "issued": issued.isoformat(timespec="minutes"),
        "settings": vars(settings),
        "daylight": _daylight(forecasts),
        "windows": [_window(window) for window in rank(windows, settings)],
        "spots": [_spot(forecast, settings) for forecast in forecasts],
        "tide_stations": {key: _station(value) for key, value in (stations or {}).items()},
    }


def load_snapshots(root: Path) -> list[dict[str, Any]]:
    return [json.loads(path.read_text()) for path in sorted(root.glob("*/*/*.json"))]


def _daylight(forecasts: list[SpotForecast]) -> dict[str, dict[str, str]]:
    if not forecasts:
        return {}
    return {
        day.isoformat(): {
            "sunrise": light.sunrise.isoformat(timespec="minutes"),
            "sunset": light.sunset.isoformat(timespec="minutes"),
        }
        for day, light in forecasts[0].daylight.items()
    }


def _spot(forecast: SpotForecast, settings: Settings) -> dict[str, Any]:
    spot = forecast.spot
    return {
        "id": spot.id,
        "name": spot.name,
        "lat": spot.lat,
        "lon": spot.lon,
        "directions": [spot.direction_from, spot.direction_to],
        "sheltered": spot.sheltered,
        "tide_station": spot.tide_station,
        "hours": [
            {
                "time": hour.time.isoformat(timespec="minutes"),
                "wind": hour.wind,
                "gust": hour.gust,
                "direction": hour.direction,
                "good": is_good_hour(hour, spot, settings, forecast.daylight.get(hour.time.date())),
                **_weather(hour),
                **_sea(forecast.sea.get(hour.time)),
            }
            for hour in forecast.hours
        ],
        "tides": [
            {"time": tide.time.isoformat(timespec="minutes"), "kind": tide.kind}
            for tide in forecast.tides
        ],
    }


def _station(station: StationTides) -> dict[str, Any]:
    """Levels every 30 minutes are plenty for the chart (FR-6.3)."""
    return {
        "name": station.name,
        "levels": [
            [when.isoformat(timespec="minutes"), level]
            for when, level in station.levels
            if when.minute % 30 == 0
        ],
        "tides": [
            {"time": tide.time.isoformat(timespec="minutes"), "kind": tide.kind}
            for tide in station.tides
        ],
    }


def _weather(hour: HourForecast) -> dict[str, float]:
    """Temperature and sky, left out when Open-Meteo had none (FR-23.2)."""
    values = {"temperature": hour.temperature, "weather_code": hour.weather_code}
    return {name: value for name, value in values.items() if value is not None}


def _sea(sea: SeaHour | None) -> dict[str, float | None]:
    if sea is None:
        return {}
    return {"wave_height": sea.wave_height, "wave_period": sea.wave_period}


def _window(window: Window) -> dict[str, Any]:
    return {
        "spot": window.spot.id,
        "spot_name": window.spot.name,
        "date": window.date.isoformat(),
        "start": window.start.isoformat(timespec="minutes"),
        "end": window.end.isoformat(timespec="minutes"),
        "wind_min": round(window.wind_min),
        "wind_max": round(window.wind_max),
        "gust_max": round(window.gust_max),
        "direction": window.direction,
        "shore_break": window.shore_break,
        "shore_break_reason": window.shore_break_reason,
    }
