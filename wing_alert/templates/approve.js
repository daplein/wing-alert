/* The approve page (FR-18.5): lists phones by status, with their recent reports, and
   approves or blocks them. Everything from a report is shown as text, never HTML. */
(function () {
  "use strict";
  var TOKEN = "wing-admin-token", ZONE = "Europe/Dublin", DAYS_IN_GIT_REACH = 8;
  var worker = document.currentScript.dataset.worker;
  var names = JSON.parse(document.getElementById("spot-names").textContent);
  var page = document.querySelector("section.approve"), tokenForm = page.querySelector("form.token");
  var ACTIONS = { waiting: ["approved", "blocked"], approved: ["blocked"], blocked: ["approved"] };
  var LABELS = { approved: "Approve", blocked: "Block" };

  function status(text) { page.querySelector(".status").textContent = text; }
  function token() { return localStorage.getItem(TOKEN) || ""; }
  function call(path, options) {
    options = options || {};
    options.headers = { Authorization: "Bearer " + token(), "Content-Type": "application/json" };
    return fetch(worker + path, options).then(function (response) {
      if (response.status === 401) { localStorage.removeItem(TOKEN); askToken("That token didn't work."); throw new Error("401"); }
      return response.json().then(function (body) {
        if (!response.ok) throw new Error(body.error || "the Worker answered " + response.status);
        return body;
      });
    });
  }
  function askToken(why) {
    tokenForm.hidden = false;
    page.querySelector(".lists").hidden = true;
    status(why || "");
  }

  function clock(time) {
    return new Date(time.replace("Z", ":00Z")).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ZONE });
  }
  function reportText(r) {
    var how = r.rating == null ? "no rating" : r.rating ? "★★★★★".slice(0, r.rating) : "looked, didn't go out";
    return [r.day, r.place || names[r.spot] || r.spot, how, r.who + (r.note ? ": " + r.note : "")].join(" · ");
  }
  function element(tag, text, cls) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function phoneItem(phone) {
    var item = element("li");
    item.appendChild(element("b", phone.name));
    item.appendChild(document.createTextNode(" · first wrote " + clock(phone.first) + " · " + phone.reports.length + (phone.reports.length === 1 ? " report" : " reports") + " in the last 14 days"));
    var list = item.appendChild(element("ul", "", "reports"));
    phone.reports.forEach(function (r) { list.appendChild(element("li", reportText(r))); });
    ACTIONS[phone.status].forEach(function (to) {
      var button = item.appendChild(element("button", LABELS[to], "act " + to));
      button.type = "button";
      button.addEventListener("click", function () { setStatus(phone, to); });
    });
    return item;
  }

  /* A report past the daily job's 8 days stays in git after this (FR-21.7). */
  function reportItem(r) {
    var item = element("li", reportText(r) + (r.status === "approved" ? "" : " (" + r.status + ")") + " ");
    var button = item.appendChild(element("button", "Delete", "delete"));
    button.type = "button";
    button.addEventListener("click", function () { remove(r); });
    var today = new Date().toLocaleDateString("en-CA", { timeZone: ZONE });
    if ((Date.parse(today) - Date.parse(r.day)) / 864e5 >= DAYS_IN_GIT_REACH) {
      item.appendChild(element("small", "Also delete it from data/sessions/ in git.", "by-hand"));
    }
    return item;
  }
  function remove(r) {
    if (!confirm("Delete this report by " + r.who + "?")) return;
    status("Deleting…");
    call("/sessions/" + encodeURIComponent(r.id) + "?day=" + r.day, { method: "DELETE" }).then(refresh)
      .catch(function (error) { if (error.message !== "401") status("Not deleted: " + error.message); });
  }

  function show(phones, reports) {
    var all = page.querySelector("ul.all-reports");
    all.replaceChildren.apply(all, reports.map(reportItem));
    page.querySelector('[data-count="reports"]').textContent = "(" + reports.length + ")";
    Object.keys(ACTIONS).forEach(function (state) {
      var list = page.querySelector('ul[data-status="' + state + '"]'), mine = phones.filter(function (p) { return p.status === state; });
      list.replaceChildren.apply(list, mine.map(phoneItem));
      page.querySelector('[data-count="' + state + '"]').textContent = "(" + mine.length + ")";
    });
    tokenForm.hidden = true;
    page.querySelector(".lists").hidden = false;
  }
  function refresh() {
    status("Loading…");
    call("/phones").then(function (answer) { show(answer.phones, answer.reports || []); status(""); })
      .catch(function (error) { if (error.message !== "401") status("Couldn't load: " + error.message); });
  }
  function setStatus(phone, to) {
    status("Saving…");
    call("/phones/" + phone.id, { method: "POST", body: JSON.stringify({ status: to }) }).then(refresh)
      .catch(function (error) { if (error.message !== "401") status("Not saved: " + error.message); });
  }

  tokenForm.addEventListener("submit", function (event) {
    event.preventDefault();
    localStorage.setItem(TOKEN, tokenForm.elements.token.value.trim());
    refresh();
  });
  page.querySelector(".forget").addEventListener("click", function () { localStorage.removeItem(TOKEN); askToken(""); });
  if (token()) refresh(); else askToken("");
})();
