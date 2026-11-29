/* What the log page needs to talk to the Worker (slices 18, 19 and 21): what the phone keeps
   in localStorage, its phone key, the bot check, and one write at a time. */
(function () {
  "use strict";
  var script = document.currentScript, url = script.dataset.url, siteKey = script.dataset.turnstile;
  var KEYS = { who: "wing-log-nickname", spot: "wing-log-spot", sent: "wing-log-sent", phone: "wing-log-phone-key",
    open: "wing-log-open", meter: "wing-log-meter" };
  var bot = { widget: null, pending: null };

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value));
  }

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
      var box = document.querySelector(".bot-check");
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

  /* POST /sessions for a new report, PUT or DELETE /sessions/<id>?day= for one this phone
     sent (FR-19.2, FR-21.4). A report that's already gone counts as deleted. */
  function write(method, report) {
    var address = method === "POST" ? url : url + "/" + encodeURIComponent(report.id) + "?day=" + report.day;
    var body = Object.assign({}, report, { key: phoneKey() });
    return botToken().then(function (token) {
      body.turnstile = token;
      return fetch(address, { method: method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }).then(function (response) {
      return response.json().then(function (answer) {
        if (!response.ok && !(method === "DELETE" && response.status === 404)) throw new Error(answer.error || "the server said no");
        return answer;
      });
    });
  }

  /* A day's approved reports, past the browser's cache (FR-19.3). */
  function readDay(day) {
    return fetch(url + "?day=" + day, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  window.LogKit = { KEYS: KEYS, load: load, save: save, write: write, readDay: readDay };
})();
