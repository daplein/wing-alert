import re

from tests.helpers import ARKLOW, MORNING, SEAPOINT, SETTINGS, forecast, hours, window
from wing_alert.archive import build_snapshot
from wing_alert.message import format_alert
from wing_alert.reports import covered_hours, how, readings, report_days, report_lines, times
from wing_alert.site import SiteBuilder, log_url, make_env

NOON = MORNING.replace(hour=12)
SITE = "https://daplein.github.io/wing-alert/"
LONG_NOTE = "Full on chop, shore break medium, stable wind. " * 5


def report(id="r1", rating=3, **extra) -> dict:
    return {
        "id": id,
        "who": "dave",
        "spot": "arklow",
        "start": "2026-11-06T12:30Z",
        "end": "2026-11-06T14:00Z",
        "rating": rating,
        "wing": 4.5,
        "note": "full on chop",
        "sent": "2026-11-06T15:00Z",
        **extra,
    }


def build(tmp_path, sessions=None):
    run = build_snapshot(MORNING, [forecast(ARKLOW, hours(NOON, [18, 20, 18]))], SETTINGS)
    out = tmp_path / "site"
    builder = SiteBuilder(make_env(), [ARKLOW, SEAPOINT], tmp_path, sessions_url="http://w/s")
    builder.build([run], out, sessions=sessions or {})
    return out


def test_fr_14_3_alert_ends_with_the_log_link_for_the_best_window():
    best = window(ARKLOW, NOON, [20, 20])
    link = log_url(SITE, best)
    assert link == f"{SITE}log/?spot=arklow&day=2026-11-06&from=12&to=14"
    text = format_alert([best], f"{SITE}days/2026-11-06.html", link)
    assert text.endswith(f"\nWent out? Log it: {link}")


def test_fr_14_3_no_log_link_without_a_site():
    assert "Log it" not in format_alert([window(ARKLOW, NOON, [20, 20])])


def test_fr_14_12_a_line_per_report_newest_first():
    later = report("r2", rating=0, start="2026-11-06T15:00Z", end=None, wing=None, note="")
    lines = report_lines([report(), later], [ARKLOW])
    assert [line["id"] for line in lines] == ["r2", "r1"]
    assert lines[1] | {"note": None, "short": None} == {
        "id": "r1",
        "spot": "Arklow South Beach",
        "times": "12:30–14:00",
        "how": "★★★",
        "wing": "4.5 m",
        "readings": "",
        "who": "dave",
        "changed": "2026-11-06T15:00Z",
        "note": None,
        "short": None,
    }
    assert (lines[0]["times"], lines[0]["how"], lines[0]["wing"]) == (
        "15:00",
        "looked, didn't go out",
        "",
    )


def test_fr_14_12_irish_summer_time_and_other_places():
    summer = report(start="2026-07-04T14:00Z", end="2026-07-04T15:30Z")
    assert times(summer) == "15:00–16:30"
    other = report_lines([report(spot="other", place="Kilcoole")], [ARKLOW])[0]
    assert other["spot"] == "Kilcoole"
    assert times(report(start=None, end=None)) == ""
    assert how(report(rating=5)) == "★★★★★"


def test_fr_19_5_how_it_was():
    assert how(report(rating=0)) == "looked, didn't go out"
    assert how(report(rating=None, wind_check=True)) == "wind check"
    assert how(report(rating=None, end=None)) == "no check-out"
    assert how(report(rating=None)) == "not rated yet"


def test_fr_19_9_readings_in_irish_time_with_the_meter():
    readings_29_nov = [
        {"time": "2026-11-29T10:00Z", "wind": 5, "gust": 10, "direction": "SW"},
        {"time": "2026-11-29T10:40Z", "wind": 3, "gust": 7, "direction": None},
    ]
    assert readings(report(readings=readings_29_nov, meter="Kestrel 2000")) == (
        "10:00 5/10 kn SW, 10:40 3/7 kn (Kestrel 2000)"
    )
    summer = [{"time": "2026-07-04T08:30Z", "wind": 14.5, "gust": None, "direction": "SSW"}]
    assert readings(report(readings=summer, meter="estimate")) == "09:30 14.5 kn SSW (estimate)"
    assert readings(report()) == ""


