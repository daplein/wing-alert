/* The day page: its picture, the hour cursor, and what only shows on the day itself. */

/* The coast, weather, rider and bowl for this day (FR-24.1 to FR-24.3). */
(() => {
  const data = JSON.parse(document.getElementById('day-data').textContent), { weather } = data, C = window.ColdSoup;
  if (!C || !C.scene) return; // the page has its own plain sky and sea
  const $ = id => document.getElementById(id);
  const minutes = clock => clock.slice(0, 2) * 60 + Number(clock.slice(3, 5));
  function timeOfDay() {
    const [date, clock] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Dublin' }).split(' ');
    if (date !== data.date || !data.sun) return 'day';
    const left = minutes(data.sun.set) - minutes(clock);
    return minutes(clock) < minutes(data.sun.rise) || left < -30 ? 'night' : left < 60 ? 'sunset' : 'day';
  }
  let drawn;
  function draw() {
    const time = timeOfDay();
    if (time === drawn) return;
    drawn = time;
    const day = { date: data.date, season: C.seasonOf(data.date), time, foilable: !!data.best, wind: weather?.wind ?? 10, gust: weather?.gust ?? 14,
      waves: weather?.waves ?? 0, temp: weather?.temperature ?? undefined, sky: weather?.sky ?? 'cloudy' };
    $('scene').innerHTML = C.scene(day);
    $('bowl').innerHTML = C.dayBowl(day, { living: true });
    $('stage').classList.toggle('dark', C.isDark(day));
  }
  try { draw(); } catch (error) { $('scene').textContent = $('bowl').textContent = ''; console.error(error); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
})();

/* A different Back to the Future line on each visit (FR-11.7). */
(() => {
  const quotes = document.querySelectorAll('.measured-note .quote'), pick = Math.floor(Math.random() * quotes.length);
  quotes.forEach((quote, i) => { quote.hidden = i !== pick; });
})();

/* The pinned hours follow the table when it scrolls sideways (FR-13.1). */
(function () {
  var scroll = document.querySelector(".scroll"), pinned = document.querySelector(".pinned");
  if (!scroll || !pinned) return;
  scroll.addEventListener("scroll", function () { pinned.scrollLeft = scroll.scrollLeft; }, { passive: true });
})();

/* One moment across the page: hovering or tapping an hour cell, or moving along the
   tide chart, lights up that hour down the whole table and in the pinned hours (FR-13.2),
   and shows each station's tide height then, in the Tide cell on the left. */
(function () {
  var table = document.querySelector("table.hours[data-first]");
  if (!table) return;
  var heads = document.querySelector("table.hours-head").tHead.rows[0].cells, first = Number(table.dataset.first);
  var rows = table.querySelectorAll("tr.hourly"), column = [];
  var count = heads.length - 1, svg = table.querySelector(".tidechart");
  var readout = table.querySelector(".tide-readout"), resting = readout ? readout.innerHTML : "";
  var series = svg ? JSON.parse(svg.dataset.series) : [], picked = null;
  function level(points, hour) {
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i];
      if (hour <= b[0]) return a[1] + (b[1] - a[1]) * (hour - a[0]) / (b[0] - a[0]);
    }
    return points[points.length - 1][1];
  }
  function clock(hour) {
    var minutes = Math.round(hour * 12) * 5, h = Math.floor(minutes / 60), m = minutes % 60;
    return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
  }
  function markHour(index) {
    for (var i = 1; i < heads.length; i++) heads[i].classList.toggle("now", i === index + 1);
    column.forEach(function (cell) { cell.classList.remove("col-on"); });
    column = [];
    if (index < 0) return;
    rows.forEach(function (row) { var cell = row.cells[index + 1]; if (cell) column.push(cell); });
    column.forEach(function (cell) { cell.classList.add("col-on"); });
  }
  function pick(cell) {
    if (picked) picked.classList.remove("picked");
    picked = cell;
    if (cell) cell.classList.add("picked");
  }
  function showTide(hour) {
    if (!svg) return;
    var x = (hour - first) / count * svg.viewBox.baseVal.width, cursor = svg.querySelector(".cursor");
    cursor.setAttribute("x1", x); cursor.setAttribute("x2", x);
    svg.classList.add("reading");
    readout.innerHTML = "<b>" + clock(hour) + "</b>" + series.map(function (s) {
      return '<span style="color:' + s.colour + '">● ' + level(s.points, hour).toFixed(1) + " m</span>";
    }).join("");
  }
  function onChart(event) {
    var box = svg.getBoundingClientRect();
    var share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    pick(null);
    markHour(Math.min(count - 1, Math.floor(share * count)));
    showTide(first + share * count);
  }
  function onCell(event) {
    var cell = event.target.closest("tr.hourly td");
    if (!cell) return;
    pick(cell.parentNode.classList.contains("spot-row") ? cell : null);
    markHour(cell.cellIndex - 1);
    showTide(first + cell.cellIndex - 0.5);  /* the middle of that hour */
  }
  function clear(event) {
    if (event.pointerType !== "mouse") return;  /* a finger lifting leaves the reading up */
    pick(null); markHour(-1);
    if (svg) { svg.classList.remove("reading"); readout.innerHTML = resting; }
  }
  table.addEventListener("pointerover", onCell);
  table.addEventListener("pointerdown", onCell);
  table.addEventListener("pointerleave", clear);
  if (svg) { svg.addEventListener("pointermove", onChart); svg.addEventListener("pointerdown", onChart); }
})();

