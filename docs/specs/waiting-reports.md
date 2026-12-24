# Waiting reports

Status: **in progress** (24 Dec 2026).

A new phone's first report waits for David's OK (FR-18.4), but it was kept for only 14 days, and the daily job copies only the last 8 days. One was lost that way, and the approve page then showed a name with nothing to decide on.

## Slice 29: Waiting reports stay until David decides

Branch `feat/approve-details`.

- **FR-29.1** **Waiting reports don't expire.** A day in KV that holds a report from a waiting phone has no expiry. When the phone is approved or blocked, that day's 14 days start from then, unless another phone's report still waits. *Changes FR-14.8 and FR-14.9.*
- **FR-29.2** **An approved report reaches the site however old it is.**
  - Approving a phone, or deleting a report with the admin token, puts the days of those reports on a list the Worker keeps for 14 days. `GET /sessions` returns it as `late`: days only.
  - The daily job reads those days too, after its usual 8, and merges them the same way. *Changes FR-14.9 and FR-21.7: there's nothing left to delete by hand while a report is on the approve page.*
- **FR-29.3** **Everything the phone sent is on the approve page:** day, times, spot, how it was, wing, wind readings with what measured them, the full note, and when it was sent. The page lists every report KV holds, waiting ones of any age included. A short line says what Approve and Block do.
- **FR-29.4** **Say when there's nothing left to see.** A waiting phone whose reports are gone says so, instead of "No reports in the last 14 days".
- **FR-29.5** **The browser can save the admin token.** The form has a name to save it under, and once the token has worked the page asks the browser to save it, where the browser allows that (Chrome does). A wrong token is never offered. *Why:* the page never reloads after Open, so browsers didn't notice a sign-in.

Not in this slice: telling David that a phone is waiting. The daily run's summary still says so (FR-18.5).
