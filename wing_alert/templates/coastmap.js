/* The day's wind on one map of the coast (FR-24.7 to FR-24.9): the browser draws it from the
   day's forecast and the coastline. Names sit on the land, arrows and knots out at sea. */
(() => {
  'use strict';
  const W = 640, H = 660;
  const COAST = { lon: -6.24, lat: 53.01, x: 0, y: 0, w: W, h: H, scale: 2560, side: 3000 }; // Wicklow Harbour to Arklow
  const SEAPOINT = { lon: -6.182, lat: 53.3165, x: 12, y: 12, w: 172, h: 146, scale: 4000, side: 40 }; // close enough to see the harbour piers
  const NAME_GAP = 58, WIND_GAP = 70; // least distance between neighbours down the coast

  const data = JSON.parse(document.getElementById('day-data').textContent), { maps } = data;
  const $ = id => document.getElementById(id), svg = $('windmap');
  const band = kn => kn < 10 ? 'light' : kn < 20 ? 'good' : kn < 30 ? 'strong' : 'wild';
  const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const n = v => v.toFixed(1);

  function place(box, lon, lat) {
    const across = box.scale * Math.cos((box.lat - .12) * Math.PI / 180);
    return [box.x + (lon - box.lon) * across, box.y + (box.lat - lat) * box.scale];
  }
  const trace = points => 'M' + points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L');
  const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

  function land(box, coast) {
    return coast.land.map(shape => shape.map(p => place(box, ...p))).filter(q => {
      const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
      return Math.max(...xs) >= box.x && Math.min(...xs) <= box.x + box.w && Math.max(...ys) >= box.y && Math.min(...ys) <= box.y + box.h;
    }).map(q => trace(q.map(([x, y]) => [clamp(x, box.x - box.side, box.x + box.w + box.side), clamp(y, box.y - 40, box.y + box.h + 40)])) + 'Z').join('');
  }
  function shore(box, coast) {
    const near = ([x, y]) => x > box.x - 20 && x < box.x + box.w + 20 && y > box.y - 20 && y < box.y + box.h + 20;
    return coast.lines.map(line => line.map(p => place(box, ...p))).filter(q => q.some(near)).map(trace).join('');
  }

  /* The sea runs on past the map's edge to the side of the screen. */
  function base(coast) {
    const b = SEAPOINT, frame = `x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="14"`;
    return `<defs><clipPath id="corner"><rect ${frame}/></clipPath></defs>
      <path class="sea-fill" d="M290 -50H4000V710H120V60H290Z"/><path class="land-fill" d="${land(COAST, coast)}" stroke-width="11"/>
      <g id="corner-map"><g clip-path="url(#corner)"><rect class="sea-fill" ${frame}/><path class="land-fill" d="${land(b, coast)}" stroke-width="7"/><path class="pier" d="${shore(b, coast)}"/></g><rect class="nook" ${frame}/></g>
      <g id="winds"></g>`;
  }

  /* Shifts that keep neighbours at least `gap` apart, each group centred where it was. */
  function spread(positions, gap) {
    const order = positions.map((_, i) => i).sort((a, b) => positions[a] - positions[b]), groups = [], shifts = [];
    for (const i of order) {
      const last = groups.at(-1);
      if (last && positions[i] - positions[last.at(-1)] < gap) last.push(i); else groups.push([i]);
    }
    for (const group of groups) {
      const middle = group.reduce((sum, i) => sum + positions[i], 0) / group.length;
      group.forEach((i, rank) => { shifts[i] = middle + (rank - (group.length - 1) / 2) * gap - positions[i]; });
    }
    return shifts;
  }

  /* Seapoint's knots are the widest words under its corner: a name level with them goes just below. */
  const clearOfCorner = y => y > 188 && y < 243 ? 243 : y;

  const inCorner = spot => spot.lat > COAST.lat;
  const arrow = (w, x, y) => `<path class="arrow-${band(w.knots)}" transform="translate(${n(x)} ${n(y)}) rotate(${Math.round((w.direction + 180) % 360)})" d="M0 -23L14 -3H5.500V21H-5.500V-3H-14Z"/>`;
  const dot = (best, x, y) => `<circle class="dot${best ? ' best' : ''}" cx="${n(x)}" cy="${n(y)}" r="${best ? 11 : 7}"/>`;
  const knots = (w, dx) => `<tspan class="kn-${band(w.knots)}">${w.wind} kn</tspan><tspan class="gusts" dx="${dx}">gusts ${w.gust}</tspan>`;

  /* Seapoint is 40 km north. Its arrow is just before the harbour, where the crew goes out. */
  function corner(spot, w, best) {
    const [x, y] = place(SEAPOINT, spot.lon, spot.lat), under = SEAPOINT.y + SEAPOINT.h;
    return `${dot(best, x, y)}${arrow(w, x, y - 44)}<g class="ashore"><text x="14" y="${under + 30}" class="name">${escape(spot.name)}</text><text x="14" y="${under + 58}">${knots(w, 8)}</text><text x="14" y="${under + 83}" class="far">40 km north</text></g>`;
  }
  function onCoast(spot, w, best, [x, y], nameShift, windShift) {
    const words = spot.name.length > 12 ? spot.name.split(/ (.*)/).filter(Boolean) : [spot.name];
    const line = (word, i) => `<tspan x="${n(x - 20)}" y="${n(y + nameShift + 8 + (i - (words.length - 1) / 2) * 26)}">${escape(word)}</tspan>`;
    return `${dot(best, x, y)}<text class="name${best ? ' best' : ''}${spot.name.length > 10 ? ' long' : ''}" text-anchor="end">${words.map(line).join('')}</text>${arrow(w, x + 62, y + windShift)}<text class="at-sea" x="${n(x + 88)}" y="${n(y + windShift + 10)}">${knots(w, 9)}</text>`;
  }

  let shown;
  function show(hour) {
    shown = hour;
    document.querySelectorAll('#times button').forEach(b => { b.classList.toggle('on', b.dataset.hour === hour); b.setAttribute('aria-pressed', b.dataset.hour === hour); });
    $('mapDay').textContent = `${maps.short}, ${hour}:00`;
    const spots = maps.spots.filter(s => s.at[hour]), coastal = spots.filter(s => !inCorner(s)), points = coastal.map(s => place(COAST, s.lon, s.lat));
    const names = spread(points.map(p => p[1]), NAME_GAP).map((shift, i) => clearOfCorner(points[i][1] + shift) - points[i][1]), winds = spread(points.map(p => p[1]), WIND_GAP), best = s => s.id === data.best;
    $('corner-map').style.display = spots.some(inCorner) ? '' : 'none';
    $('winds').innerHTML = spots.filter(inCorner).map(s => corner(s, s.at[hour], best(s))).join('') + coastal.map((s, i) => onCoast(s, s.at[hour], best(s), points[i], names[i], winds[i])).join('');
    svg.setAttribute('aria-label', `Wind at ${hour}:00. ${spots.map(s => `${s.name} ${s.at[hour].wind} knots, gusts ${s.at[hour].gust}`).join('. ')}.`);
    label($('earlier'), -1, data.previous);
    label($('later'), 1, data.next);
  }

  /* ‹ › go through the hours, then on to the day before or after, on its last or first map. */
  function label(button, by, day) {
    const hour = maps.hours[maps.hours.indexOf(shown) + by];
    button.disabled = !hour && !day;
    button.setAttribute('aria-label', hour ? `Wind map for ${hour}:00` : day ? `Wind map for ${day.label}` : 'No more forecast');
  }
  const KEEP = 'map step';
  function step(by, day) {
    const hour = maps.hours[maps.hours.indexOf(shown) + by];
    if (hour) return show(hour);
    if (!day) return;
    try { sessionStorage.setItem(KEEP, JSON.stringify({ top: svg.getBoundingClientRect().top, tall: $('stage').offsetHeight })); } catch { /* private window */ }
    location.href = day.url + (by < 0 ? '#map-last' : '#map-first');
  }
  /* Coming from the day before or after, the map stays where it was on the screen (FR-24.8). */
  function settle() {
    if (!/^#map-/.test(location.hash)) return;
    let kept = null;
    try { kept = JSON.parse(sessionStorage.getItem(KEEP)); sessionStorage.removeItem(KEEP); } catch { /* nothing kept */ }
    if (!kept) return $('map').scrollIntoView();
    history.scrollRestoration = 'manual';
    $('stage').style.minHeight = `${kept.tall}px`; // near the top there's no room to scroll, so the picture keeps its height
    const align = () => scrollBy({ top: svg.getBoundingClientRect().top - kept.top, behavior: 'instant' });
    align();
    let touched = false;
    for (const type of ['pointerdown', 'wheel', 'keydown']) addEventListener(type, () => { touched = true; }, { once: true, passive: true });
    document.fonts.ready.then(() => { if (!touched) align(); });
  }
  function firstHour() {
    const { hours } = maps;
    if (location.hash === '#map-first') return hours[0];
    if (location.hash === '#map-last') return hours.at(-1);
    const [today, clock] = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Dublin' }).split(' ');
    if (today !== data.date) return hours[Math.min(1, hours.length - 1)];
    return hours.find(h => h >= clock.slice(0, 2)) || hours.at(-1);
  }

  /* The coastline is kept for the tab's session, so the next day's map is there at once. */
  function withCoast(url, draw) {
    const key = `coast ${new URL(url, location.href).href}`;
    let kept = null;
    try { kept = JSON.parse(sessionStorage.getItem(key)); } catch { /* not kept */ }
    if (kept) return draw(kept);
    fetch(url).then(r => r.text()).then(text => {
      try { sessionStorage.setItem(key, text); } catch { /* storage full or off */ }
      draw(JSON.parse(text));
    }).catch(() => { $('mapDay').textContent = 'The map could not be loaded.'; });
  }
  withCoast(document.currentScript.dataset.coast, coast => {
    svg.innerHTML = base(coast);
    show(firstHour());
    $('times').addEventListener('click', event => { const b = event.target.closest('button'); if (b) show(b.dataset.hour); });
    $('earlier').addEventListener('click', () => step(-1, data.previous));
    $('later').addEventListener('click', () => step(1, data.next));
  });
  settle();
})();
