# Log links and deleting

Status: **agreed** (29 Nov 2026). Built.

Part of the [wing-alert spec](wing-alert.md): slice 21. Requirement IDs (`FR-21.x`) are unique across all spec files. It builds on the session log ([session-log.md](session-log.md), slice 14) and the open log ([check-ins.md](check-ins.md), slice 18), and comes before slice 19, so the order is 14, 18, 21, 19. Each FR here that changes an earlier FR says so, and that FR has a one-line note pointing back.

The log works, but it's hard to find, and a report sent by mistake can only be removed by David in git. This slice puts the log one tap away from the forecast. It also lets you delete your own reports, and lets David delete anyone's.

Branch `feat/log-links`.

```mermaid
flowchart LR
    rider([Rider's phone]):::ext
    david([David<br/>approve page]):::ext
    worker[Worker<br/>DELETE /sessions/id]:::hot
    kv[(Cloudflare KV<br/>reports + deleted ids)]
    daily[Daily job]:::hot
    sessions[(data/sessions/<br/>in git)]

    rider -- "own report, phone key,<br/>up to 7 days" --> worker
    david -- "any report,<br/>admin token" --> worker
    worker --> kv
    kv -- "GET /sessions:<br/>reports + deleted ids" --> daily
    daily -- "removes deleted ids<br/>(last 8 days)" --> sessions

    classDef hot fill:#EB1F1F,stroke:#9E0F14,stroke-width:3px,color:#fff,font-weight:bold
    classDef ext fill:#5B3FD9,stroke:#3A2899,stroke-width:3px,color:#fff,font-weight:bold
```

## Links to the log

"Log" in every page's header is already there (FR-18.1). On top of that, today's page gets two shortcuts. "Today's page" means the page whose day is today in Irish time, checked in the browser like the live reports (FR-14.12). A page built in the afternoon is still on the site after midnight, and it mustn't offer to log a session on the wrong day.

- **FR-21.1** **On the Best spot card:** a button that opens the log for the best window, with the same link values as the alert (FR-14.3): `/log/?spot=buckroney&day=2026-11-29&from=9&to=15`. *Slice 22 makes the button follow whether you're out (FR-22.7).*
  - Until slice 19 lands it reads **Log a session**. From slice 19 it reads e.g. **I'm going out at Buckroney · Log a session**, and the log page opens with that spot ready for Going out.
  - No button when nothing is rideable.
- **FR-21.2** **In the forecast table:** a small log button beside each spot's name opens `/log/?spot=<id>&day=<today>`. The spot's name still links to `spots.html#<id>`.
- **FR-21.3** **One log page:** both links open `/log/`, never a separate page. Going out and sending a report stay on that one page, as slice 19's sketch shows.

## Deleting reports

- **FR-21.4** **Delete your own report:** the log page lists the reports this phone has sent in the last 7 days (the ids it remembers, FR-14.6), newest first, each with **Delete**. Delete asks "Delete this report?" first.
  - It sends `DELETE /sessions/<id>?day=<day>` with the phone key (FR-18.3) and a bot check token (FR-18.6), like any write. It also counts toward the daily cap (FR-18.7).
  - The Worker deletes only a report this phone sent, and only while its day is within the 7 days a report can be changed (FR-14.7). Any other phone gets a 403, and so does a report older than 7 days. An unknown id gets a 404.
- **FR-21.5** **David deletes any report:** the approve page (FR-18.5) also lists every report KV still has (the last 14 days), newest first, from approved, waiting and blocked phones alike, each with **Delete**. *Slice 27 asks "Delete? Yes / No" in place, as on the log page (FR-27.2).*
  - It sends the same `DELETE`, but with the admin token instead of a phone key, and needs no bot check.
  - A report more than 8 days old is past the daily job's reach (FR-21.7), so for those the page also says "Also delete it from `data/sessions/` in git".
- **FR-21.6** **Deletions stick:**
  - The Worker removes the report from `sessions:<day>`. It keeps its id in a deleted list for that day (`deleted:<day>`) for 14 days.
  - `GET /sessions?day=` returns those ids as `deleted`. Ids are public anyway, since the day pages list them.
  - The daily job removes the deleted ids from `data/sessions/<day>.json`, and removes the file if nothing is left. Otherwise the 8-day copy (FR-14.9) would bring a report back from git.
  - Today's page drops a deleted report when it fetches `/sessions`, even before the next run.
  - *Changes FR-14.9, which only ever added reports.*
- **FR-21.7** **After 8 days, delete by hand:** the daily job only looks at the last 8 days. Deleting an older report means David edits `data/sessions/<day>.json` in git by hand, as FR-14.6 said for everything before this slice. *Slice 29: no longer needed for reports the approve page lists (FR-29.2).*
