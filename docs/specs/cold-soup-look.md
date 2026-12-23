# The Cold Soup look

Status: **done** (23 Dec 2026), built one slice at a time.

Part of the [wing-alert spec](wing-alert.md): slices 23–28. Requirement IDs (`FR-23.x` to `FR-28.x`) are unique across all spec files.

The [home page](https://daplein.github.io/) became a living picture of the Wicklow coast on 23 Dec 2026. Wing Alert gets the same look: every page is restyled, and the day page opens on a picture that follows the forecast. David agreed the design on a private prototype, built from the real pages of 23 Dec.

## What stays the same

- **When it says go:** the forecast rules, scores, windows and shore break levels.
- **Alerts:** the WhatsApp messages, for when they're switched on (no phone numbers are set up yet).
- **The log:** how sessions are sent, approved, changed and deleted. The Worker doesn't change.
- **Old links:** `days/<date>.html`, `spots.html#<spot>`, `weeks/<date>.html`, `reports/`, and `log/?spot=…&day=…` from old alerts all keep working.
- **Wind colours:** grey under 10 knots, green 10–20, orange 20–30, red over 30. Only the shades change.
- **Cost:** still free, with no server.

## The day page

```text
Phone
┌────────────────────────────────┐
│ (wave) Wing Alert              │  the picture: coast, weather,
│ Today  All days  Spots  Log …  │  rider and bowl for this day
│ ‹  Today, Wed 23 December  ›   │
│ Buckroney                      │
│ 10:00 to 15:00                 │
│ ┌────────────────────────────┐ │
│ │ 15 to 25 knots from the    │ │
│ │ south-southwest, gusts 35  │ │
│ │ ⚠ Shore break: watch out   │ │
│ │ Now at East Pier: 33 kn  ⌄ │ │  today only
│ └────────────────────────────┘ │
│ ( I'm going, log a session )   │
├────────────────────────────────┤
│ Wind along the coast           │  one big map
│ ‹  09:00  [12:00]  15:00  ›    │
├────────────────────────────────┤
│ Blowing now                    │  live readings
├────────────────────────────────┤
│ Tide and wind, hour by hour    │  tide chart and table
├────────────────────────────────┤
│ From the beach                 │  reports, if any
├────────────────────────────────┤
│ The next few days              │
└────────────────────────────────┘
```

## Slices

One branch and one PR each, in this order. The site works after every one: a page that isn't converted yet keeps its old look.

| Slice | What | Branch |
|---|---|---|
| 23 | Groundwork: weather, and a summary file for the home page. Nothing looks different yet | `feat/day-weather` |
| 24 | Day page, with the shared header, footer, colours and fonts | `feat/look-day` |
| 25 | All days and the weekly report | `feat/look-days` |
| 26 | Spots | `feat/look-spots` |
| 27 | Log and the approve page | `feat/look-log` |
| 28 | Reports, then remove the old styles | `feat/look-reports` |

### Slice 23: Groundwork

- **FR-23.1** **Temperature and sky.** The Open-Meteo request (FR-1.2) also asks for `temperature_2m` and `weather_code`. Each hour in the archive (FR-2.1) keeps both.
- **FR-23.2** **Weather never blocks the forecast.** If either value is missing, the hour is kept without it, and the scores, windows and alerts are exactly the same.
- **FR-23.3** **The day's weather**, for the picture and its one line of text:
  - **Hour and place:** the middle hour of the best window (FR-1.5), at its spot. With no window, 12:00 at Brittas Bay.
  - **Temperature:** that hour's, rounded.
  - **Sky:** from that hour's weather code: clear (0–1), snow (71–77, 85, 86), storm (95 and up), rain (all others from 51), else cloudy. Any gust over `max_gust` in those hours also makes it a storm.
  - **Wind, gusts and waves:** the mean wind, top gust and highest waves over the window; with no window, over 10:00–16:00.
- **FR-23.4** **A summary file per day.** The build writes `days/<date>.json` next to each day page: the best window (spot, hours, wind, gusts, direction, shore break) or none, and the day's weather (FR-23.3).
- **FR-23.5** **The home page reads that file.** Today it takes the best spot out of the day page's `.best` box, so restyling that box would empty the Wing Alert part of the home page. It switches to the summary file before slice 24 goes live, and falls back to the old way if the file is missing. This is a change in `daplein.github.io`.

### Slice 24: The day page

- **FR-24.1** **The picture.** The page opens on the coast drawn for that day: season, sky, wind, waves, and turbines that turn with the wind. The rider follows Wing Alert's answer: a wing foiler when there's a window, with a bigger wing in lighter wind, and someone paddling, e-foiling or on a mountain bike when there isn't. Clothes follow the temperature.
- **FR-24.2** **Same drawings as the home page.** The page loads them from the home page's address (`/home/parts.js`, `cold-soup.js`, `scene.js`), like the visitor counter (FR-2.10), so a fix to the rider shows in both places. The page's text is in its HTML: if the drawings don't load, the answer is still there on a plain background.
- **FR-24.3** **Time of day.** Today's picture turns to sunset and night with the real time. Every other day is shown in daylight. A page left open redraws when you come back to it.
- **FR-24.4** **The answer on the picture:** the date with ‹ › to the days before and after, the best spot, its hours, the wind in words, temperature and sky, and the shore break warning. With no window it says "No wing day" (today: "No wing today") and why. Days after tomorrow also say "may still change" (FR-9.3). *Replaces the best box (FR-9.5).*
- **FR-24.5** **Now line**, today only: the newest reading from the first station in `stations.yaml` that has one from the last 3 hours, e.g. `Now at East Pier: 33 knots, gusts 46`. Tapping it goes to Blowing now. No recent reading, no line.
- **FR-24.6** **Log button:** as in FR-22.7, with the same three states. Who's on the water (FR-19.3) shows above it.
- **FR-24.7** **One big map** in place of one per hour: spot names on the land, arrows, wind and gusts out at sea, and the best spot with a yellow dot and a bigger name. Hour buttons change it, and it opens on the same hour as before (FR-9.7). On long summer days with more than four map hours, the buttons on a phone say `06`, `09`, `12`… so they fit. *Changes FR-3.1, FR-3.2 and FR-9.7.*
- **FR-24.8** **Stepping through the days on the map:** ‹ › go through the hours, then on to the next day's first map or back to the previous day's last (FR-9.7). The day and hour are written above the buttons, and the new page opens with the map at the same place on the screen.
- **FR-24.9** **Seapoint's corner** is zoomed in until the harbour piers are clear. Its arrow is right above the spot, before the harbour, where the crew goes out. It says "Seapoint" and "40 km north", not "Dublin Bay".
- **FR-24.10** **Gone from the maps:** the tide marks (the tide chart and the High and Low tags in the table show them) and tap to enlarge.
- **FR-24.11** **Blowing now**, today only: one tile per station with wind, direction, gusts, waves, how far away it is and when it was measured, from the same fetch as today (FR-11.5). A reading older than 3 hours isn't shown. Other days keep their line about why there are no readings (FR-11.7). *Replaces the Now line's list (FR-11.5).*
- **FR-24.12** **Tide and wind, hour by hour:** the same table and tide chart, with everything they do today: hours pinned at the top, the hour cursor, sunrise and sunset, tide tags, rideable outlines, measured rows and logged hours. The chart is taller, and drawn warning signs replace the emoji.
- **FR-24.13** **From the beach** (FR-14.12) comes after the table. **The next few days**, last, is the day strip (FR-9.4, FR-17.1): the same days and details as larger tiles.
- **FR-24.14** **Order:** picture, map, Blowing now, hour by hour, From the beach, next few days. *Changes FR-9.5.*
- **FR-24.15** **On every converted page:** the shared header (FR-24.20) with the current page underlined, and a footer with the forecast's issue time, the credits (FR-2.6, FR-11.6) and the visitor counter (FR-2.10).

- **FR-24.20** **Back to the home page.** In the header, the little wave logo opens the Cold Soup home page (`https://daplein.github.io/`), and the words "Wing Alert" beside it open today's forecast. They are two separate links, each at least 44 px high and wide with a gap between them, so a thumb doesn't hit the wrong one. The wave's label for screen readers is "Cold Soup home page".

### Slice 25: All days and the weekly report

- **FR-25.1** **Calendar:** the same content as slice 16, with each day filled in its wind colour. Today is outlined, and outlooks are dashed.
- **FR-25.2** **Weekly report:** the picture of the best session's day, with the number of good days, that session and a button to its day on top, and ‹ › to the weeks before and after. Then the week day by day, in the same tiles as the calendar, with every other spot that was good. Missed sessions and alerts only show for weeks when WhatsApp alerts were in use; they never have been so far. Not in the prototype: David sees it before it's merged.

### Slice 26: Spots

- **FR-26.1** **Coast map with compasses.** The page opens on a map of the coast with a small compass at each spot. Its yellow part is the wind that works there, drawn from `directions` in `config/spots.yaml`, so it always matches what the alerts use. A list beside it says the same in words.
- **FR-26.2** **Guides:** one section per spot from its Markdown file, as today (FR-2.7), with its compass, a Google Maps button and its videos. On a phone the videos scroll sideways.
- **FR-26.3** **Beach maps** (added 23 Dec 2026, from David's own notes and marked-up satellite pictures). A spot with an entry in `config/spot_maps.yaml` (Arklow and Buckroney) shows a drawn map of its beach: parking, safe landing places, rocks, the path down and where it's fun. The guide's tables sit beside it and carry the same signs, and each parking place links to directions. The satellite pictures are Google's, so the maps are drawn from OpenStreetMap data instead.

### Slice 27: Log and the approve page

- **FR-27.1** **Log:** the form from slice 22, with the same fields and rules, in two parts: **Before** with a big Going out button, and **After** with the day, stars and note.
- **FR-27.2** **Approve page:** the same steps in the new look. It stays unlinked (FR-18.5). Phones waiting for an OK come first, with what they sent and big Approve and Block buttons; approved and blocked phones and recent reports follow. Delete asks in place. Not in the prototype: David sees it before it's merged.

### Slice 28: Reports, and cleaning up

- **FR-28.1** **Reports:** one card per report with its spot, day, stars, name, note and readings. Long notes open with "Read it all". Filters as in FR-19.10, plus a button to the log.
- **FR-28.2** **Remove what's left** of the old look: its stylesheet and the old logo; the browser tab shows the wave from the header. (The old map code went with slice 24.)

## For every page

- **FR-24.21** **Fonts from our own site.** Figtree and Gabarito are served with the pages, not from Google Fonts, so a visitor's browser doesn't contact Google.
- **FR-24.16** **Phone first:** nothing scrolls sideways at 360 px except the hour table on long summer days and the video rows. Buttons are at least 44 px high.
- **FR-24.17** **Dark version**, following the phone's setting, as today.
- **FR-24.18** **Less motion:** when the phone asks for reduced motion, the picture stands still.
- **FR-24.19** **Old days** have no weather in the archive. Their picture is cloudy, the rider dresses for the season, and the text leaves out temperature and sky.

## Checking each slice

- The usual tests, named after their requirement IDs.
- Every converted page at 360, 390, 820, 1280 and 1920 px, light and dark.
- Slice 23: the alerts and windows from a saved forecast are identical with and without weather.
- Slices 23 and 24: the home page still shows today's best spot after each deploy.
- Slice 27: one real Going out, I'm done, report and delete, from David's phone.

## Still open

**Wicklow Harbour's wind.** `config/spots.yaml` accepts 280° (west) round to 20° (north-northeast), but the note beside it says "NW → N". The alerts use the range as set, and the Spots compass will show it. If it's wrong, the fix is its own small change.
