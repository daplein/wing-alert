// Check a session report before it's stored (FR-14.4, FR-14.7, FR-18.2, FR-19.5 to FR-19.7). Returns the report
// to store, or { error } with the reason the page shows.
import { cleanReadings, meterOk, readingsOk } from "./readings.js";
import { SPOT_IDS } from "./spots.js";

// Letters in any language, digits, spaces, - _ and ' (FR-18.2).
const NAME = /^[\p{L}\p{N} _'-]{1,20}$/u;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAYS_BACK = 7;
const NOTE_MAX = 1000;
const PLACE_MAX = 40;

export function checkReport(body, today) {
  if (!body || typeof body !== "object") return { error: "Send the report as JSON" };
  const error = firstError(body, today);
  if (error) return { error };
  return {
    report: {
      who: body.who.trim(),
      spot: body.spot,
      ...(body.spot === "other" ? { place: body.place.trim() } : {}),
      start: body.start ?? null,
      end: body.end ?? null,
      rating: body.rating ?? null,
      wind_check: body.wind_check === true,
      readings: cleanReadings(body.readings),
      meter: body.readings?.length ? body.meter.trim() : null,
      wing: body.wing ?? null,
      note: (body.note ?? "").trim(),
    },
  };
}

function firstError(body, today) {
  const checks = [
    [nameOk(body.who), "Name: 1–20 letters, digits, spaces, - _ or '"],
    [spotOk(body), "Pick a spot, or Other with a place name up to 40 characters"],
    [dayOk(body.day, today), `Day: today or up to ${DAYS_BACK} days back`],
    [ratingOk(body), "How was it: a rating 0–5, or a wind check with readings"],
    [readingsOk(body.readings), "Readings: up to 10, each with a time, wind 0–80 kn, gusts not below the wind, a compass direction"],
    [meterOk(body), "Readings need what measured them (up to 40 characters) or Estimate"],
    [body.wing == null || (typeof body.wing === "number" && body.wing >= 1 && body.wing <= 15), "Wing: 1–15 m"],
    [timesOk(body), "Times: both in UTC, the end after the start"],
    [body.note == null || (typeof body.note === "string" && body.note.length <= NOTE_MAX), `Note: up to ${NOTE_MAX} characters`],
  ];
  return checks.find(([ok]) => !ok)?.[1] ?? null;
}

// A rating 0–5; or none for a wind check with readings, or for a session started with
// Going out that isn't rated yet (FR-19.5).
function ratingOk({ rating, wind_check: check, readings, start }) {
  if (check != null && typeof check !== "boolean") return false;
  if (check) return rating == null && Array.isArray(readings) && readings.length > 0;
  if (rating == null) return typeof start === "string";
  return Number.isInteger(rating) && rating >= 0 && rating <= 5;
}

function nameOk(who) {
  return typeof who === "string" && NAME.test(who.trim());
}

function spotOk({ spot, place }) {
  if (SPOT_IDS.includes(spot)) return true;
  return spot === "other" && typeof place === "string" && place.trim().length >= 1 && place.trim().length <= PLACE_MAX;
}

// Today or up to 7 days back: the days a report can be sent, changed or deleted.
export function dayOk(day, today) {
  if (typeof day !== "string" || !DAY.test(day)) return false;
  const back = (Date.parse(today) - Date.parse(day)) / 86400e3;
  return back >= 0 && back <= DAYS_BACK;
}

// Times are optional; given ones are UTC, in order (FR-14.8).
function timesOk({ start, end }) {
  const given = [start, end].filter((time) => time != null);
  if (!given.every((time) => typeof time === "string" && UTC_TIME.test(time))) return false;
  return start == null || end == null || start < end;
}
