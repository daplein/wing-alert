// Cloudflare Turnstile, the invisible bot check on every write (FR-18.6).
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// True only if Cloudflare says the page's token is good. No secret means no writes.
export async function passesBotCheck(token, secret, fetchFn = fetch) {
  if (!secret || typeof token !== "string" || !token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  try {
    const response = await fetchFn(VERIFY_URL, { method: "POST", body: form });
    return response.ok && (await response.json()).success === true;
  } catch (error) {
    console.warn(`Bot check failed to answer: ${error.message}`);
    return false;
  }
}
