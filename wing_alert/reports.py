"""Session reports as the day page shows them (FR-14.12, FR-14.13)."""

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


def _when(report: Report) -> str:
    return report.get("start") or report.get("sent") or ""


def _line(report: Report, names: dict[str, str]) -> dict[str, Any]:
    note = report.get("note") or ""
    return {
        "id": report["id"],
        "spot": report.get("place") or names.get(report["spot"], report["spot"]),
        "times": times(report),
        "rating": stars(report["rating"]),
        "wing": f"{report['wing']:g} m" if report.get("wing") else "",
        "who": report["who"],
        "note": note,
        "short": note if len(note) <= SHORT_NOTE else note[:SHORT_NOTE].rsplit(" ", 1)[0] + "…",
    }


def times(report: Report) -> str:
    """Irish time, e.g. 15:45–16:30; the start alone if there's no end."""
    start, end = report.get("start"), report.get("end")
    if not start:
        return ""
    text = f"{local_time(start):%H:%M}"
    return f"{text}–{local_time(end):%H:%M}" if end else text


def stars(rating: int) -> str:
    """0 means they looked and didn't go out (FR-14.4)."""
    return "★" * rating if rating else "looked, didn't go out"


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
