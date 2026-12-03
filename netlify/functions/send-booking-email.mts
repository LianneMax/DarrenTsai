// Netlify Function: send-booking-email
//
// The emails around a booked 15-minute call (4 Dec 2026, Max: "build the email
// sender"). The Apps Script finds each booking from Google's "Appointment
// booked" email logged in HubSpot and calls this once per touch:
//   booked    right after the booking;
//   reminder  24 hours before, with Confirm my call (booked more than a day ahead);
//   hour      one hour before;
//   missed    after Darren's unanswered call at the booked time.
// Copy lives in netlify/lib/appointment-emails.mts and send-call-reminder.mts.
//
// CALLER. POST with x-api-key = CONTACT_CONFIRM_API_KEY, body:
//   { kind, email, firstName?, phone?, state?, callStart (ISO), bookingId,
//     submissionId, deliveryStartedAt }
// submissionId is "<bookingId>-<kind>", so Resend's idempotency key stops a
// retried touch from ever arriving twice. Opt-outs are honoured by guideSender.
//
// PREVIEW. GET /api/send-booking-email?preview=booked|reminder|hour|missed
// renders a sample and sends nothing.

import type { Config, Context } from "@netlify/functions";
import { guideSender, jsonResponse } from "../lib/guide-shared.mts";
import { BOOKING_ID } from "../lib/call-confirm.mts";
import {
  bookedSubject, buildBookedHtml, hourBeforeSubject, buildHourBeforeHtml, missedSubject, buildMissedHtml,
  previewAppointment, stateTimeZone, type Appointment,
} from "../lib/appointment-emails.mts";
import { reminderSubject, buildReminderHtml } from "./send-call-reminder.mts";

export const BOOKING_KINDS = ["booked", "reminder", "hour", "missed"] as const;
export type BookingKind = (typeof BOOKING_KINDS)[number];

type Body = Record<string, string>;

function appointment(b: Body): Appointment & { bookingId: string } {
  return {
    firstName: b.firstName,
    callStart: b.callStart,
    phone: b.phone,
    leadTimeZone: b.leadTimeZone || stateTimeZone(b.state),
    bookingId: b.bookingId,
  };
}

export function bookingSubject(b: Body) {
  const a = appointment(b);
  switch (b.kind as BookingKind) {
    case "booked": return bookedSubject(a);
    case "reminder": return reminderSubject(a);
    case "hour": return hourBeforeSubject(a);
    case "missed": return missedSubject();
  }
  throw new Error("unknown kind");
}

export function bookingHtml(b: Body) {
  const a = appointment(b);
  switch (b.kind as BookingKind) {
    case "booked": return buildBookedHtml(a);
    case "reminder": return buildReminderHtml(a);
    case "hour": return buildHourBeforeHtml(a);
    case "missed": return buildMissedHtml(a);
  }
  throw new Error("unknown kind");
}

/** Why a body cannot be sent, or '' when it can. Checked before guideSender reads it. */
export function bookingBodyError(b: Body) {
  if (!BOOKING_KINDS.includes(b.kind as BookingKind)) return "kind must be one of " + BOOKING_KINDS.join(", ");
  if (!Number.isFinite(Date.parse(String(b.callStart || "")))) return "callStart required";
  if (!BOOKING_ID.test(String(b.bookingId || ""))) return "bookingId required";
  return "";
}

const send = guideSender({
  name: "send-booking-email",
  apiKeyEnv: "CONTACT_CONFIRM_API_KEY",
  subject: (b) => bookingSubject(b),
  buildEmailHtml: (b) => bookingHtml(b),
  buildAttachments: async () => [],
});

export default async (req: Request, context: Context) => {
  const preview = req.method === "GET" ? new URL(req.url).searchParams.get("preview") : null;
  if (preview) {
    if (!BOOKING_KINDS.includes(preview as BookingKind)) return jsonResponse(400, { error: "unknown preview" });
    const a = previewAppointment();
    const html = bookingHtml({ kind: preview, firstName: a.firstName || "", callStart: a.callStart, phone: a.phone || "",
      leadTimeZone: a.leadTimeZone || "", bookingId: `test-${Date.now()}` });
    return new Response(html, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
    });
  }
  if (req.method === "POST") {
    let body: Body;
    try { body = await req.clone().json(); } catch { return jsonResponse(400, { error: "invalid json body" }); }
    const problem = bookingBodyError(body || {});
    if (problem) return jsonResponse(400, { error: problem });
  }
  return send(req, context);
};

export const config: Config = {
  path: "/api/send-booking-email",
};
