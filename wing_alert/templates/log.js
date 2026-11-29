/* The log page (slices 14, 18, 19, 21): Going out and Back in, or a report with how it was,
   wind readings from the beach, a wing and a note. Times are typed in Irish time and sent in
   UTC (FR-14.8). Uses beach.js (Beach) and logkit.js (LogKit). */
(function () {
  "use strict";
  var DAYS_BACK = 7, MAX_READINGS = 10, NAME = /^[\p{L}\p{N} _'-]{1,20}$/u;
  var K = LogKit.KEYS, load = LogKit.load, save = LogKit.save;
  var form = document.querySelector("form.log"), f = form.elements;
  var sunsets = JSON.parse(document.getElementById("sunsets").textContent);
  var names = {};
  var rating = null, estimate = false;

  function $(selector) { return form.querySelector(selector); }
  function today() { return Beach.irishDay(); }
  function dayBack(back) { return Beach.irishDay(new Date(Date.now() - back * 86400e3)); }
  function nowUtc() { return new Date().toISOString().slice(0, 16) + "Z"; }
  function dayLabel(day) {
    return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  function spotName(spot, place) { return place || names[spot] || spot; }
  function status(text, kind) {
    var line = $(".status");
    line.textContent = text;
    line.className = "status " + (kind || "");
  }
  function who() { return f.who.value.replace(/[‘’]/g, "'").trim(); }  /* phones type a curly apostrophe */

  /* ---- Name, days, and the link from an alert or today's page (FR-14.3, FR-21.1) ---- */
  function showName() {
    var saved = load(K.who, "");
    $(".nickname").hidden = !!saved;
    $(".you").hidden = !saved;
    $(".you b").textContent = saved;
    f.who.value = saved;
  }
  function fillDays() {
    for (var back = 0; back <= DAYS_BACK; back++) {
      var day = dayBack(back);
      f.day.add(new Option(back ? dayLabel(day) : "Today, " + dayLabel(day), day));
    }
  }
  function prefill() {
    var query = new URLSearchParams(location.search), spot = query.get("spot") || load(K.spot, "");
    if (spot && f.spot.querySelector('option[value="' + spot + '"]')) f.spot.value = spot;
    var day = query.get("day");
    if (day && f.day.querySelector('option[value="' + day + '"]')) f.day.value = day;
    ["from", "to"].forEach(function (name) {
      var hour = Number(query.get(name));
      if (query.get(name) !== null && hour >= 0 && hour <= 23) f[name].value = String(hour).padStart(2, "0") + ":00";
    });
  }

  /* ---- Going out and Back in (FR-19.1, FR-19.2) ---- */
  function openSession() {
    var open = load(K.open, null);
    if (open && !Beach.isOut(open, sunsets[open.day])) { save(K.open, null); open = null; }  /* no check-out */
    return open;
  }
  function showOut() {
    var open = openSession();
    $(".going").hidden = !!open;
    $(".out").hidden = !open;
    if (!open) return;
    $(".out-spot").textContent = spotName(open.spot, open.place);
    $(".out-since").textContent = Beach.clock(open.start);
  }
  function goOut() {
    if (!NAME.test(who())) return status("Pick a name first: up to 20 letters, digits, spaces, - _ or '.", "bad");
    if (f.spot.value === "other" && !f.place.value.trim()) return status("Which place? Type its name.", "bad");
    var r = { who: who(), spot: f.spot.value, place: f.spot.value === "other" ? f.place.value.trim() : undefined,
      day: today(), start: nowUtc(), end: null, rating: null };
    busy("Going out…");
    LogKit.write("POST", r).then(function (answer) {
      remember(r, answer.id);
      save(K.open, { id: answer.id, who: r.who, spot: r.spot, place: r.place, day: r.day, start: r.start });
      showOut();
      status(answer.phone === "waiting" ? "Have fun! You show as out once David has OK'd this phone." : "Have fun! The crew can see you're out.", "good");
    }).catch(failed("Not sent")).then(done);
  }
  function backIn() {
    var open = openSession();
    if (!open) return showOut();
    var end = new Date(Math.max(Date.now(), Beach.at(open.start).getTime() + 60e3)).toISOString().slice(0, 16) + "Z";
    var r = Object.assign({}, open, { who: who() || open.who, end: end, rating: null });
    busy("Back in…");
    LogKit.write("PUT", r).then(function () {
      save(K.open, null);
      remember(r, r.id);
      fillFrom(r);
      status("Welcome back! How was it? You can rate it now or within 7 days.", "good");
      $(".rating").scrollIntoView({ behavior: "smooth", block: "center" });
    }).catch(failed("Not sent")).then(done);
  }
  function fillFrom(r) {
    f.spot.value = r.spot;
    if (r.place) f.place.value = r.place;
    f.day.value = r.day;
    f.from.value = Beach.clock(r.start);
    f.to.value = r.end ? Beach.clock(r.end) : "";
    showOut();
    showEarlier();
  }
  function busy(text) { form.querySelectorAll("button.big, .send").forEach(function (b) { b.disabled = true; }); status(text); }
  function done() { form.querySelectorAll("button.big, .send").forEach(function (b) { b.disabled = false; }); }
  function failed(what) { return function (error) { status(what + ": " + error.message, "bad"); }; }

  /* ---- How it was (FR-19.5) ---- */
  function setRating(value) {
    rating = value;
    form.querySelectorAll(".star").forEach(function (star) {
      var on = typeof value === "number" && Number(star.dataset.rating) <= value;
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
    });
    $(".nogo").classList.toggle("on", value === 0);
    $(".check").classList.toggle("on", value === "check");
    if (value === "check" && !readingRows().length) addReading();
  }

  /* ---- Wind at the beach (FR-19.6, FR-19.7) ---- */
  function readingRows() { return Array.prototype.slice.call(form.querySelectorAll(".reading")); }
  function addReading() {
    if (readingRows().length >= MAX_READINGS) return;
    var row = document.getElementById("reading-row").content.firstElementChild.cloneNode(true);
    row.querySelector('[name="r-time"]').value = f.day.value === today() ? Beach.clock(nowUtc()) : f.from.value;
    row.querySelector(".remove-reading").addEventListener("click", function () { row.remove(); showMeter(); });
    $(".rows").appendChild(row);
    showMeter();
    row.querySelector('[name="r-wind"]').focus();
  }
  function showMeter() {
    $(".meter").hidden = !readingRows().length;
    $(".add-reading").hidden = readingRows().length >= MAX_READINGS;
  }
  function setEstimate(on) {
    estimate = on;
    $(".estimate").classList.toggle("on", on);
    $(".estimate").setAttribute("aria-pressed", String(on));
    f.meter.disabled = on;
  }
  function readings(day) {
    return readingRows().map(function (row) {
      var get = function (name) { return row.querySelector('[name="' + name + '"]').value; };
      if (get("r-wind") === "") return null;
      return { time: get("r-time") ? Beach.toUtc(day, get("r-time")) : "", wind: Number(get("r-wind")),
        gust: get("r-gust") === "" ? null : Number(get("r-gust")), direction: get("r-direction") || null };
    }).filter(Boolean);
  }
  function meter(list) { return list.length ? (estimate ? "estimate" : f.meter.value.trim()) : null; }

  /* ---- The report (FR-14.4, FR-19.5 to FR-19.7) ---- */
  function earlier() {
    var cutoff = dayBack(DAYS_BACK);
    var sent = load(K.sent, []).filter(function (s) { return s.day >= cutoff; });
    save(K.sent, sent);
    return sent.filter(function (s) { return s.spot === f.spot.value && s.day === f.day.value; }).pop();
  }
  function showEarlier() {
    var old = earlier();
    $(".again").hidden = !old;
    $(".again").textContent = old ? "You already sent one for this spot and day: sending again changes it." : "";
    $(".place").hidden = f.spot.value !== "other";
  }
  function report() {
    var day = f.day.value, old = earlier(), list = readings(day);
    return {
      id: old ? old.id : undefined, who: who(), spot: f.spot.value,
      place: f.spot.value === "other" ? f.place.value.trim() : undefined, day: day,
      start: f.from.value ? Beach.toUtc(day, f.from.value) : null, end: f.to.value ? Beach.toUtc(day, f.to.value) : null,
      rating: rating === "check" ? null : rating, wind_check: rating === "check",
      readings: list, meter: meter(list),
      wing: f.wing.value ? Number(f.wing.value) : null, note: f.note.value.trim(),
    };
  }
  function problem(r) {
    if (!NAME.test(r.who)) return "Pick a name first: up to 20 letters, digits, spaces, - _ or '.";
    if (r.spot === "other" && !r.place) return "Which place? Type its name.";
    if (rating === null && !r.start) return "How was it? Tap the stars, 'Looked, didn't go out' or 'Wind check only'.";
    if (r.wind_check && !r.readings.length) return "A wind check needs at least one reading.";
    if (r.readings.some(function (x) { return !x.time; })) return "Each reading needs a time.";
    if (r.readings.some(function (x) { return x.gust != null && x.gust < x.wind; })) return "A gust can't be below the wind.";
    if (r.readings.length && !r.meter) return "What measured the wind? Type the meter, or tap Estimate.";
    if (r.start && r.end && r.start >= r.end) return "The end time is before the start.";
    return null;
  }
  function send(event) {
    event.preventDefault();
    var r = report(), why = problem(r);
    if (why) return status(why, "bad");
    busy("Sending…");
    LogKit.write(r.id ? "PUT" : "POST", r).then(function (answer) {
      remember(r, answer.id);
      if (r.meter) save(K.meter, r.meter);
      status(answer.phone === "waiting" ? "Thanks! Your first report shows once David has OK'd this phone."
        : "Sent, thanks! It's on today's page now and in the archive after the next run.", "good");
      showEarlier();
    }).catch(failed("Not sent")).then(done);
  }
  function remember(r, id) {
    save(K.who, r.who);
    save(K.spot, r.spot);
    var sent = load(K.sent, []).filter(function (s) { return s.id !== id; });
    sent.push({ id: id, spot: r.spot, place: r.place, day: r.day, start: r.start, end: r.end, rating: r.rating, wind_check: r.wind_check });
    save(K.sent, sent);
    showName();
    showMine();
  }

  /* ---- This phone's reports, each with Delete (FR-21.4) ---- */
  function showMine() {
    var section = document.querySelector("section.mine"), list = section.querySelector("ul");
    var sent = load(K.sent, []).filter(function (s) { return s.day >= dayBack(DAYS_BACK); }).reverse();  /* last sent first on ties */
    sent.sort(function (a, b) { return (b.day + (b.start || "")).localeCompare(a.day + (a.start || "")); });
    list.replaceChildren.apply(list, sent.map(mineItem));
    section.hidden = !sent.length;
  }
  function mineItem(s) {
    var item = document.createElement("li"), button = document.createElement("button");
    var open = load(K.open, null), known = "rating" in s;  /* pages before slice 19 kept only the id, spot and day */
    var how = open && open.id === s.id ? "on the water" : known ? Beach.how(s, sunsets[s.day]) : "";
    item.textContent = dayLabel(s.day) + (s.start ? " " + Beach.clock(s.start) : "") + " · " + spotName(s.spot, s.place) + (how ? " · " + how : "") + " ";
    button.type = "button";
    button.className = "link delete";
    button.textContent = "Delete";
    button.addEventListener("click", function () { remove(s, button); });
    item.appendChild(button);
    return item;
  }
  function remove(s, button) {
    if (!confirm("Delete this report?")) return;
    button.disabled = true;
    LogKit.write("DELETE", { id: s.id, day: s.day }).then(function () {
      save(K.sent, load(K.sent, []).filter(function (old) { return old.id !== s.id; }));
      var open = load(K.open, null);
      if (open && open.id === s.id) save(K.open, null);
      status("Deleted.", "good");
      showMine();
      showOut();
      showEarlier();
    }).catch(function (error) { button.disabled = false; status("Not deleted: " + error.message, "bad"); });
  }

  /* ---- Who's on the water now (FR-19.3) ---- */
  function showOnWater() {
    LogKit.readDay(today()).then(function (answer) {
      var line = form.querySelector(".on-water");
      line.textContent = answer ? Beach.onWater(answer.sessions, sunsets[today()], names) : "";
      line.hidden = !line.textContent;
    });
  }

  function start() {
    f.spot.querySelectorAll("option").forEach(function (o) { names[o.value] = o.textContent; });
    form.querySelectorAll(".rating button").forEach(function (button) {
      button.addEventListener("click", function () {
        var value = button.dataset.rating;
        setRating(value === "check" ? "check" : Number(value));
      });
    });
    $(".change").addEventListener("click", function () { $(".nickname").hidden = false; $(".you").hidden = true; f.who.focus(); });
    $(".go-out").addEventListener("click", goOut);
    $(".back-in").addEventListener("click", backIn);
    $(".add-reading").addEventListener("click", addReading);
    $(".estimate").addEventListener("click", function () { setEstimate(!estimate); });
    f.spot.addEventListener("change", showEarlier);
    f.day.addEventListener("change", showEarlier);
    form.addEventListener("submit", send);
    var lastMeter = load(K.meter, "");
    if (lastMeter === "estimate") setEstimate(true); else f.meter.value = lastMeter;
    fillDays();
    showName();
    prefill();
    showEarlier();
    showOut();
    showMine();
    showOnWater();
  }
  start();
})();
