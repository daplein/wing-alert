/* The approve page (FR-18.5): lists phones by status, with everything they sent (FR-29.3),
   and approves or blocks them. Everything from a report is shown as text, never HTML. */
(function () {
  "use strict";
  var TOKEN = "wing-admin-token", ZONE = Beach.ZONE;
  var worker = document.currentScript.dataset.worker;
  var names = JSON.parse(document.getElementById("spot-names").textContent);
  var page = document.querySelector(".approve"), tokenForm = page.querySelector("form.token");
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
    return Beach.at(time).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: ZONE });
  }
  function dayLabel(day) {
    return new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  }
  function count(n) { return n + (n === 1 ? " report" : " reports"); }
  function element(tag, text, cls) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    if (tag === "button") node.type = "button";
    return node;
  }

  /* Spot, day and times, how it was, what they wrote, then the rest of what they sent. */
  function reportWords(r, who) {
    var words = element("div", "", "words"), line = words.appendChild(element("p"));
    var how = Beach.how(r), times = Beach.times(r);
    line.appendChild(element("b", r.place || names[r.spot] || r.spot));
    line.append(" · " + dayLabel(r.day) + (times ? ", " + times : "") + " · ");
    line.appendChild(element("span", how, r.rating ? "stars" : ""));
    if (r.rating) line.lastChild.setAttribute("aria-label", r.rating + " of 5 stars");
    if (who) line.append(" · by " + r.who + (r.status === "approved" ? "" : " (" + r.status + ")"));
    words.appendChild(element("p", r.note || "No note.", r.note ? "wrote" : "more"));
    [["Wing", r.wing ? r.wing + " m" : ""], ["Measured", Beach.readings(r)], ["Sent", r.sent ? clock(r.sent) : ""], ["Changed", r.changed ? clock(r.changed) : ""]]
      .forEach(function (fact) { if (fact[1]) words.appendChild(element("p", fact[0] + ": " + fact[1], "more")); });
    return words;
  }
  function phoneItem(phone) {
    var item = element("li"), waiting = phone.status === "waiting";
    item.appendChild(element("h3", phone.name));
    item.appendChild(element("p", "First wrote " + clock(phone.first), "since"));
    if (phone.reports.length) item.appendChild(phoneReports(phone, waiting));
    else item.appendChild(element("p", waiting ? "Nothing to see: what they sent was deleted, or is too old and gone." : "No reports in the last 14 days."));
    var buttons = item.appendChild(element("div", "", "acts"));
    ACTIONS[phone.status].forEach(function (to) {
      var button = buttons.appendChild(element("button", LABELS[to], "act " + to));
      button.setAttribute("aria-label", LABELS[to] + " " + phone.name);
      button.addEventListener("click", function () { setStatus(phone, to); });
    });
    return item;
  }
  /* What a waiting phone sent is what David decides on, so it's open; the rest is folded. */
  function phoneReports(phone, open) {
    var fold = element("details");
    fold.open = open;
    fold.appendChild(element("summary", count(phone.reports.length)));
    phone.reports.forEach(function (r) { fold.appendChild(reportWords(r)); });
    return fold;
  }

  /* The daily job drops a deleted report from git too, however old (FR-29.2). */
  function reportItem(r) {
    var item = element("li");
    item.appendChild(reportWords(r, true));
    item.appendChild(deleteButton(r));
    return item;
  }
  /* Asked and answered in place, as on the log page (FR-21.4). */
  function deleteButton(r) {
    var box = element("div", "", "acts"), ask = box.appendChild(element("button", "Delete", "link delete"));
    var sure = box.appendChild(element("span", "Delete? ", "sure"));
    var yes = sure.appendChild(element("button", "Yes", "link delete")), no = sure.appendChild(element("button", "No", "link"));
    function asking(on) { ask.hidden = on; sure.hidden = !on; }
    ask.setAttribute("aria-label", "Delete the report by " + r.who);
    ask.addEventListener("click", function () { asking(true); });
    no.addEventListener("click", function () { asking(false); });
    yes.addEventListener("click", function () { remove(r); });
    asking(false);
    return box;
  }
  function remove(r) {
    status("Deleting…");
    call("/sessions/" + encodeURIComponent(r.id) + "?day=" + r.day, { method: "DELETE" }).then(refresh)
      .catch(function (error) { if (error.message !== "401") status("Not deleted: " + error.message); });
  }

  function fill(name, list, items) {
    list.replaceChildren.apply(list, items);
    page.querySelector('[data-count="' + name + '"]').textContent = items.length || "";
    page.querySelector('[data-none="' + name + '"]').hidden = items.length > 0;
  }
  function show(phones, reports) {
    fill("reports", page.querySelector("ul.all-reports"), reports.map(reportItem));
    Object.keys(ACTIONS).forEach(function (state) {
      var mine = phones.filter(function (p) { return p.status === state; });
      fill(state, page.querySelector('ul[data-status="' + state + '"]'), mine.map(phoneItem));
    });
    tokenForm.hidden = true;
    page.querySelector(".lists").hidden = false;
  }
  /* The page never reloads, so browsers that can are asked to save the token (FR-29.5). */
  function offerToSave() {
    if (!window.PasswordCredential) return;
    navigator.credentials.store(new PasswordCredential({ id: tokenForm.elements.username.value, name: "Wing Alert admin", password: token() })).catch(function () {});
  }
  function refresh() {
    status("Loading…");
    return call("/phones").then(function (answer) { show(answer.phones, answer.reports || []); status(""); return true; })
      .catch(function (error) { if (error.message !== "401") status("Couldn't load: " + error.message); });
  }
  function setStatus(phone, to) {
    page.querySelectorAll(".act").forEach(function (b) { b.disabled = true; });  /* one tap, one change */
    status("Saving…");
    call("/phones/" + phone.id, { method: "POST", body: JSON.stringify({ status: to }) }).then(refresh)
      .catch(function (error) { if (error.message !== "401") status("Not saved: " + error.message); })
      .then(function () { page.querySelectorAll(".act").forEach(function (b) { b.disabled = false; }); });
  }

  tokenForm.addEventListener("submit", function (event) {
    event.preventDefault();
    localStorage.setItem(TOKEN, tokenForm.elements.token.value.trim());
    refresh().then(function (opened) { if (opened) offerToSave(); });
  });
  page.querySelector(".forget").addEventListener("click", function () { localStorage.removeItem(TOKEN); askToken(""); });
  if (token()) refresh(); else askToken("");
})();
