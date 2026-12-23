# A simpler log page

Status: **agreed** (29 Nov 2026). Built.

Part of the [wing-alert spec](wing-alert.md): slice 22. Requirement IDs (`FR-22.x`) are unique across all spec files. It changes the log page from slices 14 and 19 ([session-log.md](session-log.md), [check-ins.md](check-ins.md)) and today's log button from slice 21 ([log-links.md](log-links.md)); each FR it changes there has a one-line note pointing back.

David tried slice 19 on his phone on 29 Nov 2026. The form had too many fields (times, wing, readings, meter, wind check), and he wouldn't bother filling them in himself. Going out after dark also started sessions that ended at once, so the page never showed Back in and let him go out again and again. This slice cuts the page down to **stars and a note**: everything else goes in the note, and slice 20 (Groq) can read it out later.

Only the page changes. The Worker still accepts every field from slices 14 and 19, so old reports, the 29 Nov readings and the day pages keep working.

Branch `feat/simple-log`.

The log page on a phone:

```text
Wing log                                    you: dave  (change)
On the water: niall at Brittas since 10:20

Spot   [ Buckroney          ▾ ]
                     [ Going out ]
   This doesn't watch over you: tell someone ashore when you'll be back.

── Forgot to tap Going out? Send a report ────────────────────
Day    [ Sun 29 Nov ▾ ]
How was it?   ☆ ☆ ☆ ☆ ☆   [ Looked, didn't go out ]
Notes  ┌──────────────────────────────────────────┐
       │ Wing and board:                          │
       │ Wind at the beach (meter or a guess):    │
       │ Water: chop, waves, shore break:         │
       │ Gusts or shifts:                         │
       │ Who it suits:                            │
       └──────────────────────────────────────────┘
                                                [ Send ]
```

While you're out:

```text
You're out at Buckroney since 10:00
                     [ I'm done ]
```

After **I'm done**, the same stars, "Looked, didn't go out" and note, with **Send**.

- **FR-22.1** **Going out only in daylight:** from an hour after sunset until midnight, the Going out button is replaced by "The log closes an hour after sunset: send a report below instead." A session started then would drop off at once (FR-19.3). *Changes FR-19.1.* *Slice 27 says "send a report instead", as the form can now sit beside it (FR-27.1).*
- **FR-22.2** **One session at a time:** once Going out is sent, the page shows "You're out at Buckroney since 10:00" and **I'm done** in place of Going out, until I'm done or the session drops off. The button is disabled while it's sending, so a double tap sends once. *Changes FR-19.1.*
- **FR-22.3** **I'm done** (was Back in) sets the end to now, as FR-19.2 did, and shows the stars and the note for that session. Rating can still wait: the report can be changed for 7 days. *Changes FR-19.2.*
- **FR-22.4** **A report after the fact:** for a session without Going out (forgot to tap it, or looked and didn't go out), "Send a report" takes the spot, the day (today or up to 7 days back), the stars or "Looked, didn't go out", and the note. Sending again for the same spot and day changes that report (FR-14.6).
- **FR-22.5** **Stars and the note only:** the page no longer asks for times, wing size, readings, what measured them, or "Wind check only". The times come from Going out and I'm done. The alert link (FR-14.3) still fills in the spot and day. *Changes FR-14.3, FR-14.4, FR-19.5, FR-19.6 and FR-19.7 on the page only; the Worker still accepts those fields.*
- **FR-22.6** **The note prompts what to say:** the empty note box shows, one per line, what's worth mentioning:
  - Wing and board
  - Wind at the beach (meter or a guess)
  - Water: chop, waves, shore break
  - Gusts or shifts
  - Who it suits

  The prompt disappears as soon as you type, and the box grows to fit, so a dictated note is easy to read back.
- **FR-22.7** **Today's page knows you're out:** the log button on the Best spot card (FR-21.1) follows the phone's state:
  - not out, in daylight: **I'm going out at Buckroney · Log a session**;
  - out (a session from this phone that hasn't dropped off): **You're out at Buckroney since 10:00 · I'm done**, opening the log page on I'm done;
  - after dark (FR-22.1): **Log a session**.

  *Changes FR-21.1.* *Slice 24 shortens the words, not the states (FR-24.6).*
