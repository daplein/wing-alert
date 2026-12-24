import json
import re
from datetime import date, datetime
from pathlib import Path

import httpx
import pytest
import respx
import yaml

from tests.helpers import SETTINGS
from wing_alert.main import DailyJob
from wing_alert.sessions import (
    SESSIONS_URL,
    DayAnswer,
    SessionArchive,
    SessionClient,
    SessionError,
    load_sessions,
    merge_reports,
    note_waiting,
)
from wing_alert.state import AlertState

DAY = date(2026, 11, 29)
ROOT = Path(__file__).parent.parent


def report(id: str, rating: int = 0, sent: str = "2026-11-29T11:50Z") -> dict:
    return {"id": id, "who": "dave", "spot": "buckroney", "rating": rating, "sent": sent}


@respx.mock
def test_fr_14_9_client_asks_the_worker_for_one_day():
    route = respx.get(SESSIONS_URL, params={"day": "2026-11-29"}).respond(
        json={"day": "2026-11-29", "sessions": [report("a")]}
    )
    with httpx.Client() as http:
        assert SessionClient(http).fetch(DAY) == DayAnswer([report("a")])
    assert route.called


@respx.mock
@pytest.mark.parametrize(
    "reply",
    [httpx.Response(503), httpx.Response(200, text="<html>"), httpx.Response(200, json=[])],
)
def test_fr_14_9_client_fails_cleanly(reply):
    respx.get(SESSIONS_URL).mock(return_value=reply)
    with httpx.Client() as http, pytest.raises(SessionError, match="2026-11-29"):
        SessionClient(http).fetch(DAY)


def test_fr_14_6_merge_by_id_the_workers_copy_wins():
    kept = [report("a", 1, "2026-11-29T10:00Z"), report("b", 3, "2026-11-29T09:00Z")]
    merged = merge_reports(kept, [report("a", 2, "2026-11-29T10:00Z")])
    assert [(r["id"], r["rating"]) for r in merged] == [("b", 3), ("a", 2)]


def test_fr_14_9_archive_keeps_reports_kv_has_forgotten(tmp_path):
    archive = SessionArchive(tmp_path)
    archive.merge(DAY, [report("a")])
    path = archive.merge(DAY, [report("b", sent="2026-11-29T12:00Z")])
    record = json.loads(path.read_text())
    assert record["day"] == "2026-11-29"
    assert [r["id"] for r in record["sessions"]] == ["a", "b"]


def test_fr_14_9_no_file_for_a_day_without_reports(tmp_path):
    assert SessionArchive(tmp_path).merge(DAY, []) is None
    assert not list(tmp_path.iterdir())


def test_fr_14_9_load_sessions_by_day(tmp_path):
    SessionArchive(tmp_path).merge(DAY, [report("a")])
    assert load_sessions(tmp_path) == {"2026-11-29": [report("a")]}


class FakeSessions:
    def __init__(
        self, fail: bool = False, waiting: int = 0, deleted: list[str] = (), late: list[date] = ()
    ) -> None:
        self.days: list[date] = []
        self._fail = fail
        self._waiting = waiting
        self._deleted = list(deleted)
        self._late = list(late)

    def fetch(self, day: date) -> DayAnswer:
        self.days.append(day)
        if self._fail:
            raise SessionError(f"No session reports for {day}: down")
        reports = [report(f"r-{day}")] if day == DAY else []
        return DayAnswer(reports, self._deleted, self._waiting, self._late)


class NoForecasts:
    def fetch(self, spot):
        raise AssertionError("not needed")


def _job(tmp_path, sessions, summary=None) -> DailyJob:
    return DailyJob(
        [],
        SETTINGS,
        NoForecasts(),
        sender=None,
        state=AlertState(tmp_path / "s.json"),
        persist=False,
        sessions=sessions,
        session_archive=SessionArchive(tmp_path / "sessions"),
        summary=summary,
    )


def test_fr_14_9_daily_job_fetches_the_last_8_days(tmp_path):
    sessions = FakeSessions()
    _job(tmp_path, sessions).run(datetime(2026, 11, 29, 17))
    assert sessions.days[0] == DAY and sessions.days[-1] == date(2026, 11, 22)
    assert len(sessions.days) == 8
    assert [p.name for p in (tmp_path / "sessions").iterdir()] == ["2026-11-29.json"]


def test_fr_14_9_daily_job_carries_on_without_the_worker(tmp_path, capsys):
    sessions = FakeSessions(fail=True)
    assert _job(tmp_path, sessions).run(datetime(2026, 11, 29, 17)) is None
    assert sessions.days == [DAY]
    assert "No session reports for 2026-11-29: down" in capsys.readouterr().err


