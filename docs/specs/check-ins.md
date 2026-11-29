# Check-ins and beach reports

Status: **agreed** (29 Nov 2026). Slices 18 and 19 built.

Part of the [wing-alert spec](wing-alert.md): slices 18–19. Requirement IDs (`FR-18.x`, `FR-19.x`) are unique across all spec files. Both build on the session log ([session-log.md](session-log.md), slice 14), so the order is 14, 18, 19. Each FR here that changes a slice 14 FR says so, and that FR has a one-line note pointing back.

On 29 Nov 2026 the forecast promised 12–15 kn SW at Buckroney and the beach had 3–10 kn. That day is worth recording as much as a good session, and so is the wind a friend's meter reads at the beach. These slices add that, plus checking in and out at the beach. The log page also becomes open to anyone, so new phones need David's OK before their reports show.

```mermaid
flowchart LR
    rider([Rider or friend<br/>at the beach]):::ext
    form[Log page /log/<br/>Going out · Back in<br/>report · wind check]:::hot
    david([David<br/>approves new phones]):::ext
    worker[Worker<br/>/sessions · /phones]:::hot
    kv[(Cloudflare KV<br/>reports, phones)]
    daily[Daily job]
    sessions[(data/sessions/<br/>approved only)]
    today([Today's page<br/>On the water now]):::ext
    all([All reports<br/>/reports/]):::ext

    rider --> form -- "+ bot check" --> worker --> kv
    david -- approve / block --> worker
    kv -- "live, approved only" --> today
    kv -- GET /sessions --> daily --> sessions --> all

    classDef hot fill:#EB1F1F,stroke:#9E0F14,stroke-width:3px,color:#fff,font-weight:bold
    classDef ext fill:#5B3FD9,stroke:#3A2899,stroke-width:3px,color:#fff,font-weight:bold
```

**Where it lives.** As in slice 14: Cloudflare KV is only a mailbox that keeps reports for 14 days and can be wiped without losing anything. The daily job copies approved reports into `data/sessions/<day>.json` in git, which is the record. There's no database to look after.

## Slice 18: Open log, approved phones

Branch `feat/log-approval`.

Hiding the log page doesn't keep anyone out, because the repo is public. So the page becomes open. Logging stays easy: no login and no picture puzzles. Instead, a phone's first report waits until David says it's OK, and Cloudflare's invisible bot check stops scripts.

- **FR-18.1** **Open page:** `/log/` is linked from every page ("Log" in the header). Anyone can use it. *Changes FR-14.2, which kept it unlinked.* *Slice 21 adds links from today's page (FR-21.1, FR-21.2).*
- **FR-18.2** **Name or nickname:** 1–20 characters, which can be letters in any language, digits, spaces, `-`, `_` or `'`. The page says names are public and a nickname is fine. *Changes FR-14.1, which allowed only letters, digits, `-` and `_`.*
- **FR-18.3** **Phone key:** the first time a phone sends anything, the page makes a random phone key and keeps it in `localStorage`. Every write carries it. The Worker keeps only its SHA-256, as the phone's id, and only the phone that created a report can change it (403 otherwise). The key is never returned by `GET`, written to `data/` or logged.
  - *Why:* report ids are public once a page lists them, so without a key anyone could rewrite anyone's report.
  - A phone whose browser data is cleared gets a new key and counts as a new phone.
  - *Changes FR-14.6, which relied on the page remembering ids.*
- **FR-18.4** **New phones wait.** The Worker keeps a list of phones (by key hash) with the name each last used and a status: **waiting**, **approved** or **blocked**.
  - A phone's first write puts it on the list as waiting. Its reports are stored but kept off the site and out of `data/` until it's approved. The page tells the sender: "Thanks! Your first report shows once David has OK'd this phone."
  - Approved phones publish straight away. Blocked phones get a 403 on every write.
  - *Why per phone, not per IP address:* mobile networks change a phone's address all the time and share one address between many people, so an IP says little about who sent something. And we don't store IP addresses (FR-14.10).
