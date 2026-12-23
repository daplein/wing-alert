"""What the weekly report page shows, from a saved week (FR-25.2)."""

from datetime import date
from typing import Any

from wing_alert.answer import window_wind
from wing_alert.day_summary import best_window


def week_view(
    week: dict[str, Any], starts: list[str], weather: dict[str, Any] | None
) -> dict[str, Any]:
    index, best = starts.index(week["start"]), week["best"]
    return {
        "week": {**week, "days": [_with_warning(day) for day in week["days"]]},
        "span": span(week["start"], week["end"]),
        "previous": starts[index - 1] if index else None,
        "next": starts[index + 1] if index + 1 < len(starts) else None,
        "words": window_wind(best_window(best)) if best else "",
        "forecasts": sum(day["forecast"] for day in week["days"]),
        "picture": _picture(week, weather),
    }


def span(start: str, end: str) -> str:
    """14 to 20 December, or 30 November to 6 December."""
    first, last = date.fromisoformat(start), date.fromisoformat(end)
    month = "" if first.month == last.month else f" {first:%B}"
    return f"{first.day}{month} to {last.day} {last:%B}"


def _with_warning(day: dict[str, Any]) -> dict[str, Any]:
    return {**day, "warning": max((w.get("shore_break") or 0 for w in day["windows"]), default=0)}


def _picture(week: dict[str, Any], weather: dict[str, Any] | None) -> dict[str, Any]:
    """The best session's day, or the week's last one, with that session's wind."""
    best = week["best"]
    if best is None:
        return {"date": week["end"], "sun": None, "best": None, "weather": weather}
    wind = {"wind": round((best["wind_min"] + best["wind_max"]) / 2), "gust": best["gust_max"]}
    return {
        "date": best["date"],
        "sun": None,
        "best": best["spot"],
        "weather": {**(weather or {}), **wind},
    }
