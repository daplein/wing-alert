"""Build the static GitHub Pages site from the data/ archive (FR-2.2 to FR-2.7)."""

import argparse
import json
import re
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import jinja2

from wing_alert.answer import day_in_words
from wing_alert.archive import load_snapshots
from wing_alert.beach_map import beach_map, load_beach_maps, with_signs
from wing_alert.coast import load_coast
from wing_alert.compass import working_slice, working_wind
from wing_alert.config import Spot, load_settings, load_spots, load_station_links
from wing_alert.day_summary import day_summary
from wing_alert.guides import read_guide, unforecast_guides
from wing_alert.mapdata import coast_data, map_data, short_day
from wing_alert.measured import (
    load_observations,
    local_time,
    readings_by_hour,
    stations_about,
    where,
)
from wing_alert.month_grid import months
from wing_alert.observations import OBS_URL
from wing_alert.reports import covered_hours, report_days, report_lines
from wing_alert.scoring import COMPASS, Window
from wing_alert.sessions import SESSIONS_URL, load_sessions
from wing_alert.spot_map import spot_map
from wing_alert.tidechart import tide_chart
from wing_alert.week_page import week_view

SITE_URL = "https://daplein.github.io/wing-alert/"
TEMPLATES = Path(__file__).parent / "templates"
ASSETS = (
    "look.css",
    "logo.svg",
    "coastmap.js",
    "picture.js",
    "day.js",
    "beach.js",
    "logkit.js",
    "log.js",
    "approve.js",
)
STRIP_BEFORE, STRIP_AFTER = 2, 3  # days either side of the current page in the day strip


def day_url(site_url: str, day: date) -> str:
    return f"{site_url.rstrip('/')}/days/{day.isoformat()}.html"


def log_url(site_url: str, window: Window) -> str:
    """The log page, filled in for an alert's best window (FR-14.3)."""
    query = urlencode(
        {
            "spot": window.spot.id,
            "day": window.date.isoformat(),
            "from": window.start.hour,
            "to": window.end.hour,
        }
    )
    return f"{site_url.rstrip('/')}/log/?{query}"