/* Today only: fetch the newest readings from the Worker, fill in the measured hours since the
   last build, and show Blowing now and the Now line (FR-11.4, FR-24.5, FR-24.11). */
(() => {
  const data = JSON.parse(document.getElementById('day-data').textContent), table = document.querySelector('table.hours[data-first]');
  const live = document.getElementById('live'), ZONE = 'Europe/Dublin', FRESH = 3 * 3600e3;
  if (!live || Beach.irishDay() !== data.date) return;
  const first = Number(table.dataset.first), $ = id => document.getElementById(id);
  const band = kn => kn < 10 ? 'light' : kn < 20 ? 'good' : kn < 30 ? 'strong' : 'wild';
  const compass = deg => 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ')[Math.round(deg / 22.5) % 16];
  const hourOf = time => Number(Beach.clock(time).slice(0, 2));
  function make(tag, text, name) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (name) node.className = name;
    return node;
  }

  function fill(row, r) {
    const column = hourOf(r.time) - first + 1, cell = column >= 1 ? row.cells[column] : null; // before the first hour: not the name cell
    if (!cell || Beach.irishDay(Beach.at(r.time)) !== data.date || (r.wind == null && r.wave_height == null)) return;
    cell.className = r.wind == null ? '' : band(r.wind);
    cell.title = `${Beach.clock(r.time)}:${windTitle(r)}${seaTitle(r)}`;
    cell.innerHTML = windHtml(r) + seaHtml(r);
  }
  const windTitle = r => r.wind == null ? '' : ` ${Math.round(r.wind)} kn${r.gust == null ? '' : `, gusts ${Math.round(r.gust)}`}`;
  function windHtml(r) {
    if (r.wind == null) return '';
    const arrow = r.direction == null ? '' : `<span class="arrow" style="transform: rotate(${Math.round((r.direction + 180) % 360)}deg)">↑</span>`;
    return `${arrow}${Math.round(r.wind)}${r.gust == null ? '' : `<small>${Math.round(r.gust)}</small>`}`;
  }
  /* Waves in the same cell, as built (FR-12.2). */
  const seaTitle = r => r.wave_height == null ? '' : ` · waves ${r.wave_height.toFixed(1)} m${r.wave_period == null ? '' : ` every ${Math.round(r.wave_period)} s`}`;
  const seaHtml = r => r.wave_height == null ? '' : `<span class="sea"><span class="approx">≈</span>${r.wave_height.toFixed(1)}${r.wave_period == null ? '' : ` <span class="period">${Math.round(r.wave_period)}s</span>`}</span>`;

  /* The newest reading of each station, if it's from the last 3 hours, in the config's order. */
  function latest(stations, about) {
    const known = Object.fromEntries([...about, ...data.stations].map(s => [s.id, s]));
    const order = [...new Set([...data.station_order, ...Object.keys(stations)])];
    return order.map(id => ({ name: known[id]?.name || id, where: known[id]?.where || '', r: stations[id]?.at(-1) }))
      .filter(({ r }) => r && r.wind != null && Date.now() - Beach.at(r.time) < FRESH);
  }
  function tile({ name, where, r }) {
    const item = make('li'), wind = make('p', '', `dsp kn ${band(r.wind)}`), more = make('p', '', 'more');
    if (r.direction != null) wind.innerHTML = `<svg class="arr" viewBox="0 0 24 24" style="transform: rotate(${Math.round((r.direction + 180) % 360)}deg)" aria-hidden="true"><path d="M12 2L20 12H14.500V22H9.500V12H4Z"/></svg>`;
    wind.append(String(Math.round(r.wind)), make('small', ' kn'));
    const from = [r.direction == null ? '' : `from ${compass(r.direction)}`, r.gust == null ? '' : `gusts ${Math.round(r.gust)}`].filter(Boolean).join(', ');
    if (from) more.append(make('span', from[0].toUpperCase() + from.slice(1)));
    if (r.wave_height != null) more.append(make('span', `Waves ${r.wave_height.toFixed(1)}\u00a0m${r.wave_period == null ? '' : `, every ${Math.round(r.wave_period)}\u00a0s`}`));
    more.append(make('span', `${where ? `${where}, ` : ''}${Beach.clock(r.time)}`, 'far'));
    item.append(make('h3', name), wind, more);
    return item;
  }
  function showNow(readings) {
    if (!readings.length) { $('noLive').textContent = 'No readings from the last 3 hours.'; return; }
    const [{ name, r }] = readings, newest = readings.map(x => x.r.time).sort().at(-1);
    $('noLive').hidden = true;
    $('liveAt').textContent = `measured at ${Beach.clock(newest)}`;
    $('liveTiles').replaceChildren(...readings.map(tile));
    const line = $('nowLine').querySelector('span');
    line.replaceChildren(make('b', `Now at ${name}:`), ` ${Math.round(r.wind)} knots${r.gust == null ? '' : `, gusts ${Math.round(r.gust)}`}`);
    $('nowLine').hidden = false;
  }
  $('nowLine').addEventListener('click', event => {
    event.preventDefault();
    live.focus({ preventScroll: true });
    live.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  fetch(`${data.obs_url}?day=${new Date().toISOString().slice(0, 10)}`).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status))).then(answer => {
    for (const [id, readings] of Object.entries(answer.stations)) {
      const row = table.querySelector(`tr.measured-row[data-station="${CSS.escape(id)}"]`);
      if (row) readings.forEach(r => fill(row, r));
    }
    showNow(latest(answer.stations, answer.about || []));
  }).catch(() => { $('noLive').textContent = 'The live readings could not be loaded.'; });
})();

