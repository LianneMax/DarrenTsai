// Emails around a booked 15-minute call (1 Dec 2026, revised after Max's review).
//
// WHY. Leads book a call and then do not show (Helmut, 30 Nov). Darren asked
// for touches before and after the call. Texts are out for now: CallRail's API
// terms forbid automated texting, so every touch is an email, in the same
// layout as the other site emails (email-layout.mts).
//
// The four emails, in order:
//   1. booked     right after the booking.
//   2. reminder   the day before, with Confirm my call (send-call-reminder.mts).
//   3. hourBefore one hour before the call.
//   4. missed     after Darren tries to reach them at the booked time.
//
// Rules from Max's and Darren's reviews (1-3 Dec 2026), kept the same in all:
// - The call is a regular phone call, never Google Meet (Darren, 2 Dec).
//   Darren calls from his CallRail number, written out in full
//   (CALL_FROM_DISPLAY; (714) 887-5432, the site's fallback number, is not a CallRail number, so the
//   CallRail app cannot call out from it). The emails invite a TEXT to that
//   number, which CallRail answers with a compliant auto-reply.
// - Every email offers "Pick a new one here" as a link (the missed-call email
//   also as its button), and asks them to cancel the old time from Google's
//   confirmation email: the link makes a new booking only, and we cannot
//   cancel Darren's calendar events (free/busy access only).
// - Replies welcome: a test reply (1 Dec) reached darren@ and was logged on
//   the HubSpot contact, so the emails invite a reply as well as a call.
// - Name and time come from the lead's own booking: first name tidied
//   ("rudy" -> "Rudy"), time in Pacific plus the lead's own time zone.

import { renderEmail, para, bullets, button, box, videoThumb, displayFirstName, COMPLIANCE } from "./email-layout.mts";
import { escapeHtml } from "./guide-shared.mts";
import { PACIFIC, RESCHEDULE_URL, callTime, callWhen, isTimeZone } from "./call-confirm.mts";

/** "Darren Tsai's first number" in CallRail; calls and texts forward to his cell. */
export const CALL_FROM_DISPLAY = "(714) 676-8170";

export type Appointment = {
  firstName?: string;
  /** ISO start of the call. */
  callStart: string;
  /** The lead's phone as they typed it. */
  phone?: string;
  /** IANA zone of the lead, from their property state. */
  leadTimeZone?: string;
  /** Darren's hello video (booked email); left out until it exists. */
  videoUrl?: string;
  /** Poster frame for videoUrl, play button baked in. Without it the email falls back to a button. */
  videoPosterUrl?: string;
  /** Darren's short "I missed you" video (missed-call email); left out until it exists. */
  missedVideoUrl?: string;
  missedVideoPosterUrl?: string;
};

/** The video as a clickable poster when there is one, else a plain button. */
const videoBlock = (url: string, poster: string | undefined, alt: string, label: string, top = 18) =>
  poster ? videoThumb(escapeHtml(url), escapeHtml(poster), escapeHtml(alt), label, top) : button(label, escapeHtml(url), top);

const LINK = "color:#517686;text-decoration:underline;";
const NAVY = "color:#223d55;";

function when(a: Appointment) {
  const start = Date.parse(a.callStart);
  if (!Number.isFinite(start)) throw new Error("callStart required");
  const zone = isTimeZone(a.leadTimeZone) ? a.leadTimeZone : PACIFIC;
  const pacificTime = `${callTime(start, PACIFIC)} Pacific`;
  const yours = zone !== PACIFIC && callTime(start, zone) !== callTime(start, PACIFIC) ? ` (${callTime(start, zone)} your time)` : "";
  return { start, pacificTime, yours, full: `${callWhen(start, PACIFIC)} Pacific${yours}` };
}

const leadPhone = (phone?: string) => (phone && phone.trim() ? escapeHtml(phone.trim()) : "the number you gave me");

/**
 * How the call happens. THE ONE SWITCH for Darren's answer to Max (4 Dec
 * 2026: "do you usually call their phone or hop onto the gmeet?"):
 *   "phone" a regular phone call from Darren's CallRail number (Darren,
 *           2 Dec 2026: no Google Meet anywhere, stick to regular calls);
 *   "meet"  join the Google Meet from the calendar invite, and Darren phones
 *           only if they are not there (Max's view, 4 Dec).
 * Every booking email reads it through callFromLine and missedLine.
 */
