/* The session log page (slices 14 and 18): a name and a phone key kept on the phone, a
   short report sent to the Worker with a bot check token. Times are typed in Irish time
   and sent in UTC (FR-14.8). */
(function () {
  "use strict";
  var ZONE = "Europe/Dublin", DAYS_BACK = 7, NAME = /^[\p{L}\p{N} _'-]{1,20}$/u;
  var KEYS = { who: "wing-log-nickname", spot: "wing-log-spot", sent: "wing-log-sent", phone: "wing-log-phone-key" };
  var url = document.currentScript.dataset.url, siteKey = document.currentScript.dataset.turnstile;
  var form = document.querySelector("form.log"), f = form.elements;
  var rating = null, bot = { widget: null, pending: null };

  function $(selector) { return form.querySelector(selector); }
  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  /* A random key made once per phone; the Worker keeps only its hash (FR-18.3). */
  function phoneKey() {
    var key = load(KEYS.phone, "");
    if (/^[0-9a-f]{64}$/.test(key)) return key;
    key = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(32)), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    save(KEYS.phone, key);
    return key;
  }

  /* A fresh Turnstile token for each write, invisible unless Cloudflare wants a tick (FR-18.6). */
  function botToken() {
    return new Promise(function (resolve, reject) {
      if (!window.turnstile) return reject(new Error("the bot check hasn't loaded yet, try again in a moment"));
      bot.pending = { resolve: resolve, reject: reject };
      var box = $(".bot-check");
      if (bot.widget === null) {
        bot.widget = turnstile.render(box, { sitekey: siteKey, execution: "execute", appearance: "interaction-only",
          callback: function (token) { settle(null, token); },
          "error-callback": function () { settle(new Error("the bot check failed, reload the page")); } });
      } else turnstile.reset(bot.widget);
      turnstile.execute(box);
    });
  }
  function settle(error, token) {
    var pending = bot.pending;
    bot.pending = null;
    if (pending) error ? pending.reject(error) : pending.resolve(token);
  }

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
      who: f.who.value.replace(/[\u2018\u2019]/g, "'").trim(),  /* phones type a curly apostrophe */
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
    if (!NAME.test(r.who)) return "Pick a name first: up to 20 letters, digits, spaces, - _ or '.";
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
    r.key = phoneKey();
    botToken()
      .then(function (token) {
        r.turnstile = token;
        return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r) });
      })
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (answer) {
        if (!answer.ok) throw new Error(answer.body.error || "The server said no");
        remember(r, answer.body.id);
        status(answer.body.phone === "waiting" ? "Thanks! Your first report shows once David has OK'd this phone."
          : "Sent, thanks! It's on today's page now and in the archive after the next run.", "good");
        showEarlier();
      })
      .catch(function (error) { status("Not sent: " + error.message, "bad"); })
      .then(function () { $(".send").disabled = false; });
  }
  function remember(r, id) {
    save(KEYS.who, r.who);
    save(KEYS.spot, r.spot);
    var sent = load(KEYS.sent, []).filter(function (s) { return s.id !== id; });
    sent.push({ id: id, spot: r.spot, place: r.place, day: r.day, start: r.start, rating: r.rating });
    save(KEYS.sent, sent);
    showNickname();
    showMine();
  }

  /* The reports this phone sent in the last 7 days, newest first, each with Delete (FR-21.4). */
  function showMine() {
    var section = document.querySelector("section.mine"), list = section.querySelector("ul");
    var sent = load(KEYS.sent, []).filter(function (s) { return s.day >= irishDay(DAYS_BACK); }).reverse();  /* last sent first on ties */
    sent.sort(function (a, b) { return (b.day + (b.start || "")).localeCompare(a.day + (a.start || "")); });
    list.replaceChildren.apply(list, sent.map(mineItem));
    section.hidden = !sent.length;
  }
  function mineItem(s) {
    var item = document.createElement("li"), button = document.createElement("button");
    var spot = s.place || (f.spot.querySelector('option[value="' + s.spot + '"]') || {}).textContent || s.spot;
    var how = s.rating == null ? "" : s.rating ? " · " + "★★★★★".slice(0, s.rating) : " · looked, didn't go out";
    item.textContent = dayLabel(s.day) + " · " + spot + how + " ";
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
    botToken()
      .then(function (token) {
        return fetch(url + "/" + encodeURIComponent(s.id) + "?day=" + s.day, { method: "DELETE",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: phoneKey(), turnstile: token }) });
      })
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok || response.status === 404, body: body }; }); })
      .then(function (answer) {
        if (!answer.ok) throw new Error(answer.body.error || "The server said no");
        save(KEYS.sent, load(KEYS.sent, []).filter(function (old) { return old.id !== s.id; }));
        status("Deleted.", "good");
        showMine();
        showEarlier();
      })
      .catch(function (error) { button.disabled = false; status("Not deleted: " + error.message, "bad"); });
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
  showMine();
})();