def test_fr_19_9_from_the_beach_lines_on_the_day_page(tmp_path):
    check = report(
        "w1",
        rating=None,
        wind_check=True,
        start="2026-11-06T09:30Z",
        end=None,
        wing=None,
        note="",
        readings=[{"time": "2026-11-06T09:30Z", "wind": 14, "gust": 19, "direction": "SSW"}],
        meter="estimate",
        who="niall",
    )
    page = (build(tmp_path, {"2026-11-06": [check]}) / "days/2026-11-06.html").read_text()
    assert "<h2>From the beach</h2>" in page
    assert (
        '<b>Arklow South Beach</b> 09:30 · <span class="how">wind check</span> · '
        '09:30 14/19 kn SSW (estimate) · <span class="who">niall</span></li>'
    ) in page


def script(tmp_path):
    return (tmp_path / "site/day.js").read_text()


def test_fr_19_3_todays_page_says_whos_on_the_water(tmp_path):
    page = (build(tmp_path) / "days/2026-11-06.html").read_text()
    assert '<p class="on-water" hidden></p>' in page
    assert "Beach.onWater(answer.sessions, sunset, names)" in script(tmp_path)
    assert 'src="../beach.js"' in page


def test_fr_19_10_all_reports_page_newest_first_grouped_by_day(tmp_path):
    sessions = {
        "2026-11-05": [report("old", who="niall")],
        "2026-11-06": [report("new"), report("other", spot="other", place="Kilcoole")],
    }
    out = build(tmp_path, sessions)
    page = (out / "reports/index.html").read_text()
    assert page.index('data-id="new"') < page.index('data-id="old"')
    assert '<a href="../days/2026-11-06.html">Friday 6 November</a>' in page
    assert "<p>Thursday 5 November, 12:30–14:00</p>" in page  # no day page for it
    assert "<option>Arklow South Beach</option><option>Kilcoole</option>" in page
    assert "<option>dave</option><option>niall</option>" in page
    for html in out.rglob("*.html"):
        assert re.search(r'href="(\.\./)*reports/"[^>]*>Reports</a>', html.read_text()), html


def test_fr_19_10_report_days_skips_empty_days():
    days = report_days({"2026-11-06": [], "2026-11-05": [report()]}, [ARKLOW], set())
    assert [(d["day"], d["link"]) for d in days] == [("2026-11-05", None)]


def test_fr_14_12_long_notes_fold_after_their_first_words():
    line = report_lines([report(note=LONG_NOTE.strip())], [ARKLOW])[0]
    assert line["short"].endswith("…") and len(line["short"]) <= 121
    assert line["note"] == LONG_NOTE.strip()
    stop = report_lines([report(note="later. " * 30)], [ARKLOW])[0]["short"]
    assert "later…" in stop and ".…" not in stop


def test_fr_14_13_hours_a_report_covers_per_spot():
    assert covered_hours([report()]) == {"arklow": {12, 13}}
    assert covered_hours([report(end="2026-11-06T14:15Z")]) == {"arklow": {12, 13, 14}}
    assert covered_hours([report(start=None)]) == {}


def test_fr_14_12_day_page_lists_the_days_reports(tmp_path):
    page = (build(tmp_path, {"2026-11-06": [report()]}) / "days/2026-11-06.html").read_text()
    section = page[page.index('<section class="sessions"') :]
    assert section.startswith('<section class="sessions">')
    assert re.search(r"<b>Arklow South Beach</b> 12:30–14:00 · .*★★★.* · 4.5 m · .*dave", section)
    assert "full on chop" in section
    assert '"sessions_url": "http://w/s"' in page  # today's page fetches new reports live


def test_fr_14_12_section_hidden_without_reports(tmp_path):
    page = (build(tmp_path) / "days/2026-11-06.html").read_text()
    assert '<section class="sessions" hidden>' in page
    assert '<span class="logged-key" hidden>' in page


def test_fr_14_13_marker_under_the_hours_someone_was_out(tmp_path):
    page = (build(tmp_path, {"2026-11-06": [report()]}) / "days/2026-11-06.html").read_text()
    row = re.search(r'<tr class="spot-row hourly" data-spot="arklow">(.*?)</tr>', page, re.S)
    cells = re.findall(r"<td[^>]*>", row.group(1))
    logged = [i for i, cell in enumerate(cells) if "logged" in cell]
    first = int(re.search(r'data-first="(\d+)"', page).group(1))
    assert [first + i for i in logged] == [12, 13]
    assert '<span class="logged-key">' in page


