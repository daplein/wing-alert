import re
from datetime import datetime

import pytest

from tests.helpers import ARKLOW, MORNING, SETTINGS, forecast, hours
from wing_alert.answer import compass_words, day_in_words, why_no_wing
from wing_alert.archive import build_snapshot
from wing_alert.day_summary import day_summary
from wing_alert.site import SiteBuilder, make_env

DAY = "2026-11-06"


def run(winds, start_hour=9, **kwargs):
    readings = hours(datetime(2026, 11, 6, start_hour), winds, **kwargs)
    return build_snapshot(MORNING, [forecast(ARKLOW, readings)], SETTINGS)


def build(tmp_path, *runs, **kwargs):
    out = tmp_path / "site"
    SiteBuilder(make_env(), [ARKLOW], tmp_path, **kwargs).build(list(runs), out)
    return out


def test_fr_24_4_compass_points_in_words():
    points = {"N": "north", "NE": "northeast", "SSW": "south-southwest", "WNW": "west-northwest"}
    assert {point: compass_words(point) for point in points} == points


def test_fr_24_4_the_wind_in_words_with_the_weather():
    snapshot = run([15, 20, 25], gust=35)
    summary = day_summary(snapshot, DAY)
    wind = "15 to 25 knots from the east-northeast, gusts to 35."
    assert day_in_words(snapshot, DAY, summary) == wind  # an old run has no weather (FR-24.19)
    summary["weather"] |= {"temperature": 12, "sky": "rain"}
    assert day_in_words(snapshot, DAY, summary) == f"{wind} 12° and wet."
    summary["weather"] |= {"temperature": 12, "sky": None}
    assert day_in_words(snapshot, DAY, summary) == f"{wind} 12°."


def test_fr_24_4_a_steady_wind_is_one_number():
    snapshot = run([18, 18])
    assert day_in_words(snapshot, DAY, day_summary(snapshot, DAY)).startswith("18 knots from")


@pytest.mark.parametrize(
    ("winds", "extra", "why"),
    [
        ([4.0] * 7, {}, "Not enough wind: 4 knots at most."),
        ([9.7] * 7, {}, "Not enough wind: 9 knots at most."),
        ([1.0] * 7, {}, "Not enough wind: 1 knot at most."),
        ([44.0] * 7, {"gust": 60}, "Too much wind: gusts to 60 knots."),
        (
            [14.0, 14, 14, 16, 18, 14, 14],
            {"direction": 270},
            "14 to 18 knots from the west, but no spot is good for long enough.",
        ),
    ],
)
def test_fr_24_4_no_wing_says_why(winds, extra, why):
    snapshot = run(winds, **extra)
    assert day_summary(snapshot, DAY)["best"] is None
    assert why_no_wing(snapshot, DAY) == why


def test_fr_24_4_shore_break_in_words():
    words = make_env().filters["sea_words"]("1.1 m waves at 5 s, low tide")
    assert words == "1.1\u00a0m waves every 5\u00a0s, low tide"


def test_fr_24_4_no_midday_hours_left_to_judge():
    assert "no midday forecast" in why_no_wing(run([5, 5], start_hour=20), DAY)


def test_fr_24_2_the_answer_is_in_the_page_without_the_picture(tmp_path):
    page = (build(tmp_path, run([15, 20, 25], gust=35)) / "index.html").read_text()
    hero = page[: page.index('id="bowl"')]
    assert "Arklow South Beach" in hero and "09:00 to 12:00" in hero
    assert "15 to 25 knots from the east-northeast, gusts to 35." in hero
    for part in ("parts.js", "cold-soup.js", "scene.js"):
        assert f'<script src="/home/{part}"></script>' in page


def test_fr_24_14_sections_in_order(tmp_path):
    page = (build(tmp_path, run([15, 20, 25])) / "index.html").read_text()
    order = re.findall(r"<h2>([^<]+?) ?<", page)
    assert order == [
        "Wind along the coast",
        "Blowing now",
        "Tide and wind, hour by hour",
        "From the beach",
        "The next few days",
    ]


def test_fr_24_15_today_is_underlined_only_on_the_newest_page(tmp_path):
    later = build_snapshot(
        MORNING.replace(day=7),
        [forecast(ARKLOW, hours(datetime(2026, 11, 7, 9), [15, 20]))],
        SETTINGS,
    )
    out = build(tmp_path, run([15, 20]), later)
    today = '<a href="index.html" aria-current="page">Today</a>'
    assert today in (out / "index.html").read_text()
    old = (out / f"days/{DAY}.html").read_text()
    assert '<a href="../index.html">Today</a>' in old
    assert 'id="live"' not in old  # live readings only on the day itself (FR-24.11)
    assert "Forecast issued Friday 6 November at 07:00." in old


def test_fr_24_21_fonts_come_from_the_site_itself(tmp_path):
    out = build(tmp_path, run([15, 20]))
    page, styles = (out / "index.html").read_text(), (out / "look.css").read_text()
    assert "googleapis" not in page + styles and "gstatic" not in page + styles
    for font in re.findall(r"url\((fonts/[^)]+)\)", styles):
        assert (out / font).exists(), font
    assert (out / "fonts/figtree-OFL.txt").exists()