/* What only shows while this page's day is today in Irish time: "Today", the log links
   (FR-21.1, FR-21.2) and the button that knows whether you're out (FR-22.7). */
(() => {
  const data = JSON.parse(document.getElementById('day-data').textContent), sunset = data.sun?.set || '', today = Beach.irishDay();
  if (today !== data.date) return;
  document.querySelectorAll('[data-today-only]').forEach(node => { node.hidden = false; });
  const noWing = document.getElementById('noWing'), button = document.querySelector('.log-best');
  if (noWing) noWing.textContent = 'today';
  if (!button) return;
  let open = null;
  try { open = JSON.parse(localStorage.getItem('wing-log-open')); } catch { /* nothing kept */ }
  if (open && Beach.isOut(open, sunset)) {
    button.textContent = `You're out at ${open.place || data.spot_names[open.spot] || open.spot} since ${Beach.clock(open.start)}. I'm done`;
    button.href = data.log_url;
  } else if (Beach.isDark(today, sunset)) button.textContent = 'Log a session';
})();

/* Today only: show the live reports, replacing built lines that changed (Back in, a rating),
   mark their hours, drop deleted ones, and say who's on the water (FR-14.12, FR-14.13,
   FR-19.3, FR-21.6). */
(function () {
  var data = JSON.parse(document.getElementById("day-data").textContent);
  var section = document.querySelector("section.sessions"), today = Beach.irishDay();
  if (!section || today !== data.date) return;
  var names = data.spot_names, list = section.querySelector("ul"), sunset = data.sun ? data.sun.set : "";
  var table = document.querySelector("table.hours[data-first]"), onWater = document.querySelector("p.on-water");
  function hourOf(time) { return Number(Beach.at(time).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: Beach.ZONE })); }
  function mark(r) {
    var row = table && table.querySelector('tr.spot-row[data-spot="' + r.spot + '"]');
    if (!row || !r.start || !r.end) return;
    var first = Number(table.dataset.first), last = hourOf(r.end) + (Beach.at(r.end).getUTCMinutes() ? 1 : 0);
    for (var hour = hourOf(r.start); hour < last; hour++) {
      var cell = hour >= first ? row.cells[hour - first + 1] : null;  /* never the name cell */
      if (cell) cell.classList.add("logged");
    }
    document.querySelector(".logged-key").hidden = false;
  }
  function show(answer) {
    (answer.deleted || []).forEach(function (id) {
      var gone = list.querySelector('[data-id="' + CSS.escape(id) + '"]');
      if (gone) gone.remove();
    });
    answer.sessions.slice().sort(function (a, b) { return (a.start || a.sent).localeCompare(b.start || b.sent); }).forEach(function (r) {
      var built = list.querySelector('[data-id="' + CSS.escape(r.id) + '"]'), fresh = Beach.line(r, names, sunset);
      var same = built && built.dataset.changed === fresh.dataset.changed && built.querySelector(".how").textContent === Beach.how(r, sunset);
      if (built && !same) list.replaceChild(fresh, built); else if (!built) list.insertBefore(fresh, list.firstChild);
      mark(r);
    });
    section.hidden = !list.children.length;
    onWater.textContent = Beach.onWater(answer.sessions, sunset, names);
    onWater.hidden = !onWater.textContent;
  }
  /* Ask past the browser's cache: a report sent a minute ago must show (FR-14.12). */
  fetch(data.sessions_url + "?day=" + today, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (answer) { if (answer) show(answer); }).catch(function () {});
})();