class SiteBuilder:
    def __init__(
        self,
        env: jinja2.Environment,
        spots: list[Spot],
        guides: Path,
        station_links: dict[str, dict[str, str]] | None = None,
        sessions_url: str = SESSIONS_URL,
        turnstile_site_key: str = "",
        beaches: dict[str, dict[str, Any]] | None = None,
    ) -> None:
        self._env = env
        self._spots = spots
        self._guides = guides
        self._links = station_links or {}
        self._sessions_url = sessions_url
        self._turnstile_site_key = turnstile_site_key
        self._beaches = beaches or {}
        env.globals["live_sources"] = live_sources(self._links)

    def build(
        self,
        snapshots: list[dict[str, Any]],
        out: Path,
        weeks: list[dict[str, Any]] | None = None,
        observations: dict[str, dict[str, Any]] | None = None,
        sessions: dict[str, list[dict[str, Any]]] | None = None,
    ) -> None:
        pages = pages_by_date(snapshots)
        days = sorted(pages)
        self._observations = observations or {}
        self._sessions = sessions or {}
        self._today = max((snapshot["issued"][:10] for snapshot in snapshots), default=None)
        self._sunsets = _sunsets(snapshots)
        (out / "days").mkdir(parents=True, exist_ok=True)
        self._write_coast(out)
        self._summaries = {day: _summary(pages[day], day) for day in days}
        self._weather = {day: day_summary(pages[day], day)["weather"] for day in days}
        self._issued = pages[self._today]["issued"] if days else None
        self._picture = self._todays_picture(pages) if days else None
        for day in days:
            self._render_day(out / "days" / f"{day}.html", "../", pages[day], day, days)
            self._write(out / "days" / f"{day}.json", json.dumps(day_summary(pages[day], day)))
        if days:
            today = self._today
            self._render_day(out / "index.html", "", pages[today], today, days)
        else:
            self._write(out / "index.html", self._env.get_template("empty.html").render(root=""))
        self._write(out / "days.html", self._archive_page(weeks or []))
        self._write(out / "spots.html", self._spots_page())
        self._write_log_page(out)
        self._write_reports_page(out, set(days))
        self._week_pages(weeks or [], out)
        for asset in ASSETS:
            shutil.copy(TEMPLATES / asset, out / asset)
        shutil.copytree(TEMPLATES / "fonts", out / "fonts", dirs_exist_ok=True)

    def _render_day(self, path: Path, root: str, snapshot: dict, day: str, days: list) -> None:
        reports = self._sessions.get(day, [])
        forecast = _forecast_day(snapshot, day, covered_hours(reports))
        measured = self._measured(snapshot, day, forecast["hours"])
        summary, maps = day_summary(snapshot, day), map_data(snapshot, day)
        near = _neighbours(days, days.index(day))
        html = self._env.get_template("day.html").render(
            root=root,
            is_today=day == self._today,
            words=day_in_words(snapshot, day, summary),
            picture=self._page_data(root, forecast, summary, maps, measured, near),
            issued=snapshot["issued"],
            day=forecast,
            measured=measured,
            measured_note=None if measured else measured_note(day, self._today, self._observations),
            reports=report_lines(reports, self._spots),
            outlook=day > _next_day(snapshot["issued"][:10]),
            maps=maps,
            strip=_strip(days, day, self._summaries),
            **near,
        )
        self._write(path, html)

    def _page_data(
        self, root: str, forecast: dict, summary: dict, maps: dict, measured: list, near: dict
    ) -> dict[str, Any]:
        """What day.js and coastmap.js need to know about the day."""
        return {
            "date": summary["date"],
            "sun": forecast["sun"],
            "best": summary["best"] and summary["best"]["spot"],
            "weather": summary["weather"],
            "maps": maps,
            "previous": _day_link(root, near["previous"]),
            "next": _day_link(root, near["next"]),
            "stations": [{key: row[key] for key in ("id", "name", "where")} for row in measured],
            "station_order": list(self._links),
            "obs_url": OBS_URL,
            "sessions_url": self._sessions_url,
            "log_url": f"{root}log/",
            "spot_names": {spot.id: spot.name for spot in self._spots},
        }

    def _measured(self, snapshot: dict, day: str, hours: list[int]) -> list[dict[str, Any]]:
        """Stations with readings that day; on the newest page every known station, so
        the page can fill them in live (FR-11.1, FR-11.4)."""
        by_hour = readings_by_hour(self._observations, day)
        about = stations_about(self._observations)
        shown = [s for s in about if s in by_hour or day == self._today]
        shown += sorted(s for s in by_hour if s not in about)
        return [
            _measured_row(s, about.get(s), by_hour.get(s, {}), hours, snapshot["spots"])
            | self._links.get(s, {})
            for s in shown
        ]

    def _archive_page(self, weeks: list[dict[str, Any]]) -> str:
        return self._env.get_template("days.html").render(
            root="",
            months=months(self._summaries, weeks, self._today or ""),
            issued=self._issued,
            picture=self._picture,
        )

    def _todays_picture(self, pages: dict[str, dict[str, Any]]) -> dict[str, Any]:
        """Today's coast, for the pages without a day of their own (FR-25.1)."""
        today = self._today
        return {
            "date": today,
            "sun": _forecast_day(pages[today], today)["sun"],
            "best": self._summaries[today]["spot_name"],
            "weather": self._weather[today],
        }

    def _week_pages(self, weeks: list[dict[str, Any]], out: Path) -> None:
        (out / "weeks").mkdir(parents=True, exist_ok=True)
        template = self._env.get_template("week.html")
        starts = sorted(week["start"] for week in weeks)
        for week in weeks:
            day = week["best"]["date"] if week["best"] else week["end"]
            view = week_view(week, starts, self._weather.get(day))
            html = template.render(root="../", **view)
            self._write(out / "weeks" / f"{week['start']}.html", html)

    @staticmethod
    def _write_coast(out: Path) -> None:
        """One coastline for every page; the browser draws the maps from it (FR-3.5)."""
        (out / "maps").mkdir(parents=True, exist_ok=True)
        (out / "maps" / "coast.json").write_text(json.dumps(coast_data(load_coast())))

    def _write_log_page(self, out: Path) -> None:
        """The log page, open to anyone (FR-18.1), and the unlinked approve page (FR-18.5)."""
        (out / "log" / "approve").mkdir(parents=True, exist_ok=True)
        html = self._env.get_template("log.html").render(
            root="../",
            spots=self._spots,
            sessions_url=self._sessions_url,
            turnstile_site_key=self._turnstile_site_key,
            sunsets=self._sunsets,
            issued=self._issued,
            picture=self._picture,
        )
        self._write(out / "log" / "index.html", html)
        self._write_approve_page(out)

    def _write_approve_page(self, out: Path) -> None:
        approve = self._env.get_template("approve.html").render(
            root="../../",
            spot_names={spot.id: spot.name for spot in self._spots},
            worker_url=self._sessions_url.rsplit("/", 1)[0],
            picture=self._picture,
        )
        self._write(out / "log" / "approve" / "index.html", approve)

    def _write_reports_page(self, out: Path, pages: set[str]) -> None:
        """Every report in data/sessions/, with filters by spot and name (FR-19.10)."""
        days = report_days(self._sessions, self._spots, pages)
        lines = [line for day in days for line in day["lines"]]
        (out / "reports").mkdir(parents=True, exist_ok=True)
        html = self._env.get_template("reports.html").render(
            root="../",
            days=days,
            spots=sorted({line["spot"] for line in lines}),
            names=sorted({line["who"] for line in lines}, key=str.casefold),
            issued=self._issued,
            picture=self._picture,
        )
        self._write(out / "reports" / "index.html", html)

    def _spots_page(self) -> str:
        extras = unforecast_guides(self._guides, {spot.id for spot in self._spots})
        return self._env.get_template("spots.html").render(
            root="",
            map=spot_map(load_coast(), self._spots),
            spots=[self._spot_entry(spot) for spot in self._spots]
            + [{"id": guide.id, "name": guide.name, "guide": guide} for guide in extras],
            issued=self._issued,
            picture=self._picture,
        )

    def _spot_entry(self, spot: Spot) -> dict[str, Any]:
        """A spot's compass, guide and beach map (FR-26.1 to FR-26.3)."""
        config = self._beaches.get(spot.id)
        beach = config and {
            "beach": beach_map(config, load_coast()),
            "sign": lambda html: with_signs(html, config),
        }
        return {
            **(beach or {}),
            "id": spot.id,
            "name": spot.name,
            "works_from": working_wind(spot),
            "slice": working_slice(spot),
            "guide": read_guide(self._guides / f"{spot.id}.md"),
        }

    @staticmethod
    def _write(path: Path, html: str) -> None:
        path.write_text(html)


