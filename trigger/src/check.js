// Check a session report before it's stored (FR-14.4, FR-14.7, FR-18.2). Returns the report
// to store, or { error } with the reason the page shows.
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
      rating: body.rating,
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
    [Number.isInteger(body.rating) && body.rating >= 0 && body.rating <= 5, "Rating: 0–5"],
    [body.wing == null || (typeof body.wing === "number" && body.wing >= 1 && body.wing <= 15), "Wing: 1–15 m"],
    [timesOk(body), "Times: both in UTC, the end after the start"],
    [body.note == null || (typeof body.note === "string" && body.note.length <= NOTE_MAX), `Note: up to ${NOTE_MAX} characters`],
  ];
  return checks.find(([ok]) => !ok)?.[1] ?? null;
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
