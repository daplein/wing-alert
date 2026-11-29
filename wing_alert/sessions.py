"""Session reports from the Worker, kept in git one file per day (FR-14.9)."""

import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx

SESSIONS_URL = "https://wing-alert-trigger.game-scores.workers.dev/sessions"
DAYS_FETCHED = 8  # the Worker accepts reports up to 7 days back (FR-14.7)

Report = dict[str, Any]


class SessionError(Exception):
    """The Worker could not be reached or answered something unexpected."""


class SessionClient:
    def __init__(self, http: httpx.Client, url: str = SESSIONS_URL) -> None:
        self._http = http
        self._url = url

    def fetch(self, day: date) -> list[Report]:
        return self._answer(day)["sessions"]

    def waiting_phones(self, day: date) -> int:
        """How many phones wait for David's OK (FR-18.5): a count, no names."""
        return int(self._answer(day).get("waiting") or 0)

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

    def merge(self, day: date, reports: list[Report]) -> Path | None:
        """Add the Worker's reports to what's kept, by id; KV forgets after 14 days, git
        doesn't. A day with no reports at all gets no file."""
        path = self._root / f"{day.isoformat()}.json"
        kept = json.loads(path.read_text())["sessions"] if path.exists() else []
        merged = merge_reports(kept, reports)
        if not merged or merged == kept:
            return None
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