export type CallMethod = "phone" | "meet";
export const CALL_METHOD: CallMethod = "phone";

export const callFromLine = (a: Pick<Appointment, "phone">, top = 16, method: CallMethod = CALL_METHOD) =>
  method === "meet"
    ? para(`Join with the Google Meet link in your calendar invite. If you can't join, I'll call you at ${leadPhone(a.phone)} from <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>, so please save my number.`, top)
    : para(`I'll call you at ${leadPhone(a.phone)} from <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>, so please save my number.`, top);

const missedLine = (a: Appointment, w: { pacificTime: string; yours: string }, method: CallMethod = CALL_METHOD) =>
  method === "meet"
    ? para(`I was on our Google Meet at ${w.pacificTime}${w.yours} and tried you at ${leadPhone(a.phone)}, but missed you. No problem, things come up.`)
    : para(`I called you at ${w.pacificTime}${w.yours} for our appointment and missed you at ${leadPhone(a.phone)}. No problem, things come up.`);

/**
 * The lead's time zone from their property state, for "(9:00 AM your time)".
 * One zone per state, the one most of it uses; unknown states read Pacific.
 */
const STATE_ZONES: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: PACIFIC,
  CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis",
  IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago",
  MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: PACIFIC, NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago",
  OH: "America/New_York", OK: "America/Chicago", OR: PACIFIC, PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver",
  VT: "America/New_York", VA: "America/New_York", WA: PACIFIC, WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver",
};
export function stateTimeZone(state?: string) {
  return STATE_ZONES[String(state || "").trim().toUpperCase()] || PACIFIC;
}

/** The line under the booking emails: reply, or text Darren (his CallRail number auto-replies). */
export const textLine = (top = 18) =>
  para(`Or reply to this email, or text me at <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>.`, top);

/**
 * The same reschedule lines in every email (Max, 1 Dec: link only, no second
 * button). RESCHEDULE_URL is Darren's general booking page: it makes a NEW
 * booking and does not cancel the old one, so the lead is asked to cancel it
 * from Google's confirmation email, which holds the link for their booking.
 */
export const rescheduleBlock = (top = 24) => [
  para(`Need a different time? <a href="${RESCHEDULE_URL}" style="${LINK}">Pick a new one here</a>.`, top),
  para("If you book a new time, please cancel the old one with the link in Google's confirmation email, so that slot opens up for someone else.", 10),
].join("");

const base = (a: Appointment) => ({ firstName: displayFirstName(a.firstName), compliance: COMPLIANCE.standard });

// 1. Right after booking ─────────────────────────────────────────────────────
export function bookedSubject(a: Appointment) {
  return `You're booked: ${callWhen(when(a).start, PACIFIC)} Pacific`;
}

export function buildBookedHtml(a: Appointment) {
  const w = when(a);
  const blocks = [
    para(`Thanks for booking a call with me. You're set for <strong style="${NAVY}">${w.full}</strong>.`),
    callFromLine(a),
  ];
  if (a.videoUrl) {
    blocks.push(para("Here's a quick hello before we talk: who I am, what you'll walk away with, and what to have handy."));
    blocks.push(videoBlock(a.videoUrl, a.videoPosterUrl, "Play Darren's 60-second hello video", "Watch my 60-second hello"));
  }
  blocks.push(
    box(
      "How our call goes",
      "1. Your goal: what you'd like to do.<br>2. Your numbers: your home, your mortgage and anything else you're paying.<br>3. Your options: what fits, and what each one would cost you.<br><br>Nothing gets decided on the call. If an option fits, I'll walk you through the next step. If it doesn't, I'll tell you that too.",
      24,
    ),
    para("To make the 15 minutes count, have these handy:", 24),
    bullets(["Your latest mortgage statement", "A rough idea of your home's value", "Any balances or goals you want to go over"]),
    para("Pick a quiet spot for the call. If you're doing this with a spouse or co-borrower, have them on the call too.", 14),
    box("One quick question", "What's the number one thing you'd want to use your equity for? Hit reply and tell me, so I can come prepared."),
    rescheduleBlock(),
    textLine(),
  );
  return renderEmail({
    ...base(a),
    title: bookedSubject(a),
    preheader: `I'll call you ${callWhen(w.start, PACIFIC)} Pacific. Here's what to have handy.`,
    headline: "You're booked",
    blocks,
  });
}

