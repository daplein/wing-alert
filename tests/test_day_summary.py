import json
from dataclasses import replace
from datetime import datetime

import httpx
import pytest
import respx

from tests.helpers import ARKLOW, MORNING, SETTINGS, forecast, hours, open_meteo_payload
from wing_alert.archive import build_snapshot
from wing_alert.config import Spot
from wing_alert.day_summary import day_summary, sky
from wing_alert.forecast import OpenMeteoClient
from wing_alert.marine import SeaHour
from wing_alert.site import SiteBuilder, make_env

DAY = "2026-11-06"
BRITTAS = Spot("brittas", "Brittas Bay", 52.88, -6.06, 337, 202)
WINDS = [12.0, 15, 18, 20, 16]


def fetch(payload):
    with respx.mock, httpx.Client() as http:
        route = respx.get(OpenMeteoClient.URL).respond(json=payload)
        return OpenMeteoClient(http).fetch(ARKLOW), route.calls.last.request.url.params


def with_weather(temperatures, codes):
    payload = open_meteo_payload(MORNING.replace(hour=9), WINDS)
    payload["hourly"] |= {"temperature_2m": temperatures, "weather_code": codes}
    return payload


def dressed(spot, start, winds, temperature=8.4, code=3, **kwargs):
    """A forecast whose hours all have the same weather."""
    plain = hours(start, winds, **kwargs)
    return forecast(spot, [replace(h, temperature=temperature, weather_code=code) for h in plain])


def test_fr_23_1_asks_for_temperature_and_sky_and_archives_them():
    result, params = fetch(with_weather([7, 8, 9, 9, 8], [3, 3, 61, 61, 0]))
    assert {"temperature_2m", "weather_code"} <= set(params["hourly"].split(","))
    saved = build_snapshot(MORNING, [result], SETTINGS)["spots"][0]["hours"][2]
    assert (saved["temperature"], saved["weather_code"]) == (9, 61)


@pytest.mark.parametrize(
    "extra",
    [
        {},
        {"temperature_2m": None, "weather_code": None},
        {"temperature_2m": [7], "weather_code": []},
        {"temperature_2m": [None] * 5, "weather_code": [3, None, 3, None, 3]},
    ],
)
def test_fr_23_2_missing_weather_leaves_the_forecast_as_it_was(extra):
    payload = open_meteo_payload(MORNING.replace(hour=9), WINDS)
    payload["hourly"] |= extra
    patchy = build_snapshot(MORNING, [fetch(payload)[0]], SETTINGS)
    full = build_snapshot(MORNING, [fetch(with_weather([8] * 5, [3] * 5))[0]], SETTINGS)
    assert patchy["windows"] == full["windows"] != []
    wind = [(h["time"], h["wind"], h["good"]) for h in patchy["spots"][0]["hours"]]
    assert wind == [(h["time"], h["wind"], h["good"]) for h in full["spots"][0]["hours"]]


def test_fr_23_3_weather_is_the_middle_of_the_best_window():
    start = MORNING.replace(hour=9)
    run = dressed(ARKLOW, start, WINDS, temperature=8.6, code=61, gust=27)
    noon = replace(run.hours[2], temperature=9.6, weather_code=0)
    sea = {h.time: SeaHour(0.5 + i / 10, 5, None) for i, h in enumerate(run.hours)}
    run = replace(run, hours=[*run.hours[:2], noon, *run.hours[3:]], sea=sea)
    weather = day_summary(build_snapshot(MORNING, [run], SETTINGS), DAY)["weather"]
    assert weather == {
        "spot": "arklow",
        "at": "11:00",
        "temperature": 10,
        "sky": "clear",
        "wind": 16,
        "gust": 27,
        "waves": 0.9,
    }


def test_fr_23_3_without_a_window_it_is_midday_at_brittas():
    calm = [2.0] * 8 + [6.0] * 6 + [2.0] * 4  # 10:00 to 15:00 has the 6 knots
    start = datetime(2026, 11, 6, 2)
    runs = [dressed(ARKLOW, start, calm), dressed(BRITTAS, start, calm, gust=9)]
    summary = day_summary(build_snapshot(MORNING, runs, SETTINGS), DAY)
    assert summary["best"] is None
    weather = summary["weather"]
    assert (weather["spot"], weather["at"], weather["wind"]) == ("brittas", "12:00", 6)
    assert (weather["temperature"], weather["sky"], weather["waves"]) == (8, "cloudy", None)


def test_fr_23_3_gusts_over_the_limit_make_a_storm():
    wild = dressed(BRITTAS, MORNING.replace(hour=9), [35.0] * 6, gust=SETTINGS.max_gust + 1)
    summary = day_summary(build_snapshot(MORNING, [wild], SETTINGS), DAY)
    assert summary["best"] is None and summary["weather"]["sky"] == "storm"


def test_fr_23_3_sky_in_one_word():
    words = {0: "clear", 1: "clear", 2: "cloudy", 45: "cloudy", 51: "rain", 67: "rain"}
    words |= {71: "snow", 77: "snow", 80: "rain", 85: "snow", 86: "snow", 95: "storm", None: None}
    assert {code: sky(code) for code in words} == words


def test_fr_23_4_every_day_page_has_a_summary_file(tmp_path):
    run = dressed(ARKLOW, MORNING.replace(hour=9), WINDS, gust=27)
    SiteBuilder(make_env(), [ARKLOW], tmp_path).build(
        [build_snapshot(MORNING, [run], SETTINGS)], tmp_path
    )
    saved = json.loads((tmp_path / f"days/{DAY}.json").read_text())
    assert saved["date"] == DAY and saved["issued"] == "2026-11-06T07:00"
    assert saved["best"] == {
        "spot": "arklow",
        "name": "Arklow South Beach",
        "start": "09:00",
        "end": "14:00",
        "wind_min": 12,
        "wind_max": 20,
        "gust": 27,
        "direction": "ENE",
        "shore_break": 0,
        "shore_break_reason": "",
    }


def test_fr_23_4_old_runs_without_weather_still_get_one():
    run = forecast(ARKLOW, hours(MORNING.replace(hour=9), WINDS))
    weather = day_summary(build_snapshot(MORNING, [run], SETTINGS), DAY)["weather"]
    assert (weather["temperature"], weather["sky"], weather["wind"]) == (None, None, 16)
