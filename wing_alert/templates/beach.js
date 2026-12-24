/* What the day page and the log page share about reports from the beach (slices 14 and
   19): Irish time, who's on the water now, and one line per report. Text only, never
   HTML from a report. */
(function () {
  "use strict";
  var ZONE = "Europe/Dublin", OUT_HOURS = 6, AFTER_SUNSET_HOURS = 1, HOUR = 3600e3;

  function at(time) { return new Date(time.replace("Z", ":00Z")); }
  function clock(time) { return at(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: ZONE }); }
  function irishDay(date) { return (date || new Date()).toLocaleDateString("en-CA", { timeZone: ZONE }); }

  /* "2026-11-04" + "15:45" in Irish time -> "2026-11-04T15:45Z" in UTC. */
  function toUtc(day, time) {
    var guess = Date.parse(day + "T" + time + ":00Z"), parts = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess)).forEach(function (p) { parts[p.type] = p.value; });
    var shown = Date.parse(parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute + ":00Z");
    return new Date(guess - (shown - guess)).toISOString().slice(0, 16) + "Z";
  }

  /* Gone out and not back: drops off 6 h after the start or an hour after sunset (FR-19.3). */
  function isOut(r, sunset, now) {
    if (r.wind_check || r.rating != null || !r.start || r.end) return false;
    var start = at(r.start).getTime(), limit = start + OUT_HOURS * HOUR;
    if (sunset) limit = Math.min(limit, at(toUtc(irishDay(at(r.start)), sunset)).getTime() + AFTER_SUNSET_HOURS * HOUR);
    return (now || new Date()).getTime() < limit;
  }
  /* From an hour after sunset the log takes no Going out (FR-22.1). */
  function isDark(day, sunset, now) {
    if (!sunset) return false;
    return (now || new Date()).getTime() >= at(toUtc(day, sunset)).getTime() + AFTER_SUNSET_HOURS * HOUR;
  }
  function onWater(sessions, sunset, names, now) {
    var out = sessions.filter(function (r) { return isOut(r, sunset, now); });
    return out.length ? "On the water: " + out.map(function (r) {
      return r.who + " at " + (r.place || names[r.spot] || r.spot) + " since " + clock(r.start);
    }).join(" · ") : "";
  }

  /* How it was (FR-19.5), as the built pages say it. */
  function how(r, sunset, now) {
    if (r.wind_check) return "wind check";
    if (r.rating == null) return isOut(r, sunset, now) ? "on the water" : r.end ? "not rated yet" : "no check-out";
    return r.rating ? "★★★★★".slice(0, r.rating) : "looked, didn't go out";
  }
  function readings(r) {
    var list = (r.readings || []).map(function (x) {
      return clock(x.time) + " " + x.wind + (x.gust != null ? "/" + x.gust : "") + " kn" + (x.direction ? " " + x.direction : "");
    });
    return list.length ? list.join(", ") + (r.meter ? " (" + r.meter + ")" : "") : "";
  }
  function times(r) { return r.start ? clock(r.start) + (r.end ? "–" + clock(r.end) : "") : ""; }

  /* Same shape as the built lines (FR-19.9). */
  function line(r, names, sunset) {
    var item = document.createElement("li");
    item.dataset.id = r.id;
    item.dataset.changed = r.changed || r.sent || "";
    function add(tag, text, cls) {
      var node = tag ? document.createElement(tag) : document.createTextNode(text);
      if (tag) { node.textContent = text; if (cls) node.className = cls; }
      item.appendChild(node);
    }
    add("b", r.place || names[r.spot] || r.spot);
    add(null, (r.start ? " " + times(r) : "") + " · ");
    add("span", how(r, sunset), "how");
    add(null, (r.wing ? " · " + r.wing + " m" : "") + (readings(r) ? " · " + readings(r) : "") + " · ");
    add("span", r.who, "who");
    if (r.note) add(null, ": " + r.note);
    return item;
  }

  window.Beach = { ZONE: ZONE, at: at, clock: clock, irishDay: irishDay, toUtc: toUtc, isOut: isOut, isDark: isDark, onWater: onWater, how: how, times: times, readings: readings, line: line };
})();