@respx.mock
def test_fr_18_5_fr_21_6_client_reads_the_waiting_count_and_deleted_ids():
    answer = {"day": "2026-11-29", "sessions": [], "deleted": ["x"], "waiting": 2}
    respx.get(SESSIONS_URL).respond(json=answer)
    with httpx.Client() as http:
        assert SessionClient(http).fetch(DAY) == DayAnswer([], ["x"], 2)


@respx.mock
def test_fr_18_5_an_older_worker_without_them_means_none():
    respx.get(SESSIONS_URL).respond(json={"day": "2026-11-29", "sessions": []})
    with httpx.Client() as http:
        assert SessionClient(http).fetch(DAY) == DayAnswer([], [], 0)


def test_fr_21_6_archive_drops_deleted_reports(tmp_path):
    archive = SessionArchive(tmp_path)
    archive.merge(DAY, [report("a"), report("b", sent="2026-11-29T12:00Z")])
    path = archive.merge(DAY, [], ["a"])
    assert [r["id"] for r in json.loads(path.read_text())["sessions"]] == ["b"]
    assert archive.merge(DAY, [], ["a"]) is None


def test_fr_21_6_a_deleted_report_doesnt_come_back_from_the_worker(tmp_path):
    archive = SessionArchive(tmp_path)
    archive.merge(DAY, [report("b")])
    archive.merge(DAY, [report("a"), report("b")], ["a"])
    assert [r["id"] for r in load_sessions(tmp_path)["2026-11-29"]] == ["b"]


def test_fr_21_6_the_file_goes_when_its_last_report_is_deleted(tmp_path):
    archive = SessionArchive(tmp_path)
    path = archive.merge(DAY, [report("a")])
    assert archive.merge(DAY, [], ["a"]) == path
    assert not path.exists()


def test_fr_21_6_daily_job_drops_deleted_ids_from_git(tmp_path):
    SessionArchive(tmp_path / "sessions").merge(DAY, [report("gone")])
    _job(tmp_path, FakeSessions(deleted=["gone"])).run(datetime(2026, 11, 29, 17))
    assert [r["id"] for r in load_sessions(tmp_path / "sessions")["2026-11-29"]] == ["r-2026-11-29"]


def test_fr_18_5_run_summary_counts_waiting_phones(tmp_path, capsys):
    summary = tmp_path / "summary.md"
    _job(tmp_path, FakeSessions(waiting=2), summary).run(datetime(2026, 11, 29, 17))
    assert summary.read_text() == "2 phones waiting for approval\n"
    assert "2 phones waiting for approval" in capsys.readouterr().out


def test_fr_18_5_nothing_said_when_no_phone_waits(tmp_path):
    summary = tmp_path / "summary.md"
    _job(tmp_path, FakeSessions(), summary).run(datetime(2026, 11, 29, 17))
    assert not summary.exists()
    assert note_waiting(1, None) == "1 phone waiting for approval"


def test_fr_18_5_no_count_if_the_worker_fails(tmp_path):
    summary = tmp_path / "summary.md"
    _job(tmp_path, FakeSessions(fail=True, waiting=2), summary).run(datetime(2026, 11, 29, 17))
    assert not summary.exists()


def test_fr_14_7_worker_knows_every_spot_in_the_config():
    js = (ROOT / "trigger/src/spots.js").read_text()
    worker_ids = re.findall(r'"([a-z_]+)"', js)
    config = yaml.safe_load((ROOT / "config/spots.yaml").read_text())
    assert worker_ids == [spot["id"] for spot in config]


def test_fr_14_8_hand_written_reports_have_the_stored_shape():
    for day, reports in load_sessions(ROOT / "data/sessions").items():
        for kept in reports:
            assert {"id", "who", "spot", "rating", "sent"} <= kept.keys(), day


def test_fr_19_8_the_29_nov_readings_moved_from_the_note():
    kept = load_sessions(ROOT / "data/sessions")["2026-11-29"][0]
    assert [(r["time"], r["wind"], r["gust"]) for r in kept["readings"]] == [
        ("2026-11-29T10:00Z", 5, 10),
        ("2026-11-29T10:40Z", 3, 7),
    ]
    assert kept["meter"] == "Kestrel 2000"
    assert "5 kt gusting 10" not in kept["note"]  # the buoy numbers stay in the note


def test_fr_29_2_daily_job_reads_late_days_too(tmp_path):
    old, recent = date(2026, 11, 2), date(2026, 11, 28)
    sessions = FakeSessions(late=[old, recent])
    _job(tmp_path, sessions).run(datetime(2026, 11, 29, 17))
    assert sessions.days[8:] == [old]  # the recent one was already read
    assert sessions.days.count(recent) == 1


@respx.mock
def test_fr_29_2_the_worker_names_the_late_days():
    answer = {"day": "2026-11-29", "sessions": [], "late": ["2026-11-02"]}
    respx.get(SESSIONS_URL).respond(json=answer)
    with httpx.Client() as http:
        assert SessionClient(http).fetch(DAY).late == [date(2026, 11, 2)]
