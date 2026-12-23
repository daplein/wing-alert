"""Hourly wind forecast per spot from Open-Meteo (FR-1.2, FR-1.8)."""

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import TYPE_CHECKING, Any

import httpx

from wing_alert.config import Spot

if TYPE_CHECKING:
    from wing_alert.marine import SeaHour
    from wing_alert.tides import Tide

HOURLY = (
    "wind_speed_10m",
    "wind_gusts_10m",
    "wind_direction_10m",
    "temperature_2m",
    "weather_code",
)


class ForecastError(Exception):
    """The forecast could not be fetched or read."""


@dataclass(frozen=True)
class HourForecast:
    time: datetime  # local Europe/Dublin time, naive
    wind: float
    gust: float
    direction: float
    temperature: float | None = None  # °C, only for the picture (FR-23.2)
    weather_code: int | None = None


@dataclass(frozen=True)
class Daylight:
    sunrise: datetime
    sunset: datetime


@dataclass(frozen=True)
class SpotForecast:
    spot: Spot
    hours: list[HourForecast]
    daylight: dict[date, Daylight]
    sea: dict[datetime, "SeaHour"] = field(default_factory=dict)
    tides: list["Tide"] = field(default_factory=list)


class OpenMeteoClient:
    # https://open-meteo.com/en/docs
    URL = "https://api.open-meteo.com/v1/forecast"
    ATTEMPTS = 2

    def __init__(self, http: httpx.Client, days: int = 2) -> None:
        self._http = http
        self._days = days

    def fetch(self, spot: Spot) -> SpotForecast:
        data = self._get_with_retry(self._params(spot))
        try:
            return parse_forecast(spot, data)
        except (KeyError, TypeError, ValueError) as error:
            raise ForecastError(f"{spot.id}: unexpected forecast format ({error})") from error

    def _params(self, spot: Spot) -> dict[str, Any]:
        latitude, longitude = spot.wind_point
        return {
            "latitude": latitude,
            "longitude": longitude,
            "hourly": ",".join(HOURLY),
            "daily": "sunrise,sunset",
            "wind_speed_unit": "kn",
            "timezone": "Europe/Dublin",
            "forecast_days": self._days,
        }

    def _get_with_retry(self, params: dict[str, Any]) -> Any:
        for attempt in range(1, self.ATTEMPTS + 1):
            try:
                response = self._http.get(self.URL, params=params)
                response.raise_for_status()
                return response.json()
            except (httpx.HTTPError, ValueError) as error:
                if attempt == self.ATTEMPTS:
                    raise ForecastError(f"Open-Meteo failed: {error}") from error
        raise AssertionError("unreachable")


def parse_forecast(spot: Spot, data: dict[str, Any]) -> SpotForecast:
    return SpotForecast(
        spot=spot, hours=_parse_hours(data["hourly"]), daylight=_parse_daily(data["daily"])
    )


def _parse_hours(hourly: dict[str, list[Any]]) -> list[HourForecast]:
    rows = zip(
        hourly["time"],
        hourly["wind_speed_10m"],
        hourly["wind_gusts_10m"],
        hourly["wind_direction_10m"],
        _optional(hourly, "temperature_2m"),
        _optional(hourly, "weather_code"),
        strict=True,
    )
    return [
        HourForecast(datetime.fromisoformat(time), wind, gust, direction, temperature, code)
        for time, wind, gust, direction, temperature, code in rows
        if None not in (wind, gust, direction)
    ]


def _optional(hourly: dict[str, list[Any]], name: str) -> list[Any]:
    """Weather is only for show: if it's missing, the wind still counts (FR-23.2)."""
    count = len(hourly["time"])
    values = hourly.get(name)
    return values if isinstance(values, list) and len(values) == count else [None] * count


def _parse_daily(daily: dict[str, list[str]]) -> dict[date, Daylight]:
    rows = zip(daily["time"], daily["sunrise"], daily["sunset"], strict=True)
    return {
        date.fromisoformat(day): Daylight(
            datetime.fromisoformat(rise), datetime.fromisoformat(set_)
        )
        for day, rise, set_ in rows
    }
