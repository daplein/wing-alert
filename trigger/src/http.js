// What /sessions and /phones share: who may write, and the JSON replies.

// Writes only from the Pages site (FR-14.7); ALLOWED_ORIGINS adds a local one for testing.
export function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

export function writeHeaders(origin, methods = "POST, OPTIONS") {
  return {
    "Content-Type": "application/json",
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

export function readHeaders(maxAge = 300) {
  return { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": `public, max-age=${maxAge}` };
}

export function reply(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

export async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function utcMinute(now) {
  return now.toISOString().slice(0, 16) + "Z";
}