def test_fr_18_1_log_page_is_linked_from_every_page(tmp_path):
    out = build(tmp_path)
    log = (out / "log/index.html").read_text()
    assert 'name="robots"' not in log
    assert 'data-url="http://w/s"' in log and (out / "log.js").exists()
    assert (out / "logkit.js").exists() and (out / "beach.js").exists()
    assert '<option value="arklow">Arklow South Beach</option>' in log
    assert '<option value="other">' in log
    for page in out.rglob("*.html"):
        assert re.search(r'<nav[^>]*>.*href="(\.\./)*log/"[^>]*>Log</a>', page.read_text()), page


def test_fr_18_2_log_page_asks_for_a_name_or_nickname(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    assert "Name or nickname" in log
    assert "a nickname is fine" in log
    assert "public on the site, under your name" in log


def test_fr_18_6_log_page_loads_turnstile_with_the_site_key(tmp_path):
    run = build_snapshot(MORNING, [forecast(ARKLOW, hours(NOON, [18]))], SETTINGS)
    builder = SiteBuilder(
        make_env(), [ARKLOW], tmp_path, sessions_url="http://w/s", turnstile_site_key="0xKEY"
    )
    builder.build([run], tmp_path / "site")
    log = (tmp_path / "site/log/index.html").read_text()
    assert "challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" in log
    assert 'logkit.js" data-url="http://w/s" data-turnstile="0xKEY"' in log


def test_fr_18_5_approve_page_exists_but_isnt_linked(tmp_path):
    out = build(tmp_path)
    approve = (out / "log/approve/index.html").read_text()
    assert 'name="robots" content="noindex"' in approve
    assert 'data-worker="http://w"' in approve and (out / "approve.js").exists()
    assert '"arklow": "Arklow South Beach"' in approve
    for page in out.rglob("*.html"):
        assert "approve/" not in page.read_text() or page.parent.name == "approve"


def test_fr_21_1_best_spot_card_links_to_the_log_for_its_window(tmp_path):
    page = (build(tmp_path) / "days/2026-11-06.html").read_text()
    button = re.search(
        r'<a class="btn log-best" data-today-only hidden href="([^"]+)">([^<]+)</a>', page
    )
    assert button, "no log button on the Best spot card"
    assert button[1] == "../log/?spot=arklow&amp;day=2026-11-06&amp;from=12&amp;to=15"
    assert button[2] == "I'm going, log a session"


def test_fr_21_1_no_log_button_when_nothing_is_rideable(tmp_path):
    run = build_snapshot(MORNING, [forecast(ARKLOW, hours(NOON, [5, 5]))], SETTINGS)
    SiteBuilder(make_env(), [ARKLOW], tmp_path).build([run], tmp_path / "site")
    assert "log-best" not in (tmp_path / "site/days/2026-11-06.html").read_text()


def test_fr_21_2_log_button_beside_each_spot_name_keeps_the_guide_link(tmp_path):
    page = (build(tmp_path) / "days/2026-11-06.html").read_text()
    assert '<a href="../spots.html#arklow">Arklow South Beach</a> <a class="log-spot"' in page
    assert 'href="../log/?spot=arklow&amp;day=2026-11-06" title="Log a session at Arklow' in page


def test_fr_21_1_fr_21_2_log_links_show_on_todays_page_only(tmp_path):
    page = (build(tmp_path) / "days/2026-11-06.html").read_text()
    assert '"date": "2026-11-06"' in page and " data-today-only hidden" in page
    assert "if (today !== data.date) return;" in script(tmp_path)
    assert "querySelectorAll('[data-today-only]')" in script(tmp_path)


def test_fr_21_6_todays_page_drops_deleted_reports(tmp_path):
    build(tmp_path)
    assert "answer.deleted || []" in script(tmp_path)


def test_fr_21_4_fr_21_5_log_and_approve_pages_can_delete(tmp_path):
    out = build(tmp_path)
    assert "Sent from this phone" in (out / "log/index.html").read_text()
    assert 'LogKit.write("DELETE"' in (out / "log.js").read_text()
    assert "Recent reports" in (out / "log/approve/index.html").read_text()


def test_fr_19_4_fr_22_3_log_page_has_going_out_and_im_done(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    assert '<button type="button" class="big go-out">Going out</button>' in log
    assert "This doesn't watch over you: tell someone ashore when you'll be back." in log
    assert '<button type="button" class="big done">I\'m done</button>' in log
    assert log.index("Going out") < log.index("Forgot to tap Going out? Send a report")


def test_fr_22_1_log_page_says_when_its_closed_after_dark(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    assert "The log closes an hour after sunset: send a report instead." in log
    assert "Beach.isDark(today(), sunsets[today()])" in (tmp_path / "site/log.js").read_text()


def test_fr_22_5_only_stars_and_a_note(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    assert 'class="star"' in log and "Looked, didn't go out" in log
    for gone in (
        'name="from"',
        'name="to"',
        'name="wing"',
        "Wind check only",
        "<legend>Wind at the beach",
        "Measured with",
    ):
        assert gone not in log, gone


def test_fr_22_6_note_prompts_what_to_say_one_per_line(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    prompt = re.search(r'<textarea name="note"[^>]*placeholder="([^"]*)"', log)[1]
    assert prompt.split("&#10;") == [
        "Wing and board:",
        "Wind at the beach (meter or a guess):",
        "Water: chop, waves, shore break:",
        "Gusts or shifts:",
        "Who it suits:",
    ]


def test_fr_22_7_todays_button_follows_whether_youre_out(tmp_path):
    build(tmp_path)
    code = script(tmp_path)
    assert "localStorage.getItem('wing-log-open')" in code
    assert "You're out at ${" in code and "I'm done`" in code
    assert "button.textContent = 'Log a session'" in code


def test_fr_19_3_log_page_knows_todays_sunset(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    sunsets = re.search(r'<script type="application/json" id="sunsets">(.*?)</script>', log)
    assert sunsets and sunsets[1].startswith("{")


def test_fr_27_1_log_page_in_two_parts(tmp_path):
    log = (build(tmp_path) / "log/index.html").read_text()
    before, after = log.split('<section class="step after">')
    assert "<h2>Before</h2>" in before and "Going out</button>" in before
    assert "<h2>After</h2>" in after and 'name="day"' in after and 'name="note"' in after
    assert "look.css" in log and "style.css" not in log and 'id="day-data"' in log


def test_fr_27_2_approve_page_puts_waiting_phones_first(tmp_path):
    approve = (build(tmp_path) / "log/approve/index.html").read_text()
    order = [approve.index(f'data-status="{s}"') for s in ("waiting", "approved", "blocked")]
    assert order == sorted(order) and order[-1] < approve.index("Recent reports")
    assert "look.css" in approve and "style.css" not in approve
    assert 'aria-current="page"' not in approve


def test_fr_28_1_one_card_per_report(tmp_path):
    reports = [
        report("long", note=LONG_NOTE.strip()),
        report("nogo", rating=0, note="", who="niall"),
        report("open", rating=None, readings=[{"time": "2026-11-06T09:30Z", "wind": 14}]),
    ]
    page = (build(tmp_path, {"2026-11-06": reports}) / "reports/index.html").read_text()
    cards = {re.search(r'data-id="(\w+)"', c)[1]: c for c in page.split("<article ")[1:]}
    assert 'aria-label="3 of 5 stars">★★★<i>★★</i>' in cards["long"]
    assert "<b>Read it all</b>" in cards["long"] and "by dave, 4.5 m wing" in cards["long"]
    assert "Looked, didn't go out".replace("'", "&#39;") in cards["nogo"]
    assert "No note." in cards["nogo"] and "<details>" not in cards["nogo"]
    assert "Not rated yet" in cards["open"]
    assert "<b>Measured at the beach</b> 09:30 14 kn" in cards["open"]
    assert '<a class="btn" href="../log/">Send a report</a>' in page


def test_fr_29_3_approve_page_shows_everything_sent(tmp_path):
    out = build(tmp_path)
    approve = (out / "log/approve/index.html").read_text()
    assert approve.index("beach.js") < approve.index("approve.js")
    assert "Approve: what this phone sends goes on the site" in approve
    script = (out / "approve.js").read_text()
    assert "Beach.times(r)" in script and "Beach.readings(r)" in script
    assert "what they sent was deleted, or is too old and gone" in script  # FR-29.4


def test_fr_29_5_the_browser_can_save_the_admin_token(tmp_path):
    out = build(tmp_path)
    approve = (out / "log/approve/index.html").read_text()
    assert approve.index('autocomplete="username"') < approve.index(
        'autocomplete="current-password"'
    )
    assert "if (opened) offerToSave()" in (out / "approve.js").read_text()
