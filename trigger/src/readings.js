// Wind readings from the beach (FR-19.6) and what took them (FR-19.7).
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;
const MAX_READINGS = 10;
const MAX_WIND = 80;
const METER_MAX = 40;
export const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

export function readingsOk(readings) {
  if (readings == null) return true;
  return Array.isArray(readings) && readings.length <= MAX_READINGS && readings.every(readingOk);
}

function readingOk(reading) {
  if (!reading || typeof reading !== "object") return false;
  const { time, wind, gust, direction } = reading;
  const windOk = typeof wind === "number" && wind >= 0 && wind <= MAX_WIND;
  const gustOk = gust == null || (typeof gust === "number" && gust >= wind && gust <= MAX_WIND);
  const directionOk = direction == null || COMPASS.includes(direction);
  return typeof time === "string" && UTC_TIME.test(time) && windOk && gustOk && directionOk;
}

// Readings need to say what took them, up to 40 characters, or "estimate".
export function meterOk({ readings, meter }) {
  if (!readings?.length) return meter == null || meter === "";
  return typeof meter === "string" && meter.trim().length >= 1 && meter.trim().length <= METER_MAX;
}

export function cleanReadings(readings) {
  return (readings ?? [])
    .map(({ time, wind, gust, direction }) => ({ time, wind, gust: gust ?? null, direction: direction ?? null }))
    .sort((a, b) => a.time.localeCompare(b.time));
}