- **FR-18.5** **The approve page** is `/log/approve/`, which is not linked. *Slice 21 adds every recent report, each with Delete (FR-21.5).*
  - It asks once for the admin token (Worker secret `ADMIN_TOKEN`, then kept in that phone's `localStorage`).
  - It lists the waiting phones: name, when each first wrote, and its reports. Each has **Approve** and **Block**, and the approved and blocked lists can be changed back the same way.
  - The Worker answers `GET /phones` and `POST /phones/<hash>` only with the token.
  - When phones are waiting, the daily run's GitHub Actions summary says so, e.g. `2 phones waiting for approval`: a count only, no names. The count comes from `GET /sessions`, which carries a public `waiting` number next to the reports, so the daily job needs no token.
- **FR-18.6** **Bot check:** every write carries a [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) token from the log page. The widget is in Managed mode and the page shows it only when Cloudflare wants an interaction, so people see nothing, or at most a tick box, never a picture puzzle. (Invisible mode would need a privacy policy that cites Cloudflare's Turnstile addendum; the site has none.)
  - The Worker checks the token with Cloudflare before anything else and refuses a write without a valid one.
  - Turnstile is free. Its site key is public and goes in `config/settings.yaml`; its secret is the Worker secret `TURNSTILE_SECRET`.
- **FR-18.7** **Guards:**
  - At most 100 writes a day across everyone, of which at most 20 can come from waiting phones, so a flood of new phones can't use up the day for the crew. Over the limit, the Worker answers 429 and logs it.
  - `GET /sessions` returns approved reports only.
  - Phone keys join the list of things never stored in plain text.
  - *Changes FR-14.7 (50 a day), FR-14.9 and FR-14.10.*

## Slice 19: Check-ins and beach readings

Branch `feat/check-ins`.

Tap "Going out" at the beach and "Back in" when you land, so the crew can see who's on the water and the session's times record themselves. A report can also carry wind readings from a meter at the beach. Those readings are the only real wind measurements we'll have at most Wicklow spots, because the forecast is read 3–5 km out (FR-1.11) and the nearest buoys are tens of km away.

```mermaid
flowchart LR
    tap([Rider at the beach]):::ext
    out[On the water<br/>start = now]:::hot
    done[Session<br/>rated 1–5]:::hot
    nocheck[No check-out<br/>no end time]
    nogo[Looked,<br/>didn't go out<br/>rating 0]
    check[Wind check<br/>readings only]

    tap -- Going out --> out
    out -- "Back in, then rate it" --> done
    out -. "no Back in after 6 h<br/>or 1 h after sunset" .-> nocheck
    tap -- report afterwards --> done
    tap -- didn't go out --> nogo
    tap -- meter only --> check

    classDef hot fill:#EB1F1F,stroke:#9E0F14,stroke-width:3px,color:#fff,font-weight:bold
    classDef ext fill:#5B3FD9,stroke:#3A2899,stroke-width:3px,color:#fff,font-weight:bold
```

The log page on a phone:

```text
Wing log                                     you: dave  (change)
On the water now: niall at Brittas since 10:20

Spot   [ Buckroney          ▾ ]   (Other… → [ place name      ])
                     [ Going out ]
   This doesn't watch over you: tell someone ashore when you'll be back.

── Or send a report ──────────────────────────────────────────
Day    [ Sun 29 Nov ▾ ]      Time  [ 10:00 ] – [ 10:45 ]
How was it?   ☆ ☆ ☆ ☆ ☆   [ Looked, didn't go out ]  [ Wind check only ]
Wind at the beach (optional)
   10:00  [ 5 ] kn  gusting [ 10 ]  from [ SW ▾ ]
   10:40  [ 3 ] kn  gusting [ 7  ]  from [    ▾ ]      [ + reading ]
   Measured with [ Kestrel 2000      ]  (or [ Estimate ])
Wing   [ 4.5 ] m   (optional)
Notes  [ good swell, not enough wind to ride it          ]
       Everything here is public on the site, under your name.
                                                [ Send ]
```

While you're out, the page opens on `You're out at Buckroney since 10:00  [ Back in ]`.

### Checking in and out

- **FR-19.1** **Going out:** pick a spot from the list or "Other" with a place name (as in FR-14.4) and tap **Going out**. That creates a report for today with the start set to now, no end and no rating. A phone has at most one open session, and the page shows it in place of the Going out button. *Slice 22 allows it only in daylight, one at a time (FR-22.1, FR-22.2).*
- **FR-19.2** **Back in:** sets the end to now and opens the report form with the spot, day and times filled in, ready to rate it and add readings, a wing size and a note. Rating can wait: the report can be changed for 7 days. Changes go to `PUT /sessions/<id>?day=<day>` with the phone key (FR-18.3), and each report gets a `changed` time (UTC) next to `sent`. A report stays on its day. *Slice 22 calls it I'm done and asks only for stars and a note (FR-22.3).*
- **FR-19.3** **On the water now:** the log page and today's day page show who from an approved phone has gone out and isn't back yet, e.g. `On the water: dave at Buckroney since 10:00`. It's fetched from `/sessions` when the page opens, and that response is cached 1 minute instead of 5.
  - A session with no Back in drops off the list 6 hours after it started or an hour after sunset, whichever comes first. It keeps no end time and shows as "no check-out".
  - *Changes FR-14.9's cache time.*
- **FR-19.4** **Not a safety service.** Nothing watches for someone who doesn't come back: no message, no alarm. Under the Going out button the page says "This doesn't watch over you: tell someone ashore when you'll be back." A late alert is an open question below.

### How it was, and wind at the beach

- **FR-19.5** **How it was** is one of three things:
  - a rating of **1–5**: went out;
  - **Looked, didn't go out**: rating 0, as in FR-14.4;
  - **Wind check only**: no rating. Someone at the beach sends readings without deciding whether to ride, such as a friend who lives by the sea. It needs at least one reading.

  A session started with Going out has no rating until it's rated. A wind check is stored as `wind_check: true` with no rating. *Changes FR-14.4, which always needed a rating.* *Slice 22 drops Wind check only from the page (FR-22.5).*
- **FR-19.6** **Readings:** any report can carry up to 10, each with:
  - a time, typed in Irish time and stored in UTC;
  - the wind in knots, 0–80;
  - the gust (optional), not below the wind;
  - the direction it comes from, on 16 compass points (optional).

  For example, Buckroney on 29 Nov 2026 read 5 kn gusting 10 at 10:00, then 3 gusting 7 at 10:40. The Worker checks readings like the other fields in FR-14.7. *Slice 22 drops readings from the page; they go in the note (FR-22.5).*
- **FR-19.7** **What measured it:** a report with readings says what took them, in up to 40 characters ("Kestrel 2000", "WeatherFlow on phone"), or **Estimate** for a guess from the water and the flags. The page remembers the last one used on that phone. *Slice 22 drops this from the page (FR-22.5).*
  - *Why:* handheld meters read differently, and how high you hold one changes the reading. Knowing which meter took a reading lets us compare meters later and keeps guesses apart from measurements ("Checking the meters" in [Future work](wing-alert.md#future-work)).
- **FR-19.8** The 29 Nov 2026 report, written by hand before this slice, gets its readings moved from the note into `readings`.

### Seeing the reports

- **FR-19.9** **From the beach:** the day page's list of reports (FR-14.12) is called "From the beach" and shows how it was and the readings, e.g.
  - `Buckroney 10:00–10:45 · looked, didn't go out · 10:00 5/10 kn SW, 10:40 3/7 kn (Kestrel 2000) · dave: good swell…`
  - `Brittas 09:30 · wind check · 09:30 14/19 kn SSW (estimate) · niall`

  A session still out shows "on the water", one back in but not rated yet "not rated yet", and one that dropped off (FR-19.3) "no check-out". *Changes FR-14.12.*
- **FR-19.10** **All reports page:** `/reports/`, linked from every page's header next to "Log", lists every report in `data/sessions/`, newest first and grouped by day, in the same one-line form. Each day links to its day page, and two drop-downs filter by spot and by name, in the browser. The daily job builds it, so it covers reports up to the last run; reports from today also show on today's day page.

## Open questions

- **A late alert:** someone who taps Going out could give a "back by" time, and the crew gets a message if they haven't tapped Back in an hour after it. That's only worth doing once messages are reliable: CallMeBot is free and unofficial, and it isn't sending yet. Until then FR-19.4 stands.
