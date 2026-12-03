/** "09:00" (24h "HH:MM") -> "9:00 AM". Returns null for empty/malformed input. */
export function formatOpensAt(hhmm?: string | null): string | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return null;
  let h = parseInt(m[1], 10);
  if (Number.isNaN(h)) return null;
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${ampm}`;
}

// Store hours are set and enforced in Lagos time (Django TIME_ZONE), so the
// "today / tomorrow / Mon" decision is made on the Lagos calendar too, not the
// viewer's device timezone.
const STORE_TZ = "Africa/Lagos";

function lagosDayNumber(d: Date): number {
  // Calendar day index in Lagos time: Y-M-D parts -> days since epoch (UTC math,
  // so no DST or device-offset drift can shift the day boundary).
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: STORE_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return Math.floor(Date.UTC(get("year"), get("month") - 1, get("day")) / 86_400_000);
}

/**
 * Backend next_opening_at (ISO, services.availability.next_vendor_opening) ->
 * the part after "Opens":
 *   later today        -> "9:00 AM"
 *   tomorrow           -> "tomorrow, 9:00 AM"
 *   within the week    -> "Mon, 9:00 AM"
 * Returns null for missing/invalid input or a time already in the past (a stale
 * cached response), so callers fall back to the plain opening time.
 */
export function formatNextOpening(iso?: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime()) || at.getTime() <= now.getTime()) return null;

  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: STORE_TZ, hour: "numeric", minute: "2-digit", hour12: true,
  }).format(at);

  const dayDiff = lagosDayNumber(at) - lagosDayNumber(now);
  if (dayDiff <= 0) return time;
  if (dayDiff === 1) return `tomorrow, ${time}`;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: STORE_TZ, weekday: "short" }).format(at);
  return `${weekday}, ${time}`;
}

/** One call for every "Closed" badge: precise next opening, else the plain opening time. */
export function opensLabel(nextOpeningAt?: string | null, openingTime?: string | null, now: Date = new Date()): string | null {
  return formatNextOpening(nextOpeningAt, now) ?? formatOpensAt(openingTime);
}