def pages_by_date(snapshots: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Each date's page comes from the latest run that covers it: the last run issued
    that day once it has passed, the newest run for today and the days ahead."""
    pages: dict[str, dict[str, Any]] = {}
    for snapshot in sorted(snapshots, key=lambda s: s["issued"]):
        for day in _covered_dates(snapshot):
            pages[day] = snapshot
    return pages


def _sunsets(snapshots: list[dict[str, Any]]) -> dict[str, str]:
    """Irish sunset time per day from the newest run, for who's on the water (FR-19.3)."""
    newest = max(snapshots, key=lambda snapshot: snapshot["issued"], default={})
    daylight = newest.get("daylight") or {}
    return {day: times["sunset"][11:] for day, times in daylight.items()}


def _covered_dates(snapshot: dict[str, Any]) -> list[str]:
    dates = {hour["time"][:10] for spot in snapshot["spots"] for hour in spot["hours"]}
    return sorted(day for day in dates if day >= snapshot["issued"][:10])


def _next_day(day: str) -> str:
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def _summary(snapshot: dict[str, Any], day: str) -> dict[str, Any]:
    """What the day strip and calendar show for a date: its best window (wind, spot, hours,
    direction; FR-17.1) and, apart from it, the worst shore break and why (FR-9.4, FR-16.2)."""
    windows = [window for window in snapshot["windows"] if window["date"] == day]
    worst = max(windows, key=lambda window: window.get("shore_break") or 0, default=None)
    return {
        **_best_window(windows[0] if windows else None),
        "warning": (worst or {}).get("shore_break") or 0,
        "reason": (worst or {}).get("shore_break_reason") or "",
    }


def _best_window(best: dict[str, Any] | None) -> dict[str, Any]:
    """The top-ranked window (FR-1.5) for one tile: the number is its top wind, not the
    day's peak, which could come from another spot (FR-17.1)."""
    if best is None:
        return {"peak": None, "band": None, "spot_name": None}
    direction = best.get("direction")
    return {
        "peak": best["wind_max"],
        "band": wind_band(best["wind_max"]),
        "spot_name": best["spot_name"],
        "start": best["start"][11:],
        "end": best["end"][11:],
        "direction": direction,
        "arrow": _blows_to(direction) if direction in COMPASS else None,
    }


def _blows_to(point: str) -> float:
    """Arrow angle for a wind from a compass point: it points where the wind blows to."""
    return (COMPASS.index(point) * 22.5 + 180) % 360


def _strip(days: list[str], current: str, summaries: dict[str, dict]) -> list[dict[str, Any]]:
    """A few days either side of the current page."""
    index = days.index(current)
    shown = days[max(0, index - STRIP_BEFORE) : index + STRIP_AFTER + 1]
    return [{"date": day, "current": day == current, **summaries[day]} for day in shown]


def forecast_days(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    """One entry per date the run covers, from the day it was issued."""
    return [_forecast_day(snapshot, day) for day in _covered_dates(snapshot)]


def _forecast_day(
    snapshot: dict[str, Any], day: str, logged: dict[str, set[int]] | None = None
) -> dict[str, Any]:
    windows = [window for window in snapshot["windows"] if window["date"] == day]
    hours = _daylight_hours(snapshot["daylight"].get(day))
    return {
        "date": date.fromisoformat(day),
        "best": windows[0] if windows else None,
        "tide": tide_chart(_stations_in_spot_order(snapshot), day, _rideable(windows), hours),
        "hours": hours,
        "sun": _sun(snapshot["daylight"].get(day), hours),
        "rows": [
            _row(spot, day, hours, windows, (logged or {}).get(spot["id"], set()))
            for spot in _ranked_spots(snapshot, windows)
        ],
    }


def _sun(daylight: dict[str, str] | None, hours: list[int]) -> dict[str, Any] | None:
    """Sunrise and sunset, and how far into the first and last hour they fall (FR-13.3)."""
    if not daylight:
        return None
    rise, sunset = daylight["sunrise"][11:], daylight["sunset"][11:]
    rise_share, set_share = int(rise[3:]) / 60, int(sunset[3:]) / 60
    count = len(hours)
    return {
        "rise": rise,
        "set": sunset,
        "rise_pct": round(rise_share * 100, 1),
        "set_pct": round(set_share * 100, 1),
        "chart_rise_pct": round(rise_share / count * 100, 2),
        "chart_set_pct": round((count - 1 + set_share) / count * 100, 2),
    }


def _stations_in_spot_order(snapshot: dict[str, Any]) -> dict[str, dict]:
    """South to north, as the spots are listed: Arklow, Wicklow, Dublin Port."""
    stations = snapshot.get("tide_stations", {})
    order = dict.fromkeys(spot.get("tide_station") for spot in snapshot["spots"])
    return {key: stations[key] for key in order if key in stations}


def _rideable(windows: list[dict]) -> set[int]:
    """Hours of the day when any spot has a window: shaded on the tide chart."""
    return {
        hour
        for window in windows
        for hour in range(int(window["start"][11:13]), int(window["end"][11:13]))
    }


def _tide_tags(spot: dict, day: str) -> dict[int, dict[str, str]]:
    """The spot's station tides that day, keyed by the nearest hour (FR-12.1)."""
    tags = {}
    for tide in spot.get("tides", []):
        if tide["time"][:10] == day:
            hour, minute = int(tide["time"][11:13]), int(tide["time"][14:16])
            tags[hour + (minute >= 30)] = {"kind": tide["kind"], "time": tide["time"][11:]}
    return tags


def _daylight_hours(daylight: dict[str, str] | None) -> list[int]:
    if not daylight:
        return list(range(7, 20))
    return list(range(int(daylight["sunrise"][11:13]), int(daylight["sunset"][11:13]) + 1))


def _ranked_spots(snapshot: dict[str, Any], windows: list[dict]) -> list[dict[str, Any]]:
    order = list(dict.fromkeys(window["spot"] for window in windows))
    position = {spot_id: index for index, spot_id in enumerate(order)}
    return sorted(snapshot["spots"], key=lambda spot: position.get(spot["id"], len(order)))


def _row(
    spot: dict, day: str, hours: list[int], windows: list[dict], logged: set[int]
) -> dict[str, Any]:
    by_hour = {int(h["time"][11:13]): h for h in spot["hours"] if h["time"][:10] == day}
    tags = _tide_tags(spot, day)
    return {
        "id": spot["id"],
        "name": spot["name"],
        "windows": [window for window in windows if window["spot"] == spot["id"]],
        "cells": [_cell(by_hour.get(hour), tags.get(hour)) for hour in hours],
        "logged": [hour in logged for hour in hours],  # someone was out (FR-14.13)
    }


def measured_note(day: str, today: str | None, observations: dict) -> dict[str, str] | None:
    """Why a day page has no measured rows (FR-11.7); None before any readings exist."""
    if not observations or day == today:
        return None
    first = min(observations)
    kind = "future" if today and day > today else "before" if day < first else "gap"
    return {"kind": kind, "weekday": f"{date.fromisoformat(day):%A}", "since": first}


def live_sources(links: dict[str, dict[str, str]]) -> list[dict[str, str]]:
    """Each source once, in config order, for the footer credits (FR-11.6)."""
    sources = {link["source"]: link for link in links.values()}
    return [{"source": name, "page": link["page"]} for name, link in sources.items()]


def _measured_row(
    station: str, about: dict | None, by_hour: dict[int, dict], hours: list[int], spots: list
) -> dict[str, Any]:
    return {
        "id": station,
        "name": about["name"] if about else station,
        "where": where(about, spots) if about else "",
        "cells": [_reading_cell(by_hour.get(hour)) for hour in hours],
    }


def _reading_cell(reading: dict[str, Any] | None) -> dict[str, Any] | None:
    """Wind and waves in that hour; a buoy may send waves without wind (FR-11.2)."""
    if reading is None or (reading.get("wind") is None and reading.get("wave_height") is None):
        return None
    direction, wind = reading.get("direction"), reading.get("wind")
    return {
        "gust": None,
        **_sea(reading),
        **reading,
        "wind": wind,
        "local": f"{local_time(reading['time']):%H:%M}",
        "band": "" if wind is None else wind_band(wind),
        "arrow": None if direction is None else (direction + 180) % 360,
    }


def _cell(hour: dict[str, Any] | None, tide: dict[str, str] | None) -> dict[str, Any] | None:
    if hour is None:
        return None
    arrow = (hour["direction"] + 180) % 360
    return {**_sea(hour), **hour, "band": wind_band(hour["wind"]), "arrow": arrow, "tide": tide}


def _sea(hour: dict[str, Any]) -> dict[str, Any]:
    """Waves for the cell; None when the sea forecast or the sensor is missing (FR-12.2)."""
    return {"wave_height": hour.get("wave_height"), "wave_period": hour.get("wave_period")}


def wind_band(knots: float) -> str:
    if knots < 10:
        return "light"
    if knots < 20:
        return "good"
    return "strong" if knots < 30 else "wild"


def _day_link(root: str, day: str | None) -> dict[str, str] | None:
    if day is None:
        return None
    return {"url": f"{root}days/{day}.html", "label": short_day(date.fromisoformat(day))}


def _neighbours(days: list[str], index: int) -> dict[str, str | None]:
    return {
        "previous": days[index - 1] if index > 0 else None,
        "next": days[index + 1] if index + 1 < len(days) else None,
    }


def _sea_words(reason: str) -> str:
    """The shore break reason as a phrase; numbers stay with their units when lines wrap."""
    return re.sub(r"(\d) (m|s)\b", "\\1\u00a0\\2", reason.replace(" waves at ", " waves every "))


def make_env() -> jinja2.Environment:
    env = jinja2.Environment(
        loader=jinja2.FileSystemLoader(TEMPLATES), autoescape=True, trim_blocks=True
    )
    env.filters["day_label"] = lambda d: f"{d:%A} {d.day} {d:%B}"
    env.filters["medium_label"] = short_day
    env.filters["sea_words"] = _sea_words
    env.filters["iso_label"] = lambda text: env.filters["day_label"](date.fromisoformat(text))
    env.filters["short_label"] = lambda text: f"{date.fromisoformat(text):%a %-d}"
    env.filters["weekday"] = lambda text: f"{date.fromisoformat(text):%A}"
    env.filters["band"] = wind_band
    return env


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wing_alert.site", description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--config", type=Path, default=Path("config"))
    parser.add_argument("--guides", type=Path, default=Path("docs/spots"))
    parser.add_argument("--out", type=Path, default=Path("_site"))
    parser.add_argument("--sessions-url", default=SESSIONS_URL, help="the Worker's /sessions")
    parser.add_argument("--turnstile-site-key", help="e.g. Cloudflare's test key for local runs")
    args = parser.parse_args(argv)
    spots = load_spots(args.config / "spots.yaml")
    links = load_station_links(args.config / "stations.yaml")
    key = args.turnstile_site_key or load_settings(args.config / "settings.yaml").turnstile_site_key
    beaches = load_beach_maps(args.config / "spot_maps.yaml")
    builder = SiteBuilder(make_env(), spots, args.guides, links, args.sessions_url, key, beaches)
    weeks = [json.loads(path.read_text()) for path in sorted(args.data.glob("weeks/*.json"))]
    observations = load_observations(args.data / "obs")
    sessions = load_sessions(args.data / "sessions")
    builder.build(load_snapshots(args.data), args.out, weeks, observations, sessions)
    print(f"Site built in {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
