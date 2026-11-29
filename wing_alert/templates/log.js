/* The session log page (slice 14): a nickname kept on the phone, a short report sent to
   the Worker. Times are typed in Irish time and sent in UTC (FR-14.8). */
(function () {
  "use strict";
  var ZONE = "Europe/Dublin", DAYS_BACK = 7, NICK = /^[A-Za-z0-9_-]{1,20}$/;
  var KEYS = { who: "wing-log-nickname", spot: "wing-log-spot", sent: "wing-log-sent" };
  var url = document.currentScript.dataset.url;
  var form = document.querySelector("form.log"), f = form.elements;
  var rating = null;

  function $(selector) { return form.querySelector(selector); }
  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  /* Irish date n days back, as YYYY-MM-DD. */
  function irishDay(back) {
    return new Date(Date.now() - back * 86400e3).toLocaleDateString("en-CA", { timeZone: ZONE });
  }
  function dayLabel(day) {
    return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  /* "2026-11-04" + "15:45" in Irish time -> "2026-11-04T15:45Z" in UTC. */
  function toUtc(day, time) {
    var guess = Date.parse(day + "T" + time + ":00Z");
    var parts = {};
    new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(guess)).forEach(function (p) { parts[p.type] = p.value; });
    var shown = Date.parse(parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute + ":00Z");
    return new Date(guess - (shown - guess)).toISOString().slice(0, 16) + "Z";
  }

  function showNickname() {
    var who = load(KEYS.who, "");
    $(".nickname").hidden = !!who;
    $(".you").hidden = !who;
    $(".you b").textContent = who;
    f.who.value = who;
  }
  function fillDays() {
    for (var back = 0; back <= DAYS_BACK; back++) {
      var day = irishDay(back), option = new Option(back ? dayLabel(day) : "Today, " + dayLabel(day), day);
      f.day.add(option);
    }
  }
  /* From the alert's link (FR-14.3), else today and the last spot used. */
  function prefill() {
    var query = new URLSearchParams(location.search);
    var spot = query.get("spot") || load(KEYS.spot, "");
    if (spot && f.spot.querySelector('option[value="' + spot + '"]')) f.spot.value = spot;
    var day = query.get("day");
    if (day && f.day.querySelector('option[value="' + day + '"]')) f.day.value = day;
    ["from", "to"].forEach(function (name) {
      var hour = Number(query.get(name));
      if (query.get(name) !== null && hour >= 0 && hour <= 23) f[name].value = String(hour).padStart(2, "0") + ":00";
    });
  }

  function setRating(value) {
    rating = value;
    form.querySelectorAll(".star").forEach(function (star) {
      star.textContent = Number(star.dataset.rating) <= value ? "★" : "☆";
      star.classList.toggle("on", Number(star.dataset.rating) <= value);
    });
    $(".nogo").classList.toggle("on", value === 0);
  }

  /* The phone's earlier report for this spot and day, if any: sending again replaces it (FR-14.6). */
  function earlier() {
    var cutoff = irishDay(DAYS_BACK);
    var sent = load(KEYS.sent, []).filter(function (s) { return s.day >= cutoff; });
    save(KEYS.sent, sent);
    return sent.filter(function (s) { return s.spot === f.spot.value && s.day === f.day.value; })[0];
  }
  function showEarlier() {
    var old = earlier();
    $(".again").hidden = !old;
    $(".again").textContent = old ? "You already sent one for this spot and day: sending again replaces it." : "";
    $(".place").hidden = f.spot.value !== "other";
  }

  function report() {
    var day = f.day.value, wing = f.wing.value ? Number(f.wing.value) : null, old = earlier();
    return {
      id: old ? old.id : undefined,
      who: f.who.value.trim(),
      spot: f.spot.value,
      place: f.spot.value === "other" ? f.place.value.trim() : undefined,
      day: day,
      start: f.from.value ? toUtc(day, f.from.value) : null,
      end: f.to.value ? toUtc(day, f.to.value) : null,
      rating: rating,
      wing: wing,
      note: f.note.value.trim(),
    };
  }
  function problem(r) {
    if (!NICK.test(r.who)) return "Pick a nickname first: 1–20 letters, digits, - or _.";
    if (r.spot === "other" && !r.place) return "Which place? Type its name.";
    if (rating === null) return "How was it? Tap the stars, or 'Looked, didn't go out'.";
    if (r.start && r.end && r.start >= r.end) return "The end time is before the start.";
    return null;
  }
  function status(text, kind) {
    var line = $(".status");
    line.textContent = text;
    line.className = "status " + (kind || "");
  }

  function send(event) {
    event.preventDefault();
    var r = report(), why = problem(r);
    if (why) return status(why, "bad");
    $(".send").disabled = true;
    status("Sending…");
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) })
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (answer) {
        if (!answer.ok) throw new Error(answer.body.error || "The server said no");
        remember(r, answer.body.id);
        status("Sent, thanks! It's on today's page now and in the archive after the next run.", "good");
        showEarlier();
      })
      .catch(function (error) { status("Not sent: " + error.message, "bad"); })
      .then(function () { $(".send").disabled = false; });
  }
  function remember(r, id) {
    save(KEYS.who, r.who);
    save(KEYS.spot, r.spot);
    var sent = load(KEYS.sent, []).filter(function (s) { return s.id !== id; });
    sent.push({ id: id, spot: r.spot, day: r.day });
    save(KEYS.sent, sent);
    showNickname();
  }

  form.querySelectorAll(".rating button").forEach(function (button) {
    button.addEventListener("click", function () { setRating(Number(button.dataset.rating)); });
  });
  $(".change").addEventListener("click", function () {
    $(".nickname").hidden = false;
    $(".you").hidden = true;
    f.who.focus();
  });
  f.spot.addEventListener("change", showEarlier);
  f.day.addEventListener("change", showEarlier);
  form.addEventListener("submit", send);
  fillDays();
  showNickname();
  prefill();
  showEarlier();
})();
