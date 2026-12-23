/* The coast, weather, rider and bowl for the day in #day-data (FR-24.1 to FR-24.3), on every page with a picture. */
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
    if ($('bowl')) $('bowl').innerHTML = C.dayBowl(day, { living: true }); // the short headers have none
    $('stage').classList.toggle('dark', C.isDark(day));
  }
  try { draw(); } catch (error) { ['scene', 'bowl'].forEach(id => { if ($(id)) $(id).textContent = ''; }); console.error(error); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
})();
