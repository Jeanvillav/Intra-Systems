// Shared booking rules, used by the booking forms (client) and the server actions.
// All consultation slots are defined in Ecuador time (America/Guayaquil, UTC-5, no DST).

import { z } from "zod";

export const ECUADOR_OFFSET = "-05:00";
export const ECUADOR_OFFSET_MS = -5 * 60 * 60 * 1000;
export const SLOT_START_HOUR = 8; // first slot, Ecuador time
export const SLOT_END_HOUR = 13; // last slot, Ecuador time
export const BOOKING_BUFFER_MS = 30 * 60 * 1000; // book at least 30 minutes ahead
export const MAX_WORKING_DAYS_AHEAD = 5;

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" for a calendar date picked in the UI (uses the date as displayed). */
export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** All slots (as Date) for a given "YYYY-MM-DD" day in Ecuador time. */
export function buildDaySlots(dateKey: string): Date[] {
  const slots: Date[] = [];
  for (let hour = SLOT_START_HOUR; hour <= SLOT_END_HOUR; hour++) {
    slots.push(new Date(`${dateKey}T${pad(hour)}:00:00${ECUADOR_OFFSET}`));
  }
  return slots;
}

/** Start/end ISO strings of a "YYYY-MM-DD" day in Ecuador time. */
export function ecuadorDayRange(dateKey: string) {
  return {
    start: `${dateKey}T00:00:00${ECUADOR_OFFSET}`,
    end: `${dateKey}T23:59:59${ECUADOR_OFFSET}`,
  };
}

/** Extracts "YYYY-MM-DD" from a string such as "2026-12-16" or "2026-12-16T00:00:00-05:00". */
export function parseDateKey(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value ?? "");
  return match ? match[1] : null;
}

/** Last selectable day: MAX_WORKING_DAYS_AHEAD working days from `now`. */
export function getMaxBookingDate(now: Date = new Date()): Date {
  let maxDate = new Date(now);
  let added = 0;
  while (added < MAX_WORKING_DAYS_AHEAD) {
    maxDate = new Date(maxDate.getTime() + 24 * 60 * 60 * 1000);
    const day = maxDate.getDay();
    if (day !== 0 && day !== 6) added++;
  }
  return maxDate;
}

/**
 * Returns an error message if `meetingTime` is not a slot a client may book, or null if it is valid:
 * on the hour, weekday, within opening hours (Ecuador time), at least 30 minutes ahead
 * and no further than the booking window.
 */
export function validateSlot(meetingTime: string, now: Date = new Date()): string | null {
  const date = new Date(meetingTime);
  if (!meetingTime || Number.isNaN(date.getTime())) return "Invalid meeting time.";

  const ecuador = new Date(date.getTime() + ECUADOR_OFFSET_MS); // read with getUTC* as Ecuador time
  const hour = ecuador.getUTCHours();
  const weekday = ecuador.getUTCDay();

  if (ecuador.getUTCMinutes() !== 0 || ecuador.getUTCSeconds() !== 0 || ecuador.getUTCMilliseconds() !== 0) {
    return "Invalid meeting time.";
  }
  if (weekday === 0 || weekday === 6 || hour < SLOT_START_HOUR || hour > SLOT_END_HOUR) {
    return "This time is outside of consultation hours.";
  }
  if (date.getTime() - now.getTime() < BOOKING_BUFFER_MS) {
    return "Bookings must be made at least 30 minutes in advance. Please select another time.";
  }
  // Allow one extra day of slack for timezone differences between the client and the server.
  if (date.getTime() > getMaxBookingDate(now).getTime() + 24 * 60 * 60 * 1000) {
    return "This date is too far in the future. Please select another time.";
  }
  return null;
}

/** Server-side validation of the public booking form. */
export const bookingPayloadSchema = z.object({
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(30),
  question: z.string().trim().max(2000).optional().nullable(),
  meeting_time: z.string(),
  language: z.enum(["en", "es"]).optional(),
  botField: z.string().optional(),
});

export type BookingPayload = z.infer<typeof bookingPayloadSchema>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Escapes text before inserting it into an HTML email. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
