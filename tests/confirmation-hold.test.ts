/**
 * Confirmation only for leads who have not booked (Max, 4 Dec 2026). The
 * confirmation's button opens Darren's calendar, so it waits 15 minutes and is
 * skipped when HubSpot shows a Google "Appointment booked" email for the lead.
 */
import { describe, expect, it } from 'vitest';
import { loadGas } from './helpers/gas-harness';

const { gas } = loadGas<{ confirmHoldDecision: (heldAt: number, now: number, booked: boolean | null) => string }>({
  exports: ['confirmHoldDecision'],
});

const MIN = 60 * 1000;
const HELD = Date.parse('2026-12-04T18:00:00Z');

describe('held confirmation, end to end', () => {
  type Runtime = { processFollowUps: () => void };
  function run(booked: boolean) {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const h = loadGas<Runtime>({
      exports: ['processFollowUps'],
      props: {
        NETLIFY_CONTACT_CONFIRM_URL: 'https://realdarrentsai.com/api/send-contact-confirmation', NETLIFY_CONTACT_CONFIRM_KEY: 'k',
        HUBSPOT_PRIVATE_APP_TOKEN: 'pat-test',
      },
      fetch: (url, options) => {
        const body = options.payload ? JSON.parse(String(options.payload)) : {};
        calls.push({ url, body });
        let reply: unknown = {};
        if (url.endsWith('/stop-email')) reply = { emails: [] };
        else if (url.includes('/contacts/search')) reply = { results: [{ id: '42' }] };
        else if (url.includes('/emails/search')) reply = { results: booked ? [{ id: '9', properties: { hs_email_subject: 'Appointment booked: 15-min call' } }] : [] };
        else if (url.includes('send-contact-confirmation')) reply = { deliveryProtocol: 'resend-key-v1', submissionId: body.submissionId };
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(reply) };
      },
    });
    h.queue({ submissionId: 'hold-1', source: 'home-equity', email: 'fixture@example.com', firstName: 'Fixture', lastName: 'Only' });
    h.gas.processFollowUps();
    const sent = () => calls.filter((c) => c.url.includes('send-contact-confirmation'));
    expect(sent()).toHaveLength(0);
    const hold = h.tabs.get('Confirmation Hold')!;
    expect(hold.rows[1][5]).toBe('held');
    // Fifteen minutes later.
    hold.rows[1][1] = new Date(Date.now() - 16 * MIN).toISOString();
    h.gas.processFollowUps();
    return { status: hold.rows[1][5], sent: sent() };
  }

  it('skips the confirmation when the lead booked', () => {
    const r = run(true);
    expect(r.status).toBe('skipped-booked');
    expect(r.sent).toHaveLength(0);
  });

  it('sends it, once, when the lead did not book', () => {
    const r = run(false);
    expect(r.status).toBe('sent');
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].body.context).toBe('home-equity');
  });
});

describe('held confirmation', () => {
  it('waits 15 minutes before looking', () => {
    expect(gas.confirmHoldDecision(HELD, HELD + 14 * MIN, false)).toBe('wait');
    expect(gas.confirmHoldDecision(HELD, HELD + 14 * MIN, true)).toBe('wait');
  });

  it('skips a lead who booked and sends to one who did not', () => {
    expect(gas.confirmHoldDecision(HELD, HELD + 15 * MIN, true)).toBe('skip');
    expect(gas.confirmHoldDecision(HELD, HELD + 15 * MIN, false)).toBe('send');
  });

  it('keeps waiting while HubSpot cannot be read, then sends anyway after two hours', () => {
    expect(gas.confirmHoldDecision(HELD, HELD + 60 * MIN, null)).toBe('wait');
    expect(gas.confirmHoldDecision(HELD, HELD + 120 * MIN, null)).toBe('send');
  });
});