// 3. One hour before ────────────────────────────────────────────────────────
export function hourBeforeSubject(a: Appointment) {
  return `Talking in an hour, at ${when(a).pacificTime}`;
}

export function buildHourBeforeHtml(a: Appointment) {
  const w = when(a);
  return renderEmail({
    ...base(a),
    title: hourBeforeSubject(a),
    preheader: `Our call is at ${w.pacificTime}${w.yours}. Can't make it? Pick a new time.`,
    headline: "Talk in an hour",
    blocks: [
      para(`Quick heads-up: our call is at <strong style="${NAVY}">${w.pacificTime}${w.yours}</strong>.`),
      callFromLine(a),
      para("It's 15 minutes, no pressure. We'll look at where you're at and whether using your equity makes sense. If it doesn't, I'll tell you that too."),
      rescheduleBlock(20),
      textLine(),
    ],
  });
}

// 4. After a missed call ───────────────────────────────────────────────────
export function missedSubject() {
  return "I missed you";
}

export function buildMissedHtml(a: Appointment) {
  const w = when(a);
  return renderEmail({
    ...base(a),
    title: missedSubject(),
    preheader: "I called for our appointment and missed you. Pick a time that works better.",
    headline: "I missed you",
    blocks: [
      missedLine(a, w),
      ...(a.missedVideoUrl ? [videoBlock(a.missedVideoUrl, a.missedVideoPosterUrl, "Play Darren's short video", "Watch Darren's 30-second message")] : []),
      para(`<a href="${RESCHEDULE_URL}" style="${LINK}">Pick a time that works better</a> and we'll go over your numbers then.`),
      button("Pick a new time", RESCHEDULE_URL, 18),
      para(`Or reply with a good time and the best number to reach you, or text me now at <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>.`, 18),
    ],
  });
}

// 0. Nudge: qualified, opted in, but no booking yet ───────────────────────
//
// Sent a few hours after the form when no "Appointment booked" email has
// arrived for the contact (Max, 1 Dec 2026). Only to leads the site sent to
// the booking calendar (qualified, in Darren's states); never to someone who
// already booked. The button opens Darren's booking page directly.

export type NudgeGoal = "equity" | "payoff" | "adu";
const NUDGE_WHAT: Record<NudgeGoal, string> = {
  equity: "checking your home equity",
  payoff: "running the debt payoff comparison",
  adu: "running the ADU and renovation estimate",
};

export function nudgeSubject(a: Pick<Appointment, "firstName">) {
  const name = displayFirstName(a.firstName);
  return name ? `${name}, want to go over your numbers?` : "Want to go over your numbers?";
}

export function buildNudgeHtml(a: Pick<Appointment, "firstName" | "phone"> & { goal?: NudgeGoal }) {
  const what = NUDGE_WHAT[a.goal || "equity"] || NUDGE_WHAT.equity;
  return renderEmail({
    firstName: displayFirstName(a.firstName),
    compliance: COMPLIANCE.standard,
    title: nudgeSubject(a),
    preheader: "Pick a time for a free 15-minute call. No pressure.",
    headline: "Let's go over your numbers",
    blocks: [
      para(`Thanks for ${what} on my site. The next step is a free 15-minute call where we look at your numbers together and whether using your equity makes sense. If it doesn't, I'll tell you that too.`),
      button("Pick a time for our call", RESCHEDULE_URL, 22),
      para(`It's a regular phone call: I'll call you at ${leadPhone(a.phone)} from <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>.`, 22),
      para(`Rather just talk now? Text me now at <strong style="${NAVY}">${CALL_FROM_DISPLAY}</strong>, or reply with a good time to call you.`, 14),
    ],
  });
}

/** A sample lead for previews (sample name in lower case, reserved 555-01xx number, Eastern time). */
export function previewAppointment(now = Date.now()): Appointment {
  // Two days out at 10:00 AM Pacific (18:00 UTC in winter), a realistic slot.
  const d = new Date(now + 2 * 24 * 3600_000);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 18, 0, 0);
  return { firstName: "alex", callStart: new Date(start).toISOString(), phone: "(305) 555-0142", leadTimeZone: "America/New_York" };
}
