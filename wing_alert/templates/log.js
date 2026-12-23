/* The log page (slices 14, 18, 19, 21, 22): Going out and I'm done, or a report after the
   fact, each with stars and a note. Everything else goes in the note (FR-22.5). Each action
   shows its bot check and its message next to its own button. Uses beach.js (Beach) and
   logkit.js (LogKit). */
(function () {
  "use strict";
  var DAYS_BACK = 7, NAME = /^[\p{L}\p{N} _'-]{1,20}$/u;
  var K = LogKit.KEYS, load = LogKit.load, save = LogKit.save;
  var form = document.querySelector("form.log"), f = form.elements, after = form.querySelector(".after");
  var sunsets = JSON.parse(document.getElementById("sunsets").textContent);
  var names = {}, rating = null;

  function $(selector) { return form.querySelector(selector); }
  function today() { return Beach.irishDay(); }
  function dayBack(back) { return Beach.irishDay(new Date(Date.now() - back * 86400e3)); }
  function nowUtc() { return new Date().toISOString().slice(0, 16) + "Z"; }
  function dayLabel(day) {
    return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  function spotName(spot, place) { return place || names[spot] || spot; }
  function who() { return f.who.value.replace(/[‘’]/g, "'").trim(); }  /* phones type a curly apostrophe */
  /* Each action's own message line, right under its button. */
  function say(area, text, kind) {
    var line = area.querySelector(".status");
    line.textContent = text;
    line.className = "status " + (kind || "");
  }
  function waitingNote(answer, text) { return answer.phone === "waiting" ? text + " It shows once David has OK'd this phone." : text; }

  /* ---- Name, days, and the link from an alert or today's page (FR-14.3, FR-22.5) ---- */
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
  }

  /* ---- Going out and I'm done (FR-19.1, FR-22.1 to FR-22.3) ---- */
  function openSession() {
    var open = load(K.open, null);
    if (open && !Beach.isOut(open, sunsets[open.day])) { save(K.open, null); open = null; }  /* no check-out */
    return open;
  }
  function showOut() {
    var open = openSession(), dark = Beach.isDark(today(), sunsets[today()]);
    $(".going").hidden = !!open || dark;
    $(".closed").hidden = !!open || !dark;
    $(".out").hidden = !open;
    if (!open) return;
    $(".out-spot").textContent = spotName(open.spot, open.place);
    $(".out-since").textContent = Beach.clock(open.start);
  }
  function goOut() {
    var area = $(".going");
    if (!NAME.test(who())) return say(area, "Pick a name first: up to 20 letters, digits, spaces, - _ or '.", "bad");
    if (f.spot.value === "other" && !f.place.value.trim()) return say(area, "Which place? Type its name.", "bad");
    var r = { who: who(), spot: f.spot.value, place: f.spot.value === "other" ? f.place.value.trim() : undefined,
      day: today(), start: nowUtc(), end: null, rating: null };
    busy(area, "Going out…");
    LogKit.write("POST", r, area.querySelector(".bot-check")).then(function (answer) {
      remember(r, answer.id);
      save(K.open, { id: answer.id, who: r.who, spot: r.spot, place: r.place, day: r.day, start: r.start });
      showOut();
      showOnWater();
      say(area, "");
      say($(".out"), waitingNote(answer, "Have fun!"), "good");
    }).catch(failed(area, "Not sent")).then(function () { done(area); });
  }
  function imDone() {
    var open = openSession(), area = $(".out");
    if (!open) return showOut();
    var end = new Date(Math.max(Date.now(), Beach.at(open.start).getTime() + 60e3)).toISOString().slice(0, 16) + "Z";
    var r = Object.assign({}, open, { who: who() || open.who, end: end, rating: null });
    busy(area, "Saving…");
    LogKit.write("PUT", r, area.querySelector(".bot-check")).then(function () {
      save(K.open, null);
      remember(r, r.id);
      f.spot.value = r.spot;
      f.day.value = r.day;
      showOut();
      showEarlier();
      showOnWater();
      $(".or").textContent = "Welcome back! How was it at " + spotName(r.spot, r.place) + "?";
      say(after, "Tap the stars, add a note and Send, now or within 7 days.", "good");
      $(".rating").scrollIntoView({ behavior: "smooth", block: "center" });
    }).catch(failed(area, "Not saved")).then(function () { done(area); });
  }
  /* While a write is on its way, its buttons can't be tapped again (FR-22.2). */
  function lock(buttons, on) { buttons.forEach(function (b) { b.disabled = on; }); }
  function busy(area, text) { lock(buttonsOf(area), true); say(area, text); }
  function done(area) { lock(buttonsOf(area), false); }
  function buttonsOf(area) { return area === after ? [$(".send")] : Array.prototype.slice.call(area.querySelectorAll("button")); }
  function failed(area, what) { return function (error) { say(area, what + ": " + error.message, "bad"); }; }

  /* ---- The report: stars and a note (FR-22.4 to FR-22.6) ---- */
  function setRating(value) {
    rating = value;
    form.querySelectorAll(".star").forEach(function (star) {
      var on = Number(star.dataset.rating) <= value;
      star.textContent = on ? "★" : "☆";
      star.classList.toggle("on", on);
    });
    $(".nogo").classList.toggle("on", value === 0);
  }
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
  /* Changing a report keeps its times from Going out and I'm done; the page has no time fields. */
  function report() {
    var old = earlier();
    return {
      id: old ? old.id : undefined, who: who(), spot: f.spot.value,
      place: f.spot.value === "other" ? f.place.value.trim() : undefined, day: f.day.value,
      start: old ? old.start || null : null, end: old ? old.end || null : null,
      rating: rating, note: f.note.value.trim(),
    };
  }
  function problem(r) {
    if (!NAME.test(r.who)) return "Pick a name first: up to 20 letters, digits, spaces, - _ or '.";
    if (r.spot === "other" && !r.place) return "Which place? Type its name.";
    if (rating === null && !r.start) return "How was it? Tap the stars, or 'Looked, didn't go out'.";
    return null;
  }
  function send(event) {
    event.preventDefault();
    var r = report(), why = problem(r);
    if (why) return say(after, why, "bad");
    busy(after, "Sending…");
    LogKit.write(r.id ? "PUT" : "POST", r, after.querySelector(".bot-check")).then(function (answer) {
      remember(r, answer.id);
      say(after, waitingNote(answer, "Sent, thanks!"), "good");
      $(".or").textContent = "Forgot to tap Going out? Send a report";
      showEarlier();
    }).catch(failed(after, "Not sent")).then(function () { done(after); });
  }
  function remember(r, id) {
    save(K.who, r.who);
    save(K.spot, r.spot);
    var sent = load(K.sent, []).filter(function (s) { return s.id !== id; });
    sent.push({ id: id, spot: r.spot, place: r.place, day: r.day, start: r.start, end: r.end, rating: r.rating });
    save(K.sent, sent);
    showName();
    showMine();
  }
  /* The note box grows with what's dictated into it (FR-22.6). */
  function grow() { f.note.style.height = "auto"; f.note.style.height = f.note.scrollHeight + f.note.offsetHeight - f.note.clientHeight + "px"; }

  /* ---- This phone's reports, each with Delete, asked and answered in place (FR-21.4) ---- */
  function showMine() {
    var section = document.querySelector("section.mine"), list = section.querySelector("ul");
    var sent = load(K.sent, []).filter(function (s) { return s.day >= dayBack(DAYS_BACK); }).reverse();  /* last sent first on ties */
    sent.sort(function (a, b) { return (b.day + (b.start || "")).localeCompare(a.day + (a.start || "")); });
    list.replaceChildren.apply(list, sent.map(mineItem));
    section.hidden = !sent.length;
  }
  function element(tag, text, cls) {
    var node = document.createElement(tag);
    node.textContent = text || "";
    if (cls) node.className = cls;
    if (tag === "button") node.type = "button";
    return node;
  }
  function mineItem(s) {
    var open = load(K.open, null), known = "rating" in s;  /* pages before slice 19 kept only the id, spot and day */
    var how = open && open.id === s.id ? "on the water" : known ? Beach.how(s, sunsets[s.day]) : "";
    var item = element("li");
    item.appendChild(element("span", dayLabel(s.day) + (s.start ? " " + Beach.clock(s.start) : "") + " · " + spotName(s.spot, s.place) + (how ? " · " + how : "")));
    var ask = item.appendChild(element("button", "Delete", "link delete"));
    var sure = item.appendChild(element("span", "", "sure"));
    sure.hidden = true;
    sure.append("Delete? ");
    var yes = sure.appendChild(element("button", "Yes", "link delete")), no = sure.appendChild(element("button", "No", "link"));
    item.appendChild(element("div", "", "bot-check"));
    item.appendChild(element("p", "", "status"));
    ask.addEventListener("click", function () { ask.hidden = true; sure.hidden = false; });
    no.addEventListener("click", function () { ask.hidden = false; sure.hidden = true; });
    yes.addEventListener("click", function () { remove(s, item); });
    return item;
  }
  function remove(s, item) {
    busy(item, "Deleting…");
    LogKit.write("DELETE", { id: s.id, day: s.day }, item.querySelector(".bot-check")).then(function () {
      save(K.sent, load(K.sent, []).filter(function (old) { return old.id !== s.id; }));
      var open = load(K.open, null);
      if (open && open.id === s.id) save(K.open, null);
      showMine();
      showOut();
      showEarlier();
    }).catch(function (error) { done(item); say(item, "Not deleted: " + error.message, "bad"); });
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
      button.addEventListener("click", function () { setRating(Number(button.dataset.rating)); });
    });
    $(".change").addEventListener("click", function () { $(".nickname").hidden = false; $(".you").hidden = true; f.who.focus(); });
    $(".go-out").addEventListener("click", goOut);
    $(".done").addEventListener("click", imDone);
    f.note.addEventListener("input", grow);
    f.spot.addEventListener("change", showEarlier);
    f.day.addEventListener("change", showEarlier);
    form.addEventListener("submit", send);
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
