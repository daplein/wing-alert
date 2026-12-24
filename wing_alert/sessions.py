"""Session reports from the Worker, kept in git one file per day (FR-14.9)."""

import json
from collections.abc import Collection
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Any

import httpx

SESSIONS_URL = "https://wing-alert-trigger.game-scores.workers.dev/sessions"
DAYS_FETCHED = 8  # the Worker accepts reports up to 7 days back (FR-14.7)

Report = dict[str, Any]


class SessionError(Exception):
    """The Worker could not be reached or answered something unexpected."""


@dataclass(frozen=True)
class DayAnswer:
    """One day from the Worker: its approved reports, the ids deleted that day (FR-21.6)
    how many phones wait for David's OK (FR-18.5), and older days to read too (FR-29.2)."""

    sessions: list[Report]
    deleted: list[str] = field(default_factory=list)
    waiting: int = 0
    late: list[date] = field(default_factory=list)


class SessionClient:
    def __init__(self, http: httpx.Client, url: str = SESSIONS_URL) -> None:
        self._http = http
        self._url = url

    def fetch(self, day: date) -> DayAnswer:
        answer = self._answer(day)
        deleted = answer.get("deleted") or []
        return DayAnswer(
            answer["sessions"],
            [str(i) for i in deleted],
            int(answer.get("waiting") or 0),
            [date.fromisoformat(late) for late in answer.get("late") or []],
        )

    def _answer(self, day: date) -> dict[str, Any]:
        try:
            response = self._http.get(self._url, params={"day": day.isoformat()})
            response.raise_for_status()
            answer = response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise SessionError(f"No session reports for {day}: {error}") from error
        if not isinstance(answer, dict) or not isinstance(answer.get("sessions"), list):
            raise SessionError(f"No session reports for {day}: unexpected answer")
        return answer


class SessionArchive:
    def __init__(self, root: Path) -> None:
        self._root = root

    def merge(self, day: date, reports: list[Report], deleted: Collection[str] = ()) -> Path | None:
        """Add the Worker's reports to what's kept, by id, and drop deleted ones; KV forgets
        after 14 days, git doesn't (FR-21.6). A day with no reports gets no file."""
        path = self._root / f"{day.isoformat()}.json"
        kept = json.loads(path.read_text())["sessions"] if path.exists() else []
        merged = [r for r in merge_reports(kept, reports) if r["id"] not in deleted]
        if merged == kept:
            return None
        if not merged:
            path.unlink()
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        record = {"day": day.isoformat(), "sessions": merged}
        path.write_text(json.dumps(record, indent=1, ensure_ascii=False) + "\n")
        return path


def merge_reports(kept: list[Report], new: list[Report]) -> list[Report]:
    """One report per id, the Worker's copy winning (a replaced report, FR-14.6); in the
    order they were first sent."""
    by_id = {report["id"]: report for report in kept + new}
    return sorted(by_id.values(), key=lambda report: (report.get("sent") or "", report["id"]))


def load_sessions(root: Path) -> dict[str, list[Report]]:
    """Every kept day's reports, keyed by day."""
    return {
        path.stem: json.loads(path.read_text())["sessions"] for path in sorted(root.glob("*.json"))
    }


def note_waiting(count: int, summary: Path | None) -> str | None:
    """Tell David in the run's summary when phones wait for approval (FR-18.5)."""
    if not count:
        return None
    line = f"{count} phone{'s' if count > 1 else ''} waiting for approval"
    print(line)
    if summary:
        with summary.open("a") as out:
            out.write(f"{line}\n")
    return line
