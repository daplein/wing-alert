"""Reports from the beach as the pages show them (FR-14.12, FR-14.13, FR-19.9)."""

from typing import Any

from wing_alert.config import Spot
from wing_alert.measured import local_time

Report = dict[str, Any]
SHORT_NOTE = 120  # longer notes fold away behind their first words


def report_lines(reports: list[Report], spots: list[Spot]) -> list[dict[str, Any]]:
    """One line per report, newest first."""
    names = {spot.id: spot.name for spot in spots}
    newest_first = sorted(reports, key=_when, reverse=True)
    return [_line(report, names) for report in newest_first]


def report_days(
    sessions: dict[str, list[Report]], spots: list[Spot], pages: set[str]
) -> list[dict[str, Any]]:
    """Every day with reports, newest first, linked to its day page if there is one
    (FR-19.10)."""
    return [
        {
            "day": day,
            "link": f"days/{day}.html" if day in pages else None,
            "lines": report_lines(reports, spots),
        }
        for day, reports in sorted(sessions.items(), reverse=True)
        if reports
    ]


def _when(report: Report) -> str:
    return report.get("start") or report.get("sent") or ""


def _line(report: Report, names: dict[str, str]) -> dict[str, Any]:
    note = report.get("note") or ""
    return {
        "id": report["id"],
        "spot": report.get("place") or names.get(report["spot"], report["spot"]),
        "times": times(report),
        "how": how(report),
        "wing": f"{report['wing']:g} m" if report.get("wing") else "",
        "readings": readings(report),
        "who": report["who"],
        "changed": report.get("changed") or report.get("sent") or "",
        "note": note,
        "short": _shortened(note),
    }


def _shortened(note: str) -> str:
    if len(note) <= SHORT_NOTE:
        return note
    return note[:SHORT_NOTE].rsplit(" ", 1)[0].rstrip(" .,;:") + "…"


def times(report: Report) -> str:
    """Irish time, e.g. 15:45–16:30; the start alone if there's no end."""
    start, end = report.get("start"), report.get("end")
    if not start:
        return ""
    text = f"{local_time(start):%H:%M}"
    return f"{text}–{local_time(end):%H:%M}" if end else text


def how(report: Report) -> str:
    """How it was (FR-19.5). A session with no Back in and no rating is "no check-out";
    today's page says "on the water" instead while it's still open (FR-19.3)."""
    if report.get("wind_check"):
        return "wind check"
    rating = report.get("rating")
    if rating is None:
        return "not rated yet" if report.get("end") else "no check-out"
    return "★" * rating if rating else "looked, didn't go out"


def readings(report: Report) -> str:
    """e.g. 10:00 5/10 kn SW, 10:40 3/7 kn (Kestrel 2000)."""
    shown = [_reading(reading) for reading in report.get("readings") or []]
    if not shown:
        return ""
    meter = report.get("meter")
    return ", ".join(shown) + (f" ({meter})" if meter else "")


def _reading(reading: dict[str, Any]) -> str:
    gust = reading.get("gust")
    wind = f"{reading['wind']:g}" + (f"/{gust:g}" if gust is not None else "")
    text = f"{local_time(reading['time']):%H:%M} {wind} kn"
    return f"{text} {reading['direction']}" if reading.get("direction") else text


def covered_hours(reports: list[Report]) -> dict[str, set[int]]:
    """Per spot, the local hours a report covers: a marker goes under those cells."""
    covered: dict[str, set[int]] = {}
    for report in reports:
        if report.get("start") and report.get("end"):
            covered.setdefault(report["spot"], set()).update(_hours(report["start"], report["end"]))
    return covered


def _hours(start: str, end: str) -> range:
    first, last = local_time(start), local_time(end)
    return range(first.hour, last.hour + (1 if last.minute else 0))
