/**
 * Booked-call emails (Max, 4 Dec 2026: "build the email sender").
 *
 * The booking tracker reads Google's "Appointment booked" email in HubSpot;
 * each booking then gets the booked, reminder, hour-before and missed-call
 * emails at the right moments, newest booking wins, and a cancellation stops
 * them. These pin the schedule, the subject parsing and the end-to-end flow.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGas } from './helpers/gas-harness';
import sender, { bookingBodyError, bookingHtml, bookingSubject } from '../netlify/functions/send-booking-email.mts';
import { callFromLine, stateTimeZone } from '../netlify/lib/appointment-emails.mts';

type Pure = {
  bookedCallStart: (s: string) => number;
  bookedCallTouch: (t: string, r: { bookedAt: number; start: number; reminder: string }, now: number) => string;
  bookedCallOutcome: (calls: Array<{ at: number; direction: string; durationMs: number }>, start: number, now: number) => string;
};
const { gas } = loadGas<Pure>({ exports: ['bookedCallStart', 'bookedCallTouch', 'bookedCallOutcome'] });

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('reading the call time from Google\'s subject', () => {
  it('handles whole hours, minutes, PST and PDT', () => {
    expect(gas.bookedCallStart('Appointment booked: 15-min Qualification Call with Darren (Helmut Bustamante) @ Mon Nov 30, 2026 10am - 10:15am (PST) (Darren Tsai)'))
      .toBe(Date.parse('2026-11-30T18:00:00Z'));
    expect(gas.bookedCallStart('Appointment booked: 15-min Qualification Call with Darren (Kariyana Isom) @ Fri Nov 20, 2026 11:40am - 11:55am (PST) (Darren Tsai)'))
      .toBe(Date.parse('2026-11-20T19:40:00Z'));
    expect(gas.bookedCallStart('Appointment booked: Equity Strategy (A B) @ Tue Jun 1, 2027 12:20pm - 12:35pm (PDT) (Darren Tsai)'))
      .toBe(Date.parse('2027-06-01T19:20:00Z'));
    expect(gas.bookedCallStart('Appointment booked: x @ Tue Jun 1, 2027 12am - 12:15am (PDT)')).toBe(Date.parse('2027-06-01T07:00:00Z'));
  });

  it('gives NaN when there is no readable time', () => {
    expect(gas.bookedCallStart('Appointment booked: something else')).toBeNaN();
    expect(gas.bookedCallStart('')).toBeNaN();
  });
});

describe('when each touch goes out', () => {
  const START = Date.parse('2026-12-10T18:00:00Z');
  const farAhead = { bookedAt: START - 3 * 24 * HOUR, start: START, reminder: '' };
  const sameDay = { bookedAt: START - 90 * MIN, start: START, reminder: '' };

  it('sends the booked email at once unless the call is under 15 minutes away', () => {
    expect(gas.bookedCallTouch('booked', farAhead, farAhead.bookedAt)).toBe('due');
    expect(gas.bookedCallTouch('booked', farAhead, START - 10 * MIN)).toBe('na');
  });

  it('sends the reminder 24 hours before, only when booked more than a day ahead', () => {
    expect(gas.bookedCallTouch('reminder', farAhead, START - 25 * HOUR)).toBe('wait');
    expect(gas.bookedCallTouch('reminder', farAhead, START - 24 * HOUR)).toBe('due');
    expect(gas.bookedCallTouch('reminder', farAhead, START - 2 * HOUR)).toBe('na');
    expect(gas.bookedCallTouch('reminder', sameDay, START - 80 * MIN)).toBe('na');
  });

  it('checks the confirmation 3 hours before, only after a sent reminder', () => {
    const sent = { ...farAhead, reminder: 'sent 2026-12-09T18:00:00.000Z' };
    expect(gas.bookedCallTouch('confirm', sent, START - 4 * HOUR)).toBe('wait');
    expect(gas.bookedCallTouch('confirm', sent, START - 3 * HOUR)).toBe('due');
    expect(gas.bookedCallTouch('confirm', { ...farAhead, reminder: 'n/a' }, START - 3 * HOUR)).toBe('na');
    expect(gas.bookedCallTouch('confirm', { ...farAhead, reminder: 'skipped opted out' }, START - 3 * HOUR)).toBe('na');
  });

  it('sends the hour-before email only when booked more than 2 hours ahead', () => {
    expect(gas.bookedCallTouch('hour', farAhead, START - 61 * MIN)).toBe('wait');
    expect(gas.bookedCallTouch('hour', farAhead, START - 60 * MIN)).toBe('due');
    expect(gas.bookedCallTouch('hour', farAhead, START - 5 * MIN)).toBe('na');
    expect(gas.bookedCallTouch('hour', sameDay, START - 60 * MIN)).toBe('na');
  });

  it('looks at the outcome 20 minutes after the start', () => {
    expect(gas.bookedCallTouch('outcome', farAhead, START + 19 * MIN)).toBe('wait');
    expect(gas.bookedCallTouch('outcome', farAhead, START + 20 * MIN)).toBe('due');
  });
});

describe('the outcome from logged calls', () => {
  const START = Date.parse('2026-12-10T18:00:00Z');
  it('a 2-minute call near the time = showed; only short outbound calls = missed', () => {
    expect(gas.bookedCallOutcome([{ at: START + 2 * MIN, direction: 'OUTBOUND', durationMs: 5 * MIN }], START, START + 25 * MIN)).toBe('showed');
    expect(gas.bookedCallOutcome([{ at: START + MIN, direction: 'OUTBOUND', durationMs: 40_000 }], START, START + 25 * MIN)).toBe('missed');
  });
  it('no call: waits an hour, then outcome unknown (never an automatic no-show)', () => {
    expect(gas.bookedCallOutcome([], START, START + 30 * MIN)).toBe('wait');
    expect(gas.bookedCallOutcome([], START, START + HOUR)).toBe('unknown');
    expect(gas.bookedCallOutcome([{ at: START - 3 * HOUR, direction: 'OUTBOUND', durationMs: 0 }], START, START + HOUR)).toBe('unknown');
  });
});

// ── End to end through the follow-up worker ─────────────────────────────────

const NOW = Date.parse('2026-12-04T18:00:00Z');
const SUBJECT_A = 'Appointment booked: 15-min Qualification Call with Darren (Fixture Only) @ Mon Dec 7, 2026 10am - 10:15am (PST) (Darren Tsai)';
const SUBJECT_B = 'Appointment booked: 15-min Qualification Call with Darren (Fixture Only) @ Tue Dec 8, 2026 1pm - 1:15pm (PST) (Darren Tsai)';
const START_A = Date.parse('2026-12-07T18:00:00Z');

type World = { emails: Array<{ id: string; subject: string; at: number }>; calls: unknown[]; confirmed: boolean };

function harness(mode: string, world: World) {
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  const h = loadGas<{ processFollowUps: () => void }>({
    exports: ['processFollowUps'],
    props: {
      HUBSPOT_BOOKINGS_ENABLED: 'true', HUBSPOT_PRIVATE_APP_TOKEN: 'pat-test', BOOKED_EMAILS_ENABLED: mode,
      NETLIFY_CONTACT_CONFIRM_URL: 'https://realdarrentsai.com/api/send-contact-confirmation', NETLIFY_CONTACT_CONFIRM_KEY: 'k',
    },
    fetch: (url, options) => {
      const body = options.payload ? JSON.parse(String(options.payload)) : {};
      posts.push({ url, body });
      let code = 200;
      let reply: unknown = {};
      if (url.endsWith('/stop-email')) reply = { emails: [] };
      else if (url.includes('/emails/search')) reply = { results: world.emails.map((e) => ({ id: e.id, properties: { hs_email_subject: e.subject, hs_timestamp: new Date(e.at).toISOString() } })) };
      else if (/\/emails\/[^/]+\/associations\/contacts/.test(url)) reply = { results: [{ toObjectId: 42 }] };
      else if (url.includes('/objects/contacts/42')) reply = { properties: { lifecyclestage: 'lead', firstname: 'fixture', lastname: 'Only', email: 'fixture@example.com', phone: '(305) 555-0142', state: 'FL' } };
      else if (url.includes('/calls/search')) reply = { results: world.calls };
      else if (url.includes('/objects/notes') || url.includes('/objects/tasks')) { code = 201; reply = { id: '7' }; }
      else if (url.includes('/confirm-call?status=1')) reply = { confirmed: world.confirmed };
      else if (url.includes('send-booking-email')) reply = { deliveryProtocol: 'resend-key-v1', submissionId: body.submissionId };
      return { getResponseCode: () => code, getContentText: () => JSON.stringify(reply) };
    },
  });
  // The worker reaches the CRM jobs only when Follow-ups has history, as it does live.
  h.queue({ submissionId: 'old-1', source: 'home-equity', firstName: 'Old', lastName: 'Row' }, 'done');
  const tick = (at: number) => {
    vi.setSystemTime(at);
    h.gas.processFollowUps();
  };
  const stages = () => posts
    .map((p) => (p.body.properties as Record<string, string> | undefined)?.call_appointment_stage)
    .filter(Boolean);
  return { h, posts, tick, stages, sent: () => posts.filter((p) => p.url.includes('send-booking-email')).map((p) => p.body) };
}

describe('booked-call emails, end to end', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('stay off until BOOKED_EMAILS_ENABLED is set', () => {
    const w = harness('', { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: false });
    w.tick(NOW);
    expect(w.h.tabs.get('Booked Calls')).toBeUndefined();
    expect(w.sent()).toHaveLength(0);
  });

  it('in test mode, leave real leads alone', () => {
    const w = harness('test', { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: false });
    w.tick(NOW);
    expect(w.h.tabs.get('Booked Calls')).toBeUndefined();
  });

  it('send booked, reminder, hour and missed at the right times, each once', () => {
    const world: World = { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: false };
    const w = harness('true', world);
    w.tick(NOW);
    const tab = w.h.tabs.get('Booked Calls')!;
    expect(tab.rows[1][0]).toBe('501');
    expect(tab.rows[1][8]).toBe('active');
    expect(w.sent()).toHaveLength(1);
    expect(w.sent()[0]).toMatchObject({ kind: 'booked', submissionId: '501-booked', email: 'fixture@example.com', state: 'FL', bookingId: '501' });
    expect(w.sent()[0].callStart).toBe(new Date(START_A).toISOString());

    w.tick(NOW + 11 * MIN); // nothing new
    expect(w.sent()).toHaveLength(1);

    w.tick(START_A - 24 * HOUR);
    expect(w.sent().map((b) => b.kind)).toEqual(['booked', 'reminder']);

    w.tick(START_A - 3 * HOUR); // not confirmed: Darren gets a task
    const tasks = w.posts.filter((p) => p.url.endsWith('/objects/tasks'));
    expect(tasks).toHaveLength(1);
    expect(String((tasks[0].body.properties as Record<string, string>).hs_task_subject)).toMatch(/^Not confirmed: fixture/);

    w.tick(START_A - 60 * MIN);
    expect(w.sent().map((b) => b.kind)).toEqual(['booked', 'reminder', 'hour']);

    world.calls = [{ properties: { hs_timestamp: new Date(START_A + MIN).toISOString(), hs_call_direction: 'OUTBOUND', hs_call_duration: '40000' } }];
    w.tick(START_A + 25 * MIN);
    expect(w.sent().map((b) => b.kind)).toEqual(['booked', 'reminder', 'hour', 'missed']);
    expect(tab.rows[1][13]).toMatch(/^missed; email sent/);

    w.tick(START_A + 40 * MIN);
    expect(tab.rows[1][8]).toBe('done');
    expect(w.sent()).toHaveLength(4);
    expect(w.stages()).toEqual(['Booked', 'Reminder sent', 'Not confirmed', 'Missed']);
  });

  it('a confirmed lead gets a note, not a task; a long call is marked showed', () => {
    const world: World = { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: true };
    const w = harness('true', world);
    w.tick(NOW);
    w.tick(START_A - 24 * HOUR);
    w.tick(START_A - 3 * HOUR);
    expect(w.posts.filter((p) => p.url.endsWith('/objects/tasks'))).toHaveLength(0);
    world.calls = [{ properties: { hs_timestamp: new Date(START_A).toISOString(), hs_call_direction: 'OUTBOUND', hs_call_duration: '420000' } }];
    w.tick(START_A - 60 * MIN);
    w.tick(START_A + 25 * MIN);
    expect(w.h.tabs.get('Booked Calls')!.rows[1][13]).toMatch(/^showed/);
    expect(w.sent().map((b) => b.kind)).not.toContain('missed');
    expect(w.stages()).toEqual(['Booked', 'Reminder sent', 'Confirmed', 'Showed']);
  });

  it('newest booking wins: the old one stops and Darren is tasked to cancel its slot', () => {
    const world: World = { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: false };
    const w = harness('true', world);
    w.tick(NOW);
    world.emails.push({ id: '502', subject: SUBJECT_B, at: NOW + 20 * MIN });
    w.tick(NOW + 21 * MIN);
    const rows = w.h.tabs.get('Booked Calls')!.rows;
    expect(rows[1][8]).toBe('superseded');
    expect(rows[2][8]).toBe('active');
    const task = w.posts.find((p) => p.url.endsWith('/objects/tasks'))!;
    expect(String((task.body.properties as Record<string, string>).hs_task_subject)).toMatch(/^Booked twice/);
    w.tick(NOW + 32 * MIN);
    expect(w.sent().map((b) => b.bookingId)).toEqual(['501', '502']);
    expect(w.stages()).toEqual(['Booked', 'Booked']);
  });

  it('a Google cancellation stops the emails', () => {
    const world: World = { emails: [{ id: '501', subject: SUBJECT_A, at: NOW - MIN }], calls: [], confirmed: false };
    const w = harness('true', world);
    w.tick(NOW);
    world.emails.push({ id: '503', subject: 'Appointment canceled: 15-min Qualification Call with Darren (Fixture Only) @ Mon Dec 7, 2026 10am - 10:15am (PST) (Darren Tsai)', at: NOW + 20 * MIN });
    w.tick(NOW + 21 * MIN);
    expect(w.h.tabs.get('Booked Calls')!.rows[1][8]).toBe('cancelled');
    w.tick(START_A - 24 * HOUR);
    expect(w.sent()).toHaveLength(1);
    expect(w.stages()).toEqual(['Booked', 'Cancelled']);
  });
});

// ── The Netlify sender ──────────────────────────────────────────────────────

describe('send-booking-email', () => {
  beforeEach(() => vi.stubGlobal('Netlify', { env: { get: (k: string) => (k === 'CONTACT_CONFIRM_API_KEY' ? 'k' : undefined) } }));
  afterEach(() => vi.unstubAllGlobals());
  const BODY = { kind: 'booked', email: 'fixture@example.com', firstName: 'fixture', phone: '(305) 555-0142', state: 'FL',
    callStart: '2026-12-07T18:00:00.000Z', bookingId: '501' };

  it('renders each kind with the lead\'s own time from their state', () => {
    expect(bookingSubject(BODY)).toBe("You're booked: Monday, Dec 7 at 10:00 AM Pacific");
    expect(bookingHtml(BODY)).toContain('1:00 PM your time');
    expect(bookingHtml({ ...BODY, kind: 'hour' })).toContain('Talk in an hour');
    expect(bookingHtml({ ...BODY, kind: 'missed' })).toContain('I missed you');
    expect(bookingHtml({ ...BODY, kind: 'reminder' })).toContain('Confirm my call');
    for (const kind of ['booked', 'reminder', 'hour', 'missed']) expect(bookingHtml({ ...BODY, kind })).not.toContain('—');
  });

  it('refuses an unknown kind or a missing time', () => {
    expect(bookingBodyError(BODY)).toBe('');
    expect(bookingBodyError({ ...BODY, kind: 'other' })).toMatch(/^kind/);
    expect(bookingBodyError({ ...BODY, callStart: '' })).toBe('callStart required');
    expect(bookingBodyError({ ...BODY, bookingId: '' })).toBe('bookingId required');
  });

  it('previews without sending', async () => {
    const res = await sender(new Request('https://realdarrentsai.com/api/send-booking-email?preview=missed'), {} as never);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('I missed you');
  });

  it('one switch flips phone to Meet wording', () => {
    expect(callFromLine({ phone: '1' }, 16, 'phone')).not.toContain('Google Meet');
    expect(callFromLine({ phone: '1' }, 16, 'meet')).toContain('Google Meet link in your calendar invite');
  });

  it('maps states to their time zones', () => {
    expect(stateTimeZone('fl')).toBe('America/New_York');
    expect(stateTimeZone('TX')).toBe('America/Chicago');
    expect(stateTimeZone('')).toBe('America/Los_Angeles');
  });
});

// Max, 5 Dec 2026: the video shows in the email as a clickable poster frame,
// not a "Watch" button, and nothing shows until Darren's video exists.
describe('video in the booked and missed emails', () => {
  const a = { firstName: 'Ana', callStart: '2026-12-07T22:00:00Z', phone: '555-0100' };
  it('shows the poster frame as a link, with a text link under it', async () => {
    const { buildBookedHtml, buildMissedHtml } = await import('../netlify/lib/appointment-emails.mts');
    const html = buildBookedHtml({ ...a, videoUrl: 'https://vimeo.com/1?h=x&a=1', videoPosterUrl: 'https://realdarrentsai.com/v/hello.jpg' });
    expect(html).toContain('<img src="https://realdarrentsai.com/v/hello.jpg"');
    expect(html).toContain('href="https://vimeo.com/1?h=x&amp;a=1"');
    expect(html).toContain('Watch my 60-second hello');
    const missed = buildMissedHtml({ ...a, missedVideoUrl: 'https://vimeo.com/2', missedVideoPosterUrl: 'https://realdarrentsai.com/v/missed.jpg' });
    expect(missed).toContain('<img src="https://realdarrentsai.com/v/missed.jpg"');
  });
  it('falls back to a button without a poster, and shows nothing without a video', async () => {
    const { buildBookedHtml, buildMissedHtml } = await import('../netlify/lib/appointment-emails.mts');
    const noPoster = buildBookedHtml({ ...a, videoUrl: 'https://vimeo.com/1' });
    expect(noPoster).toContain('Watch my 60-second hello');
    expect(noPoster).not.toContain('<img src="https://vimeo');
    expect(buildBookedHtml(a)).not.toContain('60-second hello');
    expect(buildMissedHtml(a)).not.toContain('30-second message');
  });
});
